/**
 * 室内家具的参数化"家族"建模。
 *
 * 目录扩到三百项后，不可能每项写一个 builder；但落到 genericModel
 * 又会让 3D 退化成一堆积木。折中方案是按"结构骨架"抽家族：
 * 桌子都是"台面 + 若干腿"，柜子都是"柜体 + 门缝"，家电都是"箱体 + 面板"，
 * 一个家族带两三个参数就能覆盖十几个品类，再靠目录的 finish 拉开材质。
 *
 * 坐标约定与 furniture-models.ts 一致：x 宽、z 深、y 高，原点在地面中心。
 */
import { CylinderGeometry, TorusGeometry, type BufferGeometry } from "three";
import { box, cyl, sph, type MaterialSlot, type ModelSize, type Part } from "./furniture-models";

/** 组一个零件的简写：建模函数里满屏 position/slot 字面量会把结构淹没。 */
const P = (geometry: BufferGeometry, x: number, y: number, z: number, slot: MaterialSlot = "body", extra?: Partial<Part>): Part => ({
  geometry,
  position: [x, y, z],
  slot,
  ...(extra ?? {})
});
/** 圆锥/圆台（伞面、灯罩、屋顶）：上底半径可调。 */
const cone = (rBottom: number, rTop: number, h: number, segments = 16): BufferGeometry =>
  new CylinderGeometry(rTop, rBottom, Math.max(0.005, h), segments);
/** 圆环（车轮/吊环/扶手圈）：默认水平放置，rotationX 后立起来。 */
const ring = (radius: number, tube: number, arc = Math.PI * 2): BufferGeometry =>
  new TorusGeometry(Math.max(0.005, radius), Math.max(0.003, tube), 8, 24, arc);
/** 竖直圆柱（沿 y）：几何本身是竖直的，横放要在零件上加 rotation。 */
const bar = (r: number, length: number, segments = 10): BufferGeometry => new CylinderGeometry(r, r, Math.max(0.01, length), segments);

/** 沿 x 横放的零件：几何是竖直圆柱，绕 z 转 90° 后横躺。 */
const alongX = (r: number, length: number, x: number, y: number, z: number, slot: MaterialSlot = "accent"): Part =>
  P(bar(r, length), x, y, z, slot, { rotationZ: Math.PI / 2 });
/** 沿 z 横放的零件。 */
const alongZ = (r: number, length: number, x: number, y: number, z: number, slot: MaterialSlot = "accent"): Part =>
  P(bar(r, length), x, y, z, slot, { rotationX: Math.PI / 2 });

// ─────────────────────────── 桌台家族 ───────────────────────────

/** 桌腿形态：四腿 / 双侧板 / 单柱底盘 / 通长侧板（吧台、玄关桌）。 */
export type TableLegs = 4 | 2 | "pedestal" | "panel";

export function tableFamily(
  { width, depth, height }: ModelSize,
  opts: { legs?: TableLegs; apron?: boolean; topThk?: number; round?: boolean; drawer?: boolean; lowerShelf?: boolean } = {}
): Part[] {
  const legs = opts.legs ?? 4;
  const topThk = opts.topThk ?? 0.04;
  const parts: Part[] = [];
  if (opts.round) parts.push(P(cyl(width / 2, topThk, 28), 0, height - topThk / 2, 0));
  else parts.push(P(box(width, topThk, depth), 0, height - topThk / 2, 0));
  const legH = height - topThk;
  const inset = 0.05;
  if (legs === 4) {
    const r = Math.min(0.025, width * 0.03);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      parts.push(P(cyl(r, legH), sx * (width / 2 - inset), legH / 2, sz * (depth / 2 - inset), "body"));
    }
  } else if (legs === 2) {
    for (const sx of [-1, 1]) parts.push(P(box(0.04, legH, depth - inset), sx * (width / 2 - 0.03), legH / 2, 0));
  } else if (legs === "pedestal") {
    parts.push(P(cyl(Math.min(0.06, width * 0.08), legH - 0.03), 0, (legH - 0.03) / 2 + 0.03, 0, "body"));
    parts.push(P(cyl(Math.min(width, depth) * 0.3, 0.03, 24), 0, 0.015, 0, "body"));
  } else {
    parts.push(P(box(width - inset * 2, legH, depth - inset), 0, legH / 2, 0));
  }
  if (opts.apron && legs === 4) {
    parts.push(P(box(width - inset * 2, 0.08, 0.02), 0, height - topThk - 0.05, depth / 2 - inset));
    parts.push(P(box(width - inset * 2, 0.08, 0.02), 0, height - topThk - 0.05, -depth / 2 + inset));
  }
  if (opts.drawer) parts.push(P(box(width * 0.4, 0.12, 0.012), 0, height - topThk - 0.08, depth / 2 - inset + 0.012, "accent"));
  if (opts.lowerShelf) parts.push(P(box(width - inset * 2, 0.02, depth - inset * 2), 0, 0.18, 0));
  return parts;
}

/** 圆桌：圆柱台面 + 单柱 + 底盘。 */
export const roundTable = (size: ModelSize): Part[] => tableFamily(size, { legs: "pedestal", round: true });

/** 餐桌椅组合：一张桌 + 四面各一把椅子——平面图上最好认的"餐厅"符号。 */
export function diningSetModel({ width, depth, height }: ModelSize): Part[] {
  const tw = width * 0.7;
  const td = depth * 0.5;
  const parts = tableFamily({ width: tw, depth: td, height }, { apron: true });
  const seatH = 0.45;
  const cw = Math.min(0.4, tw * 0.28);
  for (const sz of [-1, 1]) for (const sx of [-1, 1]) {
    const cx = sx * tw * 0.28;
    const cz = sz * (td / 2 + cw / 2 + 0.02);
    parts.push(P(box(cw, 0.04, cw), cx, seatH, cz, "soft"));
    for (const lx of [-1, 1]) for (const lz of [-1, 1]) {
      parts.push(P(cyl(0.012, seatH - 0.02), cx + lx * (cw / 2 - 0.02), (seatH - 0.02) / 2, cz + lz * (cw / 2 - 0.02)));
    }
    // 椅背：朝外侧立起
    parts.push(P(box(cw, 0.4, 0.03), cx, seatH + 0.22, cz + sz * (cw / 2 - 0.015), "soft"));
  }
  return parts;
}

