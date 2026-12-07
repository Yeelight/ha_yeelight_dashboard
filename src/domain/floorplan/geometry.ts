import type { FloorplanPoint, FloorplanGeometryLayer, FloorplanRoomGeometry, FloorplanWallFixture } from "./types";

/**
 * 户型纯几何计算层。
 *
 * 只处理米制坐标与数值，不依赖 Lit、不碰 DOM、不含任何渲染模板：
 * 渲染卡（2D 画布）与户型编辑器（施工画布）共用同一套计算结果，
 * 保证「编辑时看到的门朝向」与「仪表盘渲染出来的门朝向」永远一致。
 */

/** 视窗四周留白（米）：让墙体外侧描边不被 SVG 边界裁掉。 */
export const VIEWBOX_PAD_M = 0.5;

/** 保留 7 位小数消除二进制浮点尾差，保证 SVG 输出与测试断言稳定。 */
export function r7(value: number): number {
  return Math.round(value * 1e7) / 1e7;
}

/**
 * 墙段上的开口线段（门洞/窗）：以 offsetRatio 为中心沿边展开 width，
 * 两端 clamp 到墙端内，洞宽不足时收缩不越界。
 */
export function edgeSegmentAt(
  room: FloorplanRoomGeometry,
  edgeIndex: number,
  offsetRatio: number,
  width: number
): { x1: number; y1: number; x2: number; y2: number } {
  const polygon = room.polygon;
  const a = polygon[edgeIndex % polygon.length];
  const b = polygon[(edgeIndex + 1) % polygon.length];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len === 0) return { x1: r7(a[0]), y1: r7(a[1]), x2: r7(a[0]), y2: r7(a[1]) };
  const center = offsetRatio * len;
  const half = width / 2;
  const start = Math.min(Math.max(center - half, 0), len);
  const end = Math.min(Math.max(center + half, 0), len);
  return {
    x1: r7(a[0] + (start / len) * dx),
    y1: r7(a[1] + (start / len) * dy),
    x2: r7(a[0] + (end / len) * dx),
    y2: r7(a[1] + (end / len) * dy)
  };
}

/** 楼层可渲染视窗：房间 bounds 并集四周留 0.5m；无房间返回 null。 */
export function computeLayerViewBox(
  layer: FloorplanGeometryLayer
): { minX: number; minY: number; width: number; height: number } | null {
  if (layer.rooms.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const room of layer.rooms) {
    minX = Math.min(minX, room.bounds.minX);
    minY = Math.min(minY, room.bounds.minY);
    maxX = Math.max(maxX, room.bounds.maxX);
    maxY = Math.max(maxY, room.bounds.maxY);
  }
  return {
    minX: r7(minX - VIEWBOX_PAD_M),
    minY: r7(minY - VIEWBOX_PAD_M),
    width: r7(maxX - minX + VIEWBOX_PAD_M * 2),
    height: r7(maxY - minY + VIEWBOX_PAD_M * 2)
  };
}

/**
 * 门扇（朝房间内侧开 90°）+ 四分之一圆弧；未吸附门返回 null。
 *
 * 保留这个薄封装是因为仪表盘 2D 卡片与既有测试都按「单扇 + 四分之一弧」取值；
 * 真正的开法计算全在 doorSymbol 里，两处不会各算一套。
 */
export function doorSwingPath(
  room: FloorplanRoomGeometry,
  door: FloorplanWallFixture
): { leaf: [number, number, number, number]; arc: string } | null {
  const symbol = doorSymbol(room, door);
  if (!symbol) return null;
  const leaf = symbol.leaves[0];
  const arc = symbol.arcs[0];
  return leaf && arc ? { leaf, arc } : null;
}

/** 户型默认墙厚（米）：建筑图里墙体是有厚度的双线，不是一条细线。旧文档没有 wallThickness 字段时就是这个值。 */
export const WALL_THICKNESS_M = 0.12;
/** 墙厚合理区间（米）：5cm 是最薄的单板隔断，40cm 是带保温的外墙。超出区间的输入夹回去。 */
export const WALL_THICKNESS_MIN_M = 0.05;
export const WALL_THICKNESS_MAX_M = 0.4;

/**
 * 墙厚归一：非数字回默认，超出区间夹回去，保留到厘米。
 * 文档解析与图层构建都走这里，两处口径一致。
 */
