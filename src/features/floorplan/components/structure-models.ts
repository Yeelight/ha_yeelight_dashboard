/**
 * 建筑结构、儿童、健身、宠物的程序化建模。
 *
 * 结构件（楼梯/栏杆/柱/隔断）在户型图里承担"读懂空间"的职责，
 * 所以宁可多几根线也要把踏步、栏杆、柱头画出来；
 * 儿童/健身/宠物件则按真实骨架建：跑步机是"跑带 + 立柱 + 仪表台"，
 * 猫爬树是"底座 + 几层跳板 + 立柱"，一眼能认出来就够了。
 */
import { P, cone, ring, alongX, alongZ } from "./model-families";
import { box, cyl, sph, type ModelSize, type Part } from "./furniture-models";

// ─────────────────────────── 建筑结构 ───────────────────────────

/**
 * 直跑楼梯：一排踏步 + 两侧踢面封板（薄）+ 一侧栏杆。
 * 梯段沿 x 方向爬升；width 是梯段长、depth 是梯宽。
 */
export function stairsModel({ width, depth, height }: ModelSize): Part[] {
  const steps = Math.max(3, Math.round(height / 0.17));
  const run = width / steps;
  const rise = height / steps;
  const parts: Part[] = [];
  for (let i = 0; i < steps; i++) {
    const h = rise * (i + 1);
    parts.push(P(box(run + 0.002, h, depth * 0.9), -width / 2 + run * (i + 0.5), h / 2, 0, "body"));
    // 踏面前沿一道浅色防滑条
    parts.push(P(box(0.02, 0.004, depth * 0.9), -width / 2 + run * (i + 1) - 0.012, h + 0.002, 0, "accent"));
  }
  // 栏杆：一根斜扶手 + 一排立柱（靠 z 正侧）
  parts.push(P(cyl(0.02, Math.hypot(width, height)), 0, height / 2 + 0.9, depth * 0.45, "accent", { rotationZ: Math.PI / 2 - Math.atan2(height, width) }));
  for (let i = 0; i <= steps; i += 2) {
    const x = -width / 2 + run * i;
    parts.push(P(cyl(0.008, 0.9), x, rise * i + 0.45, depth * 0.45, "accent"));
  }
  return parts;
}

/** 旋转楼梯：中柱 + 绕柱螺旋上升的扇形踏步（用薄板按角度摆出来近似）。 */
export function spiralStairsModel({ width, height }: ModelSize): Part[] {
  const r = width / 2;
  const steps = Math.max(8, Math.round(height / 0.18));
  const parts: Part[] = [P(cyl(0.06, height), 0, height / 2, 0, "accent")];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 3;
    const y = (height / steps) * (i + 0.5);
    parts.push(P(box(r * 0.9, 0.04, r * 0.55), Math.cos(a) * r * 0.5, y, Math.sin(a) * r * 0.5, "body", { rotationY: -a }));
  }
  parts.push(P(ring(r * 0.9, 0.012, Math.PI * 3), 0, height * 0.5 + 0.9, 0, "accent", { rotationZ: 0.18 }));
  return parts;
}

/** 栏杆/扶手：顶扶手 + 底杆 + 一排竖条（沿 x）。 */
export function railingModel({ width, height }: ModelSize): Part[] {
  const parts: Part[] = [alongX(0.02, width, 0, height - 0.02, 0, "metal"), alongX(0.012, width, 0, 0.08, 0, "metal")];
  const posts = Math.max(3, Math.round(width / 0.12));
  for (let i = 0; i < posts; i++) {
    parts.push(P(cyl(0.008, height - 0.02), -width / 2 + 0.03 + (i / (posts - 1)) * (width - 0.06), (height - 0.02) / 2, 0, "metal"));
  }
  return parts;
}

/** 柱子：方柱身 + 柱头 + 柱础。 */
export function columnModel({ width, height }: ModelSize): Part[] {
  return [
    P(box(width, height, width), 0, height / 2, 0, "body"),
    P(box(width * 1.25, 0.06, width * 1.25), 0, 0.03, 0, "accent"),
    P(box(width * 1.25, 0.06, width * 1.25), 0, height - 0.03, 0, "accent")
  ];
}

