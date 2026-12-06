// 平面图家具符号的绘图工具。
//
// 约定：每件家具在自己的局部坐标里描述——u ∈ [0, w]、v ∈ [0, d]，原点在左上角，
// 贴墙 / 背面一侧在 v = 0。符号只回答"长什么样"；位置、旋转、颜色（主题、材质、
// 选中、点亮）都由外层与样式表决定。
//
// 线宽分两档，由样式表按 --fp-sym-hair（符号外层带上的"一个屏幕像素"）换算：
// 细部线 1 格，轮廓与结构线 1.5 格。短边不足几个像素时细部线与零件面自动省略，
// 只剩轮廓——再小的家具也画得出来，不会糊成一团。
import { nothing, svg } from "lit";

import type { Renderable } from "./types";

export interface SymBox {
  x: number;
  y: number;
  /** 宽（沿 u）与深（沿 v），米 */
  w: number;
  d: number;
  /** 一个屏幕像素折成的长度（米）；非有限值或 0 时按 0.008 处理 */
  hair: number;
}

export type PathLike = Trace | string;

/** 零件面填充分档：soft 织物软垫 / dark 深色结构件 / glass 玻璃镜面与屏 */
export type PartFill = "soft" | "dark" | "glass";

export type SymbolDraw = (p: Pen) => Renderable;

/** 尺寸下限（米）：NaN / 负数 / 0 都钳到这里，属性里永远不会出现 NaN */
const MIN_SIZE = 0.01;
const FALLBACK_HAIR = 0.008;
/** 短边不足这么多个屏幕像素时，细部线与零件面省略（再细就只剩一条线，画不出内部） */
const TINY_PIXELS = 2;

const num = (value: number): string => String(Math.round(value * 1e4) / 1e4 || 0);
const safe = (value: number, fallback: number): number => (Number.isFinite(value) && value > 0 ? value : fallback);

export const clamp = (value: number, low: number, high: number): number => Math.min(Math.max(value, low), high);

/** 路径串构造器：方法可链式调用，最后一个 toString() 交给 d 属性。 */
export class Trace {
  private out = "";

  m(x: number, y: number): this {
    this.out += `M${num(x)} ${num(y)}`;
    return this;
  }

  l(x: number, y: number): this {
    this.out += `L${num(x)} ${num(y)}`;
    return this;
  }

  /** 椭圆弧段：sweep 1 = 屏幕上顺时针；large 1 = 走长弧 */
  a(rx: number, ry: number, x: number, y: number, sweep = 1, large = 0): this {
    this.out += `A${num(rx)} ${num(ry)} 0 ${large} ${sweep} ${num(x)} ${num(y)}`;
    return this;
  }

  q(cx: number, cy: number, x: number, y: number): this {
    this.out += `Q${num(cx)} ${num(cy)} ${num(x)} ${num(y)}`;
    return this;
  }

  z(): this {
    this.out += "Z";
    return this;
  }

  /** 拼接另一段路径（多条线合成一个元素） */
  add(other: PathLike): this {
    this.out += String(other);
    return this;
  }

  toString(): string {
    return this.out;
  }
}

export const trace = (): Trace => new Trace();

/** 圆角矩形；r 超过短边一半时自动收到半圆 */
export function rectT(x: number, y: number, w: number, h: number, r = 0): Trace {
  const rr = clamp(r, 0, Math.min(w, h) / 2);
  if (!(rr > 0)) {
    return trace().m(x, y).l(x + w, y).l(x + w, y + h).l(x, y + h).z();
  }
  return trace()
    .m(x + rr, y)
    .l(x + w - rr, y)
    .a(rr, rr, x + w, y + rr)
    .l(x + w, y + h - rr)
    .a(rr, rr, x + w - rr, y + h)
    .l(x + rr, y + h)
    .a(rr, rr, x, y + h - rr)
    .l(x, y + rr)
    .a(rr, rr, x + rr, y)
    .z();
}

export function circT(cx: number, cy: number, r: number): Trace {
  return trace().m(cx - r, cy).a(r, r, cx + r, cy).a(r, r, cx - r, cy).z();
}

