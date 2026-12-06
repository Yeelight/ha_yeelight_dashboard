/**
 * 暖通、能源与"新智能件"的程序化建模。
 *
 * 这批件的特征是"工程师审美"：锅炉/热泵/逆变器都是带格栅和管口的箱子。
 * 建模时只做三件事：箱体、散热格栅（深色薄片）、接口（圆柱），
 * 让它们在 3D 里和家具（木材/布艺）一眼区分开。
 */
import { P, cone, ring, alongX, alongZ } from "./model-families";
import { box, cyl, sph, type ModelSize, type Part } from "./furniture-models";
import { panelBase, puckModel, sensorShell } from "./device-models";

// ─────────────────────────── 暖通 ───────────────────────────

/** 壁挂炉：扁箱 + 前面板 + 底部一排管口 + 顶部烟管。 */
export function boilerModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [
    P(box(width, height, depth), 0, height / 2, 0, "body"),
    P(box(width * 0.9, height * 0.35, 0.012), 0, height * 0.78, depth / 2 + 0.004, "glass"),
    P(box(width * 0.8, height * 0.4, 0.008), 0, height * 0.35, depth / 2 + 0.002, "accent")
  ];
  for (let i = 0; i < 3; i++) parts.push(P(cyl(0.012, 0.06, 10), -width * 0.25 + i * width * 0.25, -0.02, depth * 0.1, "metal"));
  parts.push(P(cyl(0.04, 0.15, 12), -width * 0.25, height + 0.07, 0, "metal"), P(cyl(0.03, 0.15, 12), width * 0.2, height + 0.07, 0, "metal"));
  return parts;
}

/** 散热器片：一排竖向鳍片 + 上下两根横管。 */
export function radiatorModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [alongX(0.016, width, 0, height * 0.1, 0, "accent"), alongX(0.016, width, 0, height * 0.9, 0, "accent")];
  const n = Math.max(5, Math.round(width / 0.05));
  for (let i = 0; i < n; i++) parts.push(P(box(0.03, height * 0.82, depth), -width / 2 + (width / n) * (i + 0.5), height / 2, 0, "body"));
  parts.push(P(cyl(0.012, 0.08, 8), -width / 2 + 0.03, 0.04, 0, "metal"));
  return parts;
}

/** 电暖器（对流式）：矮长箱 + 顶部出风格栅 + 底脚。 */
export function electricHeaterModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [P(box(width, height * 0.9, depth), 0, height * 0.5, 0, "body")];
  const n = Math.max(6, Math.round(width / 0.05));
  for (let i = 0; i < n; i++) parts.push(P(box(0.012, 0.006, depth * 0.7), -width / 2 + 0.03 + (i / (n - 1)) * (width - 0.06), height * 0.95, 0, "accent"));
  parts.push(P(box(width * 0.25, height * 0.15, 0.006), 0, height * 0.45, depth / 2 + 0.003, "glass"));
  for (const sx of [-1, 1]) parts.push(P(box(0.04, height * 0.1, depth * 0.9), sx * (width / 2 - 0.04), height * 0.05, 0, "accent"));
  return parts;
}

/** 油汀：一串竖向扁片穿在两根横管上（片距比散热器大得多）。 */
export function oilHeaterModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [];
  const n = Math.max(5, Math.round(width / 0.07));
  for (let i = 0; i < n; i++) parts.push(P(box(0.045, height * 0.85, depth), -width / 2 + (width / n) * (i + 0.5), height * 0.5, 0, "body"));
  for (const y of [0.25, 0.75]) parts.push(alongX(0.012, width, 0, height * y, 0, "accent"));
  parts.push(P(box(width * 0.3, 0.08, 0.01), 0, height * 0.95, 0, "accent"));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(P(sph(0.02, 8), sx * (width / 2 - 0.04), 0.02, sz * (depth / 2 - 0.03), "accent"));
  return parts;
}

