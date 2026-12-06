// 绿植、户外与建筑结构的平面符号。
//
// 每个符号在自己的局部坐标里画（见 plan-symbols-kit.ts 顶部的约定），返回值交给
// plan-2d.ts 的 furnitureSymbol 按类型分发。
import { svg } from "lit";

import {
  arcT,
  circT,
  divT,
  dotsT,
  drawChair,
  drawPlant,
  drawSeat,
  elliT,
  hatchT,
  leafRosetteT,
  polyT,
  rectT,
  rulerT,
  scallopT,
  trace,
  waveT,
  type Pen,
  type SymbolDraw
} from "./plan-symbols-kit";
import type { Renderable } from "./types";

/** 一团团云朵状的弧线（树冠内部的明暗分组），n 团沿圆周错落 */
function cloudArcsT(cx: number, cy: number, r: number, n = 4, phase = 0.6): string {
  const t = trace();
  for (let i = 0; i < n; i += 1) {
    const a = phase + (i * 360) / n;
    t.add(arcT(cx, cy, r * (i % 2 ? 0.56 : 0.7), r * (i % 2 ? 0.56 : 0.7), a, a + 78));
  }
  return t.toString();
}

/** 灌木轮廓：沿圆周一圈向外的扇贝 */
function shrubT(cx: number, cy: number, rx: number, ry: number, bumps = 8): string {
  const px = (deg: number): number => cx + Math.cos((deg * Math.PI) / 180) * rx * 0.84;
  const py = (deg: number): number => cy + Math.sin((deg * Math.PI) / 180) * ry * 0.84;
  const chord = (2 * Math.PI * Math.min(rx, ry) * 0.84) / bumps;
  const t = trace().m(px(0), py(0));
  for (let i = 1; i <= bumps; i += 1) t.a(chord * 0.56, chord * 0.56, px((i * 360) / bumps), py((i * 360) / bumps), 1, 0);
  return t.z().toString();
}