export function resolveWallThickness(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return WALL_THICKNESS_M;
  return Math.round(Math.min(Math.max(value, WALL_THICKNESS_MIN_M), WALL_THICKNESS_MAX_M) * 100) / 100;
}

/**
 * 图层墙厚：图层都经 buildFloorplanGeometry 产出，字段一定在；
 * 兜底（null 图层 / 手搓的测试夹具）回默认墙厚，渲染层不必各自判空。
 */
export function layerWallThickness(layer: { wallThickness?: number | null } | null | undefined): number {
  return resolveWallThickness(layer?.wallThickness);
}

/** 墙上的开口（门洞 / 窗洞）在平面图上的完整画法。 */
export type WallOpeningSymbol = {
  /** 洞口线段（用来抹掉墙体）。 */
  cut: { x1: number; y1: number; x2: number; y2: number };
  /** 门扇 / 窗扇线段，每条 [x1, y1, x2, y2]。 */
  leaves: Array<[number, number, number, number]>;
  /** 开启弧线（SVG path d）。 */
  arcs: string[];
  /** 窗框双线（与墙垂直偏移半个墙厚）。 */
  frames: Array<[number, number, number, number]>;
};

/** 多边形的有向面积（鞋带公式）：符号给出绕向，用来求每条边的内法向。 */
function signedArea(polygon: ReadonlyArray<readonly [number, number]>): number {
  let sum = 0;
  for (let index = 0; index < polygon.length; index += 1) {
    const a = polygon[index];
    const b = polygon[(index + 1) % polygon.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}

/**
 * 房间第 edgeIndex 条边的内法向。
 *
 * 不用「指向包围盒中心」来判断：L 形房间的包围盒中心可能落在墙的另一侧，
 * 甚至正好落在墙上（内凹角）。按多边形绕向求出来，再用一个内点探针兜底。
 */
export function edgeInwardNormal(
  room: { polygon: ReadonlyArray<readonly [number, number]> },
  edgeIndex: number
): [number, number] | null {
  const polygon = room.polygon;
  const count = polygon.length;
  if (count < 3 || edgeIndex < 0 || edgeIndex >= count) return null;
  const a = polygon[edgeIndex];
  const b = polygon[(edgeIndex + 1) % count];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = Math.hypot(dx, dy);
  if (length < 1e-6) return null;
  const clockwise = signedArea(polygon) < 0;
  let nx = clockwise ? dy / length : -dy / length;
  let ny = clockwise ? -dx / length : dx / length;
  // 探针：法向是从边中点往房间里戳 3 cm，戳不到里面就说明绕向判断被自相交或脏数据带偏了
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  if (!pointInPolygon([mx + nx * 0.03, my + ny * 0.03], polygon)) {
    nx = -nx;
    ny = -ny;
  }
  // `|| 0` 把 −0 归成 0：轴对齐的边算出来常是 −0，断言和序列化都嫌它
  return [nx || 0, ny || 0];
}

/**
 * 门窗的平面符号：单开/双开/推拉/纯洞口，铰链端与内外开向都参与计算。
 *
 * 为什么不各画各的：编辑器画布与仪表盘户型图必须逐像素一致，
 * 用户在编辑器里把门翻到另一侧，仪表盘上看到的是同一扇门。
 */
function openingBasis(
  room: FloorplanRoomGeometry,
  fixture: FloorplanWallFixture
): {
  seg: { x1: number; y1: number; x2: number; y2: number };
  ux: number;
  uy: number;
  nx: number;
  ny: number;
  len: number;
} | null {
  if (
    fixture.roomId === null ||
    fixture.edgeIndex === null ||
    fixture.offsetRatio === null ||
    fixture.roomId !== room.roomId
  ) {
    return null;
  }
  const polygon = room.polygon;
  const a = polygon[fixture.edgeIndex % polygon.length];
  const b = polygon[(fixture.edgeIndex + 1) % polygon.length];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const edgeLen = Math.hypot(dx, dy);
  if (edgeLen === 0) return null;
  // 内法向按多边形绕向求（见 edgeInwardNormal），不再指向包围盒中心——L 形房间会指到墙外
  const inward = edgeInwardNormal(room, fixture.edgeIndex % polygon.length);
  if (!inward) return null;
  const [nx, ny] = inward;
  const seg = edgeSegmentAt(room, fixture.edgeIndex, fixture.offsetRatio, fixture.width);
  const len = Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1);
  if (len === 0) return null;
  return { seg, ux: (seg.x2 - seg.x1) / len, uy: (seg.y2 - seg.y1) / len, nx, ny, len };
}

/** 沿洞口方向的参数化取点：t=0 洞口起点，t=1 洞口终点。 */
function along(
  seg: { x1: number; y1: number; x2: number; y2: number },
  t: number,
  offsetX = 0,
  offsetY = 0
): [number, number] {
  return [r7(seg.x1 + (seg.x2 - seg.x1) * t + offsetX), r7(seg.y1 + (seg.y2 - seg.y1) * t + offsetY)];
}

/**
 * 门：`kind` 决定扇数与弧线，`hinge` 决定铰链端，`swing` 决定往哪边开。
 *
 * 纯洞口（opening）不画扇，只把墙抹掉——真实住宅里的过道门洞就是这样。
 */
export function doorSymbol(room: FloorplanRoomGeometry, door: FloorplanWallFixture): WallOpeningSymbol | null {
  const basis = openingBasis(room, door);
  if (!basis) return null;
  const { seg, nx, ny, len } = basis;
  const geometry = door as typeof door & {
    kind?: string;
    hinge?: "start" | "end";
    swing?: "in" | "out";
  };
  const kind = geometry.kind ?? "single";
  const hinge = geometry.hinge ?? "start";
  const swing = geometry.swing ?? "in";
  const sign = swing === "out" ? -1 : 1;
  const mx = nx * sign;
  const my = ny * sign;
  const cut = { x1: seg.x1, y1: seg.y1, x2: seg.x2, y2: seg.y2 };

  if (kind === "opening") return { cut, leaves: [], arcs: [], frames: [] };

  if (kind === "sliding") {
    // 推拉门：两扇错位的平行板，方向固定沿墙，没有铰链概念
    const gap = Math.min(0.05, len * 0.08);
    const [ax1, ay1] = along(seg, 0, mx * gap, my * gap);
    const [ax2, ay2] = along(seg, 0.56, mx * gap, my * gap);
    const [bx1, by1] = along(seg, 0.44, -mx * gap, -my * gap);
    const [bx2, by2] = along(seg, 1, -mx * gap, -my * gap);
    return {
      cut,
      leaves: [
        [ax1, ay1, ax2, ay2],
        [bx1, by1, bx2, by2]
      ],
      arcs: [],
      frames: []
    };
  }

  if (kind === "double") {
    // 双开门：两扇各占一半，铰链分居洞口两端，各画自己的四分之一弧
    const half = len / 2;
    const startPivot: [number, number] = [seg.x1, seg.y1];
    const endPivot: [number, number] = [seg.x2, seg.y2];
    const startTip: [number, number] = [r7(startPivot[0] + mx * half), r7(startPivot[1] + my * half)];
    const endTip: [number, number] = [r7(endPivot[0] + mx * half), r7(endPivot[1] + my * half)];
    const startMeet = along(seg, 0.5);
    const endMeet = along(seg, 0.5);
    return {
      cut,
      leaves: [
        [startPivot[0], startPivot[1], startTip[0], startTip[1]],
        [endPivot[0], endPivot[1], endTip[0], endTip[1]]
      ],
      arcs: [
        arcPath(startPivot, startMeet, startTip, half),
        arcPath(endPivot, endMeet, endTip, half)
      ],
      frames: []
    };
  }

  // 单开门：铰链端 90° 开扇 + 从洞口另一端扫到扇尖的四分之一弧
  const pivot: [number, number] = hinge === "end" ? [seg.x2, seg.y2] : [seg.x1, seg.y1];
  const other: [number, number] = hinge === "end" ? [seg.x1, seg.y1] : [seg.x2, seg.y2];
  const tip: [number, number] = [r7(pivot[0] + mx * len), r7(pivot[1] + my * len)];
  return {
    cut,
    leaves: [[pivot[0], pivot[1], tip[0], tip[1]]],
    arcs: [arcPath(pivot, other, tip, len)],
    frames: []
  };
}

/** 平面图上「半开」的门扇从关闭位置转出的角度；与立体（opening-models.ts 的 OPENING_AJAR_DEG）同值，两处读起来才是同一扇门。 */
export const DOOR_PLAN_AJAR_DEG = 55;

/** 门扇 / 窗扇全开时从关闭位置转出的角度（与墙垂直）。 */
export const OPENING_SWING_MAX_DEG = 90;

/** 开合比例夹到 0–1；坏值（NaN / 非数）视为"没有实时数据"。 */
export function clampOpenRatio(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(1, value));
}