/** 热泵/空调外机：带格栅风扇的大箱子 + 侧管 + 底脚。 */
export function heatPumpModel({ width, depth, height }: ModelSize, big = false): Part[] {
  const r = Math.min(width, height) * 0.36;
  const parts: Part[] = [
    P(box(width, height, depth), 0, height / 2, 0, "body"),
    // 正面圆形格栅：一圈环 + 十字
    P(ring(r, 0.012), 0, height * 0.52, depth / 2 + 0.006, "accent", { rotationX: Math.PI / 2 }),
    P(cyl(r * 0.92, 0.006, 24), 0, height * 0.52, depth / 2 + 0.003, "glass", { rotationX: Math.PI / 2 }),
    P(cyl(r * 0.2, 0.012, 12), 0, height * 0.52, depth / 2 + 0.008, "metal", { rotationX: Math.PI / 2 }),
    P(box(width * 0.6, 0.08, 0.01), width * 0.1, height * 0.1, depth / 2 + 0.004, "accent")
  ];
  for (let i = 0; i < 3; i++) parts.push(P(box(r * 1.8, 0.006, 0.01), 0, height * 0.52 + (i - 1) * r * 0.5, depth / 2 + 0.009, "accent"));
  for (const sz of [-1, 1]) parts.push(alongX(0.02, width * 1.02, 0, 0.04, sz * (depth / 2 - 0.05), "accent"));
  parts.push(P(cyl(0.02, 0.12, 10), -width / 2 - 0.03, height * 0.3, -depth * 0.2, "metal"));
  if (big) parts.push(P(box(width * 0.9, 0.03, depth * 0.9), 0, height + 0.015, 0, "accent"));
  return parts;
}

/** 新风/通风机组：横长箱 + 圆形风口 ×2 + 检修盖板。 */
export function ventilationModel({ width, depth, height }: ModelSize): Part[] {
  const r = Math.min(height * 0.32, width * 0.12);
  const parts: Part[] = [P(box(width, height, depth), 0, height / 2, 0, "body"), P(box(width * 0.35, height * 0.85, 0.01), 0, height / 2, depth / 2 + 0.004, "accent")];
  for (const sx of [-1, 1]) parts.push(P(cyl(r, 0.05, 16), sx * width * 0.38, height / 2, depth / 2 + 0.02, "metal", { rotationX: Math.PI / 2 }));
  for (const sx of [-1, 1]) parts.push(P(box(0.03, 0.03, depth * 0.9), sx * (width / 2 - 0.06), height + 0.015, 0, "metal"));
  return parts;
}

/** 排气扇：方形面板 + 圆形护罩 + 扇叶十字（墙面/吊顶安装由目录决定）。 */
export function exhaustFanModel({ width, depth, height }: ModelSize): Part[] {
  const r = width * 0.38;
  return [
    P(box(width, height, depth * 0.4), 0, height / 2, 0, "body"),
    P(ring(r, 0.012), 0, height / 2, depth / 2 + 0.004, "accent", { rotationX: Math.PI / 2 }),
    P(cyl(r * 0.9, 0.004, 20), 0, height / 2, depth / 2 + 0.002, "glass", { rotationX: Math.PI / 2 }),
    P(box(r * 1.7, 0.006, 0.006), 0, height / 2, depth / 2 + 0.006, "accent"),
    P(box(0.006, 0.006, r * 1.7), 0, height / 2, depth / 2 + 0.006, "accent")
  ];
}

/** 风机盘管（吊顶式）：扁长箱 + 底面回风口格栅。 */
export function fanCoilModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [P(box(width, height, depth), 0, height / 2, 0, "body"), P(box(width * 0.92, 0.01, depth * 0.4), 0, -0.004, depth * 0.2, "accent")];
  const n = Math.max(6, Math.round(width / 0.08));
  for (let i = 0; i < n; i++) parts.push(P(box(0.01, 0.006, depth * 0.38), -width / 2 + 0.05 + (i / (n - 1)) * (width - 0.1), -0.008, depth * 0.2, "body"));
  parts.push(P(cyl(0.02, 0.1, 10), width * 0.3, height + 0.05, -depth * 0.2, "metal"));
  return parts;
}

