/**
 * 家具与灯具的品类目录。
 *
 * 为什么要一份目录：户型图里"放个东西"如果只有 other 一种类型，
 * 3D 里全是一个个盒子；列成目录后，编辑器能按品类挑选，
 * 渲染层能按品类给不同几何，用户一眼能认出"这是床、那是冰箱"。
 *
 * 数据是纯静态的、不含任何渲染逻辑，所以放在 domain 层：
 * 2D 渲染、3D 渲染、编辑器三处共用同一份，避免三边各自维护一套枚举。
 *
 * 分组与品类对照过 NeonPlan（25 组）、Sweet Home 3D（7 大类）和
 * Home Assistant 的 entity domain / device_class 全集：
 * HA 里能代表一件实物的域（light/switch/fan/cover/climate/lock/camera/
 * vacuum/alarm_control_panel/siren/lawn_mower/remote/valve/humidifier/
 * water_heater/media_player/button/sensor/binary_sensor）在这里都有对应品类。
 */

/** 家具品类：key 落盘到 `furniture[].type`，不能随意改名。 */
export type FurnitureCategory = {
  /** 落盘键，改动会破坏已保存的户型文档 */
  key: string;
  /** 编辑器里显示的中文名 */
  label: string;
  /** 归到哪个分组，编辑器按此分栏 */
  group: FurnitureGroup;
  /** 默认外包尺寸 [宽, 深]，米；用户没填 size 时用 */
  size: [number, number];
  /** 默认高度，米（3D 建模用） */
  height: number;
  /**
   * 默认安装高度（米，离地）。只有贴墙/吸顶/吊装的设备才有：
   * 开关 1.3m、吸顶传感器 2.6m、窗帘电机 2.45m。
   * 缺省表示落地摆放（原点 y=0 在地面）。
   */
  mountHeight?: number;
  /**
   * 安装面。决定模型以哪个面对齐安装位置：
   * - wall：贴墙（厚度方向朝向室内）
   * - ceiling：吸顶（底面朝下）
   * 缺省为落地/台面摆放。
   */
  mount?: "wall" | "ceiling";
  /**
   * 顶部悬挂件（窗帘/卷帘/投影幕/遮阳篷/吊篮/秋千/沙袋）：
   * mountHeight 指的是"顶边"高度，模型原点在顶边、几何向下延伸；
   * 3D 会把可见下垂长度裁到剖切面以下，帘布不会伸到地板底下。
   */
  hangs?: boolean;
  /**
   * 主体表面质感，3D 据此挑基色、2D 据此挑填充色：
   * - wood：普通暖木器（桌台/框架）
   * - soft：布艺（床/沙发/椅垫），冷灰低反光
   * - dark：深木（衣柜/书架），比普通木器压暗一档
   * - appliance：家电白（冰箱/洗衣机），近白低粗糙度，"这是电器"最有效的信号
   * - rug：地毯，几乎与地面同色
   * - leaf：绿植（花盆走木色，叶冠走 leaf 槽；2D 填绿）
   * - structure：建筑结构（楼梯/柱/隔断），与墙同族的灰白
   * 目录里每一项都标了 finish；缺省仍按普通暖木器处理，只为兼容手写文档里的未知品类。
   */
  finish?: FurnitureFinish;
};

export type FurnitureFinish = "wood" | "soft" | "dark" | "appliance" | "rug" | "leaf" | "structure";

export type FurnitureGroup =
  | "smart"
  | "seating"
  | "sleeping"
  | "surface"
  | "storage"
  | "living"
  | "kitchen"
  | "appliance"
  | "bathroom"
  | "climate"
  | "energy"
  | "office"
  | "decor"
  | "plants"
  | "household"
  | "outdoor"
  | "structure"
  | "kids"
  | "fitness"
  | "pets";

export const FURNITURE_GROUP_LABEL: Record<FurnitureGroup, string> = {
  smart: "智能设备",
  seating: "座椅",
  sleeping: "床具",
  surface: "桌台",
  storage: "柜架",
  living: "客厅视听",
  kitchen: "厨房",
  appliance: "家电",
  bathroom: "卫浴",
  climate: "暖通",
  energy: "能源",
  office: "办公",
  decor: "装饰",
  plants: "绿植",
  household: "家务",
  outdoor: "户外",
  structure: "建筑结构",
  kids: "儿童",
  fitness: "健身",
  pets: "宠物"
};

export const FURNITURE_GROUP_LABEL_EN: Record<FurnitureGroup, string> = {
  smart: "Smart Devices",
  seating: "Seating",
  sleeping: "Beds",
  surface: "Tables",
  storage: "Storage",
  living: "Living & AV",
  kitchen: "Kitchen",
  appliance: "Appliances",
  bathroom: "Bathroom",
  climate: "Climate",
  energy: "Energy",
  office: "Office",
  decor: "Decor",
  plants: "Plants",
  household: "Utility",
  outdoor: "Outdoor",
  structure: "Structure",
  kids: "Kids",
  fitness: "Fitness",
  pets: "Pets"
};

function isZhLanguage(language: string | undefined): boolean {
  return !language || /^zh(?:$|[-_])/i.test(language);
}

export function furnitureGroupLabel(group: FurnitureGroup, language?: string): string {
  return isZhLanguage(language) ? FURNITURE_GROUP_LABEL[group] : FURNITURE_GROUP_LABEL_EN[group];
}

/**
 * 家具目录。
 *
 * 尺寸取常见家居的实际尺寸（比如双人床 1.5×2.0m、三人沙发 2.1×0.9m），
 * 因为尺寸错了整张图的尺度就错了，用户会误以为房子盖大了。
 */
