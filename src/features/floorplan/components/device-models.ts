/**
 * 智能家居设备的程序化建模（易来产品线 + 通用智能设备）。
 *
 * 与 furniture-models.ts 分开放：家具靠"轮廓"辨识（床有床头、沙发有扶手），
 * 设备靠"比例 + 关键特征"辨识（开关是 86 方块 + 按键、智慧屏是竖长屏 + 亮屏、
 * 传感器是带观察窗的小圆饼）。两套建模思路不同，混在一个文件里两边都难维护。
 *
 * 建模约定（与家具一致）：
 * - 原点在物件自身中心下方，y=0 为地面；贴墙/吸顶件的抬升由调用方按
 *   catalog 的 mountHeight/mount 处理，模型只负责"朝向室内的一面是正面（+z）"。
 * - 返回零件列表，材质由调用方按槽位分配（body/soft/accent/glass）。
 * - 设备普遍只有几厘米，圆角半径按最小边取，薄到一定值直接直角。
 */
import { BoxGeometry, CylinderGeometry, SphereGeometry, TorusGeometry, type BufferGeometry } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

import type { MaterialSlot, ModelSize, Part } from "./furniture-models";

const box = (w: number, h: number, d: number): BufferGeometry => {
  const width = Math.max(0.004, w);
  const height = Math.max(0.004, h);
  const depth = Math.max(0.004, d);
  const radius = Math.min(width, height, depth) * 0.18;
  if (radius < 0.002) return new BoxGeometry(width, height, depth);
  return new RoundedBoxGeometry(width, height, depth, 2, radius);
};
const cyl = (r: number, h: number, segments = 16): BufferGeometry => new CylinderGeometry(r, r, Math.max(0.004, h), segments);
const sph = (r: number, segments = 14): BufferGeometry => new SphereGeometry(r, segments, Math.max(6, segments / 2));

/**
 * 面板类设备的公共骨架：底壳 + 正面一层略高的"面板面" + 按键/屏幕。
 *
 * 市面上 86 型开关/情景面板/无线开关外形几乎一致，差异只在按键数与
 * 有没有屏；把公共部分抽出来，各个型号只描述自己的差异。
 */
export function panelBase({ width, height, depth }: ModelSize, keys: number, withScreen: boolean): Part[] {
  const parts: Part[] = [];
  // 底壳：贴墙的那一层，略大一点点形成边框
  parts.push({ geometry: box(width, height, depth), position: [0, height / 2, 0], slot: "body" });
  const faceDepth = depth * 0.25;
  const faceZ = depth / 2 + faceDepth / 2;
  if (withScreen) {
    // 屏幕几乎占满正面，只留 1.5mm 边框
    const bezel = Math.min(width, height) * 0.06;
    parts.push({ geometry: box(width - bezel * 2, height - bezel * 2, faceDepth), position: [0, height / 2, faceZ], slot: "glass" });
    return parts;
  }
  // 按键：竖向排列，键与键之间留缝
  const gap = height * 0.06;
  const keyH = (height - gap * (keys + 1)) / keys;
  const keyW = width - gap * 2;
  for (let index = 0; index < keys; index += 1) {
    const y = height - gap - keyH / 2 - index * (keyH + gap);
    parts.push({ geometry: box(keyW, keyH, faceDepth), position: [0, y, faceZ], slot: "soft" });
  }
  return parts;
}

/** 网关：扁圆饼 + 一圈呼吸灯 + 顶部指示点。 */
function gatewayModel({ width, height }: ModelSize): Part[] {
  const parts: Part[] = [];
  const r = width / 2;
  parts.push({ geometry: cyl(r, height, 20), position: [0, height / 2, 0], slot: "body" });
  // 呼吸灯环：略低于顶面的一圈
  parts.push({ geometry: new TorusGeometry(r * 0.78, Math.max(0.002, r * 0.05), 8, 28), position: [0, height * 0.92, 0], rotationX: Math.PI / 2, slot: "accent" });
  parts.push({ geometry: sph(r * 0.16), position: [0, height, 0], slot: "accent" });
  return parts;
}