/** 软水机：高瘦圆桶 + 顶部控制头 + 旁通管。 */
export function waterSoftenerModel({ width, height }: ModelSize): Part[] {
  const r = width / 2;
  return [
    P(cyl(r, height * 0.82, 20), 0, height * 0.41, 0, "body"),
    P(box(width * 0.9, height * 0.18, width * 0.7), 0, height * 0.91, 0, "accent"),
    P(box(width * 0.4, height * 0.08, 0.008), 0, height * 0.91, width * 0.35 + 0.004, "glass"),
    P(cyl(0.014, height * 0.7, 8), r + 0.03, height * 0.35, 0, "metal")
  ];
}

/** 缓冲水箱：立式大圆罐 + 顶底封头 + 侧面温度表。 */
export function bufferTankModel({ width, height }: ModelSize): Part[] {
  const r = width / 2;
  return [
    P(cyl(r, height * 0.9, 24), 0, height * 0.47, 0, "body"),
    P(sph(r, 24), 0, height * 0.92, 0, "body"),
    P(sph(r * 0.9, 20), 0, 0.02, 0, "accent"),
    P(cyl(0.03, 0.02, 12), 0, height * 0.75, r + 0.008, "glass", { rotationX: Math.PI / 2 }),
    P(cyl(0.02, 0.1, 10), r * 0.6, height + 0.04, 0, "metal")
  ];
}

// ─────────────────────────── 能源 ───────────────────────────

/** 太阳能板：斜置的深蓝板 + 板面网格线 + 背面支架。 */
export function solarPanelModel({ width, depth, height }: ModelSize): Part[] {
  const tilt = 0.4;
  const parts: Part[] = [P(box(width, 0.03, depth), 0, height * 0.5, 0, "glass", { rotationX: tilt })];
  const cols = Math.max(3, Math.round(width / 0.5));
  const rows = Math.max(2, Math.round(depth / 0.5));
  for (let i = 1; i < cols; i++) parts.push(P(box(0.006, 0.004, depth), -width / 2 + (width / cols) * i, height * 0.5 + 0.017, 0, "accent", { rotationX: tilt }));
  for (let i = 1; i < rows; i++) parts.push(P(box(width, 0.004, 0.006), 0, height * 0.5 + 0.017, -depth / 2 + (depth / rows) * i, "accent", { rotationX: tilt }));
  parts.push(P(box(width * 0.95, 0.02, depth * 0.95), 0, height * 0.5 - 0.02, 0, "metal", { rotationX: tilt }));
  // 支架：前矮后高两根腿
  parts.push(P(box(0.03, height * 0.35, 0.03), -width * 0.4, height * 0.17, depth * 0.35, "metal"));
  parts.push(P(box(0.03, height * 0.35, 0.03), width * 0.4, height * 0.17, depth * 0.35, "metal"));
  parts.push(P(box(0.03, height * 0.8, 0.03), -width * 0.4, height * 0.4, -depth * 0.35, "metal"));
  parts.push(P(box(0.03, height * 0.8, 0.03), width * 0.4, height * 0.4, -depth * 0.35, "metal"));
  return parts;
}

/** 逆变器：壁挂扁箱 + 散热鳍片 + 底部接线区 + 显示窗。 */
export function inverterModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [P(box(width, height, depth), 0, height / 2, 0, "body"), P(box(width * 0.4, height * 0.12, 0.008), -width * 0.22, height * 0.85, depth / 2 + 0.003, "glass")];
  const n = Math.max(6, Math.round(width / 0.04));
  for (let i = 0; i < n; i++) parts.push(P(box(0.012, height * 0.5, 0.015), width * 0.05 + (i / (n - 1)) * width * 0.4, height * 0.5, depth / 2 + 0.006, "accent"));
  parts.push(P(box(width * 0.9, height * 0.18, 0.01), 0, height * 0.12, depth / 2 + 0.004, "accent"));
  return parts;
}

