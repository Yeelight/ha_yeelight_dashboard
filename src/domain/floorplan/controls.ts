/**
 * 户型图上的"设备快捷操作"模型：把一个 HA 实体折成几条可以直接点的控件。
 *
 * 为什么需要这一层：
 * HA 原生详情（more-info）是通用对话框——每个域一张卡片，样式跟随 HA 主题，
 * 放在户型图上既不搭也不顺手（灯要拖两个滑杆还得先点开）。户型图需要的是
 * "点图上的灯 → 立刻开关 / 调亮度 / 调色温"这种就地操作。
 *
 * 这里只产出**描述**（要画什么、调哪个服务），不碰 DOM、不发请求：
 * 渲染在 components/device-sheet.ts，发请求在 domain/actions.ts。
 * 纯函数 → 可以单测，也避免"面板里能调的服务其实这个实体不支持"这类错位：
 * 每个控件都按实体真实能力（supported_features / supported_color_modes）生成。
 *
 * 不认识的域不产出控件，只给一行状态说明 + 「详情」入口：
 * 白名单永远追不上 HA 的集成数量，宁可少画，也不要画一个点了没反应的按钮。
 */

/** 发一次服务调用所需的全部信息。 */
export type ServiceCallSpec = {
  domain: string;
  service: string;
  data?: Record<string, unknown>;
};

export type ControlAction = {
  id: string;
  icon: string;
  label: string;
  call: ServiceCallSpec;
  /** 当前是否处于"已生效"状态（例如空调当前就是这个模式） */
  active?: boolean;
};

export type ControlDescriptor =
  | {
      kind: "toggle";
      id: string;
      icon: string;
      label: string;
      on: boolean;
      call: ServiceCallSpec;
      /** 状态圆的着色（彩光灯用当前灯色）；不写就是主题的亮灯色 */
      tint?: string;
    }
  | {
      kind: "actions";
      id: string;
      label: string;
      actions: ControlAction[];
    }
  | {
      kind: "slider";
      id: string;
      icon: string;
      label: string;
      value: number;
      min: number;
      max: number;
      step: number;
      /** 把数值写成给人看的文本（"50%" / "2700K" / "24°"） */
      format: (value: number) => string;
      call: (value: number) => ServiceCallSpec;
      /** 数值当前不生效（例如灯正处在彩光模式，色温只是上次留下的值）：滑杆照给，读数写「—」 */
      inactive?: boolean;
    }
  | {
      kind: "choice";
      id: string;
      icon: string;
      label: string;
      value: string;
      options: Array<{ value: string; label: string }>;
      call: (value: string) => ServiceCallSpec;
    }
  | {
      kind: "color";
      id: string;
      icon: string;
      label: string;
      /** "#rrggbb" */
      value: string;
      presets: string[];
      call: (hex: string) => ServiceCallSpec;
    }
  | {
      kind: "camera";
      id: string;
      label: string;
      /** 快照地址（HA 的 camera_proxy，带访问令牌） */
      src: string;
    }
  | {
      kind: "note";
      id: string;
      icon: string;
      label: string;
      text: string;
      /**
       * 需要本地化的 HA 状态原文（天气状况等）。
       * 有它时 `text` 只放数值部分，渲染时拼成「本地化状态 · 数值」。
       */
      state?: string;
    };

/** 只读 hass.states 的最小结构（测试时好造）。 */
export type ControlHass = {
  states?: Record<string, { state?: string; attributes?: Record<string, unknown> }>;
};

/** 常用彩色预设：够日常调光，又不至于把面板塞满。 */
const COLOR_PRESETS = ["#ff3b30", "#ff9500", "#ffd60a", "#34c759", "#32ade6", "#0a84ff", "#bf5af2", "#ff375f"];

// ---- HA 的 supported_features 位掩码（只列这里用得到的） ----
const COVER_OPEN = 1;
const COVER_CLOSE = 2;
const COVER_SET_POSITION = 4;
const COVER_STOP = 8;

