// 门窗的立体模型：从 2D 符号推出每一块板在平面上的落位与标高。
//
// 为什么要有这一层：仪表盘立体图与编辑器 3D 预览此前把所有门画成同一扇
// "铰链固定在起点、向某一侧开 55°" 的板，所有窗画成同一块固定玻璃——
// 用户在编辑器里把门改成推拉、双开、外开，或把窗改成平开、纯洞口，3D 里纹丝不动。
//
// 画法的唯一来源是 domain/geometry.ts 的 doorSymbol / windowSymbol：
// 那里的 leaves 已经带着 kind、铰链端、内外开向算好的枢轴与全开方向，
// 这里只做三件事——按开启状态把门扇收到指定角度、给每块板一个标高与厚度、
// 按材质把门扇拆成实木门板或「框 + 玻璃」，再交给 scene-3d 立成网格。
// 纯函数、不碰 three，方便直接断言。
//
// 平面图（2D）默认不表达实时开合：平面图上的门画成建筑习惯的开启符号；
// 只有仪表盘上传入了实时开合比例（openRatio）时，平面符号与立体板件才一起按比例转扇 / 平移。
import { doorSymbol, windowSymbol } from "../../../domain/floorplan/geometry";
import type {
  FloorplanDoorGeometry,
  FloorplanRoomGeometry,
  FloorplanWindowGeometry
} from "../../../domain/floorplan/types";

/** 门的默认洞口高（米）：2D 符号、墙洞表、3D 门扇共用同一个数。 */
export const DEFAULT_DOOR_HEIGHT_M = 2.05;
/** 门扇 / 平开窗扇「半开」的开度（度）：全关看不出是门，全开只剩一个洞。 */
export const OPENING_AJAR_DEG = 55;
/** 门扇 / 平开窗扇全开的开度（度）：与墙垂直。 */
export const OPENING_FULL_SWING_DEG = 90;
/** 剖切视图里门扇最矮给到的高度，避免配置了异常小的门高后门变成一条贴地的薄片。 */
export const MIN_DOOR_HEIGHT_M = 0.9;
/** 推拉门两扇各自离墙中线的距离（米）：两条轨错开，扇才能互相擦过去。 */
const SLIDING_TRACK_OFFSET_M = 0.028;
/** 平开门扇厚（米）。 */
const SWING_LEAF_THICKNESS_M = 0.045;

export type OpeningPanelRole =
  | "leaf" // 实体门板
  | "glass" // 玻璃
  | "sash" // 平开窗扇
  | "track" // 推拉门顶轨
  | "frame" // 门框 / 玻璃门的边框
  | "handle" // 执手
  | "threshold"; // 门槛 / 地面导轨

/**
 * 一块立在空中的板：平面落位是一条线段（户型米制坐标，板沿这条线段展开），
 * `yBottom` 是板底离地高度，`height` 是板高，`thickness` 是垂直于线段的板厚。
 * 推拉门两条轨的错位已经折进线段坐标里，scene-3d 不需要再知道轨道的事。
 */
export type OpeningPanel = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  yBottom: number;
  height: number;
  thickness: number;
  role: OpeningPanelRole;
};

type Segment = { x1: number; y1: number; x2: number; y2: number };

function kindOf(fixture: FloorplanDoorGeometry | FloorplanWindowGeometry): string {
  return fixture.kind ?? "";
}

function segmentLength(x1: number, y1: number, x2: number, y2: number): number {
  return Math.hypot(x2 - x1, y2 - y1);
}

/** 线段的一部分 `[t0, t1]`（按长度归一化），整体沿左法向平移 `offset` 米。 */
function part(seg: Segment, t0: number, t1: number, offset = 0): Segment {
  const length = segmentLength(seg.x1, seg.y1, seg.x2, seg.y2);
  if (length <= 0) return { ...seg };
  const ux = (seg.x2 - seg.x1) / length;
  const uy = (seg.y2 - seg.y1) / length;
  return {
    x1: seg.x1 + (seg.x2 - seg.x1) * t0 - uy * offset,
    y1: seg.y1 + (seg.y2 - seg.y1) * t0 + ux * offset,
    x2: seg.x1 + (seg.x2 - seg.x1) * t1 - uy * offset,
    y2: seg.y1 + (seg.y2 - seg.y1) * t1 + ux * offset
  };
}