/** 家用储能电池：立式扁箱 + 正面一条电量灯带 + 底座。 */
export function homeBatteryModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width * 1.05, 0.04, depth * 1.05), 0, 0.02, 0, "accent"),
    P(box(width, height - 0.04, depth), 0, height / 2 + 0.02, 0, "body"),
    P(box(width * 0.12, height * 0.7, 0.006), -width * 0.3, height * 0.45, depth / 2 + 0.002, "glass"),
    P(box(width * 0.3, height * 0.08, 0.008), width * 0.12, height * 0.85, depth / 2 + 0.003, "glass")
  ];
}

/** 充电桩：立柱式——桩身 + 屏幕 + 枪线（用一段弯管近似）+ 底座。 */
export function wallboxModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [
    P(box(width * 1.3, 0.04, depth * 1.3), 0, 0.02, 0, "accent"),
    P(box(width, height * 0.9, depth), 0, height * 0.45 + 0.04, 0, "body"),
    P(box(width * 0.6, height * 0.25, 0.008), 0, height * 0.8, depth / 2 + 0.004, "glass"),
    P(ring(width * 0.3, 0.012, Math.PI), width * 0.55, height * 0.45, 0, "accent", { rotationY: Math.PI / 2 }),
    P(cyl(0.014, height * 0.4, 8), width * 0.55, height * 0.45, 0, "accent"),
    P(box(0.04, 0.08, 0.05), width * 0.55, height * 0.68, 0, "body")
  ];
  return parts;
}

/** 电表/能源监测：小方盒 + 透明翻盖 + 显示窗。 */
export function meterModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, height, depth), 0, height / 2, 0, "body"),
    P(box(width * 0.9, height * 0.9, 0.01), 0, height / 2, depth / 2 + 0.004, "glass"),
    P(box(width * 0.5, height * 0.25, 0.006), 0, height * 0.7, depth / 2 + 0.008, "accent")
  ];
}

/** 配电箱：扁箱 + 可视化的几路断路器（小白块排两排）。 */
export function distributionBoxModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [P(box(width, height, depth), 0, height / 2, 0, "body"), P(box(width * 0.94, height * 0.9, 0.008), 0, height / 2, depth / 2 + 0.003, "glass")];
  const per = Math.max(4, Math.round(width / 0.025));
  for (const y of [height * 0.3, height * 0.7]) for (let i = 0; i < per; i++) {
    parts.push(P(box(0.016, height * 0.22, 0.012), -width / 2 + 0.03 + (i / (per - 1)) * (width - 0.06), y, depth / 2 + 0.008, "soft"));
  }
  return parts;
}

// ─────────────────────────── 新智能件 ───────────────────────────

/** 温控器：面板 + 大屏（比智慧屏多一圈旋钮边）。 */
export function thermostatModel(size: ModelSize): Part[] {
  return [...panelBase(size, 0, true), P(ring(Math.min(size.width, size.height) * 0.46, 0.006), 0, size.height / 2, size.depth / 2 + size.depth * 0.125 + 0.004, "accent", { rotationX: Math.PI / 2 })];
}

/** 可视对讲室内机：竖长屏 + 下方一个通话键。 */
export function intercomModel(size: ModelSize): Part[] {
  return [...panelBase({ ...size, height: size.height * 0.8 }, 0, true), ...panelBase({ ...size, height: size.height * 0.18, depth: size.depth * 0.8 }, 1, false).map((p) => ({ ...p, position: [p.position[0], 0, p.position[2]] as [number, number, number] }))];
}

