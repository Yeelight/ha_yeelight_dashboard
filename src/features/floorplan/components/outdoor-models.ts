/**
 * 绿植与户外的程序化建模。
 *
 * 植物的要点是"冠"和"干"的色相必须分开（叶用 leaf 槽，干用木器），
 * 否则一株盆栽在 3D 里就是一根柱子顶着一个灰球。
 * 户外件（车/树/泳池）尺寸远超室内家具，按真实比例建，不做缩放。
 */
import { P, cone, ring, alongX } from "./model-families";
import { box, cyl, sph, type ModelSize, type Part } from "./furniture-models";

// ─────────────────────────── 绿植家族 ───────────────────────────

/** 花盆：上宽下收的圆台 + 土面。 */
function pot(r: number, h: number): Part[] {
  return [P(cone(r * 0.78, r, h, 16), 0, h / 2, 0, "accent"), P(cyl(r * 0.9, 0.01, 16), 0, h - 0.005, 0, "soft")];
}

/** 盆栽：花盆 + 一根短干 + 几团叶冠。冠数按高度给，高株多一团。 */
export function pottedPlantModel({ width, height }: ModelSize, opts: { crowns?: number; trunkRatio?: number } = {}): Part[] {
  const potH = Math.min(height * 0.3, width * 0.45);
  const trunkH = height * (opts.trunkRatio ?? 0.35);
  const r = width / 2;
  const parts: Part[] = [...pot(r * 0.8, potH), P(cyl(r * 0.08, trunkH, 8), 0, potH + trunkH / 2, 0, "body")];
  const crowns = opts.crowns ?? 3;
  const crownR = r * 0.7;
  for (let i = 0; i < crowns; i++) {
    const a = (i / crowns) * Math.PI * 2;
    const y = potH + trunkH + crownR * 0.6 + (i % 2) * crownR * 0.5;
    parts.push(P(sph(crownR * (i === 0 ? 1.1 : 0.9), 12), Math.cos(a) * r * 0.3, y, Math.sin(a) * r * 0.3, "leaf"));
  }
  return parts;
}

/** 大型盆栽树：高干 + 大冠。 */
export const treeModel = (size: ModelSize): Part[] => pottedPlantModel(size, { crowns: 5, trunkRatio: 0.5 });

/** 小盆栽：小盆 + 一团小冠。 */
export const smallPlantModel = (size: ModelSize): Part[] => pottedPlantModel(size, { crowns: 1, trunkRatio: 0.15 });

/** 盆景：浅口盆 + 短粗干 + 两团扁平冠。 */
export function bonsaiModel({ width, height }: ModelSize): Part[] {
  const r = width / 2;
  return [
    ...pot(r, height * 0.2),
    P(cyl(r * 0.12, height * 0.4, 8), 0, height * 0.4, 0, "body", { rotationZ: 0.25 }),
    P(sph(r * 0.55, 12), r * 0.15, height * 0.7, 0, "leaf"),
    P(sph(r * 0.4, 10), -r * 0.35, height * 0.6, r * 0.1, "leaf")
  ];
}

/** 多肉：小盆 + 一颗紧实的球。 */
export function succulentModel({ width, height }: ModelSize): Part[] {
  return [...pot(width / 2, height * 0.45), P(sph(width * 0.4, 10), 0, height * 0.72, 0, "leaf")];
}

/** 吊篮绿植：吊杆 + 盆 + 垂下的几条藤叶。 */
export function hangingPlantModel({ width, height }: ModelSize): Part[] {
  const parts: Part[] = [P(cyl(0.006, height * 0.35, 6), 0, height * 0.825, 0, "metal"), ...pot(width / 2, height * 0.25)];
  parts[1] = P(cone(width * 0.3, width * 0.42, height * 0.25, 14), 0, height * 0.5, 0, "accent");
  parts[2] = P(cyl(width * 0.38, 0.01, 14), 0, height * 0.62, 0, "soft");
  parts.push(P(sph(width * 0.42, 12), 0, height * 0.72, 0, "leaf"));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    parts.push(P(cyl(0.012, height * 0.4, 6), Math.cos(a) * width * 0.4, height * 0.3, Math.sin(a) * width * 0.4, "leaf"));
    parts.push(P(sph(0.03, 8), Math.cos(a) * width * 0.4, height * 0.08, Math.sin(a) * width * 0.4, "leaf"));
  }
  return parts;
}

