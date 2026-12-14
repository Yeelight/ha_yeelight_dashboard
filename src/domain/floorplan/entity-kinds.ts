/**
 * 家具品类 → 它"通常绑哪类 HA 实体"。
 *
 * 放在 domain 层的原因：编辑器侧栏的候选推荐（features/floorplan/editor/fixture-group.ts）
 * 与一键自动匹配（domain/floorplan/matching.ts）必须对"这是台什么设备"有同一份判断。
 * 两边各写一份品类表，迟早会漂移成一盏灯在面板里推荐 cover、自动匹配却去找 light。
 *
 * 这里只有"推荐"，没有"允许"：任何 HA 实体都能绑到户型图上，
 * 品类外的域只是排在候选列表后面（见 fixture-group 的打分）。
 */

/** 品类分组 → 推荐域。键由 {@link kindGroupOf} 产出。 */
export const DOMAIN_BY_KIND: Record<string, string[]> = {
  light: ["light", "switch", "scene"],
  cover: ["cover"],
  sensor: ["binary_sensor", "sensor"],
  media: ["media_player"],
  climate: ["climate", "water_heater", "humidifier", "switch"],
  switch: ["switch", "light", "input_boolean", "scene"],
  lock: ["lock"],
  camera: ["camera"],
  vacuum: ["vacuum"],
  alarm: ["alarm_control_panel"],
  siren: ["siren", "switch"],
  mower: ["lawn_mower"],
  valve: ["valve"],
  remote: ["remote", "button"],
  button: ["button", "sensor", "binary_sensor"],
  /** 门：智能锁、门磁、车库门电机 */
  door: ["lock", "binary_sensor", "sensor", "cover"],
  /** 窗：窗帘电机、窗磁 */
  window: ["cover", "binary_sensor", "sensor"]
};

/** 品类分组的中文名，用于在界面上说明"这类设备一般绑什么"。 */
export const KIND_GROUP_LABEL: Record<string, string> = {
  light: "灯具",
  cover: "窗帘",
  sensor: "传感器",
  media: "媒体设备",
  climate: "暖通",
  switch: "开关 / 插座",
  lock: "门锁",
  camera: "摄像头",
  vacuum: "扫地机",
  alarm: "安防面板",
  siren: "警报器",
  mower: "割草机",
  valve: "阀门",
  remote: "遥控",
  button: "无线开关 / 按钮",
  door: "门",
  window: "窗"
};

export const KIND_GROUP_LABEL_EN: Record<string, string> = {
  light: "Lights",
  cover: "Curtains",
  sensor: "Sensors",
  media: "Media",
  climate: "Climate",
  switch: "Switches / Plugs",
  lock: "Locks",
  camera: "Cameras",
  vacuum: "Vacuums",
  alarm: "Alarm Panels",
  siren: "Sirens",
  mower: "Mowers",
  valve: "Valves",
  remote: "Remotes",
  button: "Wireless Switches / Buttons",
  door: "Doors",
  window: "Windows"
};

export function kindGroupLabel(group: string, language?: string): string {
  const isZh = !language || /^zh(?:$|[-_])/i.test(language);
  return isZh ? (KIND_GROUP_LABEL[group] ?? group) : (KIND_GROUP_LABEL_EN[group] ?? KIND_GROUP_LABEL[group] ?? group);
}

/**
 * 家具类型 → 品类分组键。
 *
 * 覆盖 HA 里能摆进户型图的全部设备品类；认不出来的类型兜底成 switch
 * （开关/插座是唯一"绑什么都不太离谱"的默认值）。
 */
export function kindGroupOf(type: string, isLight: boolean): string {
  if (isLight) return "light";
  if (type === "curtain" || type === "curtain-motor" || type === "curtain-track" || type === "curtain-bot" || type === "blind" || type === "shutter" || type === "garage-opener") return "cover";
  if (type.endsWith("-sensor") || type === "smoke-alarm" || type === "gas-alarm" || type === "energy-monitor" || type === "irrigation-controller") return "sensor";
  if (type === "tv" || type === "speaker" || type === "projector" || type === "smart-panel" || type === "full-screen-panel" || type === "smart-speaker" || type === "smart-display") return "media";
  if (type === "air-conditioner" || type === "ac-companion" || type === "water-heater" || type === "thermostat" || type === "boiler" || type === "radiator" || type === "electric-heater" || type === "oil-heater" || type === "heat-pump" || type === "ac-outdoor" || type === "fan-coil" || type === "bathroom-heater") return "climate";
  if (type === "smart-lock") return "lock";
  if (type === "camera") return "camera";
  if (type === "vacuum" || type === "vacuum-dock") return "vacuum";
  if (type === "alarm-panel") return "alarm";
  if (type === "siren") return "siren";
  if (type === "robot-mower") return "mower";
  if (type === "water-valve" || type === "gas-valve") return "valve";
  if (type === "ir-hub" || type === "intercom") return "remote";
  if (type === "emergency-button" || type === "wireless-switch" || type === "cube-controller" || type === "knob-controller") return "button";
  return "switch";
}