export function elliT(cx: number, cy: number, rx: number, ry: number): Trace {
  return trace().m(cx - rx, cy).a(rx, ry, cx + rx, cy).a(rx, ry, cx - rx, cy).z();
}

export function polyT(points: ReadonlyArray<readonly [number, number]>): Trace {
  const t = trace();
  points.forEach(([px, py], index) => (index === 0 ? t.m(px, py) : t.l(px, py)));
  return t.z();
}

/**
 * 椭圆弧：角度按屏幕坐标（y 向下）从 +x 轴顺时针量，单位度。
 * from < to 顺时针画，from > to 逆时针画。
 */
export function arcT(cx: number, cy: number, rx: number, ry: number, from: number, to: number): Trace {
  const rad = (deg: number): number => (deg * Math.PI) / 180;
  const span = to - from;
  return trace()
    .m(cx + Math.cos(rad(from)) * rx, cy + Math.sin(rad(from)) * ry)
    .a(rx, ry, cx + Math.cos(rad(to)) * rx, cy + Math.sin(rad(to)) * ry, span >= 0 ? 1 : 0, Math.abs(span) > 180 ? 1 : 0);
}

/** 正弦波浪线：沿 (x0,y0)→(x1,y1) 走，垂直方向起伏 amp，共 waves 个完整波 */
export function waveT(x0: number, y0: number, x1: number, y1: number, amp: number, waves: number): Trace {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  // 左法线（屏幕坐标）；窗帘的波峰朝房间一侧时传 y0 === y1 的水平段即可
  const nx = -dy / len;
  const ny = dx / len;
  const count = Math.max(12, Math.round(waves * 10));
  const t = trace().m(x0, y0);
  for (let i = 1; i <= count; i += 1) {
    const f = i / count;
    const off = Math.sin(f * Math.PI * 2 * waves) * amp;
    t.l(x0 + dx * f + nx * off, y0 + dy * f + ny * off);
  }
  return t;
}

/** 扇贝边（窗帘下摆、灌木轮廓）：从 (x0,y) 到 (x1,y) 的 n 个半圆弧，down = 弧峰朝 +y */
export function scallopT(x0: number, y: number, x1: number, amp: number, n: number, down = true): Trace {
  const step = (x1 - x0) / Math.max(1, n);
  const t = trace().m(x0, y);
  for (let i = 0; i < n; i += 1) {
    t.a(step / 2, amp, x0 + step * (i + 1), y, down ? 0 : 1);
  }
  return t;
}

/** 等分线：把 a0..a1 分成 n 格，画中间 n-1 条分隔线（每条横跨 b0..b1）；horizontal = 线是水平的 */
export function divT(horizontal: boolean, a0: number, a1: number, b0: number, b1: number, n: number): Trace {
  const t = trace();
  for (let i = 1; i < n; i += 1) {
    const at = a0 + ((a1 - a0) * i) / n;
    if (horizontal) t.m(b0, at).l(b1, at);
    else t.m(at, b0).l(at, b1);
  }
  return t;
}

/** 刻度线：从 a0 到 a1 每隔 step 画一条（横跨 b0..b1），两端不画；horizontal = 线是水平的 */
export function rulerT(horizontal: boolean, a0: number, a1: number, step: number, b0: number, b1: number): Trace {
  const span = a1 - a0;
  const pitch = safe(step, span);
  const count = Math.floor(span / pitch);
  const start = a0 + (span - count * pitch) / 2;
  const t = trace();
  for (let i = 1; i < count; i += 1) {
    const at = start + i * pitch;
    if (horizontal) t.m(b0, at).l(b1, at);
    else t.m(at, b0).l(at, b1);
  }
  return t;
}

/** 网格：cols × rows 格的内部线，合成一段路径（只占一个元素） */
export function gridT(x: number, y: number, w: number, h: number, cols: number, rows: number): Trace {
  return divT(false, x, x + w, y, y + h, cols).add(divT(true, y, y + h, x, x + w, rows));
}