/** 花架：三根腿 + 顶环 + 上一盆植物。 */
export function plantStandModel({ width, height }: ModelSize): Part[] {
  const r = width / 2;
  const parts: Part[] = [P(ring(r * 0.9, 0.012), 0, height - 0.02, 0, "metal"), P(cyl(r * 0.9, 0.02, 18), 0, height - 0.04, 0)];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    parts.push(P(cyl(0.012, height - 0.04), Math.cos(a) * r * 0.8, (height - 0.04) / 2, Math.sin(a) * r * 0.8, "metal"));
  }
  parts.push(...smallPlantModel({ width: width * 0.7, depth: width * 0.7, height: height * 0.45 }).map((p) => ({ ...p, position: [p.position[0], p.position[1] + height - 0.04, p.position[2]] as [number, number, number] })));
  return parts;
}

/** 花箱：长条箱 + 一排叶冠。 */
export function flowerBoxModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [P(box(width, height * 0.6, depth), 0, height * 0.3, 0, "body")];
  const n = Math.max(2, Math.round(width / 0.25));
  for (let i = 0; i < n; i++) {
    parts.push(P(sph(depth * 0.45, 10), -width / 2 + (width / n) * (i + 0.5), height * 0.75, 0, "leaf"));
  }
  return parts;
}

/** 花盆（空盆或带土）：圆台。 */
export function planterModel({ width, height }: ModelSize): Part[] {
  return [...pot(width / 2, height), P(sph(width * 0.35, 10), 0, height + width * 0.2, 0, "leaf")];
}

/** 灌木：几团叶冠直接贴地。 */
export function shrubModel({ width, height }: ModelSize): Part[] {
  const r = width / 2;
  return [
    P(sph(r, 14), 0, height * 0.5, 0, "leaf"),
    P(sph(r * 0.7, 10), r * 0.5, height * 0.35, r * 0.2, "leaf"),
    P(sph(r * 0.6, 10), -r * 0.4, height * 0.3, -r * 0.3, "leaf")
  ];
}

/** 绿篱：修过的长方体叶墙。 */
export const hedgeModel = ({ width, depth, height }: ModelSize): Part[] => [
  P(box(width, height * 0.92, depth), 0, height * 0.46, 0, "leaf"),
  P(box(width * 0.98, 0.02, depth * 0.98), 0, height * 0.93, 0, "leaf")
];

/** 棕榈：细高干 + 顶部放射的几片叶。 */
export function palmModel({ width, height }: ModelSize): Part[] {
  const parts: Part[] = [P(cone(width * 0.1, width * 0.06, height * 0.75, 10), 0, height * 0.375, 0, "body")];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    parts.push(P(box(width * 0.9, 0.03, width * 0.22), Math.cos(a) * width * 0.3, height * 0.82, Math.sin(a) * width * 0.3, "leaf", { rotationY: -a, rotationZ: 0.45 }));
  }
  return parts;
}

/** 草坪：贴地的绿色薄板。 */
export const lawnModel = ({ width, depth, height }: ModelSize): Part[] => {
  const h = Math.max(0.01, height);
  // 草坪：薄土层 + 草面两层，边缘才有一点点厚度感
  return [P(box(width, h * 0.6, depth), 0, h * 0.3, 0, "body"), P(box(width, h * 0.4, depth), 0, h * 0.8, 0, "leaf")];
};

