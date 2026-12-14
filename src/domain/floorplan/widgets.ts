/**
 * 户型图挂件的数据层：天气、正在播放、摄像头预览、能源消耗、历史事件。
 *
 * 挂件只做"把 HA 里已经有的东西搬到户型图旁边看一眼"，不改任何状态，
 * 所以这里只有两种东西：
 *   - 纯函数（从 hass.states 里挑出该显示哪些实体、怎么排）——可以单测，不碰网络；
 *   - 三个薄薄的 WS 拉取（预报 / 今日能耗 / 日志）——失败一律吞掉返回空，
 *     挂件少一块不该让整张户型图报错。
 *
 * 实体全部自动发现：用户没有配置任何东西，插上就有。挑不到（没装天气集成、
 * 没有摄像头）时挂件显示"没有可显示的内容"而不是空白。
 */

export type WidgetEntity = {
  entity_id?: string;
  state?: string;
  attributes?: Record<string, unknown>;
};

export type WidgetHass = {
  states?: Record<string, WidgetEntity>;
  callWS?: <T = unknown>(message: Record<string, unknown>) => Promise<T>;
  /** HA 前端连接对象：只用到 subscribeMessage（订阅预报），老版本没有也认。 */
  connection?: {
    subscribeMessage?: (
      callback: (message: unknown) => void,
      subscription: Record<string, unknown>
    ) => Promise<unknown>;
  };
  auth?: unknown;
  config?: { unit_system?: { temperature?: string; wind_speed?: string } };
};

/** 一次展示的上限：挂件是"看一眼"，不是完整列表。 */
const MAX_MEDIA = 6;
const MAX_CAMERAS = 6;
const MAX_ENERGY = 8;
const MAX_EVENTS = 30;
const MAX_FORECAST_DAYS = 5;
/** 事件回看多久。6 小时够回答"刚才家里发生了什么"。 */
const EVENT_WINDOW_HOURS = 6;
/** 订阅式预报的等待上限：订阅是长连接语义，后端不推就永远等下去。 */
const FORECAST_TIMEOUT_MS = 4000;

// ---------------- 天气 ----------------

export type WeatherNow = {
  entityId: string;
  name: string;
  /** HA 天气状态原文（sunny / cloudy…），渲染层走 stateText 本地化 */
  condition: string;
  temperature: number | null;
  humidity: number | null;
  windSpeed: number | null;
  windSpeedUnit?: string;
  unit: string;
  /** 体感温度（HA 的 apparent_temperature），集成没给就是 null */
  feelsLike: number | null;
  /** 气压与单位（hPa / inHg） */
  pressure: number | null;
  pressureUnit: string;
  /** 来自 HA 演示集成的假天气：界面要标出来，免得被当成当地天气（缺省按 false） */
  demo?: boolean;
};

export type ForecastDay = {
  /** ISO 时间戳（HA 给的是当天正午 UTC） */
  datetime: string;
  condition: string;
  high: number | null;
  low: number | null;
  /** 降水概率 0-100，没有就是 null */
  precipitation: number | null;
};

/** HA 的 demo 集成给的假天气，实体 id 以 `weather.demo` 开头。 */
export function isDemoWeather(entityId: string): boolean {
  return entityId.startsWith("weather.demo");
}

/**
 * 挑一个天气实体：优先 HA 设为"家"的（`weather.home`），其次是真实的天气服务，
 * 只有演示天气时才用它（开发板没接天气服务时就是这种情况）。
 * 同一档里取 id 最短的（通常是最先装的那个），id 同长按字母序。
 */
export function pickWeatherEntity(hass: WidgetHass | undefined): string | null {
  const ids = Object.keys(hass?.states ?? {}).filter((id) => id.startsWith("weather."));
  if (ids.length === 0) return null;
  const home = ids.find((id) => id === "weather.home");
  if (home) return home;
  const real = ids.filter((id) => !isDemoWeather(id));
  const pool = real.length > 0 ? real : ids;
  return pool.sort((a, b) => a.length - b.length || a.localeCompare(b))[0] ?? null;
}