/** 一排小圆（点阵 / 花 / 碎石），合成一段路径 */
export function dotsT(cx: number, cy: number, cols: number, rows: number, pitchX: number, pitchY: number, r: number): Trace {
  const t = trace();
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      t.add(circT(cx + (col - (cols - 1) / 2) * pitchX, cy + (row - (rows - 1) / 2) * pitchY, r));
    }
  }
  return t;
}

/** 斜线填充（百叶、雨篷布面、遮阳）：矩形内每 step 一条 45° 线，裁在矩形里 */
export function hatchT(x: number, y: number, w: number, h: number, step: number): Trace {
  const pitch = safe(step, Math.max(w, h) / 4);
  const t = trace();
  for (let sx = x - h; sx < x + w; sx += pitch) {
    const far = Math.min(sx + h, x + w);
    t.m(sx, y + h).l(far, y + h - (far - sx));
  }
  return t;
}

/** 草簇：在矩形里按棋盘错位撒小 V 字（草坪、沙坑），合成一段路径 */
export function tuftsT(x: number, y: number, w: number, h: number, step: number): Trace {
  const pitch = safe(step, Math.max(w, h) / 6);
  const rows = Math.max(1, Math.floor(h / pitch));
  const cols = Math.max(1, Math.floor(w / pitch));
  const size = pitch * 0.2;
  const t = trace();
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const px = x + ((col + 0.5 + (row % 2 ? 0.5 : 0)) / cols) * (w - pitch * 0.5);
      const py = y + ((row + 0.5) / rows) * h;
      t.m(px - size, py + size * 0.7).l(px, py - size).l(px + size, py + size * 0.7);
    }
  }
  return t;
}

/** 叶片簇：从中心呈放射状的 n 片叶（两段二次曲线合成的梭形），长短交替 */
export function leafRosetteT(cx: number, cy: number, r: number, n: number, phase = 0): Trace {
  const t = trace();
  for (let i = 0; i < n; i += 1) {
    const a = phase + (i / n) * Math.PI * 2;
    const len = r * (i % 2 ? 0.8 : 1);
    const spread = 0.5;
    const baseX = cx + Math.cos(a) * len * 0.1;
    const baseY = cy + Math.sin(a) * len * 0.1;
    t.m(baseX, baseY)
      .q(cx + Math.cos(a - spread) * len * 0.62, cy + Math.sin(a - spread) * len * 0.62, cx + Math.cos(a) * len, cy + Math.sin(a) * len)
      .q(cx + Math.cos(a + spread) * len * 0.62, cy + Math.sin(a + spread) * len * 0.62, baseX, baseY);
  }
  return t;
}

export interface Pen {
  readonly w: number;
  readonly d: number;
  readonly hair: number;
  /** 短边不足几个屏幕像素：只画轮廓与结构线 */
  readonly tiny: boolean;
  /** 主体面：按目录 finish 上色，带 1.5 格轮廓；extra 追加类（如 fp-water） */
  body(path: PathLike, extra?: string): Renderable;
  bodyRect(x: number, y: number, w: number, h: number, r?: number): Renderable;
  bodyCircle(cx: number, cy: number, r: number): Renderable;
  bodyElli(cx: number, cy: number, rx: number, ry: number): Renderable;
  /** 地面铺层（地毯 / 地垫 / 草坪 / 木平台）：虚线边框 + 极淡填充 */
  flat(path: PathLike): Renderable;
  flatRect(x: number, y: number, w: number, h: number, r?: number): Renderable;
  /** 零件面：浅色填充 + 1 格线 */
  part(fill: PartFill, path: PathLike): Renderable;
  partRect(fill: PartFill, x: number, y: number, w: number, h: number, r?: number): Renderable;
  partCircle(fill: PartFill, cx: number, cy: number, r: number): Renderable;
  partElli(fill: PartFill, cx: number, cy: number, rx: number, ry: number): Renderable;
  /** 结构线（1.5 格）：任何尺寸都保留 */
  edge(path: PathLike): Renderable;
  edgeRect(x: number, y: number, w: number, h: number, r?: number): Renderable;
  edgeCircle(cx: number, cy: number, r: number): Renderable;
  /** 细部线（1 格）：过小时省略 */
  line(path: PathLike): Renderable;
  lineRect(x: number, y: number, w: number, h: number, r?: number): Renderable;
  lineCircle(cx: number, cy: number, r: number): Renderable;
  lineElli(cx: number, cy: number, rx: number, ry: number): Renderable;
  /** 虚线细部：过小时省略；虚实间距由样式表按线宽换算 */
  dash(path: PathLike): Renderable;
  /** 实心细部点（排水口、旋钮、灶眼）：过小时省略 */
  dot(cx: number, cy: number, r: number): Renderable;
}