/** 传感器公共骨架：扁圆/方壳 + 正面观察窗。 */
export function sensorShell(size: ModelSize, round: boolean, windowSlot: MaterialSlot): Part[] {
  const { width, height, depth } = size;
  const parts: Part[] = [];
  if (round) {
    parts.push({ geometry: cyl(width / 2, height, 18), position: [0, height / 2, 0], slot: "body" });
    parts.push({ geometry: cyl(width * 0.28, height * 0.2, 14), position: [0, height, 0], slot: windowSlot });
  } else {
    parts.push({ geometry: box(width, height, depth), position: [0, height / 2, 0], slot: "body" });
    parts.push({ geometry: box(width * 0.55, height * 0.55, depth * 0.25), position: [0, height / 2, depth / 2 + depth * 0.12], slot: windowSlot });
  }
  return parts;
}

/** 摄像头：底座 + 球机 + 镜头。 */
function cameraModel({ width, height, depth }: ModelSize): Part[] {
  const parts: Part[] = [];
  const base = Math.min(width, height * 0.5);
  parts.push({ geometry: box(width, height * 0.18, depth), position: [0, height * 0.09, 0], slot: "body" });
  const headR = base * 0.42;
  parts.push({ geometry: sph(headR), position: [0, height * 0.18 + headR, 0], slot: "body" });
  parts.push({ geometry: cyl(headR * 0.45, headR * 0.3, 14), position: [0, height * 0.18 + headR, headR * 0.92], rotationX: Math.PI / 2, slot: "glass" });
  return parts;
}

/** 窗帘电机：长圆柱 + 端盖 + 安装支架。 */
function curtainMotorModel({ width, height, depth }: ModelSize): Part[] {
  const parts: Part[] = [];
  const r = Math.min(height, depth) / 2;
  // 沿 x 轴横放的电机
  parts.push({ geometry: cyl(r, width * 0.82, 16), position: [0, height / 2, 0], rotationZ: Math.PI / 2, slot: "body" });
  parts.push({ geometry: cyl(r * 0.86, width * 0.18, 16), position: [width * 0.5 - width * 0.09, height / 2, 0], rotationZ: Math.PI / 2, slot: "accent" });
  return parts;
}

/**
 * 窗帘轨道：细长条 + 两端堵头，轨下挂一道帘幔。
 * 帘幔是示意高度（不画到地，免得在剖切视图里穿过地板），开合时横向收向两端——
 * 轨道本身没有"开合"可看，拖了滑杆立体图里得有东西动。
 */
function curtainTrackModel({ width, height, depth }: ModelSize): Part[] {
  // 轨道主体 + 两端堵头：单根盒子在 3D 里就是一条塑料条，堵头让它读成"轨道"
  const cap = 0.03;
  const parts: Part[] = [
    { geometry: box(width, height * 0.7, depth * 0.8), position: [0, height / 2, 0], slot: "body" },
    { geometry: box(cap, height, depth), position: [-width / 2 + cap / 2, height / 2, 0], slot: "accent" },
    { geometry: box(cap, height, depth), position: [width / 2 - cap / 2, height / 2, 0], slot: "accent" }
  ];
  const folds = 6;
  const foldW = width / folds;
  const drapeH = 0.32;
  for (let index = 0; index < folds; index += 1) {
    parts.push({
      geometry: box(foldW * 0.92, drapeH, depth * 0.5),
      position: [-width / 2 + foldW / 2 + index * foldW, -drapeH / 2, 0],
      slot: "soft",
      cloth: { axis: "x", origin: [index < folds / 2 ? -width / 2 : width / 2, 0, 0] }
    });
  }
  return parts;
}

/** 门锁：锁体条 + 把手 + 键盘面。 */
function smartLockModel({ width, height, depth }: ModelSize): Part[] {
  const parts: Part[] = [];
  parts.push({ geometry: box(width, height, depth), position: [0, height / 2, 0], slot: "body" });
  parts.push({ geometry: box(width * 0.7, height * 0.36, depth * 0.2), position: [0, height * 0.7, depth / 2 + depth * 0.1], slot: "glass" });
  // 把手横在下半部
  parts.push({ geometry: box(width * 1.1, height * 0.07, depth * 0.55), position: [0, height * 0.38, depth / 2 + depth * 0.3], slot: "accent" });
  return parts;
}

