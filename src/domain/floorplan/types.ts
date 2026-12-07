/**
 * 自研户型数据格式 v1 —— 模型层契约（草案，2026-12-01）。
 *
 * 坐标系约定：
 * - 单位一律米（`unit: "m"`），v1 不支持其他单位；
 * - 每层独立局部坐标系，原点在该层平面左上角，y 轴向下（与 SVG/屏幕一致，渲染层无需翻转）；
 * - `points` 为房间多边形顶点序列（米），至少 3 点；房间 id 层内唯一（跨层允许重名），
 *   重复时保留首个、丢弃后续并记 warning；
 * - 门/窗的 `at` 为世界坐标锚点，模型层吸附到最近房间边（容差 `SNAP_TOLERANCE_M`，`<=` 边界吸附），
 *   吸附失败的 fixture 保留原始数据并置 `roomId/edgeIndex` 为 null，由渲染层决定丢弃或画孤点。
 *
 * 与 HA 的对应关系：
 * - `floors[].id` 优先按 HA floor registry 的 `floor_id` 匹配；
 *   对不上时若提供了 `level` 则按数值匹配；都不匹配则 `haFloorId=null`（纯几何层，渲染层自行取舍）；
 * - `rooms[].area` 填 HA `area_id`，模型层只在 registry 中真实存在时才回填 `areaId`。
 *
 * 解析原则（与 buildFloorplanModel 同风格）：宽松容错、纯函数、不抛异常。
 * 结构性错误（版本/单位不符）整体拒绝返回 null；字段级坏数据降级保留并记 warnings。
 */

import type { AreaRegistryEntry } from "../../types";
import type {
  DoorState,
  FurnitureStyle,
  OpeningMaterial,
  RoomFloorStyle,
  RoomWallStyle
} from "./appearance";

export type FloorplanFurnitureStyle = FurnitureStyle;
export type FloorplanOpeningMaterial = OpeningMaterial;
export type FloorplanRoomFloorStyle = RoomFloorStyle;
export type FloorplanRoomWallStyle = RoomWallStyle;


/**
 * 户型文档与几何模型的类型定义。
 *
 * 文档类型（FloorplanDoc*）是落盘的 JSON 契约，字段全部可选宽松；
 * 几何类型（Floorplan*Geometry / Layer）是吸附计算后的渲染输入，字段确定。
 * 两者分开是因为文档会被用户手改，几何层必须保证已校验。
 */

export type FloorplanPoint = [number, number];

/**
 * 标注字号作用类别：房间名、家具名、门窗名。
 *
 * 三类的"合适字号"天然不同：房间名要盖住整间房，家具名只是个小标签，
 * 门窗名更小且常被墙压住。所以要能按类分别调，而不是一个全局倍率拉所有文字。
 */
export type FloorplanLabelKind = "room" | "furniture" | "fixture";

export type FloorplanDocRoom = {
  id: string;
  name?: string;
  /** HA area_id；缺失或 registry 不存在时由模型层置空 */
  area?: string;
  /** 户外区域（阳台/露台/花园/车库）：3D 画栏杆不画墙，导出时不强制关联 HA 区域 */
  outdoor?: boolean;
  /** 本房间标注字号的单独倍率（缺省 1）：小房间不想被名字糊满时按间调 */
  labelScale?: number;
  /** 地板样式（类型 / 颜色）；不填走主题默认 */
  floor?: FloorplanRoomFloorStyle;
  /** 墙面样式（类型 / 颜色）；不填走主题默认 */
  wall?: FloorplanRoomWallStyle;
  points: FloorplanPoint[];
};

/** 门的开启形式：决定了 2D 平面图怎么画（单开弧线/双开两边/推拉平行线/纯洞口）。 */
export type FloorplanDoorKind = "single" | "double" | "sliding" | "opening";

/** 窗的开启形式：决定 2D 画法（固定单线/推拉双线/平开带弧/纯洞口）。 */
export type FloorplanWindowKind = "fixed" | "sliding" | "casement" | "opening";

export type FloorplanDocDoor = {
  id?: string;
  at: FloorplanPoint;
  /** 门洞宽度（米） */
  width: number;
  /** 门洞高度（米），立面/3D 用，2D 渲染忽略 */
  height?: number;
  /** 开启形式，缺省 single */
  kind?: FloorplanDoorKind;
  /** 铰链在哪一端（沿墙边方向），缺省 start */
  hinge?: "start" | "end";
  /** 往房间内侧还是外侧开，缺省 in */
  swing?: "in" | "out";
  /** 显示名（"主卧门"）；不填则按所属房间名推导 */
  name?: string;
  /** 本门标注字号的单独倍率（缺省 1） */
  labelScale?: number;
  /** 门上装的智能设备（门磁/智能锁），与家具的 entity 同义 */
  entity?: string;
  /** 门扇开启状态（立体视图用），缺省 closed；平面图始终按制图习惯画开启线 */
  state?: DoorState;
  /** 门板材质，缺省按门型（推拉门玻璃，其余木质） */
  material?: FloorplanOpeningMaterial;
  /** 门板 / 门套颜色；不填走主题默认 */
  color?: string;
};