const pathOf = (path: PathLike): string => String(path);

export function pen(w: number, d: number, hair: number): Pen {
  const tiny = Math.min(w, d) < hair * TINY_PIXELS;
  const detail = <T extends Renderable>(draw: () => T): Renderable => (tiny ? nothing : draw());
  return {
    w,
    d,
    hair,
    tiny,
    body: (path, extra) => svg`<path class="fp-furniture fp-furniture-edge${extra ? ` ${extra}` : ""}" d=${pathOf(path)}></path>`,
    bodyRect: (x, y, bw, bh, r = 0) => svg`<path class="fp-furniture fp-furniture-edge" d=${pathOf(rectT(x, y, bw, bh, r))}></path>`,
    bodyCircle: (cx, cy, r) => svg`<path class="fp-furniture fp-furniture-edge" d=${pathOf(circT(cx, cy, r))}></path>`,
    bodyElli: (cx, cy, rx, ry) => svg`<path class="fp-furniture fp-furniture-edge" d=${pathOf(elliT(cx, cy, rx, ry))}></path>`,
    flat: (path) => svg`<path class="fp-rug" d=${pathOf(path)}></path>`,
    flatRect: (x, y, fw, fh, r = 0) => svg`<path class="fp-rug" d=${pathOf(rectT(x, y, fw, fh, r))}></path>`,
    part: (fill, path) =>
      detail(() => svg`<path class="fp-furniture-part fp-part-${fill}" d=${pathOf(path)}></path>`),
    partRect: (fill, x, y, pw, ph, r = 0) =>
      detail(() => svg`<path class="fp-furniture-part fp-part-${fill}" d=${pathOf(rectT(x, y, pw, ph, r))}></path>`),
    partCircle: (fill, cx, cy, r) =>
      detail(() => svg`<path class="fp-furniture-part fp-part-${fill}" d=${pathOf(circT(cx, cy, r))}></path>`),
    partElli: (fill, cx, cy, rx, ry) =>
      detail(() => svg`<path class="fp-furniture-part fp-part-${fill}" d=${pathOf(elliT(cx, cy, rx, ry))}></path>`),
    edge: (path) => svg`<path class="fp-furniture-line fp-furniture-edge" d=${pathOf(path)}></path>`,
    edgeRect: (x, y, ew, eh, r = 0) => svg`<path class="fp-furniture-line fp-furniture-edge" d=${pathOf(rectT(x, y, ew, eh, r))}></path>`,
    edgeCircle: (cx, cy, r) => svg`<path class="fp-furniture-line fp-furniture-edge" d=${pathOf(circT(cx, cy, r))}></path>`,
    line: (path) => detail(() => svg`<path class="fp-furniture-line" d=${pathOf(path)}></path>`),
    lineRect: (x, y, lw, lh, r = 0) => detail(() => svg`<path class="fp-furniture-line" d=${pathOf(rectT(x, y, lw, lh, r))}></path>`),
    lineCircle: (cx, cy, r) => detail(() => svg`<path class="fp-furniture-line" d=${pathOf(circT(cx, cy, r))}></path>`),
    lineElli: (cx, cy, rx, ry) => detail(() => svg`<path class="fp-furniture-line" d=${pathOf(elliT(cx, cy, rx, ry))}></path>`),
    dash: (path) => detail(() => svg`<path class="fp-furniture-line fp-sym-dash" d=${pathOf(path)}></path>`),
    dot: (cx, cy, r) => detail(() => svg`<circle class="fp-furniture-dot" cx=${num(cx)} cy=${num(cy)} r=${num(r)}></circle>`)
  };
}

