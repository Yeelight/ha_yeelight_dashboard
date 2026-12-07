/**
 * 墙网：把房间边折成「墙线 → 连续墙段 → 原子段」，并按几何把门窗洞口归到墙上。
 *
 * 为什么不能按房间边直接立墙：户型里到处是 T 型相接和部分重合的共线墙。
 * 厨房一条 1.57 m 的边和客餐厅一条 5.61 m 的边共线重叠，两条边的端点不同，
 * 各画各的结果是门只在厨房那条短边上开了洞，客餐厅那条长边照样是一整块实心墙，
 * 把洞焊死；重叠的部分还会重复绘制。
 *
 * 所以这里不看「边是谁的」，只看「墙在哪」：
 *   1. 室内房间的边按共线聚类（方向差 ≤ 1.5°、离基准线 ≤ 一颗墙厚），以最长边为基准；
 *   2. 同一条线上的边区间做并集，缝隙 < 2 cm 视为浮点误差直接桥接，得到墙段；
 *   3. 墙段在贡献边的端点处切开成原子段，每段记下两侧各是哪间房；
 *   4. 门窗洞口按几何归属：中心离墙线 ≤ 5 cm、落在墙段区间内，就开在这段墙上。
 *
 * 纯函数、不依赖 three.js，渲染层（scene-3d.ts）只负责把原子段立成盒子。
 */
import { WALL_THICKNESS_M, edgeInwardNormal, edgeSegmentAt, layerWallThickness } from "./geometry";

// 内法向属于几何层的通用能力，3D 门窗符号也在用；这里转出是为了让「墙网」的调用方只依赖一个模块。
export { edgeInwardNormal };
import type { FloorplanGeometryLayer, FloorplanRoomGeometry } from "./types";

/**
 * 两条边算同一堵墙时允许的离线距离（米）= 一颗墙的厚度。
 *
 * 吸收手画误差只是一方面；更要紧的是两间房没贴严、中间留了几厘米缝的情况：
 * 以前（5cm 以内才并）会立出两道互相穿插的墙，俯视时两块压顶叠在一起闪成一片。
 * 真有两道墙的地方（间距超过一颗墙的厚度）照样分开画。
 */
export const WALL_JOIN_TOLERANCE_M = WALL_THICKNESS_M;
/** 同一条线上两段边之间的缝小于这个值视为浮点缝隙，直接桥接成一段墙。 */
export const WALL_GAP_BRIDGE_M = 0.02;
/** 共线判定允许的方向差（度）。 */
const COLLINEAR_DEG = 1.5;
const COLLINEAR_COS = Math.cos((COLLINEAR_DEG * Math.PI) / 180);
/** 门洞高度的兜底值（米），与 opening-models 的 DEFAULT_DOOR_HEIGHT_M 同值。 */
const DOOR_TOP_FALLBACK_M = 2.05;
/** 窗洞高度的兜底值（米）。 */
const WINDOW_TOP_FALLBACK_M = 1.4;
/** 窗台高度的兜底值（米）。 */
const WINDOW_SILL_FALLBACK_M = 0.9;
/** 栏杆最短长度（米）：户外边被墙盖住后剩下的小碎头不值得画一根栏杆。 */
const MIN_RAIL_LENGTH_M = 0.05;

export type WallRoomSide = { roomId: string | null; outdoor: boolean };

/** 墙段上的一小节：两侧各是哪间房。`left` 是平面法向 (−uy, ux) 一侧。 */
export type WallAtom = {
  start: number;
  end: number;
  left: WallRoomSide | null;
  right: WallRoomSide | null;
};

/** 落在这段墙上的洞口：沿墙线的区间与高度范围（未按墙高夹取，渲染层来夹）。 */
export type WallOpeningCut = {
  fixtureId: string;
  kind: "door" | "window";
  start: number;
  end: number;
  sill: number;
  top: number;
};

/** 一条墙线上的连续墙段。坐标 = (ox + ux·t, oy + uy·t)。 */
export type WallRun = {
  ox: number;
  oy: number;
  ux: number;
  uy: number;
  start: number;
  end: number;
  atoms: WallAtom[];
  openings: WallOpeningCut[];
};

