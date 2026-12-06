// 客厅与书房类家具的平面符号：坐具、台面、影音、办公。
//
// 每个符号在自己的局部坐标里画（见 plan-symbols-kit.ts 顶部的约定），返回值交给
// plan-2d.ts 的 furnitureSymbol 按类型分发。
import { svg } from "lit";

import {
  arcT,
  circT,
  clamp,
  divT,
  drawChair,
  drawCabinet,
  drawSeat,
  drawTableTop,
  dotsT,
  elliT,
  place,
  rectT,
  rulerT,
  trace,
  type Pen,
  type SymbolDraw
} from "./plan-symbols-kit";
import type { Renderable } from "./types";

/** 圆桌 / 圆凳：圆 + 内圈台面线。footprint 不是正方形时画成椭圆，铺满自己的位置。 */
function roundTop(p: Pen, inner = 0.84): Renderable {
  const cx = p.w / 2;
  const cy = p.d / 2;
  return svg`${p.body(elliT(cx, cy, p.w / 2, p.d / 2))}${p.line(elliT(cx, cy, (p.w / 2) * inner, (p.d / 2) * inner))}`;
}

const SEATING: Record<string, SymbolDraw> = {
  sofa: (p) => drawSeat(p),
  loveseat: (p) => drawSeat(p, { pads: 2 }),
  armchair: (p) => drawSeat(p, { pads: 1, back: 0.22, arm: 0.15 }),

  "sectional-sofa": (p) => {
    // L 形组合沙发：主段沿 v=0 的墙，贵妃位伸向 +v；靠背与扶手是结构线，坐垫是一整块 L 形
    const { w, d } = p;
    const main = Math.min(d * 0.53, w * 0.4);
    const chaise = d - main;
    const back = main * 0.24;
    const arm = Math.min(w, d) * 0.1;
    const outline = trace().m(0, 0).l(w, 0).l(w, d).l(w - chaise, d).l(w - chaise, main).l(0, main).z();
    const pad = trace()
      .m(arm, back)
      .l(w - arm, back)
      .l(w - arm, d)
      .l(w - chaise, d)
      .l(w - chaise, main)
      .l(arm, main)
      .z();
    const frame = trace()
      .m(arm, back)
      .l(w - arm, back)
      .m(arm, back)
      .l(arm, main - arm * 0.6)
      .m(w - arm, back)
      .l(w - arm, d)
      .m(w - chaise, back)
      .l(w - chaise, d);
    const seams = divT(false, arm, w - chaise, back, main - arm * 0.6, Math.max(1, Math.round((w - chaise - arm) / 0.8)));
    return svg`${p.body(outline)}${p.part("soft", pad)}${p.edge(frame)}${p.line(seams)}`;
  },

  recliner: (p) => {
    // 电动沙发：扶手椅 + 脚托（前沿 18% 用一条铰接线隔开）
    const { w, d } = p;
    return svg`${drawSeat(p, { pads: 1, back: 0.18, arm: 0.15 })}${p.edge(trace().m(w * 0.1, d * 0.82).l(w * 0.9, d * 0.82))}`;
  },

  chaise: (p) => {
    // 贵妃椅：长边沿 u，靠背是 u=0 一端的卷靠（两道弧），座垫一块，一道分缝
    const { w, d } = p;
    const back = Math.min(w * 0.2, d * 0.36);
    const r = d * 0.3;
    return svg`${p.body(rectT(0, 0, w, d, r))}${p.edge(
      trace()
        .m(back, d * 0.1)
        .q(back * 0.5, d * 0.5, back, d * 0.9)
        .m(back * 0.55, d * 0.24)
        .q(back * 0.3, d * 0.5, back * 0.55, d * 0.76)
    )}${p.part("soft", rectT(back + d * 0.06, d * 0.08, w - back - d * 0.16, d * 0.84, r * 0.6))}${p.line(
      trace().m(w * 0.58, d * 0.1).l(w * 0.58, d * 0.9)
    )}`;
  },

  beanbag: (p) => {
    // 懒人沙发：上窄下宽的豆形 + 一道褶
    const { w, d } = p;
    const cx = w / 2;
    const rx = w / 2;
    const blob = trace()
      .m(cx, 0)
      .a(rx, d * 0.42, 0, d * 0.42, 0, 0)
      .a(rx, d * 0.58, cx, d, 0, 0)
      .a(rx, d * 0.58, w, d * 0.42, 0, 0)
      .a(rx, d * 0.42, cx, 0, 0, 0)
      .z();
    // 三道放射的褶：中间一道长的，两侧各一道短的
    return svg`${p.body(blob)}${p.line(
      trace()
        .add(arcT(cx, d * 0.62, w * 0.26, d * 0.26, 195, 345))
        .add(arcT(cx, d * 0.5, w * 0.14, d * 0.14, 200, 265))
        .add(arcT(cx, d * 0.5, w * 0.14, d * 0.14, 275, 340))
    )}`;
  },

  chair: (p) => drawChair(p),
  "folding-chair": (p) => {
    // 折叠椅：椅子 + 交叉的 X 形腿架
    const { w, d } = p;
    const t = d * 0.24;
    return svg`${drawChair(p)}${p.line(
      trace()
        .m(w * 0.16, t + d * 0.04)
        .l(w * 0.84, d * 0.94)
        .m(w * 0.84, t + d * 0.04)
        .l(w * 0.16, d * 0.94)
    )}`;
  },

  "rocking-chair": (p) => {
    // 摇椅：座面缩在中间，两侧各一道弧形摇杆
    const { w, d } = p;
    const inset = w * 0.14;
    const rocker = trace()
      .add(arcT(inset * 0.5, d * 0.5, inset * 0.45, d * 0.5, 100, 260))
      .add(arcT(w - inset * 0.5, d * 0.5, inset * 0.45, d * 0.5, -80, 80));
    return svg`${place(p, inset, d * 0.06, w - inset * 2, d * 0.88, (q) => drawChair(q, 0.3))}${p.edge(rocker)}`;
  },

  stool: (p) => roundTop(p, 0.66),

  "bar-stool": (p) => {
    // 吧椅：圆座 + 脚踏圈 + 四根撑杆
    const { w, d } = p;
    const cx = w / 2;
    const cy = d / 2;
    const spokes = trace();
    for (let i = 0; i < 4; i += 1) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      spokes
        .m(cx + Math.cos(a) * w * 0.2, cy + Math.sin(a) * d * 0.2)
        .l(cx + Math.cos(a) * w * 0.36, cy + Math.sin(a) * d * 0.36);
    }
    return svg`${p.body(elliT(cx, cy, w / 2, d / 2))}${p.line(trace().add(elliT(cx, cy, w * 0.33, d * 0.33)).add(spokes))}`;
  },

  bench: (p) => {
    // 长凳：窄长条 + 两道沿长的板条缝
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, d * 0.3))}${p.line(
      trace()
        .m(w * 0.05, d * 0.36)
        .l(w * 0.95, d * 0.36)
        .m(w * 0.05, d * 0.64)
        .l(w * 0.95, d * 0.64)
    )}`;
  },

  ottoman: (p) => {
    // 脚凳：圆角方 + 内缩线 + 中央扣点
    const { w, d } = p;
    const i = Math.min(w, d) * 0.16;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.22))}${p.line(rectT(i, i, w - i * 2, d - i * 2, Math.min(w, d) * 0.12))}${p.dot(
      w / 2,
      d / 2,
      Math.min(w, d) * 0.045
    )}`;
  }
};

