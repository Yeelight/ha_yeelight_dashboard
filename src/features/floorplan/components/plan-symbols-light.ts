// 灯具的平面符号（建筑制图里灯具的惯用画法：圆 + 十字 / 对角线，灯带是细长条）。
//
// 几何沿用旧的 furnitureSymbol：圆的半径 clamp(min(w, d) / 2, 0.16, 0.26)，这样灯在图上
// 不会小到看不见。类名保留 fp-light-fixture / fp-light-fixture-core / fp-light-ray，
// 亮灯态（.is-lit）和选中态的样式表都挂在这三个类上。
import { nothing, svg } from "lit";

import { circT, clamp, rectT, trace, type PathLike } from "./plan-symbols-kit";
import type { Renderable } from "./types";

/** 把弧度转成度，供 arcT 之外的三角函数使用 */
const rad = (deg: number): number => (deg * Math.PI) / 180;

/** 灯具符号的落笔环境：都画在以 (cx, cy) 为中心的局部坐标里 */
interface LightPen {
  readonly cx: number;
  readonly cy: number;
  /** 主体圆的半径（已经按可见性钳过） */
  readonly r: number;
}

const fixtureRing = (cx: number, cy: number, r: number): Renderable =>
  svg`<circle class="fp-light-fixture" cx=${cx} cy=${cy} r=${r}></circle>`;

const dOf = (d: PathLike): string => String(d);

const fixturePath = (d: PathLike): Renderable => svg`<path class="fp-light-fixture" d=${dOf(d)}></path>`;

const corePath = (d: PathLike): Renderable => svg`<path class="fp-light-fixture-core" d=${dOf(d)}></path>`;

const rayPath = (d: PathLike): Renderable => svg`<path class="fp-light-ray" d=${dOf(d)}></path>`;

