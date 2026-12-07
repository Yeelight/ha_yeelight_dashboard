/**
 * 自然光预设：把 sun.sun / weather.* 的状态与浏览器本地时间翻译成一组灯光参数。
 *
 * 纯数据模块，刻意不引 three：vite.config.ts 的分包规则只把 scene-3d* 切进
 * 独立的 three chunk，这个文件会随 floorplan chunk 首屏加载，引了 three 就等于
 * 把 1.3MB 的渲染库塞进首屏。真正创建 DirectionalLight / HemisphereLight 的事
 * 由 scene-3d.ts 的 applyEnvironmentLighting 做。
 *
 * 输入全部可缺省：取不到 sun / weather 实体时回退到一组固定的"晴天午后"参数，
 * 任何一项缺失都不会报错。
 *
 * 输入类型、读 hass 的 readEnvironmentInput 与「手动配置 → 合成输入」都在 domain 的
 * environment-config.ts 里（domain 不能反向引用这里）；本文件再导出 readEnvironmentInput，
 * 老的导入路径照常可用。输入带 manual 时是用户手动设定的环境：高度角直接当太阳高度、
 * 天光夜里也按天气调、整体强度乘一个倍率，并给出舞台底图。
 *
 * 户外（天空穹顶、雾、地面、降水）不在这里画，但画什么由这里定：EnvironmentPreset.sky
 * 是一组只含数字和 "#RRGGBB" 的外观参数，全部由「连续的太阳高度角 + 天气种类」推导，
 * scene-3d-environment.ts 只负责把它们喂给着色器。
 */
import {
  ENVIRONMENT_LIMITS,
  OUTDOOR_DEFAULT,
  type EnvironmentBackdrop,
  type EnvironmentInput,
  type EnvironmentWeather,
  type FloorplanEnvironmentConfig,
  manualEnvironmentConfig,
  type OutdoorSetting,
  sunArcAt,
  sunPositionAt
} from "../../../domain/floorplan/environment-config";

export { readEnvironmentInput, type EnvironmentInput } from "../../../domain/floorplan/environment-config";

/** 一天里的四个时段。 */
export type DayPart = "morning" | "noon" | "evening" | "night";

/**
 * 天气归成八类：HA 的 weather.* 状态很多（pouring / lightning-rainy / windy-variant…），这里收成八档，
 * 与手动配置的天气词同名（手动配置里的 rainy 对应 rain）。
 */
export type WeatherKind = "clear" | "cloudy" | "overcast" | "drizzle" | "rain" | "heavy-rain" | "snow" | "fog";

/**
 * 天空 / 户外的外观预设：全部由连续的太阳高度角与天气推导，不引 three。
 * 颜色都是设计值（"#RRGGBB"），已经含天气灰层、夜色与积雪，场景侧直接用。
 */
export type SkyPreset = {
  /** 连续的太阳高度角（度，可为负）——天空、雾、地面共用这一个驱动量 */
  elevationDeg: number;
  azimuthDeg: number;
  /** 日轮颜色与可见度（0–1）：地平线以下渐隐，阴雨被云层遮住 */
  sunColor: string;
  sunDisc: number;
  /** 天顶 / 地平线 / 日落暖带颜色 */
  zenith: string;
  horizon: string;
  glow: string;
  /** 暖带强度（0–1），偏向太阳一侧 */
  glowStrength: number;
  /** 星空 / 月亮可见度（0–1） */
  stars: number;
  moon: number;
  /** 云的颜色与覆盖量（0–1；晴 = 0，不画云也不动画） */
  cloudColor: string;
  clouds: number;
  /** 雾色（≈ 地平线色）。场景侧保证地面淡出处一定已经是全雾，地面与天空才接得上 */
  fogColor: string;
  /** 雾的起止：相对「相机到平整地面外沿」距离的倍率（近处开始发雾 / 完全是雾色） */
  fogNearK: number;
  fogFarK: number;
  /** 地面基色（草地 / 土壤 / 铺装），已按光线、湿润与积雪调整 */
  ground: { grass: string; soil: string; paving: string };
};