/** 花坛：矮砖沿 + 叶面 + 几点花色。 */
export function flowerbedModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [
    P(box(width, height, 0.06), 0, height / 2, depth / 2 - 0.03, "accent"),
    P(box(width, height, 0.06), 0, height / 2, -depth / 2 + 0.03, "accent"),
    P(box(0.06, height, depth), width / 2 - 0.03, height / 2, 0, "accent"),
    P(box(0.06, height, depth), -width / 2 + 0.03, height / 2, 0, "accent"),
    P(box(width - 0.12, height * 0.6, depth - 0.12), 0, height * 0.3, 0, "leaf")
  ];
  const n = Math.max(3, Math.round(width / 0.3));
  for (let i = 0; i < n; i++) parts.push(P(sph(0.05, 8), -width / 2 + 0.15 + i * ((width - 0.3) / (n - 1)), height * 0.7, (i % 2 ? 0.08 : -0.08), "soft"));
  return parts;
}

/** 庭院树：粗干 + 大冠（室内树放大版）。 */
export function outdoorTreeModel({ width, height }: ModelSize): Part[] {
  const r = width / 2;
  return [
    P(cone(r * 0.1, r * 0.08, height * 0.55, 10), 0, height * 0.275, 0, "body"),
    P(sph(r * 0.7, 14), 0, height * 0.72, 0, "leaf"),
    P(sph(r * 0.5, 12), r * 0.4, height * 0.62, r * 0.1, "leaf"),
    P(sph(r * 0.5, 12), -r * 0.35, height * 0.6, -r * 0.2, "leaf"),
    P(sph(r * 0.45, 12), r * 0.05, height * 0.88, -r * 0.3, "leaf")
  ];
}

// ─────────────────────────── 户外家具 ───────────────────────────

/** 躺椅：平躺面 + 一端翘起的靠背。 */
export function loungerModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [
    P(box(width, 0.06, depth * 0.7), 0, height * 0.6, depth * 0.12, "soft", { rotationX: 0.05 }),
    P(box(width, 0.06, depth * 0.42), 0, height * 0.6 + depth * 0.14, -depth * 0.32, "soft", { rotationX: -0.75 })
  ];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    parts.push(P(box(0.03, height * 0.6, 0.03), sx * (width / 2 - 0.04), height * 0.3, sz * (depth / 2 - 0.08), "body"));
  }
  return parts;
}

/** 遮阳伞：重底座 + 杆 + 伞面。 */
export function umbrellaModel({ width, height }: ModelSize): Part[] {
  return [
    P(cyl(width * 0.12, 0.06, 16), 0, 0.03, 0, "accent"),
    P(cyl(0.02, height * 0.78), 0, height * 0.39 + 0.06, 0, "metal"),
    P(cone(width / 2, 0.03, height * 0.2, 12), 0, height * 0.88, 0, "soft"),
    P(sph(0.03, 8), 0, height + 0.01, 0, "accent")
  ];
}

/** 烧烤炉：炭烤架——球壳 + 三腿 + 侧桌。 */
export function bbqModel({ width, height }: ModelSize): Part[] {
  const r = width / 2;
  const parts: Part[] = [P(sph(r * 0.85, 16), 0, height * 0.68, 0, "metal"), P(cyl(r * 0.86, 0.02, 16), 0, height * 0.72, 0, "glass")];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    parts.push(P(cyl(0.012, height * 0.62), Math.cos(a) * r * 0.6, height * 0.31, Math.sin(a) * r * 0.6, "metal", { rotationZ: Math.cos(a) * 0.15, rotationX: -Math.sin(a) * 0.15 }));
  }
  parts.push(P(cyl(r * 0.55, 0.02, 12), 0, height * 0.3, 0, "metal"));
  return parts;
}

/** 火盆：矮圆环 + 内凹黑面。 */
export function firePitModel({ width, height }: ModelSize): Part[] {
  const r = width / 2;
  return [P(cyl(r, height, 18), 0, height / 2, 0, "metal"), P(cyl(r * 0.8, 0.01, 16), 0, height - 0.005, 0, "glass")];
}