export type WallNetwork = {
  runs: WallRun[];
  /** 户外边扣掉墙覆盖后剩下的段：画栏杆。 */
  rails: Array<{ x1: number; y1: number; x2: number; y2: number }>;
};

/** 一条无端点的方向线：点 = (ox + ux·t, oy + uy·t)，t 是沿线的米数。 */
type Line = { ox: number; oy: number; ux: number; uy: number };
type EdgeUse = { roomId: string | null; t0: number; t1: number; side: "left" | "right" };
/** `minOffset` / `maxOffset`：成员边相对基准线、沿左法向的有符号偏移范围（米）。 */
type Cluster = Line & { edges: EdgeUse[]; minOffset: number; maxOffset: number };

function pointLineDistance(px: number, py: number, line: Line): number {
  return Math.abs((px - line.ox) * line.uy - (py - line.oy) * line.ux);
}

/** 点相对直线的有符号偏移：沿左法向 (−uy, ux) 量为正。 */
function leftOffset(px: number, py: number, line: Line): number {
  return -(px - line.ox) * line.uy + (py - line.oy) * line.ux;
}

function along(line: Line, x: number, y: number): number {
  return (x - line.ox) * line.ux + (y - line.oy) * line.uy;
}

function at(line: Line, t: number): [number, number] {
  return [line.ox + line.ux * t, line.oy + line.uy * t];
}

function sameSide(a: WallRoomSide | null, b: WallRoomSide | null): boolean {
  if (!a || !b) return a === b;
  return a.roomId === b.roomId && a.outdoor === b.outdoor;
}

/** 把一条墙线上的边区间做并集，返回连续的墙段区间（已排序）。 */
function mergedIntervals(edges: Array<{ t0: number; t1: number }>): Array<{ start: number; end: number }> {
  const sorted = edges.map((edge) => ({ start: Math.min(edge.t0, edge.t1), end: Math.max(edge.t0, edge.t1) })).sort((a, b) => a.start - b.start);
  const merged: Array<{ start: number; end: number }> = [];
  for (const interval of sorted) {
    const last = merged[merged.length - 1];
    if (last && interval.start - last.end <= WALL_GAP_BRIDGE_M) last.end = Math.max(last.end, interval.end);
    else merged.push({ start: interval.start, end: interval.end });
  }
  return merged;
}

/** 墙段切成原子段：在所有贡献边的端点处下刀，每段两侧各取一间房。 */
function buildAtoms(cluster: Cluster, start: number, end: number): WallAtom[] {
  const cuts = new Set<number>([start, end]);
  const members: EdgeUse[] = [];
  for (const edge of cluster.edges) {
    const t0 = Math.min(edge.t0, edge.t1);
    const t1 = Math.max(edge.t0, edge.t1);
    if (t1 <= start + 1e-6 || t0 >= end - 1e-6) continue;
    members.push(edge);
    if (t0 > start + 1e-3 && t0 < end - 1e-3) cuts.add(t0);
    if (t1 > start + 1e-3 && t1 < end - 1e-3) cuts.add(t1);
  }
  const marks = [...cuts].sort((a, b) => a - b);
  const atoms: WallAtom[] = [];
  for (let index = 0; index < marks.length - 1; index += 1) {
    const s = marks[index];
    const e = marks[index + 1];
    if (e - s < 1e-4) continue;
    const mid = (s + e) / 2;
    let left: WallRoomSide | null = null;
    let right: WallRoomSide | null = null;
    for (const edge of members) {
      if (edge.t0 <= mid + 1e-6 && edge.t1 >= mid - 1e-6) {
        if (edge.side === "left" && !left) left = { roomId: edge.roomId, outdoor: false };
        if (edge.side === "right" && !right) right = { roomId: edge.roomId, outdoor: false };
      }
    }
    atoms.push({ start: s, end: e, left, right });
  }
  return atoms;
}

function clampOpening(opening: WallOpeningCut, run: WallRun): WallOpeningCut {
  const start = Math.max(run.start, opening.start);
  const end = Math.min(run.end, opening.end);
  return end - start > 0.02 ? { ...opening, start, end } : opening;
}