/** 紧凑写法用的温度单位：单位是华氏就写 °F，其余一律 °C（HA 的单位制跟着家庭所在国家走）。 */
export function temperatureSymbol(unit: string): "°C" | "°F" {
  return /f/i.test(unit) ? "°F" : "°C";
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function readWeatherNow(hass: WidgetHass | undefined, entityId: string): WeatherNow | null {
  const entity = hass?.states?.[entityId];
  if (!entity) return null;
  const attributes = entity.attributes ?? {};
  const unit = typeof attributes.temperature_unit === "string" ? attributes.temperature_unit : "°C";
  return {
    entityId,
    name: typeof attributes.friendly_name === "string" && attributes.friendly_name ? attributes.friendly_name : entityId,
    condition: typeof entity.state === "string" ? entity.state : "",
    temperature: num(attributes.temperature),
    humidity: num(attributes.humidity),
    windSpeed: num(attributes.wind_speed),
    windSpeedUnit:
      typeof attributes.wind_speed_unit === "string" && attributes.wind_speed_unit
        ? attributes.wind_speed_unit
        : typeof hass?.config?.unit_system?.wind_speed === "string" && hass.config.unit_system.wind_speed
          ? hass.config.unit_system.wind_speed
          : "km/h",
    unit,
    feelsLike: num(attributes.apparent_temperature),
    pressure: num(attributes.pressure),
    pressureUnit: typeof attributes.pressure_unit === "string" && attributes.pressure_unit ? attributes.pressure_unit : "hPa",
    demo: isDemoWeather(entityId)
  };
}

/**
 * 把 `weather/get_forecasts` 的返回值摊平成日期列表。
 *
 * HA 的返回形状是 `{ "<entity_id>": { forecast: [...] } }`；旧版本没有 forecast_type 参数时
 * 直接给 `{ forecast: [...] }`。两种都收，脏数据（不是数组、缺字段）一律丢弃而不是抛。
 */
export function normalizeForecast(raw: unknown, limit = MAX_FORECAST_DAYS): ForecastDay[] {
  const list = extractForecastList(raw);
  const days: ForecastDay[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const datetime = typeof item.datetime === "string" ? item.datetime : "";
    if (!datetime) continue;
    days.push({
      datetime,
      condition: typeof item.condition === "string" ? item.condition : "",
      high: num(item.temperature),
      low: num(item.templow),
      precipitation: num(item.precipitation_probability)
    });
    if (days.length >= limit) break;
  }
  return days;
}

function extractForecastList(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (!raw || typeof raw !== "object") return [];
  const record = raw as Record<string, unknown>;
  // `{ forecast: [...] }`（旧版单实体形状）
  if (Array.isArray(record.forecast)) return record.forecast;
  // `{ "<entity_id>": { forecast: [...] } }`（当前形状）
  for (const value of Object.values(record)) {
    if (value && typeof value === "object") {
      const nested = (value as Record<string, unknown>).forecast;
      if (Array.isArray(nested)) return nested;
    }
  }
  return [];
}

/**
 * 拉天气预报，优先订阅式接口、失败退回一次性查询。
 *
 * 为什么首选 `weather/subscribe_forecast`：HA 2026.10 的前端已经不再注册
 * `weather/get_forecasts` 这个 WS 命令（实测三种 forecast_type 都回
 * "Unknown command."），继续发它只会白白多等一轮超时。订阅式接口现在还在，
 * 返回的 `{ type, forecast: [...] }` 形状与一次性查询一致，摊平逻辑不用改。
 *
 * 订阅是"推"语义：第一次回调就是全量预报，拿到就退订，不留长连接。
 * 两个通道都拿不到就返回空数组——挂件少一条预报不该让整张户型图报错。
 */
export async function fetchWeatherForecast(hass: WidgetHass | undefined, entityId: string): Promise<ForecastDay[]> {
  const subscribed = await subscribeForecast(hass, entityId, "daily");
  if (subscribed !== null) return normalizeForecast(subscribed);
  if (!hass?.callWS) return [];
  try {
    const raw = await hass.callWS({ type: "weather/get_forecasts", entity_id: entityId, forecast_type: "daily" });
    return normalizeForecast(raw);
  } catch {
    // 更老的 HA 连 forecast_type 参数都不认：去掉参数再试一次
    try {
      const raw = await hass.callWS({ type: "weather/get_forecasts", entity_id: entityId });
      return normalizeForecast(raw);
    } catch {
      return [];
    }
  }
}

/** 订阅一次预报并立即退订；通道不可用（没有 connection / 抛错 / 超时）返回 null。 */
function subscribeForecast(
  hass: WidgetHass | undefined,
  entityId: string,
  forecastType: "daily" | "hourly"
): Promise<unknown | null> {
  const connection = hass?.connection;
  const subscribe = connection?.subscribeMessage;
  if (!connection || !subscribe) return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    let unsubscribe: unknown = null;
    const finish = (value: unknown | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // 退订必须是 Promise：HA 2026 里 subscribeMessage 返回的是 Promise<unsubscribe>
      void Promise.resolve(unsubscribe)
        .then((fn) => (typeof fn === "function" ? (fn as () => void)() : undefined))
        .catch(() => undefined);
      resolve(value);
    };
    // 订阅是长连接语义：后端不推就永远等下去，必须自己兜一个上限
    const timer = setTimeout(() => finish(null), FORECAST_TIMEOUT_MS);
    try {
      // 必须带 this 调用：HA 的 subscribeMessage 内部走 this._subscribeMessage，
      // 摘下来直接调用会 TypeError，错误还会被这里的 catch 吞掉变成"退回一次性查询"。
      void Promise.resolve(
        subscribe.call(connection, (message: unknown) => finish(message), {
          type: "weather/subscribe_forecast",
          entity_id: entityId,
          forecast_type: forecastType
        })
      ).then(
        (fn) => {
          if (settled) {
            if (typeof fn === "function") (fn as () => void)();
            return;
          }
          unsubscribe = fn;
        },
        () => finish(null)
      );
    } catch {
      finish(null);
    }
  });
}

