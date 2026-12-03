/**
 * 编辑器视口（缩放 / 平移 / 适配）的纯函数。
 *
 * 世界坐标是米；视口用 SVG viewBox `{x, y, w, h}` 表达，渲染层原样写进 viewBox。
 * 所有成熟画布工具（excalidraw / tldraw / SVG-Edit / HA 社区 NextFloor）的指针锚定缩放
 * 都是同一个公式 `origin' = p − (p − origin) · (newScale / oldScale)`，这里不另起炉灶。
 */
export type CanvasView = { x: number; y: number; w: number; h: number };
export type Bounds = { minX: number; minY: number; maxX: number; maxY: number };
export type PixelSize = { w: number; h: number };

/** 相对"适配视图"的缩放范围：10% ~ 800%。 */
export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 8;
/** 按钮 / 快捷键单步倍率。 */
export const ZOOM_STEP = 1.5;
/** 适配视图四周留白（米）。 */
export const FIT_PADDING_M = 0.5;
/** 无任何内容时的默认世界范围。 */
export const DEFAULT_WORLD: Bounds = { minX: 0, minY: 0, maxX: 12, maxY: 9 };

export const DEFAULT_VIEW: CanvasView = { x: 0, y: 0, w: 12, h: 9 };

export function isEmptyBounds(bounds: Bounds | null): bounds is null {
  return !bounds || bounds.maxX <= bounds.minX || bounds.maxY <= bounds.minY;
}

/** 一组多边形的并集范围；空数组返回 null。 */
export function polygonsBounds(polygons: Array<readonly FloorplanPointLike[]>): Bounds | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let seen = false;
  for (const polygon of polygons) {
    for (const [x, y] of polygon) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      seen = true;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  return seen ? { minX, minY, maxX, maxY } : null;
}

export function unionBounds(a: Bounds | null, b: Bounds | null): Bounds | null {
  if (isEmptyBounds(a)) return b ?? null;
  if (isEmptyBounds(b)) return a;
  return {
    minX: Math.min(a!.minX, b!.minX),
    minY: Math.min(a!.minY, b!.minY),
    maxX: Math.max(a!.maxX, b!.maxX),
    maxY: Math.max(a!.maxY, b!.maxY)
  };
}

/** 适配视图：内容范围 + 留白，按容器宽高比居中；它定义"100%"。 */
export function fitView(bounds: Bounds | null, size: PixelSize): CanvasView {
  const b = isEmptyBounds(bounds) ? DEFAULT_WORLD : bounds!;
  const aspect = size.w > 0 && size.h > 0 ? size.w / size.h : 4 / 3;
  const bw = b.maxX - b.minX + FIT_PADDING_M * 2;
  const bh = b.maxY - b.minY + FIT_PADDING_M * 2;
  const w = Math.max(bw, bh * aspect);
  const h = w / aspect;
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** 夹到允许的缩放范围（绕视口中心缩放）。 */
export function clampZoom(v: CanvasView, fit: CanvasView): CanvasView {
  const w = Math.min(Math.max(v.w, fit.w / ZOOM_MAX), fit.w / ZOOM_MIN);
  if (w === v.w) return v;
  const k = w / v.w;
  const cx = v.x + v.w / 2;
  const cy = v.y + v.h / 2;
  return { x: cx - (v.w * k) / 2, y: cy - (v.h * k) / 2, w: v.w * k, h: v.h * k };
}

/** 以屏幕像素点 (px, py) 为锚点缩放 factor 倍（>1 放大）。 */
export function zoomAt(v: CanvasView, factor: number, px: number, py: number, size: PixelSize, fit: CanvasView): CanvasView {
  if (!(size.w > 0) || !(size.h > 0) || !(factor > 0) || factor === 1) return clampZoom(v, fit);
  const sx = px / size.w;
  const sy = py / size.h;
  const wx = v.x + sx * v.w;
  const wy = v.y + sy * v.h;
  const w = v.w / factor;
  const h = (w * size.h) / size.w;
  const next = clampZoom({ x: wx - sx * w, y: wy - sy * h, w, h }, fit);
  // 夹取后锚点会漂移：按最终倍率重算一次，保证指针下的内容不动。
  const applied = next.w / v.w;
  if (Math.abs(applied - 1 / factor) < 1e-9) return next;
  const h2 = (next.w * size.h) / size.w;
  return { x: wx - sx * next.w, y: wy - sy * h2, w: next.w, h: h2 };
}

/** 按屏幕像素位移平移。 */
export function panBy(v: CanvasView, dxPx: number, dyPx: number, size: PixelSize): CanvasView {
  if (!(size.w > 0)) return v;
  return { x: v.x - (dxPx * v.w) / size.w, y: v.y - (dyPx * v.h) / size.h, w: v.w, h: v.h };
}

/** 以视口中心缩放。 */
export function zoomCentered(v: CanvasView, factor: number, size: PixelSize, fit: CanvasView): CanvasView {
  return zoomAt(v, factor, size.w / 2, size.h / 2, size, fit);
}

/** 把 wheel 事件的 deltaY 归一化成缩放因子（单事件上限 ZOOM_STEP）。 */
export function wheelZoomFactor(deltaY: number, deltaMode = 0): number {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  const capped = Math.max(-10, Math.min(10, px));
  const f = Math.exp(-capped * 0.12);
  return Math.max(1 / ZOOM_STEP, Math.min(ZOOM_STEP, f));
}

/**
 * 一次滚轮事件合并进待应用的缩放：同一帧内的多次滚轮累乘，锚点取最后一次的位置。
 * Shift+滚轮（横向平移）不进这条队列——它不走 rAF，直接返回动作类型。
 */
export type WheelAccumulator = { factor: number; x: number; y: number } | null;

export function accumulateWheel(
  pending: WheelAccumulator,
  factor: number,
  x: number,
  y: number
): { pending: WheelAccumulator; applyNow: boolean } {
  const next = {
    factor: (pending?.factor ?? 1) * factor,
    x,
    y
  };
  // 已有待应用项说明 rAF 已经排上了，这次只累乘不再排第二帧
  return { pending: next, applyNow: pending === null };
}

/** 相对适配视图的缩放百分比（整数）。 */
export function zoomPercent(v: CanvasView, fit: CanvasView): number {
  if (!(fit.w > 0) || !(v.w > 0)) return 100;
  return Math.round((fit.w / v.w) * 100);
}

/** 线性插值两个视口（用于 fit / 按钮缩放的短补间）。 */
export function lerpView(a: CanvasView, b: CanvasView, t: number): CanvasView {
  const k = Math.max(0, Math.min(1, t));
  return {
    x: a.x + (b.x - a.x) * k,
    y: a.y + (b.y - a.y) * k,
    w: a.w + (b.w - a.w) * k,
    h: a.h + (b.h - a.h) * k
  };
}

export type FloorplanPointLike = readonly [number, number];