/** 一圈放射状的光芒线 */
function raysT(cx: number, cy: number, r0: number, r1: number, n: number, phase = 0): string {
  const t = trace();
  for (let i = 0; i < n; i += 1) {
    const a = rad(phase + (i * 360) / n);
    t.m(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0).l(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
  }
  return t.toString();
}

/** 细长条灯具（灯带、轨道、线型灯）的外形：沿 u 方向铺开，厚度不小于 4cm 才看得见 */
function stripT(w: number, d: number): string {
  const t = Math.max(d, 0.04);
  return rectT(0, d / 2 - t / 2, w, t, t / 2).toString();
}

const LIGHTS: Record<string, (w: number, d: number) => Renderable> = {
  ceiling: (w, d) => {
    const p = lightPen(w, d);
    return svg`${fixtureRing(p.cx, p.cy, p.r)}${corePath(circT(p.cx, p.cy, p.r * 0.42))}`;
  },

  pendant: (w, d) => {
    // 吊灯：圆 + 对角十字 + 灯芯
    const p = lightPen(w, d);
    const k = p.r * 0.7;
    return svg`${fixtureRing(p.cx, p.cy, p.r)}${rayPath(
      trace()
        .m(p.cx - k, p.cy - k)
        .l(p.cx + k, p.cy + k)
        .m(p.cx + k, p.cy - k)
        .l(p.cx - k, p.cy + k)
    )}${corePath(circT(p.cx, p.cy, p.r * 0.2))}`;
  },

  downlight: (w, d) => {
    // 筒灯：小圆 + 灯芯
    const p = lightPen(w, d);
    return svg`${fixtureRing(p.cx, p.cy, p.r * 0.62)}${corePath(circT(p.cx, p.cy, p.r * 0.24))}`;
  },

  spotlight: (w, d) => {
    // 射灯：灯体 + 朝向的光锥（默认朝 v+，也就是离开贴墙的一侧）
    const p = lightPen(w, d);
    const k = p.r * 0.5;
    return svg`${fixtureRing(p.cx, p.cy, k)}${rayPath(
      trace()
        .m(p.cx, p.cy)
        .l(p.cx - k * 1.5, p.cy + k * 1.8)
        .m(p.cx, p.cy)
        .l(p.cx + k * 1.5, p.cy + k * 1.8)
        .add(`M${p.cx - k * 1.5} ${p.cy + k * 1.8} A${k * 1.7} ${k * 1.7} 0 0 0 ${p.cx + k * 1.5} ${p.cy + k * 1.8}`)
    )}${corePath(circT(p.cx, p.cy, k * 0.42))}`;
  },

  "table-lamp": (w, d) => {
    // 台灯：灯罩圆 + 底座方线
    const p = lightPen(w, d);
    const s = p.r * 0.52;
    return svg`${fixturePath(rectT(p.cx - s, p.cy - s, s * 2, s * 2, s * 0.3))}${fixtureRing(p.cx, p.cy, p.r * 0.72)}${corePath(
      circT(p.cx, p.cy, p.r * 0.3)
    )}`;
  },

  "floor-lamp": (w, d) => {
    // 落地灯：圆 + 正十字
    const p = lightPen(w, d);
    const k = p.r * 0.82;
    return svg`${fixtureRing(p.cx, p.cy, p.r)}${rayPath(
      trace()
        .m(p.cx - k, p.cy)
        .l(p.cx + k, p.cy)
        .m(p.cx, p.cy - k)
        .l(p.cx, p.cy + k)
    )}${corePath(circT(p.cx, p.cy, p.r * 0.2))}`;
  },

  "wall-lamp": (w, d) => {
    // 壁灯：贴墙的半圆 + 三道短光芒（贴墙在 v = 0）
    const r = Math.max(w / 2, 0.06);
    const cx = w / 2;
    const ry = Math.max(d, 0.08);
    return svg`${fixturePath(`M${cx - r} 0 A${r} ${ry} 0 0 0 ${cx + r} 0 Z`)}${rayPath(raysT(cx, 0, ry * 0.55, ry * 1.05, 5, 20))}${corePath(
      `M${cx - r * 0.4} 0 A${r * 0.4} ${ry * 0.4} 0 0 0 ${cx + r * 0.4} 0 Z`
    )}`;
  },

  "light-strip": (w, d) => {
    // 灯带：细长条 + 中间的断续光点线
    return svg`${fixturePath(stripT(w, d))}${rayPath(`M${w * 0.06} ${d / 2} L${w * 0.94} ${d / 2}`)}`;
  },

  ambient: (w, d) => {
    // 氛围灯：两圈同心细环
    const p = lightPen(w, d);
    return svg`${fixtureRing(p.cx, p.cy, p.r)}${rayPath(circT(p.cx, p.cy, p.r * 0.58))}${rayPath(circT(p.cx, p.cy, p.r * 0.26))}`;
  },

  "magnetic-track": (w, d) => {
    // 磁吸轨道：轨道细条 + 三个射灯方点
    const s = Math.max(d, 0.05);
    const spots = trace();
    for (const f of [0.22, 0.5, 0.78]) spots.add(rectT(w * f - s * 0.45, d / 2 - s * 0.45, s * 0.9, s * 0.9, s * 0.2));
    return svg`${fixturePath(stripT(w, d))}${corePath(spots)}`;
  },

  "grille-lamp": (w, d) => {
    // 格栅灯：长方形 + 三道格栅
    return svg`${fixturePath(rectT(0, 0, w, d, Math.min(w, d) * 0.12))}${rayPath(
      trace()
        .m(w * 0.1, d * 0.25)
        .l(w * 0.9, d * 0.25)
        .m(w * 0.1, d * 0.5)
        .l(w * 0.9, d * 0.5)
        .m(w * 0.1, d * 0.75)
        .l(w * 0.9, d * 0.75)
    )}`;
  },

  "linear-lamp": (w, d) => {
    // 线型灯：细长条 + 一道灯管中线
    return svg`${fixturePath(stripT(w, d))}${corePath(`M${w * 0.08} ${d / 2} L${w * 0.92} ${d / 2}`)}`;
  },

  "mirror-lamp": (w, d) => {
    // 镜前灯：细长条 + 一排灯点
    const t = trace();
    const n = Math.max(3, Math.round(w / 0.12));
    for (let i = 0; i < n; i += 1) t.add(circT(((i + 0.5) * w) / n, d / 2, Math.min(d, 0.06) * 0.16));
    return svg`${fixturePath(stripT(w, d))}${corePath(t)}`;
  },

  "cabinet-lamp": (w, d) => {
    // 柜底灯：贴墙的细长条 + 向下洒的一排短光芒
    const n = Math.max(3, Math.round(w / 0.2));
    const t = trace();
    for (let i = 0; i < n; i += 1) t.m(((i + 0.5) * w) / n, d * 0.5).l(((i + 0.5) * w) / n, d * 0.95);
    return svg`${fixturePath(stripT(w, d * 0.5))}${rayPath(t)}`;
  },

  "floor-guide": (w, d) => {
    // 地脚灯：细长条 + 断续的引导光点
    const n = Math.max(2, Math.round(w / 0.18));
    const t = trace();
    for (let i = 0; i < n; i += 1) t.add(circT(((i + 0.5) * w) / n, d / 2, Math.min(d * 0.2, 0.012)));
    return svg`${fixturePath(stripT(w, d))}${corePath(t)}`;
  },

  "garden-lamp": (w, d) => {
    // 庭院灯：灯体圆 + 六道光芒
    const p = lightPen(w, d);
    return svg`${fixtureRing(p.cx, p.cy, p.r * 0.55)}${rayPath(raysT(p.cx, p.cy, p.r * 0.72, p.r, 6, 0))}${corePath(
      circT(p.cx, p.cy, p.r * 0.22)
    )}`;
  },

  "monitor-light": (w, d) => {
    // 屏幕挂灯：细长条 + 向前洒下的一道弧光
    const t = Math.max(d, 0.04);
    return svg`${fixturePath(rectT(0, 0, w, t, t / 2))}${rayPath(
      `M${w * 0.12} ${t} Q${w * 0.5} ${t + d * 2.2} ${w * 0.88} ${t}`
    )}`;
  },

  "projection-lamp": (w, d) => {
    // 投影灯：灯体 + 镜头 + 张开的光锥
    const p = lightPen(w, d);
    const k = p.r * 0.5;
    return svg`${fixturePath(rectT(p.cx - k, p.cy - k, k * 2, k * 2, k * 0.3))}${fixtureRing(p.cx, p.cy, k * 0.4)}${rayPath(
      trace()
        .m(p.cx, p.cy + k * 0.4)
        .l(p.cx - k * 1.7, p.cy + k * 2.4)
        .m(p.cx, p.cy + k * 0.4)
        .l(p.cx + k * 1.7, p.cy + k * 2.4)
        .add(`M${p.cx - k * 1.7} ${p.cy + k * 2.4} A${k * 1.9} ${k * 1.9} 0 0 0 ${p.cx + k * 1.7} ${p.cy + k * 2.4}`)
    )}${corePath(circT(p.cx, p.cy, k * 0.18))}`;
  },

  "ceiling-fan-lamp": (w, d) => {
    // 风扇灯：外圈 + 三片扇叶 + 灯芯
    const p = lightPen(w, d);
    const blades = trace();
    for (let i = 0; i < 3; i += 1) {
      const a = rad(i * 120);
      blades
        .m(p.cx + Math.cos(a) * p.r * 0.22, p.cy + Math.sin(a) * p.r * 0.22)
        .a(p.r * 0.62, p.r * 0.26, p.cx + Math.cos(a + rad(58)) * p.r * 0.8, p.cy + Math.sin(a + rad(58)) * p.r * 0.8, 1);
    }
    return svg`${fixtureRing(p.cx, p.cy, p.r * 0.9)}${rayPath(blades)}${corePath(circT(p.cx, p.cy, p.r * 0.24))}`;
  }
};

/** 尺寸清洗：NaN / Infinity / 0 / 负数都钳到 1cm，属性里永远不会出现非法数字 */
const sizeOf = (value: number): number => (Number.isFinite(value) && value > 0 ? value : 0.01);

function lightPen(w: number, d: number): LightPen {
  return { cx: w / 2, cy: d / 2, r: clamp(Math.min(w, d) / 2, 0.16, 0.26) };
}

/**
 * 灯具符号：返回 lit 的 svg 片段；不是灯具键时返回 nothing。
 * 圆心落在 (w/2, d/2)，条形灯具沿 u 方向铺满 w。
 */
export function lightSymbol(type: string, w: number, d: number): Renderable {
  const draw = LIGHTS[type];
  if (!draw) return nothing;
  return draw(sizeOf(w), sizeOf(d));
}

/** 目录里的全部灯具键，供分发和测试使用 */
export const LIGHT_SYMBOL_KEYS: readonly string[] = Object.keys(LIGHTS);