const PLANTS: Record<string, SymbolDraw> = {
  plant: (p) => drawPlant(p),

  tree: (p) => {
    // 树：树冠 + 放射的叶簇 + 冠内几团云弧 + 树干
    const { w, d } = p;
    const cx = w / 2;
    const cy = d / 2;
    const r = Math.min(w, d) / 2;
    return svg`${p.body(elliT(cx, cy, w / 2, d / 2))}${p.edge(leafRosetteT(cx, cy, r * 0.92, 9, 0.2))}${p.line(
      cloudArcsT(cx, cy, r, 4)
    )}${p.dot(cx, cy, r * 0.08)}`;
  },

  "small-plant": (p) => drawPlant(p, { pot: 0.32, leaves: 5 }),

  bonsai: (p) => {
    // 盆景：浅口的椭圆盆 + 斜出的干 + 两簇叶
    const { w, d } = p;
    return svg`${p.body(elliT(w / 2, d / 2, w * 0.46, d * 0.36))}${p.edge(
      trace()
        .m(w * 0.42, d * 0.72)
        .l(w * 0.5, d * 0.46)
        .l(w * 0.66, d * 0.34)
    )}${p.edge(
      trace()
        .add(leafRosetteT(w * 0.36, d * 0.4, Math.min(w, d) * 0.2, 5, 0.4))
        .add(leafRosetteT(w * 0.7, d * 0.34, Math.min(w, d) * 0.24, 5, 1.1))
    )}`;
  },

  succulent: (p) => {
    // 多肉：莲座状的短叶
    const { w, d } = p;
    return svg`${p.body(circT(w / 2, d / 2, Math.min(w, d) * 0.46))}${p.edge(leafRosetteT(w / 2, d / 2, Math.min(w, d) * 0.42, 10, 0))}`;
  },

  "hanging-plant": (p) => {
    // 吊兰：吊盆 + 垂下来的藤（虚线圈）+ 叶簇
    const { w, d } = p;
    const r = Math.min(w, d) / 2;
    return svg`${p.body(circT(w / 2, d / 2, r * 0.28))}${p.dash(circT(w / 2, d / 2, r * 0.92))}${p.edge(
      leafRosetteT(w / 2, d / 2, r * 0.56, 6, 0.5)
    )}`;
  },

  "plant-stand": (p) => {
    // 花架：一圈架面 + 三条腿 + 架上的小盆和叶
    const { w, d } = p;
    const r = Math.min(w, d) / 2;
    const legs = trace();
    for (let i = 0; i < 3; i += 1) {
      const a = (i * Math.PI * 2) / 3 - Math.PI / 2;
      legs
        .m(w / 2 + Math.cos(a) * r * 0.44, d / 2 + Math.sin(a) * r * 0.44)
        .l(w / 2 + Math.cos(a) * r * 0.96, d / 2 + Math.sin(a) * r * 0.96);
    }
    return svg`${p.edge(legs)}${p.edge(circT(w / 2, d / 2, r * 0.46))}${p.body(circT(w / 2, d / 2, r * 0.2))}${p.line(
      leafRosetteT(w / 2, d / 2, r * 0.42, 5, 0.3)
    )}`;
  },

  "flower-box": (p) => {
    // 花箱：长条箱体 + 沿边一排花
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.1))}${p.edge(leafRosetteT(w * 0.5, d * 0.5, d * 0.46, 6, 0))}${p.part(
      "dark",
      dotsT(w / 2, d / 2, 3, 1, w * 0.28, 0, Math.min(w, d) * 0.07)
    )}`;
  },

  planter: (p) => drawPlant(p, { pot: 0.86, squarePot: true, leaves: 8 }),

  "outdoor-tree": (p) => {
    // 室外大树：大冠 + 两圈叶簇 + 云弧
    const { w, d } = p;
    const cx = w / 2;
    const cy = d / 2;
    const r = Math.min(w, d) / 2;
    return svg`${p.body(elliT(cx, cy, w / 2, d / 2))}${p.edge(
      trace()
        .add(leafRosetteT(cx, cy, r * 0.94, 11, 0.1))
        .add(leafRosetteT(cx, cy, r * 0.6, 7, 0.55))
    )}${p.line(cloudArcsT(cx, cy, r, 5, 0.9))}${p.dot(cx, cy, r * 0.05)}`;
  },

  shrub: (p) => {
    // 灌木：扇贝轮廓 + 冠内两团弧
    const { w, d } = p;
    return svg`${p.body(shrubT(w / 2, d / 2, w / 2, d / 2))}${p.line(cloudArcsT(w / 2, d / 2, Math.min(w, d) / 2, 3, 1.4))}`;
  },

  hedge: (p) => {
    // 绿篱：长条灌木，两条长边是扇贝
    const { w, d } = p;
    const bumps = Math.max(2, Math.round(w / 0.24));
    return svg`${p.body(rectT(0, 0, w, d, d * 0.42))}${p.edge(
      trace()
        .add(scallopT(w * 0.1, d * 0.22, w * 0.9, d * 0.2, bumps, false))
        .add(scallopT(w * 0.1, d * 0.78, w * 0.9, d * 0.2, bumps))
    )}`;
  },

  palm: (p) => {
    // 棕榈：中心一颗芽 + 一圈放散的长叶
    const { w, d } = p;
    const r = Math.min(w, d) / 2;
    return svg`${p.body(circT(w / 2, d / 2, r * 0.12))}${p.edge(leafRosetteT(w / 2, d / 2, r * 0.96, 7, 0.25))}`;
  },

  flowerbed: (p) => {
    // 花境：带扇贝边的花带 + 花丛
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.14))}${p.edge(
      scallopT(w * 0.08, d * 0.9, w * 0.92, d * 0.08, Math.max(3, Math.round(w / 0.2)))
    )}${p.part("dark", dotsT(w / 2, d * 0.46, Math.max(3, Math.round(w / 0.26)), 2, w * 0.22, d * 0.26, Math.min(w, d) * 0.06))}`;
  }
};