// ---------------- 正在播放 ----------------

export type MediaItem = {
  entityId: string;
  name: string;
  /** HA 状态原文（playing / paused / idle…） */
  state: string;
  title: string;
  artist: string;
  album: string;
  /** 封面图（HA 相对路径，如 `/api/media_player_proxy/…`） */
  picture: string | null;
  playing: boolean;
  /** 音量 0-100，没有就 null */
  volume: number | null;
  /** 播放 / 暂停有一个能发才 true：点了会 404 的按钮不该画出来 */
  canToggle: boolean;
  canNext: boolean;
  canPrev: boolean;
  canVolume: boolean;
  /** 播放进度（秒）与总时长（秒）；流媒体没有时长就是 null */
  position: number | null;
  duration: number | null;
  /** HA 最后一次更新 media_position 的时间，用来在播放中推算当前进度 */
  positionAt: string | null;
};

/** HA media_player 的 supported_features 位。 */
const MEDIA_PAUSE = 1;
const MEDIA_VOLUME_SET = 4;
const MEDIA_PREVIOUS_TRACK = 16;
const MEDIA_NEXT_TRACK = 32;
const MEDIA_PLAY = 16384;

function mediaItemOf(entityId: string, entity: WidgetEntity): MediaItem {
  const attributes = entity.attributes ?? {};
  const features = typeof attributes.supported_features === "number" ? attributes.supported_features : 0;
  const volumeLevel = num(attributes.volume_level);
  return {
    entityId,
    name: typeof attributes.friendly_name === "string" && attributes.friendly_name ? attributes.friendly_name : entityId,
    state: typeof entity.state === "string" ? entity.state : "",
    title: typeof attributes.media_title === "string" ? attributes.media_title : "",
    artist: typeof attributes.media_artist === "string" ? attributes.media_artist : "",
    album: typeof attributes.media_album_name === "string" ? attributes.media_album_name : "",
    picture: typeof attributes.entity_picture === "string" && attributes.entity_picture ? attributes.entity_picture : null,
    playing: entity.state === "playing",
    volume: volumeLevel === null ? null : Math.round(volumeLevel * 100),
    canToggle: (features & (MEDIA_PAUSE | MEDIA_PLAY)) !== 0,
    canNext: (features & MEDIA_NEXT_TRACK) !== 0,
    canPrev: (features & MEDIA_PREVIOUS_TRACK) !== 0,
    canVolume: (features & MEDIA_VOLUME_SET) !== 0,
    position: num(attributes.media_position),
    duration: num(attributes.media_duration),
    positionAt: typeof attributes.media_position_updated_at === "string" ? attributes.media_position_updated_at : null
  };
}

/**
 * 正在播放 / 刚暂停的播放器，正在播放的排前面。
 *
 * 只收 playing / paused / buffering：idle、off、standby 的播放器放进"正在播放"里是噪音。
 */
