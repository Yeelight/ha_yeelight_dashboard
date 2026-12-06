// 卧室类与软装、家务用品的平面符号：睡眠、收纳、装饰、家务。
//
// 每个符号在自己的局部坐标里画（见 plan-symbols-kit.ts 顶部的约定），返回值交给
// plan-2d.ts 的 furnitureSymbol 按类型分发。
import { nothing, svg } from "lit";

import {
  arcT,
  circT,
  divT,
  drawBed,
  drawCabinet,
  drawSeat,
  dotsT,
  elliT,
  polyT,
  rectT,
  rulerT,
  sideways,
  trace,
  tuftsT,
  waveT,
  type Pen,
  type SymbolDraw
} from "./plan-symbols-kit";
import type { Renderable } from "./types";

/** 高柜通例：矩形 + 对角叉（平面图里"通顶柜体"的惯例画法） */
function tallUnit(p: Pen): Renderable {
  return svg`${p.body(rectT(0, 0, p.w, p.d))}${p.line(trace().m(0, 0).l(p.w, p.d).m(p.w, 0).l(0, p.d))}`;
}

/** 贴墙挂件（画、镜、钟）：窄条 + 内缩线 */
/** 贴墙薄件（挂画、镜子、挂钟）的画图厚度：不小于 4 个屏幕像素，否则在图上只剩一根线 */
function wallDepth(p: Pen): number {
  return Math.max(p.d, p.hair * 4);
}

function wallPiece(p: Pen, glass = false): Renderable {
  const { w } = p;
  const d = wallDepth(p);
  const i = Math.min(w * 0.04, d * 0.18);
  return svg`${p.body(rectT(0, 0, w, d, 0))}${glass ? p.part("glass", rectT(i, i, w - i * 2, d - i * 2)) : nothing}${p.line(
    rectT(i, i, w - i * 2, d - i * 2)
  )}`;
}

/** 地垫类：虚线边框的铺层 + 内缩线 */
function mat(p: Pen, round = 0.12): Renderable {
  const { w, d } = p;
  const i = Math.min(w, d) * 0.1;
  return svg`${p.flat(rectT(0, 0, w, d, Math.min(w, d) * round))}${p.dash(rectT(i, i, w - i * 2, d - i * 2, Math.min(w, d) * round * 0.6))}`;
}