/** 一组可以直接喂给 three 灯光的参数。 */
export type EnvironmentPreset = {
  dayPart: DayPart;
  weather: WeatherKind;
  /** 太阳方位（度，北 = 0、顺时针）与高度角（度） */
  sun: { azimuthDeg: number; elevationDeg: number; color: string; intensity: number };
  hemi: { sky: string; ground: string; intensity: number };
  ambient: number;
  /** 太阳对侧的补光强度 */
  fill: number;
  exposure: number;
  /** PMREM 环境探针的权重 */
  environmentIntensity: number;
  /** 阴影模糊半径（PCFShadowMap 下才生效） */
  shadowRadius: number;
  /** 夜里太阳强度为 0，阴影贴图停更 */
  night: boolean;
  /** 舞台底图。跟随 HA 时没有（底图保持主题舞台色）；手动时自动跟随时段或按配置钉死 */
  backdrop?: EnvironmentBackdrop;
  /** 户外外观 */
  sky: SkyPreset;
  /** 户外环境：楼板外面是庭院、小区还是城市……场景侧据此换地面与陈设 */
  outdoor: OutdoorSetting;
  /** 室内灯光随太阳高度变暖的程度（0–1）：太阳高于 40° 不暖，夜里最暖 */
  indoorWarmth: number;
};

type DayPartSpec = {
  from: number;
  to: number;
  azimuthDeg: number;
  elevationDeg: number;
  color: string;
  intensity: number;
};

/**
 * 时段表：方位、高度角、色温、强度都是设计值而不是天文值——
 * 真实的日出高度角只有几度，影子会拖过整层楼，画面读不出来。
 * 跟随 HA 时灯架按这张表分桶；手动模式按太阳高度角连续过渡（见 sunTrack）。
 */
const DAY_PARTS: Record<Exclude<DayPart, "night">, DayPartSpec> = {
  morning: { from: 5, to: 10, azimuthDeg: 95, elevationDeg: 25, color: "#FFE2B8", intensity: 0.8 },
  noon: { from: 10, to: 16, azimuthDeg: 200, elevationDeg: 65, color: "#FFF6EA", intensity: 1.0 },
  evening: { from: 16, to: 20, azimuthDeg: 265, elevationDeg: 20, color: "#FFC98A", intensity: 0.75 }
};

type WeatherSpec = {
  /** 太阳强度系数 */
  sunScale: number;
  hemi: { sky: string; ground: string; intensity: number };
  /** 曝光系数：雨天略降 */
  exposureScale: number;
  /** 环境探针权重 */
  environmentIntensity: number;
  ambient: number;
  fill: number;
  shadowRadius: number;
};

const WEATHERS: Record<WeatherKind, WeatherSpec> = {
  // 晴：天光偏蓝、太阳硬阴影
  clear: {
    sunScale: 1,
    hemi: { sky: "#DCE8FF", ground: "#6B6055", intensity: 0.62 },
    exposureScale: 1,
    environmentIntensity: 0.45,
    ambient: 0.06,
    fill: 0.14,
    shadowRadius: 1.5
  },
  // 多云：太阳只剩三成半，天光更亮更均匀，阴影软
  cloudy: {
    sunScale: 0.35,
    hemi: { sky: "#E0E4EA", ground: "#6E6A64", intensity: 0.8 },
    exposureScale: 1,
    environmentIntensity: 0.5,
    ambient: 0.1,
    fill: 0.3,
    shadowRadius: 4
  },
  // 阴：云层全盖，太阳只剩一丝，天光灰白均匀
  overcast: {
    sunScale: 0.12,
    hemi: { sky: "#D3D8DE", ground: "#666A6E", intensity: 0.85 },
    exposureScale: 0.97,
    environmentIntensity: 0.5,
    ambient: 0.1,
    fill: 0.34,
    shadowRadius: 5
  },
  // 小雨：介于阴与雨之间
  drizzle: {
    sunScale: 0.3,
    hemi: { sky: "#C9D2DC", ground: "#64686E", intensity: 0.74 },
    exposureScale: 0.94,
    environmentIntensity: 0.44,
    ambient: 0.1,
    fill: 0.3,
    shadowRadius: 5
  },
  // 雨：太阳基本没了，天光冷灰，曝光略降
  rain: {
    sunScale: 0.2,
    hemi: { sky: "#B9C4D4", ground: "#5E6168", intensity: 0.7 },
    exposureScale: 0.88,
    environmentIntensity: 0.42,
    ambient: 0.1,
    fill: 0.32,
    shadowRadius: 6
  },
  // 大雨：最暗，天光冷灰压低
  "heavy-rain": {
    sunScale: 0.1,
    hemi: { sky: "#A7B2C0", ground: "#555A61", intensity: 0.66 },
    exposureScale: 0.84,
    environmentIntensity: 0.4,
    ambient: 0.1,
    fill: 0.34,
    shadowRadius: 7
  },
  // 雪：地面反光强，天光最亮
  snow: {
    sunScale: 0.5,
    hemi: { sky: "#EEF2F8", ground: "#8C8F94", intensity: 1.0 },
    exposureScale: 1,
    environmentIntensity: 0.55,
    ambient: 0.12,
    fill: 0.28,
    shadowRadius: 3
  },
  // 雾：天光与阴天接近，略带暖灰
  fog: {
    sunScale: 0.15,
    hemi: { sky: "#DDE1E6", ground: "#77797C", intensity: 0.9 },
    exposureScale: 0.96,
    environmentIntensity: 0.5,
    ambient: 0.12,
    fill: 0.36,
    shadowRadius: 6
  }
};