/** 报警主机（键盘面板）：面板 + 小屏 + 数字键阵。 */
export function alarmPanelModel({ width, height, depth }: ModelSize): Part[] {
  const parts: Part[] = [...panelBase({ width, height, depth }, 0, true)];
  parts[1] = P(box(width * 0.85, height * 0.3, depth * 0.25), 0, height * 0.78, depth * 0.625, "glass");
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    parts.push(P(box(width * 0.18, height * 0.1, depth * 0.25), (c - 1) * width * 0.24, height * 0.45 - r * height * 0.14, depth * 0.625, "soft"));
  }
  return parts;
}

/** 警报器：圆饼 + 顶部一圈红色灯带 + 中心喇叭网。 */
export function sirenModel(size: ModelSize): Part[] {
  return [
    ...sensorShell(size, true, "accent"),
    P(ring(size.width * 0.42, 0.006), 0, size.height * 0.98, 0, "accent"),
    P(cyl(size.width * 0.3, 0.004, 16), 0, size.height * 1.1, 0, "glass")
  ];
}

/** 电动卷帘：顶部的圆辊 + 垂下的帘布（布的高度按 depth 给）。帘布与底杆是"布"，开合时绕辊轴向上卷。 */
export function blindModel({ width, height, depth }: ModelSize): Part[] {
  const rollR = Math.min(0.05, height * 0.3);
  const cloth: Pick<Part, "cloth"> = { cloth: { axis: "y", origin: [0, height - rollR, 0] } };
  return [
    alongX(rollR, width, 0, height - rollR, 0, "body"),
    P(box(width * 0.96, height - rollR * 2 - 0.02, 0.008), 0, (height - rollR * 2) / 2 + 0.01, 0, "soft", cloth),
    P(box(width * 0.96, 0.02, 0.012), 0, 0.012, 0, "accent", cloth),
    P(box(0.01, height - rollR * 2, 0.012), -width / 2 + 0.005, (height - rollR * 2) / 2, 0, "accent", cloth),
    P(box(0.01, height - rollR * 2, 0.012), width / 2 - 0.005, (height - rollR * 2) / 2, 0, "accent", cloth)
  ];
}

/** 电动百叶：顶盒 + 一排斜叶片 + 底杆。叶片与底杆是"布"，开合时向上收进顶盒。 */
export function shutterModel({ width, height }: ModelSize): Part[] {
  const cloth: Pick<Part, "cloth"> = { cloth: { axis: "y", origin: [0, height - 0.06, 0] } };
  const parts: Part[] = [P(box(width, 0.06, 0.06), 0, height - 0.03, 0, "body")];
  const n = Math.max(6, Math.round((height - 0.08) / 0.05));
  for (let i = 0; i < n; i++) {
    parts.push(P(box(width * 0.96, 0.004, 0.045), 0, 0.04 + (i / (n - 1)) * (height - 0.12), 0, "accent", { rotationX: 0.5, ...cloth }));
  }
  parts.push(P(box(width * 0.96, 0.02, 0.03), 0, 0.01, 0, "body", cloth));
  return parts;
}

/** 窗帘伴侣（机器人）：卡在轨道上的小方盒 + 顶部挂钩。 */
export function curtainBotModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width * 0.3, height * 0.25, depth * 0.4), 0, height * 0.875, 0, "metal"),
    P(box(width, height * 0.75, depth), 0, height * 0.375, 0, "body"),
    P(box(width * 0.5, height * 0.3, 0.006), 0, height * 0.45, depth / 2 + 0.003, "glass")
  ];
}

/** 车库门电机：导轨 + 吊在天花板上的电机箱 + 灯。 */
export function garageOpenerModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [
    P(box(0.03, 0.03, depth * 0.6), 0, height - 0.015, -depth * 0.2, "metal"),
    P(box(width, height * 0.5, depth * 0.4), 0, height - height * 0.25 - 0.03, depth * 0.1, "body"),
    P(box(width * 0.3, 0.02, 0.04), 0, height - height * 0.5 - 0.03, depth * 0.1 + depth * 0.1, "glass")
  ];
  for (const sx of [-1, 1]) parts.push(P(box(0.02, 0.1, 0.02), sx * width * 0.4, height - 0.05, depth * 0.1, "metal"));
  return parts;
}