/** 吧桌：小圆面 + 高柱 + 底盘。 */
export const barTable = (size: ModelSize): Part[] => tableFamily(size, { legs: "pedestal", round: true });

/** 工作台：桌 + 下层搁板 + 前挡板。 */
export function workbenchModel(size: ModelSize): Part[] {
  return [
    ...tableFamily(size, { lowerShelf: true }),
    P(box(size.width, size.height * 0.12, 0.03), 0, size.height - 0.06, -size.depth / 2 + 0.015, "accent")
  ];
}

// ─────────────────────────── 座椅家族 ───────────────────────────

/** 电动沙发：扶手椅骨架 + 更高的靠背 + 前伸脚踏。 */
export function reclinerModel({ width, depth, height }: ModelSize): Part[] {
  const seatH = height * 0.42;
  const armW = width * 0.16;
  const parts: Part[] = [
    P(box(width - armW * 2, 0.12, depth * 0.5), 0, seatH, depth * 0.1, "soft"),
    P(box(width - armW * 2, height - seatH, 0.16), 0, seatH + (height - seatH) / 2, -depth / 2 + 0.08, "soft"),
    P(box(armW, height * 0.6, depth), -(width / 2 - armW / 2), height * 0.3, 0),
    P(box(armW, height * 0.6, depth), width / 2 - armW / 2, height * 0.3, 0),
    // 脚踏：从座前缘伸出去的一块斜板
    P(box(width - armW * 2, 0.1, depth * 0.4), 0, seatH - 0.08, depth / 2 - depth * 0.12, "soft", { rotationX: -0.25 }),
    P(box(width, 0.08, depth), 0, 0.04, 0, "accent")
  ];
  return parts;
}

/** 贵妃榻：长座面 + 一端靠背。 */
export function chaiseModel({ width, depth, height }: ModelSize): Part[] {
  const seatH = height * 0.38;
  return [
    P(box(width, seatH, depth), 0, seatH / 2, 0, "soft"),
    P(box(width * 0.3, height - seatH, depth), -width / 2 + width * 0.15, seatH + (height - seatH) / 2, 0, "soft"),
    P(box(width * 0.2, 0.1, depth * 0.5), -width / 2 + width * 0.25, seatH + 0.05, 0, "soft")
  ];
}

/** 懒人沙发：压扁的球。 */
export function beanbagModel({ width, height }: ModelSize): Part[] {
  return [P(sph(width / 2, 16), 0, height * 0.42, 0, "soft"), P(cyl(width * 0.42, 0.04, 20), 0, 0.02, 0, "soft")];
}

/** 摇椅：椅 + 两根弧形摇板。 */
export function rockingChairModel({ width, depth, height }: ModelSize): Part[] {
  const seatH = height * 0.4;
  const parts: Part[] = [
    P(box(width * 0.8, 0.06, depth * 0.6), 0, seatH, 0, "soft"),
    P(box(width * 0.8, height - seatH, 0.05), 0, seatH + (height - seatH) / 2, -depth / 2 + 0.03, "soft"),
    P(box(0.05, height * 0.25, depth * 0.6), -width * 0.4, seatH + height * 0.12, 0),
    P(box(0.05, height * 0.25, depth * 0.6), width * 0.4, seatH + height * 0.12, 0)
  ];
  for (const sx of [-1, 1]) {
    parts.push(P(ring(depth * 0.55, 0.018, Math.PI * 0.6), sx * width * 0.4, depth * 0.5, 0, "body", { rotationY: Math.PI / 2, rotationZ: Math.PI * 0.2 }));
  }
  return parts;
}

/** 吧椅：高座面 + 四根高腿 + 脚踏环。 */
export function barStoolModel({ width, height }: ModelSize): Part[] {
  const r = width / 2;
  return [
    P(cyl(r, 0.06, 20), 0, height - 0.03, 0, "soft"),
    P(cyl(r * 0.9, 0.02, 20), 0, height - 0.07, 0, "body"),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => P(cyl(0.012, height - 0.08), sx * r * 0.7, (height - 0.08) / 2, sz * r * 0.7))),
    P(ring(r * 0.75, 0.012), 0, height * 0.3, 0, "accent")
  ];
}

/** 脚踏：软垫方块 + 短腿。 */
export function ottomanModel({ width, depth, height }: ModelSize): Part[] {
  const legH = height * 0.3;
  return [
    P(box(width, height - legH, depth), 0, legH + (height - legH) / 2, 0, "soft"),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => P(cyl(0.02, legH), sx * (width / 2 - 0.05), legH / 2, sz * (depth / 2 - 0.05))))
  ];
}

/** 办公椅：座 + 靠背 + 气压柱 + 五星脚。 */
export function officeChairModel({ width, height }: ModelSize): Part[] {
  const seatH = height * 0.42;
  const r = width / 2;
  const parts: Part[] = [
    P(box(width * 0.9, 0.08, width * 0.9), 0, seatH, 0, "soft"),
    P(box(width * 0.85, height - seatH - 0.05, 0.07), 0, seatH + (height - seatH) / 2 + 0.03, -r * 0.85, "soft"),
    P(cyl(0.03, seatH - 0.06), 0, (seatH - 0.06) / 2 + 0.06, 0, "metal"),
    P(cyl(0.05, 0.04), 0, 0.05, 0, "metal")
  ];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    parts.push(P(box(r * 0.9, 0.03, 0.04), Math.cos(a) * r * 0.45, 0.04, Math.sin(a) * r * 0.45, "metal", { rotationY: -a }));
    parts.push(P(sph(0.025, 8), Math.cos(a) * r * 0.9, 0.025, Math.sin(a) * r * 0.9, "accent"));
  }
  return parts;
}