/**
 * 夜里：太阳关掉，只剩冷色天光打底，房间灯是主角。
 * 天光不压太低：没开灯、附近也没有灯的房间（夜里背光的卧室）只吃天光和环境光，
 * 木地板会渲染成一整块深褐，读起来像换了深色地板；0.5 是仍能看清家具的中间调，比亮灯房间暗一档。
 */
const NIGHT = {
  hemi: { sky: "#8FA3C8", ground: "#2E3340", intensity: 0.5 },
  exposure: 0.98,
  environmentIntensity: 0.28,
  ambient: 0.16,
  fill: 0.12
};

/** 白天的基础曝光 */
const DAY_EXPOSURE = 0.95;

/**
 * 手动模式夜里天气对天光的影响：没有太阳，剩下的只是云层 / 雨幕 / 雪地反光怎么改天光。
 * 阴天云层反射城市光略亮、下雨压暗、下雪雪地反光最亮；天色同时向该天气白天的天色（tint）靠一点。
 * 晴是中性的：就是跟随 HA 时那组冷色夜光，一点不改。
 * 跟随 HA 时不用这张表（保持原有行为：夜里只有固定的一组冷色天光）。
 */
const NIGHT_WEATHER: Record<WeatherKind, { skyScale: number; tint: string | null }> = {
  clear: { skyScale: 1, tint: null },
  cloudy: { skyScale: 1.2, tint: WEATHERS.cloudy.hemi.sky },
  overcast: { skyScale: 1.25, tint: WEATHERS.overcast.hemi.sky },
  drizzle: { skyScale: 0.85, tint: WEATHERS.drizzle.hemi.sky },
  rain: { skyScale: 0.75, tint: WEATHERS.rain.hemi.sky },
  "heavy-rain": { skyScale: 0.65, tint: WEATHERS["heavy-rain"].hemi.sky },
  snow: { skyScale: 1.35, tint: WEATHERS.snow.hemi.sky },
  fog: { skyScale: 1.1, tint: WEATHERS.fog.hemi.sky }
};

/** 夜里天色向白天该天气天色靠拢的比例 */
const NIGHT_SKY_TINT = 0.4;

/** 底图「自动」按时段取档：白天保持主题舞台色，黄昏染暖，夜里压成深蓝。 */
const AUTO_BACKDROP: Record<DayPart, EnvironmentBackdrop> = {
  morning: "day",
  noon: "day",
  evening: "dusk",
  night: "night"
};

/** 取不到 sun 实体时的固定预设：晴天午后 */
const DEFAULT_DAY_PART: DayPart = "noon";
const DEFAULT_WEATHER: WeatherKind = "clear";

/** 跟随 HA 时天空按这个高度角画：白天与灯架的时段设计值同一套（日轮在哪、影子就往哪倒），夜里取深夜。 */
const PART_SKY_ELEVATION: Record<DayPart, number> = { morning: 25, noon: 65, evening: 20, night: -35 };

/** 钉死底图时天空按这个高度角画：白天 / 黄昏 / 夜晚各一档。灯光仍按时间走。 */
const BACKDROP_SKY_ELEVATION: Record<Exclude<EnvironmentBackdrop, "auto">, number> = {
  day: 60,
  dusk: 4,
  night: -40
};

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

const smoothstep = (edge0: number, edge1: number, value: number): number => {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

const toChannel = (hex: string): number[] => [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16));

const toHex = (channels: number[]): string =>
  `#${channels.map((value) => clamp(Math.round(value), 0, 255).toString(16).padStart(2, "0")).join("")}`.toUpperCase();

/** "#RRGGBB" 之间线性插值（不引 three）。 */
function mixHex(from: string, to: string, t: number): string {
  const a = toChannel(from);
  const b = toChannel(to);
  return toHex(a.map((value, index) => value + (b[index] - value) * t));
}

/** "#RRGGBB" 按系数压暗 / 提亮。 */
function shadeHex(hex: string, scale: number): string {
  return toHex(toChannel(hex).map((value) => value * scale));
}

/** 按太阳高度角分段线性插值的键帧表：高度角升 / 降都连续，两端取端点值。 */
type SkyKey = {
  e: number;
  zenith: string;
  horizon: string;
  glow: string;
  glowStrength: number;
  stars: number;
  moon: number;
  /** 白天分量 0–1：灰层与地面的亮度跟着它走 */
  dayLight: number;
};