/** 门铃：方壳 + 圆按钮 + 摄像孔。 */
function doorbellModel({ width, height, depth }: ModelSize): Part[] {
  const parts: Part[] = [];
  parts.push({ geometry: box(width, height, depth), position: [0, height / 2, 0], slot: "body" });
  parts.push({ geometry: cyl(width * 0.42, depth * 0.3, 18), position: [0, height * 0.4, depth / 2 + depth * 0.15], rotationX: Math.PI / 2, slot: "accent" });
  parts.push({ geometry: sph(width * 0.1), position: [0, height * 0.78, depth / 2], slot: "glass" });
  return parts;
}

/** 插座：方壳 + 两孔 + 开关键。 */
function socketModel({ width, height, depth }: ModelSize): Part[] {
  const parts: Part[] = [];
  parts.push({ geometry: box(width, height, depth), position: [0, height / 2, 0], slot: "body" });
  const holeW = width * 0.1;
  parts.push({ geometry: box(holeW, holeW, depth * 0.2), position: [-width * 0.14, height * 0.55, depth / 2 + depth * 0.1], slot: "accent" });
  parts.push({ geometry: box(holeW, holeW, depth * 0.2), position: [width * 0.14, height * 0.55, depth / 2 + depth * 0.1], slot: "accent" });
  parts.push({ geometry: box(width * 0.5, height * 0.16, depth * 0.25), position: [0, height * 0.22, depth / 2 + depth * 0.12], slot: "soft" });
  return parts;
}

/** 路由器：扁盒 + 天线。 */
function routerModel({ width, height, depth }: ModelSize): Part[] {
  const parts: Part[] = [];
  parts.push({ geometry: box(width, height, depth), position: [0, height / 2, 0], slot: "body" });
  const antennaH = height * 1.6;
  for (const x of [-width * 0.36, 0, width * 0.36]) {
    parts.push({ geometry: cyl(Math.max(0.004, height * 0.07), antennaH, 10), position: [x, height + antennaH / 2, -depth * 0.35], slot: "accent" });
  }
  return parts;
}

/** 空调伴侣 / 魔方 / 旋钮：小方块 + 顶面特征。 */
export function puckModel(size: ModelSize, topSlot: MaterialSlot, knob: boolean): Part[] {
  const { width, height } = size;
  const parts: Part[] = [];
  parts.push({ geometry: box(width, height, width), position: [0, height / 2, 0], slot: "body" });
  if (knob) {
    parts.push({ geometry: cyl(width * 0.32, height * 0.35, 18), position: [0, height, 0], slot: topSlot });
  } else {
    parts.push({ geometry: box(width * 0.6, height * 0.06, width * 0.6), position: [0, height, 0], slot: topSlot });
  }
  return parts;
}

/** 家具库中没有的新增家居件，按外形复用已有思路。 */
export function simpleBoxModel({ width, depth, height }: ModelSize, slot: MaterialSlot = "body"): Part[] {
  return [{ geometry: box(width, height, depth), position: [0, height / 2, 0], slot }];
}

/** 带柱腿的台类：台面 + 四腿（餐桌/中岛/边几/梳妆台）。 */
export function leggedTableModel({ width, depth, height }: ModelSize, topSlot: MaterialSlot): Part[] {
  const parts: Part[] = [];
  const topT = Math.max(0.03, height * 0.06);
  parts.push({ geometry: box(width, topT, depth), position: [0, height - topT / 2, 0], slot: topSlot });
  const legR = Math.max(0.018, Math.min(width, depth) * 0.04);
  const inset = legR * 1.6;
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    parts.push({ geometry: cyl(legR, height - topT, 10), position: [sx * (width / 2 - inset), (height - topT) / 2, sz * (depth / 2 - inset)], slot: "body" });
  }
  return parts;
}

/**
 * 设备建模入口。未知类型返回 null，由调用方回落到家具库的通用盒。
 * 返回 null 而不是空数组：空数组会让设备彻底消失，通用盒至少能表明"这里有个东西"。
 */