/** 求一层的墙网。 */
export function buildWallNetwork(
  layer: Pick<FloorplanGeometryLayer, "rooms" | "doors" | "windows"> & Partial<Pick<FloorplanGeometryLayer, "wallThickness">>
): WallNetwork {
  // 并线容差跟着文档墙厚走：薄墙并得严、厚墙并得松（缺字段的手搓图层回默认墙厚）
  const tolerance = layerWallThickness(layer);
  const rooms = layer.rooms.filter((room) => room.polygon.length >= 3);
  const indoor = rooms.filter((room) => !room.outdoor);

  // 1. 收集室内边，按长度从长到短聚类：最长的边先当基准线，短边向它吸附
  const candidates: Array<{ room: FloorplanRoomGeometry; edgeIndex: number; length: number }> = [];
  for (const room of indoor) {
    for (let edgeIndex = 0; edgeIndex < room.polygon.length; edgeIndex += 1) {
      const a = room.polygon[edgeIndex];
      const b = room.polygon[(edgeIndex + 1) % room.polygon.length];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length > 0.01) candidates.push({ room, edgeIndex, length });
    }
  }
  candidates.sort((x, y) => y.length - x.length);

  const clusters: Cluster[] = [];
  for (const candidate of candidates) {
    const { room, edgeIndex, length } = candidate;
    const a = room.polygon[edgeIndex];
    const b = room.polygon[(edgeIndex + 1) % room.polygon.length];
    const dx = (b[0] - a[0]) / length;
    const dy = (b[1] - a[1]) / length;
    let best: Cluster | null = null;
    let bestDistance = Infinity;
    let bestOffsetA = 0;
    let bestOffsetB = 0;
    for (const cluster of clusters) {
      if (Math.abs(dx * cluster.ux + dy * cluster.uy) < COLLINEAR_COS) continue;
      // 有符号偏移：沿基准线左法向 (−uy, ux) 量为正
      const offsetA = leftOffset(a[0], a[1], cluster);
      const offsetB = leftOffset(b[0], b[1], cluster);
      const distance = Math.max(Math.abs(offsetA), Math.abs(offsetB));
      if (distance > tolerance) continue;
      if (distance < bestDistance) {
        best = cluster;
        bestDistance = distance;
        bestOffsetA = offsetA;
        bestOffsetB = offsetB;
      }
    }
    if (!best) {
      best = { ox: a[0], oy: a[1], ux: dx, uy: dy, edges: [], minOffset: 0, maxOffset: 0 };
      clusters.push(best);
    }
    best.minOffset = Math.min(best.minOffset, bestOffsetA, bestOffsetB);
    best.maxOffset = Math.max(best.maxOffset, bestOffsetA, bestOffsetB);
    const normal = edgeInwardNormal(room, edgeIndex);
    // 基准线的左法向是 (−uy, ux)；边的内法向与它同向，房间就在墙的左侧
    const side = normal && normal[0] * -best.uy + normal[1] * best.ux < 0 ? "right" : "left";
    const t0 = along(best, a[0], a[1]);
    const t1 = along(best, b[0], b[1]);
    best.edges.push({ roomId: room.roomId, t0: Math.min(t0, t1), t1: Math.max(t0, t1), side });
  }

  // 2. 墙线挪到成员边的正中间：两间房隔着几厘米缝时，墙正好压在缝上，两边都不露地板。
  //    沿法向平移原点不改变各边沿线方向的位置（t 值），所以偏移量可以直接加在原点上。
  for (const cluster of clusters) {
    const shift = (cluster.minOffset + cluster.maxOffset) / 2;
    cluster.ox += -cluster.uy * shift;
    cluster.oy += cluster.ux * shift;
  }
  // 3. 每条墙线并区间 → 墙段 → 原子段
  const runs: WallRun[] = [];
  for (const cluster of clusters) {
    for (const interval of mergedIntervals(cluster.edges)) {
      const run: WallRun = {
        ox: cluster.ox,
        oy: cluster.oy,
        ux: cluster.ux,
        uy: cluster.uy,
        start: interval.start,
        end: interval.end,
        atoms: buildAtoms(cluster, interval.start, interval.end),
        openings: []
      };
      runs.push(run);
    }
  }

  // 4. 洞口按几何归墙
  const assign = (
    fixture: { id: string; roomId: string | null; edgeIndex: number | null; offsetRatio: number | null; width: number },
    kind: "door" | "window",
    sill: number,
    top: number
  ): void => {
    if (fixture.roomId === null || fixture.edgeIndex === null || fixture.offsetRatio === null) return;
    const room = rooms.find((candidate) => candidate.roomId === fixture.roomId);
    if (!room) return;
    const seg = edgeSegmentAt(room, fixture.edgeIndex, fixture.offsetRatio, fixture.width);
    const cx = (seg.x1 + seg.x2) / 2;
    const cy = (seg.y1 + seg.y2) / 2;
    const segLength = Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1) || 1;
    const dx = (seg.x2 - seg.x1) / segLength;
    const dy = (seg.y2 - seg.y1) / segLength;
    let best: WallRun | null = null;
    let bestDistance = Infinity;
    for (const run of runs) {
      if (Math.abs(dx * run.ux + dy * run.uy) < COLLINEAR_COS) continue;
      const distance = pointLineDistance(cx, cy, run);
      if (distance > tolerance) continue;
      const t = (cx - run.ox) * run.ux + (cy - run.oy) * run.uy;
      if (t < run.start - tolerance || t > run.end + tolerance) continue;
      if (distance < bestDistance) {
        best = run;
        bestDistance = distance;
      }
    }
    if (!best) return;
    const t = along(best, cx, cy);
    const half = segLength / 2;
    best.openings.push(clampOpening({ fixtureId: fixture.id, kind, start: t - half, end: t + half, sill, top }, best));
  };
  for (const door of layer.doors) {
    assign(door, "door", 0, door.height && door.height > 0 ? door.height : DOOR_TOP_FALLBACK_M);
  }
  for (const win of layer.windows) {
    const sill = win.sill ?? WINDOW_SILL_FALLBACK_M;
    assign(win, "window", sill, sill + (win.height && win.height > 0 ? win.height : WINDOW_TOP_FALLBACK_M));
  }

  // 4. 户外边：扣掉墙已经覆盖的部分，剩下的才画栏杆（两端相同的栏杆只画一次）
  const rails: WallNetwork["rails"] = [];
  const seenRails = new Set<string>();
  const railKey = (x1: number, y1: number, x2: number, y2: number): string => {
    const a = `${Math.round(x1 * 1000)},${Math.round(y1 * 1000)}`;
    const b = `${Math.round(x2 * 1000)},${Math.round(y2 * 1000)}`;
    return a < b ? `${a}|${b}` : `${b}|${a}`;
  };
  for (const room of rooms.filter((candidate) => candidate.outdoor)) {
    for (let edgeIndex = 0; edgeIndex < room.polygon.length; edgeIndex += 1) {
      const a = room.polygon[edgeIndex];
      const b = room.polygon[(edgeIndex + 1) % room.polygon.length];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < MIN_RAIL_LENGTH_M) continue;
      const dx = (b[0] - a[0]) / length;
      const dy = (b[1] - a[1]) / length;
      let pieces: Array<{ t0: number; t1: number }> = [{ t0: 0, t1: length }];
      for (const run of runs) {
        if (Math.abs(dx * run.ux + dy * run.uy) < COLLINEAR_COS) continue;
        if (pointLineDistance(a[0], a[1], run) > tolerance) continue;
        // 把墙段换算到这条户外边的参数上
        const p0 = at(run, run.start);
        const p1 = at(run, run.end);
        const s = (p0[0] - a[0]) * dx + (p0[1] - a[1]) * dy;
        const e = (p1[0] - a[0]) * dx + (p1[1] - a[1]) * dy;
        const cover0 = Math.max(0, Math.min(s, e));
        const cover1 = Math.min(length, Math.max(s, e));
        if (cover1 - cover0 <= 1e-6) continue;
        const next: Array<{ t0: number; t1: number }> = [];
        for (const piece of pieces) {
          if (cover1 <= piece.t0 || cover0 >= piece.t1) {
            next.push(piece);
            continue;
          }
          if (cover0 - piece.t0 > MIN_RAIL_LENGTH_M) next.push({ t0: piece.t0, t1: cover0 });
          if (piece.t1 - cover1 > MIN_RAIL_LENGTH_M) next.push({ t0: cover1, t1: piece.t1 });
        }
        pieces = next;
      }
      for (const piece of pieces) {
        if (piece.t1 - piece.t0 < MIN_RAIL_LENGTH_M) continue;
        const x1 = a[0] + dx * piece.t0;
        const y1 = a[1] + dy * piece.t0;
        const x2 = a[0] + dx * piece.t1;
        const y2 = a[1] + dy * piece.t1;
        const key = railKey(x1, y1, x2, y2);
        if (seenRails.has(key)) continue;
        seenRails.add(key);
        rails.push({ x1, y1, x2, y2 });
      }
    }
  }

  return { runs, rails };
}

