// 厨房、家电、暖通与能源设备的平面符号。
//
// 每个符号在自己的局部坐标里画（见 plan-symbols-kit.ts 顶部的约定），返回值交给
// plan-2d.ts 的 furnitureSymbol 按类型分发。
import { svg } from "lit";

import {
  arcT,
  circT,
  divT,
  dotsT,
  drawCabinet,
  drawDrumAppliance,
  drawWallStrip,
  elliT,
  gridT,
  rectT,
  rulerT,
  trace,
  waveT,
  type Pen,
  type SymbolDraw
} from "./plan-symbols-kit";
import type { Renderable } from "./types";

/** 高柜 / 通顶设备：矩形 + 对角叉 */
function tallUnit(p: Pen): Renderable {
  return svg`${p.body(rectT(0, 0, p.w, p.d))}${p.line(trace().m(0, 0).l(p.w, p.d).m(p.w, 0).l(0, p.d))}`;
}

/** 同心圈（风扇网罩），由外向内共 count 道，合成一段路径 */
function ringsT(cx: number, cy: number, rx: number, ry: number, count = 3): string {
  const t = trace();
  for (let i = 0; i < count; i += 1) t.add(elliT(cx, cy, (rx * (count - i)) / count, (ry * (count - i)) / count));
  return t.toString();
}

/** 风扇叶轮：圆罩 + 三片弧形叶片 + 轴心 */
function fanBlades(p: Pen, fill: "dark" | "glass" = "dark"): Renderable {
  const { w, d } = p;
  const cx = w / 2;
  const cy = d / 2;
  const rx = w / 2;
  const ry = d / 2;
  const blades = trace();
  for (let i = 0; i < 3; i += 1) {
    const a = (i * Math.PI * 2) / 3 - Math.PI / 2;
    const b = a + (Math.PI * 2) / 3;
    blades
      .m(cx + Math.cos(a) * rx * 0.14, cy + Math.sin(a) * ry * 0.14)
      .l(cx + Math.cos(a) * rx * 0.82, cy + Math.sin(a) * ry * 0.82)
      .a(rx * 0.7, ry * 0.7, cx + Math.cos(b) * rx * 0.82, cy + Math.sin(b) * ry * 0.82, 1, 0)
      .l(cx + Math.cos(b) * rx * 0.14, cy + Math.sin(b) * ry * 0.14);
  }
  return svg`${p.body(elliT(cx, cy, rx, ry))}${p.part(fill, blades)}${p.dot(cx, cy, Math.min(w, d) * 0.07)}`;
}

/** 贴墙的长条面板：机身占靠墙一侧，前面留出出风弧；louver = 百叶刻线 */
function wallUnit(p: Pen, louver: boolean): Renderable {
  const { w, d } = p;
  const body = d * 0.6;
  const marks = trace();
  if (louver) marks.add(rulerT(false, w * 0.06, w * 0.94, 0.05, body * 0.3, body * 0.82));
  marks.m(w * 0.04, body).l(w * 0.96, body);
  return svg`${p.body(rectT(0, 0, w, body, body * 0.22))}${p.line(marks)}${p.edge(
    trace()
      .add(arcT(w / 2, 0, w * 0.42, d * 0.95, 35, 145))
      .add(arcT(w / 2, 0, w * 0.3, d * 0.74, 40, 140))
  )}`;
}