// ─────────────────────────── 床具家族 ───────────────────────────

/** 榻榻米：矮地台 + 床垫。 */
export function tatamiModel({ width, depth, height }: ModelSize): Part[] {
  const baseH = height * 0.55;
  return [
    P(box(width, baseH, depth), 0, baseH / 2, 0),
    P(box(width * 0.92, height - baseH, depth * 0.92), 0, baseH + (height - baseH) / 2, 0, "soft"),
    P(box(width * 0.4, 0.08, depth * 0.3), -width * 0.25, height + 0.02, -depth * 0.3, "soft")
  ];
}

/** 床垫：一块软垫。 */
export const mattressModel = ({ width, depth, height }: ModelSize): Part[] => [
  P(box(width, height, depth), 0, height / 2, 0, "soft"),
  P(box(width * 0.42, height * 0.35, depth * 0.2), -width * 0.25, height * 1.1, -depth * 0.36, "body"),
  P(box(width * 0.42, height * 0.35, depth * 0.2), width * 0.25, height * 1.1, -depth * 0.36, "body")
];

// ─────────────────────────── 柜架家族 ───────────────────────────

/** 开放置物架：两侧板 + 若干层板，没有门——与封闭柜的区别就在这里。 */
export function shelfModel({ width, depth, height }: ModelSize, shelves = 4): Part[] {
  const parts: Part[] = [
    P(box(0.03, height, depth), -width / 2 + 0.015, height / 2, 0),
    P(box(0.03, height, depth), width / 2 - 0.015, height / 2, 0)
  ];
  for (let i = 0; i < shelves; i++) {
    const y = (height / (shelves - 1)) * i;
    parts.push(P(box(width - 0.06, 0.025, depth), 0, Math.max(0.0125, y), 0));
  }
  return parts;
}

/** 壁挂搁板：一块板 + 两个三角托架（用小方块近似）。 */
export function wallShelfModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, Math.max(0.03, height * 0.5), depth), 0, height * 0.75, 0),
    P(box(0.03, height, depth * 0.8), -width / 2 + 0.05, height * 0.5, -depth * 0.1, "accent"),
    P(box(0.03, height, depth * 0.8), width / 2 - 0.05, height * 0.5, -depth * 0.1, "accent")
  ];
}

/** 抽屉柜：柜体 + 三层抽屉面板（面板比柜体凸出 1cm，缝就自然出来了）。 */
export function drawerUnitModel({ width, depth, height }: ModelSize, drawers = 3): Part[] {
  const parts: Part[] = [P(box(width, height, depth), 0, height / 2, 0)];
  const dh = (height - 0.06) / drawers;
  for (let i = 0; i < drawers; i++) {
    const y = 0.03 + dh * i + dh / 2;
    parts.push(P(box(width - 0.04, dh - 0.015, 0.012), 0, y, depth / 2 + 0.004));
    parts.push(P(box(width * 0.3, 0.012, 0.012), 0, y, depth / 2 + 0.014, "accent"));
  }
  return parts;
}

/** 玻璃门展示柜：柜体 + 两块玻璃门 + 中立板。 */
export function displayCabinetModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [
    P(box(width, 0.1, depth), 0, 0.05, 0),
    P(box(width, 0.08, depth), 0, height - 0.04, 0),
    P(box(0.03, height, depth), -width / 2 + 0.015, height / 2, 0),
    P(box(0.03, height, depth), width / 2 - 0.015, height / 2, 0),
    P(box(width - 0.06, 0.025, depth), 0, height * 0.5, 0),
    // 玻璃门：两块，贴在正面
    P(box(width / 2 - 0.04, height - 0.22, 0.01), -width / 4, height / 2, depth / 2 - 0.005, "glass"),
    P(box(width / 2 - 0.04, height - 0.22, 0.01), width / 4, height / 2, depth / 2 - 0.005, "glass")
  ];
  return parts;
}

/** 带搁板的换鞋凳：座面 + 下层板 + 两侧板。 */
export function shoeBenchModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, 0.05, depth), 0, height - 0.025, 0, "soft"),
    P(box(width, 0.03, depth), 0, height * 0.45, 0),
    P(box(0.03, height, depth), -width / 2 + 0.015, height / 2, 0),
    P(box(0.03, height, depth), width / 2 - 0.015, height / 2, 0)
  ];
}

/** 衣帽架：立杆 + 顶盘挂钩 + 三脚底座。 */
export function coatRackModel({ width, height }: ModelSize): Part[] {
  const parts: Part[] = [P(cyl(0.018, height), 0, height / 2, 0), P(cyl(width * 0.45, 0.015, 20), 0, height - 0.02, 0, "accent")];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    parts.push(P(sph(0.02, 8), Math.cos(a) * width * 0.42, height - 0.02, Math.sin(a) * width * 0.42, "accent"));
    parts.push(
      P(cyl(0.012, 0.3), Math.cos(a) * width * 0.3, 0.12, Math.sin(a) * width * 0.3, "body", { rotationX: Math.sin(a) * 0.9, rotationZ: -Math.cos(a) * 0.9 })
    );
  }
  return parts;
}

/** 带盖收纳箱：箱体 + 盖沿。 */
export function storageBoxModel({ width, depth, height }: ModelSize, slot: MaterialSlot = "body"): Part[] {
  return [
    P(box(width, height * 0.85, depth), 0, height * 0.425, 0, slot),
    P(box(width + 0.01, height * 0.15, depth + 0.01), 0, height * 0.925, 0, slot),
    P(box(width * 0.3, 0.01, 0.012), 0, height * 0.5, depth / 2 + 0.006, "accent")
  ];
}

// ─────────────────────────── 视听家族 ───────────────────────────