/** 隔断墙：一片薄墙 + 顶部压顶。 */
export const partitionModel = ({ width, height }: ModelSize): Part[] => [
  P(box(width, height, 0.08), 0, height / 2, 0, "body"),
  P(box(width + 0.02, 0.03, 0.1), 0, height - 0.015, 0, "accent")
];

/** 屏风/隔断帘：几片错开的立板。 */
export function screenDividerModel({ width, height }: ModelSize): Part[] {
  const n = Math.max(3, Math.round(width / 0.4));
  const pw = width / n;
  const parts: Part[] = [];
  for (let i = 0; i < n; i++) {
    const x = -width / 2 + pw * (i + 0.5);
    parts.push(P(box(pw * 0.96, height, 0.025), x, height / 2, (i % 2 ? 0.03 : -0.03), "body", { rotationY: (i % 2 ? 0.25 : -0.25) }));
    parts.push(P(box(pw * 0.8, height * 0.5, 0.01), x, height * 0.5, (i % 2 ? 0.045 : -0.045), "soft", { rotationY: (i % 2 ? 0.25 : -0.25) }));
  }
  return parts;
}

/** 拱门/垭口：两根侧柱 + 顶梁（梁下留空）。 */
export function archModel({ width, height }: ModelSize): Part[] {
  const jamb = 0.12;
  return [
    P(box(jamb, height, jamb), -width / 2 + jamb / 2, height / 2, 0, "body"),
    P(box(jamb, height, jamb), width / 2 - jamb / 2, height / 2, 0, "body"),
    P(box(width, 0.15, jamb), 0, height - 0.075, 0, "body")
  ];
}

/** 壁炉：砌体箱 + 凹进去的炉膛 + 烟囱 + 一点火光。 */
export function fireplaceModel({ width, depth, height }: ModelSize): Part[] {
  const hearthH = height * 0.55;
  return [
    P(box(width, hearthH, depth), 0, hearthH / 2, 0, "body"),
    P(box(width * 0.6, hearthH * 0.7, 0.02), 0, hearthH * 0.38, depth / 2 + 0.002, "glass"),
    P(box(width * 0.5, 0.06, 0.03), 0, hearthH * 0.08, depth / 2 + 0.015, "accent"),
    P(box(width * 0.4, height - hearthH, depth * 0.5), 0, hearthH + (height - hearthH) / 2, -depth * 0.2, "body"),
    P(box(width * 1.1, 0.04, depth * 1.1), 0, hearthH + 0.02, 0, "accent")
  ];
}

/** 台阶/门槛：两三级矮踏步。 */
export function stepsModel({ width, depth, height }: ModelSize): Part[] {
  const n = Math.max(1, Math.round(height / 0.15));
  const parts: Part[] = [];
  for (let i = 0; i < n; i++) {
    const h = (height / n) * (n - i);
    parts.push(P(box(width, h, depth / n + 0.002), 0, h / 2, -depth / 2 + (depth / n) * (i + 0.5), "accent"));
  }
  return parts;
}

// ─────────────────────────── 儿童 ───────────────────────────

/** 尿布台：台面 + 护边 + 下层搁板 + 四腿。 */
export function changingTableModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, 0.04, depth), 0, height - 0.02, 0, "body"),
    P(box(width, 0.06, 0.03), 0, height + 0.03, -depth / 2 + 0.015, "soft"),
    P(box(0.03, 0.06, depth), -width / 2 + 0.015, height + 0.03, 0, "soft"),
    P(box(0.03, 0.06, depth), width / 2 - 0.015, height + 0.03, 0, "soft"),
    P(box(width * 0.7, height * 0.3, depth * 0.6), 0, height * 0.3, 0, "soft"),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => P(cyl(0.02, height - 0.04), sx * (width / 2 - 0.04), (height - 0.04) / 2, sz * (depth / 2 - 0.04))))
  ];
}