const SURFACE: Record<string, SymbolDraw> = {
  table: (p) => drawTableTop(p),
  "round-table": (p) => roundTop(p, 0.86),

  "dining-set": (p) => {
    // 餐桌椅组合：中间一张桌，上下各两把、左右各一把椅子；椅面合一个面，靠背合一个面
    const { w, d } = p;
    const c = Math.min(d * 0.25, 0.46, w * 0.22);
    const tw = w - c * 2;
    const td = d - c * 2;
    const cw = Math.min(0.42, tw * 0.32, td * 0.5);
    const seats = trace();
    const backs = trace();
    for (const f of [0.3, 0.7]) {
      const cx = c + tw * f;
      seats.add(rectT(cx - cw / 2, c * 0.08, cw, c * 0.84, c * 0.12));
      backs.add(rectT(cx - cw / 2, c * 0.08, cw, c * 0.2, c * 0.1));
      seats.add(rectT(cx - cw / 2, d - c * 0.92, cw, c * 0.84, c * 0.12));
      backs.add(rectT(cx - cw / 2, d - c * 0.28, cw, c * 0.2, c * 0.1));
    }
    for (const left of [true, false]) {
      const x = left ? c * 0.08 : w - c * 0.92;
      seats.add(rectT(x, d / 2 - cw / 2, c * 0.84, cw, c * 0.12));
      backs.add(rectT(left ? x : w - c * 0.28, d / 2 - cw / 2, c * 0.2, cw, c * 0.1));
    }
    return svg`${place(p, c, c, tw, td, (q) => drawTableTop(q))}${p.part("soft", seats)}${p.part("dark", backs)}`;
  },

  "coffee-table": (p) => drawTableTop(p, 0.09, 0.3),
  "side-table": (p) => drawTableTop(p, 0.1, 0.24),
  "sofa-table": (p) => drawTableTop(p, 0.1, 0.2),
  "console-table": (p) => drawTableTop(p, 0.1, 0.2),

  "dressing-table": (p) => {
    // 梳妆台：桌面 + 前沿两只抽屉（带把手）+ 桌前一只小圆凳
    const { w, d } = p;
    const i = Math.min(w, d) * 0.05;
    return svg`${drawTableTop(p)}${p.line(
      trace()
        .m(i, d * 0.56)
        .l(w - i, d * 0.56)
        .m(w / 2, d * 0.56)
        .l(w / 2, d - i)
        .m(w * 0.2, d * 0.78)
        .l(w * 0.4, d * 0.78)
        .m(w * 0.6, d * 0.78)
        .l(w * 0.8, d * 0.78)
    )}${p.part("dark", elliT(w / 2, d * 0.88, Math.min(0.11, w * 0.11), d * 0.09))}`;
  },

  "bar-table": (p) => {
    const cx = p.w / 2;
    const cy = p.d / 2;
    return svg`${roundTop(p, 0.8)}${p.dot(cx, cy, Math.min(p.w, p.d) * 0.03)}`;
  },

  "meeting-table": (p) => {
    // 会议桌：船形长桌 + 两只走线盒
    const { w, d } = p;
    return svg`${drawTableTop(p, 0.06, 0.42)}${p.line(
      trace()
        .add(rectT(w * 0.31, d * 0.42, w * 0.06, d * 0.16, d * 0.04))
        .add(rectT(w * 0.63, d * 0.42, w * 0.06, d * 0.16, d * 0.04))
    )}`;
  },

  workbench: (p) => {
    // 工作台：台面 + 一排台钳孔
    const { w, d } = p;
    return svg`${drawTableTop(p, 0.05, 0.04)}${p.line(dotsT(w / 2, d * 0.24, 3, 1, w * 0.26, 0, Math.min(w, d) * 0.022))}`;
  }
};