export type FloorplanDocWindow = {
  id?: string;
  at: FloorplanPoint;
  width: number;
  /** 窗高（米），立面/3D 用；2D 不标数值 */
  height?: number;
  /** 窗台离地高（米），立面/3D 用；2D 按它区分高窗（虚线）与落地窗（加粗） */
  sill?: number;
  /** 开启形式，缺省 fixed */
  kind?: FloorplanWindowKind;
  /** 显示名（"阳台窗"）；不填则按所属房间名推导 */
  name?: string;
  /** 本窗标注字号的单独倍率（缺省 1） */
  labelScale?: number;
  /** 窗上装的智能设备（窗帘电机/窗磁） */
  entity?: string;
  /** 窗框材质，缺省 paint（白色烤漆） */
  material?: FloorplanOpeningMaterial;
  /** 窗框颜色；不填走主题默认 */
  color?: string;
};

export type FloorplanDocFurniture = {
  id?: string;
  /**
   * 家具/装饰物类型。取值见 `FURNITURE_CATALOG`（家具）与 `LIGHT_CATALOG`（灯具）：
   * 沙发/床/桌/椅/柜/电视柜/冰箱/洗衣机/马桶/浴缸/地毯/挂画/绿植…
   * 未登记的类型按 other 渲染，不报错。
   */
  type: string;
  /** 设备/家具的显示名（可选）。自动匹配实体时按它和 HA 的 friendly_name 比对。 */
  name?: string;
  at: FloorplanPoint;
  /** 顺时针旋转角（度），0 = 朝北（-y 方向） */
  rotation?: number;
  /** 外包尺寸 [宽, 深]（米） */
  size?: [number, number];
  /**
   * 绑定的 HA 实体 id（`light.*` / `switch.*` / `media_player.*` / `cover.*`）。
   *
   * 绑定后该物件在 2D/3D 里可以直接点击控制：灯能开关/亮度/色温/色彩，
   * 窗帘能开关，媒体设备能播放暂停。为空则只作装饰。
   */
  entity?: string;
  /**
   * 灯具类型（仅当 type 属于 LIGHT_CATALOG 时有意义）：
   * 吸顶灯/吊灯/筒灯/射灯/台灯/落地灯/壁灯/灯带/氛围灯。
   *
   * 与 type 分开：type 决定几何外形（怎么画/怎么建模），
   * light 决定这个外形是不是发光的、能控制哪些能力。
   */
  light?: string;
  /** 尺寸单位是米；灯具的 height 表示离地安装高度，默认按类型推断 */
  mountHeight?: number;
  /**
   * 离地高度覆盖（米）：物件底边（顶部悬挂件为顶边）离地多高。
   * 不填 = 跟随类型默认（目录 mountHeight / 0）。
   */
  baseHeightM?: number;
  /** 自身高度覆盖（米）：不填 = 按类型默认高度 */
  heightM?: number;
  /** 本物件标注字号的单独倍率（缺省跟随类别设置） */
  labelScale?: number;
  /** 分部件的颜色与材质；没写的部件走默认 */
  style?: FloorplanFurnitureStyle;
};

export type FloorplanDocFloor = {
  id: string;
  /** 相对 HA floor registry 匹配失败时的兜底键 */
  level?: number;
  /** 层高（米），立体视图「全高」按它画，缺省 2.7 */
  ceilingHeight?: number;
  /** 楼层显示名（如 "1F" / "二层"）；编辑器页签与楼层下拉用它 */
  name?: string;
  rooms: FloorplanDocRoom[];
  doors?: FloorplanDocDoor[];
  windows?: FloorplanDocWindow[];
  furniture?: FloorplanDocFurniture[];
};

/**
 * 标注字号的分类设置。
 *
 * 取值是"绝对倍率"，回退链是 物件 → 类别 → 文档全局 `labelScale` → 1，
 * 不做逐层相乘：用户在三处看到 1.2 就是同一个视觉大小，不用心算。
 */
export type FloorplanDocLabels = Partial<Record<FloorplanLabelKind, number>>;