/** 回音壁：细长箱体 + 正面深色网罩。 */
export function soundbarModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, height, depth), 0, height / 2, 0),
    P(box(width * 0.96, height * 0.7, 0.008), 0, height / 2, depth / 2 + 0.002, "glass")
  ];
}

/** 落地音箱：高箱 + 两三个扬声器单元。 */
export function speakerTowerModel({ width, depth, height }: ModelSize): Part[] {
  const r = Math.min(width, height * 0.22) * 0.32;
  return [
    P(box(width, height, depth), 0, height / 2, 0),
    alongX(r, 0.01, 0, height * 0.72, depth / 2 + 0.004, "accent"),
    P(cyl(r * 0.6, 0.01), 0, height * 0.45, depth / 2 + 0.004, "accent", { rotationX: Math.PI / 2 }),
    P(cyl(r, 0.01), 0, height * 0.22, depth / 2 + 0.004, "glass", { rotationX: Math.PI / 2 })
  ];
}

/** 低音炮：立方体 + 大单元。 */
export function subwooferModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, height, depth), 0, height / 2, 0),
    P(cyl(width * 0.3, 0.012, 20), 0, height / 2, depth / 2 + 0.004, "glass", { rotationX: Math.PI / 2 })
  ];
}

/** 功放：扁平箱 + 显示窗 + 两个旋钮。 */
export function receiverModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, height, depth), 0, height / 2, 0),
    P(box(width * 0.3, height * 0.4, 0.008), width * 0.1, height / 2, depth / 2 + 0.002, "glass"),
    P(cyl(height * 0.3, 0.012, 16), -width * 0.36, height / 2, depth / 2 + 0.004, "accent", { rotationX: Math.PI / 2 }),
    P(cyl(height * 0.18, 0.012, 16), -width * 0.2, height / 2, depth / 2 + 0.004, "accent", { rotationX: Math.PI / 2 })
  ];
}

/** 唱机：底座 + 唱盘 + 唱臂。 */
export function turntableModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, height * 0.7, depth), 0, height * 0.35, 0),
    P(cyl(width * 0.32, 0.012, 24), -width * 0.08, height * 0.7 + 0.006, 0, "glass"),
    P(cyl(width * 0.04, 0.03, 12), -width * 0.08, height * 0.7 + 0.02, 0, "accent"),
    P(box(width * 0.4, 0.01, 0.015), width * 0.28, height * 0.76, -depth * 0.2, "accent", { rotationY: 0.5 })
  ];
}

/** 游戏机：超薄箱体 + 前面板缝隙。 */
export function gameConsoleModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, height, depth), 0, height / 2, 0),
    P(box(width * 0.5, height * 0.4, 0.006), 0, height / 2, depth / 2 + 0.002, "glass")
  ];
}

/** 投影幕：顶盒 + 白色幕布（从盒底垂到底）。 */
export function projectorScreenModel({ width, depth, height }: ModelSize): Part[] {
  const caseH = Math.min(0.08, height * 0.12);
  return [
    P(box(width, caseH, depth), 0, height - caseH / 2, 0, "accent"),
    P(box(width * 0.96, height - caseH - 0.02, 0.006), 0, (height - caseH) / 2, 0, "soft"),
    P(box(width * 0.96, 0.02, 0.012), 0, 0.01, 0, "accent")
  ];
}

// ─────────────────────────── 厨房家族 ───────────────────────────

/** 厨房水槽：台面 + 下嵌盆 + 龙头。 */
export function kitchenSinkModel({ width, depth, height }: ModelSize): Part[] {
  const topThk = 0.04;
  const bw = width * 0.6;
  const bd = depth * 0.55;
  return [
    P(box(width, topThk, depth), 0, height - topThk / 2, 0),
    P(box(width, height - topThk, depth * 0.9), 0, (height - topThk) / 2, -depth * 0.05),
    // 盆：四壁 + 底，中间凹下去
    P(box(bw, 0.01, bd), 0, height - topThk - 0.18, 0, "accent"),
    P(box(bw, 0.18, 0.01), 0, height - topThk - 0.09, bd / 2, "accent"),
    P(box(bw, 0.18, 0.01), 0, height - topThk - 0.09, -bd / 2, "accent"),
    P(box(0.01, 0.18, bd), bw / 2, height - topThk - 0.09, 0, "accent"),
    P(box(0.01, 0.18, bd), -bw / 2, height - topThk - 0.09, 0, "accent"),
    // 龙头：立柱 + 弯头
    P(cyl(0.012, 0.25, 10), -width * 0.3, height + 0.125, -depth * 0.3, "accent"),
    alongZ(0.01, 0.16, -width * 0.3, height + 0.25, -depth * 0.3 + 0.08, "accent")
  ];
}

/** 冷柜：宽矮箱 + 顶盖缝。 */
export function chestFreezerModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, height * 0.82, depth), 0, height * 0.41, 0),
    P(box(width, height * 0.18, depth), 0, height * 0.91, 0),
    P(box(width * 0.3, 0.02, 0.03), 0, height * 0.84, depth / 2 - 0.02, "accent")
  ];
}

/** 烤箱：箱体 + 玻璃门 + 横把手 + 控制条。 */
export function ovenModel({ width, depth, height }: ModelSize): Part[] {
  const panelH = height * 0.18;
  return [
    P(box(width, height, depth), 0, height / 2, 0),
    P(box(width * 0.9, height - panelH - 0.08, 0.01), 0, (height - panelH) / 2, depth / 2 + 0.003, "glass"),
    alongX(0.012, width * 0.8, 0, height - panelH - 0.05, depth / 2 + 0.03, "accent"),
    P(box(width * 0.9, panelH * 0.5, 0.006), 0, height - panelH / 2, depth / 2 + 0.002, "glass"),
    P(cyl(0.015, 0.012, 12), -width * 0.3, height - panelH / 2, depth / 2 + 0.006, "accent", { rotationX: Math.PI / 2 })
  ];
}