/**
 * 天空的关键帧（按连续的太阳高度角）：深夜 → 航海暮光 → 民用暮光（地平线带暖色）→ 日出 → 白天。
 * 暮光段的暖带只出现在地平线附近，天顶仍是深蓝；星星在太阳落到 −14° 以下才全部亮出来。
 */
const SKY_KEYS: readonly SkyKey[] = [
  { e: -90, zenith: "#05080F", horizon: "#131C2E", glow: "#2A2430", glowStrength: 0, stars: 1, moon: 1, dayLight: 0 },
  { e: -18, zenith: "#060A18", horizon: "#18243C", glow: "#4A3030", glowStrength: 0.05, stars: 1, moon: 1, dayLight: 0 },
  { e: -12, zenith: "#080E20", horizon: "#223052", glow: "#B8542E", glowStrength: 0.22, stars: 0.8, moon: 0.9, dayLight: 0.02 },
  { e: -6, zenith: "#0D1734", horizon: "#3B4A78", glow: "#F2763A", glowStrength: 0.55, stars: 0.35, moon: 0.6, dayLight: 0.07 },
  { e: 0, zenith: "#173262", horizon: "#6A86BC", glow: "#FF8A3A", glowStrength: 0.95, stars: 0, moon: 0.2, dayLight: 0.32 },
  { e: 6, zenith: "#2358A8", horizon: "#A2C2E6", glow: "#FFA060", glowStrength: 0.8, stars: 0, moon: 0, dayLight: 0.72 },
  { e: 14, zenith: "#2A6CC4", horizon: "#B6D5F0", glow: "#F6C9A0", glowStrength: 0.35, stars: 0, moon: 0, dayLight: 0.93 },
  { e: 30, zenith: "#2670CE", horizon: "#BAD8F2", glow: "#E0EAF4", glowStrength: 0.12, stars: 0, moon: 0, dayLight: 1 },
  { e: 90, zenith: "#1F66C8", horizon: "#B3D6F4", glow: "#D8E6F2", glowStrength: 0, stars: 0, moon: 0, dayLight: 1 }
];

function skyKeys(elevationDeg: number): Omit<SkyKey, "e"> {
  const e = clamp(elevationDeg, SKY_KEYS[0].e, SKY_KEYS[SKY_KEYS.length - 1].e);
  let index = 0;
  while (index < SKY_KEYS.length - 2 && e > SKY_KEYS[index + 1].e) index += 1;
  const from = SKY_KEYS[index];
  const to = SKY_KEYS[index + 1];
  const t = (e - from.e) / (to.e - from.e);
  return {
    zenith: mixHex(from.zenith, to.zenith, t),
    horizon: mixHex(from.horizon, to.horizon, t),
    glow: mixHex(from.glow, to.glow, t),
    glowStrength: from.glowStrength + (to.glowStrength - from.glowStrength) * t,
    stars: from.stars + (to.stars - from.stars) * t,
    moon: from.moon + (to.moon - from.moon) * t,
    dayLight: from.dayLight + (to.dayLight - from.dayLight) * t
  };
}

/**
 * 太阳颜色与强度的连续轨迹（手动模式用）：高度角 40° 以上是正午的暖白与满强度，
 * 越贴近地平线越橙、越弱。两端取端点值；40° 以上恒为 1，时段设计值 45° 仍是满强度。
 * 轨迹经过三个时段的设计值（黄昏 20°、上午 25°、正午 65°）：从跟随 HA 切到手动的那一下光不跳。
 */
const SUN_TRACK: readonly { e: number; color: string; intensity: number }[] = [
  { e: 2, color: "#FF8A4A", intensity: 0.28 },
  { e: 10, color: "#FFA465", intensity: 0.55 },
  { e: 20, color: "#FFC98A", intensity: 0.75 },
  { e: 25, color: "#FFE2B8", intensity: 0.8 },
  { e: 40, color: "#FFF6EA", intensity: 1.0 }
];

export function sunTrack(elevationDeg: number): { color: string; intensity: number } {
  const e = clamp(elevationDeg, SUN_TRACK[0].e, SUN_TRACK[SUN_TRACK.length - 1].e);
  let index = 0;
  while (index < SUN_TRACK.length - 2 && e > SUN_TRACK[index + 1].e) index += 1;
  const from = SUN_TRACK[index];
  const to = SUN_TRACK[index + 1];
  const t = (e - from.e) / (to.e - from.e);
  return {
    color: mixHex(from.color, to.color, t),
    intensity: from.intensity + (to.intensity - from.intensity) * t
  };
}