export const FURNITURE_CATALOG: FurnitureCategory[] = [
  // ── 智能设备（易来产品线 + HA 设备域）─────────────────────────
  // 这一组的几何统一按"安装位置"建模：贴墙的薄、吸顶的扁、落地的带底座。
  // 尺寸取真实产品的外形（开关面板 86×86mm、网关巴掌大），
  // 因为用户在户型图上分辨"这是开关还是屏"靠的就是比例。
  { key: "gateway", label: "网关", group: "smart", size: [0.12, 0.12], height: 0.1, finish: "appliance" },
  { key: "smart-switch", label: "智能开关", group: "smart", size: [0.09, 0.04], height: 0.09, mountHeight: 1.3, mount: "wall", finish: "appliance" },
  { key: "smart-switch-2", label: "双键开关", group: "smart", size: [0.09, 0.04], height: 0.09, mountHeight: 1.3, mount: "wall", finish: "appliance" },
  { key: "smart-switch-3", label: "三键开关", group: "smart", size: [0.09, 0.04], height: 0.09, mountHeight: 1.3, mount: "wall", finish: "appliance" },
  { key: "wireless-switch", label: "无线开关", group: "smart", size: [0.086, 0.02], height: 0.086, mountHeight: 1.3, mount: "wall", finish: "appliance" },
  { key: "scene-panel", label: "情景面板", group: "smart", size: [0.09, 0.03], height: 0.09, mountHeight: 1.3, mount: "wall", finish: "appliance" },
  { key: "smart-panel", label: "智慧屏", group: "smart", size: [0.11, 0.03], height: 0.16, mountHeight: 1.45, mount: "wall", finish: "appliance" },
  { key: "full-screen-panel", label: "全面屏开关", group: "smart", size: [0.086, 0.03], height: 0.15, mountHeight: 1.3, mount: "wall", finish: "appliance" },
  { key: "emergency-button", label: "紧急按钮", group: "smart", size: [0.086, 0.02], height: 0.086, mountHeight: 1.3, mount: "wall", finish: "appliance" },
  { key: "thermostat", label: "温控面板", group: "smart", size: [0.09, 0.03], height: 0.09, mountHeight: 1.3, mount: "wall", finish: "appliance" },
  { key: "intercom", label: "可视对讲", group: "smart", size: [0.15, 0.03], height: 0.22, mountHeight: 1.4, mount: "wall", finish: "appliance" },
  { key: "alarm-panel", label: "安防面板", group: "smart", size: [0.15, 0.03], height: 0.2, mountHeight: 1.4, mount: "wall", finish: "appliance" },
  { key: "siren", label: "警报器", group: "smart", size: [0.1, 0.06], height: 0.08, mountHeight: 2.2, mount: "wall", finish: "appliance" },
  { key: "motion-sensor", label: "人体传感器", group: "smart", size: [0.05, 0.05], height: 0.06, mountHeight: 2.6, mount: "ceiling", finish: "appliance" },
  { key: "presence-sensor", label: "存在传感器", group: "smart", size: [0.07, 0.07], height: 0.05, mountHeight: 2.6, mount: "ceiling", finish: "appliance" },
  { key: "door-sensor", label: "门窗传感器", group: "smart", size: [0.07, 0.03], height: 0.04, mountHeight: 1.9, mount: "wall", finish: "appliance" },
  { key: "vibration-sensor", label: "震动传感器", group: "smart", size: [0.04, 0.02], height: 0.025, mountHeight: 1.5, mount: "wall", finish: "appliance" },
  { key: "temp-sensor", label: "温湿度传感器", group: "smart", size: [0.05, 0.05], height: 0.05, mountHeight: 1.5, mount: "wall", finish: "appliance" },
  { key: "co2-sensor", label: "CO₂ 传感器", group: "smart", size: [0.08, 0.04], height: 0.12, mountHeight: 1.5, mount: "wall", finish: "appliance" },
  { key: "air-sensor", label: "空气质量传感器", group: "smart", size: [0.1, 0.05], height: 0.15, mountHeight: 1.5, mount: "wall", finish: "appliance" },
  { key: "light-sensor", label: "光照传感器", group: "smart", size: [0.04, 0.04], height: 0.04, mountHeight: 1.5, mount: "wall", finish: "appliance" },
  { key: "water-sensor", label: "水浸传感器", group: "smart", size: [0.05, 0.05], height: 0.03, finish: "appliance" },
  { key: "smoke-alarm", label: "烟雾报警器", group: "smart", size: [0.1, 0.1], height: 0.05, mountHeight: 2.6, mount: "ceiling", finish: "appliance" },
  { key: "gas-alarm", label: "燃气报警器", group: "smart", size: [0.1, 0.1], height: 0.05, mountHeight: 2.6, mount: "ceiling", finish: "appliance" },
  { key: "curtain-motor", label: "窗帘电机", group: "smart", size: [0.25, 0.08], height: 0.08, mountHeight: 2.45, mount: "wall", finish: "appliance" },
  { key: "curtain-track", label: "窗帘轨道", group: "smart", size: [3.0, 0.06], height: 0.06, mountHeight: 2.55, mount: "wall", finish: "appliance" },
  { key: "curtain-bot", label: "窗帘机器人", group: "smart", size: [0.12, 0.08], height: 0.08, mountHeight: 2.5, mount: "wall", finish: "appliance" },
  { key: "blind", label: "电动卷帘", group: "smart", size: [1.5, 0.08], height: 1.8, mountHeight: 2.5, mount: "wall", hangs: true, finish: "soft" },
  { key: "shutter", label: "电动百叶", group: "smart", size: [1.5, 0.1], height: 1.8, mountHeight: 2.5, mount: "wall", hangs: true, finish: "appliance" },
  { key: "camera", label: "摄像头", group: "smart", size: [0.08, 0.08], height: 0.12, mountHeight: 2.3, mount: "wall", finish: "appliance" },
  { key: "doorbell", label: "智能门铃", group: "smart", size: [0.06, 0.03], height: 0.12, mountHeight: 1.4, mount: "wall", finish: "appliance" },
  { key: "smart-lock", label: "智能门锁", group: "smart", size: [0.07, 0.03], height: 0.35, mountHeight: 1.0, mount: "wall", finish: "appliance" },
  { key: "garage-opener", label: "车库门控制器", group: "smart", size: [0.15, 0.1], height: 0.08, mountHeight: 2.6, mount: "ceiling", finish: "appliance" },
  { key: "smart-socket", label: "智能插座", group: "smart", size: [0.06, 0.06], height: 0.05, mountHeight: 0.3, mount: "wall", finish: "appliance" },
  { key: "smart-plug", label: "智能插头", group: "smart", size: [0.05, 0.05], height: 0.06, mountHeight: 0.3, mount: "wall", finish: "appliance" },
  { key: "water-valve", label: "智能水阀", group: "smart", size: [0.08, 0.08], height: 0.1, finish: "appliance" },
  { key: "gas-valve", label: "燃气电磁阀", group: "smart", size: [0.08, 0.08], height: 0.1, finish: "appliance" },
  { key: "ir-hub", label: "红外遥控器", group: "smart", size: [0.08, 0.08], height: 0.05, finish: "appliance" },
  { key: "ac-companion", label: "空调伴侣", group: "smart", size: [0.1, 0.1], height: 0.08, finish: "appliance" },
  { key: "cube-controller", label: "魔方控制器", group: "smart", size: [0.07, 0.07], height: 0.07, finish: "appliance" },
  { key: "knob-controller", label: "旋钮控制器", group: "smart", size: [0.06, 0.06], height: 0.04, finish: "appliance" },
  { key: "smart-speaker", label: "智能音箱", group: "smart", size: [0.1, 0.1], height: 0.1, finish: "appliance" },
  { key: "smart-display", label: "智能屏音箱", group: "smart", size: [0.2, 0.1], height: 0.1, finish: "appliance" },
  { key: "pet-feeder", label: "宠物喂食器", group: "smart", size: [0.25, 0.3], height: 0.35, finish: "appliance" },
  { key: "scent-diffuser", label: "智能香薰机", group: "smart", size: [0.1, 0.1], height: 0.15, finish: "appliance" },
  { key: "robot-mower", label: "割草机器人", group: "smart", size: [0.5, 0.4], height: 0.25, finish: "appliance" },
  { key: "router", label: "路由器", group: "smart", size: [0.2, 0.15], height: 0.05, finish: "appliance" },
  { key: "wifi-ap", label: "无线 AP", group: "smart", size: [0.25, 0.25], height: 0.04, mountHeight: 2.6, mount: "ceiling", finish: "appliance" },
  { key: "nas", label: "网络存储", group: "smart", size: [0.2, 0.25], height: 0.2, finish: "appliance" },
  { key: "server-rack", label: "机柜", group: "smart", size: [0.6, 0.6], height: 1.2, finish: "appliance" },
  { key: "ups", label: "不间断电源", group: "smart", size: [0.45, 0.5], height: 0.1, finish: "appliance" },
  { key: "energy-monitor", label: "电量监测仪", group: "smart", size: [0.1, 0.05], height: 0.1, mountHeight: 1.6, mount: "wall", finish: "appliance" },
  { key: "irrigation-controller", label: "浇灌控制器", group: "smart", size: [0.15, 0.08], height: 0.2, mountHeight: 1.3, mount: "wall", finish: "appliance" },

  // ── 座椅 ─────────────────────────────────────────────────────
  { key: "sofa", label: "沙发", group: "seating", size: [2.1, 0.9], height: 0.75, finish: "soft" },
  { key: "sectional-sofa", label: "L 型沙发", group: "seating", size: [2.6, 1.7], height: 0.75, finish: "soft" },
  { key: "loveseat", label: "双人沙发", group: "seating", size: [1.4, 0.85], height: 0.75, finish: "soft" },
  { key: "armchair", label: "单人沙发", group: "seating", size: [0.85, 0.85], height: 0.75, finish: "soft" },
  { key: "recliner", label: "电动沙发", group: "seating", size: [0.95, 0.95], height: 1.0, finish: "soft" },
  { key: "chaise", label: "贵妃榻", group: "seating", size: [1.7, 0.75], height: 0.7, finish: "soft" },
  { key: "beanbag", label: "懒人沙发", group: "seating", size: [0.9, 0.9], height: 0.7, finish: "soft" },
  { key: "chair", label: "椅子", group: "seating", size: [0.45, 0.45], height: 0.85, finish: "soft" },
  { key: "folding-chair", label: "折叠椅", group: "seating", size: [0.45, 0.5], height: 0.8, finish: "soft" },
  { key: "rocking-chair", label: "摇椅", group: "seating", size: [0.6, 0.8], height: 1.0, finish: "soft" },
  { key: "stool", label: "凳子", group: "seating", size: [0.35, 0.35], height: 0.45, finish: "soft" },
  { key: "bar-stool", label: "吧椅", group: "seating", size: [0.4, 0.4], height: 0.95, finish: "soft" },
  { key: "bench", label: "长凳", group: "seating", size: [1.2, 0.35], height: 0.45, finish: "soft" },
  { key: "ottoman", label: "脚踏", group: "seating", size: [0.5, 0.4], height: 0.4, finish: "soft" },

  // ── 床具 ─────────────────────────────────────────────────────
  { key: "bed", label: "双人床", group: "sleeping", size: [1.5, 2.0], height: 0.5, finish: "soft" },
  { key: "bed-double", label: "大床", group: "sleeping", size: [1.8, 2.0], height: 0.55, finish: "soft" },
  { key: "bed-single", label: "单人床", group: "sleeping", size: [0.9, 2.0], height: 0.5, finish: "soft" },
  { key: "bunk-bed", label: "双层床", group: "sleeping", size: [1.0, 2.0], height: 1.7, finish: "soft" },
  { key: "day-bed", label: "沙发床", group: "sleeping", size: [2.0, 1.0], height: 0.5, finish: "soft" },
  { key: "tatami-bed", label: "榻榻米", group: "sleeping", size: [2.0, 1.5], height: 0.35, finish: "soft" },
  { key: "folding-bed", label: "折叠床", group: "sleeping", size: [0.9, 1.9], height: 0.45, finish: "soft" },
  { key: "mattress", label: "床垫", group: "sleeping", size: [1.5, 2.0], height: 0.25, finish: "soft" },
  { key: "nightstand", label: "床头柜", group: "sleeping", size: [0.45, 0.4], height: 0.55, finish: "dark" },

  // ── 桌台 ─────────────────────────────────────────────────────
  { key: "table", label: "餐桌", group: "surface", size: [1.4, 0.85], height: 0.75, finish: "wood" },
  { key: "round-table", label: "圆桌", group: "surface", size: [1.0, 1.0], height: 0.75, finish: "wood" },
  { key: "dining-set", label: "餐桌椅组合", group: "surface", size: [1.6, 0.9], height: 0.75, finish: "dark" },
  { key: "coffee-table", label: "茶几", group: "surface", size: [1.0, 0.5], height: 0.42, finish: "wood" },
  { key: "side-table", label: "边几", group: "surface", size: [0.5, 0.5], height: 0.55, finish: "wood" },
  { key: "sofa-table", label: "沙发后桌", group: "surface", size: [1.2, 0.35], height: 0.8, finish: "dark" },
  { key: "console-table", label: "玄关桌", group: "surface", size: [1.0, 0.35], height: 0.8, finish: "dark" },
  { key: "dressing-table", label: "梳妆台", group: "surface", size: [1.0, 0.5], height: 0.75, finish: "wood" },
  { key: "bar-table", label: "吧桌", group: "surface", size: [0.7, 0.7], height: 1.05, finish: "dark" },
  { key: "meeting-table", label: "会议桌", group: "surface", size: [2.4, 1.1], height: 0.75, finish: "dark" },
  { key: "workbench", label: "工作台", group: "surface", size: [1.5, 0.6], height: 0.9, finish: "dark" },

  // ── 柜架 ─────────────────────────────────────────────────────
  { key: "cabinet", label: "柜子", group: "storage", size: [1.0, 0.45], height: 0.9, finish: "dark" },
  { key: "sideboard", label: "边柜", group: "storage", size: [1.2, 0.45], height: 0.8, finish: "dark" },
  { key: "dining-cabinet", label: "餐边柜", group: "storage", size: [1.2, 0.4], height: 0.9, finish: "dark" },
  { key: "display-cabinet", label: "展示柜", group: "storage", size: [1.0, 0.4], height: 1.8, finish: "dark" },
  { key: "tall-cabinet", label: "高柜", group: "storage", size: [0.6, 0.6], height: 2.0, finish: "dark" },
  { key: "wardrobe", label: "衣柜", group: "storage", size: [1.6, 0.6], height: 2.2, finish: "dark" },
  { key: "wardrobe-sliding", label: "推拉门衣柜", group: "storage", size: [2.0, 0.65], height: 2.2, finish: "dark" },
  { key: "bookshelf", label: "书架", group: "storage", size: [0.9, 0.3], height: 1.8, finish: "dark" },
  { key: "shelf", label: "置物架", group: "storage", size: [0.9, 0.3], height: 1.5, finish: "dark" },
  { key: "ladder-shelf", label: "梯形架", group: "storage", size: [0.6, 0.4], height: 1.6, finish: "dark" },
  { key: "corner-shelf", label: "转角架", group: "storage", size: [0.4, 0.4], height: 1.5, finish: "dark" },
  { key: "wall-shelf", label: "壁挂搁板", group: "storage", size: [0.9, 0.25], height: 0.04, mountHeight: 1.5, mount: "wall", finish: "wood" },
  { key: "tv-stand", label: "电视柜", group: "storage", size: [1.8, 0.4], height: 0.45, finish: "dark" },
  { key: "drawer-unit", label: "抽屉柜", group: "storage", size: [0.5, 0.45], height: 0.7, finish: "dark" },
  { key: "shoe-cabinet", label: "鞋柜", group: "storage", size: [1.0, 0.35], height: 1.0, finish: "dark" },
  { key: "shoe-rack", label: "鞋架", group: "storage", size: [0.8, 0.3], height: 0.8, finish: "dark" },
  { key: "shoe-bench", label: "换鞋凳", group: "storage", size: [0.8, 0.35], height: 0.45, finish: "dark" },
  { key: "entry-cabinet", label: "玄关柜", group: "storage", size: [1.0, 0.35], height: 1.2, finish: "dark" },
  { key: "coat-rack", label: "衣帽架", group: "storage", size: [0.45, 0.45], height: 1.7, finish: "dark" },
  { key: "locker", label: "储物柜", group: "storage", size: [0.9, 0.5], height: 1.8, finish: "dark" },
  { key: "storage-box", label: "收纳箱", group: "storage", size: [0.5, 0.4], height: 0.35, finish: "dark" },
  { key: "trunk", label: "储物箱", group: "storage", size: [1.0, 0.5], height: 0.45, finish: "dark" },

  // ── 客厅视听 ─────────────────────────────────────────────────
  { key: "tv", label: "电视", group: "living", size: [1.3, 0.1], height: 0.75, finish: "dark" },
  { key: "soundbar", label: "回音壁", group: "living", size: [1.0, 0.1], height: 0.06, finish: "appliance" },
  { key: "speaker", label: "音箱", group: "living", size: [0.2, 0.2], height: 0.3, finish: "dark" },
  { key: "speaker-tower", label: "落地音箱", group: "living", size: [0.25, 0.3], height: 1.1, finish: "dark" },
  { key: "subwoofer", label: "低音炮", group: "living", size: [0.35, 0.35], height: 0.4, finish: "dark" },
  { key: "receiver", label: "功放", group: "living", size: [0.43, 0.35], height: 0.15, finish: "appliance" },
  { key: "turntable", label: "唱机", group: "living", size: [0.43, 0.35], height: 0.1, finish: "appliance" },
  { key: "game-console", label: "游戏机", group: "living", size: [0.35, 0.25], height: 0.08, finish: "appliance" },
  { key: "projector", label: "投影仪", group: "living", size: [0.3, 0.25], height: 0.15, finish: "dark" },
  { key: "projector-screen", label: "投影幕", group: "living", size: [2.0, 0.05], height: 1.2, mountHeight: 2.3, mount: "wall", hangs: true, finish: "appliance" },

  // ── 厨房 ─────────────────────────────────────────────────────
  { key: "kitchen-cabinet", label: "橱柜", group: "kitchen", size: [2.4, 0.6], height: 0.9, finish: "dark" },
  { key: "kitchen-tall", label: "厨房高柜", group: "kitchen", size: [0.6, 0.6], height: 2.1, finish: "dark" },
  { key: "wall-cabinet", label: "吊柜", group: "kitchen", size: [1.8, 0.35], height: 0.7, mountHeight: 1.5, mount: "wall", finish: "dark" },
  { key: "counter", label: "操作台", group: "kitchen", size: [1.8, 0.6], height: 0.9, finish: "dark" },
  { key: "island", label: "中岛台", group: "kitchen", size: [2.0, 0.9], height: 0.92, finish: "dark" },
  { key: "bar-counter", label: "吧台", group: "kitchen", size: [1.5, 0.4], height: 1.05, finish: "dark" },
  { key: "kitchen-sink", label: "水槽", group: "kitchen", size: [0.8, 0.5], height: 0.9, finish: "appliance" },
  { key: "fridge", label: "冰箱", group: "kitchen", size: [0.7, 0.7], height: 1.8, finish: "appliance" },
  { key: "chest-freezer", label: "冷柜", group: "kitchen", size: [1.0, 0.6], height: 0.85, finish: "appliance" },
  { key: "stove", label: "灶台", group: "kitchen", size: [0.75, 0.6], height: 0.9, finish: "appliance" },
  { key: "oven", label: "烤箱", group: "kitchen", size: [0.6, 0.6], height: 0.6, finish: "appliance" },
  { key: "range-hood", label: "油烟机", group: "kitchen", size: [0.9, 0.5], height: 0.6, mountHeight: 1.6, mount: "wall", finish: "appliance" },
  { key: "dishwasher", label: "洗碗机", group: "kitchen", size: [0.6, 0.6], height: 0.85, finish: "appliance" },
  { key: "microwave", label: "微波炉", group: "kitchen", size: [0.5, 0.4], height: 0.3, finish: "appliance" },
  { key: "coffee-machine", label: "咖啡机", group: "kitchen", size: [0.3, 0.4], height: 0.4, finish: "appliance" },
  { key: "kettle", label: "电水壶", group: "kitchen", size: [0.2, 0.25], height: 0.25, finish: "appliance" },
  { key: "toaster", label: "烤面包机", group: "kitchen", size: [0.28, 0.2], height: 0.2, finish: "appliance" },
  { key: "rice-cooker", label: "电饭煲", group: "kitchen", size: [0.3, 0.3], height: 0.3, finish: "appliance" },
  { key: "air-fryer", label: "空气炸锅", group: "kitchen", size: [0.3, 0.35], height: 0.35, finish: "appliance" },
  { key: "water-dispenser", label: "饮水机", group: "kitchen", size: [0.35, 0.35], height: 1.0, finish: "appliance" },
  { key: "wine-cabinet", label: "酒柜", group: "kitchen", size: [0.6, 0.6], height: 1.8, finish: "dark" },
  { key: "kitchen-cart", label: "餐车", group: "kitchen", size: [0.6, 0.45], height: 0.85, finish: "wood" },
  { key: "dish-rack", label: "碗碟架", group: "kitchen", size: [0.4, 0.3], height: 0.15, finish: "wood" },

  // ── 家电 ─────────────────────────────────────────────────────
  { key: "washer", label: "洗衣机", group: "appliance", size: [0.6, 0.6], height: 0.85, finish: "appliance" },
  { key: "dryer", label: "烘干机", group: "appliance", size: [0.6, 0.6], height: 0.85, finish: "appliance" },
  { key: "air-conditioner", label: "空调", group: "appliance", size: [0.9, 0.25], height: 0.3, mountHeight: 2.1, mount: "wall", finish: "appliance" },
  { key: "vacuum", label: "扫地机", group: "appliance", size: [0.35, 0.35], height: 0.1, finish: "appliance" },
  { key: "vacuum-dock", label: "扫地机基站", group: "appliance", size: [0.4, 0.4], height: 1.0, finish: "appliance" },
  { key: "purifier", label: "空气净化器", group: "appliance", size: [0.3, 0.3], height: 0.7, finish: "appliance" },
  { key: "humidifier", label: "加湿器", group: "appliance", size: [0.25, 0.25], height: 0.4, finish: "appliance" },
  { key: "dehumidifier", label: "除湿机", group: "appliance", size: [0.35, 0.3], height: 0.6, finish: "appliance" },
  { key: "water-purifier", label: "净水器", group: "appliance", size: [0.3, 0.4], height: 0.45, finish: "appliance" },
  { key: "fan", label: "落地扇", group: "appliance", size: [0.4, 0.4], height: 1.2, finish: "appliance" },
  { key: "tower-fan", label: "塔扇", group: "appliance", size: [0.3, 0.3], height: 1.0, finish: "appliance" },

  // ── 卫浴 ─────────────────────────────────────────────────────
  { key: "toilet", label: "马桶", group: "bathroom", size: [0.4, 0.7], height: 0.75, finish: "soft" },
  { key: "urinal", label: "小便斗", group: "bathroom", size: [0.35, 0.3], height: 0.6, mountHeight: 0.6, mount: "wall", finish: "appliance" },
  { key: "bathtub", label: "浴缸", group: "bathroom", size: [1.6, 0.75], height: 0.55, finish: "appliance" },
  { key: "shower", label: "淋浴间", group: "bathroom", size: [0.9, 0.9], height: 2.0, finish: "appliance" },
  { key: "sink", label: "洗手台", group: "bathroom", size: [0.8, 0.5], height: 0.85, finish: "appliance" },
  { key: "bathroom-cabinet", label: "浴室柜", group: "bathroom", size: [1.0, 0.5], height: 0.85, finish: "appliance" },
  { key: "mirror-cabinet", label: "镜柜", group: "bathroom", size: [0.8, 0.15], height: 0.7, mountHeight: 1.3, mount: "wall", finish: "appliance" },
  { key: "medicine-cabinet", label: "药柜", group: "bathroom", size: [0.4, 0.12], height: 0.5, mountHeight: 1.5, mount: "wall", finish: "appliance" },
  { key: "towel-rack", label: "毛巾架", group: "bathroom", size: [0.6, 0.1], height: 0.08, mountHeight: 1.2, mount: "wall", finish: "dark" },
  { key: "towel-warmer", label: "电热毛巾架", group: "bathroom", size: [0.5, 0.1], height: 0.8, mountHeight: 0.8, mount: "wall", finish: "dark" },
  { key: "scale", label: "体重秤", group: "bathroom", size: [0.3, 0.3], height: 0.03, finish: "appliance" },
  { key: "bath-mat", label: "浴垫", group: "bathroom", size: [0.6, 0.4], height: 0.01, finish: "rug" },
  { key: "bathroom-heater", label: "浴霸", group: "bathroom", size: [0.3, 0.3], height: 0.15, mountHeight: 2.6, mount: "ceiling", finish: "appliance" },

  // ── 暖通 ─────────────────────────────────────────────────────
  { key: "water-heater", label: "热水器", group: "climate", size: [0.4, 0.3], height: 0.6, mountHeight: 1.6, mount: "wall", finish: "appliance" },
  { key: "boiler", label: "燃气壁挂炉", group: "climate", size: [0.45, 0.3], height: 0.7, mountHeight: 1.2, mount: "wall", finish: "appliance" },
  { key: "radiator", label: "暖气片", group: "climate", size: [1.2, 0.1], height: 0.6, mountHeight: 0.1, mount: "wall", finish: "appliance" },
  { key: "electric-heater", label: "电暖器", group: "climate", size: [0.8, 0.2], height: 0.5, finish: "appliance" },
  { key: "oil-heater", label: "油汀", group: "climate", size: [0.5, 0.3], height: 0.6, finish: "appliance" },
  { key: "heat-pump", label: "热泵", group: "climate", size: [0.9, 0.35], height: 0.7, finish: "appliance" },
  { key: "ac-outdoor", label: "空调外机", group: "climate", size: [0.9, 0.35], height: 0.65, finish: "appliance" },
  { key: "ventilation", label: "新风机", group: "climate", size: [0.9, 0.3], height: 0.3, mountHeight: 2.2, mount: "wall", finish: "appliance" },
  { key: "exhaust-fan", label: "排气扇", group: "climate", size: [0.3, 0.3], height: 0.1, mountHeight: 2.6, mount: "ceiling", finish: "appliance" },
  { key: "fan-coil", label: "风机盘管", group: "climate", size: [0.9, 0.5], height: 0.3, mountHeight: 2.5, mount: "ceiling", finish: "appliance" },
  { key: "water-softener", label: "软水机", group: "climate", size: [0.3, 0.5], height: 1.1, finish: "appliance" },
  { key: "buffer-tank", label: "缓冲水箱", group: "climate", size: [0.5, 0.5], height: 1.5, finish: "appliance" },

  // ── 能源 ─────────────────────────────────────────────────────
  { key: "solar-panel", label: "太阳能板", group: "energy", size: [1.0, 1.7], height: 0.04, finish: "dark" },
  { key: "inverter", label: "逆变器", group: "energy", size: [0.4, 0.2], height: 0.6, mountHeight: 1.3, mount: "wall", finish: "appliance" },
  { key: "home-battery", label: "家用电池", group: "energy", size: [0.6, 0.3], height: 0.9, mountHeight: 0.3, mount: "wall", finish: "appliance" },
  { key: "wallbox", label: "充电桩", group: "energy", size: [0.3, 0.15], height: 0.7, mountHeight: 1.0, mount: "wall", finish: "appliance" },
  { key: "energy-meter", label: "电表", group: "energy", size: [0.2, 0.1], height: 0.25, mountHeight: 1.6, mount: "wall", finish: "appliance" },
  { key: "distribution-box", label: "配电箱", group: "energy", size: [0.4, 0.1], height: 0.5, mountHeight: 1.5, mount: "wall", finish: "appliance" },

  // ── 办公 ─────────────────────────────────────────────────────
  { key: "desk", label: "书桌", group: "office", size: [1.2, 0.6], height: 0.75, finish: "wood" },
  { key: "office-chair", label: "办公椅", group: "office", size: [0.6, 0.6], height: 1.1, finish: "soft" },
  { key: "filing-cabinet", label: "文件柜", group: "office", size: [0.5, 0.6], height: 0.7, finish: "dark" },
  { key: "monitor", label: "显示器", group: "office", size: [0.6, 0.2], height: 0.45, finish: "dark" },
  { key: "laptop", label: "笔记本电脑", group: "office", size: [0.35, 0.25], height: 0.02, finish: "dark" },
  { key: "computer-tower", label: "主机", group: "office", size: [0.2, 0.45], height: 0.45, finish: "appliance" },
  { key: "printer", label: "打印机", group: "office", size: [0.45, 0.4], height: 0.25, finish: "appliance" },
  { key: "shredder", label: "碎纸机", group: "office", size: [0.35, 0.3], height: 0.5, finish: "appliance" },
  { key: "whiteboard", label: "白板", group: "office", size: [1.2, 0.03], height: 0.9, mountHeight: 1.0, mount: "wall", finish: "appliance" },

  // ── 装饰 ─────────────────────────────────────────────────────
  { key: "curtain", label: "窗帘", group: "decor", size: [1.8, 0.15], height: 2.4, mountHeight: 2.5, mount: "wall", hangs: true, finish: "soft" },
  { key: "rug", label: "地毯", group: "decor", size: [2.0, 1.4], height: 0.02, finish: "rug" },
  { key: "painting", label: "挂画", group: "decor", size: [0.6, 0.05], height: 0.8, mountHeight: 1.5, mount: "wall", finish: "wood" },
  { key: "photo-wall", label: "照片墙", group: "decor", size: [1.2, 0.03], height: 0.9, mountHeight: 1.5, mount: "wall", hangs: true, finish: "wood" },
  { key: "tapestry", label: "挂毯", group: "decor", size: [1.0, 0.02], height: 1.4, mountHeight: 2.1, mount: "wall", hangs: true, finish: "soft" },
  { key: "mirror", label: "镜子", group: "decor", size: [0.6, 0.05], height: 1.2, mountHeight: 1.3, mount: "wall", finish: "appliance" },
  { key: "floor-mirror", label: "落地镜", group: "decor", size: [0.6, 0.06], height: 1.8, finish: "appliance" },
  { key: "clock", label: "挂钟", group: "decor", size: [0.35, 0.05], height: 0.35, mountHeight: 1.9, mount: "wall", finish: "wood" },
  { key: "vase", label: "花瓶", group: "decor", size: [0.2, 0.2], height: 0.4, finish: "appliance" },
  { key: "sculpture", label: "摆件", group: "decor", size: [0.15, 0.15], height: 0.3, finish: "appliance" },
  { key: "candle", label: "蜡烛", group: "decor", size: [0.08, 0.08], height: 0.15, finish: "appliance" },
  { key: "diffuser", label: "香薰机", group: "decor", size: [0.1, 0.1], height: 0.15, finish: "appliance" },
  { key: "decorative-bowl", label: "装饰碗", group: "decor", size: [0.25, 0.25], height: 0.08, finish: "wood" },
  { key: "photo-frame", label: "相框", group: "decor", size: [0.2, 0.12], height: 0.25, finish: "wood" },
  { key: "book-stack", label: "书堆", group: "decor", size: [0.25, 0.2], height: 0.15, finish: "dark" },
  { key: "cushion", label: "靠垫", group: "decor", size: [0.45, 0.15], height: 0.4, finish: "soft" },
  { key: "other", label: "其他", group: "decor", size: [0.8, 0.8], height: 0.6, finish: "wood" },

  // ── 绿植 ─────────────────────────────────────────────────────
  { key: "plant", label: "绿植", group: "plants", size: [0.5, 0.5], height: 1.1, finish: "leaf" },
  { key: "tree", label: "大型盆栽树", group: "plants", size: [0.8, 0.8], height: 1.8, finish: "leaf" },
  { key: "small-plant", label: "小盆栽", group: "plants", size: [0.2, 0.2], height: 0.3, finish: "leaf" },
  { key: "bonsai", label: "盆景", group: "plants", size: [0.3, 0.3], height: 0.5, finish: "leaf" },
  { key: "succulent", label: "多肉", group: "plants", size: [0.1, 0.1], height: 0.1, finish: "leaf" },
  { key: "hanging-plant", label: "吊篮绿植", group: "plants", size: [0.4, 0.4], height: 0.6, mountHeight: 2.2, mount: "ceiling", hangs: true, finish: "leaf" },
  { key: "plant-stand", label: "花架", group: "plants", size: [0.4, 0.4], height: 1.0, finish: "leaf" },
  { key: "flower-box", label: "花箱", group: "plants", size: [0.6, 0.2], height: 0.2, finish: "leaf" },
  { key: "planter", label: "花盆", group: "plants", size: [0.5, 0.5], height: 0.5, finish: "leaf" },

  // ── 家务 ─────────────────────────────────────────────────────
  { key: "laundry-basket", label: "洗衣篮", group: "household", size: [0.4, 0.4], height: 0.5, finish: "soft" },
  { key: "clothes-rack", label: "挂衣架", group: "household", size: [1.2, 0.5], height: 1.6, finish: "wood" },
  { key: "drying-rack", label: "晾衣架", group: "household", size: [1.5, 0.6], height: 1.1, finish: "wood" },
  { key: "ironing-board", label: "熨衣板", group: "household", size: [1.3, 0.4], height: 0.9, finish: "soft" },
  { key: "trash-bin", label: "垃圾桶", group: "household", size: [0.3, 0.3], height: 0.5, finish: "dark" },
  { key: "recycle-bin", label: "分类垃圾桶", group: "household", size: [0.6, 0.35], height: 0.6, finish: "appliance" },
  { key: "broom", label: "扫把", group: "household", size: [0.3, 0.05], height: 1.2, finish: "wood" },
  { key: "mop", label: "拖把", group: "household", size: [0.3, 0.05], height: 1.3, finish: "wood" },
  { key: "handheld-vacuum", label: "手持吸尘器", group: "household", size: [0.3, 0.3], height: 1.1, finish: "appliance" },
  { key: "sewing-machine", label: "缝纫机", group: "household", size: [0.4, 0.3], height: 0.3, finish: "appliance" },
  { key: "step-ladder", label: "人字梯", group: "household", size: [0.45, 0.1], height: 1.4, finish: "dark" },

  // ── 户外 ─────────────────────────────────────────────────────
  { key: "outdoor-tree", label: "庭院树", group: "outdoor", size: [2.5, 2.5], height: 4.0, finish: "leaf" },
  { key: "shrub", label: "灌木", group: "outdoor", size: [0.6, 0.6], height: 0.6, finish: "leaf" },
  { key: "hedge", label: "绿篱", group: "outdoor", size: [1.5, 0.5], height: 1.0, finish: "leaf" },
  { key: "palm", label: "棕榈", group: "outdoor", size: [0.6, 0.6], height: 2.0, finish: "leaf" },
  { key: "lawn", label: "草坪", group: "outdoor", size: [2.0, 2.0], height: 0.02, finish: "rug" },
  { key: "flowerbed", label: "花坛", group: "outdoor", size: [1.5, 0.5], height: 0.3, finish: "leaf" },
  { key: "car", label: "汽车", group: "outdoor", size: [1.8, 4.5], height: 1.5, finish: "dark" },
  { key: "bicycle", label: "自行车", group: "outdoor", size: [0.5, 1.8], height: 1.0, finish: "dark" },
  { key: "motorbike", label: "摩托车", group: "outdoor", size: [0.7, 2.0], height: 1.1, finish: "dark" },
  { key: "scooter", label: "电动车", group: "outdoor", size: [0.6, 1.7], height: 1.1, finish: "dark" },
  { key: "bbq", label: "烧烤炉", group: "outdoor", size: [0.6, 0.6], height: 1.0, finish: "dark" },
  { key: "fire-pit", label: "火盆", group: "outdoor", size: [0.8, 0.8], height: 0.5, finish: "dark" },
  { key: "patio-table", label: "户外桌", group: "outdoor", size: [1.2, 0.8], height: 0.75, finish: "dark" },
  { key: "patio-chair", label: "户外椅", group: "outdoor", size: [0.5, 0.5], height: 0.85, finish: "soft" },
  { key: "outdoor-sofa", label: "户外沙发", group: "outdoor", size: [2.0, 0.9], height: 0.75, finish: "soft" },
  { key: "sun-lounger", label: "躺椅", group: "outdoor", size: [0.7, 1.9], height: 0.4, finish: "soft" },
  { key: "patio-umbrella", label: "遮阳伞", group: "outdoor", size: [2.0, 2.0], height: 2.3, finish: "soft" },
  { key: "pergola", label: "廊架", group: "outdoor", size: [3.0, 3.0], height: 2.5, finish: "dark" },
  { key: "deck", label: "木平台", group: "outdoor", size: [3.0, 3.0], height: 0.1, finish: "rug" },
  { key: "fence", label: "围栏", group: "outdoor", size: [2.0, 0.08], height: 1.5, finish: "wood" },
  { key: "gate", label: "大门", group: "outdoor", size: [2.0, 0.1], height: 1.5, finish: "wood" },
  { key: "mailbox", label: "信箱", group: "outdoor", size: [0.3, 0.3], height: 1.0, finish: "dark" },
  { key: "sprinkler", label: "喷灌头", group: "outdoor", size: [0.1, 0.1], height: 0.05, finish: "appliance" },
  { key: "hose-reel", label: "水管卷盘", group: "outdoor", size: [0.4, 0.4], height: 0.5, finish: "appliance" },
  { key: "rain-barrel", label: "雨水桶", group: "outdoor", size: [0.5, 0.5], height: 1.0, finish: "dark" },
  { key: "pool", label: "泳池", group: "outdoor", size: [3.0, 1.5], height: 0.3, finish: "appliance" },
  { key: "hot-tub", label: "按摩池", group: "outdoor", size: [1.8, 1.8], height: 0.9, finish: "appliance" },
  { key: "awning", label: "遮阳篷", group: "outdoor", size: [3.0, 2.0], height: 0.1, mountHeight: 2.5, mount: "wall", hangs: true, finish: "soft" },
  { key: "garden-shed", label: "工具房", group: "outdoor", size: [2.0, 1.5], height: 2.0, finish: "dark" },

  // ── 建筑结构 ─────────────────────────────────────────────────
  { key: "stairs", label: "楼梯", group: "structure", size: [1.0, 3.0], height: 2.7, finish: "structure" },
  { key: "spiral-stairs", label: "旋转楼梯", group: "structure", size: [1.6, 1.6], height: 2.7, finish: "structure" },
  { key: "railing", label: "栏杆", group: "structure", size: [2.0, 0.05], height: 1.0, finish: "structure" },
  { key: "column", label: "柱子", group: "structure", size: [0.3, 0.3], height: 2.7, finish: "structure" },
  { key: "partition", label: "隔断墙", group: "structure", size: [2.0, 0.1], height: 2.7, finish: "structure" },
  { key: "screen-divider", label: "屏风", group: "structure", size: [1.5, 0.03], height: 1.7, finish: "structure" },
  { key: "arch", label: "拱门", group: "structure", size: [1.2, 0.2], height: 2.2, finish: "structure" },
  { key: "fireplace", label: "壁炉", group: "structure", size: [1.4, 0.4], height: 1.0, finish: "structure" },
  { key: "steps", label: "台阶", group: "structure", size: [2.0, 0.3], height: 0.15, finish: "structure" },

  // ── 儿童 ─────────────────────────────────────────────────────
  { key: "crib", label: "婴儿床", group: "kids", size: [0.7, 1.3], height: 0.6, finish: "soft" },
  { key: "kids-bed", label: "儿童床", group: "kids", size: [1.2, 1.9], height: 0.5, finish: "soft" },
  { key: "changing-table", label: "尿布台", group: "kids", size: [0.6, 0.45], height: 0.9, finish: "soft" },
  { key: "high-chair", label: "宝宝餐椅", group: "kids", size: [0.5, 0.5], height: 1.0, finish: "soft" },
  { key: "kids-chair", label: "儿童椅", group: "kids", size: [0.35, 0.35], height: 0.55, finish: "soft" },
  { key: "study-desk", label: "学习桌", group: "kids", size: [1.0, 0.6], height: 0.72, finish: "dark" },
  { key: "toy-box", label: "玩具箱", group: "kids", size: [0.6, 0.4], height: 0.5, finish: "dark" },
  { key: "play-mat", label: "爬行垫", group: "kids", size: [1.8, 2.0], height: 0.03, finish: "rug" },
  { key: "rocking-horse", label: "木马", group: "kids", size: [0.8, 0.35], height: 0.6, finish: "wood" },
  { key: "swing", label: "秋千", group: "kids", size: [1.5, 1.0], height: 2.0, mountHeight: 2.5, mount: "ceiling", hangs: true, finish: "wood" },
  { key: "slide", label: "滑梯", group: "kids", size: [0.6, 1.8], height: 1.2, finish: "appliance" },
  { key: "trampoline", label: "蹦床", group: "kids", size: [2.5, 2.5], height: 0.9, finish: "dark" },
  { key: "sandbox", label: "沙坑", group: "kids", size: [1.5, 1.5], height: 0.15, finish: "wood" },
  { key: "playhouse", label: "游戏屋", group: "kids", size: [1.3, 1.3], height: 1.5, finish: "wood" },

  // ── 健身 ─────────────────────────────────────────────────────
  { key: "treadmill", label: "跑步机", group: "fitness", size: [0.8, 1.8], height: 1.4, finish: "dark" },
  { key: "exercise-bike", label: "动感单车", group: "fitness", size: [0.5, 1.1], height: 1.3, finish: "dark" },
  { key: "elliptical", label: "椭圆机", group: "fitness", size: [0.6, 1.6], height: 1.6, finish: "dark" },
  { key: "rowing-machine", label: "划船机", group: "fitness", size: [0.6, 2.4], height: 0.6, finish: "dark" },
  { key: "weight-rack", label: "深蹲架", group: "fitness", size: [1.3, 1.2], height: 2.0, finish: "dark" },
  { key: "dumbbell-rack", label: "哑铃架", group: "fitness", size: [0.8, 0.4], height: 0.8, finish: "dark" },
  { key: "kettlebell", label: "壶铃", group: "fitness", size: [0.2, 0.2], height: 0.3, finish: "dark" },
  { key: "yoga-mat", label: "瑜伽垫", group: "fitness", size: [0.6, 1.8], height: 0.02, finish: "rug" },
  { key: "pull-up-bar", label: "单杠", group: "fitness", size: [1.2, 0.1], height: 2.2, finish: "dark" },
  { key: "punching-bag", label: "沙袋", group: "fitness", size: [0.4, 0.4], height: 1.6, mountHeight: 2.5, mount: "ceiling", hangs: true, finish: "dark" },
  { key: "massage-chair", label: "按摩椅", group: "fitness", size: [0.8, 1.3], height: 1.1, finish: "soft" },

  // ── 宠物 ─────────────────────────────────────────────────────
  { key: "pet-bed", label: "宠物窝", group: "pets", size: [0.6, 0.5], height: 0.2, finish: "soft" },
  { key: "pet-bowl", label: "宠物碗", group: "pets", size: [0.2, 0.2], height: 0.08, finish: "soft" },
  { key: "cat-tree", label: "猫爬架", group: "pets", size: [0.6, 0.6], height: 1.5, finish: "soft" },
  { key: "pet-crate", label: "宠物笼", group: "pets", size: [0.8, 0.6], height: 0.6, finish: "soft" },
  { key: "litter-box", label: "猫砂盆", group: "pets", size: [0.5, 0.4], height: 0.4, finish: "soft" },
  { key: "aquarium", label: "鱼缸", group: "pets", size: [0.8, 0.4], height: 0.6, finish: "appliance" },
  { key: "terrarium", label: "生态缸", group: "pets", size: [0.5, 0.4], height: 0.6, finish: "appliance" },
  { key: "bird-cage", label: "鸟笼", group: "pets", size: [0.4, 0.4], height: 1.0, finish: "dark" },
  { key: "dog-house", label: "狗屋", group: "pets", size: [0.8, 0.7], height: 0.7, finish: "soft" },
  { key: "pet-gate", label: "宠物门栏", group: "pets", size: [0.8, 0.05], height: 0.6, finish: "wood" }
];