export function listPlayingMedia(hass: WidgetHass | undefined, limit = MAX_MEDIA): MediaItem[] {
  const states = hass?.states ?? {};
  const items: MediaItem[] = [];
  for (const [entityId, entity] of Object.entries(states)) {
    if (!entityId.startsWith("media_player.")) continue;
    const state = entity.state;
    if (state !== "playing" && state !== "paused" && state !== "buffering") continue;
    items.push(mediaItemOf(entityId, entity));
  }
  return items
    .sort((left, right) => Number(right.playing) - Number(left.playing) || left.name.localeCompare(right.name, "zh-Hans-CN"))
    .slice(0, limit);
}

// ---------------- 摄像头 ----------------

export type CameraItem = {
  entityId: string;
  name: string;
  /** 快照地址：HA 侧已带鉴权，直接放 <img src> */
  src: string;
  available: boolean;
};

/**
 * 摄像头快照地址。
 *
 * `camera_proxy` 是 REST 接口：`token` 必须用**实体属性里的 `access_token`**
 * （HA 给每个摄像头签发的长期令牌），不能用 `hass.auth.accessToken`——后者是
 * 用户登录态的 JWT，放在 query 里 HA 直接回 403，而且它会随会话过期。
 * `stamp` 是为了破浏览器的图片缓存——同一地址第二次请求拿到的是旧画面。
 */
export function cameraSnapshotUrl(entityId: string, token: string | null, stamp: number): string {
  const params = new URLSearchParams();
  if (token) params.set("token", token);
  params.set("_t", String(stamp));
  return `/api/camera_proxy/${encodeURIComponent(entityId)}?${params.toString()}`;
}

/** 实体属性里的摄像头令牌；没有（集成不支持快照）就返回 null，地址退化成不带 token。 */
export function cameraTokenOf(entity: WidgetEntity | undefined): string | null {
  const token = entity?.attributes?.access_token;
  return typeof token === "string" && token ? token : null;
}

export function listCameras(hass: WidgetHass | undefined, stamp = Date.now(), limit = MAX_CAMERAS): CameraItem[] {
  const states = hass?.states ?? {};
  const items: CameraItem[] = [];
  for (const [entityId, entity] of Object.entries(states)) {
    if (!entityId.startsWith("camera.")) continue;
    if (entity.state === "unavailable") continue;
    const attributes = entity.attributes ?? {};
    items.push({
      entityId,
      name: typeof attributes.friendly_name === "string" && attributes.friendly_name ? attributes.friendly_name : entityId,
      src: cameraSnapshotUrl(entityId, cameraTokenOf(entity), stamp),
      available: true
    });
  }
  return items.sort((left, right) => left.name.localeCompare(right.name, "zh-Hans-CN")).slice(0, limit);
}

// ---------------- 能源 ----------------

export type EnergyItem = {
  entityId: string;
  name: string;
  kind: "power" | "energy";
  value: number;
  unit: string;
  available: boolean;
};

/** `device_class` 为 power / energy 的传感器：HA 的能源面板用的就是这一套。 */
export function listEnergySensors(hass: WidgetHass | undefined, limit = MAX_ENERGY): EnergyItem[] {
  const states = hass?.states ?? {};
  const items: EnergyItem[] = [];
  for (const [entityId, entity] of Object.entries(states)) {
    const attributes = entity.attributes ?? {};
    const deviceClass = attributes.device_class;
    if (deviceClass !== "power" && deviceClass !== "energy") continue;
    // 空状态要显式挡掉：Number("") 是 0，会让一个还没上报的传感器显示成"0 W"
    const raw = entity.state;
    if (typeof raw !== "string" || raw.trim() === "") continue;
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;
    items.push({
      entityId,
      name: typeof attributes.friendly_name === "string" && attributes.friendly_name ? attributes.friendly_name : entityId,
      kind: deviceClass,
      value,
      unit: typeof attributes.unit_of_measurement === "string" ? attributes.unit_of_measurement : "",
      available: entity.state !== "unavailable"
    });
  }
  // 功率排前面（"现在用了多少"比"累计用了多少"更想一眼看到），同类里数值大的在前
  return items
    .sort((left, right) => {
      if (left.kind !== right.kind) return left.kind === "power" ? -1 : 1;
      return right.value - left.value;
    })
    .slice(0, limit);
}

