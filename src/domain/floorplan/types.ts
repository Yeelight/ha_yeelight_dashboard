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


/**
 * 户型文档与几何模型的类型定义。
 *
 * 文档类型（FloorplanDoc*）是落盘的 JSON 契约，字段全部可选宽松；
 * 几何类型（Floorplan*Geometry / Layer）是吸附计算后的渲染输入，字段确定。
 * 两者分开是因为文档会被用户手改，几何层必须保证已校验。
 */

export type FloorplanPoint = [number, number];

export type FloorplanDocRoom = {
  id: string;
  name?: string;
  /** HA area_id；缺失或 registry 不存在时由模型层置空 */
  area?: string;
  /** 户外区域（阳台/露台/花园/车库）：3D 画栏杆不画墙，导出时不强制关联 HA 区域 */
  outdoor?: boolean;
  points: FloorplanPoint[];
};

export type FloorplanDocDoor = {
  id?: string;
  at: FloorplanPoint;
  /** 门洞宽度（米） */
  width: number;
};

export type FloorplanDocWindow = {
  id?: string;
  at: FloorplanPoint;
  width: number;
  /** 窗高（米），立面/3D 用，2D 渲染忽略 */
  height?: number;
  /** 窗台离地高（米），立面/3D 用，2D 渲染忽略 */
  sill?: number;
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
};

export type FloorplanDocFloor = {
  id: string;
  /** 相对 HA floor registry 匹配失败时的兜底键 */
  level?: number;
  /** 楼层显示名（如 "1F" / "二层"）；编辑器页签与楼层下拉用它 */
  name?: string;
  rooms: FloorplanDocRoom[];
  doors?: FloorplanDocDoor[];
  windows?: FloorplanDocWindow[];
  furniture?: FloorplanDocFurniture[];
};

export type FloorplanDocument = {
  version: 1;
  unit: "m";
  floors: FloorplanDocFloor[];
  /** 房间标签字号缩放（1 = 默认，0.5~2.5）；随文档保存，仪表盘同步生效 */
  labelScale?: number;
  /** 标签内容档位：full = 名称+面积+灯数，name = 仅名称，hidden = 隐藏 */
  labelMode?: "full" | "name" | "hidden";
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
  polygon: FloorplanPoint[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
};

export type FloorplanWallFixture = {
  id: string;
  at: FloorplanPoint;
  width: number;
  /** 吸附到的房间 id；null = 容差内没有墙段 */
  roomId: string | null;
  /** 吸附到的房间边序号（polygon 边 index）；与 roomId 同 null/非 null */
  edgeIndex: number | null;
  /** 沿边的参数化位置 0-1（起点→终点的比例） */
  offsetRatio: number | null;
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
};

export type FloorplanGeometryLayer = {
  docFloorId: string;
  haFloorId: string | null;
  haFloorName: string | null;
  rooms: FloorplanRoomGeometry[];
  doors: FloorplanWallFixture[];
  windows: Array<Omit<FloorplanWallFixture, "width"> & { width: number; height: number | null; sill: number | null }>;
  furniture: FloorplanFurnitureGeometry[];
};

/** 渲染层别名：吸附结果已就绪的窗/家具条目 */
export type FloorplanWindowFixture = FloorplanGeometryLayer["windows"][number];
export type FloorplanFurnitureFixture = FloorplanFurnitureGeometry;