const FURNITURE_BY_KEY = new Map(FURNITURE_CATALOG.map((item) => [item.key, item]));

/** 取品类条目；未登记的类型按 other 兜底，不抛异常（用户手改 JSON 不该白屏）。 */
export function furnitureCategory(key: string): FurnitureCategory {
  return FURNITURE_BY_KEY.get(key) ?? FURNITURE_BY_KEY.get("other")!;
}

/** 编辑器按分组渲染"添加家具"列表。 */
export function furnitureByGroup(language?: string): Array<{ group: FurnitureGroup; label: string; items: FurnitureCategory[] }> {
  // 顺序按"用户装修时会依次经过的空间"排：
  // 客厅 → 卧室 → 厨房 → 卫浴 → 家电/暖通/能源 → 工作区 → 软装 → 户外/结构 → 特定人群
  const groups: FurnitureGroup[] = [
    "smart", "seating", "sleeping", "surface", "storage", "living",
    "kitchen", "appliance", "bathroom", "climate", "energy",
    "office", "decor", "plants", "household",
    "outdoor", "structure", "kids", "fitness", "pets"
  ];
  return groups.map((group) => ({
    group,
    label: furnitureGroupLabel(group, language),
    items: FURNITURE_CATALOG.filter((item) => item.group === group)
  }));
}