/** 功率/能量的换算表：单位（不分大小写）→ 折成基本单位（功率 W、能量 kWh）的倍数。 */
const POWER_UNIT_FACTOR: Record<string, number> = { w: 1, kw: 1000, mw: 1_000_000 };
const ENERGY_UNIT_FACTOR: Record<string, number> = {
  kwh: 1,
  wh: 0.001,
  mwh: 1000,
  // 焦耳、卡路里这类非电力单位 HA 里偶尔出现，折算后也能和 kWh 传感器放在一起比
  mj: 1 / 3.6,
  kj: 1 / 3600,
  cal: 1.162222e-6,
  kcal: 1.162222e-3
};

/**
 * 把功率 / 能量读数折成基本单位（功率 → W，能量 → kWh），让不同单位的传感器能放在同一根条上比。
 * 单位是空的或认不出来就返回 null：宁可不画条，也不按原值硬比（1 kW 会被 500 W 压成一小截）。
 */
export function energyBase(value: number, unit: string, kind: "power" | "energy"): number | null {
  if (!Number.isFinite(value) || !kind) return null;
  const key = unit.trim().toLowerCase();
  const table = kind === "power" ? POWER_UNIT_FACTOR : ENERGY_UNIT_FACTOR;
  const factor = table[key];
  if (factor === undefined) return null;
  return value * factor;
}

/**
 * 今日能耗（kWh）：用 recorder 的统计接口对 energy 传感器求"今日变化量"。
 *
 * `types: ["change"]` 给的是每个统计周期内的增量，不是自统计起点的累计值——
 * 后者要自己拿今天第一项减去昨天最后一项，还得处理跨天补数据，不如 change 直接。
 * 拿不到统计（HA 没开 recorder、传感器没 state_class）就返回 null，挂件显示"—"而不是 0。
 *
 * `units`（entity_id → 单位）给了就把每个传感器的增量先折成 kWh 再相加：
 * 一个 kWh 传感器配一个 Wh 传感器时直接相加，今日用电会多算一千倍。
 */
export async function fetchEnergyToday(
  hass: WidgetHass | undefined,
  entityIds: string[],
  units: Record<string, string> = {}
): Promise<number | null> {
  if (!hass?.callWS || entityIds.length === 0) return null;
  const start = startOfLocalDay(new Date());
  try {
    const raw = await hass.callWS({
      type: "recorder/statistics_during_period",
      start_time: start.toISOString(),
      end_time: new Date().toISOString(),
      statistic_ids: entityIds,
      period: "hour",
      types: ["change"]
    });
    let total = 0;
    let seen = false;
    for (const [entityId, rows] of Object.entries(asRecord(raw))) {
      if (!Array.isArray(rows)) continue;
      const unit = units[entityId] ?? "";
      for (const row of rows) {
        const change = num(asRecord(row).change);
        if (change === null) continue;
        total += energyBase(change, unit, "energy") ?? change;
        seen = true;
      }
    }
    return seen ? total : null;
  } catch {
    return null;
  }
}

function startOfLocalDay(now: Date): Date {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  return start;
}

// ---------------- 历史事件 ----------------

export type LogEvent = {
  when: string;
  name: string;
  message: string;
  entityId: string | null;
  state: string | null;
};

/**
 * 最近几小时的日志（logbook）。
 *
 * 日志只记"谁在什么时候变成了什么状态"，正好回答"刚才家里怎么了"。
 * 拿到的是全屋事件，limit 截断前先按时间倒序——logbook 返回的是正序。
 */
export async function fetchRecentEvents(
  hass: WidgetHass | undefined,
  hours = EVENT_WINDOW_HOURS,
  limit = MAX_EVENTS
): Promise<LogEvent[]> {
  if (!hass?.callWS) return [];
  const end = new Date();
  const start = new Date(end.getTime() - hours * 3600_000);
  try {
    const raw = await hass.callWS({
      type: "logbook/get_events",
      start_time: start.toISOString(),
      end_time: end.toISOString()
    });
    if (!Array.isArray(raw)) return [];
    const events: LogEvent[] = [];
    for (const entry of raw) {
      const item = asRecord(entry);
      const when = typeof item.when === "string" ? item.when : "";
      if (!when) continue;
      events.push({
        when,
        name: typeof item.name === "string" ? item.name : "",
        message: typeof item.message === "string" ? item.message : "",
        entityId: typeof item.entity_id === "string" ? item.entity_id : null,
        state: typeof item.state === "string" ? item.state : null
      });
    }
    return events.sort((left, right) => right.when.localeCompare(left.when)).slice(0, limit);
  } catch {
    return [];
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}