/** 餐椅（宝宝椅）：高座 + 踏板 + 餐盘 + 四根外撇腿。 */
export function highChairModel({ width, depth, height }: ModelSize): Part[] {
  const seatH = height * 0.55;
  const parts: Part[] = [
    P(box(width, 0.04, depth), 0, seatH, 0, "soft"),
    P(box(width, height - seatH - 0.1, 0.03), 0, seatH + (height - seatH) / 2 - 0.05, -depth / 2 + 0.015, "soft"),
    P(box(width * 1.1, 0.02, depth * 0.5), 0, seatH + 0.2, depth * 0.2, "body"),
    P(box(width * 0.8, 0.02, depth * 0.4), 0, seatH * 0.4, depth * 0.1, "body")
  ];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    parts.push(P(cyl(0.016, seatH + 0.05), sx * (width / 2 - 0.03), (seatH + 0.05) / 2, sz * (depth / 2 - 0.03), "body", { rotationZ: sx * 0.08, rotationX: -sz * 0.08 }));
  }
  return parts;
}

/** 儿童书桌：矮桌 + 抽屉 + 桌面一小摞书。 */
export function studyDeskModel(size: ModelSize): Part[] {
  return [
    P(box(size.width, 0.03, size.depth), 0, size.height - 0.015, 0, "body"),
    P(box(size.width * 0.4, 0.12, size.depth * 0.9), -size.width * 0.28, size.height - 0.1, 0, "body"),
    P(box(size.width * 0.32, 0.012, 0.01), -size.width * 0.28, size.height - 0.1, size.depth / 2 + 0.005, "accent"),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => P(box(0.04, size.height - 0.03, 0.04), sx * (size.width / 2 - 0.04), (size.height - 0.03) / 2, sz * (size.depth / 2 - 0.04)))),
    P(box(0.2, 0.03, 0.15), size.width * 0.25, size.height + 0.015, -size.depth * 0.1, "soft"),
    P(box(0.18, 0.025, 0.14), size.width * 0.25, size.height + 0.042, -size.depth * 0.1, "accent")
  ];
}

/** 玩具箱：箱体 + 翻开的盖。 */
export function toyBoxModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, height * 0.85, depth), 0, height * 0.425, 0, "soft"),
    P(box(width, 0.03, depth), 0, height * 0.85 + 0.015, -depth * 0.3, "accent", { rotationX: -1.1 }),
    P(box(width * 0.3, 0.02, 0.01), 0, height * 0.6, depth / 2 + 0.005, "accent")
  ];
}

/** 木马：两块弧形摇板 + 马身 + 马头 + 把手。 */
export function rockingHorseModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [
    P(box(width * 0.35, 0.1, depth * 0.5), 0, height * 0.5, 0, "soft"),
    P(box(width * 0.2, height * 0.35, depth * 0.2), 0, height * 0.68, -depth * 0.25, "soft", { rotationX: -0.3 }),
    alongX(0.012, width * 0.5, 0, height * 0.62, -depth * 0.2, "accent")
  ];
  for (const sx of [-1, 1]) {
    parts.push(P(ring(depth * 0.55, 0.018, Math.PI * 0.7), sx * width * 0.15, depth * 0.45, 0, "body", { rotationY: Math.PI / 2, rotationZ: Math.PI * 0.15 }));
    parts.push(P(box(0.03, height * 0.45, 0.03), sx * width * 0.15, height * 0.3, depth * 0.2, "body"));
    parts.push(P(box(0.03, height * 0.45, 0.03), sx * width * 0.15, height * 0.3, -depth * 0.2, "body"));
  }
  return parts;
}

/** 秋千（室内吊挂）：顶横杆 + 两根吊绳 + 座板。高度按吊点算。 */
export const swingModel = ({ width, height }: ModelSize): Part[] => [
  alongX(0.02, width, 0, height - 0.02, 0, "metal"),
  P(cyl(0.006, height * 0.75), -width * 0.3, height * 0.6, 0, "metal"),
  P(cyl(0.006, height * 0.75), width * 0.3, height * 0.6, 0, "metal"),
  P(box(width * 0.8, 0.03, 0.18), 0, height * 0.22, 0, "soft")
];