/** 智能插座（墙插式，比普通插座厚、带一个指示灯）。 */
export function smartPlugModel(size: ModelSize): Part[] {
  return [...puckModel(size, "glass", false), P(box(size.width * 0.12, 0.004, size.depth * 0.12), 0, size.height * 0.6, size.depth * 0.5 + 0.002, "accent")];
}

/** 水阀/燃气阀执行器：一段圆管 + 装在管上的小盒 + 手轮。 */
export function valveModel({ width, depth, height }: ModelSize): Part[] {
  const r = Math.min(height * 0.35, width * 0.15);
  return [
    alongX(r, width, 0, height / 2, 0, "metal"),
    P(box(width * 0.4, height * 0.9, depth * 0.6), 0, height * 0.5, 0, "body"),
    P(ring(r * 0.9, 0.01), 0, height * 0.95, 0, "accent"),
    P(cyl(0.004, 0.01, 8), 0, height * 0.6, depth * 0.3 + 0.004, "glass", { rotationX: Math.PI / 2 })
  ];
}

/** 红外万能遥控：小圆饼 + 顶部红外窗。 */
export function irHubModel(size: ModelSize): Part[] {
  return [...puckModel(size, "glass", false), P(ring(size.width * 0.42, 0.006), 0, size.height + size.height * 0.03, 0, "accent")];
}

/** 智能音箱（圆筒带网罩）：圆身 + 顶部指示环。 */
export function smartSpeakerModel({ width, height }: ModelSize): Part[] {
  return [P(cyl(width / 2, height, 22), 0, height / 2, 0, "soft"), P(ring(width * 0.4, 0.006), 0, height + 0.002, 0, "accent"), P(cyl(width * 0.3, 0.004, 16), 0, height + 0.001, 0, "body")];
}

/** 带屏智能音箱/智能屏（桌面款）：斜面屏 + 底座。 */
export function smartDisplayModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, 0.02, depth), 0, 0.01, 0, "body"),
    P(box(width, height * 0.8, 0.02), 0, height * 0.5, -depth * 0.1, "body", { rotationX: -0.2 }),
    P(box(width * 0.92, height * 0.72, 0.008), 0, height * 0.5, -depth * 0.1 + 0.012, "glass", { rotationX: -0.2 }),
    P(box(width * 0.6, 0.04, depth * 0.5), 0, height * 0.08, depth * 0.2, "soft")
  ];
}

/** 宠物喂食器：料斗（上宽下收）+ 底部食盆 + 出粮口。 */
export function petFeederModel({ width, depth, height }: ModelSize): Part[] {
  return [
    P(box(width, height * 0.55, depth), 0, height * 0.275, 0, "body"),
    P(cone(width * 0.5, width * 0.38, height * 0.4, 16), 0, height * 0.75, 0, "glass"),
    P(cyl(width * 0.3, 0.004, 16), 0, height + 0.002, 0, "accent"),
    P(box(width * 0.3, 0.08, 0.02), 0, height * 0.12, depth / 2 + 0.01, "accent"),
    P(cone(width * 0.25, width * 0.2, 0.03, 14), 0, 0.015, depth / 2 + width * 0.25, "metal")
  ];
}

/** 香薰机（智能款）：圆身 + 顶部出雾口 + 一圈氛围灯。 */
export function scentDiffuserModel({ width, height }: ModelSize): Part[] {
  return [P(cyl(width / 2, height * 0.85, 18), 0, height * 0.425, 0, "body"), P(cyl(width * 0.15, height * 0.15, 10), 0, height * 0.925, 0, "accent"), P(ring(width * 0.46, 0.004), 0, 0.004, 0, "accent")];
}