const LIVING: Record<string, SymbolDraw> = {
  tv: (p) => {
    // 电视：靠后放的屏板（屏面一块玻璃）+ 中间的底座
    const { w, d } = p;
    const slab = d * 0.42;
    return svg`${p.body(rectT(0, 0, w, slab, slab * 0.45))}${p.part(
      "glass",
      rectT(w * 0.015, slab * 0.16, w * 0.97, slab * 0.68, slab * 0.2)
    )}${p.line(trace().add(rectT(w * 0.44, slab, w * 0.12, d * 0.5, d * 0.08)).m(w / 2, slab).l(w / 2, d * 0.5))}`;
  },

  soundbar: (p) => {
    // 回音壁：细长条 + 一道通长的格栅虚线
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, d / 2))}${p.dash(trace().m(w * 0.06, d * 0.5).l(w * 0.94, d * 0.5))}`;
  },

  speaker: (p) => {
    // 音箱：低音单元 + 高音单元
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.08))}${p.partCircle("dark", w / 2, d * 0.6, d * 0.26)}${p.lineCircle(
      w / 2,
      d * 0.6,
      d * 0.36
    )}${p.dot(w / 2, d * 0.2, d * 0.07)}`;
  },

  "speaker-tower": (p) => {
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.08))}${p.partCircle("dark", w / 2, d * 0.64, w * 0.28)}${p.line(
      trace().add(circT(w / 2, d * 0.64, w * 0.36)).add(circT(w / 2, d * 0.22, w * 0.14))
    )}`;
  },

  subwoofer: (p) => {
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.08))}${p.partCircle("dark", w / 2, d / 2, d * 0.28)}${p.lineCircle(
      w / 2,
      d / 2,
      d * 0.38
    )}`;
  },

  receiver: (p) => {
    // 功放：旋钮 + 显示窗 + 散热缝
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.06))}${p.partCircle("dark", w * 0.2, d * 0.5, d * 0.17)}${p.line(
      trace()
        .m(w * 0.44, d * 0.4)
        .l(w * 0.9, d * 0.4)
    )}${p.dash(trace().m(w * 0.44, d * 0.68).l(w * 0.9, d * 0.68))}`;
  },

  turntable: (p) => {
    // 唱机：大唱盘 + 唱臂 + 两颗按键
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.06))}${p.partCircle("dark", w * 0.36, d * 0.5, d * 0.38)}${p.line(
      trace()
        .add(circT(w * 0.36, d * 0.5, d * 0.44))
        .m(w * 0.84, d * 0.2)
        .l(w * 0.7, d * 0.62)
    )}${p.dot(w * 0.84, d * 0.2, d * 0.05)}`;
  },

  "game-console": (p) => {
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.1))}${p.line(
      trace()
        .m(w * 0.15, d * 0.62)
        .l(w * 0.85, d * 0.62)
    )}${p.dot(w * 0.86, d * 0.24, d * 0.06)}`;
  },

  projector: (p) => {
    // 投影仪：镜头偏向出光一侧 + 进风栅
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.14))}${p.partCircle("dark", w * 0.68, d * 0.5, d * 0.2)}${p.line(
      trace()
        .add(circT(w * 0.68, d * 0.5, d * 0.27))
        .add(rulerT(false, w * 0.12, w * 0.36, w * 0.06, d * 0.22, d * 0.78))
    )}`;
  },

  "projector-screen": (p) => {
    // 投影幕：贴墙的幕盒 + 两端帽头；幕布垂下的一边用虚线示意
    const { w, d } = p;
    const casing = d * 0.5;
    return svg`${p.body(rectT(0, 0, w, casing, casing * 0.35))}${p.line(
      trace()
        .m(w * 0.03, 0)
        .l(w * 0.03, casing)
        .m(w * 0.97, 0)
        .l(w * 0.97, casing)
    )}${p.dash(trace().m(w * 0.02, casing * 1.5).l(w * 0.98, casing * 1.5))}`;
  }
};

