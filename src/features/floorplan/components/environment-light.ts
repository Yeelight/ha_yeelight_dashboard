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
 */
import {
  ENVIRONMENT_LIMITS,
  type EnvironmentBackdrop,
  type EnvironmentInput,
  type EnvironmentWeather,
  type FloorplanEnvironmentConfig,
  manualEnvironmentConfig,
  sunPositionAt
} from "../../../domain/floorplan/environment-config";

export { readEnvironmentInput, type EnvironmentInput } from "../../../domain/floorplan/environment-config";

/** 一天里的四个时段。 */
export type DayPart = "morning" | "noon" | "evening" | "night";

/** 天气归成四类：HA 的 weather.* 状态很多（pouring / lightning-rainy / windy-variant…），这里收成四档。 */
export type WeatherKind = "clear" | "cloudy" | "rain" | "snow";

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
  // 多云 / 阴：太阳只剩三成半，天光更亮更均匀，阴影软
  cloudy: {
    sunScale: 0.35,
    hemi: { sky: "#E0E4EA", ground: "#6E6A64", intensity: 0.8 },
    exposureScale: 1,
    environmentIntensity: 0.5,
    ambient: 0.1,
    fill: 0.3,
    shadowRadius: 4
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
  // 雪：地面反光强，天光最亮
  snow: {
    sunScale: 0.5,
    hemi: { sky: "#EEF2F8", ground: "#8C8F94", intensity: 1.0 },
    exposureScale: 1,
    environmentIntensity: 0.55,
    ambient: 0.12,
    fill: 0.28,
    shadowRadius: 3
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
  rain: { skyScale: 0.75, tint: WEATHERS.rain.hemi.sky },
  snow: { skyScale: 1.35, tint: WEATHERS.snow.hemi.sky }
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

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** "#RRGGBB" 之间线性插值（不引 three）。 */
function mixHex(from: string, to: string, t: number): string {
  const channel = (hex: string, offset: number): number => parseInt(hex.slice(offset, offset + 2), 16);
  const mix = (offset: number): number =>
    Math.round(channel(from, offset) + (channel(to, offset) - channel(from, offset)) * t);
  return `#${[1, 3, 5]
    .map((offset) => mix(offset).toString(16).padStart(2, "0"))
    .join("")}`.toUpperCase();
}

/**
 * 手动模式在预设上的加法（输入带 manual 时才调用）：
 * · 太阳高度角用用户设定的值（观测值只在早晚用来判夜，白天原本一律用时段设计值）；
 * · 整体亮度倍率乘在太阳 / 天光 / 环境光 / 补光 / 环境探针上，曝光不动（曝光是色调映射的总闸门）；
 * · 夜里按天气调天光；底图自动跟随时段。
 */
function applyManualEnvironment(preset: EnvironmentPreset, input: EnvironmentInput | null | undefined): EnvironmentPreset {
  const manual = input?.manual;
  if (!manual) return preset;
  const scale = clamp(manual.intensityScale, ENVIRONMENT_LIMITS.intensityScale.min, ENVIRONMENT_LIMITS.intensityScale.max);
  const nightSky = preset.night ? NIGHT_WEATHER[preset.weather] : null;
  const daySky = WEATHERS[preset.weather].hemi;
  const tinted = nightSky?.tint ? nightSky : null;
  const elevation =
    !preset.night && typeof input.sunElevationDeg === "number" && Number.isFinite(input.sunElevationDeg)
      ? clamp(input.sunElevationDeg, 2, 90)
      : preset.sun.elevationDeg;
  return {
    ...preset,
    sun: { ...preset.sun, elevationDeg: elevation, intensity: preset.sun.intensity * scale },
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

/** 四档天气 → 配置里的天气词（面板上只有这四个）。 */
const WEATHER_STATES: Record<WeatherKind, EnvironmentWeather> = {
  clear: "sunny",
  cloudy: "cloudy",
  rain: "rainy",
  snow: "snowy"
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
    weather: WEATHER_STATES[preset?.weather ?? "clear"]
  });
}

/** HA 的 weather.* 状态 → 四档天气。没有天气实体按晴天；不认识的状态按多云（最保守的一档）。 */
export function classifyWeather(state?: string | null): WeatherKind {
  if (!state) return DEFAULT_WEATHER;
  switch (state) {
    case "sunny":
    case "clear-night":
    case "exceptional":
    case "windy":
      return "clear";
    case "rainy":
    case "pouring":
    case "lightning":
    case "lightning-rainy":
    case "hail":
      return "rain";
    case "snowy":
    case "snowy-rainy":
      return "snow";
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
        night: true
      },
      input
    );
  }

  const azimuthDeg =
    typeof input?.sunAzimuthDeg === "number" && Number.isFinite(input.sunAzimuthDeg) ? input.sunAzimuthDeg : part.azimuthDeg;
  return applyManualEnvironment(
    {
      dayPart,
      weather,
      sun: {
        azimuthDeg: ((azimuthDeg % 360) + 360) % 360,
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
      night: false
    },
    input
  );
}

/**
 * 预设的指纹：宿主用它判断"环境变了没有"，变了才重新套一遍灯光。
 * 方位角取整到 5°，避免 sun.sun 每分钟挪一点就触发无意义的重绘。
 * 手动模式多带高度角、强度倍率与底图：这三样拖一下就得看到变化。
 */
export function environmentSignature(preset: EnvironmentPreset): string {
  const azimuth = Math.round(preset.sun.azimuthDeg / 5) * 5;
  const base = `${preset.dayPart}|${preset.weather}|${azimuth}`;
  if (!preset.backdrop) return base;
  return `${base}|${Math.round(preset.sun.elevationDeg)}|${preset.backdrop}|${Math.round(preset.sun.intensity * 100)}`;
}