/** 滑梯：台阶塔 + 一块斜下来的滑板 + 两侧护边。 */
export function slideModel({ width, depth, height }: ModelSize): Part[] {
  const towerW = width * 0.3;
  const parts: Part[] = [
    P(box(towerW, height * 0.9, depth * 0.9), -width / 2 + towerW / 2, height * 0.45, 0, "body"),
    P(box(towerW * 0.8, 0.02, 0.03), -width / 2 + towerW / 2, height * 0.5, depth * 0.45 + 0.005, "accent"),
    P(box(towerW * 0.8, 0.02, 0.03), -width / 2 + towerW / 2, height * 0.25, depth * 0.45 + 0.005, "accent"),
    P(box(towerW, 0.03, depth * 0.9), -width / 2 + towerW / 2, height * 0.9, 0, "accent")
  ];
  const slideLen = width - towerW;
  const slope = Math.atan2(height * 0.9, slideLen);
  parts.push(P(box(slideLen / Math.cos(slope), 0.03, depth * 0.5), towerW / 2, height * 0.45, 0, "soft", { rotationZ: slope }));
  for (const sz of [-1, 1]) parts.push(P(box(slideLen / Math.cos(slope), 0.08, 0.02), towerW / 2, height * 0.45 + 0.05, sz * depth * 0.25, "accent", { rotationZ: slope }));
  return parts;
}

/** 蹦床：圆面 + 一圈护网立柱。 */
export function trampolineModel({ width, height }: ModelSize): Part[] {
  const r = width / 2;
  const parts: Part[] = [P(cyl(r, 0.02, 28), 0, 0.5, 0, "soft"), P(ring(r, 0.025), 0, 0.5, 0, "accent"), P(cyl(r * 0.98, 0.04, 28), 0, 0.48, 0, "accent")];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    parts.push(P(cyl(0.015, height - 0.5), Math.cos(a) * r * 0.95, 0.5 + (height - 0.5) / 2, Math.sin(a) * r * 0.95, "metal"));
  }
  parts.push(P(ring(r * 0.95, 0.012), 0, height - 0.02, 0, "metal"));
  return parts;
}

/** 沙坑：木框 + 沙面。 */
export function sandboxModel({ width, depth, height }: ModelSize): Part[] {
  const t = 0.08;
  return [
    P(box(width, height, t), 0, height / 2, depth / 2 - t / 2, "body"),
    P(box(width, height, t), 0, height / 2, -depth / 2 + t / 2, "body"),
    P(box(t, height, depth), width / 2 - t / 2, height / 2, 0, "body"),
    P(box(t, height, depth), -width / 2 + t / 2, height / 2, 0, "body"),
    P(box(width - t * 2, height * 0.8, depth - t * 2), 0, height * 0.4, 0, "accent")
  ];
}

/** 游戏屋：小屋 + 人字顶 + 门洞。 */
export function playhouseModel({ width, depth, height }: ModelSize): Part[] {
  const wallH = height * 0.7;
  const roofH = height - wallH;
  const slope = Math.atan2(roofH, depth / 2);
  return [
    P(box(width, wallH, depth), 0, wallH / 2, 0, "soft"),
    P(box(width * 0.4, wallH * 0.8, 0.02), 0, wallH * 0.4, depth / 2 + 0.005, "accent"),
    P(box(width * 0.25, wallH * 0.3, 0.02), -width * 0.3, wallH * 0.6, depth / 2 + 0.005, "glass"),
    P(box(width + 0.1, 0.04, Math.hypot(depth / 2, roofH)), 0, wallH + roofH / 2, depth / 4, "accent", { rotationX: slope }),
    P(box(width + 0.1, 0.04, Math.hypot(depth / 2, roofH)), 0, wallH + roofH / 2, -depth / 4, "accent", { rotationX: -slope })
  ];
}