/** 扫地机器人（这里借用给割草机）：扁圆 + 顶部激光塔/把手。 */
export function robotMowerModel({ width, height }: ModelSize): Part[] {
  return [P(cyl(width / 2, height * 0.85, 24), 0, height * 0.425, 0, "body"), P(cyl(width * 0.2, height * 0.15, 14), 0, height * 0.925, 0, "accent"), P(box(width * 0.5, 0.02, 0.03), 0, height * 0.86, -width * 0.3, "soft")];
}

/** Wi-Fi AP（吸顶圆盘）：扁圆 + 中心指示灯。 */
export function wifiApModel({ width, height }: ModelSize): Part[] {
  return [P(cyl(width / 2, height, 24), 0, height / 2, 0, "body"), P(cyl(width * 0.12, 0.004, 12), 0, -0.002, 0, "accent"), P(ring(width * 0.4, 0.003), 0, -0.001, 0, "accent")];
}

/** NAS：扁箱体 + 前面几块盘位抽屉 + 状态灯。 */
export function nasModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [P(box(width, height, depth), 0, height / 2, 0, "body")];
  const bays = Math.max(2, Math.round(height / 0.035));
  for (let i = 0; i < bays; i++) parts.push(P(box(width * 0.85, height / bays * 0.8, 0.012), -width * 0.04, (height / bays) * (i + 0.5), depth / 2 + 0.004, "accent"));
  parts.push(P(box(0.006, height * 0.6, 0.006), width * 0.42, height / 2, depth / 2 + 0.004, "glass"));
  return parts;
}

/** 服务器机柜：高黑柜 + 前门网格 + 几台设备灯条。 */
export function serverRackModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [P(box(width, height, depth), 0, height / 2, 0, "glass")];
  const n = Math.max(4, Math.round(height / 0.25));
  for (let i = 0; i < n; i++) parts.push(P(box(width * 0.6, 0.004, 0.006), -width * 0.12, 0.2 + i * ((height - 0.4) / n), depth / 2 + 0.004, "accent"));
  parts.push(P(box(width * 0.95, height * 0.95, 0.006), 0, height / 2, depth / 2 + 0.002, "metal"));
  return parts;
}

/** UPS：矮黑箱 + 前面板显示屏 + 一排接口。 */
export function upsModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [P(box(width, height, depth), 0, height / 2, 0, "glass"), P(box(width * 0.3, height * 0.3, 0.006), -width * 0.28, height * 0.7, depth / 2 + 0.003, "accent")];
  for (let i = 0; i < 4; i++) parts.push(P(cyl(0.012, 0.006, 10), width * 0.05 + i * width * 0.12, height * 0.3, depth / 2 + 0.003, "metal", { rotationX: Math.PI / 2 }));
  return parts;
}

/** 能源监测仪（DIN 导轨式）：窄长盒 + 显示窗 + 下方导轨卡扣。 */
export function energyMonitorModel({ width, depth, height }: ModelSize): Part[] {
  return [P(box(width, height * 0.8, depth), 0, height * 0.6, 0, "body"), P(box(width * 0.7, height * 0.3, 0.006), 0, height * 0.7, depth / 2 + 0.003, "glass"), P(box(width * 0.9, height * 0.15, depth * 0.5), 0, height * 0.1, 0, "metal")];
}

/** 灌溉控制器：户外圆角盒 + 面板屏 + 底部一排电磁阀。 */
export function irrigationControllerModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [P(box(width, height * 0.7, depth), 0, height * 0.65, 0, "body"), P(box(width * 0.7, height * 0.3, 0.008), 0, height * 0.75, depth / 2 + 0.003, "glass")];
  const n = Math.max(2, Math.round(width / 0.05));
  for (let i = 0; i < n; i++) parts.push(P(cyl(0.014, height * 0.25, 10), -width / 2 + (width / n) * (i + 0.5), height * 0.12, 0, "metal"));
  return parts;
}