const KITCHEN: Record<string, SymbolDraw> = {
  "kitchen-cabinet": (p) => drawCabinet(p, { front: 0.16 }),
  "kitchen-tall": (p) => tallUnit(p),

  "wall-cabinet": (p) => {
    // 吊柜：俯视时悬在台面上方，门缝照画，外框加一道虚线表示"悬空"
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d))}${p.line(divT(false, 0, w, 0, d, Math.max(2, Math.round(w / 0.45))))}${p.dash(
      rectT(0, d * 0.12, w, d * 0.76)
    )}`;
  },

  counter: (p) => drawCabinet(p, { front: 0.16 }),
  island: (p) => drawCabinet(p, { front: 0.24 }),
  "bar-counter": (p) => drawCabinet(p, { front: 0.28 }),

  "kitchen-sink": (p) => {
    // 水槽：台板 + 内盆 + 龙头 + 一侧的沥水纹
    const { w, d } = p;
    const basinW = w * 0.56;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.08))}${p.part(
      "glass",
      rectT(w * 0.06, d * 0.16, basinW, d * 0.68, Math.min(w, d) * 0.12)
    )}${p.edge(
      trace()
        .m(w * 0.06 + basinW / 2, d * 0.05)
        .l(w * 0.06 + basinW / 2, d * 0.2)
    )}${p.dot(w * 0.06 + basinW / 2, d * 0.08, d * 0.05)}${p.line(rulerT(false, w * 0.7, w * 0.94, 0.045, d * 0.22, d * 0.8))}`;
  },

  fridge: (p) => {
    // 冰箱：对开门的中缝 + 门缝两侧的把手
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.05))}${p.edge(
      trace()
        .m(w / 2, 0)
        .l(w / 2, d)
        .m(w * 0.41, d * 0.56)
        .l(w * 0.41, d * 0.86)
        .m(w * 0.59, d * 0.56)
        .l(w * 0.59, d * 0.86)
    )}`;
  },

  "chest-freezer": (p) => {
    // 卧式冷柜：盖板内线 + 前沿把手 + 内部分篮
    const { w, d } = p;
    const i = Math.min(w, d) * 0.1;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.08))}${p.edge(
      rectT(i, i, w - i * 2, d - i * 2, Math.min(w, d) * 0.05)
    )}${p.edge(
      trace()
        .m(w * 0.4, d * 0.9)
        .l(w * 0.6, d * 0.9)
    )}${p.dash(trace().m(w * 0.5, i).l(w * 0.5, d - i))}`;
  },

  stove: (p) => {
    // 灶台：四个灶眼（外圈 + 内芯）
    const { w, d } = p;
    const r = Math.min(w, d) * 0.15;
    const rings = trace();
    const cores = trace();
    for (const [fx, fy, scale] of [
      [0.28, 0.3, 1],
      [0.72, 0.3, 0.82],
      [0.28, 0.72, 0.82],
      [0.72, 0.72, 1]
    ] as const) {
      rings.add(circT(w * fx, d * fy, r * scale));
      cores.add(circT(w * fx, d * fy, r * scale * 0.34));
    }
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.05))}${p.part("dark", cores)}${p.line(rings)}`;
  },

  oven: (p) => {
    // 嵌入式烤箱：炉门 + 门把手 + 顶部两颗旋钮
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.05))}${p.part(
      "glass",
      rectT(w * 0.18, d * 0.66, w * 0.64, d * 0.22, d * 0.04)
    )}${p.edge(
      trace()
        .add(rectT(w * 0.08, d * 0.46, w * 0.84, d * 0.46, d * 0.04))
        .m(w * 0.18, d * 0.6)
        .l(w * 0.82, d * 0.6)
    )}${p.dot(w * 0.3, d * 0.22, d * 0.04)}${p.dot(w * 0.7, d * 0.22, d * 0.04)}`;
  },

  "range-hood": (p) => {
    // 油烟机：机身 + 后侧的烟道小方 + 前半的滤网纹
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.05))}${p.part(
      "soft",
      rectT(w * 0.06, d * 0.56, w * 0.88, d * 0.36, d * 0.06)
    )}${p.edge(
      trace()
        .add(rectT(w * 0.4, 0, w * 0.2, d * 0.3))
        .add(rulerT(false, w * 0.06, w * 0.94, 0.05, d * 0.56, d * 0.92))
    )}`;
  },

  dishwasher: (p) => drawDrumAppliance(p),
  washer: (p) => drawDrumAppliance(p),
  dryer: (p) => drawDrumAppliance(p),

  microwave: (p) => {
    // 微波炉：炉门 + 竖把手 + 右侧控制区
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.05))}${p.part(
      "glass",
      rectT(w * 0.07, d * 0.1, w * 0.56, d * 0.8, Math.min(w, d) * 0.04)
    )}${p.line(
      trace()
        .m(w * 0.68, d * 0.14)
        .l(w * 0.68, d * 0.86)
    )}${p.dot(w * 0.85, d * 0.34, d * 0.04)}${p.dot(w * 0.85, d * 0.52, d * 0.04)}`;
  },

  "coffee-machine": (p) => {
    // 咖啡机：豆仓盖 + 出水口 + 接水盘
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.1))}${p.line(
      trace()
        .add(circT(w / 2, d * 0.26, Math.min(w, d) * 0.2))
        .m(w / 2, d * 0.5)
        .l(w / 2, d * 0.6)
    )}${p.part("dark", rectT(w * 0.2, d * 0.62, w * 0.6, d * 0.28, d * 0.06))}`;
  },

  kettle: (p) => {
    // 电水壶：圆壶身 + 壶嘴 + 把手弧
    const { w, d } = p;
    const cx = w / 2;
    const cy = d * 0.55;
    return svg`${p.body(elliT(cx, cy, w * 0.38, d * 0.38))}${p.edge(
      trace()
        .m(w * 0.8, cy - d * 0.1)
        .l(w, cy - d * 0.2)
        .l(w, cy + d * 0.04)
        .add(arcT(cx, cy, w * 0.5, d * 0.5, 150, 210))
    )}${p.line(circT(cx, cy, Math.min(w, d) * 0.2))}`;
  },

  toaster: (p) => {
    // 多士炉：两条烤槽
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, d * 0.32))}${p.part(
      "dark",
      trace()
        .add(rectT(w * 0.14, d * 0.28, w * 0.72, d * 0.12, d * 0.06))
        .add(rectT(w * 0.14, d * 0.6, w * 0.72, d * 0.12, d * 0.06))
    )}`;
  },

  "rice-cooker": (p) => {
    // 电饭煲：锅盖内圈 + 提手 + 排汽孔
    const { w, d } = p;
    const cx = w / 2;
    const cy = d / 2;
    return svg`${p.body(elliT(cx, cy, w / 2, d / 2))}${p.edge(
      trace()
        .add(circT(cx, cy, Math.min(w, d) * 0.34))
        .m(w * 0.36, d * 0.2)
        .l(w * 0.64, d * 0.2)
    )}${p.dot(cx, cy, Math.min(w, d) * 0.07)}${p.dot(w * 0.72, d * 0.3, Math.min(w, d) * 0.035)}`;
  },

  "air-fryer": (p) => {
    // 空气炸锅：圆篮 + 前面的抽篮把手
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.16))}${p.edge(circT(w / 2, d * 0.42, Math.min(w, d) * 0.34))}${p.part(
      "dark",
      rectT(w * 0.36, d * 0.8, w * 0.28, d * 0.14, d * 0.07)
    )}`;
  },

  "water-dispenser": (p) => {
    // 饮水机：后侧的水桶 + 前面两个出水口
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.08))}${p.part(
      "glass",
      circT(w / 2, d * 0.4, Math.min(w, d) * 0.32)
    )}${p.edge(
      trace()
        .m(w * 0.36, d * 0.78)
        .l(w * 0.36, d * 0.9)
        .m(w * 0.64, d * 0.78)
        .l(w * 0.64, d * 0.9)
    )}`;
  },

  "wine-cabinet": (p) => {
    // 酒柜：高柜的叉 + 一格瓶位
    const { w, d } = p;
    return svg`${tallUnit(p)}${p.part("dark", dotsT(w / 2, d / 2, 3, 3, w * 0.22, d * 0.22, Math.min(w, d) * 0.035))}`;
  },

  "kitchen-cart": (p) => {
    // 餐车：台面内线 + 四只轮子
    const { w, d } = p;
    const i = Math.min(w, d) * 0.12;
    const wheels = trace();
    for (const [fx, fy] of [[0.08, 0.08], [0.92, 0.08], [0.08, 0.92], [0.92, 0.92]] as const) {
      wheels.add(circT(w * fx, d * fy, Math.min(w, d) * 0.05));
    }
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.06))}${p.line(rectT(i, i, w - i * 2, d - i * 2, Math.min(w, d) * 0.03))}${p.part(
      "dark",
      wheels
    )}`;
  },

  "dish-rack": (p) => {
    // 沥水架：一排盘子 + 筷子格
    const { w, d } = p;
    const plates = trace();
    for (const f of [0.14, 0.3, 0.46]) plates.add(elliT(w * f, d / 2, w * 0.065, d * 0.4));
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.05))}${p.edge(plates)}${p.line(
      gridT(w * 0.6, d * 0.12, w * 0.32, d * 0.76, 2, 3)
    )}`;
  }
};