/**
 * 实时开合位置（0–100，HA cover 的 current_position 口径：100 = 全开）→ 开合比例 0–1。
 * 没报位置返回 null，调用方退回文档里的静态开合状态。
 */
export function openRatioFromPosition(position: number | null | undefined): number | null {
  const ratio = clampOpenRatio(position === null || position === undefined ? NaN : position / 100);
  return ratio;
}

/**
 * 把全开的扇线（枢轴 p → 扇尖 t）折回到 `angleDeg`，同时给出从关闭位置扫到当前扇尖的弧。
 *
 * 枢轴落在洞口哪一端，关闭后的扇尖就往另一端量一个扇长；折回去的角度 0 = 关闭、90 = 全开。
 * 平开门（doorPlanSymbol）与平开窗（windowSymbol）共用这一段，平面图上两种扇才转得一样。
 */
function foldLeaf(
  px: number,
  py: number,
  tx: number,
  ty: number,
  cut: { x1: number; y1: number; x2: number; y2: number },
  angleDeg: number
): { leaf: [number, number, number, number]; arc: string } {
  const length = Math.hypot(cut.x2 - cut.x1, cut.y2 - cut.y1);
  const ux = length === 0 ? 1 : (cut.x2 - cut.x1) / length;
  const uy = length === 0 ? 0 : (cut.y2 - cut.y1) / length;
  const pivot: [number, number] = [r7(px), r7(py)];
  // 枢轴在洞口的哪一端，关闭后的扇尖就往另一端量一个扇长
  const fromStart = Math.hypot(px - cut.x1, py - cut.y1) <= Math.hypot(px - cut.x2, py - cut.y2);
  const direction = fromStart ? 1 : -1;
  const radius = Math.hypot(tx - px, ty - py);
  const closedX = r7(px + ux * direction * radius);
  const closedY = r7(py + uy * direction * radius);
  if (angleDeg === 0) {
    // 关闭：扇平贴洞口线，但仍画一条从关闭位置扫到全开的弧——
    // 平面图里靠这条弧才认得出「这是一樘平开门」，否则关着的门只是墙缝里一根线，和窗分不开
    return {
      leaf: [pivot[0], pivot[1], closedX, closedY],
      arc: arcPath(pivot, [closedX, closedY], [tx, ty], radius)
    };
  }
  const theta = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const tipX = r7(px + (closedX - px) * cos + (tx - px) * sin);
  const tipY = r7(py + (closedY - py) * cos + (ty - py) * sin);
  return {
    leaf: [pivot[0], pivot[1], tipX, tipY],
    arc: arcPath(pivot, [closedX, closedY], [tipX, tipY], radius)
  };
}