/**
 * 在 (x, y) 为中心、宽 w 深 d 的位置画一个符号。
 * 尺寸先清洗再交给 draw：NaN / 0 / 负数都钳到下限，所以任何输入都画得出东西、不会抛错。
 */
export function renderSymbol(box: SymBox, draw: SymbolDraw): Renderable {
  const w = safe(box.w, MIN_SIZE);
  const h = safe(box.d, MIN_SIZE);
  const hair = safe(box.hair, FALLBACK_HAIR);
  const x = Number.isFinite(box.x) ? box.x : 0;
  const y = Number.isFinite(box.y) ? box.y : 0;
  return svg`<g class="fp-sym" transform="translate(${num(x - w / 2)} ${num(y - h / 2)})" style="--fp-sym-hair:${num(hair)}px"
    >${draw(pen(w, h, hair))}</g
  >`;
}

/**
 * 在符号内部再开一个局部画框：以 (x, y) 为左上角、宽 w 高 d 的小坐标系里画 draw，
 * 用于"一件家具由几段拼成"（组合沙发、餐桌椅组合、转了方向的床）。
 */
export function place(p: Pen, x: number, y: number, w: number, h: number, draw: SymbolDraw): Renderable {
  return svg`<g transform="translate(${num(x)} ${num(y)})">${draw(pen(w, h, p.hair))}</g>`;
}

/**
 * 横放的符号：目录尺寸是"长边沿 u"的家具（日式床、沙发床），但骨架按"床头在 v = 0"画。
 * 在一个宽 d、高 w 的坐标系里画，再顺时针转 90°，床头落到 u = 0 一端。
 */
export function sideways(p: Pen, draw: SymbolDraw): Renderable {
  return svg`<g transform="translate(0 ${num(p.d)}) rotate(-90)">${draw(pen(p.d, p.w, p.hair))}</g>`;
}

/* ------------------------------------------------------------------
   常用零件：几个分组共用的家具骨架（沙发、椅子、柜子、床、绿植）
   ------------------------------------------------------------------ */

export interface SeatOpts {
  /** 靠背占深度的比例 */
  back?: number;
  /** 扶手占短边的比例；0 = 没有扶手（长凳、贵妃椅） */
  arm?: number;
  /** 坐垫数量；缺省按宽度每 0.8m 一块 */
  pads?: number;
  /** 外轮廓圆角（米）；缺省取短边的 12% */
  radius?: number;
}

/** 沙发 / 扶手椅 / 长凳：外轮廓 + 靠背与扶手的结构线 + 坐垫面 + 坐垫分缝。几何按 p 的 w、d。 */
export function drawSeat(p: Pen, o: SeatOpts = {}): Renderable {
  const { w, d } = p;
  const back = clamp(o.back ?? 0.2, 0.08, 0.45) * d;
  const arm = o.arm === 0 ? 0 : clamp(o.arm ?? 0.11, 0.05, 0.3) * Math.min(w, d);
  const r = o.radius ?? Math.min(w, d) * 0.12;
  const seat = rectT(arm, back, w - arm * 2, d - back, Math.min(r * 0.6, (d - back) / 2));
  const frame = trace()
    .m(arm, back)
    .l(w - arm, back);
  if (arm > 0) frame.m(arm, back).l(arm, d - r * 0.5).m(w - arm, back).l(w - arm, d - r * 0.5);
  const pads = Math.max(1, o.pads ?? Math.round(w / 0.8));
  const seams = pads > 1 ? divT(false, arm, w - arm, back + (d - back) * 0.12, d - (d - back) * 0.1, pads) : null;
  return svg`${p.body(rectT(0, 0, w, d, r))}${p.part("soft", seat)}${p.edge(frame)}${seams ? p.line(seams) : nothing}`;
}

export interface CabinetOpts {
  /** 门 / 抽屉数；按宽度每 0.5m 一扇 */
  doors?: number;
  /** 门缝是竖线（平开门）还是横线（抽屉） */
  drawers?: boolean;
  /** 把手：门缝两侧 / 抽屉上沿的短刻线 */
  handles?: boolean;
  /** 前沿内缩线（台面出沿、踢脚）；0 = 不画 */
  front?: number;
}

