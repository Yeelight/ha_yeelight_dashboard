// 卫浴、健身、儿童与宠物用品的平面符号。
//
// 每个符号在自己的局部坐标里画（见 plan-symbols-kit.ts 顶部的约定），返回值交给
// plan-2d.ts 的 furnitureSymbol 按类型分发。
import { svg } from "lit";

import {
  arcT,
  basinT,
  circT,
  drawBed,
  drawChair,
  drawCabinet,
  drawSeat,
  drawTableTop,
  drawWallStrip,
  elliT,
  gridT,
  polyT,
  rectT,
  rulerT,
  trace,
  tuftsT,
  waveT,
  type SymbolDraw
} from "./plan-symbols-kit";

const BATHROOM: Record<string, SymbolDraw> = {
  toilet: (p) => {
    // 马桶：水箱 + 碗身（同一个面）+ 座圈内圈 + 两颗铰点
    const { w, d } = p;
    return svg`${p.body(
      trace()
        .add(rectT(0, 0, w, d * 0.24, Math.min(w, d) * 0.05))
        .add(elliT(w / 2, d * 0.62, w * 0.38, d * 0.37))
    )}${p.line(elliT(w / 2, d * 0.63, w * 0.26, d * 0.26))}${p.dot(w * 0.4, d * 0.28, Math.min(w, d) * 0.035)}${p.dot(
      w * 0.6,
      d * 0.28,
      Math.min(w, d) * 0.035
    )}`;
  },

  urinal: (p) => {
    // 小便器：贴墙的背板 + 前伸的斗形 + 内圈
    const { w, d } = p;
    return svg`${p.body(
      trace()
        .add(rectT(w * 0.12, 0, w * 0.76, d * 0.2, 0))
        .add(elliT(w / 2, d * 0.58, w * 0.3, d * 0.42))
    )}${p.line(elliT(w / 2, d * 0.6, w * 0.17, d * 0.26))}${p.dot(w / 2, d * 0.2, Math.min(w, d) * 0.045)}`;
  },

  bathtub: (p) => {
    // 浴缸：缸体 + 一头半圆的内胆 + 龙头 + 排水口
    const { w, d } = p;
    const i = Math.min(w, d) * 0.09;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.1))}${p.edge(basinT(i, i, w - i * 2, d - i * 2, i * 0.8, "left"))}${p.edge(
      trace().m(w, d / 2).l(w - i * 1.7, d / 2)
    )}${p.dot(w * 0.2, d / 2, Math.min(w, d) * 0.035)}`;
  },

  shower: (p) => {
    // 淋浴房：底盘 + 开口两侧的两面玻璃（双线）+ 角上的花洒 + 中心排水
    const { w, d } = p;
    const g = Math.min(w, d) * 0.1;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.05))}${p.edge(
      trace()
        .m(w - g, g)
        .l(w - g, d - g)
        .l(g, d - g)
    )}${p.line(
      trace()
        .m(w - g * 1.9, g * 1.9)
        .l(w - g * 1.9, d - g * 1.9)
        .l(g * 1.9, d - g * 1.9)
    )}${p.edge(
      trace()
        .m(g, g)
        .l(g * 2, g * 2)
    )}${p.partCircle("dark", g, g, Math.min(w, d) * 0.045)}${p.partCircle("dark", w / 2, d / 2, Math.min(w, d) * 0.035)}`;
  },

  sink: (p) => {
    // 洗手台：台面 + 内盆（淡蓝的水色）+ 靠墙的龙头
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.05))}${p.partElli("glass", w / 2, d * 0.54, w * 0.3, d * 0.3)}${p.edge(elliT(w / 2, d * 0.54, w * 0.3, d * 0.3))}${p.edge(
      trace()
        .m(w / 2, 0)
        .l(w / 2, d * 0.14)
    )}${p.dot(w / 2, d * 0.14, Math.min(w, d) * 0.03)}`;
  },

  "bathroom-cabinet": (p) => drawCabinet(p, { doors: 2 }),

  "mirror-cabinet": (p) => {
    // 镜柜：靠墙的柜身 + 镜面 + 柜前的灯带
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, 0))}${p.part("glass", rectT(w * 0.02, d * 0.12, w * 0.96, d * 0.5))}${p.dash(
      trace().m(w * 0.04, d * 0.84).l(w * 0.96, d * 0.84)
    )}`;
  },

  "medicine-cabinet": (p) => {
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, 0))}${p.part("glass", rectT(w * 0.05, d * 0.14, w * 0.9, d * 0.56))}`;
  },

  "towel-rack": (p) => {
    // 毛巾杆：贴墙的横杆 + 搭在上面的一块毛巾（下沿带须边）
    const { w, d } = p;
    return svg`${p.edge(trace().m(0, d * 0.16).l(w, d * 0.16))}${p.part(
      "soft",
      rectT(w * 0.18, d * 0.1, w * 0.5, d * 0.7, d * 0.08)
    )}${p.line(rulerT(false, w * 0.2, w * 0.66, 0.025, d * 0.8, d * 0.96))}`;
  },

  "towel-warmer": (p) => drawWallStrip(p, 0.08),

  scale: (p) => {
    // 体重秤：秤面 + 显示窗 + 两只脚印
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.12))}${p.line(
      trace()
        .add(rectT(w * 0.36, d * 0.09, w * 0.28, d * 0.13, d * 0.03))
        .add(elliT(w * 0.33, d * 0.58, w * 0.11, d * 0.26))
        .add(elliT(w * 0.67, d * 0.58, w * 0.11, d * 0.26))
    )}`;
  },

  "bathroom-heater": (p) => {
    // 浴霸：两颗取暖灯 + 一排换风百叶
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.08))}${p.part(
      "glass",
      trace()
        .add(circT(w * 0.32, d * 0.56, w * 0.18))
        .add(circT(w * 0.68, d * 0.56, w * 0.18))
    )}${p.line(rulerT(false, w * 0.1, w * 0.9, 0.028, d * 0.1, d * 0.24))}`;
  }
};

const FITNESS: Record<string, SymbolDraw> = {
  treadmill: (p) => {
    // 跑步机：跑带（深色）+ 两侧踏条 + 后端的后滚筒 + 前端的控制台
    const { w, d } = p;
    const belt = rectT(w * 0.15, d * 0.2, w * 0.7, d * 0.72, Math.min(w, d) * 0.1);
    return svg`${p.body(
      trace()
        .add(rectT(0, d * 0.08, w, d * 0.9, Math.min(w, d) * 0.1))
        .add(rectT(w * 0.06, 0, w * 0.88, d * 0.1, Math.min(w, d) * 0.06))
    )}${p.part("dark", belt)}${p.edge(
      trace()
        .m(w * 0.15, d * 0.14)
        .l(w * 0.15, d * 0.94)
        .m(w * 0.85, d * 0.14)
        .l(w * 0.85, d * 0.94)
        .m(w * 0.2, d * 0.05)
        .l(w * 0.8, d * 0.05)
    )}`;
  },

  "exercise-bike": (p) => {
    // 动感单车：前端的飞轮 + 底座横杆 + 座垫 + 车把
    const { w, d } = p;
    const r = Math.min(w * 0.38, d * 0.13);
    return svg`${p.edge(
      trace()
        .add(circT(w / 2, d * 0.2, r))
        .add(circT(w / 2, d * 0.2, r * 0.3))
        .m(w / 2, d * 0.06)
        .l(w / 2, d * 0.94)
        .m(w * 0.1, d * 0.1)
        .l(w * 0.9, d * 0.1)
        .m(w * 0.1, d * 0.9)
        .l(w * 0.9, d * 0.9)
        .add(arcT(w / 2, d * 0.44, w * 0.4, d * 0.07, 200, 340))
    )}${p.part("soft", rectT(w * 0.3, d * 0.58, w * 0.4, d * 0.11, d * 0.05))}`;
  },

  elliptical: (p) => {
    // 椭圆机：前端飞轮 + 两条导轨 + 踏板 + 车把
    const { w, d } = p;
    const r = Math.min(w * 0.36, d * 0.1);
    return svg`${p.edge(
      trace()
        .add(circT(w / 2, d * 0.17, r))
        .m(w * 0.34, d * 0.2)
        .l(w * 0.28, d * 0.9)
        .m(w * 0.66, d * 0.2)
        .l(w * 0.72, d * 0.9)
        .add(arcT(w / 2, d * 0.4, w * 0.42, d * 0.06, 200, 340))
    )}${p.part(
      "dark",
      trace()
        .add(rectT(w * 0.16, d * 0.5, w * 0.2, d * 0.06, d * 0.02))
        .add(rectT(w * 0.64, d * 0.62, w * 0.2, d * 0.06, d * 0.02))
    )}`;
  },

  "rowing-machine": (p) => {
    // 划船机：前端的飞轮 + 通长导轨 + 座垫 + 脚踏
    const { w, d } = p;
    return svg`${p.edge(
      trace()
        .add(circT(w / 2, d * 0.1, Math.min(w * 0.42, d * 0.055)))
        .m(w / 2, d * 0.15)
        .l(w / 2, d * 0.94)
        .m(w * 0.3, d * 0.22)
        .l(w * 0.44, d * 0.3)
        .m(w * 0.7, d * 0.22)
        .l(w * 0.56, d * 0.3)
    )}${p.part("soft", rectT(w * 0.28, d * 0.5, w * 0.44, d * 0.06, d * 0.02))}`;
  },

  "weight-rack": (p) => {
    // 深蹲架：立柱 + 架上的杠铃（两端杠铃片）
    const { w, d } = p;
    const r = Math.min(w, d) * 0.1;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.04))}${p.part(
      "dark",
      trace()
        .add(circT(w * 0.17, d * 0.5, r))
        .add(circT(w * 0.83, d * 0.5, r))
        .add(rectT(w * 0.16, d * 0.1, w * 0.07, d * 0.07))
        .add(rectT(w * 0.77, d * 0.1, w * 0.07, d * 0.07))
    )}${p.edge(
      trace()
        .m(w * 0.1, d * 0.5)
        .l(w * 0.9, d * 0.5)
        .m(w * 0.2, d * 0.14)
        .l(w * 0.2, d * 0.5)
        .m(w * 0.8, d * 0.14)
        .l(w * 0.8, d * 0.5)
    )}`;
  },

  "dumbbell-rack": (p) => {
    // 哑铃架：两层搁条 + 三对哑铃
    const { w, d } = p;
    const bells = trace();
    for (const f of [0.2, 0.5, 0.8]) {
      bells.add(elliT(w * (f - 0.07), d * 0.3, w * 0.05, d * 0.14)).add(elliT(w * (f + 0.07), d * 0.3, w * 0.05, d * 0.14));
      bells.add(elliT(w * (f - 0.07), d * 0.72, w * 0.05, d * 0.14)).add(elliT(w * (f + 0.07), d * 0.72, w * 0.05, d * 0.14));
    }
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.05))}${p.line(
      trace()
        .m(w * 0.04, d * 0.5)
        .l(w * 0.96, d * 0.5)
    )}${p.line(bells)}`;
  },

  kettlebell: (p) => {
    // 壶铃：圆铃身 + 上方的提手弧
    const { w, d } = p;
    const r = Math.min(w, d) * 0.3;
    return svg`${p.body(circT(w / 2, d * 0.6, r))}${p.edge(arcT(w / 2, d * 0.5, r * 1.15, r * 1.1, 200, 340))}`;
  },

  "pull-up-bar": (p) => {
    // 单杠：通长横杆 + 两端安装座
    const { w, d } = p;
    return svg`${p.part(
      "dark",
      trace()
        .add(rectT(0, d * 0.1, w * 0.05, d * 0.8, d * 0.1))
        .add(rectT(w * 0.95, d * 0.1, w * 0.05, d * 0.8, d * 0.1))
    )}${p.edge(trace().m(w * 0.04, d * 0.5).l(w * 0.96, d * 0.5))}`;
  },

  "punching-bag": (p) => {
    // 沙袋：吊在天花板上的圆袋 + 吊链
    const { w, d } = p;
    const r = Math.min(w, d) * 0.34;
    return svg`${p.edge(
      trace()
        .m(w * 0.12, d * 0.12)
        .l(w / 2, d / 2)
        .m(w * 0.88, d * 0.12)
        .l(w / 2, d / 2)
    )}${p.body(circT(w / 2, d / 2, r))}${p.line(circT(w / 2, d / 2, r * 0.5))}`;
  },

  "massage-chair": (p) => {
    // 按摩椅：单人扶手椅 + 前伸的小腿按摩仓（两道分隔线）
    const { w, d } = p;
    return svg`${drawSeat(p, { pads: 1, back: 0.16, arm: 0.16, radius: Math.min(w, d) * 0.16 })}${p.edge(
      trace()
        .m(w * 0.16, d * 0.68)
        .l(w * 0.84, d * 0.68)
    )}${p.line(
      trace()
        .m(w * 0.16, d * 0.86)
        .l(w * 0.84, d * 0.86)
        .m(w / 2, d * 0.68)
        .l(w / 2, d * 0.98)
    )}`;
  }
};

const KIDS: Record<string, SymbolDraw> = {
  crib: (p) => {
    // 婴儿床：四根角柱 + 上围栏 + 床垫
    const { w, d } = p;
    const i = Math.min(w, d) * 0.08;
    const post = Math.min(w, d) * 0.05;
    const posts = trace();
    for (const [fx, fy] of [[i, i], [w - i, i], [i, d - i], [w - i, d - i]] as const) posts.add(rectT(fx - post, fy - post, post * 2, post * 2, post * 0.3));
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.04))}${p.edge(rectT(i, i, w - i * 2, d - i * 2, Math.min(w, d) * 0.03))}${p.part(
      "soft",
      rectT(i * 2.4, i * 2.4, w - i * 4.8, d - i * 4.8, Math.min(w, d) * 0.03)
    )}${p.part("dark", posts)}`;
  },

  "kids-bed": (p) => drawBed(p, { pillows: 1, rails: true, fold: true }),

  "changing-table": (p) => {
    // 尿布台：台面 + 换洗垫 + 前沿的挡边
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.05))}${p.part(
      "soft",
      rectT(w * 0.1, d * 0.1, w * 0.8, d * 0.56, Math.min(w, d) * 0.12)
    )}${p.line(
      trace()
        .m(0, d * 0.76)
        .l(w, d * 0.76)
    )}`;
  },

  "high-chair": (p) => {
    // 宝宝餐椅：座面 + 前面的餐盘 + 交叉的椅腿
    const { w, d } = p;
    return svg`${p.part("soft", rectT(w * 0.26, d * 0.3, w * 0.48, d * 0.36, Math.min(w, d) * 0.1))}${p.edge(
      trace()
        .add(rectT(w * 0.1, d * 0.72, w * 0.8, d * 0.2, d * 0.06))
        .add(arcT(w / 2, d * 0.44, w * 0.3, d * 0.36, 200, 340))
        .m(w * 0.16, d * 0.16)
        .l(w * 0.84, d * 0.84)
        .m(w * 0.84, d * 0.16)
        .l(w * 0.16, d * 0.84)
    )}`;
  },

  "kids-chair": (p) => drawChair(p, 0.28),

  "study-desk": (p) => {
    // 儿童书桌：桌面 + 桌下的抽屉
    const { w, d } = p;
    const i = Math.min(w, d) * 0.05;
    return svg`${drawTableTop(p)}${p.line(
      trace()
        .m(w * 0.66, i)
        .l(w * 0.66, d - i)
        .m(w * 0.74, d * 0.3)
        .l(w * 0.9, d * 0.3)
        .m(w * 0.74, d * 0.7)
        .l(w * 0.9, d * 0.7)
    )}`;
  },

  "toy-box": (p) => {
    // 玩具箱：盖缝 + 正面的把手
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.05))}${p.line(
      trace()
        .m(0, d * 0.2)
        .l(w, d * 0.2)
        .add(rectT(w * 0.4, d * 0.56, w * 0.2, d * 0.2, d * 0.06))
    )}`;
  },

  "rocking-horse": (p) => {
    // 木马：马身 + 上下两根摇杆 + 马头
    const { w, d } = p;
    return svg`${p.edge(
      trace()
        .add(arcT(w / 2, d / 2, w * 0.46, d * 0.56, 200, 340))
        .add(arcT(w / 2, d / 2, w * 0.46, d * 0.56, 20, 160))
    )}${p.part("soft", elliT(w * 0.46, d * 0.5, w * 0.3, d * 0.26))}${p.edge(
      trace()
        .add(circT(w * 0.84, d * 0.5, d * 0.15))
        .m(w * 0.62, d * 0.5)
        .l(w * 0.7, d * 0.5)
    )}`;
  },

  swing: (p) => {
    // 秋千：A 形支架 + 两根吊绳 + 座板
    const { w, d } = p;
    return svg`${p.edge(
      trace()
        .m(w * 0.08, d * 0.08)
        .l(w / 2, d * 0.46)
        .l(w * 0.92, d * 0.08)
        .m(w * 0.08, d * 0.92)
        .l(w / 2, d * 0.46)
        .l(w * 0.92, d * 0.92)
        .m(w * 0.5, d * 0.46)
        .l(w * 0.4, d * 0.74)
        .m(w * 0.5, d * 0.46)
        .l(w * 0.6, d * 0.74)
    )}${p.part("dark", rectT(w * 0.34, d * 0.74, w * 0.32, d * 0.08, d * 0.03))}`;
  },

  slide: (p) => {
    // 滑梯：左半边的爬梯 + 平台 + 右半边斜伸出去的滑道
    const { w, d } = p;
    return svg`${p.edge(
      trace()
        .m(w * 0.1, d * 0.08)
        .l(w * 0.1, d * 0.56)
        .m(w * 0.38, d * 0.08)
        .l(w * 0.38, d * 0.56)
        .add(rulerT(true, d * 0.12, d * 0.52, d * 0.08, w * 0.1, w * 0.38))
        .add(rectT(w * 0.06, d * 0.54, w * 0.52, d * 0.1))
    )}${p.body(polyT([[w * 0.6, d * 0.54], [w * 0.94, d * 0.54], [w * 0.94, d * 0.94], [w * 0.78, d * 0.94]]))}${p.line(
      trace().m(w * 0.68, d * 0.6).l(w * 0.86, d * 0.9)
    )}`;
  },

  trampoline: (p) => {
    // 蹦床：外圈护框 + 蹦面 + 一圈弹簧
    const { w, d } = p;
    const cx = w / 2;
    const cy = d / 2;
    const springs = trace();
    const count = Math.max(12, Math.round(w * 5));
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * Math.PI * 2;
      springs.m(cx + Math.cos(a) * w * 0.4, cy + Math.sin(a) * d * 0.4).l(cx + Math.cos(a) * w * 0.47, cy + Math.sin(a) * d * 0.47);
    }
    return svg`${p.body(elliT(cx, cy, w / 2, d / 2))}${p.edge(elliT(cx, cy, w * 0.4, d * 0.4))}${p.line(springs)}`;
  },

  sandbox: (p) => {
    // 沙坑：木框 + 框里的沙面
    const { w, d } = p;
    const i = Math.min(w, d) * 0.07;
    return svg`${p.body(rectT(0, 0, w, d, 0))}${p.line(rectT(i, i, w - i * 2, d - i * 2))}${p.line(tuftsT(i, i, w - i * 2, d - i * 2, 0.3))}`;
  },

  playhouse: (p) => {
    // 游戏屋：四坡屋顶（四角到屋脊的斜线）+ 屋脊 + 门
    const { w, d } = p;
    const ridge = Math.min(w, d) * 0.2;
    return svg`${p.body(rectT(0, 0, w, d, 0))}${p.edge(
      trace()
        .m(0, 0)
        .l(w / 2 - ridge, d / 2)
        .m(w, 0)
        .l(w / 2 + ridge, d / 2)
        .m(0, d)
        .l(w / 2 - ridge, d / 2)
        .m(w, d)
        .l(w / 2 + ridge, d / 2)
        .m(w / 2 - ridge, d / 2)
        .l(w / 2 + ridge, d / 2)
    )}${p.line(rectT(w * 0.4, d * 0.78, w * 0.2, d * 0.22))}`;
  }
};

