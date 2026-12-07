/**
 * 3D 户型图的自然光 / 天气配置模型：类型、清洗，以及「配置 → 自然光输入」的合成。
 *
 * 默认跟随 HA（sun.sun + weather.* 自动推导）。用户在立体视图的「环境」面板里切到手动后，
 * 时间、太阳高度 / 方位、强度倍率、天气、底图全部由配置决定；配置存进 dashboard strategy
 * 配置的 floorplan_environment 字段（与 floorplan_widgets 平级），刷新后仍在。
 *
 * 纯数据模块：不引 three，也不在运行时引用 features（domain chunk 先于 floorplan chunk 加载，
 * 反向引用会把整块户型图代码拽进首屏）。resolveEnvironment 认得的输入类型 EnvironmentInput
 * 与读 hass 的 readEnvironmentInput 都定义在这里，features 侧只是再导出。
 */

import { isDemoWeather } from "./widgets";

/** 自然光来源：跟随 HA，或完全手动。 */
export type EnvironmentMode = "ha" | "manual";

/**
 * 手动模式的天气：晴 / 多云 / 阴 / 小雨 / 雨 / 大雨 / 雪 / 雾。
 * sunny / cloudy / rainy / snowy / clear-night 是老配置里的值，继续可用（cloudy 仍是「多云」，clear-night 按晴处理）。
 */
export const ENVIRONMENT_WEATHERS = [
  "sunny",
  "cloudy",
  "overcast",
  "drizzle",
  "rainy",
  "heavy-rain",
  "snowy",
  "fog",
  "clear-night"
] as const;
export type EnvironmentWeather = (typeof ENVIRONMENT_WEATHERS)[number];

/**
 * 舞台底图：自动跟随时段（白天 / 黄昏 / 夜晚），或钉死一档。只在手动模式下生效。
 * 钉死时天空、雾、地面的外观按那一档画，灯光仍按时间走（底图只管外观）。
 */
export const ENVIRONMENT_BACKDROPS = ["auto", "day", "dusk", "night"] as const;
export type EnvironmentBackdrop = (typeof ENVIRONMENT_BACKDROPS)[number];

/**
 * 户外环境：楼板外面是草坪庭院、小区、城市、乡村、山林还是水边。
 * 与时间 / 天气无关，跟随 HA 与手动两种模式都生效；garden（草坪庭院）是默认值，配置里不写它。
 */
export const OUTDOOR_SETTINGS = ["garden", "residential", "city", "village", "forest", "waterside"] as const;
export type OutdoorSetting = (typeof OUTDOOR_SETTINGS)[number];
export const OUTDOOR_DEFAULT: OutdoorSetting = "garden";

export type FloorplanEnvironmentConfig = {
  mode: EnvironmentMode;
  /** 本地时间（小时，含小数），0–24 */
  localHour?: number;
  /** 太阳高度角（度），−10–90；低于 2° 按夜里处理 */
  sunElevationDeg?: number;
  /** 太阳方位角（度，北 = 0、顺时针），0–360 */
  sunAzimuthDeg?: number;
  /** 整体亮度倍率，0.5–2，乘在太阳 / 天光 / 环境光 / 补光 / 环境探针上 */
  intensityScale?: number;
  weather?: EnvironmentWeather;
  backdrop?: EnvironmentBackdrop;
  /** 户外环境（楼板外面是什么样子）；不写 = 草坪庭院 */
  outdoor?: OutdoorSetting;
};

/** 各滑杆的取值范围与步进；清洗时的夹紧也用同一组数。 */
export const ENVIRONMENT_LIMITS = {
  localHour: { min: 0, max: 24, step: 0.5 },
  sunElevationDeg: { min: -10, max: 90, step: 1 },
  sunAzimuthDeg: { min: 0, max: 360, step: 1 },
  intensityScale: { min: 0.5, max: 2, step: 0.05 }
} as const;

const MANUAL_DEFAULTS: Required<Omit<FloorplanEnvironmentConfig, "mode" | "outdoor">> = {
  localHour: 14,
  sunElevationDeg: 45,
  sunAzimuthDeg: 200,
  intensityScale: 1,
  weather: "sunny",
  backdrop: "auto"
};

/** 日出 / 日落 / 正午的太阳高度：手动模式里"某个时刻太阳在哪"按这三个数算。 */
const SUNRISE_HOUR = 6;
const SUNSET_HOUR = 18;
const NOON_HOUR = 12;
const NOON_SUN_ELEVATION_DEG = 65;