/** 天气对天空 / 雾 / 地面的影响：灰层颜色与混合比例、云量、雾的起止（相对「相机到平整地面外沿」距离的倍率）、地面湿润度。 */
type SkyWeather = { gray: string; amount: number; clouds: number; fogNearK: number; fogFarK: number; wet: number };

const WEATHER_SKY: Record<WeatherKind, SkyWeather> = {
  // 晴：不画云；雾只做远景空气透视，从平整地面外沿开始、到裙边淡出之前正好全雾
  clear: { gray: "#FFFFFF", amount: 0, clouds: 0, fogNearK: 1, fogFarK: 1.42, wet: 0 },
  cloudy: { gray: "#B4BCC6", amount: 0.5, clouds: 0.7, fogNearK: 0.96, fogFarK: 1.36, wet: 0 },
  overcast: { gray: "#8D96A0", amount: 0.85, clouds: 1, fogNearK: 0.9, fogFarK: 1.28, wet: 0 },
  drizzle: { gray: "#8F99A5", amount: 0.8, clouds: 0.9, fogNearK: 0.86, fogFarK: 1.2, wet: 0.6 },
  rain: { gray: "#7A8490", amount: 0.9, clouds: 0.95, fogNearK: 0.8, fogFarK: 1.1, wet: 1 },
  "heavy-rain": { gray: "#5C6570", amount: 0.97, clouds: 1, fogNearK: 0.7, fogFarK: 0.98, wet: 1 },
  snow: { gray: "#C9CFD6", amount: 0.9, clouds: 0.95, fogNearK: 0.86, fogFarK: 1.2, wet: 0 },
  // 雾：能见度掉到楼板远角都发虚，草坪在外沿之前就融进雾里
  fog: { gray: "#D9DDE1", amount: 0.92, clouds: 0.4, fogNearK: 0.5, fogFarK: 0.95, wet: 0 }
};

/** 地面基色（白天、无积雪）与积雪色 */
const GROUND_DAY = { grass: "#5F8C49", soil: "#7B6549", paving: "#B8B4AA" };
const GROUND_SNOW = { grass: "#E4EAEF", soil: "#D5DCE3", paving: "#E0E5E9" };
/** 低太阳时地面染上的暖色 */
const GROUND_WARM = "#C89050";
/** 夜里的灰层向它压：城市夜空的深灰蓝 */
const NIGHT_GRAY = "#151B29";

/** 天空 / 户外外观：连续高度角 → 关键帧插值，再叠天气灰层、夜色与积雪。 */
function buildSky(elevationDeg: number, azimuthDeg: number, weather: WeatherKind): SkyPreset {
  const k = skyKeys(elevationDeg);
  const w = WEATHER_SKY[weather];
  const gray = mixHex(mixHex(NIGHT_GRAY, w.gray, 0.2), w.gray, k.dayLight);
  const amount = w.amount;
  // 日出日落：地平线本身先混进六成的暖带色（整圈都带一点，靠太阳一侧由着色器再加浓），再按天气灰化
  const horizon = mixHex(mixHex(k.horizon, k.glow, 0.6 * k.glowStrength), gray, amount);
  const zenith = mixHex(k.zenith, gray, amount * 0.9);
  const sun = sunTrack(elevationDeg);
  // 夜里只压到 0.7：天光本身已经暗了，地面色再压就成一团黑，月光下的草坪要还能看出是草坪
  const light = 0.7 + 0.3 * k.dayLight;
  const warm = k.glowStrength * (1 - amount) * 0.18;
  const snowCover = weather === "snow" ? 0.85 : 0;
  const ground = (day: string, snow: string, wetScale: number): string => {
    const lit = shadeHex(mixHex(day, GROUND_WARM, warm), light * (1 - wetScale * w.wet));
    return snowCover > 0 ? mixHex(lit, shadeHex(snow, 0.3 + 0.7 * k.dayLight), snowCover) : lit;
  };
  return {
    elevationDeg,
    azimuthDeg,
    sunColor: sun.color,
    // 云量过 0.55 起日轮逐渐被遮，0.9 以上完全看不见；多云（0.5）时日轮仍然完整
    sunDisc: smoothstep(-3, 3, elevationDeg) * (1 - smoothstep(0.55, 0.9, amount)),
    zenith,
    horizon,
    glow: k.glow,
    glowStrength: k.glowStrength * (1 - 0.75 * amount),
    stars: k.stars * (1 - amount),
    moon: k.moon * (1 - amount),
    cloudColor: mixHex(mixHex("#1E2432", w.gray, 0.35), mixHex("#FFFFFF", w.gray, 0.35), k.dayLight),
    clouds: w.clouds,
    fogColor: weather === "fog" ? mixHex(horizon, gray, 0.45) : horizon,
    fogNearK: w.fogNearK * (1 - 0.1 * (1 - k.dayLight)),
    fogFarK: w.fogFarK * (1 - 0.1 * (1 - k.dayLight)),
    ground: {
      grass: ground(GROUND_DAY.grass, GROUND_SNOW.grass, 0.15),
      soil: ground(GROUND_DAY.soil, GROUND_SNOW.soil, 0.1),
      paving: ground(GROUND_DAY.paving, GROUND_SNOW.paving, 0.25)
    }
  };
}