/**
 * 把符号里"全开 90°"的扇线收到 `angleDeg`：扇线给出枢轴 p 与全开方向 s，
 * 闭合方向 c 由枢轴在洞口哪一端决定（从枢轴指向洞口另一端），扇尖 = p + (c·cosθ + s·sinθ)·扇长。
 */
function ajarLeaf(
  pivotX: number,
  pivotY: number,
  tipX: number,
  tipY: number,
  cut: Segment,
  angleDeg: number
): Segment {
  const length = segmentLength(pivotX, pivotY, tipX, tipY);
  const cutLength = segmentLength(cut.x1, cut.y1, cut.x2, cut.y2);
  if (length <= 0 || cutLength <= 0) return { x1: pivotX, y1: pivotY, x2: tipX, y2: tipY };
  // 洞口方向：从起点指向终点
  const ux = (cut.x2 - cut.x1) / cutLength;
  const uy = (cut.y2 - cut.y1) / cutLength;
  // 全开方向（= 开向那一侧的法线）
  const sx = (tipX - pivotX) / length;
  const sy = (tipY - pivotY) / length;
  // 枢轴落在洞口起点 → 闭合方向沿 +u；落在终点 → 沿 -u
  const atStart = Math.hypot(pivotX - cut.x1, pivotY - cut.y1) <= Math.hypot(pivotX - cut.x2, pivotY - cut.y2);
  const cx = atStart ? ux : -ux;
  const cy = atStart ? uy : -uy;
  const angle = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    x1: pivotX,
    y1: pivotY,
    x2: pivotX + (cx * cos + sx * sin) * length,
    y2: pivotY + (cy * cos + sy * sin) * length
  };
}

/** 门扇高度：跟随配置，但不超过墙（墙被剖切时门也跟着被剖）。 */
export function doorLeafHeight(door: FloorplanDoorGeometry, wallHeightM: number): number {
  const wanted = door.height !== null && door.height > 0 ? door.height : DEFAULT_DOOR_HEIGHT_M;
  return Math.max(MIN_DOOR_HEIGHT_M, Math.min(wallHeightM, wanted));
}

/** 门扇两侧的执手：从锁端往枢轴方向一段，先伸出一小截立柱，再横一根平行于门扇的手柄。 */
function leafHandles(leaf: Segment): OpeningPanel[] {
  const length = segmentLength(leaf.x1, leaf.y1, leaf.x2, leaf.y2);
  // 太短的扇（不到 30 cm）基本是数据异常，挂执手只会穿模
  if (length < 0.3) return [];
  const ux = (leaf.x2 - leaf.x1) / length;
  const uy = (leaf.y2 - leaf.y1) / length;
  const nx = -uy;
  const ny = ux;
  const face = SWING_LEAF_THICKNESS_M / 2;
  const roseX = leaf.x2 - ux * 0.05;
  const roseY = leaf.y2 - uy * 0.05;
  const leverA = { x: leaf.x2 - ux * 0.03, y: leaf.y2 - uy * 0.03 };
  const leverB = { x: leaf.x2 - ux * 0.17, y: leaf.y2 - uy * 0.17 };
  const panels: OpeningPanel[] = [];
  for (const side of [1, -1] as const) {
    const stem = face + 0.05;
    const lever = stem + 0.012;
    panels.push(
      {
        x1: roseX + nx * side * face,
        y1: roseY + ny * side * face,
        x2: roseX + nx * side * stem,
        y2: roseY + ny * side * stem,
        yBottom: 0.94,
        height: 0.022,
        thickness: 0.02,
        role: "handle"
      },
      {
        x1: leverA.x + nx * side * lever,
        y1: leverA.y + ny * side * lever,
        x2: leverB.x + nx * side * lever,
        y2: leverB.y + ny * side * lever,
        yBottom: 0.935,
        height: 0.025,
        thickness: 0.016,
        role: "handle"
      }
    );
  }
  return panels;
}