/**
 * 某个本地时刻的太阳位置：6 点日出、18 点日落，正午最高 65°，方位从东（90°）经南（180°）到西（270°）
 * ——与 resolveEnvironment 各时段的设计值同一套口径。
 * 手动模式里时间是主控件：拖时间，太阳跟着走。高度 / 方位滑杆是在这之上的手动微调（比如压低成冬日斜阳），
 * 再拖时间就重新按轨迹取值。夜里高度角压到滑杆下限，resolveEnvironment 会按太阳在地平线下处理。
 */
export function sunPositionAt(localHour: number): { elevationDeg: number; azimuthDeg: number } {
  const day = (localHour - SUNRISE_HOUR) / (SUNSET_HOUR - SUNRISE_HOUR);
  if (!(day > 0) || day >= 1) {
    return { elevationDeg: ENVIRONMENT_LIMITS.sunElevationDeg.min, azimuthDeg: day >= 1 ? 270 : 90 };
  }
  return {
    elevationDeg: Math.round(NOON_SUN_ELEVATION_DEG * Math.sin(Math.PI * day)),
    azimuthDeg: Math.round(90 + 180 * day)
  };
}

/**
 * 同一条太阳轨迹上不做夹紧、不取整的连续高度角（度，可为负）：18 点以后按对称的正弦落到 −65°，
 * 6 点以前同理。天空穹顶、雾色、地面色温都跟着它连续变化——sunPositionAt 是给滑杆用的离散值，
 * 夜里被压到滑杆下限 −10°，看不出"刚入夜"和"深夜"的区别。
 */
export function sunArcAt(localHour: number): number {
  const hour = Number.isFinite(localHour) ? localHour : NOON_HOUR;
  if (hour < SUNRISE_HOUR) return -NOON_SUN_ELEVATION_DEG * Math.sin((Math.PI * (SUNRISE_HOUR - hour)) / 12);
  if (hour > SUNSET_HOUR) return -NOON_SUN_ELEVATION_DEG * Math.sin((Math.PI * (hour - SUNSET_HOUR)) / 12);
  return NOON_SUN_ELEVATION_DEG * Math.sin((Math.PI * (hour - SUNRISE_HOUR)) / (SUNSET_HOUR - SUNRISE_HOUR));
}

/** 环境面板的时段快捷键：点一下把时间滑杆设到那个时刻，太阳、天空、色温随之连续变化。 */
export type EnvironmentTimePreset = { id: string; localHour: number };

export const ENVIRONMENT_TIME_PRESETS: readonly EnvironmentTimePreset[] = [
  { id: "dawn", localHour: 6.5 },
  { id: "morning", localHour: 9 },
  { id: "noon", localHour: NOON_HOUR },
  { id: "afternoon", localHour: 15 },
  { id: "dusk", localHour: 17.5 },
  { id: "evening", localHour: 19 },
  { id: "late_night", localHour: 23 }
];

/** 改手动配置里的时间：太阳高度与方位跟着时间走，其余（强度 / 天气 / 底图）不动。 */
export function manualEnvironmentAtTime(config: FloorplanEnvironmentConfig, localHour: number): FloorplanEnvironmentConfig {
  const sun = sunPositionAt(localHour);
  return manualEnvironmentConfig({ ...config, localHour, sunElevationDeg: sun.elevationDeg, sunAzimuthDeg: sun.azimuthDeg });
}

/** 手动模式附在合成输入上的附加项：整体强度倍率与底图。 */
export type ManualEnvironment = {
  intensityScale: number;
  backdrop: EnvironmentBackdrop;
};

/** 从 hass.states 里摘出来的自然光输入。每一项都可以没有。 */
export type EnvironmentInput = {
  /** sun.sun 的 state：above_horizon / below_horizon。缺省视为"没有太阳实体"，走固定预设 */
  sunState?: string | null;
  /** 太阳高度角（度）。有就参与判断是否贴近地平线 */
  sunElevationDeg?: number | null;
  /** 太阳方位角（度，北 = 0、顺时针，与 sun.sun 的 azimuth 同约定）。有就代替时段的默认方位 */
  sunAzimuthDeg?: number | null;
  /** weather.* 实体的 state */
  weatherState?: string | null;
  /** 本地时间（小时，含小数）。缺省取浏览器当前时间 */
  localHour?: number | null;
  /**
   * 存在即手动模式：上面的字段是用户设定而不是观测值——高度角直接当作太阳高度
   * （观测值只在早晚用来判夜），天光夜里也按天气调，并带底图。
   */
  manual?: ManualEnvironment;
  /** 户外环境（庭院 / 小区 / 城市……）；没有 = 默认的草坪庭院 */
  outdoor?: OutdoorSetting;
};