const SLEEPING: Record<string, SymbolDraw> = {
  bed: (p) => drawBed(p, { pillows: 2, fold: true }),
  "bed-double": (p) => drawBed(p, { pillows: 2, fold: true }),
  "bed-single": (p) => drawBed(p, { pillows: 1 }),

  "bunk-bed": (p) => {
    // 双层床：一张床 + 侧面一副爬梯（两根立杆 + 横档）
    const { w, d } = p;
    const ladder = trace()
      .m(w * 0.86, d * 0.12)
      .l(w * 0.86, d * 0.88)
      .m(w * 0.96, d * 0.12)
      .l(w * 0.96, d * 0.88)
      .add(rulerT(true, d * 0.12, d * 0.88, d * 0.15, w * 0.86, w * 0.96));
    return svg`${drawBed(p, { pillows: 1 })}${p.edge(ladder)}`;
  },

  "day-bed": (p) => {
    // 沙发床：横放的床（枕头在一端）+ 沿墙一侧的靠背带
    const { w, d } = p;
    return svg`${sideways(p, (q) => drawBed(q, { pillows: 1 }))}${p.edge(
      trace()
        .m(w * 0.2, d * 0.22)
        .l(w * 0.97, d * 0.22)
    )}`;
  },

  "tatami-bed": (p) => {
    // 榻榻米床：横放；外面一圈是地台，床垫落在地台里，再矮一档
    return svg`${sideways(p, (q) => {
      const i = Math.min(q.w, q.d) * 0.09;
      return svg`${drawBed(q, { pillows: 2 })}${q.edge(rectT(i * 0.4, i * 0.4, q.w - i * 0.8, q.d - i * 0.8))}`;
    })}`;
  },

  "folding-bed": (p) => {
    // 折叠床：单人床 + 中缝折线 + 脚端两只小轮
    const { w, d } = p;
    return svg`${drawBed(p, { pillows: 1 })}${p.dash(trace().m(0, d * 0.52).l(w, d * 0.52))}${p.dot(
      w * 0.08,
      d * 0.96,
      Math.min(w, d) * 0.022
    )}${p.dot(w * 0.92, d * 0.96, Math.min(w, d) * 0.022)}`;
  },

  mattress: (p) => {
    // 床垫：绗缝边线 + 一圈簇扣点
    const { w, d } = p;
    const i = Math.min(w, d) * 0.08;
    const tufts = trace();
    for (const fx of [0.28, 0.5, 0.72]) {
      for (const fy of [0.2, 0.4, 0.6, 0.8]) tufts.add(circT(w * fx, d * fy, Math.min(w, d) * 0.018));
    }
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.08))}${p.part("soft", rectT(i, i, w - i * 2, d - i * 2, i * 0.8))}${p.line(
      tufts
    )}`;
  },

  nightstand: (p) => drawCabinet(p, { drawers: true })
};

const STORAGE: Record<string, SymbolDraw> = {
  cabinet: (p) => drawCabinet(p),
  sideboard: (p) => drawCabinet(p, { doors: 3 }),
  "dining-cabinet": (p) => drawCabinet(p, { doors: 3 }),

  "display-cabinet": (p) => {
    // 展示柜：两扇玻璃门
    const { w, d } = p;
    const i = Math.min(w, d) * 0.14;
    return svg`${drawCabinet(p, { doors: 2, handles: false })}${p.part("glass", rectT(i, i, w - i * 2, d - i * 2))}`;
  },

  "tall-cabinet": (p) => tallUnit(p),

  wardrobe: (p) => {
    // 衣柜：通长挂衣杆（虚线）+ 一排衣架刻线
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d))}${p.dash(trace().m(w * 0.04, d * 0.5).l(w * 0.96, d * 0.5))}${p.line(
      rulerT(false, w * 0.08, w * 0.92, 0.1, d * 0.34, d * 0.66)
    )}`;
  },

  "wardrobe-sliding": (p) => {
    // 推拉门衣柜：两扇门各占一条错开的轨道，中间一段重叠
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d))}${p.edge(
      trace()
        .m(w * 0.03, d * 0.26)
        .l(w * 0.55, d * 0.26)
        .m(w * 0.45, d * 0.74)
        .l(w * 0.97, d * 0.74)
    )}${p.line(
      trace()
        .m(w * 0.5, d * 0.16)
        .l(w * 0.5, d * 0.36)
        .m(w * 0.5, d * 0.64)
        .l(w * 0.5, d * 0.84)
    )}`;
  },

  bookshelf: (p) => {
    // 书架：竖隔板 + 后背板
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d))}${p.line(
      trace()
        .add(divT(false, 0, w, 0, d, Math.max(2, Math.round(w / 0.3))))
        .m(0, d * 0.16)
        .l(w, d * 0.16)
    )}`;
  },
  shelf: (p) => {
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d))}${p.line(divT(false, 0, w, 0, d, Math.max(2, Math.round(w / 0.35))))}`;
  },

  "ladder-shelf": (p) => {
    // 斜靠书架：上窄下宽的梯形 + 三层横板
    const { w, d } = p;
    const top = w * 0.32;
    return svg`${p.body(
      trace()
        .m(top / 2, 0)
        .l(w - top / 2, 0)
        .l(w, d)
        .l(0, d)
        .z()
    )}${p.line(divT(true, 0, d, 0, w, 3))}`;
  },

  "corner-shelf": (p) => {
    // 转角架：贴在墙角的四分之一圆 + 两道层板弧
    const { w, d } = p;
    return svg`${p.body(
      trace()
        .m(0, 0)
        .l(w, 0)
        .a(w, d, 0, d, 0, 0)
        .z()
    )}${p.line(
      trace()
        .add(arcT(0, 0, w * 0.66, d * 0.66, 0, 90))
        .add(arcT(0, 0, w * 0.33, d * 0.33, 0, 90))
    )}`;
  },

  "wall-shelf": (p) => {
    // 壁挂搁板：窄板 + 两只托架
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, d * 0.2))}${p.line(
      trace()
        .add(rectT(w * 0.1, d * 0.2, w * 0.05, d * 0.6))
        .add(rectT(w * 0.85, d * 0.2, w * 0.05, d * 0.6))
    )}`;
  },

  "tv-stand": (p) => drawCabinet(p, { doors: 3, front: 0.14 }),
  "drawer-unit": (p) => drawCabinet(p, { drawers: true }),
  "shoe-cabinet": (p) => drawCabinet(p, { doors: 2 }),

  "shoe-rack": (p) => {
    // 鞋架：一排斜放的鞋（成对的短斜线）
    const { w, d } = p;
    const shoes = trace();
    const n = Math.max(3, Math.round(w / 0.16));
    for (let i = 0; i < n; i += 1) {
      const u = ((i + 0.5) / n) * w;
      shoes
        .m(u - w * 0.03, d * 0.8)
        .l(u + w * 0.025, d * 0.2)
        .m(u + w * 0.025, d * 0.8)
        .l(u + w * 0.08, d * 0.2);
    }
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.08))}${p.line(shoes)}`;
  },

  "shoe-bench": (p) => {
    const { w, d } = p;
    return svg`${drawSeat(p, { arm: 0, pads: 1, back: 0 })}${p.line(
      trace()
        .m(0, d * 0.5)
        .l(w, d * 0.5)
        .add(rulerT(false, 0, w, 0.12, d * 0.56, d * 0.94))
    )}`;
  },

  "entry-cabinet": (p) => drawCabinet(p),

  "coat-rack": (p) => {
    // 立式挂衣架：中心立杆 + 一圈挂钩
    const { w, d } = p;
    const cx = w / 2;
    const cy = d / 2;
    const hooks = trace();
    for (let i = 0; i < 6; i += 1) {
      const a = (i * Math.PI) / 3 + 0.3;
      hooks
        .m(cx + Math.cos(a) * w * 0.1, cy + Math.sin(a) * d * 0.1)
        .l(cx + Math.cos(a) * w * 0.44, cy + Math.sin(a) * d * 0.44)
        .add(circT(cx + Math.cos(a) * w * 0.46, cy + Math.sin(a) * d * 0.46, Math.min(w, d) * 0.035));
    }
    return svg`${p.body(circT(cx, cy, Math.min(w, d) * 0.12))}${p.edge(hooks)}`;
  },

  locker: (p) => {
    // 更衣柜：两扇门 + 每扇门上三道通风缝
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d))}${p.line(
      trace()
        .m(w / 2, 0)
        .l(w / 2, d)
        .add(rulerT(true, d * 0.1, d * 0.3, d * 0.07, w * 0.2, w * 0.42))
        .add(rulerT(true, d * 0.1, d * 0.3, d * 0.07, w * 0.58, w * 0.8))
    )}`;
  },

  "storage-box": (p) => {
    // 收纳箱：盖缝 + 正面的提手口
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.06))}${p.line(
      trace()
        .m(0, d * 0.2)
        .l(w, d * 0.2)
        .add(rectT(w * 0.4, d * 0.52, w * 0.2, d * 0.2, d * 0.06))
    )}`;
  },

  trunk: (p) => {
    // 储物箱：盖缝 + 两条包箍 + 中间搭扣
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.05))}${p.line(
      trace()
        .m(0, d * 0.22)
        .l(w, d * 0.22)
        .m(w * 0.24, 0)
        .l(w * 0.24, d)
        .m(w * 0.76, 0)
        .l(w * 0.76, d)
        .add(rectT(w * 0.45, d * 0.16, w * 0.1, d * 0.14, d * 0.03))
    )}`;
  }
};