/** 一块立到顶的门板：实木/烤漆/金属是一整块板，玻璃是「上下横档 + 两边立挺 + 中间玻璃」。 */
function doorLeafSet(seg: Segment, height: number, material: string, thickness: number): OpeningPanel[] {
  if (material !== "glass") return [{ ...seg, yBottom: 0, height, thickness, role: "leaf" }];
  const length = segmentLength(seg.x1, seg.y1, seg.x2, seg.y2);
  const stile = Math.min(0.06, length * 0.12);
  const bottomRail = Math.min(0.09, height * 0.12);
  const topRail = Math.min(0.06, height * 0.1);
  const innerHeight = height - bottomRail - topRail;
  if (length <= 0.1 || innerHeight <= 0.05) return [{ ...seg, yBottom: 0, height, thickness, role: "leaf" }];
  const stileRatio = stile / length;
  return [
    { ...seg, yBottom: 0, height: bottomRail, thickness, role: "frame" },
    { ...seg, yBottom: height - topRail, height: topRail, thickness, role: "frame" },
    { ...part(seg, 0, stileRatio), yBottom: bottomRail, height: innerHeight, thickness, role: "frame" },
    { ...part(seg, 1 - stileRatio, 1), yBottom: bottomRail, height: innerHeight, thickness, role: "frame" },
    { ...part(seg, stileRatio, 1 - stileRatio), yBottom: bottomRail, height: innerHeight, thickness: 0.012, role: "glass" }
  ];
}

/**
 * 推拉门：两扇分居两条轨（各离墙中线 2.8 cm，擦身而过不打架），顶上一根通长轨道、地面一道导轨。
 * 关闭时两扇在中段搭接 12%；打开时一扇滑到另一扇后面，洞口从另一侧敞开。
 * `parkAtEnd` = 洞口终点那扇不动（编辑器里对应「固定扇在右侧」）。
 * `openRatio` 0–1 是开合比例：0 = 两扇搭接（关），1 = 一扇完全拉到停靠端（开），中间按比例插值。
 */
function slidingDoorPanels(
  cut: Segment,
  height: number,
  openRatio: number,
  parkAtEnd: boolean,
  material: string
): OpeningPanel[] {
  const trackHeight = Math.min(0.06, height * 0.08);
  const panelHeight = height - trackHeight;
  const rail = SLIDING_TRACK_OFFSET_M;
  const ratio = Math.max(0, Math.min(1, openRatio));
  // 行程 = 0.44 个洞口长；比例 0 / 1 时与原来"关 / 开"两种位置完全一致
  const first: [number, number] = parkAtEnd ? [0.44 * ratio, 0.56 + 0.44 * ratio] : [0, 0.56];
  const second: [number, number] = parkAtEnd ? [0.44, 1] : [0.44 - 0.44 * ratio, 1 - 0.44 * ratio];
  return [
    ...doorLeafSet(part(cut, first[0], first[1], rail), panelHeight, material, 0.036),
    ...doorLeafSet(part(cut, second[0], second[1], -rail), panelHeight, material, 0.036),
    { ...cut, yBottom: panelHeight, height: trackHeight, thickness: 0.1, role: "track" },
    { ...cut, yBottom: 0, height: 0.008, thickness: 0.06, role: "threshold" }
  ];
}

/** 开合比例（0–1）→ 平开扇从关闭位置转出的角度；没有实时数据返回 null。 */
function liveSwingDegrees(openRatio: number | null | undefined): number | null {
  if (typeof openRatio !== "number" || !Number.isFinite(openRatio)) return null;
  return Math.max(0, Math.min(1, openRatio)) * OPENING_FULL_SWING_DEG;
}

/**
 * 门的立体板件。
 * 平开门（单开 / 双开）按开启状态画：关闭 = 门扇落在洞口里，配执手与门槛；
 * 半开 = 从铰链转出 55°；全开 = 转到与墙垂直。推拉门见 slidingDoorPanels。
 * 纯洞口不画扇。门没有可用的墙位（roomId / edgeIndex / offsetRatio 缺失）时返回 null。
 *
 * `openRatio`（0–1）是实时开合比例（仪表盘滑杆 / 绑了报位置的 cover），传入时覆盖 door.state；
 * 不传则按 state 画（编辑器预览走这条）。
 */