const finite = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

function clamp(value: number | null, min: number, max: number, fallback: number): number {
  return value === null ? fallback : Math.min(max, Math.max(min, value));
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** 户外环境只认表里的值；不是默认值才写进配置（配置里没有这一项就等于草坪庭院）。 */
function outdoorField(value: unknown): { outdoor?: OutdoorSetting } {
  const outdoor = oneOf<OutdoorSetting>(value, OUTDOOR_SETTINGS, OUTDOOR_DEFAULT);
  return outdoor === OUTDOOR_DEFAULT ? {} : { outdoor };
}

/** 地平线以下才算太阳落山；「刚升过地平线（< 2°）按夜里」这一条由 resolveEnvironment 自己判。 */
function sunStateFor(elevationDeg: number): string {
  return elevationDeg < 0 ? "below_horizon" : "above_horizon";
}

/** 手动模式除去 mode 之外的各项（都可选，补全后才有值）。 */
export type ManualEnvironmentValues = Omit<FloorplanEnvironmentConfig, "mode">;

/**
 * 把手动配置补全成每一项都有值的形态：非法值回默认，数值夹到滑杆范围内，方位按圆周角取模。
 * 清洗后的手动配置是可以直接落盘的——存下来的就是用户看到的那一组数。
 */
export function manualEnvironmentConfig(overrides: Partial<ManualEnvironmentValues> = {}): FloorplanEnvironmentConfig {
  const rawAzimuth = finite(overrides.sunAzimuthDeg);
  // 方位是圆周角：越界取模而不是夹断（370° 就是 10°）
  const azimuth = rawAzimuth === null ? MANUAL_DEFAULTS.sunAzimuthDeg : ((rawAzimuth % 360) + 360) % 360;
  return {
    mode: "manual",
    localHour: clamp(finite(overrides.localHour), ENVIRONMENT_LIMITS.localHour.min, ENVIRONMENT_LIMITS.localHour.max, MANUAL_DEFAULTS.localHour),
    sunElevationDeg: clamp(
      finite(overrides.sunElevationDeg),
      ENVIRONMENT_LIMITS.sunElevationDeg.min,
      ENVIRONMENT_LIMITS.sunElevationDeg.max,
      MANUAL_DEFAULTS.sunElevationDeg
    ),
    sunAzimuthDeg: azimuth,
    intensityScale: clamp(
      finite(overrides.intensityScale),
      ENVIRONMENT_LIMITS.intensityScale.min,
      ENVIRONMENT_LIMITS.intensityScale.max,
      MANUAL_DEFAULTS.intensityScale
    ),
    weather: oneOf(overrides.weather, ENVIRONMENT_WEATHERS, MANUAL_DEFAULTS.weather),
    backdrop: oneOf(overrides.backdrop, ENVIRONMENT_BACKDROPS, MANUAL_DEFAULTS.backdrop),
    ...outdoorField(overrides.outdoor)
  };
}

/** 容错清洗：不是对象、没写 mode 或 mode 不是 "manual" 的一律按「跟随 HA」。 */
export function normalizeEnvironmentConfig(raw: unknown): FloorplanEnvironmentConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { mode: "ha" };
  const source = raw as Record<string, unknown>;
  // 户外环境与时间 / 天气无关：跟随 HA 的配置也带着它
  if (source.mode !== "manual") return { mode: "ha", ...outdoorField(source.outdoor) };
  return manualEnvironmentConfig({
    localHour: finite(source.localHour) ?? undefined,
    sunElevationDeg: finite(source.sunElevationDeg) ?? undefined,
    sunAzimuthDeg: finite(source.sunAzimuthDeg) ?? undefined,
    intensityScale: finite(source.intensityScale) ?? undefined,
    weather: oneOf<EnvironmentWeather>(source.weather, ENVIRONMENT_WEATHERS, MANUAL_DEFAULTS.weather),
    backdrop: oneOf<EnvironmentBackdrop>(source.backdrop, ENVIRONMENT_BACKDROPS, MANUAL_DEFAULTS.backdrop),
    outdoor: typeof source.outdoor === "string" ? (source.outdoor as OutdoorSetting) : undefined
  });
}