/**
 * 把墙段按洞口切成实心小节：`[from, to]` 是这一节要占的高度带（整墙、窗下、过梁），
 * 只有和这个高度带相交的洞口才切。
 *
 * 渲染层拿到直接立盒子即可，不用再关心「门是开在哪条边上的」。
 */
export function solidSpans(run: WallRun, from: number, to: number): Array<{ start: number; end: number }> {
  const cuts = run.openings
    .filter((opening) => opening.sill < to && opening.top > from)
    .map((opening) => ({ start: Math.max(run.start, opening.start), end: Math.min(run.end, opening.end) }))
    .sort((a, b) => a.start - b.start);
  const spans: Array<{ start: number; end: number }> = [];
  let cursor = run.start;
  for (const cut of cuts) {
    if (cut.start - cursor > 0.005) spans.push({ start: cursor, end: cut.start });
    cursor = Math.max(cursor, cut.end);
  }
  if (run.end - cursor > 0.005) spans.push({ start: cursor, end: run.end });
  return spans;
}

/** 一块实心墙：沿墙线的区间 + 高度带（都是米）。 */
export type WallBox = { start: number; end: number; bottom: number; top: number };

/**
 * 把墙上 `[from, to]` 这一段切成实心盒子：先沿墙按洞口边界下刀，每一小节再按高度带切——
 * 门洞上方留过梁、窗洞下面留窗下墙、上面留窗上墙。渲染层拿到直接立盒子。
 */