const OUTDOOR: Record<string, SymbolDraw> = {
  car: (p) => {
    // 汽车：圆角车身 + 前后风挡的弧线 + 车顶 + 两侧后视镜；车头在 v = 0
    const { w, d } = p;
    const cx = w / 2;
    return svg`${p.body(rectT(0, 0, w, d, w * 0.42))}${p.edge(
      trace()
        .add(arcT(cx, d * 0.3, w * 0.43, d * 0.09, 20, 160))
        .add(arcT(cx, d * 0.74, w * 0.43, d * 0.07, 20, 160))
        .add(rectT(w * 0.2, d * 0.4, w * 0.6, d * 0.26, w * 0.1))
        .m(w * 0.16, d * 0.1)
        .l(w * 0.84, d * 0.1)
    )}${p.part(
      "dark",
      trace()
        .add(rectT(0, d * 0.38, w * 0.08, d * 0.06, w * 0.02))
        .add(rectT(w * 0.92, d * 0.38, w * 0.08, d * 0.06, w * 0.02))
    )}`;
  },

  bicycle: (p) => {
    // 自行车：前后两只（俯视成细长椭圆的）轮子 + 大梁 + 车把 + 车座
    const { w, d } = p;
    const cx = w / 2;
    return svg`${p.edge(
      trace()
        .add(elliT(cx, d * 0.12, w * 0.07, d * 0.11))
        .add(elliT(cx, d * 0.88, w * 0.07, d * 0.11))
        .m(cx, d * 0.13)
        .l(cx, d * 0.87)
        .m(w * 0.1, d * 0.2)
        .l(w * 0.9, d * 0.2)
    )}${p.part("dark", rectT(cx - w * 0.14, d * 0.6, w * 0.28, d * 0.04, d * 0.02))}`;
  },

  motorbike: (p) => {
    // 摩托车：前后轮 + 车身 + 车把 + 座垫
    const { w, d } = p;
    const cx = w / 2;
    return svg`${p.edge(
      trace()
        .add(elliT(cx, d * 0.12, w * 0.1, d * 0.1))
        .add(elliT(cx, d * 0.88, w * 0.1, d * 0.1))
        .m(w * 0.2, d * 0.2)
        .l(w * 0.8, d * 0.2)
    )}${p.part("dark", elliT(cx, d * 0.46, w * 0.24, d * 0.22))}${p.part("soft", rectT(cx - w * 0.14, d * 0.6, w * 0.28, d * 0.09, d * 0.04))}`;
  },

  scooter: (p) => {
    // 滑板车：踏板 + 前后小轮 + 立管和车把
    const { w, d } = p;
    const cx = w / 2;
    return svg`${p.body(rectT(cx - w * 0.14, d * 0.28, w * 0.28, d * 0.5, w * 0.12))}${p.edge(
      trace()
        .add(elliT(cx, d * 0.16, w * 0.08, d * 0.06))
        .add(elliT(cx, d * 0.88, w * 0.08, d * 0.06))
        .m(cx, d * 0.14)
        .l(cx, d * 0.3)
        .m(w * 0.22, d * 0.14)
        .l(w * 0.78, d * 0.14)
    )}`;
  },

  bbq: (p) => {
    // 烧烤炉：圆炉 + 烤网纹 + 两侧的小台
    const { w, d } = p;
    const r = Math.min(w, d) * 0.38;
    return svg`${p.body(circT(w / 2, d / 2, r))}${p.line(rulerT(true, d / 2 - r * 0.7, d / 2 + r * 0.7, r * 0.36, w / 2 - r * 0.72, w / 2 + r * 0.72))}${p.edge(
      trace()
        .m(0, d / 2)
        .l(w / 2 - r, d / 2)
        .m(w / 2 + r, d / 2)
        .l(w, d / 2)
    )}`;
  },

  "fire-pit": (p) => {
    // 火盆：石圈 + 灶膛 + 交叉的柴
    const { w, d } = p;
    const r = Math.min(w, d) * 0.46;
    return svg`${p.body(circT(w / 2, d / 2, r))}${p.part("dark", circT(w / 2, d / 2, r * 0.7))}${p.edge(
      trace()
        .m(w / 2 - r * 0.44, d / 2 - r * 0.44)
        .l(w / 2 + r * 0.44, d / 2 + r * 0.44)
        .m(w / 2 + r * 0.44, d / 2 - r * 0.44)
        .l(w / 2 - r * 0.44, d / 2 + r * 0.44)
    )}`;
  },

  "patio-table": (p) => {
    // 庭院桌：椭圆桌面 + 中间的遮阳伞孔
    const { w, d } = p;
    return svg`${p.body(elliT(w / 2, d / 2, w / 2, d / 2))}${p.line(elliT(w / 2, d / 2, w * 0.43, d * 0.4))}${p.dot(w / 2, d / 2, Math.min(w, d) * 0.04)}`;
  },
  "patio-chair": (p) => drawChair(p, 0.26),
  "outdoor-sofa": (p) => drawSeat(p),

  "sun-lounger": (p) => {
    // 躺椅：长垫 + 靠背的铰接线 + 一道垫缝 + 脚端两只小轮
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, w * 0.3))}${p.edge(
      trace()
        .m(w * 0.06, d * 0.3)
        .l(w * 0.94, d * 0.3)
    )}${p.line(
      trace()
        .m(w * 0.06, d * 0.62)
        .l(w * 0.94, d * 0.62)
    )}${p.dot(w * 0.12, d * 0.95, w * 0.04)}${p.dot(w * 0.88, d * 0.95, w * 0.04)}`;
  },

  "patio-umbrella": (p) => {
    // 遮阳伞：伞面 + 八根伞骨 + 伞杆
    const { w, d } = p;
    const cx = w / 2;
    const cy = d / 2;
    const ribs = trace();
    for (let i = 0; i < 8; i += 1) {
      const a = (i * Math.PI) / 4;
      ribs.m(cx, cy).l(cx + Math.cos(a) * w * 0.46, cy + Math.sin(a) * d * 0.46);
    }
    return svg`${p.body(elliT(cx, cy, w / 2, d / 2))}${p.edge(ribs)}${p.dot(cx, cy, Math.min(w, d) * 0.035)}`;
  },

  pergola: (p) => {
    // 廊架：四根柱子 + 一纵一横的梁格
    const { w, d } = p;
    const post = Math.min(0.16, w * 0.06, d * 0.06);
    const posts = trace();
    for (const [fx, fy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) posts.add(rectT(fx * w - (fx ? post : 0), fy * d - (fy ? post : 0), post, post));
    return svg`${p.edge(
      trace()
        .add(rectT(0, 0, w, d))
        .add(rulerT(false, 0, w, w / 5, 0, d))
        .add(rulerT(true, 0, d, d / 5, 0, w))
    )}${p.part("dark", posts)}`;
  },

  fence: (p) => lineOfPosts(p, 0.5),
  gate: (p) => {
    // 院门：两根门柱 + 门扇的两道横档 + 斜撑
    const { w, d } = p;
    const post = Math.min(0.14, w * 0.05);
    return svg`${p.part(
      "dark",
      trace()
        .add(rectT(0, 0, post, d))
        .add(rectT(w - post, 0, post, d))
    )}${p.edge(
      trace()
        .m(post, d * 0.24)
        .l(w - post, d * 0.24)
        .m(post, d * 0.76)
        .l(w - post, d * 0.76)
        .m(post, d * 0.76)
        .l(w - post, d * 0.24)
    )}`;
  },

  mailbox: (p) => {
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.16))}${p.line(
      trace()
        .m(w * 0.16, d * 0.4)
        .l(w * 0.84, d * 0.4)
    )}${p.edge(
      trace()
        .m(w * 0.86, d * 0.2)
        .l(w * 0.86, d * 0.72)
    )}`;
  },

  sprinkler: (p) => {
    const { w, d } = p;
    const r = Math.min(w, d) / 2;
    return svg`${p.body(circT(w / 2, d / 2, r * 0.4))}${p.edge(
      trace()
        .m(w / 2, 0)
        .l(w / 2, d)
        .m(0, d / 2)
        .l(w, d / 2)
    )}`;
  },

  "hose-reel": (p) => {
    // 卷管器：卷盘 + 盘内的软管圈 + 轴心
    const { w, d } = p;
    return svg`${p.body(circT(w / 2, d / 2, Math.min(w, d) * 0.46))}${p.line(circT(w / 2, d / 2, Math.min(w, d) * 0.3))}${p.dot(
      w / 2,
      d / 2,
      Math.min(w, d) * 0.07
    )}`;
  },

  "rain-barrel": (p) => {
    // 雨水桶：桶身 + 内圈 + 龙头
    const { w, d } = p;
    return svg`${p.body(circT(w / 2, d / 2, Math.min(w, d) * 0.46))}${p.line(circT(w / 2, d / 2, Math.min(w, d) * 0.34))}${p.edge(
      trace()
        .m(w / 2, d * 0.82)
        .l(w / 2, d)
    )}`;
  },

  pool: (p) => {
    // 泳池：水面 + 水纹 + 一端的扶梯
    const { w, d } = p;
    const waves = trace();
    for (const f of [0.26, 0.5, 0.74]) {
      waves.add(waveT(w * 0.08, d * f, w * 0.74, d * f, d * 0.035, Math.max(3, Math.round(w / 0.5))));
    }
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.2), "fp-water")}${p.edge(waves)}${p.line(
      trace()
        .add(rectT(w * 0.84, d * 0.28, w * 0.06, d * 0.44, d * 0.04))
        .add(arcT(w * 0.08, d / 2, w * 0.1, d * 0.24, -70, 70))
    )}`;
  },

  "hot-tub": (p) => {
    // 按摩浴池：方圆的池体 + 圆形池座 + 一圈喷嘴
    const { w, d } = p;
    const cx = w / 2;
    const cy = d / 2;
    const jets = trace();
    for (let i = 0; i < 6; i += 1) {
      const a = (i * Math.PI) / 3 + 0.4;
      jets.add(circT(cx + Math.cos(a) * w * 0.33, cy + Math.sin(a) * d * 0.33, w * 0.022));
    }
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.2))}${p.part("soft", circT(cx, cy, w * 0.4))}${p.part(
      "glass",
      circT(cx, cy, w * 0.26)
    )}${p.part("dark", jets)}`;
  },

  awning: (p) => {
    // 雨篷：贴墙的篷杆 + 斜条布面 + 前缘的垂幔扇贝 + 两侧投影虚线
    const { w, d } = p;
    const bar = Math.min(d * 0.1, 0.08);
    const fabric = d - bar;
    return svg`${p.body(rectT(0, 0, w, bar, 0))}${p.line(hatchT(0, bar, w, fabric * 0.86, Math.max(0.12, d * 0.14)))}${p.edge(
      trace()
        .add(scallopT(0, d * 0.9, w, d * 0.1, Math.max(4, Math.round(w / 0.25))))
    )}${p.dash(
      trace()
        .m(0, bar)
        .l(0, d * 0.9)
        .m(w, bar)
        .l(w, d * 0.9)
    )}`;
  },

  "garden-shed": (p) => {
    // 储物棚：双坡屋顶（屋脊 + 两坡线）+ 正面的门
    const { w, d } = p;
    const door = Math.min(0.8, w * 0.36);
    return svg`${p.body(rectT(0, 0, w, d, 0))}${p.edge(
      trace()
        .m(0, 0)
        .l(w / 2, d / 2)
        .l(w, 0)
        .m(0, d)
        .l(w / 2, d / 2)
        .l(w, d)
    )}${p.line(rectT(w / 2 - door / 2, d * 0.62, door, d * 0.38))}`;
  }
};