const ROOM_TYPE_GROUPS: Array<{ pattern: RegExp; groups: FurnitureGroup[]; label: string; labelEn: string }> = [
  { pattern: /儿童房|宝宝房|婴儿房|kids|nursery|children/i, groups: ["kids", "sleeping", "storage", "decor", "smart"], label: "儿童房", labelEn: "Kids" },
  { pattern: /衣帽间|衣帽|衣柜|closet|wardrobe|dressing/i, groups: ["storage", "decor", "smart"], label: "衣帽间", labelEn: "Closet" },
  { pattern: /卧室|主卧|次卧|老人房|客房|bedroom|guest/i, groups: ["sleeping", "storage", "surface", "seating", "decor", "smart"], label: "卧室", labelEn: "Bedroom" },
  { pattern: /厨房|餐厨|kitchen/i, groups: ["kitchen", "appliance", "surface", "storage", "smart"], label: "厨房", labelEn: "Kitchen" },
  { pattern: /餐厅|dining/i, groups: ["surface", "seating", "kitchen", "decor", "storage", "smart"], label: "餐厅", labelEn: "Dining" },
  { pattern: /卫|浴|洗手间|厕所|bath|toilet|wc/i, groups: ["bathroom", "household", "storage", "smart"], label: "卫生间", labelEn: "Bathroom" },
  { pattern: /客厅|起居|影音|living|media|theatre/i, groups: ["seating", "living", "surface", "storage", "plants", "decor", "smart"], label: "客厅", labelEn: "Living" },
  { pattern: /书房|办公|工作|study|office/i, groups: ["office", "surface", "seating", "storage", "smart"], label: "书房", labelEn: "Study" },
  { pattern: /阳台|露台|天台|庭院|花园|院|outdoor|balcony|terrace|garden|patio/i, groups: ["plants", "outdoor", "seating", "household"], label: "户外", labelEn: "Outdoor" },
  { pattern: /健身|gym|fitness/i, groups: ["fitness", "household", "smart"], label: "健身区", labelEn: "Gym" },
  { pattern: /车库|停车|garage|parking/i, groups: ["outdoor", "energy", "climate", "storage", "smart"], label: "车库", labelEn: "Garage" },
  { pattern: /洗衣|家政|杂物|家务|laundry|utility/i, groups: ["household", "appliance", "storage", "smart"], label: "家政区", labelEn: "Laundry" },
  { pattern: /储物|储藏|仓库|storage room|pantry/i, groups: ["storage", "household", "smart"], label: "储物间", labelEn: "Storage" },
  { pattern: /玄关|门厅|入口|entry|foyer/i, groups: ["storage", "household", "decor", "smart"], label: "玄关", labelEn: "Entry" },
  { pattern: /走廊|过道|楼梯间|corridor|hallway|stairwell/i, groups: ["decor", "storage", "smart"], label: "走廊", labelEn: "Hallway" },
  { pattern: /宠物|猫|狗|pet/i, groups: ["pets", "household", "smart"], label: "宠物区", labelEn: "Pets" }
];