/** 开合角度：实时比例（0–1）优先，否则按文档里的静态状态折算。 */
function planSwingDegrees(openRatio: number | null, state: string): number {
  if (openRatio !== null) return openRatio * OPENING_SWING_MAX_DEG;
  return state === "open" ? OPENING_SWING_MAX_DEG : state === "ajar" ? DOOR_PLAN_AJAR_DEG : 0;
}

/**
 * 平面图上的门：在 doorSymbol（门扇转到与墙垂直）的基础上按开启状态折回去。
 * 关闭 = 扇落回洞口线、不画弧；半开 = 从关闭位置转出 DOOR_PLAN_AJAR_DEG、弧只画这一段；全开 = doorSymbol 原样。
 * 推拉门关闭时两扇错位叠合，打开后有一扇完全拉到一端（铰链端 = 停靠端）。
 *
 * `openRatio`（0–1）是实时开合比例：仪表盘上拖了滑杆、或绑了报位置的 cover 时传入，
 * 它覆盖文档里的静态 state；不传则按 state 画（编辑器画布走这条）。
 *
 * 立体不在这里取值——它要的是全开时的枢轴与扇尖，再自己按状态转（见 opening-models.ts）。
 */
export function doorPlanSymbol(
  room: FloorplanRoomGeometry,
  door: FloorplanWallFixture,
  openRatio?: number | null
): WallOpeningSymbol | null {
  const symbol = doorSymbol(room, door);
  if (!symbol) return null;
  const props = door as typeof door & { kind?: string; hinge?: "start" | "end"; state?: string };
  const kind = props.kind ?? "single";
  const state = props.state ?? "closed";
  const { cut } = symbol;
  if (kind === "opening") return symbol;
  const live = clampOpenRatio(openRatio);

  if (kind === "sliding") {
    // 实时比例：0 = 两扇叠合（关），1 = 一扇完全拉到停靠端（开）；没有实时数据时按静态状态二选一
    const ratio = live !== null ? live : state === "closed" ? 0 : 1;
    if (ratio <= 0) return symbol;
    const first = symbol.leaves[0];
    const second = symbol.leaves[1];
    if (!first || !second) return symbol;
    // 两轨相对洞口线的偏移直接从现有两扇上量出来，不重算 gap
    const onFirstRail = (t0: number, t1: number): [number, number, number, number] => {
      const ox = first[0] - cut.x1;
      const oy = first[1] - cut.y1;
      return [
        r7(cut.x1 + (cut.x2 - cut.x1) * t0 + ox),
        r7(cut.y1 + (cut.y2 - cut.y1) * t0 + oy),
        r7(cut.x1 + (cut.x2 - cut.x1) * t1 + ox),
        r7(cut.y1 + (cut.y2 - cut.y1) * t1 + oy)
      ];
    };
    const onSecondRail = (t0: number, t1: number): [number, number, number, number] => {
      const ox = second[2] - cut.x2;
      const oy = second[3] - cut.y2;
      return [
        r7(cut.x1 + (cut.x2 - cut.x1) * t0 + ox),
        r7(cut.y1 + (cut.y2 - cut.y1) * t0 + oy),
        r7(cut.x1 + (cut.x2 - cut.x1) * t1 + ox),
        r7(cut.y1 + (cut.y2 - cut.y1) * t1 + oy)
      ];
    };
    // 行程 = 0.44 个洞口长：关时扇占 [0, 0.56]，开时占 [0.44, 1]；中间按比例插值
    return props.hinge === "end"
      ? { cut, leaves: [onFirstRail(0.44 * ratio, 0.56 + 0.44 * ratio), second], arcs: [], frames: [] }
      : { cut, leaves: [first, onSecondRail(0.44 - 0.44 * ratio, 1 - 0.44 * ratio)], arcs: [], frames: [] };
  }

  const angle = planSwingDegrees(live, state);
  if (angle === OPENING_SWING_MAX_DEG) return symbol;
  if (Math.hypot(cut.x2 - cut.x1, cut.y2 - cut.y1) === 0) return symbol;
  const leaves: Array<[number, number, number, number]> = [];
  const arcs: string[] = [];
  for (const [px, py, tx, ty] of symbol.leaves) {
    const folded = foldLeaf(px, py, tx, ty, cut, angle);
    leaves.push(folded.leaf);
    arcs.push(folded.arc);
  }
  return { cut, leaves, arcs, frames: [] };
}