/** 柜类：柜体 + 门缝 / 抽屉线 + 把手刻线 + 可选的前沿线，总共两个元素。几何按 p 的 w、d。 */
export function drawCabinet(p: Pen, o: CabinetOpts = {}): Renderable {
  const { w, d } = p;
  const r = Math.min(w, d) * 0.06;
  const drawers = o.drawers ?? d > w;
  const doors = Math.max(1, o.doors ?? Math.round((drawers ? d : w) / (drawers ? 0.25 : 0.5)));
  const marks = trace();
  if (drawers) {
    marks.add(divT(true, 0, d, 0, w, doors));
    if (o.handles !== false) {
      for (let i = 0; i < doors; i += 1) {
        marks.m(w * 0.38, (d / doors) * (i + 0.35)).l(w * 0.62, (d / doors) * (i + 0.35));
      }
    }
  } else {
    marks.add(divT(false, 0, w, 0, d, doors));
    if (o.handles !== false) {
      const tick = Math.min(0.06, d * 0.18);
      const v0 = d - tick * 2.2;
      for (let i = 1; i < doors; i += 1) {
        const u = (w / doors) * i;
        marks.m(u - tick, v0).l(u - tick, v0 + tick).m(u + tick, v0).l(u + tick, v0 + tick);
      }
    }
  }
  if (o.front) {
    marks.m(r * 0.5, d * (1 - o.front)).l(w - r * 0.5, d * (1 - o.front));
  }
  return svg`${p.body(rectT(0, 0, w, d, r))}${p.line(marks)}`;
}

export interface BedOpts {
  /** 枕头数：0 不画（床垫），1 单人，2 双人 */
  pillows?: number;
  /** 两侧护栏（儿童床） */
  rails?: boolean;
  /** 被子折角 */
  fold?: boolean;
}

/** 床：床架 + 床垫面 + 枕头 + 被子翻边线 + 折角。床头在 v = 0，几何按 p 的 w、d。 */
export function drawBed(p: Pen, o: BedOpts = {}): Renderable {
  const { w, d } = p;
  const inset = Math.min(w * 0.05, d * 0.02);
  const r = Math.min(w, d) * 0.05;
  const mattress = rectT(inset, inset, w - inset * 2, d - inset * 2, r * 0.8);
  const pillows = o.pillows ?? (w > 1.2 ? 2 : 1);
  const pillowH = d * 0.13;
  const gap = w * 0.05;
  const pw = (w - inset * 2 - gap * (pillows + 1)) / Math.max(1, pillows);
  const cushion = trace();
  for (let i = 0; i < pillows; i += 1) {
    cushion.add(rectT(inset + gap + (pw + gap) * i, inset + d * 0.025, pw, pillowH, pillowH * 0.35));
  }
  const blanketV = inset + d * 0.025 + pillowH + d * 0.055;
  const lines = trace().m(inset, blanketV).l(w - inset, blanketV).m(inset, blanketV + d * 0.025).l(w - inset, blanketV + d * 0.025);
  if (o.fold) {
    const fold = Math.min(w, d) * 0.14;
    lines.m(w - inset - fold, d - inset).l(w - inset, d - inset - fold);
  }
  if (o.rails) {
    lines.m(inset * 0.5, inset).l(inset * 0.5, d * 0.55).m(w - inset * 0.5, inset).l(w - inset * 0.5, d * 0.55);
  }
  return svg`${p.body(rectT(0, 0, w, d, r))}${p.part("soft", mattress)}${pillows > 0 ? p.part("soft", cushion) : nothing}${p.edge(
    trace().m(inset, blanketV).l(w - inset, blanketV)
  )}${p.line(lines)}`;
}

export interface PlantOpts {
  /** 花盆 / 冠幅占短边的比例 */
  pot?: number;
  /** 叶片数 */
  leaves?: number;
  /** 叶簇起始角（弧度） */
  phase?: number;
  /** 花盆是圆（缺省）还是方 */
  squarePot?: boolean;
}