/** 咖啡机：主机 + 咖啡壶圆柱。 */
export function coffeeMachineModel({ width, depth, height }: ModelSize): Part[] {
  const headH = height * 0.35;
  return [
    P(box(width, height, depth * 0.4), 0, height / 2, -depth * 0.3),
    P(box(width, headH, depth), 0, height - headH / 2, 0),
    P(box(width * 0.5, height * 0.3, depth * 0.5), 0, 0.0, 0, "accent"),
    P(cyl(width * 0.28, height * 0.5, 16), 0, height * 0.3, depth * 0.1, "glass"),
    P(box(width * 0.4, 0.02, 0.02), 0, height * 0.62, depth * 0.3, "accent")
  ];
}

/** 电水壶：圆身 + 壶嘴 + 把手。 */
export function kettleModel({ width, height }: ModelSize): Part[] {
  const r = width / 2;
  return [
    P(cyl(r, height * 0.8, 18), 0, height * 0.4, 0, "metal"),
    P(cone(r * 0.6, r * 0.3, height * 0.2), 0, height * 0.9, 0, "accent"),
    P(bar(0.012, r * 0.9), r * 0.55, height * 0.6, 0, "accent", { rotationZ: Math.PI / 2 + 0.6 }),
    P(ring(r * 0.7, 0.012, Math.PI), 0, height * 0.5, 0, "accent", { rotationY: Math.PI / 2, rotationZ: -Math.PI / 2 })
  ];
}

/** 烤面包机：箱体 + 顶面两条槽。 */
export function toasterModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, height, depth), 0, height / 2, 0, "metal"),
    P(box(width * 0.7, 0.012, depth * 0.18), 0, height + 0.002, -depth * 0.2, "glass"),
    P(box(width * 0.7, 0.012, depth * 0.18), 0, height + 0.002, depth * 0.2, "glass"),
    P(cyl(0.012, 0.01, 10), width / 2 + 0.004, height * 0.5, 0, "accent", { rotationZ: Math.PI / 2 })
  ];
}

/** 电饭煲：圆身 + 穹顶盖 + 顶钮。 */
export function riceCookerModel({ width, depth, height }: ModelSize): Part[] {
  const r = width / 2;
  return [
    P(cyl(r, height * 0.7, 20), 0, height * 0.35, 0),
    P(sph(r * 0.98, 20), 0, height * 0.68, 0, "body"),
    P(cyl(r * 0.25, 0.02, 12), 0, height + 0.005, 0, "accent"),
    P(box(0.03, 0.03, depth * 0.4), -r - 0.01, height * 0.45, 0, "accent"),
    P(box(0.03, 0.03, depth * 0.4), r + 0.01, height * 0.45, 0, "accent")
  ];
}

/** 空气炸锅：箱体 + 抽拉炸篮 + 旋钮。 */
export function airFryerModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, height, depth), 0, height / 2, 0, "body"),
    P(box(width * 0.86, height * 0.5, 0.012), 0, height * 0.32, depth / 2 + 0.004, "glass"),
    alongX(0.01, width * 0.5, 0, height * 0.58, depth / 2 + 0.02, "accent"),
    P(cyl(height * 0.12, 0.012, 14), 0, height * 0.82, depth / 2 + 0.004, "accent", { rotationX: Math.PI / 2 })
  ];
}

/** 饮水机：立柜 + 两个出水口 + 顶置水桶。 */
export function waterDispenserModel({ width, height }: ModelSize): Part[] {
  const r = width / 2;
  return [
    P(box(width, height * 0.78, width), 0, height * 0.39, 0),
    P(box(width * 0.8, height * 0.18, 0.02), 0, height * 0.68, r - 0.005, "glass"),
    P(box(0.02, 0.04, 0.03), -width * 0.18, height * 0.6, r + 0.01, "accent"),
    P(box(0.02, 0.04, 0.03), width * 0.18, height * 0.6, r + 0.01, "accent"),
    P(cyl(r * 0.75, height * 0.22, 18), 0, height * 0.89, 0, "glass")
  ];
}

/** 餐车：桌 + 四个轮子 + 推手。 */
export function kitchenCartModel(size: ModelSize): Part[] {
  const parts = tableFamily(size, { lowerShelf: true });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    parts.push(P(sph(0.03, 8), sx * (size.width / 2 - 0.05), 0.03, sz * (size.depth / 2 - 0.05), "accent"));
  }
  parts.push(alongX(0.01, size.width * 0.7, 0, size.height + 0.08, -size.depth / 2 + 0.04, "accent"));
  return parts;
}

/** 碗碟架：托盘 + 一排立着的小碟。 */
export function dishRackModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [P(box(width, 0.015, depth), 0, 0.0075, 0, "metal")];
  const n = Math.max(3, Math.floor(width / 0.06));
  for (let i = 0; i < n; i++) {
    parts.push(P(cyl(depth * 0.35, 0.008, 12), -width / 2 + 0.04 + i * ((width - 0.08) / (n - 1)), height * 0.5, 0, "glass", { rotationX: Math.PI / 2 }));
  }
  return parts;
}

/** 吧台：高柜体 + 外伸台面 + 脚踏杆。 */
export function barCounterModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, height - 0.04, depth * 0.8), 0, (height - 0.04) / 2, -depth * 0.1),
    P(box(width, 0.04, depth), 0, height - 0.02, 0),
    ...[-0.35, 0.35].map((f) => alongX(0.012, width * 0.9, 0, height * 0.2, depth / 2 - 0.06, "accent")),
    ...[-1, 1].map((sx) => P(cyl(0.012, height * 0.18), sx * width * 0.42, height * 0.11, depth / 2 - 0.06, "accent"))
  ];
}

// ─────────────────────────── 家电家族 ───────────────────────────