export function buildDeviceParts(type: string, size: ModelSize): Part[] | null {
  switch (type) {
    case "gateway":
      return gatewayModel(size);
    case "smart-switch":
      return panelBase(size, 1, false);
    case "smart-switch-3":
      return panelBase(size, 3, false);
    case "wireless-switch":
      return panelBase(size, 1, false);
    case "scene-panel":
      return panelBase(size, 4, false);
    case "smart-panel":
    case "full-screen-panel":
      return panelBase(size, 0, true);
    case "motion-sensor":
    case "presence-sensor":
      return sensorShell(size, true, "glass");
    case "door-sensor":
      return sensorShell(size, false, "accent");
    case "temp-sensor":
    case "light-sensor":
      return sensorShell(size, true, "body");
    case "water-sensor":
      return sensorShell(size, true, "accent");
    case "smoke-alarm":
    case "gas-alarm":
      return sensorShell(size, true, "body");
    case "curtain-motor":
      return curtainMotorModel(size);
    case "curtain-track":
      return curtainTrackModel(size);
    case "camera":
      return cameraModel(size);
    case "doorbell":
      return doorbellModel(size);
    case "smart-lock":
      return smartLockModel(size);
    case "smart-socket":
      return socketModel(size);
    case "router":
      return routerModel(size);
    case "ac-companion":
      return puckModel(size, "soft", false);
    case "cube-controller":
      return puckModel(size, "accent", false);
    case "knob-controller":
      return puckModel(size, "accent", true);
    case "dining-set":
    case "island":
      return leggedTableModel(size, "body");
    case "side-table":
    case "dressing-table":
      return leggedTableModel(size, "body");
    case "bunk-bed":
      return bunkBedModel(size);
    case "sectional-sofa":
      return sectionalSofaModel(size);
    // 柜类/长凳/音箱/烘干机不在设备库里建：交给 model-registry 的家族分派
    case "water-heater":
      return waterHeaterModel(size);
    case "purifier":
    case "humidifier":
      return puckModel({ ...size, height: size.height }, "soft", false);
    case "projector":
      return projectorModel(size);
    case "curtain":
      return curtainModel(size);
    case "vase":
      return vaseModel(size);
    case "floor-mirror":
      return floorMirrorModel(size);
    case "clock":
      return clockModel(size);
    default:
      return null;
  }
}

/** 双层床：两层床架 + 四根立柱 + 爬梯。 */
function bunkBedModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [];
  const post = Math.max(0.03, width * 0.05);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    parts.push({ geometry: box(post, height, post), position: [sx * (width / 2 - post / 2), height / 2, sz * (depth / 2 - post / 2)], slot: "body" });
  }
  for (const y of [height * 0.28, height * 0.72]) {
    parts.push({ geometry: box(width - post * 2, height * 0.08, depth - post * 2), position: [0, y, 0], slot: "soft" });
  }
  // 爬梯：靠一侧的两根竖杆
  const ladderX = width / 2 - post * 1.5;
  for (const sz of [-0.12, 0.12]) {
    parts.push({ geometry: cyl(post * 0.35, height * 0.7, 8), position: [ladderX, height * 0.4, sz * depth], slot: "accent" });
  }
  return parts;
}

/** L 型沙发：主段 + 贵妃段。 */
function sectionalSofaModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [];
  const seatH = height * 0.42;
  const backH = height;
  const armW = width * 0.08;
  const backT = depth * 0.18;
  // 主段座箱
  parts.push({ geometry: box(width, seatH, depth - backT), position: [0, seatH / 2, backT / 2], slot: "body" });
  // 主段靠背
  parts.push({ geometry: box(width, backH, backT), position: [0, backH / 2, -depth / 2 + backT / 2], slot: "soft" });
  // 主段扶手
  parts.push({ geometry: box(armW, seatH + height * 0.16, depth - backT), position: [-width / 2 + armW / 2, (seatH + height * 0.16) / 2, backT / 2], slot: "body" });
  // 贵妃段：从右侧向前伸出
  const chaiseW = width * 0.32;
  const chaiseD = depth * 0.95;
  parts.push({ geometry: box(chaiseW, seatH, chaiseD), position: [width / 2 - chaiseW / 2, seatH / 2, depth / 2 - chaiseD / 2], slot: "body" });
  parts.push({ geometry: box(armW, seatH + height * 0.16, chaiseD), position: [width / 2 - armW / 2, (seatH + height * 0.16) / 2, depth / 2 - chaiseD / 2], slot: "body" });
  return parts;
}