/**
 * 手动模式在预设上的加法（输入带 manual 时才调用）：
 * · 太阳高度角用用户设定的值，颜色与强度沿 sunTrack 连续过渡（观测值只在早晚用来判夜）；
 * · 整体亮度倍率乘在太阳 / 天光 / 环境光 / 补光 / 环境探针上，曝光不动（曝光是色调映射的总闸门）；
 * · 夜里按天气调天光；底图自动跟随时段。
 */
function applyManualEnvironment(
  preset: Omit<EnvironmentPreset, "outdoor">,
  input: EnvironmentInput | null | undefined
): EnvironmentPreset {
  const manual = input?.manual;
  // 户外环境与是否手动无关，两条路径都带上
  const outdoor: OutdoorSetting = input?.outdoor ?? OUTDOOR_DEFAULT;
  if (!manual) return { ...preset, outdoor };
  const scale = clamp(manual.intensityScale, ENVIRONMENT_LIMITS.intensityScale.min, ENVIRONMENT_LIMITS.intensityScale.max);
  const nightSky = preset.night ? NIGHT_WEATHER[preset.weather] : null;
  const daySky = WEATHERS[preset.weather].hemi;
  const tinted = nightSky?.tint ? nightSky : null;
  const elevation =
    !preset.night && typeof input.sunElevationDeg === "number" && Number.isFinite(input.sunElevationDeg)
      ? clamp(input.sunElevationDeg, 2, 90)
      : preset.sun.elevationDeg;
  const track = preset.night ? null : sunTrack(elevation);
  return {
    ...preset,
    outdoor,
    sun: {
      ...preset.sun,
      elevationDeg: elevation,
      color: track ? track.color : preset.sun.color,
      intensity: track ? track.intensity * WEATHERS[preset.weather].sunScale * scale : preset.sun.intensity * scale
    },
    hemi: {
      sky: tinted ? mixHex(preset.hemi.sky, tinted.tint ?? preset.hemi.sky, NIGHT_SKY_TINT) : preset.hemi.sky,
      ground: tinted ? mixHex(preset.hemi.ground, daySky.ground, NIGHT_SKY_TINT) : preset.hemi.ground,
      intensity: preset.hemi.intensity * scale * (nightSky ? nightSky.skyScale : 1)
    },
    ambient: preset.ambient * scale,
    fill: preset.fill * scale,
    environmentIntensity: preset.environmentIntensity * scale,
    backdrop: manual.backdrop === "auto" ? AUTO_BACKDROP[preset.dayPart] : manual.backdrop
  };
}

/** 八档天气 → 配置里的天气词（面板上的八个选项）。 */
const WEATHER_STATES: Record<WeatherKind, EnvironmentWeather> = {
  clear: "sunny",
  cloudy: "cloudy",
  overcast: "overcast",
  drizzle: "drizzle",
  rain: "rainy",
  "heavy-rain": "heavy-rain",
  snow: "snowy",
  fog: "fog"
};

/**
 * 切到手动时的起点：拿当前看到的那一组光（预设 + HA 的真实方位）当初始值，切换瞬间画面不变，
 * 用户再在此基础上调。夜里高度角给 −10°（太阳在地平线下），与时段一起说明"现在是夜里"。
 */
/** 夜色却对不上时钟时，手动草稿用这个时刻代表"夜里"。 */
const NIGHT_FALLBACK_HOUR = 22;