const DECOR: Record<string, SymbolDraw> = {
  curtain: (p) => {
    // 窗帘：贴墙的轨道线 + 两道起伏的帘布（波浪）
    const { w, d } = p;
    const folds = Math.max(3, Math.round(w / 0.2));
    return svg`${p.edge(trace().m(0, d * 0.06).l(w, d * 0.06))}${p.edge(
      waveT(0, d * 0.46, w, d * 0.46, d * 0.3, folds)
    )}${p.edge(waveT(w, d * 0.62, 0, d * 0.62, d * 0.26, folds))}`;
  },

  rug: (p) => {
    // 地毯：虚线边框的铺层 + 内框 + 四角的小圆饰
    const { w, d } = p;
    const i = Math.min(w, d) * 0.07;
    const a = Math.min(w, d) * 0.12;
    return svg`${p.flat(rectT(0, 0, w, d, a * 0.5))}${p.dash(rectT(i, i, w - i * 2, d - i * 2, a * 0.4))}${p.line(
      trace()
        .add(circT(a, a, a * 0.28))
        .add(circT(w - a, a, a * 0.28))
        .add(circT(a, d - a, a * 0.28))
        .add(circT(w - a, d - a, a * 0.28))
    )}`;
  },

  painting: (p) => wallPiece(p),
  "photo-wall": (p) => {
    // 照片墙：通长的挂杆 + 三只相框
    const { w } = p;
    const d = wallDepth(p);
    const frames = trace();
    for (const f of [0.18, 0.46, 0.74]) frames.add(rectT(w * f, d * 0.3, w * 0.14, d * 0.55, 0));
    return svg`${p.body(rectT(0, 0, w, d, 0))}${p.line(frames)}`;
  },
  tapestry: (p) => {
    // 挂毯：挂杆 + 下沿的流苏
    const { w } = p;
    const d = wallDepth(p);
    return svg`${p.body(rectT(0, 0, w, d * 0.7, 0))}${p.line(rulerT(false, 0, w, 0.04, d * 0.7, d))}`;
  },
  mirror: (p) => wallPiece(p, true),
  "floor-mirror": (p) => {
    // 落地镜：斜靠的镜面 + 两只撑脚
    const { w, d } = p;
    return svg`${wallPiece(p, true)}${p.line(
      trace()
        .m(w * 0.06, 0)
        .l(w * 0.02, d)
        .m(w * 0.94, 0)
        .l(w * 0.98, d)
    )}`;
  },
  clock: (p) => {
    const { w } = p;
    return svg`${wallPiece(p)}${p.dot(w / 2, p.d / 2, p.d * 0.16)}`;
  },

  vase: (p) => {
    // 花瓶：瓶身圆 + 瓶口 + 一圈颈线
    const { w, d } = p;
    const cx = w / 2;
    const cy = d / 2;
    return svg`${p.body(circT(cx, cy, Math.min(w, d) * 0.44))}${p.line(
      trace()
        .add(circT(cx, cy, Math.min(w, d) * 0.3))
        .add(circT(cx, cy, Math.min(w, d) * 0.14))
    )}`;
  },

  sculpture: (p) => {
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.1))}${p.partCircle("dark", w / 2, d / 2, Math.min(w, d) * 0.26)}`;
  },

  candle: (p) => {
    const { w, d } = p;
    return svg`${p.body(circT(w / 2, d / 2, Math.min(w, d) * 0.46))}${p.dot(w / 2, d / 2, Math.min(w, d) * 0.1)}`;
  },

  diffuser: (p) => {
    // 香薰机：机身圆 + 出雾口的弧
    const { w, d } = p;
    const cx = w / 2;
    const cy = d / 2;
    return svg`${p.body(circT(cx, cy, Math.min(w, d) * 0.46))}${p.line(
      trace()
        .add(circT(cx, cy, Math.min(w, d) * 0.24))
        .add(arcT(cx, cy, Math.min(w, d) * 0.36, Math.min(w, d) * 0.36, 200, 340))
    )}`;
  },

  "decorative-bowl": (p) => {
    const { w, d } = p;
    return svg`${p.body(elliT(w / 2, d / 2, w * 0.48, d * 0.48))}${p.line(elliT(w / 2, d / 2, w * 0.3, d * 0.24))}`;
  },

  "photo-frame": (p) => {
    // 相框：斜立的面板 + 背后的撑脚
    const { w, d } = p;
    return svg`${wallPiece(p)}${p.line(
      trace()
        .m(w * 0.5, d * 0.9)
        .l(w * 0.5, d * 0.5)
    )}`;
  },

  "book-stack": (p) => {
    // 一摞书：两本错位叠放的书脊
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, 0))}${p.line(
      trace()
        .add(rectT(w * 0.1, d * 0.12, w * 0.84, d * 0.62, 0))
        .add(rectT(w * 0.2, d * 0.3, w * 0.7, d * 0.5, 0))
    )}`;
  },

  cushion: (p) => {
    // 抱枕：圆角方 + 中缝 + 四角扣眼
    const { w, d } = p;
    const i = Math.min(w, d) * 0.16;
    return svg`${p.body(rectT(0, 0, w, d, d * 0.38))}${p.part("soft", rectT(i, i, w - i * 2, d - i * 2, d * 0.2))}${p.line(
      trace()
        .m(i, d / 2)
        .l(w - i, d / 2)
    )}`;
  },

  other: (p) => {
    const { w, d } = p;
    const i = Math.min(w, d) * 0.1;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.1))}${p.line(rectT(i, i, w - i * 2, d - i * 2, Math.min(w, d) * 0.06))}`;
  }
};

/** 草坪 / 木平台 / 地垫：铺层 + 各自的面层纹理 */
const FLAT: Record<string, SymbolDraw> = {
  lawn: (p) => {
    const { w, d } = p;
    return svg`${p.flat(rectT(0, 0, w, d, Math.min(w, d) * 0.04))}${p.line(tuftsT(0, 0, w, d, 0.36))}`;
  },
  deck: (p) => {
    const { w, d } = p;
    return svg`${p.flat(rectT(0, 0, w, d, 0))}${p.line(rulerT(false, 0, w, 0.14, 0, d))}`;
  },
  "bath-mat": (p) => mat(p, 0.3),
  "play-mat": (p) => {
    const { w, d } = p;
    const a = Math.min(w, d) * 0.08;
    return svg`${p.flat(rectT(0, 0, w, d, a))}${p.line(dotsT(w / 2, d / 2, 3, 3, w * 0.28, d * 0.28, Math.min(w, d) * 0.045))}`;
  },
  "yoga-mat": (p) => {
    // 瑜伽垫：铺层 + 卷起的一端
    const { w, d } = p;
    const r = Math.min(w, d) * 0.2;
    return svg`${p.flat(rectT(0, 0, w, d, r))}${p.line(
      trace()
        .m(0, d * 0.12)
        .l(w, d * 0.12)
        .add(circT(w / 2, d * 0.06, w * 0.12))
    )}`;
  }
};

const HOUSEHOLD: Record<string, SymbolDraw> = {
  "laundry-basket": (p) => {
    // 洗衣篮：圆篮 + 两只提手
    const { w, d } = p;
    const cx = w / 2;
    const cy = d / 2;
    const r = Math.min(w, d) / 2;
    return svg`${p.body(elliT(cx, cy, w / 2, d / 2))}${p.part(
      "soft",
      elliT(cx, cy, w * 0.38, d * 0.38)
    )}${p.edge(
      trace()
        .add(arcT(cx, cy, r * 0.72, r * 0.72, 200, 340))
        .add(arcT(cx, cy, r * 0.72, r * 0.72, 20, 160))
    )}`;
  },

  "clothes-rack": (p) => {
    // 挂衣架：一根通长横杆 + 两端支座 + 一排衣架
    const { w, d } = p;
    return svg`${p.edge(
      trace()
        .m(0, d / 2)
        .l(w, d / 2)
        .add(rectT(0, d * 0.2, w * 0.04, d * 0.6))
        .add(rectT(w * 0.96, d * 0.2, w * 0.04, d * 0.6))
    )}${p.line(rulerT(false, w * 0.1, w * 0.9, 0.09, d * 0.3, d * 0.7))}`;
  },

  "drying-rack": (p) => {
    // 晾衣架：淡淡的占地 + 几根平行的晾杆 + 两端的折叠腿
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.12))}${p.edge(
      trace()
        .add(rulerT(true, 0, d, d / 4, 0, w))
        .m(w * 0.04, d * 0.1)
        .l(w * 0.04, d * 0.9)
        .m(w * 0.96, d * 0.1)
        .l(w * 0.96, d * 0.9)
    )}`;
  },

  "ironing-board": (p) => {
    // 熨衣板：一头宽一头窄的熨烫面 + 支腿的交叉线
    const { w, d } = p;
    const narrow = d * 0.56;
    return svg`${p.body(
      trace()
        .m(d / 2, 0)
        .l(w - narrow / 2, (d - narrow) / 2)
        .a(narrow / 2, narrow / 2, w - narrow / 2, (d + narrow) / 2, 1, 0)
        .l(d / 2, d)
        .a(d / 2, d / 2, d / 2, 0, 0, 0)
        .z()
    )}${p.line(
      trace()
        .m(w * 0.34, d * 0.2)
        .l(w * 0.66, d * 0.8)
        .m(w * 0.66, d * 0.2)
        .l(w * 0.34, d * 0.8)
    )}`;
  },

  "trash-bin": (p) => {
    const { w, d } = p;
    const cx = w / 2;
    const cy = d / 2;
    return svg`${p.body(elliT(cx, cy, w / 2, d / 2))}${p.part("dark", elliT(cx, cy, w * 0.4, d * 0.4))}${p.edge(
      trace().m(w * 0.36, d * 0.96).l(w * 0.64, d * 0.96)
    )}`;
  },

  "recycle-bin": (p) => {
    // 分类桶：两个桶格
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.1))}${p.line(
      trace()
        .m(w / 2, 0)
        .l(w / 2, d)
        .add(rectT(w * 0.1, d * 0.14, w * 0.32, d * 0.5, d * 0.12))
        .add(rectT(w * 0.58, d * 0.14, w * 0.32, d * 0.5, d * 0.12))
    )}`;
  },

  broom: (p) => {
    // 扫帚：斜杆 + 刷头
    const { w, d } = p;
    return svg`${p.edge(
      trace()
        .m(0, 0)
        .l(w * 0.72, d)
    )}${p.body(polyT([[w * 0.7, d], [w, d], [w * 0.96, 0], [w * 0.78, 0]]))}`;
  },

  mop: (p) => {
    // 拖把：斜杆 + 散开的拖布条
    const { w, d } = p;
    const strands = trace();
    for (const f of [0.1, 0.35, 0.6, 0.85]) strands.m(w * 0.7, d * 0.5).l(w, d * f);
    return svg`${p.edge(trace().m(0, d * 0.1).l(w * 0.7, d * 0.5))}${p.edge(strands)}`;
  },

  "handheld-vacuum": (p) => {
    // 手持吸尘器：机身长圆 + 尘杯 + 吸嘴
    const { w, d } = p;
    const along = w >= d;
    const body = along ? rectT(0, d * 0.2, w * 0.62, d * 0.6, d * 0.3) : rectT(w * 0.2, 0, w * 0.6, d * 0.62, w * 0.3);
    const cup = along ? circT(w * 0.7, d * 0.5, d * 0.26) : circT(w * 0.5, d * 0.7, w * 0.26);
    const nozzle = along ? trace().m(w * 0.84, d * 0.4).l(w, d * 0.36).l(w, d * 0.64).l(w * 0.84, d * 0.6) : trace().m(w * 0.4, d * 0.84).l(w * 0.36, d).l(w * 0.64, d).l(w * 0.6, d * 0.84);
    return svg`${p.body(body)}${p.part("glass", cup)}${p.edge(nozzle)}`;
  },

  "sewing-machine": (p) => {
    // 缝纫机：底板 + 悬臂 + 手轮 + 机针位
    const { w, d } = p;
    return svg`${p.body(rectT(0, d * 0.5, w, d * 0.5, Math.min(w, d) * 0.06))}${p.part(
      "dark",
      trace()
        .m(w * 0.36, d * 0.5)
        .l(w * 0.36, d * 0.1)
        .l(w * 0.62, d * 0.1)
        .a(d * 0.4, d * 0.4, w, d * 0.5, 1, 0)
        .z()
    )}${p.lineCircle(w * 0.88, d * 0.3, d * 0.14)}${p.edge(
      trace()
        .m(w * 0.36, d * 0.28)
        .l(w * 0.36, d * 0.78)
    )}`;
  },

  "step-ladder": (p) => {
    // 人字梯（收起靠墙）：窄条 + 一级级踏步
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, d * 0.2))}${p.line(rulerT(false, 0, w, 0.11, 0, d))}`;
  }
};

/** 卧室、收纳、装饰与家务分组的符号表，交给 plan-2d.ts 合并。 */
export const BEDROOM_SYMBOLS: Record<string, SymbolDraw> = { ...SLEEPING, ...STORAGE, ...DECOR, ...FLAT, ...HOUSEHOLD };