/**
 * 配置 → 喂给 resolveEnvironment 的输入。
 *
 * 跟随 HA：原样返回 readEnvironmentInput(hass)，与没有这个功能之前完全一样。
 * 手动：不再看 hass，把时间 / 太阳高度与方位 / 天气合成为一份输入——高度角低于地平线报
 * below_horizon，其余交给 resolveEnvironment 按时段分桶（时间不在 5–20 点、高度不足 2° 都是夜里）。
 */
/** 手动天气值 → 归到同一档的 HA 天气状态。 */
const MANUAL_WEATHER_STATES: Record<EnvironmentWeather, string> = {
  sunny: "sunny",
  cloudy: "partlycloudy",
  overcast: "cloudy",
  drizzle: "drizzle",
  rainy: "rainy",
  "heavy-rain": "pouring",
  snowy: "snowy",
  fog: "fog",
  "clear-night": "clear-night"
};

export function environmentInputFor(config: FloorplanEnvironmentConfig | null | undefined, hass: unknown): EnvironmentInput | null {
  const normalized = normalizeEnvironmentConfig(config);
  // 户外环境与来源无关：两种模式都带给场景，默认值不带
  const outdoor = outdoorField(normalized.outdoor);
  if (normalized.mode !== "manual") {
    const observed = readEnvironmentInput(hass);
    return outdoor.outdoor ? { ...(observed ?? {}), ...outdoor } : observed;
  }
  const sunElevationDeg = normalized.sunElevationDeg ?? MANUAL_DEFAULTS.sunElevationDeg;
  return {
    sunState: sunStateFor(sunElevationDeg),
    sunElevationDeg,
    sunAzimuthDeg: normalized.sunAzimuthDeg,
    // 合成一个能被 classifyWeather 归回同一档的 HA 状态（HA 的 cloudy 是「阴」，手动配置里的 cloudy 是「多云」）
    weatherState: MANUAL_WEATHER_STATES[normalized.weather ?? MANUAL_DEFAULTS.weather],
    localHour: normalized.localHour,
    manual: { intensityScale: normalized.intensityScale ?? 1, backdrop: normalized.backdrop ?? "auto" },
    ...outdoor
  };
}

/**
 * 从 hass 对象里摘 sun.sun 与一枚 weather.* 实体的状态。
 * 多枚天气实体时优先 weather.home / *_home，其余按 id 排序取第一枚；unavailable / unknown 的跳过。
 * HA 演示集成的假天气（weather.demo*）只在没有真实天气时才用：它的 id 排在真实实体前面，
 * 不排除的话立体图会一直下演示的雨。
 * 两样都没有时返回 null（调用方按"没有输入"处理，走固定预设），绝不抛错。
 */
export function readEnvironmentInput(hass: unknown): EnvironmentInput | null {
  if (!hass || typeof hass !== "object") return null;
  const states = (hass as { states?: Record<string, { state?: unknown; attributes?: Record<string, unknown> }> }).states;
  if (!states || typeof states !== "object") return null;
  const sun = states["sun.sun"];
  const number = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
  const text = (value: unknown): string | null => (typeof value === "string" ? value : null);
  const rank = (id: string): number => (id === "weather.home" || id.endsWith("_home") ? 0 : 1);
  const weatherIds = Object.keys(states)
    .filter((id) => id.startsWith("weather."))
    .filter((id) => {
      const state = states[id]?.state;
      return typeof state === "string" && state !== "unavailable" && state !== "unknown";
    })
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const real = weatherIds.filter((id) => !isDemoWeather(id));
  const pool = real.length > 0 ? real : weatherIds;
  const weather = pool.length > 0 ? states[pool[0]] : undefined;
  const sunState = text(sun?.state);
  const weatherState = text(weather?.state);
  if (!sunState && !weatherState) return null;
  return {
    sunState,
    sunElevationDeg: number(sun?.attributes?.elevation),
    sunAzimuthDeg: number(sun?.attributes?.azimuth),
    weatherState
  };
}

/** 小时数 → "14:30" 这样的时刻；24 点显示成 00:00。 */
export function formatEnvironmentClock(localHour: number): string {
  const whole = Math.floor(localHour) % 24;
  const minutes = Math.round((localHour - Math.floor(localHour)) * 60);
  return `${String(whole).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}