export function wallBoxes(run: WallRun, from: number, to: number, wallHeight: number): WallBox[] {
  const a0 = Math.max(run.start, from);
  const a1 = Math.min(run.end, to);
  if (a1 - a0 <= 0.005 || wallHeight <= 0) return [];
  const openings = run.openings
    .map((opening) => ({ start: Math.max(a0, opening.start), end: Math.min(a1, opening.end), sill: opening.sill, top: opening.top }))
    .filter((opening) => opening.end - opening.start > 0.005);
  const marks = [...new Set([a0, a1, ...openings.flatMap((opening) => [opening.start, opening.end])])].sort((x, y) => x - y);
  const boxes: WallBox[] = [];
  for (let index = 0; index < marks.length - 1; index += 1) {
    const start = marks[index];
    const end = marks[index + 1];
    if (end - start <= 0.005) continue;
    const mid = (start + end) / 2;
    const holes = openings
      .filter((opening) => opening.start <= mid && opening.end >= mid)
      .map((opening) => [Math.max(0, opening.sill), Math.min(wallHeight, opening.top)] as const)
      .sort((x, y) => x[0] - y[0]);
    let cursor = 0;
    for (const [bottom, top] of holes) {
      if (bottom - cursor > 0.005) boxes.push({ start, end, bottom: cursor, top: bottom });
      cursor = Math.max(cursor, top);
    }
    if (wallHeight - cursor > 0.005) boxes.push({ start, end, bottom: cursor, top: wallHeight });
  }
  return boxes;
}

/** 找覆盖墙线上 `t` 位置的原子段。 */
export function atomAt(run: WallRun, t: number): WallAtom | null {
  for (const atom of run.atoms) {
    if (t >= atom.start - 1e-6 && t <= atom.end + 1e-6) return atom;
  }
  return run.atoms[run.atoms.length - 1] ?? null;
}

/** 两个原子段两侧的房间是否一致：一致时相邻原子段可以合成一节墙，少画几个盒子。 */
export function sameSides(a: WallAtom, b: WallAtom): boolean {
  return sameSide(a.left, b.left) && sameSide(a.right, b.right);
}