// ─────────────────────────── 健身 ───────────────────────────

/** 跑步机：跑带板 + 前立柱 + 仪表台 + 侧扶手。 */
export function treadmillModel({ width, depth, height }: ModelSize): Part[] {
  const deckH = 0.15;
  return [
    P(box(width * 0.8, deckH, depth * 0.8), 0, deckH / 2 + 0.02, depth * 0.05, "body"),
    P(box(width * 0.68, 0.01, depth * 0.75), 0, deckH + 0.025, depth * 0.05, "glass"),
    P(box(width * 0.9, 0.06, 0.12), 0, height - 0.03, -depth * 0.3, "body"),
    P(box(width * 0.7, height * 0.12, 0.01), 0, height + 0.01, -depth * 0.3 + 0.07, "glass", { rotationX: -0.5 }),
    ...[-1, 1].map((sx) => P(box(0.06, height - deckH, 0.1), sx * (width * 0.42), deckH + (height - deckH) / 2, -depth * 0.3, "body")),
    ...[-1, 1].map((sx) => P(box(0.05, 0.03, depth * 0.35), sx * (width * 0.42), height * 0.78, -depth * 0.08, "accent"))
  ];
}

/** 动感单车：飞轮 + 车架 + 车座 + 车把。 */
export function exerciseBikeModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [
    P(ring(0.25, 0.04), 0, 0.32, depth * 0.2, "accent", { rotationY: Math.PI / 2 }),
    P(cyl(0.02, height * 0.6), 0, height * 0.35, -depth * 0.05, "body", { rotationX: -0.4 }),
    P(box(0.03, 0.04, depth * 0.9), 0, 0.02, 0, "body"),
    P(box(width * 0.4, 0.05, 0.16), 0, height * 0.62, -depth * 0.2, "soft"),
    P(cyl(0.015, height * 0.35), 0, height * 0.6, depth * 0.18, "body", { rotationX: 0.2 }),
    alongX(0.014, width * 0.8, 0, height * 0.78, depth * 0.22, "accent")
  ];
  for (const sx of [-1, 1]) parts.push(P(cyl(0.012, 0.12), sx * width * 0.15, 0.1, depth * 0.25, "metal", { rotationX: Math.PI / 2 }));
  return parts;
}

/** 椭圆机：前后两个飞轮罩 + 两条踏板轨道 + 立柱 + 扶手。 */
export function ellipticalModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(cyl(0.12, 0.08, 16), 0, 0.12, depth * 0.32, "accent", { rotationZ: Math.PI / 2 }),
    P(cyl(0.08, 0.08, 16), 0, 0.1, -depth * 0.3, "accent", { rotationZ: Math.PI / 2 }),
    ...[-1, 1].map((sx) => P(box(0.1, 0.03, depth * 0.6), sx * width * 0.2, 0.18, 0, "body")),
    P(cyl(0.025, height * 0.75), 0, height * 0.4, depth * 0.3, "body", { rotationX: -0.15 }),
    alongX(0.014, width * 0.9, 0, height * 0.95, depth * 0.25, "accent"),
    ...[-1, 1].map((sx) => P(box(0.03, height * 0.35, 0.03), sx * width * 0.42, height * 0.8, depth * 0.25, "accent"))
  ];
}

/** 划船机：长导轨 + 座椅 + 前端风扇轮 + 脚踏。 */
export function rowingMachineModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(0.12, 0.06, depth * 0.85), 0, 0.08, -depth * 0.05, "metal"),
    P(box(width * 0.4, 0.06, 0.25), 0, 0.17, -depth * 0.15, "soft"),
    P(cyl(0.22, 0.15, 18), 0, 0.28, depth * 0.35, "body", { rotationZ: Math.PI / 2 }),
    P(box(width * 0.5, 0.05, 0.1), 0, 0.25, depth * 0.22, "accent"),
    P(cyl(0.012, height * 0.4, 8), 0, 0.28 + height * 0.2, depth * 0.3, "accent", { rotationX: -0.6 })
  ];
}

