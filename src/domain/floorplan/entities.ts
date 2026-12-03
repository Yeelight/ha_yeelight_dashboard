/**
 * 户型图里的实体状态层：把绑定的 HA 实体折成"这个物件长什么样、能点什么"。
 *
 * 为什么单独一层：
 * 2D 渲染、3D 渲染、控制面板三处都要知道"这盏灯亮不亮、什么颜色、能调什么"，
 * 如果各自去读 hass.states 并各自推断能力，三边迟早不一致（比如 2D 认为能调色
 * 而 3D 认为不能）。这里统一推断一次，其余地方只消费结果。
 *
 * 纯函数、无副作用：输入 hass.states 与绑定关系，输出状态对象，便于单测。
 */

/** 一个绑定实体在渲染层的完整快照。 */
export type BoundEntityState = {
  entityId: string;
  /** 实体是否存在于 hass.states（不存在时不渲染可交互件，避免点了报错） */
  available: boolean;
  domain: string;
  /** 当前是否点亮 / 开启 / 播放中 */
  on: boolean;
  /** 亮度 0-255，仅 light 且支持 brightness */
  brightness: number | null;
  /** 色温，单位 Kelvin，仅支持 color_temp 的灯 */
  colorTempKelvin: number | null;
  /** RGB 颜色 "r,g,b"，仅支持 rgb 的灯；null 表示"不控色" */
  rgb: string | null;
  /** 当前 RGB 的十六进制色，直接用于 emissive 与色块 */
  hex: string;
  /** 能力开关：UI 据此决定显示哪些控件，避免调了没反应 */
  canBrightness: boolean;
  canColorTemp: boolean;
  canColor: boolean;
  /** 兼容模式标记：不支持真彩只支持色温时，色块用色温推算 */
  colorMode: string | null;
  /**
   * 是否是情景（scene.*）。
   *
   * 情景没有"当前状态"也没有可调的属性，点它就该直接执行，
   * 所以它不走控制面板，由渲染层单独处理。
   */
  isScene: boolean;
  /** 友好名，控制面板标题用 */
  name: string;
};

/** hass.states 的最小结构（只取用得到的部分，便于测试时构造）。 */
type MinimalState = {
  entity_id?: string;
  state?: string;
  attributes?: Record<string, unknown>;
};

/** hass 的最小结构。 */
export type HassLike = {
  states?: Record<string, MinimalState>;
  callService?: (
    domain: string,
    service: string,
    data?: Record<string, unknown>,
    target?: { entity_id?: string | string[] }
  ) => Promise<unknown> | void;
};

const EMPTY_STATE: BoundEntityState = {
  entityId: "",
  available: false,
  domain: "",
  on: false,
  brightness: null,
  colorTempKelvin: null,
  rgb: null,
  hex: "#c8c8c8",
  canBrightness: false,
  canColorTemp: false,
  canColor: false,
  colorMode: null,
  isScene: false,
  name: ""
};

/**
 * Kelvin → RGB 的常用近似（Tanner Helland 算法）。
 *
 * 用近似而不是查表：色温是连续量，查表会跳变；这颗算法的误差在
 * 家用灯具区间（2200K–6500K）肉眼看不出，够用且无依赖。
 */
export function kelvinToRgb(kelvin: number): [number, number, number] {
  const temp = Math.max(1000, Math.min(12000, kelvin)) / 100;
  let r: number;
  let g: number;
  let b: number;

  if (temp <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(temp) - 161.1195681661;
    b = temp <= 19 ? 0 : 138.5177312231 * Math.log(temp - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(temp - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(temp - 60, -0.0755148492);
    b = 255;
  }

  const clamp = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));
  return [clamp(r), clamp(g), clamp(b)];
}