/** 热水器：横/竖圆柱桶 + 底部进出水口。 */
function waterHeaterModel({ width, height }: ModelSize): Part[] {
  const parts: Part[] = [];
  const r = width / 2;
  parts.push({ geometry: cyl(r, height, 18), position: [0, height / 2, 0], slot: "body" });
  parts.push({ geometry: cyl(r * 0.5, height * 0.06, 14), position: [0, height, 0], slot: "accent" });
  parts.push({ geometry: sph(r * 0.14), position: [-r * 0.4, 0, r * 0.3], slot: "accent" });
  parts.push({ geometry: sph(r * 0.14), position: [r * 0.4, 0, r * 0.3], slot: "accent" });
  return parts;
}

/** 投影仪：扁盒 + 镜头筒 + 顶部对焦钮。 */
function projectorModel({ width, depth, height }: ModelSize): Part[] {
  const parts: Part[] = [];
  parts.push({ geometry: box(width, height, depth), position: [0, height / 2, 0], slot: "body" });
  parts.push({ geometry: cyl(height * 0.32, depth * 0.2, 14), position: [0, height / 2, depth / 2 + depth * 0.08], rotationX: Math.PI / 2, slot: "glass" });
  parts.push({ geometry: cyl(height * 0.18, height * 0.12, 12), position: [width * 0.28, height, 0], slot: "accent" });
  return parts;
}

/** 窗帘：波褶的垂布（对开：左半收向左端、右半收向右端）+ 窗帘盒。 */
function curtainModel({ width, height, depth }: ModelSize): Part[] {
  const parts: Part[] = [];
  const folds = 6;
  const foldW = width / folds;
  for (let index = 0; index < folds; index += 1) {
    const x = -width / 2 + foldW / 2 + index * foldW;
    const bulge = depth * (index % 2 === 0 ? 0.9 : 0.6);
    parts.push({
      geometry: box(foldW * 0.92, height, bulge),
      position: [x, height / 2, 0],
      slot: "soft",
      cloth: { axis: "x", origin: [index < folds / 2 ? -width / 2 : width / 2, 0, 0] }
    });
  }
  // 窗帘盒
  parts.push({ geometry: box(width + 0.08, height * 0.06, depth * 1.3), position: [0, height, 0], slot: "body" });
  return parts;
}

/** 花瓶：细颈瓶。 */
function vaseModel({ width, height }: ModelSize): Part[] {
  const r = width / 2;
  return [
    { geometry: cyl(r, height * 0.55, 16), position: [0, height * 0.275, 0], slot: "body" },
    { geometry: cyl(r * 0.42, height * 0.45, 14), position: [0, height * 0.775, 0], slot: "body" },
    { geometry: sph(r * 0.3), position: [0, height, 0], slot: "soft" }
  ];
}

/** 落地镜：薄板 + 斜支架。 */
function floorMirrorModel({ width, height, depth }: ModelSize): Part[] {
  return [
    { geometry: box(width, height, depth), position: [0, height / 2, 0], slot: "body" },
    { geometry: box(width * 0.86, height * 0.9, depth * 0.4), position: [0, height * 0.5, depth / 2 + depth * 0.1], slot: "glass" }
  ];
}

/** 挂钟：圆盘 + 指针。 */
function clockModel({ width, height }: ModelSize): Part[] {
  const r = Math.min(width, height) / 2;
  return [
    { geometry: cyl(r, 0.03, 24), position: [0, 0, 0], rotationX: Math.PI / 2, slot: "body" },
    { geometry: cyl(r * 0.82, 0.012, 24), position: [0, 0, 0.016], rotationX: Math.PI / 2, slot: "soft" },
    { geometry: box(r * 0.5, 0.012, 0.01), position: [r * 0.2, 0, 0.026], slot: "accent" },
    { geometry: box(0.012, r * 0.6, 0.01), position: [0, r * 0.28, 0.026], slot: "accent" }
  ];
}