const APPLIANCE: Record<string, SymbolDraw> = {
  "air-conditioner": (p) => wallUnit(p, true),

  vacuum: (p) => {
    // 扫地机器人：圆机身 + 内圈 + 边刷的三道弧
    const { w, d } = p;
    const cx = w / 2;
    const cy = d / 2;
    const r = Math.min(w, d) / 2;
    return svg`${p.body(elliT(cx, cy, w / 2, d / 2))}${p.part("dark", circT(cx, cy, r * 0.5))}${p.edge(
      trace()
        .add(arcT(cx, cy, r * 0.8, r * 0.8, 150, 230))
        .add(arcT(cx, cy, r * 0.8, r * 0.8, 270, 350))
        .add(arcT(cx, cy, r * 0.8, r * 0.8, 30, 110))
    )}`;
  },

  "vacuum-dock": (p) => {
    // 充电座：靠墙的底座 + 回充信号弧
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.12))}${p.edge(
      arcT(w / 2, d * 0.1, w * 0.3, d * 0.55, 10, 170)
    )}${p.dot(w / 2, d * 0.12, Math.min(w, d) * 0.05)}`;
  },

  purifier: (p) => {
    // 空气净化器：圆角方机身 + 顶部出风圈
    const { w, d } = p;
    const cx = w / 2;
    const cy = d / 2;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.2))}${p.edge(circT(cx, cy, Math.min(w, d) * 0.3))}${p.dot(
      cx,
      cy,
      Math.min(w, d) * 0.07
    )}`;
  },

  humidifier: (p) => {
    // 加湿器：圆机身 + 出雾口的波浪
    const { w, d } = p;
    const cx = w / 2;
    const cy = d / 2;
    const r = Math.min(w, d) / 2;
    return svg`${p.body(elliT(cx, cy, w / 2, d / 2))}${p.edge(circT(cx, cy + r * 0.25, r * 0.42))}${p.line(
      waveT(cx - r * 0.4, cy - r * 0.5, cx + r * 0.4, cy - r * 0.5, r * 0.16, 2)
    )}`;
  },

  dehumidifier: (p) => {
    // 除湿机：机身 + 水箱分缝 + 前面的进风百叶
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.1))}${p.line(
      trace()
        .m(0, d * 0.5)
        .l(w, d * 0.5)
    )}${p.edge(rulerT(true, d * 0.6, d * 0.94, d * 0.09, w * 0.12, w * 0.88))}`;
  },

  "water-purifier": (p) => {
    // 净水器：两支滤瓶 + 出水口
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.1))}${p.partCircle(
      "soft",
      w * 0.3,
      d * 0.34,
      Math.min(w, d) * 0.2
    )}${p.partCircle("soft", w * 0.7, d * 0.34, Math.min(w, d) * 0.2)}${p.edge(
      trace()
        .m(w * 0.5, d * 0.72)
        .l(w * 0.5, d * 0.9)
    )}`;
  },

  fan: (p) => fanBlades(p, "dark"),

  "tower-fan": (p) => {
    // 塔扇：细长的机身 + 两侧出风
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.42))}${p.line(
      rulerT(false, w * 0.3, w * 0.7, w * 0.12, d * 0.16, d * 0.84)
    )}${p.edge(
      trace()
        .add(arcT(w * 0.5, d * 0.5, w * 0.62, d * 0.3, -50, 50))
        .add(arcT(w * 0.5, d * 0.5, w * 0.62, d * 0.3, 130, 230))
    )}`;
  }
};

const CLIMATE: Record<string, SymbolDraw> = {
  "water-heater": (p) => {
    // 储水式电热水器：横放的圆筒（俯视为胶囊）+ 两根管口
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, d / 2))}${p.line(rectT(d * 0.16, d * 0.16, w - d * 0.32, d * 0.68, d * 0.34))}${p.part(
      "dark",
      trace()
        .add(circT(w * 0.36, d * 0.5, d * 0.07))
        .add(circT(w * 0.64, d * 0.5, d * 0.07))
    )}`;
  },

  boiler: (p) => {
    // 壁挂炉：机身 + 底部三根管 + 显示窗
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.08))}${p.edge(
      trace()
        .m(w * 0.3, d * 0.8)
        .l(w * 0.3, d)
        .m(w * 0.5, d * 0.8)
        .l(w * 0.5, d)
        .m(w * 0.7, d * 0.8)
        .l(w * 0.7, d)
    )}${p.part("dark", rectT(w * 0.3, d * 0.22, w * 0.4, d * 0.2, d * 0.04))}`;
  },

  radiator: (p) => drawWallStrip(p, 0.07),
  "towel-warmer": (p) => drawWallStrip(p, 0.09),

  "electric-heater": (p) => {
    // 踢脚线取暖器：长条机身 + 出风百叶
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, d * 0.28))}${p.line(
      trace()
        .m(w * 0.05, d * 0.56)
        .l(w * 0.95, d * 0.56)
        .add(rulerT(false, w * 0.08, w * 0.92, 0.05, d * 0.62, d * 0.84))
    )}`;
  },

  "oil-heater": (p) => {
    // 油汀：一排散热片 + 旋钮
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.08))}${p.line(
      trace()
        .add(rulerT(false, w * 0.16, w * 0.94, 0.05, 0, d))
        .add(rectT(w * 0.04, d * 0.3, w * 0.1, d * 0.4, d * 0.06))
    )}`;
  },

  "heat-pump": (p) => outdoorUnit(p),
  "ac-outdoor": (p) => outdoorUnit(p),

  ventilation: (p) => {
    // 新风 / 风管机：机身里的风管 + 气流箭头
    const { w, d } = p;
    const duct = trace()
      .m(w * 0.08, d * 0.32)
      .l(w * 0.92, d * 0.32)
      .m(w * 0.08, d * 0.68)
      .l(w * 0.92, d * 0.68);
    const flow = trace();
    for (const f of [0.3, 0.5, 0.7]) flow.m(w * (f - 0.05), d * 0.4).l(w * (f + 0.04), d * 0.5).l(w * (f - 0.05), d * 0.6);
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.08))}${p.line(duct)}${p.edge(flow)}`;
  },

  "exhaust-fan": (p) => {
    // 排气扇：方框 + 圆 + 三片叶
    const { w, d } = p;
    const cx = w / 2;
    const cy = d / 2;
    const r = Math.min(w, d) * 0.4;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.06))}${p.line(
      trace()
        .add(circT(cx, cy, r))
        .add(arcT(cx, cy, r * 0.7, r * 0.7, 0, 70))
        .add(arcT(cx, cy, r * 0.7, r * 0.7, 120, 190))
        .add(arcT(cx, cy, r * 0.7, r * 0.7, 240, 310))
    )}`;
  },

  "fan-coil": (p) => {
    // 风机盘管：机身 + 三道百叶 + 侧面的两根管
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.05))}${p.line(
      trace()
        .m(w * 0.1, d * 0.34)
        .l(w * 0.9, d * 0.34)
        .m(w * 0.1, d * 0.5)
        .l(w * 0.9, d * 0.5)
        .m(w * 0.1, d * 0.66)
        .l(w * 0.9, d * 0.66)
    )}${p.edge(
      trace()
        .m(0, d * 0.3)
        .l(w * 0.08, d * 0.3)
        .m(0, d * 0.7)
        .l(w * 0.08, d * 0.7)
    )}`;
  },

  "water-softener": (p) => {
    // 软水机：高机身里的树脂罐 + 盐箱 + 中心阀
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.1))}${p.line(
      trace()
        .add(circT(w / 2, d * 0.36, Math.min(w, d) * 0.4))
        .add(rectT(w * 0.14, d * 0.72, w * 0.72, d * 0.2, d * 0.03))
    )}${p.dot(w / 2, d * 0.36, Math.min(w, d) * 0.06)}`;
  },

  "buffer-tank": (p) => {
    // 缓冲水箱：罐体 + 内圈 + 周围三根管口
    const { w, d } = p;
    const cx = w / 2;
    const cy = d / 2;
    const r = Math.min(w, d) / 2;
    const taps = trace();
    for (const a of [0.2, 2.4, 4.4]) taps.add(circT(cx + Math.cos(a) * r * 0.74, cy + Math.sin(a) * r * 0.74, r * 0.08));
    return svg`${p.body(elliT(cx, cy, w / 2, d / 2))}${p.line(circT(cx, cy, r * 0.62))}${p.part("dark", taps)}`;
  }
};

/** 空调外机 / 热泵：一侧风扇网罩 + 另一侧百叶 + 底脚 */
function outdoorUnit(p: Pen): Renderable {
  const { w, d } = p;
  return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.06))}${p.part(
    "glass",
    circT(w * 0.3, d * 0.5, Math.min(w, d) * 0.36)
  )}${p.line(ringsT(w * 0.3, d * 0.5, w * 0.17, d * 0.42, 3))}${p.line(rulerT(false, w * 0.62, w * 0.94, 0.045, d * 0.14, d * 0.86))}`;
}