/** 扫地机基站：塔身 + 底座托盘 + 小屏。 */
export function vacuumDockModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, height * 0.85, depth * 0.5), 0, height * 0.425 + 0.02, -depth * 0.25, "body"),
    P(box(width * 0.8, height * 0.1, 0.01), 0, height * 0.8, -depth * 0.25 + depth * 0.25 + 0.005, "glass"),
    P(box(width, 0.02, depth), 0, 0.01, depth * 0.1, "accent")
  ];
}

/** 塔扇：细高圆柱 + 底盘 + 顶部出风缝。 */
export function towerFanModel({ width, height }: ModelSize): Part[] {
  return [
    P(cyl(width / 2, 0.02, 20), 0, 0.01, 0, "accent"),
    P(box(width * 0.55, height - 0.04, width * 0.55), 0, (height - 0.04) / 2 + 0.02, 0, "body"),
    P(box(width * 0.2, height * 0.7, 0.006), 0, height * 0.5, width * 0.275 + 0.003, "glass")
  ];
}

/** 手持/杆式吸尘器：充电底座 + 立杆 + 集尘杯。 */
export function stickVacuumModel({ width, height }: ModelSize): Part[] {
  return [
    P(box(width, 0.03, width), 0, 0.015, 0, "accent"),
    P(cyl(0.012, height * 0.75), 0, height * 0.375 + 0.03, -width * 0.2, "metal"),
    P(cyl(width * 0.22, height * 0.3, 14), 0, height * 0.72, -width * 0.2, "body"),
    P(box(width * 0.4, 0.03, width * 0.5), 0, 0.02, width * 0.1, "accent")
  ];
}

/** 壁挂/台面净水器：箱体 + 前面板指示灯。 */
export function purifierBoxModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, height, depth), 0, height / 2, 0, "body"),
    P(box(width * 0.5, 0.01, 0.006), 0, height * 0.85, depth / 2 + 0.002, "glass"),
    P(cyl(0.012, 0.01, 10), width * 0.25, height * 0.15, depth / 2 + 0.004, "accent", { rotationX: Math.PI / 2 })
  ];
}

// ─────────────────────────── 卫浴家族 ───────────────────────────

/** 小便斗：壁挂式，上宽下收的碗体 + 冲水按钮。 */
export function urinalModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, height * 0.55, depth * 0.8), 0, height * 0.72, -depth * 0.1, "body"),
    P(cone(depth * 0.4, width * 0.45, height * 0.45), 0, height * 0.22, -depth * 0.05, "body"),
    P(cyl(0.015, 0.01, 10), 0, height + 0.005, -depth * 0.3, "accent")
  ];
}

/** 镜柜：柜体 + 正面镜子 + 底部置物架。 */
export function mirrorCabinetModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, height, depth * 0.8), 0, height / 2, -depth * 0.1),
    P(box(width * 0.96, height * 0.92, 0.008), 0, height / 2, depth * 0.3 + 0.004, "glass"),
    P(box(width, 0.015, depth * 0.4), 0, 0.008, depth * 0.2, "accent")
  ];
}

/** 毛巾架：两托架 + 横杆。 */
export function towelRackModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(0.03, height, depth), -width / 2 + 0.015, height / 2, -depth * 0.3, "accent"),
    P(box(0.03, height, depth), width / 2 - 0.015, height / 2, -depth * 0.3, "accent"),
    alongX(0.01, width - 0.03, 0, height * 0.5, depth * 0.2, "metal")
  ];
}

/** 电热毛巾架：两立杆 + 五横杆（梯子形）。 */
export function towelWarmerModel({ width, height }: ModelSize): Part[] {
  const parts: Part[] = [
    P(cyl(0.012, height), -width / 2 + 0.012, height / 2, 0, "metal"),
    P(cyl(0.012, height), width / 2 - 0.012, height / 2, 0, "metal")
  ];
  for (let i = 0; i < 5; i++) parts.push(alongX(0.01, width - 0.03, 0, height * (0.15 + i * 0.175), 0, "metal"));
  return parts;
}

/** 体重秤：薄玻璃面 + 底座。 */
export const scaleModel = ({ width, depth, height }: ModelSize): Part[] => [
  P(box(width, height * 0.6, depth), 0, height * 0.3, 0, "accent"),
  P(box(width * 0.92, height * 0.4, depth * 0.92), 0, height * 0.8, 0, "glass")
];

/** 浴霸：吸顶方箱 + 两盏灯 + 出风格栅。 */
export function bathroomHeaterModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [P(box(width, height, depth), 0, height / 2, 0, "body")];
  for (const sx of [-1, 1]) parts.push(P(cyl(width * 0.14, 0.01, 14), sx * width * 0.26, -0.004, 0, "glass"));
  parts.push(P(box(width * 0.3, 0.01, depth * 0.6), 0, -0.004, 0, "accent"));
  return parts;
}

// ─────────────────────────── 办公家族 ───────────────────────────

/** 显示器：屏幕面板 + 立柱 + 底盘。 */
export function monitorModel({ width, depth, height }: ModelSize): Part[] {
  const bezel = Math.min(0.02, height * 0.06);
  return [
    P(box(width, height * 0.78, 0.02), 0, height * 0.61, 0, "body"),
    P(box(width - bezel * 2, height * 0.78 - bezel * 2, 0.008), 0, height * 0.61, 0.014, "glass"),
    P(box(0.04, height * 0.22, 0.03), 0, height * 0.11, -0.01, "accent"),
    P(cyl(depth * 0.5, 0.012, 20), 0, 0.006, 0, "accent")
  ];
}

/** 笔记本：底板 + 掀开的屏。 */
export function laptopModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, 0.012, depth), 0, 0.006, 0, "metal"),
    P(box(width, depth * 0.65, 0.008), 0, depth * 0.3, -depth / 2 + 0.004, "glass", { rotationX: -0.25 }),
    P(box(width * 0.85, 0.004, depth * 0.5), 0, 0.013, 0.02, "glass")
  ];
}