/** 廊架：四根柱 + 顶两根梁 + 若干椽条。 */
export function pergolaModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    parts.push(P(box(0.12, height, 0.12), sx * (width / 2 - 0.06), height / 2, sz * (depth / 2 - 0.06), "body"));
  }
  parts.push(P(box(width, 0.12, 0.12), 0, height - 0.06, depth / 2 - 0.06, "body"));
  parts.push(P(box(width, 0.12, 0.12), 0, height - 0.06, -depth / 2 + 0.06, "body"));
  const n = Math.max(4, Math.round(width / 0.4));
  for (let i = 0; i < n; i++) parts.push(P(box(0.06, 0.06, depth), -width / 2 + (width / n) * (i + 0.5), height - 0.03, 0, "body"));
  return parts;
}

/** 木平台：厚板 + 板缝。 */
export function deckModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [P(box(width, height, depth), 0, height / 2, 0, "body")];
  const n = Math.max(3, Math.round(width / 0.15));
  for (let i = 1; i < n; i++) parts.push(P(box(0.006, 0.004, depth), -width / 2 + (width / n) * i, height + 0.002, 0, "accent"));
  return parts;
}

/** 围栏：立柱 + 两条横杆 + 一排竖条。 */
export function fenceModel({ width, depth, height }: ModelSize, gate = false): Part[] {
  const parts: Part[] = [];
  const posts = gate ? 2 : Math.max(2, Math.round(width / 1.2) + 1);
  for (let i = 0; i < posts; i++) parts.push(P(box(0.09, height, 0.09), -width / 2 + 0.045 + (i / (posts - 1)) * (width - 0.09), height / 2, 0, "body"));
  if (gate) {
    parts.push(P(box(width - 0.1, 0.08, 0.06), 0, height - 0.08, 0, "body"));
    parts.push(P(box(width - 0.1, 0.08, 0.06), 0, 0.1, 0, "body"));
    const n = Math.max(4, Math.round(width / 0.15));
    for (let i = 0; i < n; i++) parts.push(P(box(0.05, height - 0.1, 0.04), -width / 2 + 0.1 + (i / (n - 1)) * (width - 0.2), height / 2, 0, "body"));
  } else {
    for (const y of [height * 0.25, height * 0.75]) parts.push(P(box(width, 0.06, 0.04), 0, y, 0, "body"));
    const n = Math.max(4, Math.round(width / 0.12));
    for (let i = 0; i < n; i++) parts.push(P(box(0.04, height, 0.03), -width / 2 + 0.06 + (i / (n - 1)) * (width - 0.12), height / 2, 0.0, "body"));
  }
  return parts;
}

/** 信箱：立柱 + 带弧顶的箱体。 */
export function mailboxModel({ width, height }: ModelSize): Part[] {
  const r = width / 2;
  return [
    P(cyl(0.03, height * 0.7), 0, height * 0.35, 0, "body"),
    P(box(width, height * 0.2, width * 1.4), 0, height * 0.8, 0, "metal"),
    P(cyl(r, width * 1.4, 14), 0, height * 0.9, 0, "metal", { rotationX: Math.PI / 2 }),
    P(box(width * 0.6, 0.02, 0.01), 0, height * 0.82, width * 0.7 + 0.005, "accent")
  ];
}

/** 水管卷盘：卷筒 + 支架。 */
export function hoseReelModel({ width, height }: ModelSize): Part[] {
  const r = width / 2;
  return [
    P(cyl(r, width * 0.5, 16), 0, height * 0.6, 0, "soft", { rotationZ: Math.PI / 2 }),
    P(cyl(r * 0.35, width * 0.52, 12), 0, height * 0.6, 0, "accent", { rotationZ: Math.PI / 2 }),
    P(box(0.03, height * 0.6, 0.03), -width * 0.3, height * 0.3, r * 0.6, "metal"),
    P(box(0.03, height * 0.6, 0.03), width * 0.3, height * 0.3, r * 0.6, "metal"),
    P(box(0.03, height * 0.6, 0.03), -width * 0.3, height * 0.3, -r * 0.6, "metal"),
    P(box(0.03, height * 0.6, 0.03), width * 0.3, height * 0.3, -r * 0.6, "metal")
  ];
}