/**
 * 圆弧 path：绕 pivot 从 from 扫到 to（两者到 pivot 等距，夹角 < 180°）。
 *
 * sweep 由叉积符号决定——SVG 的 y 轴向下，叉积为正对应正角度方向（视觉顺时针，sweep-flag=1）。
 */
function arcPath(pivot: [number, number], from: [number, number], to: [number, number], radius: number): string {
  const cross = (from[0] - pivot[0]) * (to[1] - pivot[1]) - (from[1] - pivot[1]) * (to[0] - pivot[0]);
  const sweep = cross > 0 ? 1 : 0;
  return `M ${from[0]} ${from[1]} A ${r7(radius)} ${r7(radius)} 0 0 ${sweep} ${to[0]} ${to[1]}`;
}

/**
 * 窗：`kind` 决定画法——固定窗两条平行双线，推拉窗中间断口，平开窗带开启弧，
 * 纯洞口只抹墙。窗框始终贴墙厚中线两侧，保证"墙被挖开装了玻璃"的观感。
 *
 * `openRatio`（0–1）是实时开合比例，只对推拉窗（外轨那扇向洞口起点滑）与平开窗（扇从关闭位置转出）有意义；
 * 不传 = 两扇叠合 / 扇半开（编辑器画布走这条）。固定窗、纯洞口不响应它。
 */