const OFFICE: Record<string, SymbolDraw> = {
  desk: (p) => {
    // 书桌：台面 + 右侧抽屉列（两道抽屉线 + 把手）
    const { w, d } = p;
    const i = Math.min(w, d) * 0.05;
    const px = w * 0.72;
    return svg`${drawTableTop(p)}${p.line(
      trace()
        .m(px, i)
        .l(px, d - i)
        .add(divT(true, i, d - i, px, w - i, 2))
        .m(w * 0.8, d * 0.31)
        .l(w * 0.92, d * 0.31)
        .m(w * 0.8, d * 0.69)
        .l(w * 0.92, d * 0.69)
    )}`;
  },

  "office-chair": (p) => {
    // 办公椅：五爪脚轮底座 + 座面 + 弧形靠背
    const { w, d } = p;
    const cx = w / 2;
    const cy = d / 2;
    const base = trace();
    for (let i = 0; i < 5; i += 1) {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
      const ex = cx + Math.cos(a) * w * 0.38;
      const ey = cy + Math.sin(a) * d * 0.38;
      base.m(cx, cy).l(ex, ey).add(circT(ex, ey, Math.min(w, d) * 0.045));
    }
    base.add(circT(cx, cy, Math.min(w, d) * 0.06));
    return svg`${p.edge(base)}${p.part("soft", rectT(w * 0.24, d * 0.36, w * 0.52, d * 0.42, Math.min(w, d) * 0.12))}${p.edge(
      trace()
        .m(w * 0.2, d * 0.44)
        .q(w * 0.24, d * 0.1, w * 0.5, d * 0.1)
        .q(w * 0.76, d * 0.1, w * 0.8, d * 0.44)
    )}`;
  },

  "filing-cabinet": (p) => drawCabinet(p, { drawers: true }),

  monitor: (p) => {
    // 显示器：屏板 + 支架颈 + 椭圆底座
    const { w, d } = p;
    const slab = d * 0.34;
    return svg`${p.body(rectT(0, 0, w, slab, slab * 0.25))}${p.part("glass", rectT(w * 0.02, slab * 0.12, w * 0.96, slab * 0.76, slab * 0.16))}${p.line(
      trace()
        .m(w / 2, slab)
        .l(w / 2, d * 0.62)
        .add(elliT(w / 2, d * 0.78, w * 0.13, d * 0.17))
    )}`;
  },

  laptop: (p) => {
    // 笔记本：键盘格 + 触控板
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.05))}${p.line(
      trace()
        .add(divT(false, w * 0.08, w * 0.92, d * 0.1, d * 0.6, 10))
        .add(divT(true, d * 0.1, d * 0.6, w * 0.08, w * 0.92, 4))
        .add(rectT(w * 0.36, d * 0.68, w * 0.28, d * 0.22, d * 0.04))
    )}`;
  },

  "computer-tower": (p) => {
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.06))}${p.dot(w / 2, d * 0.07, w * 0.08)}${p.line(
      rulerT(true, d * 0.72, d * 0.96, d * 0.055, w * 0.22, w * 0.78)
    )}`;
  },

  printer: (p) => {
    // 打印机：进纸口 + 出纸槽 + 指示灯
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.08))}${p.line(
      trace()
        .add(rectT(w * 0.14, d * 0.08, w * 0.72, d * 0.3, d * 0.05))
        .m(w * 0.14, d * 0.64)
        .l(w * 0.86, d * 0.64)
    )}${p.dot(w * 0.84, d * 0.44, d * 0.04)}`;
  },

  shredder: (p) => {
    // 碎纸机：入纸口 + 下面的碎纸桶分缝
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.06))}${p.line(
      trace()
        .m(w * 0.22, d * 0.3)
        .l(w * 0.78, d * 0.3)
        .m(0, d * 0.62)
        .l(w, d * 0.62)
    )}`;
  },

  whiteboard: (p) => {
    // 白板：贴墙的板 + 下沿笔托（两支笔）
    const { w, d } = p;
    const board = d * 0.55;
    return svg`${p.body(rectT(0, 0, w, board, 0))}${p.line(
      trace()
        .m(w * 0.06, d * 0.78)
        .l(w * 0.94, d * 0.78)
        .m(w * 0.3, d * 0.9)
        .l(w * 0.42, d * 0.9)
        .m(w * 0.56, d * 0.9)
        .l(w * 0.66, d * 0.9)
    )}`;
  }
};

/** 客厅与书房分组的符号表，交给 plan-2d.ts 合并。 */
export const LIVING_SYMBOLS: Record<string, SymbolDraw> = { ...SEATING, ...SURFACE, ...LIVING, ...OFFICE };