/** 雨水桶：圆桶 + 顶部滤网。 */
export const rainBarrelModel = ({ width, height }: ModelSize): Part[] => [
  P(cyl(width / 2, height, 18), 0, height / 2, 0, "body"),
  P(cyl(width * 0.4, 0.01, 14), 0, height + 0.005, 0, "accent")
];

/** 泳池：池沿 + 水面（水面略低于沿口）。 */
export function poolModel({ width, depth, height }: ModelSize): Part[] {
  const rim = Math.min(0.2, Math.min(width, depth) * 0.08);
  return [
    P(box(width, height, rim), 0, height / 2, depth / 2 - rim / 2, "accent"),
    P(box(width, height, rim), 0, height / 2, -depth / 2 + rim / 2, "accent"),
    P(box(rim, height, depth - rim * 2), width / 2 - rim / 2, height / 2, 0, "accent"),
    P(box(rim, height, depth - rim * 2), -width / 2 + rim / 2, height / 2, 0, "accent"),
    P(box(width - rim * 2, height * 0.7, depth - rim * 2), 0, height * 0.35, 0, "water")
  ];
}

/** 按摩池：圆桶外壳 + 水面。 */
export function hotTubModel({ width, height }: ModelSize): Part[] {
  const r = width / 2;
  return [P(cyl(r, height, 24), 0, height / 2, 0, "body"), P(cyl(r * 0.88, 0.01, 24), 0, height - 0.04, 0, "water")];
}

/** 遮阳篷：壁挂横杆 + 向外下方倾斜的篷布 + 两根撑杆。 */
export function awningModel({ width, depth, height }: ModelSize): Part[] {
  return [
    alongX(0.03, width, 0, height / 2, -depth / 2 + 0.03, "metal"),
    P(box(width, 0.03, depth), 0, height / 2 - depth * 0.12, 0, "soft", { rotationX: 0.25 }),
    P(cyl(0.015, depth * 0.5), -width / 2 + 0.05, -depth * 0.2, depth / 2 - 0.05, "metal", { rotationX: 0.45 }),
    P(cyl(0.015, depth * 0.5), width / 2 - 0.05, -depth * 0.2, depth / 2 - 0.05, "metal", { rotationX: 0.45 })
  ];
}

/** 工具房：四面墙的箱体 + 人字顶。 */
export function shedModel({ width, depth, height }: ModelSize): Part[] {
  const wallH = height * 0.75;
  const roofH = height - wallH;
  const slope = Math.atan2(roofH, depth / 2);
  return [
    P(box(width, wallH, depth), 0, wallH / 2, 0, "body"),
    P(box(width, 0.04, Math.hypot(depth / 2, roofH)), 0, wallH + roofH / 2, depth / 4, "accent", { rotationX: slope }),
    P(box(width, 0.04, Math.hypot(depth / 2, roofH)), 0, wallH + roofH / 2, -depth / 4, "accent", { rotationX: -slope }),
    P(box(width * 0.3, wallH * 0.8, 0.03), 0, wallH * 0.4, depth / 2 + 0.01, "accent")
  ];
}

// ─────────────────────────── 车辆 ───────────────────────────

/** 汽车：车身 + 舱盖 + 四轮 + 车窗。长度沿 z。 */
export function carModel({ width, depth, height }: ModelSize): Part[] {
  const bodyH = height * 0.48;
  const wheelR = Math.min(width * 0.2, height * 0.2);
  const parts: Part[] = [
    P(box(width, bodyH, depth), 0, wheelR + bodyH / 2, 0, "body"),
    P(box(width * 0.86, height - bodyH - wheelR, depth * 0.5), 0, wheelR + bodyH + (height - bodyH - wheelR) / 2, -depth * 0.03, "body"),
    // 车窗：前后风挡 + 侧窗（深色）
    P(box(width * 0.8, height * 0.25, 0.02), 0, wheelR + bodyH + height * 0.14, depth * 0.22, "glass", { rotationX: -0.5 }),
    P(box(width * 0.8, height * 0.25, 0.02), 0, wheelR + bodyH + height * 0.14, -depth * 0.28, "glass", { rotationX: 0.5 }),
    P(box(0.02, height * 0.2, depth * 0.42), width * 0.43, wheelR + bodyH + height * 0.15, -depth * 0.03, "glass"),
    P(box(0.02, height * 0.2, depth * 0.42), -width * 0.43, wheelR + bodyH + height * 0.15, -depth * 0.03, "glass")
  ];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    parts.push(P(cyl(wheelR, 0.18, 16), sx * (width / 2 - 0.06), wheelR, sz * depth * 0.32, "glass", { rotationZ: Math.PI / 2 }));
  }
  return parts;
}