/** 绿植：盆 + 从盆心放射的叶片簇。几何按 p 的 w、d，中心在 (w/2, d/2)。 */
export function drawPlant(p: Pen, o: PlantOpts = {}): Renderable {
  const { w, d } = p;
  const cx = w / 2;
  const cy = d / 2;
  const reach = Math.min(w, d) / 2;
  const potR = reach * (o.pot ?? 0.42);
  const pot = o.squarePot ? rectT(cx - potR, cy - potR, potR * 2, potR * 2, potR * 0.3) : circT(cx, cy, potR);
  return svg`${p.body(pot)}${p.edge(leafRosetteT(cx, cy, reach * 0.94, o.leaves ?? 7, o.phase ?? 0.3))}${p.dot(cx, cy, reach * 0.07)}`;
}

/** 椅子（餐椅 / 会议椅 / 庭院椅）：座面 + 靠背结构线（两角带过渡弧）。back = 靠背占深度的比例。 */
export function drawChair(p: Pen, back = 0.24): Renderable {
  const { w, d } = p;
  const t = clamp(back, 0.15, 0.45) * d;
  const k = Math.min(w * 0.06, t * 0.5);
  return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.14))}${p.edge(
    trace().m(0, t + k).q(0, t, k, t).l(w - k, t).q(w, t, w, t + k)
  )}`;
}

/** 桌面：圆角外形 + 内缩台面线；inset / round 都是相对短边的比例。 */
export function drawTableTop(p: Pen, inset = 0.05, round = 0.1): Renderable {
  const { w, d } = p;
  const r = Math.min(w, d) * round;
  const i = Math.min(w, d) * inset;
  return svg`${p.body(rectT(0, 0, w, d, r))}${p.line(rectT(i, i, w - i * 2, d - i * 2, Math.max(0, r - i * 0.6)))}`;
}

/**
 * 一端半圆、一端小圆角的长盆（浴缸内胆、贵妃椅垫）。
 * roundEnd = "left" 时半圆端在 u = 0 一侧，"right" 时在 u = w 一侧。
 */
export function basinT(x: number, y: number, w: number, h: number, r: number, roundEnd: "left" | "right"): Trace {
  const rr = h / 2;
  const rc = clamp(r, 0, rr);
  if (roundEnd === "right") {
    return trace()
      .m(x, y + rc)
      .l(x, y + h - rc)
      .a(rc, rc, x + rc, y + h)
      .l(x + w - rr, y + h)
      .a(rr, rr, x + w - rr, y, 1, 1)
      .l(x + rc, y)
      .a(rc, rc, x, y + rc)
      .z();
  }
  return trace()
    .m(x + rr, y)
    .l(x + w - rc, y)
    .a(rc, rc, x + w, y + rc)
    .l(x + w, y + h - rc)
    .a(rc, rc, x + w - rc, y + h)
    .l(x + rr, y + h)
    .a(rr, rr, x + rr, y, 1, 1)
    .z();
}

/** 带大圆舱门的家电（洗衣机 / 洗碗机 / 干衣机）：方体 + 大圆 + 内圈 + 顶部控制条线。几何按 p 的 w、d。 */
export function drawDrumAppliance(p: Pen): Renderable {
  const { w, d } = p;
  const r = Math.min(w, d) * 0.34;
  const cx = w / 2;
  const cy = d * 0.56;
  return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.08))}${p.edgeCircle(cx, cy, r)}${p.partCircle(
    "glass",
    cx,
    cy,
    r * 0.74
  )}${p.line(trace().m(w * 0.1, d * 0.16).l(w * 0.9, d * 0.16))}${p.dot(w * 0.82, d * 0.08, Math.min(w, d) * 0.035)}`;
}

/** 贴墙细长件（挂杆 / 暖气片 / 白板）：沿墙的窄条 + 一排垂直于墙的短刻线。几何按 p 的 w、d。 */
export function drawWallStrip(p: Pen, step = 0.12): Renderable {
  const { w, d } = p;
  // 厚度不小于 3 个屏幕像素：毛巾架、暖气片这些贴墙件按真实厚度画会细成一根线
  const t = Math.max(d * 0.5, p.hair * 3);
  return svg`${p.body(rectT(0, 0, w, t, t / 2))}${p.line(rulerT(false, 0, w, step, t * 0.15, t * 0.85))}`;
}