export function environmentDraftFromPreset(
  preset: EnvironmentPreset | null | undefined,
  input?: EnvironmentInput | null,
  now: Date = new Date()
): FloorplanEnvironmentConfig {
  const finite = (value: number | null | undefined): number | undefined =>
    typeof value === "number" && Number.isFinite(value) ? value : undefined;
  const night = preset?.night ?? false;
  // 时刻与角度都对齐到滑杆步进，免得滑杆位置和旁边的读数对不上
  let localHour = Math.round((now.getHours() + now.getMinutes() / 60) * 2) / 2;
  // 看到的是夜色、时钟却是白天（HA 的太阳与本地时间对不上，比如时区 / 经纬度没配）：时间也落到夜里，
  // 免得面板上写着"12:30"却是一片黑夜
  if (night && sunPositionAt(localHour).elevationDeg >= 0) localHour = NIGHT_FALLBACK_HOUR;
  return manualEnvironmentConfig({
    localHour,
    sunElevationDeg: night ? -10 : Math.round(finite(preset?.sun.elevationDeg) ?? 45),
    sunAzimuthDeg: Math.round(finite(input?.sunAzimuthDeg) ?? finite(preset?.sun.azimuthDeg) ?? 200),
    weather: WEATHER_STATES[preset?.weather ?? "clear"],
    outdoor: preset?.outdoor
  });
}

/**
 * HA 的 weather.* 状态 → 八档天气。没有天气实体按晴天；不认识的状态按多云（最保守的一档）。
 * cloudy 在 HA 里是"阴"（云全盖），partlycloudy 才是"多云"；pouring / 雷雨归大雨，fog / 霾归雾。
 */
export function classifyWeather(state?: string | null): WeatherKind {
  if (!state) return DEFAULT_WEATHER;
  switch (state) {
    case "sunny":
    case "clear-night":
    case "exceptional":
    case "windy":
    case "windy-variant":
      return "clear";
    case "partlycloudy":
      return "cloudy";
    case "cloudy":
    case "overcast":
      return "overcast";
    case "drizzle":
      return "drizzle";
    case "rainy":
    case "rain":
    case "hail":
      return "rain";
    case "pouring":
    case "lightning":
    case "lightning-rainy":
    case "stormy":
    case "heavy-rain":
      return "heavy-rain";
    case "snowy":
    case "snowy-rainy":
    case "snow":
      return "snow";
    case "fog":
    case "mist":
    case "haze":
      return "fog";
    default:
      return "cloudy";
  }
}

/** 本地小时数：入参优先，缺省取浏览器当前时间（含分钟的小数）。 */
function localHourNow(localHour?: number | null): number {
  if (typeof localHour === "number" && Number.isFinite(localHour)) return localHour;
  const now = new Date();
  return now.getHours() + now.getMinutes() / 60;
}

function resolveDayPart(input: EnvironmentInput | null | undefined, hasSun: boolean): DayPart {
  if (!hasSun) return DEFAULT_DAY_PART;
  if (input?.sunState === "below_horizon") return "night";
  // 实体报了高度角时以它为准：刚升过地平线（< 2°）或已经落下都按夜里处理
  if (typeof input?.sunElevationDeg === "number" && input.sunElevationDeg < 2) return "night";
  const hour = localHourNow(input?.localHour);
  for (const [part, spec] of Object.entries(DAY_PARTS) as Array<[Exclude<DayPart, "night">, DayPartSpec]>) {
    if (hour >= spec.from && hour < spec.to) return part;
  }
  return "night";
}

/**
 * 户外外观与室内灯光变暖的程度。
 *
 * 手动：高度角沿太阳轨迹连续取（sunArcAt），高度滑杆相对轨迹的偏移量照加——压低太阳天空也跟着变暖；
 * 钉死底图时天空按那一档画，灯光色温仍按时间。
 * 跟随 HA：白天的日轮用时段设计高度，与灯架同一套（日轮在哪、影子就往哪倒；真实高度角在中午可能只有十几度，
 * 照它画会整冬都像黄昏）；夜里用真实高度角决定暮色多深，没有就取深夜。
 */
function resolveSky(
  input: EnvironmentInput | null | undefined,
  dayPart: DayPart,
  weather: WeatherKind,
  azimuthDeg: number
): { sky: SkyPreset; indoorWarmth: number } {
  const manual = input?.manual;
  if (manual) {
    const hour = typeof input.localHour === "number" && Number.isFinite(input.localHour) ? input.localHour : 14;
    const arc = sunArcAt(hour);
    const slider = typeof input.sunElevationDeg === "number" && Number.isFinite(input.sunElevationDeg) ? input.sunElevationDeg : arc;
    // 偏移量只认得出用户动过的高度滑杆（与轨迹取整值差 1° 以上）
    const offset = Math.abs(slider - sunPositionAt(hour).elevationDeg) >= 1 ? slider - sunPositionAt(hour).elevationDeg : 0;
    const timeElevation = clamp(arc + offset, -90, 90);
    const forced = manual.backdrop === "auto" ? null : BACKDROP_SKY_ELEVATION[manual.backdrop];
    return {
      sky: buildSky(forced ?? timeElevation, azimuthDeg, weather),
      indoorWarmth: clamp((40 - timeElevation) / 46, 0, 1)
    };
  }
  // 跟随 HA：天空里的太阳按 sun.sun 的真实高度角走（灯架仍按时段取设计值，见 resolveEnvironment）；没有高度角就按时段
  const observed = typeof input?.sunElevationDeg === "number" && Number.isFinite(input.sunElevationDeg) ? input.sunElevationDeg : null;
  const elevation = clamp(observed ?? PART_SKY_ELEVATION[dayPart], -90, 90);
  return { sky: buildSky(elevation, azimuthDeg, weather), indoorWarmth: clamp((40 - elevation) / 46, 0, 1) };
}