const PETS: Record<string, SymbolDraw> = {
  "pet-bed": (p) => {
    // 宠物窝：外圈隆起的边 + 里面的软垫
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.42))}${p.part(
      "soft",
      rectT(w * 0.16, d * 0.16, w * 0.68, d * 0.68, Math.min(w, d) * 0.28)
    )}`;
  },

  "pet-bowl": (p) => {
    const { w, d } = p;
    const cx = w / 2;
    const cy = d / 2;
    return svg`${p.body(elliT(cx, cy, w / 2, d / 2))}${p.line(elliT(cx, cy, w * 0.34, d * 0.34))}${p.part("glass", circT(cx, cy, Math.min(w, d) * 0.16))}`;
  },

  "cat-tree": (p) => {
    // 猫爬架：底盘 + 三根立柱 + 各自的跳台
    const { w, d } = p;
    const posts = trace();
    const decks = trace();
    for (const [fx, fy, deck] of [[0.3, 0.3, 0.24], [0.72, 0.28, 0.2], [0.54, 0.72, 0.3]] as const) {
      posts.add(circT(w * fx, d * fy, w * 0.05));
      decks.add(circT(w * fx, d * fy, w * deck));
    }
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.08))}${p.line(decks)}${p.part("dark", posts)}`;
  },

  "pet-crate": (p) => {
    // 航空箱：箱体 + 前门的格栅
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.08))}${p.line(
      trace()
        .m(0, d * 0.66)
        .l(w, d * 0.66)
        .add(gridT(w * 0.14, d * 0.72, w * 0.72, d * 0.2, 8, 2))
    )}`;
  },

  "litter-box": (p) => {
    // 猫砂盆：盆体 + 里面的砂面 + 入口的弧形挡边
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.14))}${p.part(
      "soft",
      rectT(w * 0.1, d * 0.12, w * 0.8, d * 0.6, Math.min(w, d) * 0.1)
    )}${p.edge(arcT(w / 2, d * 0.98, w * 0.36, d * 0.36, 200, 340))}`;
  },

  aquarium: (p) => {
    // 鱼缸：水面 + 两道水纹 + 一排底砂
    const { w, d } = p;
    const sand = trace();
    const count = Math.max(6, Math.round(w / 0.05));
    for (let i = 0; i < count; i += 1) sand.add(circT(((i + 0.5) / count) * w, d * 0.86, Math.min(w, d) * 0.018));
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.03), "fp-water")}${p.edge(
      waveT(0, d * 0.32, w, d * 0.32, d * 0.05, Math.max(3, Math.round(w / 0.16)))
    )}${p.edge(waveT(w, d * 0.56, 0, d * 0.56, d * 0.05, Math.max(3, Math.round(w / 0.16))))}${p.line(sand)}`;
  },

  terrarium: (p) => {
    // 饲养箱：箱体 + 内胆线 + 顶部的通风缝
    const { w, d } = p;
    const i = Math.min(w, d) * 0.08;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.04))}${p.line(rectT(i, i, w - i * 2, d - i * 2))}${p.line(
      rulerT(false, w * 0.1, w * 0.9, 0.03, i * 0.4, i)
    )}`;
  },

  "bird-cage": (p) => {
    // 鸟笼：圆笼 + 经纬笼条 + 挂钩
    const { w, d } = p;
    const cx = w / 2;
    const cy = d * 0.54;
    const r = Math.min(w * 0.44, d * 0.4);
    return svg`${p.body(circT(cx, cy, r))}${p.line(
      trace()
        .add(circT(cx, cy, r * 0.5))
        .m(cx - r, cy)
        .l(cx + r, cy)
        .m(cx, cy - r)
        .l(cx, cy + r)
    )}${p.edge(trace().m(cx, cy - r).l(cx, d * 0.04))}${p.dot(cx, d * 0.04, r * 0.08)}`;
  },

  "dog-house": (p) => {
    // 狗屋：屋脊 + 正面的拱门
    const { w, d } = p;
    const door = w * 0.36;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.03))}${p.edge(
      trace()
        .m(0, 0)
        .l(w / 2, d * 0.3)
        .l(w, 0)
        .m(0, d)
        .l(w / 2, d * 0.3)
        .l(w, d)
    )}${p.line(
      trace()
        .m(w / 2 - door / 2, d)
        .l(w / 2 - door / 2, d * 0.74)
        .a(door / 2, door / 2, w / 2 + door / 2, d * 0.74, 1, 0)
        .l(w / 2 + door / 2, d)
    )}`;
  },

  "pet-gate": (p) => {
    // 宠物围栏门：一根横杆 + 一排栏杆 + 两端立柱
    const { w, d } = p;
    return svg`${p.part(
      "dark",
      trace()
        .add(rectT(0, 0, w * 0.05, d))
        .add(rectT(w * 0.95, 0, w * 0.05, d))
    )}${p.edge(
      trace()
        .m(w * 0.04, d * 0.5)
        .l(w * 0.96, d * 0.5)
    )}${p.line(rulerT(false, w * 0.08, w * 0.92, 0.06, 0, d))}`;
  }
};

/** 卫浴、健身、儿童与宠物分组的符号表，交给 plan-2d.ts 合并。 */
export const BATH_SYMBOLS: Record<string, SymbolDraw> = { ...BATHROOM, ...FITNESS, ...KIDS, ...PETS };