export type RoomFurnitureHint = { label: string; groups: FurnitureGroup[] };

export function roomFurnitureHint(roomName: string | null | undefined, language?: string): RoomFurnitureHint | null {
  const name = (roomName ?? "").trim();
  if (!name) return null;
  const zh = isZhLanguage(language);
  for (const rule of ROOM_TYPE_GROUPS) {
    if (rule.pattern.test(name)) return { label: zh ? rule.label : rule.labelEn, groups: rule.groups };
  }
  return null;
}

/** 家具库的一栏（一个 optgroup）。recommended = 这栏是按房间类型推出来的。 */
export type FurnitureLibrarySection = {
  group: FurnitureGroup;
  label: string;
  items: FurnitureCategory[];
  recommended: boolean;
};

/**
 * 家具库的渲染顺序：按房间类型推荐的分组在前（每个只出现一次），其余分组在后。
 */
export function furnitureLibrary(
  roomName: string | null | undefined,
  options: { onlyRecommended?: boolean; language?: string } = {}
): { hint: RoomFurnitureHint | null; sections: FurnitureLibrarySection[] } {
  const hint = roomFurnitureHint(roomName, options.language);
  const byGroup = furnitureByGroup(options.language);
  const sections: FurnitureLibrarySection[] = [];
  const used = new Set<FurnitureGroup>();
  for (const group of hint?.groups ?? []) {
    const bucket = byGroup.find((candidate) => candidate.group === group);
    if (!bucket || bucket.items.length === 0) continue;
    used.add(group);
    sections.push({ group, label: bucket.label, items: bucket.items, recommended: true });
  }
  // 认不出房间时"只推荐"没有依据：退回全量，否则下拉是空的
  if (!options.onlyRecommended || !hint) {
    for (const bucket of byGroup) {
      if (used.has(bucket.group) || bucket.items.length === 0) continue;
      sections.push({ group: bucket.group, label: bucket.label, items: bucket.items, recommended: false });
    }
  }
  return { hint, sections };
}