export function doorPanels(
  room: FloorplanRoomGeometry,
  door: FloorplanDoorGeometry,
  wallHeightM: number,
  openRatio?: number | null
): OpeningPanel[] | null {
  const symbol = doorSymbol(room, door);
  if (!symbol) return null;
  const kind = kindOf(door) || "single";
  if (kind === "opening") return [];

  const height = doorLeafHeight(door, wallHeightM);
  const cut = symbol.cut;
  const live = liveSwingDegrees(openRatio);

  if (kind === "sliding") {
    return slidingDoorPanels(
      cut,
      height,
      live !== null ? live / OPENING_FULL_SWING_DEG : door.state === "closed" ? 0 : 1,
      door.hinge === "end",
      door.material
    );
  }

  // 没有实时比例时按静态状态三选一：关 = 0°、半开 = 55°、开 = 90°
  const angle = live ?? (door.state === "open" ? OPENING_FULL_SWING_DEG : door.state === "closed" ? 0 : OPENING_AJAR_DEG);
  const closed = angle === 0;
  const leaves = symbol.leaves.map(([x1, y1, x2, y2]) => ajarLeaf(x1, y1, x2, y2, cut, angle));
  const panels: OpeningPanel[] = leaves.map((leaf) => ({
    ...leaf,
    yBottom: 0,
    height,
    thickness: SWING_LEAF_THICKNESS_M,
    role: "leaf"
  }));
  for (const leaf of leaves) panels.push(...leafHandles(leaf));
  if (closed) panels.push({ ...cut, yBottom: 0, height: 0.012, thickness: 0.085, role: "threshold" });
  return panels;
}

/** 玻璃高度：窗台到窗顶，窗顶被墙顶（剖切面）截断。 */
function glassSpan(win: FloorplanWindowGeometry, wallHeightM: number): { yBottom: number; height: number } {
  const sill = win.sill ?? 0.9;
  const top = Math.min(wallHeightM, sill + (win.height ?? 1.4));
  return { yBottom: sill, height: Math.max(0.2, top - sill) };
}

/**
 * 窗的立体板件：固定窗一块玻璃，推拉窗两块分居墙中线两侧、中段叠合，
 * 平开窗一扇向房间内半开的窗扇，纯洞口不装玻璃。
 * 窗没有可用的墙位时返回 null。
 *
 * `openRatio`（0–1）是实时开合比例：推拉窗的外轨扇向洞口起点滑、平开窗扇从关闭位置转出，
 * 固定窗不响应。不传则推拉窗两扇叠合、平开窗半开（编辑器预览走这条）。
 * 板件落位直接取自 windowSymbol(room, win, openRatio)，与 2D 是同一个答案。
 */
export function windowPanels(
  room: FloorplanRoomGeometry,
  win: FloorplanWindowGeometry,
  wallHeightM: number,
  openRatio?: number | null
): OpeningPanel[] | null {
  const symbol = windowSymbol(room, win, openRatio);
  if (!symbol) return null;
  const kind = kindOf(win) || "fixed";
  if (kind === "opening") return [];

  const { yBottom, height } = glassSpan(win, wallHeightM);
  const cut = symbol.cut;

  if (kind === "sliding") {
    return symbol.leaves.map(([x1, y1, x2, y2]) => ({
      x1,
      y1,
      x2,
      y2,
      yBottom,
      height,
      thickness: 0.02,
      role: "glass"
    }));
  }

  if (kind === "casement") {
    // 平开窗的 2D 符号里第二条扇线 = 窗扇当前所在的线段：
    // 没有实时数据时是从洞口起点向内全开，有实时数据时已按比例折回（windowSymbol 做的）
    const swing = symbol.leaves[1];
    if (!swing) {
      return [{ x1: cut.x1, y1: cut.y1, x2: cut.x2, y2: cut.y2, yBottom, height, thickness: 0.02, role: "glass" }];
    }
    const angle = liveSwingDegrees(openRatio);
    return [
      {
        // 没有实时数据：沿用"半开"示意扇；有实时数据：扇线已是最终落位（再折一次会折过头）
        ...(angle === null
          ? ajarLeaf(swing[0], swing[1], swing[2], swing[3], cut, OPENING_AJAR_DEG)
          : { x1: swing[0], y1: swing[1], x2: swing[2], y2: swing[3] }),
        yBottom,
        height,
        thickness: 0.03,
        role: "sash"
      }
    ];
  }

  return [{ x1: cut.x1, y1: cut.y1, x2: cut.x2, y2: cut.y2, yBottom, height, thickness: 0.02, role: "glass" }];
}