const ENERGY: Record<string, SymbolDraw> = {
  "solar-panel": (p) => {
    // 光伏板：电池片网格
    const { w, d } = p;
    const i = Math.min(w, d) * 0.05;
    return svg`${p.body(rectT(0, 0, w, d, 0))}${p.line(rectT(i, i, w - i * 2, d - i * 2))}${p.line(
      gridT(i, i, w - i * 2, d - i * 2, 4, 6)
    )}`;
  },

  inverter: (p) => {
    // 逆变器：显示窗 + 两颗指示灯 + 散热缝
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.08))}${p.line(
      trace()
        .add(rectT(w * 0.08, d * 0.3, w * 0.26, d * 0.4, d * 0.05))
        .add(rulerT(false, w * 0.48, w * 0.92, 0.028, d * 0.56, d * 0.84))
    )}${p.dot(w * 0.54, d * 0.26, d * 0.05)}${p.dot(w * 0.68, d * 0.26, d * 0.05)}`;
  },

  "home-battery": (p) => {
    // 户储电池：两节模组分缝 + 指示灯 + 接线端子
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.08))}${p.line(divT(false, 0, w, 0, d, 2))}${p.dot(
      w / 2,
      d * 0.2,
      d * 0.05
    )}${p.edge(
      trace()
        .m(w * 0.16, d * 0.8)
        .l(w * 0.16, d)
        .m(w * 0.84, d * 0.8)
        .l(w * 0.84, d)
    )}`;
  },

  wallbox: (p) => {
    // 充电桩：机身 + 绕到前面的充电枪线 + 枪座
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.16))}${p.edge(
      trace()
        .m(w, d * 0.3)
        .a(w * 0.42, d * 0.5, w * 0.2, d * 0.9, 1, 0)
        .l(w * 0.8, d * 0.9)
    )}${p.dot(w * 0.5, d * 0.42, Math.min(w, d) * 0.07)}`;
  },

  "energy-meter": (p) => {
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, Math.min(w, d) * 0.08))}${p.line(rectT(w * 0.1, d * 0.24, w * 0.5, d * 0.52, d * 0.06))}${p.dot(
      w * 0.8,
      d * 0.5,
      d * 0.08
    )}`;
  },

  "distribution-box": (p) => {
    // 配电箱：一排断路器 + 左侧总开关
    const { w, d } = p;
    return svg`${p.body(rectT(0, 0, w, d, 0))}${p.line(
      trace()
        .add(rectT(w * 0.06, d * 0.2, w * 0.2, d * 0.6, 0))
        .add(rulerT(false, w * 0.32, w * 0.96, 0.024, d * 0.2, d * 0.8))
    )}`;
  }
};

/** 厨房、家电、暖通与能源分组的符号表，交给 plan-2d.ts 合并。 */
export const KITCHEN_SYMBOLS: Record<string, SymbolDraw> = { ...KITCHEN, ...APPLIANCE, ...CLIMATE, ...ENERGY };