/**
 * 同尺寸家族（NeonPlan 的"同尺寸家族胶囊"）：同组里长宽都在 ±20% 以内的其它品类，
 * 用户放了一张沙发想换成双人位，不用再翻 300 项的下拉。
 */
export function similarFurniture(key: string, limit = 8): FurnitureCategory[] {
  const base = FURNITURE_BY_KEY.get(key);
  if (!base) return [];
  return FURNITURE_CATALOG.filter(
    (item) =>
      item.group === base.group &&
      item.key !== key &&
      item.size[0] >= base.size[0] * 0.8 &&
      item.size[0] <= base.size[0] * 1.2 &&
      item.size[1] >= base.size[1] * 0.8 &&
      item.size[1] <= base.size[1] * 1.2
  ).slice(0, limit);
}

/** 灯具品类：决定几何外形与默认安装高度。 */
export type LightCategory = {
  key: string;
  label: string;
  /** 默认离地安装高度（米）：吸顶灯贴顶、台灯在桌面 */
  mountHeight: number;
  /** 默认尺寸 [宽, 深]，米 */
  size: [number, number];
  /** 是否吊挂（用吊线连到天花板） */
  pendant: boolean;
  /** 发光体形状，渲染层据此画灯罩/灯丝 */
  shape: "panel" | "bulb" | "ring" | "strip" | "spot" | "sphere" | "cone";
};