const CLIMATE_TARGET_TEMPERATURE = 1;

const MEDIA_PAUSE = 1;
const MEDIA_VOLUME_SET = 4;
const MEDIA_PREVIOUS_TRACK = 16;
const MEDIA_NEXT_TRACK = 32;
const MEDIA_TURN_ON = 128;
const MEDIA_TURN_OFF = 256;
const MEDIA_STOP = 4096;
const MEDIA_PLAY = 16384;

const FAN_SET_SPEED = 1;

const HUMIDIFIER_SET_HUMIDITY = 1;

const VALVE_OPEN = 1;
const VALVE_CLOSE = 2;
const VALVE_SET_POSITION = 4;
const VALVE_STOP = 8;

function num(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function features(attributes: Record<string, unknown>): number {
  return num(attributes.supported_features, 0);
}

function supportsMode(modes: unknown, mode: string): boolean {
  return Array.isArray(modes) && modes.includes(mode);
}

const percent = (value: number): string => `${Math.round(value)}%`;

/**
 * 一个实体在户型图上能画哪些控件。
 *
 * 实体不存在或不可用时返回空数组：面板会退化成"设备不可用 + 去绑定"，
 * 不画任何点了会失败的按钮。
 */
export function describeControls(hass: ControlHass | undefined, entityId: string): ControlDescriptor[] {
  const state = hass?.states?.[entityId];
  if (!state) return [];
  const raw = typeof state.state === "string" ? state.state : "";
  if (raw === "unavailable" || raw === "") return [];
  const domain = entityId.split(".")[0] ?? "";
  const attributes = state.attributes ?? {};
  const bits = features(attributes);

  switch (domain) {
    case "light":
      return lightControls(raw, attributes);
    case "switch":
    case "input_boolean":
      return [toggle("power", "mdi:power", raw === "on", domain, raw === "on" ? "turn_off" : "turn_on")];
    case "fan":
      return fanControls(raw, attributes, bits);
    case "cover":
      return coverControls(raw, attributes, bits);
    case "climate":
    case "water_heater":
      return climateControls(raw, attributes, bits, domain);
    case "media_player":
      return mediaControls(raw, attributes, bits);
    case "humidifier":
      return humidifierControls(raw, attributes, bits);
    case "vacuum":
      return vacuumControls(raw);
    case "valve":
      return valveControls(raw, attributes, bits);
    case "siren":
      return [toggle("power", "mdi:alarm-light-outline", raw === "on", "siren", raw === "on" ? "turn_off" : "turn_on")];
    case "lock":
      return [
        toggle("lock", raw === "locked" ? "mdi:lock" : "mdi:lock-open", raw === "locked", "lock", raw === "locked" ? "unlock" : "lock")
      ];
    case "scene":
    case "script":
    case "automation":
      return [
        {
          kind: "actions",
          id: "activate",
          label: "activate",
          actions: [
            {
              id: "run",
              icon: "mdi:play",
              label: "activate",
              call: { domain, service: domain === "automation" ? "trigger" : "turn_on" }
            }
          ]
        }
      ];
    case "button":
    case "input_button":
      return [
        {
          kind: "actions",
          id: "press",
          label: "press",
          // input_button 的服务在 input_button 域下，发 button.press 会 404
          actions: [{ id: "press", icon: "mdi:gesture-tap-button", label: "press", call: { domain, service: "press" } }]
        }
      ];
    case "camera":
      return [cameraControl(entityId, attributes)];
    case "weather":
      return [note("weather", "mdi:weather-partly-cloudy", "weather", weatherText(attributes), raw)];
    default:
      // 未知域：只给一行本地化状态说明，不画任何点了会失败的按钮
      return [note("state", "mdi:information-outline", "state", "", raw)];
  }
}

function toggle(id: string, icon: string, on: boolean, domain: string, service: string): ControlDescriptor {
  return { kind: "toggle", id, icon, label: id, on, call: { domain, service } };
}

function note(id: string, icon: string, label: string, text: string, state?: string): ControlDescriptor {
  return { kind: "note", id, icon, label, text, state };
}

function lightControls(raw: string, attributes: Record<string, unknown>): ControlDescriptor[] {
  const on = raw === "on";
  const modes = attributes.supported_color_modes;
  const canBrightness = attributes.brightness !== undefined || supportsMode(modes, "brightness");
  const canColorTemp = supportsMode(modes, "color_temp") || attributes.color_temp_kelvin !== undefined;
  const canColor =
    supportsMode(modes, "rgb") ||
    supportsMode(modes, "rgbw") ||
    supportsMode(modes, "rgbww") ||
    supportsMode(modes, "hs") ||
    supportsMode(modes, "xy");

  const controls: ControlDescriptor[] = [toggle("power", "mdi:power", on, "light", on ? "turn_off" : "turn_on")];
  const mode = String(attributes.color_mode ?? "");
  // 彩光模式下色温只是上次留下的记忆：滑杆照给（拖一下就切回白光），但不冒充当前状态
  const inColorMode = mode !== "" && mode !== "color_temp" && mode !== "brightness";
  const rgb = Array.isArray(attributes.rgb_color) ? (attributes.rgb_color as unknown[]).slice(0, 3) : [];
  if (on && inColorMode && rgb.length === 3 && rgb.every((value) => Number.isFinite(Number(value)))) {
    (controls[0] as Extract<ControlDescriptor, { kind: "toggle" }>).tint = `rgb(${rgb.map((value) => Math.round(Number(value))).join(", ")})`;
  }

  if (canBrightness) {
    const brightness = num(attributes.brightness, on ? 255 : 0);
    controls.push({
      kind: "slider",
      id: "brightness",
      icon: "mdi:brightness-6",
      label: "brightness",
      value: Math.round((brightness / 255) * 100),
      min: 1,
      max: 100,
      step: 1,
      format: percent,
      // 关着的灯没有「当前亮度」：读数写「—」、轨道空着；拖动仍然直接开灯
      ...(on ? {} : { inactive: true }),
      // brightness_pct 语义上就是"百分之几"，比 0-255 的 brightness 好读也好拖
      call: (value) => ({ domain: "light", service: "turn_on", data: { brightness_pct: Math.round(value) } })
    });
  }

  if (canColorTemp) {
    const min = num(attributes.min_color_temp_kelvin, 2000);
    const max = num(attributes.max_color_temp_kelvin, 6500);
    const current = num(attributes.color_temp_kelvin, Math.round((min + max) / 2));
    controls.push({
      kind: "slider",
      id: "color_temp",
      icon: "mdi:thermometer",
      label: "color_temp",
      value: Math.min(max, Math.max(min, current)),
      min,
      max,
      step: 50,
      format: (value) => `${Math.round(value)}K`,
      // 彩光模式、或者灯根本没开：读数写「—」。否则同一面板里亮度 0% 配一条饱满的色温轨道，自相矛盾
      ...(inColorMode || !on ? { inactive: true } : {}),
      call: (value) => ({ domain: "light", service: "turn_on", data: { color_temp_kelvin: Math.round(value) } })
    });
  }

  if (canColor) {
    controls.push({
      kind: "color",
      id: "color",
      icon: "mdi:palette",
      label: "color",
      value: hexOf(attributes.rgb_color),
      presets: COLOR_PRESETS,
      call: (hex) => ({ domain: "light", service: "turn_on", data: { rgb_color: hexToRgb(hex) } })
    });
  }

  return controls;
}

function fanControls(raw: string, attributes: Record<string, unknown>, bits: number): ControlDescriptor[] {
  const on = raw === "on";
  const controls: ControlDescriptor[] = [toggle("power", "mdi:power", on, "fan", on ? "turn_off" : "turn_on")];
  if (bits & FAN_SET_SPEED) {
    const current = num(attributes.percentage, on ? 100 : 0);
    controls.push({
      kind: "slider",
      id: "speed",
      icon: "mdi:fan",
      label: "speed",
      value: current,
      min: 0,
      max: 100,
      step: 1,
      format: percent,
      call: (value) => ({ domain: "fan", service: "set_percentage", data: { percentage: Math.round(value) } })
    });
  }
  return controls;
}

function coverControls(raw: string, attributes: Record<string, unknown>, bits: number): ControlDescriptor[] {
  const actions: ControlAction[] = [];
  if (bits & COVER_OPEN) {
    actions.push({ id: "open", icon: "mdi:arrow-up", label: "open", call: { domain: "cover", service: "open_cover" }, active: raw === "open" });
  }
  if (bits & COVER_CLOSE) {
    actions.push({ id: "close", icon: "mdi:arrow-down", label: "close", call: { domain: "cover", service: "close_cover" }, active: raw === "closed" });
  }
  if (bits & COVER_STOP) {
    actions.push({ id: "stop", icon: "mdi:stop", label: "stop", call: { domain: "cover", service: "stop_cover" } });
  }
  const controls: ControlDescriptor[] = actions.length ? [{ kind: "actions", id: "cover", label: "cover", actions }] : [];
  if (bits & COVER_SET_POSITION) {
    controls.push({
      kind: "slider",
      id: "position",
      icon: "mdi:curtains",
      label: "position",
      value: num(attributes.current_position, raw === "open" ? 100 : 0),
      min: 0,
      max: 100,
      step: 1,
      format: percent,
      call: (value) => ({ domain: "cover", service: "set_cover_position", data: { position: Math.round(value) } })
    });
  }
  // 老集成不上报 supported_features：至少给一个开关，别让窗帘点开只有一行字
  if (!controls.length) {
    controls.push(toggle("power", "mdi:curtains", raw === "open" || raw === "opening", "cover", raw === "open" || raw === "opening" ? "close_cover" : "open_cover"));
  }
  return controls;
}

function climateControls(raw: string, attributes: Record<string, unknown>, bits: number, domain: string): ControlDescriptor[] {
  const controls: ControlDescriptor[] = [];
  const modes = Array.isArray(attributes.hvac_modes) ? attributes.hvac_modes.filter((mode): mode is string => typeof mode === "string") : [];
  if (modes.length > 1) {
    controls.push({
      kind: "choice",
      id: "mode",
      icon: "mdi:thermostat",
      label: "mode",
      value: raw,
      options: modes.map((mode) => ({ value: mode, label: mode })),
      call: (value) => ({ domain, service: "set_hvac_mode", data: { hvac_mode: value } })
    });
  }
  if (bits & CLIMATE_TARGET_TEMPERATURE) {
    const min = num(attributes.min_temp, 7);
    const max = num(attributes.max_temp, 35);
    const step = num(attributes.target_temp_step, 0.5) || 0.5;
    controls.push({
      kind: "slider",
      id: "target_temp",
      icon: "mdi:thermometer",
      label: "target_temp",
      value: Math.min(max, Math.max(min, num(attributes.temperature, num(attributes.current_temperature, min)))),
      min,
      max,
      step,
      format: (value) => `${Number(value.toFixed(1))}°`,
      call: (value) => ({ domain, service: "set_temperature", data: { temperature: Number(value.toFixed(1)) } })
    });
  }
  if (!controls.length) {
    controls.push(note("state", "mdi:thermostat", "state", "", raw));
  }
  return controls;
}

function mediaControls(raw: string, attributes: Record<string, unknown>, bits: number): ControlDescriptor[] {
  const controls: ControlDescriptor[] = [];
  const title = str(attributes.media_title);
  const artist = str(attributes.media_artist);
  if (title) controls.push(note("now_playing", "mdi:music-note", "now_playing", artist ? `${title} · ${artist}` : title));

  const actions: ControlAction[] = [];
  if (bits & MEDIA_TURN_ON && (raw === "off" || raw === "standby")) {
    actions.push({ id: "on", icon: "mdi:power", label: "turn_on", call: { domain: "media_player", service: "turn_on" } });
  }
  if (bits & MEDIA_PREVIOUS_TRACK) {
    actions.push({ id: "prev", icon: "mdi:skip-previous", label: "previous", call: { domain: "media_player", service: "media_previous_track" } });
  }
  if (raw === "playing" && bits & MEDIA_PAUSE) {
    actions.push({ id: "pause", icon: "mdi:pause", label: "pause", call: { domain: "media_player", service: "media_pause" } });
  } else if (bits & MEDIA_PLAY) {
    actions.push({ id: "play", icon: "mdi:play", label: "play", call: { domain: "media_player", service: "media_play" } });
  }
  if (bits & MEDIA_NEXT_TRACK) {
    actions.push({ id: "next", icon: "mdi:skip-next", label: "next", call: { domain: "media_player", service: "media_next_track" } });
  }
  if (bits & MEDIA_STOP && raw === "playing") {
    actions.push({ id: "stop", icon: "mdi:stop", label: "stop", call: { domain: "media_player", service: "media_stop" } });
  }
  if (bits & MEDIA_TURN_OFF && raw !== "off") {
    actions.push({ id: "off", icon: "mdi:power-off", label: "turn_off", call: { domain: "media_player", service: "turn_off" } });
  }
  if (actions.length) controls.push({ kind: "actions", id: "transport", label: "transport", actions });

  if (bits & MEDIA_VOLUME_SET) {
    controls.push({
      kind: "slider",
      id: "volume",
      icon: "mdi:volume-high",
      label: "volume",
      value: Math.round(num(attributes.volume_level, 0) * 100),
      min: 0,
      max: 100,
      step: 1,
      format: percent,
      call: (value) => ({ domain: "media_player", service: "volume_set", data: { volume_level: Number((value / 100).toFixed(2)) } })
    });
  }
  if (!controls.length) controls.push(note("state", "mdi:play-circle-outline", "state", "", raw));
  return controls;
}

function humidifierControls(raw: string, attributes: Record<string, unknown>, bits: number): ControlDescriptor[] {
  const on = raw === "on";
  const controls: ControlDescriptor[] = [toggle("power", "mdi:air-humidifier", on, "humidifier", on ? "turn_off" : "turn_on")];
  const modes = Array.isArray(attributes.available_modes) ? attributes.available_modes.filter((mode): mode is string => typeof mode === "string") : [];
  if (modes.length > 1) {
    controls.push({
      kind: "choice",
      id: "mode",
      icon: "mdi:air-humidifier",
      label: "mode",
      value: str(attributes.mode),
      options: modes.map((mode) => ({ value: mode, label: mode })),
      call: (value) => ({ domain: "humidifier", service: "set_mode", data: { mode: value } })
    });
  }
  if (bits & HUMIDIFIER_SET_HUMIDITY) {
    const min = num(attributes.min_humidity, 30);
    const max = Math.max(min, num(attributes.max_humidity, 80));
    controls.push({
      kind: "slider",
      id: "humidity",
      icon: "mdi:water-percent",
      label: "humidity",
      value: Math.min(max, Math.max(min, num(attributes.humidity, num(attributes.current_humidity, min)))),
      min,
      max,
      step: 1,
      format: percent,
      call: (value) => ({ domain: "humidifier", service: "set_humidity", data: { humidity: Math.round(value) } })
    });
  }
  return controls;
}

/** 扫地机：开始与回充是所有扫地机都有的服务；清扫中才给暂停。 */
function vacuumControls(raw: string): ControlDescriptor[] {
  const cleaning = raw === "cleaning";
  const actions: ControlAction[] = [
    { id: "start", icon: "mdi:play", label: "start", call: { domain: "vacuum", service: "start" }, active: cleaning }
  ];
  if (cleaning) actions.push({ id: "pause", icon: "mdi:pause", label: "pause", call: { domain: "vacuum", service: "pause" } });
  actions.push({
    id: "return",
    icon: "mdi:home-import-outline",
    label: "return",
    call: { domain: "vacuum", service: "return_to_base" },
    active: raw === "returning" || raw === "docked"
  });
  return [{ kind: "actions", id: "vacuum", label: "vacuum", actions }];
}

function valveControls(raw: string, attributes: Record<string, unknown>, bits: number): ControlDescriptor[] {
  const actions: ControlAction[] = [];
  if (bits & VALVE_OPEN) {
    actions.push({ id: "open", icon: "mdi:arrow-up", label: "open", call: { domain: "valve", service: "open_valve" }, active: raw === "open" });
  }
  if (bits & VALVE_CLOSE) {
    actions.push({ id: "close", icon: "mdi:arrow-down", label: "close", call: { domain: "valve", service: "close_valve" }, active: raw === "closed" });
  }
  if (bits & VALVE_STOP) {
    actions.push({ id: "stop", icon: "mdi:stop", label: "stop", call: { domain: "valve", service: "stop_valve" } });
  }
  const controls: ControlDescriptor[] = actions.length ? [{ kind: "actions", id: "valve", label: "valve", actions }] : [];
  const open = raw === "open" || raw === "opening";
  if (bits & VALVE_SET_POSITION) {
    controls.push({
      kind: "slider",
      id: "position",
      icon: "mdi:valve",
      label: "position",
      value: num(attributes.current_position, open ? 100 : 0),
      min: 0,
      max: 100,
      step: 1,
      format: percent,
      call: (value) => ({ domain: "valve", service: "set_valve_opening", data: { opening: Math.round(value) } })
    });
  }
  // 没上报能力的集成：至少给一个开关，别让阀门点开只有一行字
  if (!controls.length) {
    controls.push(toggle("power", "mdi:valve", open, "valve", open ? "close_valve" : "open_valve"));
  }
  return controls;
}

function cameraControl(entityId: string, attributes: Record<string, unknown>): ControlDescriptor {
  const token = str(attributes.access_token);
  return {
    kind: "camera",
    id: "snapshot",
    label: "snapshot",
    src: `/api/camera_proxy/${entityId}${token ? `?token=${encodeURIComponent(token)}` : ""}`
  };
}

/** 天气的数值部分（温度 / 湿度）；状况文案单独放 note.state，由渲染层本地化。 */
function weatherText(attributes: Record<string, unknown>): string {
  const temperature = attributes.temperature;
  const humidity = attributes.humidity;
  const parts: string[] = [];
  if (typeof temperature === "number") parts.push(`${temperature}°`);
  if (typeof humidity === "number") parts.push(`${humidity}%`);
  return parts.join(" · ");
}

/** "#rrggbb" / [r,g,b] → "#rrggbb"；脏数据返回中性灰。 */
export function hexOf(value: unknown): string {
  const rgb = Array.isArray(value) && value.length >= 3 ? value.slice(0, 3) : null;
  const triple =
    rgb && rgb.every((part) => typeof part === "number")
      ? (rgb as number[])
      : typeof value === "string" && /^#?[0-9a-f]{6}$/i.test(value)
        ? [1, 3, 5].map((index) => Number.parseInt(value.replace("#", "").slice(index - 1, index + 1), 16))
        : null;
  if (!triple) return "#c8c8c8";
  return `#${triple.map((part) => Math.max(0, Math.min(255, Math.round(part))).toString(16).padStart(2, "0")).join("")}`;
}

/** "#rrggbb" → [r, g, b]；解析不了返回 null（调用方不发请求）。 */
export function hexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(clean)) return null;
  return [0, 2, 4].map((index) => Number.parseInt(clean.slice(index, index + 2), 16)) as [number, number, number];
}

/** 这个域点一下是不是"直接执行"（情景 / 脚本 / 自动化）：不需要面板，点了就跑。 */
export function isDirectActionDomain(entityId: string): boolean {
  const domain = entityId.split(".")[0] ?? "";
  return domain === "scene" || domain === "script" || domain === "automation";
}