export function windowSymbol(
  room: FloorplanRoomGeometry,
  win: FloorplanWallFixture,
  openRatio?: number | null,
  wallThickness: number = WALL_THICKNESS_M
): WallOpeningSymbol | null {
  const basis = openingBasis(room, win);
  if (!basis) return null;
  const { seg, nx, ny, len } = basis;
  const geometry = win as typeof win & { kind?: string };
  const kind = geometry.kind ?? "fixed";
  const cut = { x1: seg.x1, y1: seg.y1, x2: seg.x2, y2: seg.y2 };
  if (kind === "opening") return { cut, leaves: [], arcs: [], frames: [] };

  const half = wallThickness / 2;
  const inner: [number, number] = [nx * half, ny * half];
  const outer: [number, number] = [-nx * half, -ny * half];
  const live = clampOpenRatio(openRatio);

  if (kind === "casement") {
    // 平开窗：一扇贴墙偏移的玻璃线 + 朝内开启的半弧
    const pivot: [number, number] = [seg.x1, seg.y1];
    const tip: [number, number] = [r7(pivot[0] + nx * len), r7(pivot[1] + ny * len)];
    const [gx1, gy1] = along(seg, 0, inner[0] * 1.6, inner[1] * 1.6);
    const [gx2, gy2] = along(seg, 1, inner[0] * 1.6, inner[1] * 1.6);
    // 没有实时数据、或已全开：沿用"半开"的示意扇（平面图上的窗扇只是个符号，不代表真实开度）
    if (live === null || live >= 1) {
      return {
        cut,
        leaves: [[gx1, gy1, gx2, gy2], [pivot[0], pivot[1], tip[0], tip[1]]],
        arcs: [arcPath(pivot, along(seg, 1), tip, len)],
        frames: []
      };
    }
    const folded = foldLeaf(pivot[0], pivot[1], tip[0], tip[1], cut, live * OPENING_SWING_MAX_DEG);
    return { cut, leaves: [[gx1, gy1, gx2, gy2], folded.leaf], arcs: [folded.arc], frames: [] };
  }

  if (kind === "sliding") {
    // 推拉窗：两扇错位的平行玻璃，中间留一道叠缝，两端各一封口。
    // 外轨那扇随开合比例向洞口起点滑：0 = 与内轨扇在中段叠合（关），1 = 完全收进内轨扇后面（开）
    const ratio = live ?? 0;
    const [ax1, ay1] = along(seg, 0, inner[0], inner[1]);
    const [ax2, ay2] = along(seg, 0.58, inner[0], inner[1]);
    const [bx1, by1] = along(seg, 0.42 - 0.42 * ratio, outer[0], outer[1]);
    const [bx2, by2] = along(seg, 1 - 0.42 * ratio, outer[0], outer[1]);
    // 封口线：沿墙厚方向连接内外两条玻璃线的端点
    const cap = (x: number, y: number): [number, number, number, number] => [
      r7(x + inner[0]),
      r7(y + inner[1]),
      r7(x + outer[0]),
      r7(y + outer[1])
    ];
    return {
      cut,
      leaves: [
        [ax1, ay1, ax2, ay2],
        [bx1, by1, bx2, by2]
      ],
      arcs: [],
      frames: [
        cap(ax1, ay1),
        cap(ax2, ay2),
        cap(bx1, by1),
        cap(bx2, by2)
      ]
    };
  }

  // 固定窗（缺省）：墙厚两侧各一条平行线
  const [ix1, iy1] = along(seg, 0, inner[0], inner[1]);
  const [ix2, iy2] = along(seg, 1, inner[0], inner[1]);
  const [ox1, oy1] = along(seg, 0, outer[0], outer[1]);
  const [ox2, oy2] = along(seg, 1, outer[0], outer[1]);
  return {
    cut,
    leaves: [],
    arcs: [],
    frames: [
      [ix1, iy1, ix2, iy2],
      [ox1, oy1, ox2, oy2]
    ]
  };
}