/** 一根横杆 + 等距的立柱（围栏、宠物围栏门） */
function lineOfPosts(p: Pen, at: number): Renderable {
  const { w, d } = p;
  const post = Math.min(d * 0.9, 0.08);
  const count = Math.max(2, Math.round(w / 0.5) + 1);
  const posts = trace();
  for (let i = 0; i < count; i += 1) {
    posts.add(rectT((w / (count - 1)) * i - post / 2, d * at - post / 2, post, post));
  }
  return svg`${p.edge(
    trace()
      .m(0, d * at)
      .l(w, d * at)
  )}${p.part("dark", posts)}`;
}

const STRUCTURE: Record<string, SymbolDraw> = {
  stairs: (p) => {
    // 楼梯：踏步线 + 上行方向箭头
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, 0))}${p.line(rulerT(true, 0, d, 0.26, 0, w))}${p.edge(
      trace()
        .m(w / 2, d * 0.9)
        .l(w / 2, d * 0.12)
        .m(w * 0.4, d * 0.24)
        .l(w / 2, d * 0.12)
        .l(w * 0.6, d * 0.24)
    )}`;
  },

  "spiral-stairs": (p) => {
    // 旋转楼梯：中心柱 + 一圈放射的踏步
    const { w, d } = p;
    const cx = w / 2;
    const cy = d / 2;
    const r = Math.min(w, d) / 2;
    const wedges = trace();
    for (let i = 0; i < 14; i += 1) {
      const a = (i / 14) * Math.PI * 2;
      wedges
        .m(cx + Math.cos(a) * r * 0.14, cy + Math.sin(a) * r * 0.14)
        .l(cx + Math.cos(a) * r * 0.94, cy + Math.sin(a) * r * 0.94);
    }
    return svg`${p.body(elliT(cx, cy, r, r))}${p.edge(wedges)}${p.part("dark", circT(cx, cy, r * 0.14))}`;
  },

  railing: (p) => {
    const { w, d } = p;
    return svg`${p.edge(
      trace()
        .m(0, d / 2)
        .l(w, d / 2)
    )}${p.line(rulerT(false, 0, w, 0.12, 0, d))}`;
  },

  column: (p) => {
    // 柱：实心方 + 对角叉
    return svg`${p.body(rectT(0, 0, p.w, p.d))}${p.line(trace().m(0, 0).l(p.w, p.d).m(p.w, 0).l(0, p.d))}`;
  },

  partition: (p) => {
    const { w, d } = p;
    const i = Math.min(w, d) * 0.2;
    return svg`${p.body(rectT(0, 0, w, d, 0))}${p.line(rectT(i, i, w - i * 2, d - i * 2))}`;
  },

  "screen-divider": (p) => {
    // 屏风：一折一折的折线（折幅取 8cm，目录里给它标的占地厚度只有 3cm，按真实厚度画看不出折叠）
    const { w, d } = p;
    const folds = Math.max(3, Math.round(w / 0.5));
    const amp = Math.max(d * 0.45, 0.08);
    const cy = d / 2;
    const zig = trace();
    const hinges = trace();
    for (let i = 0; i <= folds; i += 1) {
      const u = (w / folds) * i;
      const v = cy + (i % 2 ? amp : -amp);
      if (i === 0) zig.m(u, v);
      else zig.l(u, v);
      if (i > 0 && i < folds) hinges.add(circT(u, v, 0.025));
    }
    return svg`${p.edge(zig)}${p.part("dark", hinges)}`;
  },

  arch: (p) => {
    // 拱洞：两侧的墙垛 + 中间的洞口虚线
    const { w, d } = p;
    const post = Math.min(0.14, w * 0.06);
    return svg`${p.part(
      "dark",
      trace()
        .add(rectT(0, 0, post, d))
        .add(rectT(w - post, 0, post, d))
    )}${p.dash(trace().m(post, d / 2).l(w - post, d / 2))}`;
  },

  fireplace: (p) => {
    // 壁炉：炉体 + 燃烧室 + 炉口的一道线 + 火焰
    const { w, d } = p;
    const box = rectT(w * 0.2, d * 0.16, w * 0.6, d * 0.5, Math.min(w, d) * 0.04);
    return svg`${p.body(rectT(0, 0, w, d, 0))}${p.edge(box)}${p.part("dark", box)}${p.edge(
      trace()
        .m(w * 0.5, d * 0.62)
        .l(w * 0.42, d * 0.5)
        .l(w * 0.46, d * 0.34)
        .l(w * 0.5, d * 0.42)
        .l(w * 0.54, d * 0.3)
        .l(w * 0.58, d * 0.5)
        .z()
    )}`;
  },

  steps: (p) => {
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, 0))}${p.line(divT(true, 0, d, 0, w, 3))}`;
  }
};

/** 绿植、户外与建筑结构分组的符号表，交给 plan-2d.ts 合并。 */
export const MISC_SYMBOLS: Record<string, SymbolDraw> = { ...PLANTS, ...OUTDOOR, ...STRUCTURE };