/**
 * 灯具目录。不能按每个 SKU 建模（易来有几百个型号），
 * 所以按"用户在客厅里看到的那几种灯"归类——用户要的是"我家客厅那盏吸顶灯"，
 * 不是"YLXD76YL 的 3D 模型"。
 */
export const LIGHT_CATALOG: LightCategory[] = [
  { key: "ceiling", label: "吸顶灯", mountHeight: 2.75, size: [0.6, 0.6], pendant: false, shape: "panel" },
  { key: "pendant", label: "吊灯", mountHeight: 1.9, size: [0.4, 0.4], pendant: true, shape: "sphere" },
  { key: "downlight", label: "筒灯", mountHeight: 2.75, size: [0.15, 0.15], pendant: false, shape: "ring" },
  { key: "spotlight", label: "射灯", mountHeight: 2.75, size: [0.1, 0.1], pendant: false, shape: "spot" },
  { key: "table-lamp", label: "台灯", mountHeight: 0.75, size: [0.25, 0.25], pendant: false, shape: "cone" },
  { key: "floor-lamp", label: "落地灯", mountHeight: 1.5, size: [0.35, 0.35], pendant: false, shape: "cone" },
  { key: "wall-lamp", label: "壁灯", mountHeight: 1.9, size: [0.2, 0.12], pendant: false, shape: "cone" },
  { key: "light-strip", label: "灯带", mountHeight: 2.7, size: [1.2, 0.05], pendant: false, shape: "strip" },
  { key: "ambient", label: "氛围灯", mountHeight: 0.35, size: [0.15, 0.15], pendant: false, shape: "bulb" },
  // 装修里常见、Yeelight 产品线也覆盖的几类：
  { key: "magnetic-track", label: "磁吸轨道灯", mountHeight: 2.8, size: [1.5, 0.05], pendant: false, shape: "strip" },
  { key: "grille-lamp", label: "格栅灯", mountHeight: 2.75, size: [0.6, 0.15], pendant: false, shape: "panel" },
  { key: "linear-lamp", label: "线条灯", mountHeight: 2.75, size: [1.2, 0.08], pendant: false, shape: "strip" },
  { key: "mirror-lamp", label: "镜前灯", mountHeight: 1.8, size: [0.6, 0.08], pendant: false, shape: "strip" },
  { key: "cabinet-lamp", label: "橱柜灯", mountHeight: 1.5, size: [0.6, 0.05], pendant: false, shape: "strip" },
  { key: "floor-guide", label: "地脚灯", mountHeight: 0.3, size: [0.1, 0.05], pendant: false, shape: "spot" },
  { key: "garden-lamp", label: "庭院灯", mountHeight: 0.8, size: [0.2, 0.2], pendant: false, shape: "sphere" },
  { key: "monitor-light", label: "屏幕挂灯", mountHeight: 1.3, size: [0.5, 0.06], pendant: false, shape: "strip" },
  { key: "projection-lamp", label: "投影灯", mountHeight: 2.5, size: [0.2, 0.2], pendant: false, shape: "spot" },
  { key: "ceiling-fan-lamp", label: "风扇灯", mountHeight: 2.6, size: [0.9, 0.9], pendant: false, shape: "panel" }
];

