/**
 * 户型图「家庭看板」挂件的摆放模型：哪些挂件、放在哪、多大、在哪个视图显示。
 *
 * 挂件是配置而不是页面——用户把天气挪到右上、把场景快捷挪到左下、把一张 HA 原生卡
 * 贴到书房上方，这些都要在刷新之后还在。所以这里只放能单测的纯函数：
 * 配置清洗、默认挂件集、停靠位换算、拖动落点判定；渲染与拖拽在 placed-widget-layer。
 *
 * 锚点分三种，对应三种"跟着谁走"：
 * - dock   四角停靠：跟视口走，缩放旋转都不动；
 * - screen 视口里的比例坐标：跟视口走，拖到哪就是哪；
 * - plan  户型里的米制坐标：跟户型走，平移缩放时跟着挪，3D 里按相机投影。
 */
import type { FloorplanWidget, WidgetAnchor, WidgetDock } from "./widgets-model";

export type Point = { x: number; y: number };
export type Box = Point & { w: number; h: number };

/** 一页最多摆几块挂件：再多就挡住房型，每帧的投影换算也变慢。 */
export const MAX_FLOORPLAN_WIDGETS = 12;

/** 挂件与视口边缘、挂件与挂件之间的缝。 */
export const WIDGET_INSET = 12;
export const WIDGET_GAP = 12;

/** 拖到离四角多近算"吸附停靠"。 */
const DOCK_RADIUS = 96;

/** 停靠位换算：给出该角第一块挂件的左上角，以及后续挂件的排布轴与方向。 */
export function dockOrigin(
  dock: WidgetDock,
  viewport: { w: number; h: number }
): { origin: Point; axis: "x" | "y"; dir: 1 | -1 } {
  const inset = WIDGET_INSET;
  if (dock === "top-left") return { origin: { x: inset, y: inset }, axis: "y", dir: 1 };
  if (dock === "top-right") return { origin: { x: viewport.w - inset, y: inset }, axis: "y", dir: 1 };
  if (dock === "bottom-left") return { origin: { x: inset, y: viewport.h - inset }, axis: "y", dir: -1 };
  return { origin: { x: viewport.w - inset, y: viewport.h - inset }, axis: "y", dir: -1 };
}

/** 同一角按 order 排好后逐块往下（或往上）排，返回每块挂件的左上角。 */
export function stackInDock(
  dock: WidgetDock,
  sizes: Box[],
  viewport: { w: number; h: number }
): Point[] {
  const { origin, axis, dir } = dockOrigin(dock, viewport);
  const out: Point[] = [];
  let cursor = axis === "y" ? origin.y : origin.x;
  for (const size of sizes) {
    if (axis === "y") {
      const y = dir > 0 ? cursor : cursor - size.h;
      out.push({ x: dock === "top-left" || dock === "bottom-left" ? origin.x : origin.x - size.w, y });
      cursor = y + dir * (size.h + WIDGET_GAP);
    } else {
      const x = dir > 0 ? cursor : cursor - size.w;
      out.push({ x, y: origin.y });
      cursor = x + dir * (size.w + WIDGET_GAP);
    }
  }
  return out;
}

/**
 * 离哪个角足够近就返回那个角；都不近返回 null（记成自由位置）。
 *
 * 量的是挂件**边缘**到视口的角：按中心量的话，一块 220×120 的挂件正好停在角落里时，
 * 中心离角还有 140 多像素，比吸附半径还远——拖到位置上反而吸不住。
 */
export function nearestDock(rect: Box, viewport: { w: number; h: number }, radius = DOCK_RADIUS): WidgetDock | null {
  const corners: Array<{ dock: WidgetDock; x: number; y: number }> = [
    { dock: "top-left", x: 0, y: 0 },
    { dock: "top-right", x: viewport.w, y: 0 },
    { dock: "bottom-left", x: 0, y: viewport.h },
    { dock: "bottom-right", x: viewport.w, y: viewport.h }
  ];
  const gapX = (cornerX: number): number =>
    Math.max(0, cornerX === 0 ? rect.x : viewport.w - (rect.x + rect.w));
  const gapY = (cornerY: number): number =>
    Math.max(0, cornerY === 0 ? rect.y : viewport.h - (rect.y + rect.h));
  let best: { dock: WidgetDock; dist: number } | null = null;
  for (const corner of corners) {
    const dist = Math.hypot(gapX(corner.x), gapY(corner.y));
    if (!best || dist < best.dist) best = { dock: corner.dock, dist };
  }
  return best && best.dist <= radius ? best.dock : null;
}