/** RGB 三元组 → "#rrggbb"。 */
export function rgbToHex(rgb: [number, number, number]): string {
  const hex = (v: number): string => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${hex(rgb[0])}${hex(rgb[1])}${hex(rgb[2])}`;
}

/** "r,g,b" / [r,g,b] → 三元组；脏数据返回 null。 */
function parseRgb(value: unknown): [number, number, number] | null {
  if (Array.isArray(value) && value.length >= 3) {
    const [r, g, b] = value;
    if (typeof r === "number" && typeof g === "number" && typeof b === "number") return [r, g, b];
    return null;
  }
  if (typeof value === "string") {
    const parts = value.split(",").map((part) => Number.parseFloat(part.trim()));
    if (parts.length >= 3 && parts.every((part) => Number.isFinite(part))) {
      return [parts[0], parts[1], parts[2]];
    }
  }
  return null;
}

/** 灯的 supported_color_modes 里有没有某个能力。 */
function supportsMode(modes: unknown, mode: string): boolean {
  return Array.isArray(modes) && modes.includes(mode);
}

/**
 * 从 hass.states 折出绑定实体的状态。
 *
 * 能力推断比"看属性有没有"更严格：很多灯常驻 color_temp 属性，
 * 但 supported_color_modes 里没有 color_temp，调用设置会失败。
 * 所以以 supported_color_modes 为准，缺失时才退回看属性。
 */
export function resolveBoundEntity(hass: HassLike | undefined, entityId: string | null): BoundEntityState | null {
  if (!entityId) return null;
  const state = hass?.states?.[entityId];
  if (!state) {
    // 实体不存在：返回不可用快照，渲染层据此画成灰的、不给点击
    return { ...EMPTY_STATE, entityId, domain: entityId.split(".")[0] ?? "", name: entityId };
  }

  const domain = entityId.split(".")[0] ?? "";
  const attributes = state.attributes ?? {};
  const rawState = typeof state.state === "string" ? state.state : "";
  const name =
    typeof attributes.friendly_name === "string" && attributes.friendly_name.length > 0
      ? attributes.friendly_name
      : entityId;

  if (domain === "light") {
    const modes = attributes.supported_color_modes;
    const colorMode = typeof attributes.color_mode === "string" ? attributes.color_mode : null;

    const canBrightness = attributes.brightness !== undefined || supportsMode(modes, "brightness");
    const canColorTemp = supportsMode(modes, "color_temp") || attributes.color_temp_kelvin !== undefined;
    const canColor = supportsMode(modes, "rgb") || supportsMode(modes, "rgbw") || supportsMode(modes, "rgbww") || supportsMode(modes, "hs") || supportsMode(modes, "xy");

    const brightness = typeof attributes.brightness === "number" ? attributes.brightness : null;

    let colorTempKelvin: number | null = null;
    if (typeof attributes.color_temp_kelvin === "number") {
      colorTempKelvin = attributes.color_temp_kelvin;
    } else if (typeof attributes.color_temp === "number") {
      // 老集成给 mired，换算成 Kelvin
      colorTempKelvin = Math.round(1_000_000 / attributes.color_temp);
    }

    const rgbValue = parseRgb(attributes.rgb_color);
    const rgb = rgbValue ? `${rgbValue[0]},${rgbValue[1]},${rgbValue[2]}` : null;

    // 颜色优先级：显式 RGB > 色温推色 > 中性灰
    let hex = "#c8c8c8";
    if (rgbValue) hex = rgbToHex(rgbValue);
    else if (colorTempKelvin) hex = rgbToHex(kelvinToRgb(colorTempKelvin));

    const on = rawState === "on";
    // 关灯时不要把光色刷到场景上：亮度归零但色块保留，便于用户知道这盏灯什么色温
    return {
      entityId,
      available: rawState !== "unavailable" && rawState !== "unknown",
      domain,
      on,
      brightness,
      colorTempKelvin,
      rgb,
      hex,
      canBrightness,
      canColorTemp,
      canColor,
      colorMode,
      isScene: false,
      name
    };
  }

  if (domain === "scene") {
    // 情景是一次性动作：HA 里它的 state 恒为时间戳（表示上次触发时间），
    // 没有 on/off 也没有可调属性。这里标记 isScene，渲染层点了直接 activate。
    return {
      ...EMPTY_STATE,
      entityId,
      // scene 的 state 是"上次触发时间"，从未触发过就是 unknown —— 那是正常初始态，
      // 不是"设备坏了"。这里只排除 unavailable，否则新建的情景永远点不动。
      available: rawState !== "unavailable",
      domain,
      isScene: true,
      name
    };
  }

  if (domain === "switch" || domain === "fan" || domain === "input_boolean") {
    return { ...EMPTY_STATE, entityId, available: rawState !== "unavailable", domain, on: rawState === "on", name };
  }

  if (domain === "cover") {
    // 窗帘/卷帘：open 视为展开，配色仍按中性处理
    return { ...EMPTY_STATE, entityId, available: rawState !== "unavailable", domain, on: rawState === "open", name };
  }

  if (domain === "media_player") {
    return {
      ...EMPTY_STATE,
      entityId,
      available: rawState !== "unavailable",
      domain,
      on: rawState === "playing",
      name
    };
  }

  // 其它域（sensor/binary_sensor 等）：只读，on 表示"有值/已触发"
  return {
    ...EMPTY_STATE,
    entityId,
    available: rawState !== "unavailable" && rawState !== "",
    domain,
    on: rawState === "on",
    name
  };
}

/** 该实体能不能被点击控制（只读实体不给点）。 */
export function isControllable(state: BoundEntityState | null): boolean {
  if (!state || !state.available) return false;
  return ["light", "switch", "fan", "input_boolean", "cover", "media_player", "scene"].includes(state.domain);
}

/** 该实体是不是灯（决定 3D 里要不要发光的几何）。 */
export function isLightEntity(state: BoundEntityState | null): boolean {
  return state?.domain === "light";
}

/**
 * 亮度 0-255 → 0-1 的相对亮度，供 3D 光照强度使用。
 *
 * 关灯时返回 0；未报告亮度时返回 1（老灯具只有 on/off，
 * 按满亮度算，否则开关型灯具在 3D 里会有一半亮度缺失）。
 */
export function relativeBrightness(state: BoundEntityState | null): number {
  if (!state || !state.on) return 0;
  if (state.brightness === null) return 1;
  return Math.max(0.02, Math.min(1, state.brightness / 255));
}