/** 自行车：两轮（立起来的环）+ 车架斜杆 + 车座 + 车把。 */
export function bicycleModel({ width, depth, height }: ModelSize): Part[] {
  const wheelR = Math.min(depth * 0.28, height * 0.34);
  const parts: Part[] = [
    P(ring(wheelR, 0.02), 0, wheelR, depth * 0.3, "accent", { rotationY: Math.PI / 2 }),
    P(ring(wheelR, 0.02), 0, wheelR, -depth * 0.3, "accent", { rotationY: Math.PI / 2 }),
    P(ring(wheelR * 0.5, 0.008), 0, wheelR, depth * 0.3, "metal", { rotationY: Math.PI / 2 }),
    P(ring(wheelR * 0.5, 0.008), 0, wheelR, -depth * 0.3, "metal", { rotationY: Math.PI / 2 }),
    // 车架：下管 + 座管
    P(cyl(0.015, depth * 0.6), 0, wheelR + 0.05, 0, "body", { rotationX: Math.PI / 2 - 0.2 }),
    P(cyl(0.015, height * 0.45), 0, wheelR + height * 0.2, -depth * 0.1, "body", { rotationX: -0.25 }),
    P(box(width * 0.15, 0.03, 0.2), 0, height * 0.78, -depth * 0.16, "soft"),
    alongX(0.012, width * 0.8, 0, height * 0.8, depth * 0.22, "metal"),
    P(cyl(0.012, height * 0.3), 0, height * 0.65, depth * 0.22, "body")
  ];
  return parts;
}

/** 摩托车/电动车：两轮 + 车身 + 车座 + 车把。 */
export function motorbikeModel({ width, depth, height }: ModelSize, scooter = false): Part[] {
  const wheelR = Math.min(depth * 0.15, height * 0.22);
  const parts: Part[] = [
    P(ring(wheelR, 0.04), 0, wheelR, depth * 0.36, "glass", { rotationY: Math.PI / 2 }),
    P(ring(wheelR, 0.04), 0, wheelR, -depth * 0.36, "glass", { rotationY: Math.PI / 2 }),
    P(box(width * 0.5, height * 0.3, depth * 0.5), 0, wheelR + height * 0.15, 0, "body"),
    P(box(width * 0.6, 0.06, depth * 0.3), 0, wheelR + height * 0.32, -depth * 0.12, "soft"),
    P(cyl(0.015, height * 0.45), 0, wheelR + height * 0.3, depth * 0.36, "metal", { rotationX: -0.3 }),
    alongX(0.012, width * 0.9, 0, wheelR + height * 0.5, depth * 0.26, "metal")
  ];
  if (scooter) parts.push(P(box(width * 0.5, height * 0.3, depth * 0.25), 0, wheelR + height * 0.35, depth * 0.2, "body"));
  else parts.push(P(box(width * 0.5, height * 0.25, depth * 0.15), 0, wheelR + height * 0.45, depth * 0.18, "body"));
  return parts;
}

/** 喷灌头：贴地的小圆盘。 */
export const sprinklerModel = ({ width, height }: ModelSize): Part[] => [
  P(cyl(width / 2, height * 0.4, 12), 0, height * 0.2, 0, "metal"),
  P(cyl(width * 0.3, height * 0.6, 10), 0, height * 0.7, 0, "accent")
];