/** 深蹲架/杠铃架：四立柱 + 两条横梁 + 一根杠铃 + 两片配重。 */
export function weightRackModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(P(box(0.06, height, 0.06), sx * (width / 2 - 0.03), height / 2, sz * (depth * 0.3), "metal"));
  parts.push(alongX(0.03, width, 0, height - 0.03, depth * 0.3, "metal"));
  parts.push(alongX(0.03, width, 0, height - 0.03, -depth * 0.3, "metal"));
  parts.push(alongX(0.014, width * 1.5, 0, height * 0.7, depth * 0.3, "accent"));
  for (const sx of [-1, 1]) parts.push(P(cyl(0.2, 0.04, 18), sx * width * 0.6, height * 0.7, depth * 0.3, "glass", { rotationZ: Math.PI / 2 }));
  return parts;
}

/** 哑铃架：两根斜梁 + 一排哑铃。 */
export function dumbbellRackModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [P(box(width, 0.04, depth), 0, 0.02, 0, "metal")];
  for (const sx of [-1, 1]) parts.push(P(box(0.04, height, depth * 0.6), sx * (width / 2 - 0.02), height / 2, 0, "metal", { rotationX: -0.3 }));
  parts.push(P(box(width, 0.03, 0.12), 0, height * 0.5, depth * 0.1, "metal", { rotationX: -0.3 }));
  const n = Math.max(3, Math.round(width / 0.15));
  for (let i = 0; i < n; i++) {
    const x = -width / 2 + 0.1 + (i / (n - 1)) * (width - 0.2);
    parts.push(alongZ(0.012, 0.14, x, height * 0.58, depth * 0.1, "accent"));
    parts.push(P(cyl(0.035, 0.05, 12), x, height * 0.58, depth * 0.1 + 0.06, "glass", { rotationX: Math.PI / 2 }));
    parts.push(P(cyl(0.035, 0.05, 12), x, height * 0.58, depth * 0.1 - 0.06, "glass", { rotationX: Math.PI / 2 }));
  }
  return parts;
}

/** 壶铃：球身 + 握柄环。 */
export function kettlebellModel({ width, height }: ModelSize): Part[] {
  const r = width * 0.42;
  return [P(sph(r, 16), 0, r * 0.95, 0, "glass"), P(ring(r * 0.55, 0.015, Math.PI), 0, height * 0.8, 0, "accent", { rotationY: Math.PI / 2 })];
}

/** 单杠/引体向上架：门框式两立柱 + 横杆。 */
export function pullUpBarModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [];
  for (const sx of [-1, 1]) {
    parts.push(P(box(0.05, height, 0.05), sx * (width / 2 - 0.025), height / 2, 0, "metal"));
    parts.push(P(box(0.05, 0.05, depth), sx * (width / 2 - 0.025), 0.025, 0, "metal"));
  }
  parts.push(alongX(0.016, width, 0, height - 0.02, 0, "accent"));
  return parts;
}

/** 沙袋：吊链 + 圆柱袋。 */
export function punchingBagModel({ width, height }: ModelSize): Part[] {
  const bagH = height * 0.6;
  return [P(cyl(0.006, height * 0.4, 6), 0, height * 0.8, 0, "metal"), P(cyl(width / 2, bagH, 20), 0, bagH / 2 + height * 0.08, 0, "accent"), P(cone(width / 2, width * 0.4, 0.04), 0, bagH + height * 0.08 + 0.02, 0, "metal")];
}