/**
 * 输入 → 预设。
 *
 * 太阳方位：有真实方位角就用真实的（sun.sun 的 azimuth），否则用时段的默认方位；
 * 高度角一律用时段的设计值（真实值在早晚只有几度，影子会拖满整层楼）。
 * 输入带 manual（用户手动设定的环境）时再叠加一层：见 applyManualEnvironment。
 */
export function resolveEnvironment(input?: EnvironmentInput | null): EnvironmentPreset {
  const hasSun = typeof input?.sunState === "string" && input.sunState !== "";
  const weather = classifyWeather(input?.weatherState);
  const dayPart = resolveDayPart(input, hasSun);
  const weatherSpec = WEATHERS[weather];
  const part = dayPart === "night" ? null : DAY_PARTS[dayPart];
  const observedAzimuth =
    typeof input?.sunAzimuthDeg === "number" && Number.isFinite(input.sunAzimuthDeg) ? input.sunAzimuthDeg : null;
  const azimuth = (((observedAzimuth ?? part?.azimuthDeg ?? 0) % 360) + 360) % 360;
  const { sky, indoorWarmth } = resolveSky(input, dayPart, weather, azimuth);

  if (!part) {
    return applyManualEnvironment(
      {
        dayPart,
        weather,
        sun: { azimuthDeg: 0, elevationDeg: 0, color: "#FFF6EA", intensity: 0 },
        hemi: { ...NIGHT.hemi },
        ambient: NIGHT.ambient,
        fill: NIGHT.fill,
        exposure: NIGHT.exposure,
        environmentIntensity: NIGHT.environmentIntensity,
        shadowRadius: weatherSpec.shadowRadius,
        night: true,
        sky,
        indoorWarmth
      },
      input
    );
  }

  return applyManualEnvironment(
    {
      dayPart,
      weather,
      sun: {
        azimuthDeg: azimuth,
        elevationDeg: part.elevationDeg,
        color: part.color,
        intensity: part.intensity * weatherSpec.sunScale
      },
      hemi: { ...weatherSpec.hemi },
      ambient: weatherSpec.ambient,
      fill: weatherSpec.fill,
      exposure: clamp(DAY_EXPOSURE * weatherSpec.exposureScale, 0.5, 1.2),
      environmentIntensity: weatherSpec.environmentIntensity,
      shadowRadius: weatherSpec.shadowRadius,
      night: false,
      sky,
      indoorWarmth
    },
    input
  );
}

/**
 * 预设的指纹：宿主用它判断"环境变了没有"，变了才重新套一遍灯光。
 * 方位角取整到 5°，避免 sun.sun 每分钟挪一点就触发无意义的重绘。
 * 手动模式多带高度角、强度倍率与底图：这三样拖一下就得看到变化。
 * 天空高度角与灯架高度角差 1° 以上时再带一节（取整到 2°）：跟随时段分桶的灯架不动、天空却该变的时候也要重画。
 */
export function environmentSignature(preset: EnvironmentPreset): string {
  const azimuth = Math.round(preset.sun.azimuthDeg / 5) * 5;
  const base = `${preset.dayPart}|${preset.weather}|${azimuth}`;
  const skyElevation = preset.sky.elevationDeg;
  const skyTag = Math.abs(skyElevation - preset.sun.elevationDeg) >= 1 ? `|sky${Math.round(skyElevation / 2)}` : "";
  // 换了户外环境（草坪换成城市……）地面与陈设都要重建，签名也要跟着变
  const outdoorTag = preset.outdoor && preset.outdoor !== OUTDOOR_DEFAULT ? `|${preset.outdoor}` : "";
  if (!preset.backdrop) return `${base}${skyTag}${outdoorTag}`;
  return `${base}|${Math.round(preset.sun.elevationDeg)}|${preset.backdrop}|${Math.round(preset.sun.intensity * 100)}${skyTag}${outdoorTag}`;
}