export type FloorplanDocument = {
  version: 1;
  unit: "m";
  floors: FloorplanDocFloor[];
  /** 房间标签字号缩放（1 = 默认，0.5~2.5）；随文档保存，仪表盘同步生效 */
  labelScale?: number;
  /** 标签内容档位：full = 名称+面积+灯数，name = 仅名称，hidden = 隐藏 */
  labelMode?: "full" | "name" | "hidden";
  /** 分类标注字号（房间名 / 家具名 / 门窗名各自可调） */
  labels?: FloorplanDocLabels;
  /**
   * 墙厚（米），整份文档一个值，平面图与立体图共用；缺字段 = 默认 0.12。
   * 解析时夹到 0.05–0.4 并保留到厘米，等于默认值时不落键（见 resolveWallThickness）。
   */
  wallThickness?: number;
};

export type FloorplanDocParseResult = {
  doc: FloorplanDocument | null;
  warnings: string[];
};

export type FloorplanRoomGeometry = {
  roomId: string;
  name: string | null;
  /** HA area_id，仅当 `area` 填写且 registry 真实存在时非空 */
  areaId: string | null;
  outdoor: boolean;
  /** 本房间标注字号倍率（文档值，未填为 null） */
  labelScale: number | null;
  /** 地板 / 墙面样式；null = 走主题默认 */
  floor: FloorplanRoomFloorStyle | null;
  wall: FloorplanRoomWallStyle | null;
  polygon: FloorplanPoint[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
};

export type FloorplanWallFixture = {
  id: string;
  at: FloorplanPoint;
  width: number;
  /** 显示名；未填为 null（渲染层按所属房间名推导） */
  name: string | null;
  /** 标注字号倍率；未填为 null */
  labelScale: number | null;
  /** 绑定的 HA 实体（门磁/智能锁/窗帘电机） */
  entityId: string | null;
  /** 吸附到的房间 id；null = 容差内没有墙段 */
  roomId: string | null;
  /** 吸附到的房间边序号（polygon 边 index）；与 roomId 同 null/非 null */
  edgeIndex: number | null;
  /** 沿边的参数化位置 0-1（起点→终点的比例） */
  offsetRatio: number | null;
};

export type FloorplanDoorGeometry = FloorplanWallFixture & {
  kind: FloorplanDoorKind;
  hinge: "start" | "end";
  swing: "in" | "out";
  height: number | null;
  /** 门扇开启状态（已折算默认值） */
  state: DoorState;
  /** 门板材质（已折算默认值） */
  material: FloorplanOpeningMaterial;
  /** 门板 / 门套颜色；null = 主题默认 */
  color: string | null;
};

export type FloorplanWindowGeometry = FloorplanWallFixture & {
  kind: FloorplanWindowKind;
  height: number | null;
  sill: number | null;
  /** 窗框材质（已折算默认值） */
  material: FloorplanOpeningMaterial;
  /** 窗框颜色；null = 主题默认 */
  color: string | null;
};

export type FloorplanFurnitureGeometry = {
  id: string;
  type: string;
  /** 显示名；自动匹配与面板标题用 */
  name: string | null;
  at: FloorplanPoint;
  rotation: number;
  size: [number, number] | null;
  /** 绑定的 HA 实体 id；null = 纯装饰 */
  entityId: string | null;
  /** 灯具子类型（LIGHT_CATALOG 的键）；null = 不是灯具 */
  lightKind: string | null;
  /** 离地安装高度（米）；null = 按 lightKind 推断 */
  mountHeight: number | null;
  /** 离地高度覆盖（米）；null / 缺省 = 跟随类型默认（目录 mountHeight / 0） */
  baseHeightM?: number | null;
  /** 自身高度覆盖（米）；null / 缺省 = 按类型默认高度 */
  heightM?: number | null;
  /** 本物件标注字号倍率；null = 跟随类别设置 */
  labelScale: number | null;
  /** 分部件的颜色与材质；null = 全部走默认 */
  style: FloorplanFurnitureStyle | null;
};

export type FloorplanGeometryLayer = {
  docFloorId: string;
  haFloorId: string | null;
  haFloorName: string | null;
  /** 层高（米），已折算默认值 */
  ceilingHeight: number;
  /** 墙厚（米），已折算默认值：由 buildFloorplanGeometry 从文档带下来，平面 / 立体渲染都从这里取 */
  wallThickness: number;
  rooms: FloorplanRoomGeometry[];
  doors: FloorplanDoorGeometry[];
  windows: FloorplanWindowGeometry[];
  furniture: FloorplanFurnitureGeometry[];
};

/** 渲染层别名：吸附结果已就绪的窗/家具条目 */
export type FloorplanWindowFixture = FloorplanGeometryLayer["windows"][number];
export type FloorplanDoorFixture = FloorplanGeometryLayer["doors"][number];
export type FloorplanFurnitureFixture = FloorplanFurnitureGeometry;