/** 电脑主机：立箱 + 前面板灯条。 */
export function computerTowerModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, height, depth), 0, height / 2, 0, "body"),
    P(box(0.006, height * 0.7, depth * 0.8), -width / 2 - 0.002, height / 2, 0, "glass"),
    P(box(0.004, height * 0.5, 0.012), -width / 2 - 0.004, height / 2, depth * 0.3, "accent")
  ];
}

/** 打印机：箱体 + 出纸托盘 + 顶部扫描缝。 */
export function printerModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, height * 0.8, depth), 0, height * 0.4, 0, "body"),
    P(box(width * 0.9, 0.02, depth * 0.5), 0, height * 0.5, depth * 0.3, "accent"),
    P(box(width * 0.96, height * 0.2, depth * 0.96), 0, height * 0.9, 0, "body"),
    P(box(width * 0.4, 0.008, 0.004), 0, height * 0.82, depth / 2 + 0.002, "glass")
  ];
}

/** 碎纸机：纸篓 + 顶部机头 + 进纸口。 */
export function shredderModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width * 0.9, height * 0.7, depth * 0.9), 0, height * 0.35, 0, "body"),
    P(box(width, height * 0.3, depth), 0, height * 0.85, 0, "body"),
    P(box(width * 0.7, 0.01, 0.03), 0, height + 0.002, 0, "glass")
  ];
}

/** 白板：白面板 + 托盘（壁挂）。 */
export function whiteboardModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, height, 0.02), 0, height / 2, 0, "soft"),
    P(box(width, 0.02, depth * 0.6), 0, 0.01, depth * 0.2, "accent"),
    P(box(width * 0.9, 0.015, depth * 0.3), 0, 0.035, depth * 0.25, "accent")
  ];
}

// ─────────────────────────── 装饰家族 ───────────────────────────

/** 照片墙：三四个大小不一的相框错落排布。 */
export function photoWallModel({ width, depth, height }: ModelSize): Part[] {
  const fw = width * 0.3;
  const fh = height * 0.4;
  return [
    P(box(fw, fh, 0.02), -width * 0.32, height * 0.68, 0, "body"),
    P(box(fw * 0.8, fh * 0.8, 0.008), -width * 0.32, height * 0.68, 0.012, "soft"),
    P(box(fw, fh, 0.02), width * 0.05, height * 0.72, 0, "body"),
    P(box(fw * 0.8, fh * 0.8, 0.008), width * 0.05, height * 0.72, 0.012, "soft"),
    P(box(fw * 1.2, fh, 0.02), -width * 0.12, height * 0.26, 0, "body"),
    P(box(fw * 1.0, fh * 0.8, 0.008), -width * 0.12, height * 0.26, 0.012, "soft"),
    P(box(fw * 0.7, fh * 0.7, 0.02), width * 0.33, height * 0.25, 0, "body"),
    P(box(fw * 0.55, fh * 0.55, 0.008), width * 0.33, height * 0.25, 0.012, "soft")
  ];
}

/** 挂毯：垂下来的软布 + 顶部挂杆。 */
export function tapestryModel({ width, depth, height }: ModelSize): Part[] {
  return [
    alongX(0.012, width * 1.02, 0, height - 0.01, 0, "metal"),
    P(box(width, height - 0.03, 0.012), 0, (height - 0.03) / 2, 0, "soft")
  ];
}

/** 摆件：底座 + 一个几何体（球/柱/锥三选一按宽度比例）。 */
export function sculptureModel({ width, height }: ModelSize): Part[] {
  const r = width / 2;
  return [
    P(box(width, height * 0.12, width), 0, height * 0.06, 0, "accent"),
    P(sph(r * 0.75, 16), 0, height * 0.55, 0, "soft"),
    P(cyl(r * 0.3, height * 0.3, 12), 0, height * 0.27, 0, "soft")
  ];
}

/** 蜡烛：柱身 + 烛芯。 */
export function candleModel({ width, height }: ModelSize): Part[] {
  return [P(cyl(width / 2, height * 0.9, 14), 0, height * 0.45, 0, "soft"), P(cyl(0.004, height * 0.1, 6), 0, height * 0.95, 0, "accent")];
}

/** 香薰机：圆身 + 顶部出雾口。 */
export function diffuserModel({ width, height }: ModelSize): Part[] {
  return [P(cyl(width / 2, height * 0.85, 16), 0, height * 0.425, 0, "body"), P(cyl(width * 0.15, height * 0.15, 10), 0, height * 0.925, 0, "accent")];
}

/** 装饰碗：扁圆盘。 */
export const bowlModel = ({ width, height }: ModelSize): Part[] => [
  P(cone(width / 2, width * 0.4, height, 20), 0, height / 2, 0, "body"),
  P(cone(width * 0.36, width * 0.3, height * 0.5, 20), 0, height * 0.55, 0, "accent")
];

/** 桌面相框：后仰的薄板 + 底座。 */
export function photoFrameModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, 0.015, depth * 0.5), 0, 0.0075, 0, "accent"),
    P(box(width, height * 0.9, 0.01), 0, height * 0.5, -depth * 0.1, "body", { rotationX: 0.2 }),
    P(box(width * 0.8, height * 0.72, 0.006), 0, height * 0.5, -depth * 0.1 + 0.007, "soft", { rotationX: 0.2 })
  ];
}

/** 书堆：三本错开叠放的书。 */
export function bookStackModel({ width, depth, height }: ModelSize): Part[] {
  const bh = height / 3;
  return [
    P(box(width, bh * 0.9, depth), 0, bh * 0.45, 0, "soft", { rotationY: 0.08 }),
    P(box(width * 0.9, bh * 0.9, depth * 0.9), 0.01, bh * 1.35, 0, "accent", { rotationY: -0.12 }),
    P(box(width * 0.8, bh * 0.9, depth * 0.8), -0.01, bh * 2.25, 0, "soft", { rotationY: 0.05 })
  ];
}