/**
 * 拖动松手后的落点判定：靠近四角吸附成停靠位（order 排到该角最后），
 * 否则记成视口比例坐标（按挂件中心）。
 */
export function dropAnchor(
  rect: Box,
  viewport: { w: number; h: number },
  existing: FloorplanWidget[]
): WidgetAnchor {
  const dock = nearestDock(rect, viewport);
  const center = { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
  if (dock) {
    const order = existing.filter((widget) => widget.anchor.kind === "dock" && widget.anchor.dock === dock).length;
    return { kind: "dock", dock, order };
  }
  return { kind: "screen", x: ratio(center.x, viewport.w), y: ratio(center.y, viewport.h) };
}

/** 把挂件整体夹回视口内（留 WIDGET_INSET 的边）。 */
export function clampToViewport(rect: Box, viewport: { w: number; h: number }): Box {
  return {
    x: clamp(rect.x, WIDGET_INSET, Math.max(WIDGET_INSET, viewport.w - rect.w - WIDGET_INSET)),
    y: clamp(rect.y, WIDGET_INSET, Math.max(WIDGET_INSET, viewport.h - rect.h - WIDGET_INSET)),
    w: rect.w,
    h: rect.h
  };
}

/**
 * 消除挂件之间的重叠。
 *
 * 窄屏里四块挂件并排放不下（358px 宽放不下 280 + 220），谁也不该盖住谁：按摆放顺序，
 * 把后摆的那块沿纵向推离已经摆好的——原本在上半边的往下推，在下半边的往上推；
 * 推到视口边还撞着，就换个方向再试一次。两个方向都放不下才保留重叠（总得让人点得到）。
 */
export function resolveWidgetCollisions(
  boxes: Box[],
  viewport: { w: number; h: number },
  gap = WIDGET_GAP
): Box[] {
  const out = boxes.map((box) => clampToViewport(box, viewport));
  for (let index = 1; index < out.length; index += 1) {
    const start = out[index];
    const downward = start.y + start.h / 2 <= viewport.h / 2;
    for (const dir of [downward ? 1 : -1, downward ? -1 : 1]) {
      let candidate: Box = { ...start };
      let blocked = false;
      for (let guard = 0; guard < out.length * 2 + 2; guard += 1) {
        const hit = firstOverlap(candidate, out, index, gap);
        if (!hit) break;
        const next = dir > 0 ? hit.y + hit.h + gap : hit.y - gap - candidate.h;
        if (next < WIDGET_INSET || next + candidate.h > viewport.h - WIDGET_INSET) {
          candidate = { ...start };
          blocked = true;
          break;
        }
        candidate = { ...candidate, y: next };
      }
      if (!blocked) {
        out[index] = candidate;
        break;
      }
    }
  }
  return out;
}

/** 挂件 index 撞上的第一块已摆挂件（按缝 WIDGET_GAP 外扩后相交才算撞）。 */
function firstOverlap(box: Box, placed: Box[], index: number, gap: number): Box | null {
  for (let other = 0; other < index; other += 1) {
    const target = placed[other];
    const overlaps =
      box.x < target.x + target.w + gap &&
      box.x + box.w + gap > target.x &&
      box.y < target.y + target.h + gap &&
      box.y + box.h + gap > target.y;
    if (overlaps) return target;
  }
  return null;
}

function ratio(value: number, total: number): number {
  if (!(total > 0)) return 0.5;
  return Math.round(clamp(value / total, 0, 1) * 1000) / 1000;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