/** 多边形面积（平方米，鞋带公式取绝对值）。 */
export function polygonArea(polygon: FloorplanGeometryLayer["rooms"][number]["polygon"]): number {
  let sum = 0;
  for (let index = 0; index < polygon.length; index += 1) {
    const a = polygon[index];
    const b = polygon[(index + 1) % polygon.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(sum) / 2;
}

/**
 * 点是否在多边形内（射线法，边界算在内）。
 * 用途：判断一件家具落在哪个房间，从而知道它该推荐哪个 HA 区域的实体。
 */
export function pointInPolygon(
  point: FloorplanPoint,
  polygon: ReadonlyArray<readonly [number, number]>
): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const [xi, yi] = polygon[index];
    const [xj, yj] = polygon[previous];
    const intersects = yi > point[1] !== yj > point[1] && point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/**
 * 房间里的设备 = HA 分到这个区域的实体 + 落在这间房里、HA 还没分区域的已绑定设备。
 *
 * 按位置归属是对 HA 的补充而不是覆盖：实体只要在 HA 里有区域，就以 HA 为准。
 * 图上画着一盏床头灯、点开房间却写「0 个设备」，就是因为那盏灯没进任何区域。
 */
export function roomEntityIds(
  areaId: string,
  areaEntities: ReadonlyArray<string>,
  layer: Pick<FloorplanGeometryLayer, "rooms" | "furniture">,
  entityAreaOf: (entityId: string) => string | null | undefined
): string[] {
  const room = layer.rooms.find((item) => item.areaId === areaId);
  if (!room) return [...areaEntities];
  const placed = layer.furniture
    .filter((item) => item.entityId && !areaEntities.includes(item.entityId) && pointInPolygon(item.at, room.polygon))
    .map((item) => item.entityId as string)
    // 同一个实体绑在两件家具上时只算一次
    .filter((entityId, index, all) => all.indexOf(entityId) === index && !entityAreaOf(entityId));
  return [...areaEntities, ...placed];
}

/** 房间面积（平方米，保留 1 位小数）。 */
export function roomArea(room: FloorplanRoomGeometry): number {
  return Math.round(polygonArea(room.polygon) * 10) / 10;
}

/**
 * 带厚度的墙：把房间多边形的每条边扩成矩形。
 *
 * 用「两侧各推出半厚」而不是 stroke——stroke 会在转角处出现缺口，
 * 而且墙与墙交叠时描边叠色。矩形填充能保证转角是实心的。
 */
export function wallRect(
  a: [number, number],
  b: [number, number],
  thickness: number
): { x: number; y: number; width: number; height: number; rotation: number } | null {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len === 0) return null;
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  const half = thickness / 2;
  // 以边中点为矩形中心，沿边方向长 len、垂直方向厚 thickness
  return {
    x: r7((a[0] + b[0]) / 2 - len / 2),
    y: r7((a[1] + b[1]) / 2 - half),
    width: r7(len),
    height: r7(thickness),
    rotation: r7(angle)
  };
}

/** 楼层整体外框（无留白），尺寸标注与网格用。 */
export function layerExtent(
  layer: FloorplanGeometryLayer
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (layer.rooms.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const room of layer.rooms) {
    minX = Math.min(minX, room.bounds.minX);
    minY = Math.min(minY, room.bounds.minY);
    maxX = Math.max(maxX, room.bounds.maxX);
    maxY = Math.max(maxY, room.bounds.maxY);
  }
  return { minX, minY, maxX, maxY };
}

/**
 * 网格刻度线：按「好看的」步长取整（1/2/5 × 10^n），
 * 保证 3 米宽的户型不会画出 0.1 米一根的密集网格。
 */
export function gridStep(spanMeters: number, targetLines = 8): number {
  if (!(spanMeters > 0)) return 1;
  const raw = spanMeters / Math.max(1, targetLines);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return r7(step * magnitude);
}

/** 网格线坐标（从 floor 到 ceil，覆盖整个 extent）。 */
export function gridLines(min: number, max: number, step: number): number[] {
  if (!(step > 0) || !(max > min)) return [];
  const lines: number[] = [];
  const start = Math.ceil(min / step) * step;
  for (let value = start; value <= max + 1e-9; value += step) {
    lines.push(r7(value));
  }
  return lines;
}

/**
 * 尺寸标注文字：整米不带小数，其余保留 1 位（6 m / 4.6 m）。
 * 建筑图纸的惯例，也让标注不会变成 "4.599999 m"。
 */
export function formatMeters(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded} m` : `${rounded.toFixed(1)} m`;
}

/** 面积标注文字：统一 1 位小数（16.0 m² / 9.4 m²）。 */
export function formatArea(value: number): string {
  return `${value.toFixed(1)} m²`;
}