/** 按摩椅：宽座 + 高靠背 + 两侧扶手盒 + 底座滑轨。 */
export function massageChairModel({ width, depth, height }: ModelSize): Part[] {
  const seatH = height * 0.38;
  return [
    P(box(width, 0.06, depth), 0, 0.03, 0, "accent"),
    P(box(width - 0.2, seatH - 0.06, depth * 0.6), 0, seatH - (seatH - 0.06) / 2, depth * 0.1, "body"),
    P(box(width - 0.2, height - seatH, 0.22), 0, seatH + (height - seatH) / 2, -depth / 2 + 0.12, "body", { rotationX: -0.15 }),
    P(box(width - 0.24, height * 0.25, 0.16), 0, height * 0.92, -depth / 2 + 0.3, "soft", { rotationX: -0.15 }),
    ...[-1, 1].map((sx) => P(box(0.1, height * 0.3, depth * 0.7), sx * (width / 2 - 0.05), seatH + height * 0.05, depth * 0.05, "body")),
    P(box(width - 0.3, 0.08, depth * 0.3), 0, seatH - 0.02, depth * 0.4, "soft", { rotationX: 0.3 })
  ];
}

// ─────────────────────────── 宠物 ───────────────────────────

/** 宠物窝：圆环垫 + 一圈矮围边。 */
export function petBedModel({ width, height }: ModelSize): Part[] {
  const r = width / 2;
  return [P(cyl(r, height * 0.5, 24), 0, height * 0.25, 0, "soft"), P(ring(r * 0.85, height * 0.5), 0, height * 0.5, 0, "soft")];
}

/** 宠物食盆：托 + 两个碗。 */
export function petBowlModel({ width, depth, height }: ModelSize): Part[] {
  const r = Math.min(width * 0.3, depth * 0.42);
  return [
    P(box(width, 0.01, depth), 0, 0.005, 0, "accent"),
    P(cone(r, r * 0.8, height, 18), -width * 0.22, height / 2 + 0.01, 0, "metal"),
    P(cone(r, r * 0.8, height, 18), width * 0.22, height / 2 + 0.01, 0, "metal"),
    P(cyl(r * 0.8, 0.005, 16), -width * 0.22, height + 0.008, 0, "glass"),
    P(cyl(r * 0.8, 0.005, 16), width * 0.22, height + 0.008, 0, "glass")
  ];
}

/** 猫爬树：底座 + 立柱 + 几层跳板 + 顶窝。 */
export function catTreeModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [P(box(width, 0.04, depth), 0, 0.02, 0, "soft"), P(cyl(0.04, height * 0.5), -width * 0.15, height * 0.25 + 0.04, 0, "soft")];
  parts.push(P(box(width * 0.55, 0.03, depth * 0.5), -width * 0.15, height * 0.52, 0, "soft"));
  parts.push(P(cyl(0.04, height * 0.45), width * 0.2, height * 0.52 + height * 0.22, 0, "soft"));
  parts.push(P(box(width * 0.5, 0.03, depth * 0.5), width * 0.15, height * 0.76, 0, "soft"));
  parts.push(P(ring(width * 0.16, 0.04), width * 0.05, height * 0.9, 0, "soft"));
  parts.push(P(cyl(width * 0.16, 0.01, 16), width * 0.05, height * 0.86, 0, "soft"));
  return parts;
}

/** 宠物笼：铁丝笼——底托 + 框架线 + 顶盖。 */
export function petCrateModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [P(box(width, 0.02, depth), 0, 0.01, 0, "accent")];
  const t = 0.008;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(P(cyl(t, height), sx * (width / 2 - t), height / 2, sz * (depth / 2 - t), "metal"));
  const bars = Math.max(4, Math.round(width / 0.08));
  for (let i = 0; i <= bars; i++) {
    const x = -width / 2 + (width / bars) * i;
    parts.push(P(cyl(t * 0.7, height), x, height / 2, depth / 2 - t, "metal"));
    parts.push(P(cyl(t * 0.7, height), x, height / 2, -depth / 2 + t, "metal"));
  }
  parts.push(alongX(t, width, 0, height - t, depth / 2 - t, "metal"), alongX(t, width, 0, height - t, -depth / 2 + t, "metal"));
  parts.push(alongZ(t, depth, 0, height - t, 0, "metal"));
  return parts;
}