const LIGHT_BY_KEY = new Map(LIGHT_CATALOG.map((item) => [item.key, item]));

const LIGHT_LABEL_EN: Record<string, string> = {
  ceiling: "Ceiling Light",
  pendant: "Pendant Light",
  downlight: "Downlight",
  spotlight: "Spotlight",
  "table-lamp": "Table Lamp",
  "floor-lamp": "Floor Lamp",
  "wall-lamp": "Wall Sconce",
  "light-strip": "Light Strip",
  ambient: "Ambient Light",
  "magnetic-track": "Magnetic Track Light",
  "grille-lamp": "Grille Light",
  "linear-lamp": "Linear Light",
  "mirror-lamp": "Mirror Light",
  "cabinet-lamp": "Cabinet Light",
  "floor-guide": "Step Light",
  "garden-lamp": "Garden Light",
  "monitor-light": "Monitor Light Bar",
  "projection-lamp": "Projection Light",
  "ceiling-fan-lamp": "Ceiling Fan Light"
};

const FURNITURE_LABEL_EN_OVERRIDES: Record<string, string> = {
  "smart-switch-2": "2-Gang Switch",
  "smart-switch-3": "3-Gang Switch",
  "full-screen-panel": "Full-Screen Switch",
  "co2-sensor": "CO₂ Sensor",
  "air-sensor": "Air Quality Sensor",
  "ir-hub": "IR Hub",
  "ac-companion": "AC Companion",
  "ac-outdoor": "AC Outdoor Unit",
  "wifi-ap": "Wi-Fi AP",
  nas: "NAS",
  ups: "UPS",
  tv: "TV",
  "tv-stand": "TV Stand",
  bbq: "BBQ Grill",
  bed: "Double Bed",
  "bed-double": "King Bed",
  "bed-single": "Single Bed",
  "sectional-sofa": "L-Shaped Sofa",
  "pull-up-bar": "Pull-Up Bar",
  "ev-charger": "EV Charger",
  "hifi-rack": "Hi-Fi Rack",
  other: "Other"
};

const EN_ACRONYMS: Record<string, string> = {
  tv: "TV",
  ac: "AC",
  ir: "IR",
  co2: "CO₂",
  wifi: "Wi-Fi",
  ap: "AP",
  nas: "NAS",
  ups: "UPS",
  bbq: "BBQ",
  ev: "EV",
  led: "LED",
  pc: "PC",
  dj: "DJ"
};

function englishFromKey(key: string): string {
  const override = FURNITURE_LABEL_EN_OVERRIDES[key];
  if (override) return override;
  return key
    .split("-")
    .map((part) => EN_ACRONYMS[part] ?? (part ? part[0].toUpperCase() + part.slice(1) : ""))
    .join(" ");
}

/** Localized label for a furniture catalog item or key. */
export function furnitureLabel(keyOrItem: string | Pick<FurnitureCategory, "key" | "label">, language?: string): string {
  const item = typeof keyOrItem === "string" ? furnitureCategory(keyOrItem) : keyOrItem;
  if (isZhLanguage(language)) return item.label;
  return englishFromKey(item.key);
}

/** Localized label for a light catalog item or key. */
export function lightLabel(keyOrItem: string | Pick<LightCategory, "key" | "label">, language?: string): string {
  const item = typeof keyOrItem === "string" ? lightCategory(keyOrItem) : keyOrItem;
  if (!item) return typeof keyOrItem === "string" ? englishFromKey(keyOrItem) : "";
  if (isZhLanguage(language)) return item.label;
  return LIGHT_LABEL_EN[item.key] ?? englishFromKey(item.key);
}

/** 取灯具体条目；未登记的灯具类型返回 null（当作普通飘浮装饰物渲染）。 */
export function lightCategory(key: string | null | undefined): LightCategory | null {
  if (!key) return null;
  return LIGHT_BY_KEY.get(key) ?? null;
}

/** 判断某个 type 键是不是灯具（编辑器据此决定是否给"绑定实体"入口）。 */
export function isLightKey(key: string): boolean {
  return LIGHT_BY_KEY.has(key);
}

/**
 * 图上一件家具 / 灯具的落地尺寸 [宽, 深]（米）：文档里显式写了就用文档的，
 * 没写回落到品类默认——灯具看灯具目录，其余看家具目录。
 *
 * 为什么要有它：右键「尺寸复位」会删掉文档里的 size，此前三处各写了一个兜底——
 * 仪表盘 2D 画成 0.1m 的小圆点，编辑器 2D 与 3D 画成 0.8×0.8 的方块，
 * 同一件东西在两个视图里大小对不上。尺寸的答案只能有一个。
 */
export function fixtureFootprint(item: {
  type: string;
  size?: [number, number] | null;
  lightKind?: string | null;
  light?: string | null;
}): [number, number] {
  const [w, d] = item.size ?? [];
  if (typeof w === "number" && typeof d === "number" && w > 0 && d > 0 && Number.isFinite(w) && Number.isFinite(d)) {
    return [w, d];
  }
  // 只有真是灯具目录里的 key 才按灯具算：文档里 lightKind 可能残留一个非灯具的值
  const lightKey = item.lightKind ?? item.light;
  const light = lightKey ? lightCategory(lightKey) : null;
  if (light) return light.size;
  return furnitureCategory(item.type).size;
}