/** 靠垫：圆角小方块，斜靠。 */
export function cushionModel({ width, depth, height }: ModelSize): Part[] {
  // 一对靠垫：一正一略斜，再加一粒扣让软包读得出来
  return [
    P(box(width, height, depth), -width * 0.22, height / 2 * 0.95, -depth * 0.2, "soft", { rotationX: 0.3 }),
    P(box(width * 0.9, height * 0.9, depth * 0.9), width * 0.26, height * 0.45, depth * 0.15, "soft", { rotationZ: 0.2 }),
    P(cyl(width * 0.06, 0.012, 10), -width * 0.22, height * 0.5 + 0.006, -depth * 0.2 + depth * 0.35, "accent", { rotationX: Math.PI / 2 + 0.3 })
  ];
}

// ─────────────────────────── 家务家族 ───────────────────────────

/** 洗衣篮：圆筒 + 口沿（开口用一圈略大的环暗示）。 */
export function laundryBasketModel({ width, height }: ModelSize): Part[] {
  const r = width / 2;
  return [P(cyl(r, height, 18), 0, height / 2, 0, "soft"), P(ring(r, 0.015), 0, height - 0.01, 0, "accent")];
}

/** 挂衣架/晾衣架：两侧 A 腿 + 顶横杆 + 若干衣架。 */
export function clothesRackModel({ width, depth, height }: ModelSize, hangers = 5): Part[] {
  const parts: Part[] = [
    P(bar(0.014, width), 0, height - 0.02, 0, "metal", { rotationZ: Math.PI / 2 }),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => P(cyl(0.012, height - 0.04), sx * (width / 2 - 0.03), (height - 0.04) / 2, sz * (depth / 2 - 0.03), "metal")))
  ];
  for (let i = 0; i < hangers; i++) {
    const x = -width / 2 + 0.15 + (i / Math.max(1, hangers - 1)) * (width - 0.3);
    parts.push(P(box(0.03, 0.3, depth * 0.5), x, height - 0.25, 0, "soft"));
    parts.push(P(cyl(0.004, 0.1, 6), x, height - 0.07, 0, "accent"));
  }
  return parts;
}

/** 熨衣板：窄长圆头台面 + X 形腿。 */
export function ironingBoardModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, 0.03, depth), 0, height - 0.015, 0, "soft"),
    P(cyl(0.012, height * 0.98), -width * 0.25, height / 2 - 0.01, 0, "metal", { rotationZ: 0.55 }),
    P(cyl(0.012, height * 0.98), width * 0.25, height / 2 - 0.01, 0, "metal", { rotationZ: -0.55 }),
    P(cyl(0.012, height * 0.98), -width * 0.25, height / 2 - 0.01, 0, "metal", { rotationZ: 0.55 }),
    P(cyl(0.012, height * 0.98), width * 0.25, height / 2 - 0.01, 0, "metal", { rotationZ: -0.55 })
  ];
}

/** 垃圾桶：圆筒 + 盖沿 + 踏板。 */
export function trashBinModel({ width, height }: ModelSize): Part[] {
  const r = width / 2;
  return [
    P(cyl(r, height * 0.9, 18), 0, height * 0.45, 0, "metal"),
    P(cone(r * 1.02, r * 0.9, height * 0.1), 0, height * 0.95, 0, "accent"),
    P(box(width * 0.5, 0.015, 0.06), 0, 0.01, r * 0.8, "accent")
  ];
}

/** 分类垃圾桶：两格箱体 + 两块盖板。 */
export function recycleBinModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, height * 0.9, depth), 0, height * 0.45, 0, "body"),
    P(box(width / 2 - 0.01, 0.02, depth), -width / 4, height * 0.95, -0.02, "accent", { rotationX: 0.15 }),
    P(box(width / 2 - 0.01, 0.02, depth), width / 4, height * 0.95, -0.02, "accent", { rotationX: 0.15 })
  ];
}

/** 扫把/拖把：长杆 + 头部。 */
export function broomModel({ width, height }: ModelSize, mop: boolean): Part[] {
  return mop
    ? [P(cyl(0.012, height * 0.85), 0, height * 0.575, 0, "metal"), P(cyl(width * 0.45, height * 0.15, 12), 0, height * 0.075, 0, "soft")]
    : [
        P(cyl(0.012, height * 0.8), 0, height * 0.6, 0, "metal"),
        P(box(width, height * 0.2, 0.06), 0, height * 0.1, 0, "soft"),
        P(box(width * 0.9, height * 0.02, 0.05), 0, height * 0.01, 0, "accent")
      ];
}

/** 缝纫机：底板 + 立臂 + 机头。 */
export function sewingMachineModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, height * 0.15, depth), 0, height * 0.075, 0, "body"),
    P(box(width * 0.2, height * 0.85, depth * 0.8), -width * 0.38, height * 0.5, 0, "body"),
    P(box(width * 0.55, height * 0.3, depth * 0.8), width * 0.02, height * 0.78, 0, "body"),
    P(cyl(0.02, 0.012, 12), -width * 0.38, height * 0.5, depth * 0.42, "accent", { rotationX: Math.PI / 2 })
  ];
}

/** 人字梯（收拢状态）：两根略张开的梯身 + 横档。 */
export function stepLadderModel({ width, height }: ModelSize): Part[] {
  const parts: Part[] = [];
  for (const sz of [-1, 1]) {
    parts.push(P(cyl(0.015, height), 0, height / 2, sz * 0.05, "metal", { rotationX: sz * 0.08 }));
  }
  for (let i = 1; i <= 4; i++) parts.push(alongZ(0.01, 0.1 + i * 0.012, 0, height * (i / 5), 0.05 - i * 0.008, "metal"));
  parts.push(P(box(width * 0.9, 0.02, 0.12), 0, height - 0.01, 0, "accent"));
  return parts;
}

export { P, cone, ring, alongX, alongZ };