/** 猫砂盆：浅托盘 + 一圈围边。 */
export function litterBoxModel({ width, depth, height }: ModelSize): Part[] {
  const t = 0.03;
  return [
    P(box(width, 0.015, depth), 0, 0.0075, 0, "accent"),
    P(box(width, height, t), 0, height / 2, depth / 2 - t / 2, "accent"),
    P(box(width, height, t), 0, height / 2, -depth / 2 + t / 2, "accent"),
    P(box(t, height, depth), width / 2 - t / 2, height / 2, 0, "accent"),
    P(box(t, height, depth), -width / 2 + t / 2, height / 2, 0, "accent"),
    P(box(width - t * 2, height * 0.6, depth - t * 2), 0, height * 0.3, 0, "soft")
  ];
}

/** 水族箱：底柜 + 玻璃缸体 + 水面 + 顶盖灯。 */
export function aquariumModel({ width, depth, height }: ModelSize): Part[] {
  const cabinetH = height * 0.45;
  return [
    P(box(width, cabinetH, depth), 0, cabinetH / 2, 0, "body"),
    P(box(width * 0.94, height - cabinetH - 0.04, depth * 0.9), 0, cabinetH + (height - cabinetH - 0.04) / 2, 0, "glass"),
    P(box(width * 0.9, (height - cabinetH) * 0.6, depth * 0.86), 0, cabinetH + (height - cabinetH) * 0.3, 0, "water"),
    P(box(width, 0.04, depth), 0, height - 0.02, 0, "accent")
  ];
}

/** 爬宠箱：矮玻璃箱 + 顶网盖 + 底部垫材。 */
export const terrariumModel = ({ width, depth, height }: ModelSize): Part[] => [
  P(box(width, height * 0.94, depth), 0, height * 0.47, 0, "glass"),
  P(box(width * 0.94, height * 0.2, depth * 0.94), 0, height * 0.1, 0, "accent"),
  P(box(width, 0.03, depth), 0, height * 0.97, 0, "metal")
];

/** 鸟笼：圆笼——底托 + 顶盖 + 竖条 + 一根横栖木。 */
export function birdCageModel({ width, height }: ModelSize): Part[] {
  const r = width / 2;
  const parts: Part[] = [P(cyl(r, 0.03, 20), 0, 0.015, 0, "accent"), P(cone(r, r * 0.2, 0.08), 0, height - 0.04, 0, "accent")];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    parts.push(P(cyl(0.004, height - 0.1), Math.cos(a) * r * 0.96, height / 2, Math.sin(a) * r * 0.96, "metal"));
  }
  parts.push(alongX(0.008, r * 1.6, 0, height * 0.45, 0, "body"));
  return parts;
}

/** 狗屋：小木屋 + 门洞 + 人字顶。 */
export function dogHouseModel({ width, depth, height }: ModelSize): Part[] {
  const wallH = height * 0.7;
  const roofH = height - wallH;
  const slope = Math.atan2(roofH, depth / 2);
  return [
    P(box(width, wallH, depth), 0, wallH / 2, 0, "body"),
    P(box(width * 0.5, wallH * 0.7, 0.02), 0, wallH * 0.35, depth / 2 + 0.005, "glass"),
    P(box(width + 0.08, 0.04, Math.hypot(depth / 2, roofH)), 0, wallH + roofH / 2, depth / 4, "accent", { rotationX: slope }),
    P(box(width + 0.08, 0.04, Math.hypot(depth / 2, roofH)), 0, wallH + roofH / 2, -depth / 4, "accent", { rotationX: -slope })
  ];
}

/** 宠物门栏：两立柱 + 几根横杆。 */
export function petGateModel({ width, height }: ModelSize): Part[] {
  const parts: Part[] = [
    P(cyl(0.015, height), -width / 2 + 0.015, height / 2, 0, "metal"),
    P(cyl(0.015, height), width / 2 - 0.015, height / 2, 0, "metal")
  ];
  for (let i = 1; i <= 4; i++) parts.push(alongX(0.01, width - 0.03, 0, (height / 5) * i, 0, "metal"));
  return parts;
}
