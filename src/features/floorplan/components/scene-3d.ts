// 户型 3D 场景：把米制几何转成 three.js 场景，WebGL 渲染。
//
// 为什么用 three.js 而不是继续用 SVG 画挤出面：
// SVG 里所有面都是平坦填充色，能调明度但调不出立体感——没有光照、没有阴影、
// 没有材质。社区头部插件（NeonPlan 3D、NextFloor、Floor3DX）全部走 WebGL，
// 一个 DirectionalLight + shadowMap 就能得到"看得进去"的空间。
//
// 本模块只负责「几何 → 场景」与「场景 → 相机」，不碰 DOM 生命周期；
// 宿主组件（geometry-card）管 canvas 创建、resize、动画帧。
import {
  AmbientLight,
  HemisphereLight,
  CylinderGeometry,
  CircleGeometry,
  BoxGeometry,
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  Object3D,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  CanvasTexture,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PointLight,
  Raycaster,
  SRGBColorSpace,
  Scene,
  Shape,
  ShapeGeometry,
  Sprite,
  SpriteMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
  PMREMGenerator,
  RepeatWrapping,
  type Texture
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

import { WALL_THICKNESS_M, r7, wallRect } from "../../../domain/floorplan/geometry";
import type { FloorplanGeometryLayer } from "../../../domain/floorplan/types";
import { furnitureCategory, lightCategory, type FurnitureFinish } from "../../../domain/floorplan/catalog";
import { relativeBrightness, type BoundEntityState } from "../../../domain/floorplan/entities";
import {
  assembleParts,
  emissiveMaterial,
  lightShadeGeometry,
  pendantCord,
  type MaterialSlot
} from "./furniture-models";
import { buildModel } from "./model-registry";

/**
 * 剖切墙高度。
 *
 * 这个值同时决定三件事：墙画多高、相机退多远、光源放多高。
 * 1.0m 时台灯/落地灯/吸顶灯的灯罩全在墙顶之上，看起来是"浮在空中的球"；
 * 抬到 1.6m 能包住绝大多数家具，同时留着 45° 俯视时仍能看进去。
 */
export const CUT_WALL_HEIGHT_M = 1.6;
/**
 * 不剖切时的整层墙高（米）。
 *
 * 2.7m 是住宅净高的常见值。这个模式存在的意义是"站在屋外看这栋房子"，
 * 墙顶要盖过门洞（2.05m）和窗顶，否则看起来还是被削平的一圈矮栏。
 */
export const FULL_WALL_HEIGHT_M = 2.7;
/** 房名牌浮在剖切墙顶之上的高度（米）。相机取景要把这段算进画面。 */
const LABEL_LIFT_M = 0.16;
/** 近墙剖切到最透时的墙面 / 端面不透明度。 */
/**
 * 近墙剖切的不透明度：按舞台底色分两套。
 *
 * 半透明墙的最终颜色是 `墙色 × opacity + 背景 × (1-opacity)`。
 * 浅色舞台（仪表盘卡片，背景接近白）上 0.22 足够——透出来的仍是浅色，
 * 墙读作"玻璃"；同样的 0.22 放到深色舞台（编辑器 3D 弹窗，#262a32）
 * 上，透出来的是深灰，四面近墙变成一圈发黑的玻璃板，整个户型像被烟熏过。
 *
 * 所以深底要把不透明度提到 0.72：既能让视线看进屋里（0.28 的透光仍然够读
 * 家具轮廓），墙本身又保留实体感。这是"同一份几何喂两种舞台"必须付的账。
 */
const NEAR_WALL_FACE_OPACITY_LIGHT = 0.22;
const NEAR_WALL_FACE_OPACITY_DARK = 0.72;
const NEAR_WALL_END_OPACITY_LIGHT = 0.55;
const NEAR_WALL_END_OPACITY_DARK = 0.82;

/**
 * 家具高度（米）的兜底表。
 * 正常路径是读品类目录的 `height`（与编辑器下拉里看到的尺寸是同一份数据），
 * 这里只给目录里没有的 key 一个合理值，避免未登记类型在 3D 里塌成薄片。
 */
const FURNITURE_HEIGHT_M: Record<string, number> = {
  bed: 0.5,
  sofa: 0.75,
  table: 0.72,
  tv: 0.42,
  cabinet: 0.85,
  plant: 0.55,
  other: 0.45
};

/** 取某品类的高度：目录优先，其次兜底表。 */

function furnitureHeight(type: string): number {
  return furnitureCategory(type).height ?? FURNITURE_HEIGHT_M[type] ?? FURNITURE_HEIGHT_M.other;
}

/** 场景配色：跟随 Yeelight 主题变量，由宿主传入实际色值。 */
export type ScenePalette = {
  floor: string;
  floorLit: string;
  wall: string;
  wallEdge: string;
  furniture: string;
  furnitureEdge: string;
  background: string;
  door: string;
  window: string;
};

/** 从 CSS 变量读色值；读不到回退到给定默认。 */
/**
 * 把一个 CSS 变量解析成 THREE 能懂的 `rgb(r, g, b)` 字符串。
 *
 * 为什么不直接把变量值丢给 `new Color()`：
 * 调色板里大量用了 `color-mix(in srgb, a 88%, b)`，而 three 的
 * `Color.setStyle` 只认 hex / rgb() / rgba() / hsl() / 颜色名，
 * **完全不认识 color-mix()**。解析失败不报错、静默退化成白色，
 * 于是所有材质全变成一片灰白——这就是前几轮怎么调光都"发灰"的真凶。
 *
 * 正确做法是交给浏览器自己解析：临时元素上把变量赋给 `color`，
 * 再把计算值读回来，此时已经是 `rgb(244, 241, 234)` 这样的标准形式。
 * 元素用完即弃，不进文档流。
 */
/**
 * 把"某房间第 i 条边、偏移 ratio 处"换算成世界坐标与朝向。
 * 门窗玻璃、门扇都要按这个落位，与墙体洞口共用同一套几何。
 */
function edgePlacement(
  polygon: Array<[number, number]>,
  edgeIndex: number,
  ratio: number,
  center: [number, number]
): { x: number; z: number; angle: number; length: number } | null {
  const a = polygon[edgeIndex];
  const b = polygon[(edgeIndex + 1) % polygon.length];
  if (!a || !b) return null;
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const length = Math.hypot(dx, dz);
  if (length <= 0.01) return null;
  return {
    x: a[0] - center[0] + dx * ratio,
    z: a[1] - center[1] + dz * ratio,
    angle: Math.atan2(dz, dx),
    length
  };
}

/** 两个颜色按比例混合，返回 `#rrggbb`；用于在 3D 里拉开明度档位。 */
function mixHex(a: string, b: string, ratio: number): string {
  const ca = new Color(a);
  const cb = new Color(b);
  return `#${ca.clone().lerp(cb, ratio).getHexString()}`;
}

/**
 * 相对亮度（WCAG 口径），用于决定叠在这块底色上该用深字还是浅字。
 *
 * 只看 `#rrggbb` / `rgb()` 两种形态即可——palette 里的颜色都经过
 * resolveColor 归一化，落到这里不会是 `color(srgb …)`。
 */
function relativeLuminance(color: string): number {
  const value = color.trim();
  let r = 255;
  let g = 255;
  let b = 255;
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(value);
  if (hex) {
    r = parseInt(hex[1].slice(0, 2), 16);
    g = parseInt(hex[1].slice(2, 4), 16);
    b = parseInt(hex[1].slice(4, 6), 16);
  } else if (rgb) {
    r = Number(rgb[1]);
    g = Number(rgb[2]);
    b = Number(rgb[3]);
  }
  const channel = (raw: number): number => {
    const v = Math.min(1, Math.max(0, raw / 255));
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function resolveColor(raw: string, fallback: string): string {
  const value = raw.trim();
  if (value.length === 0) return fallback;
  // 已经是 three 认识的格式就别绕一圈
  if (/^(#|rgb\(|rgba\(|hsl\(|hsla\()/i.test(value)) return value;
  const probe = document.createElement("span");
  probe.style.color = value;
  probe.style.display = "none";
  document.body.appendChild(probe);
  const resolved = getComputedStyle(probe).color;
  probe.remove();
  // 解析失败时 computed color 会退化成为默认的 rgb(0,0,0)，此时用兜底色更诚实
  if (!resolved || resolved === "rgb(0, 0, 0)") return fallback;
  return srgbToRgb(resolved);
}

/**
 * 程序化木地板贴图。
 *
 * 为什么非要贴图不可：纯色地面在 three 里就是一块均匀漫反射的板。
 * 无论怎么调光，它都只有一层亮度，眼睛立刻读成"白模"。
 * 真实地板的观感来自**板缝**和**板与板之间的色差**——
 * 这两样只能靠贴图给出，而下载真实木纹图会让产物多几百 KB。
 *
 * 这里用 canvas 现画：随机宽度的长条 + 每条独立的明度扰动 +
 * 一道细板缝，1024×1024 铺满 4m×4m，配合 anisotropy 后
 * 二三十平米的地面完全看不出重复。
 */
/**
 * 贴图缓存。
 *
 * 一张 canvas 贴图要画 1024×1024 的板条，重建一次十几毫秒；
 * 3D 每次改视角/改灯态都会重建 group，不缓存的话转一圈视角就卡成幻灯片。
 * 按色值缓存即可：同一主题下所有房间的地面颜色相同。
 */
const floorTextureCache = new Map<string, CanvasTexture>();

function floorTextureFor(baseHex: string): CanvasTexture {
  const cached = floorTextureCache.get(baseHex);
  if (cached) return cached;
  const made = makeFloorTexture(baseHex);
  floorTextureCache.set(baseHex, made);
  return made;
}

/**
 * 地板的法线贴图：让板缝在斜光下有真实凹凸，而不是只有颜色差。
 *
 * 做法：把板缝画成高度图的深线，再从高度图算法线（Sobel）。
 * 不用真实木纹法线图（几百 KB）而程序化生成，是为了保持"零外部资源、秒开"。
 */
function makeFloorNormalMap(): CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#808080";
    ctx.fillRect(0, 0, size, size);
    // 与地板贴图同一套板条节律（缩放 1/2）：每条高度 23~50px，板缝是深色线
    let y = 0;
    while (y < size) {
      const h = 23 + Math.random() * 27;
      ctx.fillStyle = `rgb(${128 + Math.round((Math.random() - 0.5) * 10)},128,255)`;
      ctx.fillRect(0, y, size, h);
      ctx.fillStyle = "rgb(70,70,255)";
      ctx.fillRect(0, y, size, 1);
      y += h;
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(1 / 3, 1 / 3);
  return texture;
}
const floorNormalCache: { texture: CanvasTexture | null } = { texture: null };
function floorNormalMap(): CanvasTexture {
  if (!floorNormalCache.texture) floorNormalCache.texture = makeFloorNormalMap();
  return floorNormalCache.texture;
}

/**
 * 墙面微噪点：极淡的颗粒，让大面积墙面在斜光下不是一块纯色。
 * 实际上 roughnessMap 比 colorMap 更有效——颗粒改变的是反光而不是颜色，
 * 这里把它做成 roughnessMap（灰度：越亮越粗糙）。
 */
function makeWallRoughnessMap(): CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const image = ctx.createImageData(size, size);
    for (let index = 0; index < image.data.length; index += 4) {
      const value = 150 + Math.round((Math.random() - 0.5) * 40);
      image.data[index] = value;
      image.data[index + 1] = value;
      image.data[index + 2] = value;
      image.data[index + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(1 / 1.2, 1 / 1.2);
  return texture;
}
const wallRoughnessCache: { texture: CanvasTexture | null } = { texture: null };
function wallRoughnessMap(): CanvasTexture {
  if (!wallRoughnessCache.texture) wallRoughnessCache.texture = makeWallRoughnessMap();
  return wallRoughnessCache.texture;
}

function makeFloorTexture(baseHex: string): CanvasTexture {
  const size = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const base = new Color(baseHex);
    ctx.fillStyle = `#${base.getHexString()}`;
    ctx.fillRect(0, 0, size, size);
    // 板条：横向排列，每条高度随机、颜色在基础色上下浮动
    let y = 0;
    while (y < size) {
      const h = 46 + Math.random() * 54;
      const shift = (Math.random() - 0.5) * 0.16;
      const plank = base.clone();
      plank.offsetHSL(0, 0, shift);
      ctx.fillStyle = `#${plank.getHexString()}`;
      ctx.fillRect(0, y, size, h);
      // 板缝：一条很细的深线，是"这是地板"的唯一线索
      ctx.fillStyle = "rgba(0,0,0,0.10)";
      ctx.fillRect(0, y, size, 2);
      // 板内木纹：几条更浅的细横线
      ctx.strokeStyle = `rgba(255,255,255,${0.03 + Math.random() * 0.03})`;
      ctx.lineWidth = 1;
      for (let k = 0; k < 3; k += 1) {
        const yy = y + 8 + Math.random() * (h - 16);
        ctx.beginPath();
        ctx.moveTo(0, yy);
        ctx.bezierCurveTo(size * 0.3, yy + 2, size * 0.6, yy - 2, size, yy);
        ctx.stroke();
      }
      y += h;
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  // 一张贴图铺 3m×3m：太小会看出方格重复，太大板条粗得像甲板
  texture.repeat.set(1 / 3, 1 / 3);
  return texture;
}

/**
 * 把 `color(srgb 0.7 0.7 0.7 / 0.5)` 转成 `rgba(179, 179, 179, 0.5)`。
 *
 * 浏览器解析 `color-mix()` 后给出的是 CSS Color 4 的 `color(srgb …)` 形式，
 * 而 three 的 `Color.setStyle` 只认 hex / rgb() / rgba() / hsl() / 颜色名，
 * **同样不认识 `color(srgb …)`**——少转这一层，前面那步等于白做，
 * 材质照样退化成白色。
 */
function srgbToRgb(value: string): string {
  const match = /^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)$/i.exec(
    value.trim()
  );
  if (!match) return value;
  const to255 = (channel: string): number => Math.round(Math.min(1, Math.max(0, Number(channel))) * 255);
  const alpha = match[4] === undefined ? 1 : Math.min(1, Math.max(0, Number(match[4])));
  if (alpha >= 1) return `rgb(${to255(match[1])}, ${to255(match[2])}, ${to255(match[3])})`;
  return `rgba(${to255(match[1])}, ${to255(match[2])}, ${to255(match[3])}, ${alpha})`;
}

export function readPalette(host: HTMLElement): ScenePalette {
  const style = getComputedStyle(host);
  const read = (name: string, fallback: string): string => {
    const value = style.getPropertyValue(name).trim();
    return resolveColor(value, fallback);
  };
  // 3D 需要和 2D 不同的色阶。
  //
  // 2D 是正俯视的线框图，底色必须浅、线必须深，才看得清墙和门窗；
  // 3D 有真实光照，如果墙、地、家具都是同一档浅色，光打得再准也只剩
  // 一层色调——这是"看起来像白模"的根本原因，不是光的问题。
  // 所以这里从 2D 的变量派生出**三档明确分离的明度**：
  //   墙（最亮，浅暖白）> 地面（中，木色）> 家具（更深，实木/布艺）
  const wallBase = read("--fp-room", "#f4f1ea");
  const floorBase = read("--fp-room", "#f4f1ea");
  const lineBase = read("--fp-line", "#68707a");
  // 家具：从墙面往下压三成明度，再加一点线色的灰，得到"实木"的沉感
  // 家具压到明显比墙深：0.55 的混比只得到浅灰，家具还是一团白。
  // 乘系数再压一遍，木器才有"实木"的沉感。
  const furnitureBase = mixHex(mixHex(wallBase, lineBase, 0.78), "#000000", 0.12);
  return {
    floor: floorBase,
    floorLit: read("--fp-lit", "#f6a400"),
    wall: read("--fp-wall-solid", "#c8c8c8"),
    // 变量名写 --fp-primary-text 是笔误：调色板里从来没有这个变量，
    // 一直落在兜底值 #3a3a3a 上。真正的主文字色是 --primary-text-color。
    wallEdge: read("--primary-text-color", "#3a3a3a"),
    furniture: read("--fp-fill", "#e2e2e2"),
    furnitureEdge: read("--fp-line", "#9a9a9a"),
    background: read("--fp-stage", "#eceff3"),
    door: read("--fp-line", "#9a9a9a"),
    window: read("--fp-window", "#a8c4d8")
  };
}

/**
 * 米制平面坐标 → three 世界坐标。
 *
 * 户型 y 轴向下（SVG 习惯），three 的 y 轴向上。所以：
 * 平面 (x, y) → 世界 (x - cx, 高度, y - cy)，再整体平移到原点居中。
 */
function toWorld(x: number, y: number, height: number, center: [number, number]): Vector3 {
  return new Vector3(x - center[0], height, y - center[1]);
}

/** 楼层层级包围盒中心，用于把模型摆到相机前方。 */
function layerCenter(layer: FloorplanGeometryLayer): [number, number] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const room of layer.rooms) {
    minX = Math.min(minX, room.bounds.minX);
    minY = Math.min(minY, room.bounds.minY);
    maxX = Math.max(maxX, room.bounds.maxX);
    maxY = Math.max(maxY, room.bounds.maxY);
  }
  if (!Number.isFinite(minX)) return [0, 0];
  return [r7((minX + maxX) / 2), r7((minY + maxY) / 2)];
}

/** 楼层整体尺寸（米），相机距离按它自适应。 */
export function layerSize(layer: FloorplanGeometryLayer): { width: number; depth: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const room of layer.rooms) {
    minX = Math.min(minX, room.bounds.minX);
    minY = Math.min(minY, room.bounds.minY);
    maxX = Math.max(maxX, room.bounds.maxX);
    maxY = Math.max(maxY, room.bounds.maxY);
  }
  if (!Number.isFinite(minX)) return { width: 1, depth: 1 };
  return { width: Math.max(0.5, maxX - minX), depth: Math.max(0.5, maxY - minY) };
}

/**
 * 建一层楼的可视化组。
 *
 * litRoomIds 里的房间地板换成暖色并抬高一点点（避免与普通地板 z-fighting）。
 * 家具用 BoxGeometry 近似体块——3D 里能认出"这里有张床"就够了，
 * 精细模型属于 GLB 资源路线，不在 JSON 户型格式的范围内。
 */
/** 关灯时灯罩的颜色：拿墙面与地面的中值，像个没点亮的瓷罩。 */
function shadeGeometryColor(palette: ScenePalette): string {
  // lerp 是就地修改，必须 clone：直接对 palette 的 Color 调 lerp 会把它改掉，
  // 之后所有墙/地面的材质都跟着变色（关灯时整屋泛灰的元凶）。
  const wall = new Color(palette.wall).clone();
  const floor = new Color(palette.floor).clone();
  return `#${wall.lerp(floor, 0.35).getHexString()}`;
}

export function buildFloorGroup(
  layer: FloorplanGeometryLayer,
  palette: ScenePalette,
  litRoomIds: Set<string>,
  labels: Map<string, string> = new Map(),
  yawDeg = 30,
  /**
   * 家具 id → 绑定实体的实时状态。
   *
   * 传 id 而不是实体 id：户型文档里的家具 id 是稳定的，
   * 而实体 id 会被用户改，渲染层用家具 id 查状态可以避免整图重建。
   */
  boundStates: Map<string, BoundEntityState> | null = null,
  /**
   * 俯仰角（度）。90 = 正俯视。低角度时看得到门洞/窗洞的侧壁，
   * 需要立挺包边；俯视时立挺只会在浅色墙上留一条条短竖线。按角度决定画不画。
   */
  pitchDeg = 45,
  /**
   * 墙画多高（米）。默认剖切高度；传整层全高就得到"没有剖切"的完整房间。
   *
   * 为什么作为参数而不是事后缩放：3D 预览里曾用 `mesh.scale.y = 2.6/1.6`
   * 把整组拉伸，墙变高的同时把家具、门窗、灯具一起拉长了 1.6 倍——
   * 椅子变凳子、门变竖条。墙高必须参与建几何，不能事后缩放。
   * 门洞 2.05m / 窗台高这些绝对尺寸也跟着走：墙不低于洞口时洞口才成立。
   */
  wallHeightM: number = CUT_WALL_HEIGHT_M
): Group {
  const group = new Group();
  // 全高模式下不能用"墙顶"当地板/贴图的参考平面，统一走这个局部量
  const wallH = Math.max(0.4, wallHeightM);
  const center = layerCenter(layer);
  const extent = layerSize(layer);
  // 近墙剖切强度按舞台明暗二选一（见 NEAR_WALL_FACE_OPACITY_* 的注释）
  const darkStage = relativeLuminance(palette.background) < 0.4;
  const nearFaceOpacity = darkStage ? NEAR_WALL_FACE_OPACITY_DARK : NEAR_WALL_FACE_OPACITY_LIGHT;
  const nearEndOpacity = darkStage ? NEAR_WALL_END_OPACITY_DARK : NEAR_WALL_END_OPACITY_LIGHT;
  // 低于 55° 时视角已经"进到屋里"，立挺是门/窗的语言；高于 55° 是看平面，立挺只剩干扰
  const showJambs = pitchDeg < 55;

  // 地面压暗一档：亮色主题下 --fp-room 是接近纯白的暖白，
  // 直接拿来当地面会和墙、和背景糊成一片，整张图失去纵深。
  // 与墙的明度差是"看起来像张图"的基础。
  // 地面要比墙明显深一档，且明显偏暖——这是"木地板"与"白墙"的区分。
  // 只加 12% 暖色时两者明度几乎一样，整张图读起来还是一层米白。
  const floorTint = new Color(palette.floor)
    .clone()
    .lerp(new Color(palette.wallEdge).clone(), 0.18)
    .lerp(new Color("#b98f63").clone(), 0.30);
  const floorTexture = floorTextureFor(`#${floorTint.getHexString()}`);
  const floorMaterial = new MeshStandardMaterial({
    normalMap: floorNormalMap(),
    normalScale: new Vector2(0.35, 0.35),
    map: floorTexture,
    // 贴图已经带色，color 保持白色只做微调
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0
  });
  // 亮灯地面：直接拿 --fp-lit（饱和橙）会刷成一片橙钢板，
  // 与 2D 一致——地面只提一点暖，亮度信息交给自发光和标签。
  // 亮灯地面同样要带木纹贴图：否则灯一开地板就变回纯色平板，
  // 而绝大多数场景（灯全开）恰好都走这一支，等于贴图白做。
  const litMaterial = new MeshStandardMaterial({
    normalMap: floorNormalMap(),
    normalScale: new Vector2(0.35, 0.35),
    map: floorTexture,
    color: new Color("#ffffff").lerp(new Color(palette.floorLit), 0.10),
    roughness: 0.9,
    metalness: 0,
    emissive: new Color(palette.floorLit),
    emissiveIntensity: 0.05
  });
  // 墙体颜色决定 3D 图的"材质感"：纯白墙配白地就是泡沫盒。
  // 墙比地面深一档、外加一点冷调，明暗对比才出得来。
  // clone：lerp 就地改色，不 clone 会把 palette.wall 对象改掉，
  // 后面所有用 palette.wall 的地方（灯罩、地毯）都跟着偏色。
  // 墙面往白抬：3D 里墙是最亮的那个面，压暗了整张图就闷
  // 墙面只往白抬 0.14。
  //
  // 抬到 0.35 时墙比所有家具都亮，家具只能靠"更白"来区分——但白到一定程度
  // 就分不出来了，整张图变成一片灰白。墙是背景，它必须比家具暗一档。
  const wallColor = new Color(palette.wall).clone().lerp(new Color("#ffffff").clone(), 0.14);
  const wallMaterial = new MeshStandardMaterial({
    roughnessMap: wallRoughnessMap(),
    color: wallColor,
    roughness: 0.72,
    metalness: 0.02
  });
  // 压顶用比墙面亮一档的实色，接近白但带一点墙色
  const wallCapMaterial = new MeshStandardMaterial({
    color: new Color(palette.wall).clone().lerp(new Color("#ffffff").clone(), 0.45),
    roughness: 0.72,
    metalness: 0
  });
  // 踢脚线：墙色压深一档，读作木饰面
  const skirtMaterial = new MeshStandardMaterial({
    color: wallColor.clone().lerp(new Color("#8b6f4e").clone(), 0.28),
    roughness: 0.5,
    metalness: 0.03
  });
  // 户外地面（阳台/露台）：比室内地板冷、灰一档，读作石材/防腐木，
  // 不再沿用室内的暖色木地板——否则阳台看起来像"多出来的一间房"。
  const outdoorFloorMaterial = new MeshStandardMaterial({
    map: floorTexture,
    normalMap: floorNormalMap(),
    normalScale: new Vector2(0.35, 0.35),
    color: new Color("#b6b2a8").clone().lerp(new Color(palette.floor).clone(), 0.18),
    roughness: 0.92,
    metalness: 0
  });
  // 楼板：比室内地板暗、比舞台亮，读作"地板下面那层结构板"。
  // 不用纯色深灰——那会在木地板缝隙里露出黑缝，像砖墙倒了。
  const siteSlabMaterial = new MeshStandardMaterial({
    map: floorTexture,
    normalMap: floorNormalMap(),
    normalScale: new Vector2(0.35, 0.35),
    color: new Color(floorTint.getHexString()).multiplyScalar(0.62),
    roughness: 0.96,
    metalness: 0
  });
  // 户外栏杆：深色金属扶手与立柱 + 透明玻璃栏板
  const railingMaterial = new MeshStandardMaterial({
    color: new Color("#5b6470"),
    roughness: 0.38,
    metalness: 0.55
  });
  const railingGlassMaterial = new MeshStandardMaterial({
    color: new Color("#a9c7d8"),
    roughness: 0.06,
    metalness: 0.1,
    transparent: true,
    opacity: 0.3,
    side: 2,
    depthWrite: false
  });
  // 挡在相机与房间之间的墙要半透明（剖切 cutaway）：否则 45° 俯视时
  // 前面那堵墙正好把整个客厅切开，只能看到一条缝。
  // 社区插件（NeonPlan/Floor3DX）都是这么做的。
  // 剖切强度随"迎面程度"逐边变化，所以材质按边 clone，而不是共用一份。
  const cutawayVariant = (base: MeshStandardMaterial, opacity: number): MeshStandardMaterial => {
    const material = base.clone();
    material.transparent = true;
    material.opacity = opacity;
    // 双面渲染：透明墙看背面时不能消失
    material.side = 2;
    material.depthWrite = false;
    return material;
  };
  // 家具按"木器 / 布艺"两套材质分开。
  //
  // 只有一套材质时，床、沙发、柜子、桌子全是同一个灰米色，整张图读起来
  // 就是一堆积木——社区里那些好看的效果，本质上是"不同材质在光下反应不同"。
  // 木器：偏暖、低粗糙度（有高光条）；布艺：偏冷、高粗糙度（吸光、无高光）。
  // 木器基色：直接取暖棕，不再从 palette.furniture 派生。
  //
  // palette.furniture 是从"墙色 + 线色"混出来的中性浅灰，拿它当木头基色，
  // 无论怎么调明度都只是"更浅的灰"或"更深的灰"，没有任何材质感。
  // 木头必须是暖的：#8b6f4e 系往墙色靠一点点，随主题变化但保留暖调。
  const woodBase = new Color("#8b6f4e").clone().lerp(new Color(palette.furniture).clone(), 0.22);
  const furnitureMaterial = new MeshStandardMaterial({
    color: woodBase.clone(),
    roughness: 0.52,
    metalness: 0.04
  });
  const woodDarkMaterial = new MeshStandardMaterial({
    color: woodBase.clone().multiplyScalar(0.68),
    roughness: 0.58,
    metalness: 0.04
  });
  // 软装（床/沙发）用更浅更软的一档，硬装（柜/桌）用上面那档，
  // 全屋家具一个色会让 3D 看起来像一堆积木。
  // 布艺：基底同样用 palette.furniture，只做极小幅提亮与去饱和。
  // 原来往白抬 18% 会让沙发/床变成浅灰白——浅色家具在 3D 里完全没有存在感。
  // 布艺走中性冷灰（稍微偏蓝），与暖棕木器形成色相差异。
  //
  // 只拉明度差是不够的：木器和布艺在同一盏暖光下都会被染成米色，
  // 明度差 5% 以内人眼根本分不开，必须有色相差。
  const softMaterial = new MeshStandardMaterial({
    color: new Color("#9aa3ae").clone().lerp(new Color(palette.furniture).clone(), 0.28),
    roughness: 0.94,
    metalness: 0
  });
  // 地毯材质：几乎与地面同色，只靠一点点色差和厚度暗示它是软装
  // 地毯：比地面深一点点的暖灰，既不像色斑也不至于消失
  const rugMaterial = new MeshStandardMaterial({
    color: new Color("#c4b8a8").clone().lerp(new Color(palette.floor).clone(), 0.30),
    roughness: 0.96,
    metalness: 0
  });
  // 点缀材质：把手、把手槽、水龙头这类金属件，比主体略深、略反光
  const accentMaterial = new MeshStandardMaterial({
    color: new Color(palette.wallEdge).lerp(new Color("#7a7f88"), 0.5),
    roughness: 0.34,
    metalness: 0.55
  });
  // 玻璃/屏幕：近乎黑 + 高反光，是"这是电器"最有效的视觉信号
  const glassMaterial = new MeshStandardMaterial({
    color: new Color("#20242b"),
    roughness: 0.18,
    metalness: 0.35
  });
  // 叶冠：偏冷的橄榄绿，和暖棕木器形成互补，一株植物才不会变成"柱子顶个灰球"
  const leafMaterial = new MeshStandardMaterial({
    color: new Color("#5f8b4a").clone().lerp(new Color(palette.furniture).clone(), 0.08),
    roughness: 0.88,
    metalness: 0
  });
  // 结构件金属（栏杆/桌腿/管路）：冷灰、高金属度，与 accent（把手类小件）区分开
  const metalMaterial = new MeshStandardMaterial({
    color: new Color("#9aa3ad"),
    roughness: 0.36,
    metalness: 0.7
  });
  // 水面：半透明蓝，给泳池/按摩池/鱼缸用
  const waterMaterial = new MeshStandardMaterial({
    color: new Color("#4f9fd6"),
    roughness: 0.12,
    metalness: 0.05,
    transparent: true,
    opacity: 0.72
  });
  // 家电白：比墙色略冷略亮，低粗糙度让高光走一遍就有"塑料壳"的感觉
  const applianceMaterial = new MeshStandardMaterial({
    color: new Color("#d8dde3").clone().lerp(new Color(palette.wall).clone(), 0.15),
    roughness: 0.3,
    metalness: 0.05
  });
  // 建筑结构（楼梯/柱/隔断/壁炉）：与墙同族的灰白，比墙略沉，读作混凝土/石材
  const structureMaterial = new MeshStandardMaterial({
    color: new Color("#cfd2d6").clone().lerp(new Color(palette.wall).clone(), 0.35),
    roughness: 0.84,
    metalness: 0
  });
  // 墙体剖切面（Box 的两端 + 顶面被切开处）。
  //
  // 墙被门窗洞切成多段后，每段的端面都会露在洞口两侧。
  // 端面若与墙面同色，斜光下只剩一条明暗差，远看就是"墙上竖着几条线"；
  // 真实剖面图的规范做法是把切开的实心部分涂深色，读作"这堵墙在这里断了"。
  // 这里给端面单独一档深色，竖线就变成有意义的洞口边，
  // 而不是像渲染瑕疵的接缝。
  const wallEndMaterial = new MeshStandardMaterial({
    color: wallColor.clone().multiplyScalar(0.93),
    roughness: 0.88,
    metalness: 0
  });

  // 玻璃：低粗糙度 + 一定透明度，能反出环境光又不完全透明
  const windowMaterial = new MeshStandardMaterial({
    color: new Color("#9fc4d8"),
    roughness: 0.08,
    metalness: 0.1,
    transparent: true,
    opacity: 0.32,
    side: 2
  });
  // 窗框与门扇：比墙深一档的白，接近常见的铝合金/木门框
  // 门窗框：只比墙亮一点点。
  //
  // 之前是 wall 往白抬 20% 再乘 0.92（实测 #d5d5d5），在浅色墙上对比过强，
  // 横档立挺全被看成"虚线"。框的作用是收边，不该抢墙的视觉重心。
  const frameMaterial = new MeshStandardMaterial({
    color: wallColor.clone().lerp(new Color("#ffffff").clone(), 0.08),
    roughness: 0.66,
    metalness: 0.04
  });
  const doorMaterial = new MeshStandardMaterial({
    color: wallColor.clone().lerp(new Color("#c9b79b").clone(), 0.35),
    roughness: 0.58,
    metalness: 0.02
  });
  const edgeMaterial = new LineBasicMaterial({
    color: new Color(palette.furnitureEdge),
    transparent: true,
    opacity: 0.55
  });

  // 墙体按"边"去重，洞口按"边"聚合。
  //
  // 相邻两个房间必然共用一堵墙（客厅与厨房之间那条）。如果各自按自己的
  // 房间数据画一遍，会出现两个问题：
  //   1. 两堵墙完全重合，z-fighting 在前者表面刷出一片竖条纹；
  //   2. 只有一侧录了门洞，另一侧画的是实心墙，正好把门洞焊死——
  //      表现就是"门窗数据都在，3D 里却一个洞都看不见"。
  // 这里先扫一遍全部房间，把每堵墙的洞口合并，之后每堵墙只画一次。
  const edgeKey = (x1: number, y1: number, x2: number, y2: number): string => {
    const round = (v: number): number => Math.round(v * 1000) / 1000;
    const a = `${round(x1)},${round(y1)}`;
    const b = `${round(x2)},${round(y2)}`;
    // 端点顺序无关：同一堵墙从哪头数都是同一堵
    return a < b ? `${a}|${b}` : `${b}|${a}`;
  };
  // 洞口存【世界坐标中心】而不是沿边偏移量。
  // 同一堵墙会被两个房间从相反方向遍历，偏移量在两边含义相反，
  // 存坐标就没有这个问题，绘制时再投影到本条边的方向上。
  type WallOpening = { at: [number, number]; width: number; sill: number; top: number };
  const wallOpenings = new Map<string, WallOpening[]>();
  // 室内房间的全部边：户外区域与室内共用的那面仍然是墙，由室内那侧画；
  // 户外区域的其余外边画栏杆，不画 1.6m 的墙。
  const indoorEdgeKeys = new Set<string>();
  const pushOpening = (key: string, opening: WallOpening): void => {
    const list = wallOpenings.get(key) ?? [];
    list.push(opening);
    wallOpenings.set(key, list);
  };
  for (const room of layer.rooms) {
    const poly = room.polygon;
    for (let index = 0; index < poly.length; index += 1) {
      const a = poly[index];
      const b = poly[(index + 1) % poly.length];
      if (!a || !b) continue;
      const key = edgeKey(a[0], a[1], b[0], b[1]);
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length <= 0.01) continue;
      if (!room.outdoor) indoorEdgeKeys.add(key);
      const atPoint = (ratio: number): [number, number] => [
        a[0] + (b[0] - a[0]) * ratio,
        a[1] + (b[1] - a[1]) * ratio
      ];
      for (const door of layer.doors) {
        if (door.roomId !== room.roomId || door.edgeIndex !== index) continue;
        pushOpening(key, {
          at: atPoint(door.offsetRatio ?? 0.5),
          width: door.width,
          sill: 0,
          top: Math.min(wallH, 2.05)
        });
      }
      for (const win of layer.windows) {
        if (win.roomId !== room.roomId || win.edgeIndex !== index) continue;
        const sill = win.sill ?? 0.9;
        pushOpening(key, {
          at: atPoint(win.offsetRatio ?? 0.5),
          width: win.width,
          sill,
          top: Math.min(wallH, sill + (win.height ?? 1.4))
        });
      }
    }
  }
  const drawnWalls = new Set<string>();
  // 栏杆立柱按顶点去重：相邻两条栏杆边共用一个角点，各画一根会重叠闪面
  const drawnPosts = new Set<string>();

  // 户外栏杆：底部挡水沿 + 玻璃栏板 + 顶部扶手 + 两端立柱。
  //
  // 阳台/露台的边界在真实住宅里就是栏杆，画成 1.6m 的墙会把它们变成
  // "没有顶的房间"；玻璃栏板半透明，既挡出边界又不遮住阳台上的家具。
  const RAILING_HEIGHT_M = 1.05;
  const addRailing = (
    a: [number, number],
    b: [number, number],
    length: number,
    angle: number,
    midX: number,
    midY: number
  ): void => {
    const place = (mesh: Mesh, x: number, y: number, z: number): void => {
      mesh.position.set(x - center[0], y, z - center[1]);
      mesh.rotation.y = -angle;
      group.add(mesh);
    };
    const panel = new Mesh(new BoxGeometry(length - 0.02, RAILING_HEIGHT_M - 0.16, 0.02), railingGlassMaterial);
    panel.castShadow = false;
    panel.receiveShadow = false;
    place(panel, midX, 0.08 + (RAILING_HEIGHT_M - 0.16) / 2, midY);
    // 扶手略长出两头，盖住立柱顶面
    const rail = new Mesh(new BoxGeometry(length + 0.06, 0.05, 0.07), railingMaterial);
    rail.castShadow = true;
    place(rail, midX, RAILING_HEIGHT_M, midY);
    place(new Mesh(new BoxGeometry(length, 0.08, 0.08), railingMaterial), midX, 0.04, midY);
    for (const point of [a, b]) {
      const postKey = `${Math.round(point[0] * 1000)},${Math.round(point[1] * 1000)}`;
      if (drawnPosts.has(postKey)) continue;
      drawnPosts.add(postKey);
      const post = new Mesh(new BoxGeometry(0.06, RAILING_HEIGHT_M, 0.06), railingMaterial);
      post.castShadow = true;
      place(post, point[0], RAILING_HEIGHT_M / 2, point[1]);
    }
  };

  // 楼板：房间多边形之外、外轮廓之内的区域（过道、门厅、以及户型本身
  // 没有画成房间的连通段）此前是完全露底的——从斜上方看就是一块块黑窟窿。
  // 铺一张比外轮廓各大 2% 的薄板，压在房间地面之下 1cm，
  // 让"没画房间的地方"读作地板延伸，而不是缺了一块。
  {
    const site = new Mesh(
      new BoxGeometry(extent.width * 1.04, 0.04, extent.depth * 1.04),
      siteSlabMaterial
    );
    site.position.set(0, -0.021, 0);
    site.receiveShadow = true;
    group.add(site);
  }

  for (const room of layer.rooms) {
    // 房间中心的世界坐标：判断外法向时用，必须与 midX/midY 同一坐标系
    const roomCenterX = (room.bounds.minX + room.bounds.maxX) / 2 - center[0];
    const roomCenterZ = (room.bounds.minY + room.bounds.maxY) / 2 - center[1];
    // 地面：用房间多边形的凸包近似（Shape 支持任意多边形，但这里房间都是矩形/
    // 直角折线，直接用 PlaneGeometry 覆盖 bounds 会溢到墙外，所以用 Shape）。
    const lit = litRoomIds.has(room.roomId);
    const shape = room.polygon.map(([x, y]) => toWorld(x, y, 0, center));
    const geometry = shapeToGeometry(shape);
    if (geometry) {
      const mesh = new Mesh(geometry, lit ? litMaterial : room.outdoor ? outdoorFloorMaterial : floorMaterial);
      mesh.position.y = lit ? 0.004 : 0;
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    // 墙：每条边按门窗洞口切成若干段 BoxGeometry。
    // 不断开的话，3D 里门是"画在墙上的虚线"，2D 却是真挖穿的洞，两版对不上。
    const poly = room.polygon;
    for (let index = 0; index < poly.length; index += 1) {
      const a = poly[index];
      const b = poly[(index + 1) % poly.length];
      const rect = wallRect(a, b, WALL_THICKNESS_M);
      if (!rect) continue;
      const length = rect.width;
      const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const midX = r7((a[0] + b[0]) / 2);
      const midY = r7((a[1] + b[1]) / 2);

      // 收集本边上的洞口（按沿边中心偏移 ± 宽度/2）
      // 洞口从聚合表里取（见循环前的 wallOpenings）：
      // 同一堵墙两侧房间各自录的洞口在这里合到一起，不会互相焊死。
      // 聚合表的 offset 是"沿 a→b"，与本条边的方向一致。
      type Opening = { start: number; end: number; sill: number; top: number };
      const key = edgeKey(a[0], a[1], b[0], b[1]);
      if (room.outdoor) {
        // 户外区域：与室内共用的边交给室内那侧画墙；外边画栏杆（立柱 + 玻璃栏板 + 扶手）
        if (indoorEdgeKeys.has(key) || drawnWalls.has(key)) continue;
        drawnWalls.add(key);
        addRailing(a, b, length, angle, midX, midY);
        continue;
      }
      if (drawnWalls.has(key)) continue;
      drawnWalls.add(key);
      const openings: Opening[] = (wallOpenings.get(key) ?? []).map((opening) => {
        // 世界坐标 → 沿本条边（a→b）的偏移；两侧房间方向相反也能对上
        const along = ((opening.at[0] - a[0]) * (b[0] - a[0]) + (opening.at[1] - a[1]) * (b[1] - a[1])) / length;
        return {
          start: along - opening.width / 2,
          end: along + opening.width / 2,
          sill: opening.sill,
          top: opening.top
        };
      });
      openings.sort((left, right) => left.start - right.start);

      // 把 [0, length] 按洞口切成实心段
      const segments: Array<{ from: number; to: number; bottom: number; top: number }> = [];
      let cursor = 0;
      for (const opening of openings) {
        const from = Math.max(0, Math.min(length, opening.start));
        const to = Math.max(0, Math.min(length, opening.end));
        if (to <= cursor) continue;
        if (from > cursor) segments.push({ from: cursor, to: from, bottom: 0, top: wallH });
        // 洞口范围内只保留窗台（下）与过梁（上）两段墙，中间必须真的空出来。
        if (opening.sill > 0.001) {
          segments.push({ from: Math.max(from, cursor), to, bottom: 0, top: Math.min(wallH, opening.sill) });
        }
        if (opening.top < wallH - 0.001) {
          segments.push({ from: Math.max(from, cursor), to, bottom: opening.top, top: wallH });
        }
        cursor = to;
      }
      if (cursor < length) segments.push({ from: cursor, to: length, bottom: 0, top: wallH });

      // 判断这面墙是不是"挡在相机和房间之间"。
      //
      // 有两个坑，都踩过：
      // 1. 法线必须取【外法向】。垂直边的方向有两个，随便取一个的话
      //    同一堵墙在不同房间里指向相反。
      // 2. 不能对点乘结果取绝对值。取绝对值后朝前的墙和背面的墙得分相同，
      //    45° 视角下四面墙全是 0.707，一个都判不出来，近墙全不透明，
      //    结果就是隔着前墙看客厅（沙发茶几全被挡住）。
      const edgeDirX = Math.cos(angle);
      const edgeDirZ = Math.sin(angle);
      let normalX = -edgeDirZ;
      let normalZ = edgeDirX;
      // 翻成外法向：与"指向房间中心"同向就反号
      const toCenterX = roomCenterX - (midX - center[0]);
      const toCenterZ = roomCenterZ - (midY - center[1]);
      if (normalX * toCenterX + normalZ * toCenterZ > 0) {
        normalX = -normalX;
        normalZ = -normalZ;
      }
      const yawRad = (yawDeg * Math.PI) / 180;
      // 相机从中心朝 (sin yaw, cos yaw) 方向后退，这个方向就是"迎面而来"的方向
      const cameraDirX = Math.sin(yawRad);
      const cameraDirZ = Math.cos(yawRad);
      const facing = normalX * cameraDirX + normalZ * cameraDirZ;
      // 外法向朝向相机 > 0.25（约 75° 以内）就算近墙，剖开让视线进去。
      // 完全不透明的远墙能把"这栋房子有厚墙"表达出来，近墙半透明才能看进屋里。
      const isNearWall = facing > 0.25;
      // 剖切强度随 facing 从 0.05 到 0.65 平滑过渡（smoothstep）：
      // 旋转视角时墙从实心连续淡出，不会在阈值处突然闪成半透明。
      // 45° 视角下两面近墙的 facing 都是 0.707 → 淡到最透（墙面 0.22）。
      //
      // 端面（剖面）只淡到 0.55：建筑剖切图里切面是实的。两面近墙相交的
      // 转角靠端面留下一根可读的"角柱"，否则墙角跟着墙面一起消失，
      // 整个户型像被削掉了一圈、看不出哪里是角。
      const cut = Math.min(1, Math.max(0, (facing - 0.05) / 0.6));
      const fade = cut * cut * (3 - 2 * cut);
      const faceMaterial =
        fade > 0.01 ? cutawayVariant(wallMaterial, 1 - (1 - nearFaceOpacity) * fade) : wallMaterial;
      const endMaterial =
        fade > 0.01 ? cutawayVariant(wallEndMaterial, 1 - (1 - nearEndOpacity) * fade) : wallEndMaterial;

      for (const segment of segments) {
        // 段与段之间让出 1mm 重叠。
        //
        // 墙被门窗切成多段后，相邻两段的端面在浮点精度下未必严丝合缝，
        // 缝隙里露出的是场景背景色，远看就是一整面墙上竖着几条细线。
        // 让它们互相咬合一点比调精度可靠得多，且 1mm 在剖面尺度上不可见。
        // 段与段之间、以及相邻两边在转角处，都要留一点咬合。
        //
        // 只用 2mm 不够：转角处是两堵墙的【端面】对着【端面】，
        // 两个 Box 各按自己的端点收边，浮点误差会让它们错开零点几毫米，
        // 缝里露出背景色，远看就是一整面墙上竖着一条细线。
        // 沿边方向两端各延长半个墙厚，转角自动变成互相嵌入的直角，
        // 凸出的部分正好被邻边的墙体覆盖，不会外溢。
        // 端部只做 2mm 重叠防止浮点缝隙。
    //
    // 曾经为了消转角接缝把这里放大到一整个墙厚（12cm），结果洞口两侧的
    // 墙段各向内多伸 12cm：90cm 的门被吃到 66cm，窗框立挺直接被埋进墙里，
    // 只剩凸出墙厚 1% 的薄片——那条"竖向虚线"就是这么来的。
    const overlap = 0.002;
        const span = segment.to - segment.from + overlap;
        const wallHeight = segment.top - segment.bottom;
        if (span <= 0.001 || wallHeight <= 0.001) continue;
        // span 两端各多了 overlap/2，中心仍落在原段中点
        const along = (segment.from + segment.to) / 2 - length / 2;
        // BoxGeometry 的材质数组顺序是 [+x, -x, +y, -y, +z, -z]。
        // 墙体本地 +x/-x 就是沿边方向的两端，也就是被洞口切开的那两个剖面，
        // 单独给深色，洞口边缘才读得出厚度。
        const box = new Mesh(new BoxGeometry(span, wallHeight, WALL_THICKNESS_M), [
          endMaterial,
          endMaterial,
          faceMaterial,
          faceMaterial,
          faceMaterial,
          faceMaterial
        ]);
        box.position.set(
          midX - center[0] + Math.cos(angle) * along,
          segment.bottom + wallHeight / 2,
          midY - center[1] + Math.sin(angle) * along
        );
        box.rotation.y = -angle;
        // 半透明的近墙必须同时关掉投影与【接收】阴影。
        //
        // 踩了很久才定位到：透明材质如果继续参与 shadow map 采样，
        // 墙面会叠上一层被 alpha 混过的阴影条纹，斜光下就是一道一道的
        // 竖向细线——看起来完全像几何接缝，实际是阴影混合的产物。
        // 近墙是"为了让视线进去"而临时虚化的，不承担表达体积的职责，
        // 关掉阴影后它只是一层均匀薄雾，反而更干净。
        box.castShadow = !isNearWall;
        box.receiveShadow = !isNearWall;
        group.add(box);
        // 这里**不画** EdgesGeometry。
        // 一堵完整的墙被门窗洞口切成好几段，逐段描边会在洞口两侧
        // （以及段与段拼接处）画出竖直假接缝，整面墙看起来像拼装的。
        // 墙的边界已经由"墙顶压顶 + 比地面亮的墙面"表达，足够了。
      }
    }

    // 压顶按"边"加，不按"段"加。
    //
    // 墙被门窗切成多段后逐段加压顶，会在洞口两侧留出断口，
    // 一整面墙的顶边看起来是一节一节的——放大后非常明显。
    // 整条边一条压顶，门窗洞口的压顶由剖切高度统一决定，视觉上连续。
    for (let index = 0; index < poly.length; index += 1) {
      const a = poly[index];
      const b = poly[(index + 1) % poly.length];
      // 户外区域的外边是栏杆，没有压顶也没有踢脚线
      if (room.outdoor && !indoorEdgeKeys.has(edgeKey(a[0], a[1], b[0], b[1]))) continue;
      const ax = a[0] - center[0];
      const az = a[1] - center[1];
      const bx = b[0] - center[0];
      const bz = b[1] - center[1];
      const edgeLength = Math.hypot(bx - ax, bz - az);
      if (edgeLength <= 0.01) continue;
      // 压顶两端各延长半个墙厚，与墙体同理：转角处两条压顶互相咬合，
      // 否则会在墙角露一个 2cm 的小缺口，放大后很显眼。
      const cap = new Mesh(
        new BoxGeometry(edgeLength + WALL_THICKNESS_M, 0.02, WALL_THICKNESS_M * 1.1),
        wallCapMaterial
      );
      cap.position.set((ax + bx) / 2, wallH + 0.01, (az + bz) / 2);
      cap.rotation.y = -Math.atan2(bz - az, bx - ax);
      cap.castShadow = false;
      cap.receiveShadow = false;
      group.add(cap);
      // 踢脚线：墙脚一条 8cm 高的细带。
      //
      // 这东西看着不起眼，但它是"装修完的房子"和"几个盒子"的分界——
      // 墙与地面之间原本是一条生硬的直角缝，加了踢脚线之后有了收口，
      // 整张图的完成度会明显不同。
      const skirt = new Mesh(
        new BoxGeometry(edgeLength + WALL_THICKNESS_M * 0.6, 0.08, WALL_THICKNESS_M * 0.5),
        skirtMaterial
      );
      skirt.position.set((ax + bx) / 2, 0.04, (az + bz) / 2);
      skirt.rotation.y = -Math.atan2(bz - az, bx - ax);
      skirt.castShadow = false;
      skirt.receiveShadow = true;
      group.add(skirt);
    }

    // 窗户玻璃与门扇。
    //
    // 只有洞口没有玻璃/门扇时，3D 的观感是"一堵被掏了几个洞的墙"——
    // 这是"空壳感"最直接的来源。社区里那些真实的效果，
    // 关键就是这些细节件：玻璃有反射、门板有厚度且半开。
    for (const win of layer.windows) {
      if (win.roomId !== room.roomId) continue;
      const edge = edgePlacement(poly, win.edgeIndex ?? 0, win.offsetRatio ?? 0.5, center);
      if (!edge) continue;
      const sill = win.sill ?? 0.9;
      const top = Math.min(wallH, sill + (win.height ?? 1.4));
      const glassHeight = Math.max(0.2, top - sill);
      if (glassHeight <= 0.05) continue;
      const glass = new Mesh(new BoxGeometry(win.width, glassHeight, 0.02), windowMaterial);
      glass.position.set(edge.x, sill + glassHeight / 2, edge.z);
      glass.rotation.y = -edge.angle;
      glass.castShadow = false;
      glass.receiveShadow = false;
      group.add(glass);
      // 窗框四边：上下横档 + 左右立挺。
      //
      // 只做上下两条时，洞口左右两个侧壁是裸露的墙剖面——
      // 12cm 厚的深色端面在斜视下就是两条竖带，看起来像渲染接缝。
      // 补上立挺把侧壁包进去之后，观感才从"墙上的洞"变成"一扇窗"。
      for (const frameY of [sill, top]) {
        const rail = new Mesh(new BoxGeometry(win.width, 0.035, WALL_THICKNESS_M * 0.96), frameMaterial);
        rail.position.set(edge.x, frameY, edge.z);
        rail.rotation.y = -edge.angle;
        group.add(rail);
      }
      // 竖向立挺只在低角度画：俯视时它贴在浅色墙上就是一条条短竖线，
      // 会被当成渲染接缝；低角度看进洞里时，它把洞口侧壁包成"一扇窗"。
      if (showJambs) {
        for (const side of [-1, 1]) {
          const jamb = new Mesh(new BoxGeometry(0.04, glassHeight, WALL_THICKNESS_M * 0.96), frameMaterial);
          const offset = (win.width / 2 - 0.02) * side;
          jamb.position.set(edge.x + Math.cos(edge.angle) * offset, sill + glassHeight / 2, edge.z + Math.sin(edge.angle) * offset);
          jamb.rotation.y = -edge.angle;
          group.add(jamb);
        }
      }
    }
    for (const door of layer.doors) {
      if (door.roomId !== room.roomId) continue;
      const edge = edgePlacement(poly, door.edgeIndex ?? 0, door.offsetRatio ?? 0.5, center);
      if (!edge) continue;
      const doorHeight = Math.min(wallH, 2.05);
      // 开 55°：全关看不出是门，全开只剩一个洞，半开最有"门"的语言
      const leaf = new Mesh(new BoxGeometry(door.width, doorHeight, 0.045), doorMaterial);
      const openRad = (55 * Math.PI) / 180;
      const hingeX = edge.x - Math.cos(edge.angle) * (door.width / 2);
      const hingeZ = edge.z - Math.sin(edge.angle) * (door.width / 2);
      leaf.position.set(hingeX, doorHeight / 2, hingeZ);
      leaf.rotation.y = -edge.angle + openRad;
      // BoxGeometry 的原点在中心，绕铰链转需要把网格沿自身 x 平移半个门宽
      leaf.translateX(door.width / 2);
      leaf.castShadow = true;
      leaf.receiveShadow = true;
      group.add(leaf);
      // 门套立挺只在低角度画（理由同窗）
      if (showJambs) {
        for (const side of [-1, 1]) {
          const jamb = new Mesh(new BoxGeometry(0.04, doorHeight, WALL_THICKNESS_M * 0.96), frameMaterial);
          const offset = (door.width / 2 + 0.02) * side;
          jamb.position.set(edge.x + Math.cos(edge.angle) * offset, doorHeight / 2, edge.z + Math.sin(edge.angle) * offset);
          jamb.rotation.y = -edge.angle;
          group.add(jamb);
        }
      }
      const head = new Mesh(new BoxGeometry(door.width + 0.04, 0.04, WALL_THICKNESS_M * 0.96), frameMaterial);
      head.position.set(edge.x, doorHeight, edge.z);
      head.rotation.y = -edge.angle;
      group.add(head);
    }

    // 房间名牌：浮在房间中心、略高于剖切墙顶
    const label = labels.get(room.roomId);
    if (label) {
      // 名牌宽度跟着户型走：13m 宽的大平层用 1.2m 名牌只占屏宽 9%，
      // 字糊成一团；按户型宽度的 9% 给（下限 1.2m、上限 2.6m）最稳。
      // 字号按户型尺度给：大平层里 0.34m 的字在屏幕上约 30px，
      // 小户型自动缩小一点，避免名牌互相重叠。
      const labelHeight = Math.min(0.46, Math.max(0.3, extent.width * 0.035));
      const sprite = buildLabelSprite(label, palette, lit, labelHeight);
      sprite.position.set(
        r7((room.bounds.minX + room.bounds.maxX) / 2) - center[0],
        wallH + LABEL_LIFT_M,
        r7((room.bounds.minY + room.bounds.maxY) / 2) - center[1]
      );
      group.add(sprite);
    }
  }

  // 家具与灯具：按品类用程序化几何建模（furniture-models.ts）。
  // 早先用一个盒子代表所有家具，30 件家具就是 30 块砖，"玩具感"主要来自这里。
  for (const item of layer.furniture) {
    const [w, d] = item.size ?? [0.8, 0.8];
    const lightKind = lightCategory(item.lightKind);
    const bound = boundStates?.get(item.id) ?? null;
    const x = item.at[0] - center[0];
    const z = item.at[1] - center[1];
    const rotation = -(item.rotation * Math.PI) / 180;

    if (lightKind) {
      // 灯具：灯罩几何 + 发光材质 + 点光源，安装高度按品类给。
      // 关键：灯泡装高（吸顶灯 2.75m）远超剖切墙顶（1.6m），
      // 直接放原位会变成悬在户型上方的一个孤零零的球。
      // 这里把灯罩压到剖切面下方一点，视觉上"从顶上挂下来"，
      // 与 2D 平面图里"灯具就该在天花板"的认知一致，又不会跑到画外。
      const mountY = Math.min(item.mountHeight ?? lightKind.mountHeight, wallH - 0.08);
      const on = bound?.on ?? false;
      const lit = on && lightKind.key !== "light-strip" ? true : on;

      // 吊线/支臂：没有它，吊灯就是悬在空中的球
      if (lightKind.pendant && mountY < wallH - 0.2) {
        const cord = pendantCord(wallH - mountY);
        const cordMesh = new Mesh(cord.geometry, furnitureMaterial);
        cordMesh.position.set(x, mountY, z);
        group.add(cordMesh);
      }

      const shadeGeometry = lightShadeGeometry(lightKind.shape, { width: w, depth: d });
      // 灯罩是漫射体，不是有色玻璃。
      //
      // 直接把实体光色（比如粉色灯 #ff7f7d）刷到灯罩上，会得到一个饱和色的
      // 锥形色块，读起来像塑料道具而不是"正在发光的灯"。真实灯罩会把手里的
      // 光散射开，观感是"白里透出一点灯色"，所以往白提 38%。
      const rawShade = lit ? bound?.hex ?? palette.floorLit : shadeGeometryColor(palette);
      const shadeColor = lit
        ? new Color(rawShade).clone().lerp(new Color("#ffffff").clone(), 0.38).getHexString()
        : rawShade;
      const shadeMaterial = lit
        ? emissiveMaterial(shadeColor, 0.55 + relativeBrightness(bound) * 1.05)
        : new MeshStandardMaterial({ color: shadeColor, roughness: 0.5, metalness: 0.05 });
      // 吸顶/筒灯/射灯没有吊线，只放一个圆盘会读成"悬空的盘子"。
      // 补一段向上的短柱通到剖切墙顶之外，观感上就是"装在天花板上"。
      if (!lightKind.pendant && mountY <= wallH - 0.2) {
        const stubHeight = Math.max(0.06, wallH - mountY + 0.12);
        const stub = new Mesh(new CylinderGeometry(0.018, 0.018, stubHeight, 8), furnitureMaterial);
        stub.position.set(x, mountY + stubHeight / 2, z);
        group.add(stub);
      }

      const shade = new Mesh(shadeGeometry, shadeMaterial);
      shade.position.set(x, mountY, z);
      shade.castShadow = false;
      shade.receiveShadow = false;
      // 打标记给射线拾取：3D 里点灯要能认出点的是哪件家具
      shade.userData.fixtureId = item.id;
      shade.userData.pickable = true;
      group.add(shade);

      // 灯亮时给一盏真实点光源：只有自发光而没有光，地上不会有光斑，
      // 观感是"贴了张亮纸"而不是"灯开着"。
      if (lit) {
        const point = new PointLight(
          new Color(bound?.hex ?? palette.floorLit),
          1.6 + relativeBrightness(bound) * 3.4,
          Math.max(2.4, Math.min(7, Math.max(w, d) * 6))
        );
        point.position.set(x, mountY - 0.06, z);
        point.castShadow = false;
        group.add(point);

        // 不再额外叠地面光斑：彩色灯会把地面糊成一大块饱和色、还会溢出房间边界。
        // 点光源本身就是真实照明，地面亮度由它决定才跟真实一致。
      }
      continue;
    }

    // 普通家具/设备：先查设备模型库（易来产品线），没有再回落到家具库，最后才是通用盒
    const category = furnitureCategory(item.type);
    const itemHeight = furnitureHeight(item.type);
    const modelSize = { width: w, depth: d, height: itemHeight };
    // 按品类 finish 挑底色：地毯几乎与地面同色、布艺走冷灰、柜架深木、家电冷白、
    // 建筑结构灰白、其余暖棕木器。目录里每一项都标了 finish，这里不再按品类名猜。
    // 全屋家具一个颜色是"积木感"的主要来源之一。
    const finish: FurnitureFinish = category.finish ?? "wood";
    const isRug = finish === "rug";
    const bodyMaterial =
      finish === "rug"
        ? rugMaterial
        : finish === "soft"
          ? softMaterial
          : finish === "dark"
            ? woodDarkMaterial
            : finish === "structure"
              ? structureMaterial
              : finish === "appliance"
                ? applianceMaterial
                : furnitureMaterial;
    const parts = buildModel(item.type, isRug ? { ...modelSize, height: Math.max(0.015, Math.min(itemHeight, 0.04)) } : modelSize);
    const materials: Record<MaterialSlot, MeshStandardMaterial> = {
      body: bodyMaterial,
      // 软包件内部的分块（座垫、枕头、床垫）比外框浅一档，层次才立起来
      soft: finish === "soft" ? softMaterial : finish === "appliance" ? applianceMaterial : furnitureMaterial,
      accent: accentMaterial,
      glass: glassMaterial,
      leaf: leafMaterial,
      metal: metalMaterial,
      water: waterMaterial
    };
    const model = assembleParts(parts, materials);
    // 安装高度：目录里标了 mountHeight 的（开关 1.3m、吸顶传感器 2.6m、窗帘电机 2.45m…）
    // 抬到对应高度，文档里的 mountHeight 可覆盖。
    // 墙只画到剖切面（1.6m）：装得比墙高的件会悬在户型上空，所以
    //  - 贴墙件：安装高度压到剖切面附近；
    //  - 吸顶件 / 顶部悬挂件（hangs）：原点在顶边，整体压到剖切面下沿再往下垂，
    //    垂下的长度按可见高度裁掉（帘布不会伸到地板以下）。
    const rawMount = item.mountHeight ?? category.mountHeight ?? 0;
    const topAnchored = category.mount === "ceiling" || Boolean(category.hangs);
    let mountHeight = rawMount;
    if (topAnchored) {
      const top = Math.min(rawMount, wallH - 0.02);
      const visible = Math.max(0.05, Math.min(itemHeight, top - 0.02));
      model.scale.y = itemHeight > 0 ? visible / itemHeight : 1;
      mountHeight = top - visible;
    } else if (category.mount === "wall") {
      mountHeight = Math.min(rawMount, Math.max(wallH - itemHeight, 0.05));
    }
    model.position.set(x, mountHeight, z);
    model.rotation.y = rotation;
    // 整组打标记：点家具的任意零件都要能选中这件家具
    model.traverse((child) => {
      child.userData.fixtureId = item.id;
      child.userData.pickable = Boolean(item.entityId);
    });
    group.add(model);

    // 绑定了实体的电器给一点状态提示：开着的电视屏幕亮、关着是黑的
    if (bound && bound.available && bound.on && (item.type === "tv" || item.type === "microwave" || item.type === "smart-panel" || item.type === "full-screen-panel")) {
      const glowHeight = Math.min(itemHeight, w * 0.56) * 0.86;
      const glowGeometry = new BoxGeometry(w * 0.92, glowHeight, 0.012);
      const glow = new Mesh(glowGeometry, emissiveMaterial(bound.hex === "#c8c8c8" ? "#8fd0ff" : bound.hex, 0.55));
      glow.position.set(x, mountHeight + itemHeight * 0.52, z);
      glow.rotation.y = rotation;
      group.add(glow);
    }
  }

  return group;
}

/**
 * 一张立在地面上的房间名牌。
 *
 * 用 Sprite 而不是贴在地面的 Mesh：贴地的字被墙一挡就看不见，
 * 而 Sprite 永远朝向相机，斜视、俯视、转视角都能读到房名。
 */
function buildLabelSprite(text: string, palette: ScenePalette, lit: boolean, heightM: number): Sprite {
  /**
   * 画布尺寸按【文字本身】裁，不按固定 256×96。
   *
   * 之前固定画布 + 固定 1.2m 世界宽度，结果是：短房名（"次卧"两个字）
   * 只占画布中间一小条，横向大片空白也算进世界宽度里，
   * 于是"次卧"最终在屏幕上只有几个像素高——名牌等于没做。
   * 现按 measureText 裁到文字外框 + padding，sprite 的宽高比就是文字的宽高比，
   * 高度直接由调用方以米给出，房名再短也是同一字号。
   */
  const fontSize = 64;
  const font = `600 ${fontSize}px system-ui, -apple-system, 'PingFang SC', sans-serif`;
  const measure = document.createElement("canvas").getContext("2d");
  measure!.font = font;
  const textWidth = Math.max(fontSize * 0.8, measure!.measureText(text).width);
  const pad = Math.round(fontSize * 0.26);
  const width = Math.ceil(textWidth + pad * 2);
  const height = Math.ceil(fontSize * 1.32);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  // 描边色/文字色按舞台底色的明暗翻转。
  //
  // 原来固定"白描边 + 深字"：浅色舞台上是干净的文字光晕，
  // 但深色舞台（编辑器 3D 弹窗）下白描边比字本身还亮，
  // 每块名牌都成一团白毛边，房名基本读不出来。
  // 明暗两条支路各自成立，才能一套代码喂两个主题。
  const dark = relativeLuminance(palette.background) < 0.4;
  if (ctx) {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = font;
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.round(fontSize * 0.2);
    ctx.strokeStyle = dark ? "rgba(12,14,18,0.92)" : "rgba(255,255,255,0.92)";
    ctx.strokeText(text, width / 2, height / 2);
    ctx.fillStyle = lit ? palette.floorLit : dark ? "#f2f0ec" : "#2f3338";
    ctx.fillText(text, width / 2, height / 2);
  }
  const texture = new CanvasTexture(canvas);
  // 关掉 mipmap 各向异性之外的模糊：名牌在斜视时会被极度压扁，
  // 默认的线性过滤会糊成一片灰。用各向异性过滤保住可读性。
  texture.anisotropy = 8;
  // depthTest: false + 高 renderOrder：名牌是"标注"而不是场景里的物体，
  // 被电视、柜子挡住就完全失去作用（实测客厅名牌正好被电视屏压住）。
  // 关掉深度测试后它永远浮在最上层，像是贴在画面上的一层 UI 文字。
  const sprite = new Sprite(
    new SpriteMaterial({ map: texture, transparent: true, depthWrite: false, depthTest: false })
  );
  sprite.renderOrder = 20;
  // 世界单位：高 = heightM 米，宽按文字实际宽高比推出来
  sprite.scale.set((heightM * width) / height, heightM, 1);
  return sprite;
}

/** 一间房的照明摘要：亮着的灯数量、平均亮度、平均色温。 */
export type RoomLightInfo = {
  on: number;
  brightness: number;
  colorTempKelvin: number | null;
};

/** 色温 → 灯光颜色。2700K 偏橙、6500K 偏冷白。 */
function kelvinToColor(kelvin: number | null): Color {
  const k = kelvin ?? 3000;
  if (k <= 3000) return new Color(0xffb15c);
  if (k >= 6000) return new Color(0xf2f7ff);
  const t01 = (k - 3000) / 3000;
  return new Color(0xffb15c).lerp(new Color(0xf2f7ff), t01);
}

/**
 * 按房间的灯光状态放点光源。
 *
 * 这是 3D 户型图真正有价值的地方：灯亮着，房间就真的被照亮，
 * 亮度、色温跟着实体状态走。只把地面刷成橙色是"示意"，加了光才是"看家"。
 * 光源抬到剖切墙高的一半，模拟吸顶灯的照射方向。
 */
export function buildRoomLights(
  layer: FloorplanGeometryLayer,
  roomLights: Map<string, RoomLightInfo>,
  /** 墙高（米）：光源要抬到这面墙的 72% 高处，全高模式不能还按剖切高度挂 */
  wallHeightM: number = CUT_WALL_HEIGHT_M
): Group {
  const group = new Group();
  const center = layerCenter(layer);
  const lightY = Math.max(0.4, wallHeightM) * 0.72;
  for (const room of layer.rooms) {
    const info = roomLights.get(room.roomId);
    if (!info || info.on <= 0) continue;
    const bounds = room.bounds;
    const light = new PointLight(
      kelvinToColor(info.colorTempKelvin),
      // 亮度 0-255 → 强度；单灯约 6，两灯叠到 12，够照出明显光斑
      3.2 + (info.brightness / 255) * 8,
      // 衰减半径按房间大小给，避免穿到隔壁
      Math.max(2.5, Math.min(9, Math.hypot(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY)))
    );
    light.position.set(
      r7((bounds.minX + bounds.maxX) / 2) - center[0],
      lightY,
      r7((bounds.minY + bounds.maxY) / 2) - center[1]
    );
    light.castShadow = false;
    group.add(light);
  }
  return group;
}

/**
 * 房间多边形 → 贴地几何体。
 *
 * 用 ShapeGeometry 而不是包围盒：L 形/折线房间用包围盒会溢出到墙外，
 * 3D 俯视时一眼就能看出地面盖住了别的房间。Shape 在 XY 平面，
 * 后续用 rotation.x = -PI/2 摊到 XZ 平面，所以入参是 (x, y) 平面坐标。
 */
function shapeToGeometry(points: Vector3[]): ShapeGeometry | null {
  if (points.length < 3) return null;
  const shape = new Shape();
  shape.moveTo(points[0].x, points[0].z);
  for (let index = 1; index < points.length; index += 1) {
    shape.lineTo(points[index].x, points[index].z);
  }
  shape.closePath();
  const geometry = new ShapeGeometry(shape);
  // ShapeGeometry 的顶点在 XY 平面，旋转到 XZ 后 y 分量变成 -z，需要翻回来
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

/** 渲染器 + 场景 + 相机的一次性初始化产物。 */
export type Scene3dContext = {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  /** 灯具点光源挂在独立组里，重建楼层时只清这一组 */
  lights: Group;
  dispose: () => void;
};

/** 初始化 WebGL 渲染上下文（一次），之后每次刷新只换场景内容。 */
export function createScene3d(canvas: HTMLCanvasElement, palette: ScenePalette): Scene3dContext {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  // 软阴影：硬边阴影是"玩具感"的主要来源之一
  renderer.shadowMap.type = PCFSoftShadowMap;
  // 色调映射压住高光，浅色墙在强光下不会一片死白
  renderer.toneMapping = ACESFilmicToneMapping;
  // 曝光是"颜色能不能看见"的总闸门。1.0 附近时浅色家具会被冲成纯白，
  // 材质之间的色差全部丢失，整张图只剩一片米白。0.72 才能让
  // 木器的暖调、布艺的灰调、墙的白各自站住。
  renderer.toneMappingExposure = 0.72;
  renderer.outputColorSpace = SRGBColorSpace;

  const scene = new Scene();
  scene.background = new Color(palette.background);

  // 环境光探针（PMREM）。
  //
  // 这是让材质"活起来"最关键的一步，也是前面几轮一直缺的东西：
  // 只给 AmbientLight + DirectionalLight 时，MeshStandardMaterial 的
  // roughness/metalness 完全没有可反射的环境，所有面看起来都是均匀平涂，
  // 这就是"简陋感"的真正来源。
  // RoomEnvironment 是 three.js 自带的程序化室内环境（一个不发光的
  // 房间盒子 + 几盏灯），用它烘出 cube map 后：
  //   · 金属件（把手、水龙头）会有高光条
  //   · 玻璃/屏幕会有反射
  //   · 墙面会按法线方向出现细微明暗渐变
  // 全程零外部资源，没有 HDRI 文件要下载。
  const pmrem = new PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const roomEnv = new RoomEnvironment();
  let environment: Texture | null = null;
  try {
    environment = pmrem.fromScene(roomEnv, 0.04).texture;
    scene.environment = environment;
  } catch {
    // 环境探针失败（极老的 GPU / 上下文限制）不能让整张图挂掉，降级为纯直射光
    environment = null;
  }
  pmrem.dispose();
  roomEnv.traverse((node) => {
    const mesh = node as Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
  });

  // 环境光给整体亮度打底，平行光提供方向感与阴影
  // 环境光压到 0.9：太高会把方向光的阴影冲平，整张图变成无立体感的白模
  // 环境光只给最低照度打底，房间的亮暗几乎全交给灯具点光源与太阳光
  // 有了 PMREM 环境光之后，AmbientLight 必须显著下调：
  // 环境探针已经提供了漫反射基底，再叠 0.42 的环境光会把墙面照成一片死白，
  // 所有法线方向的明暗差都被冲平（等于白装环境贴图）。
  const ambient = new AmbientLight(0xffffff, 0.05);
  scene.add(ambient);
  /**
   * 半球光：天空色在上、地面反射色在下。
   *
   * 只有太阳 + 一盏反向补光时，背光面（朝西南的墙面内侧）只能拿到
   * `0.05 ambient + 0.12 fill`，实测像素落在 40 左右——深色舞台上
   * 这些面直接糊成黑块，房间内部读不出墙面与地面的分界。
   * 半球光按法线朝上/朝下插值，是给"朝上的地面更亮、朝下的檐口更暗"
   * 这种自然关系，比再加一盏平行光更像天光。
   */
  const hemi = new HemisphereLight(0xdfe9ff, 0x6b6055, 0.5);
  scene.add(hemi);
  const sun = new DirectionalLight(0xfff4e6, 1.25);
  // 光压得低一点（y 相对小）：高角度光打出来的阴影短，房间立体感弱
  sun.position.set(-7, 9, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 40;
  // 阴影相机范围按户型尺寸给；太小会有阴影被裁掉的方块
  const shadowSpan = 12;
  // shadow acne 修复。
  // 默认 bias 为 0 时，墙这种大平面对角照射会在表面打出一片网格状条纹
  // （典型的 self-shadowing），远看像砖墙、近看是锯齿。
  // bias 沿光线方向微推、normalBias 沿法线微推，两者配合能彻底消掉，
  // 且不会像调大 bias 那样让阴影脱离物体。
  // normalBias 必须大于阴影贴图的 texel 尺寸，否则等于没给。
  // 这里阴影相机跨度 24m、贴图 1024，一个 texel ≈ 2.3cm；
  // 给 0.02（≈1 texel）实测墙上仍有网格状 self-shadowing 条纹。
  // 0.09 ≈ 4 texel 才彻底干净，且不会让阴影明显脱离物体。
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.09;
  sun.shadow.camera.left = -shadowSpan;
  sun.shadow.camera.right = shadowSpan;
  sun.shadow.camera.top = shadowSpan;
  sun.shadow.camera.bottom = -shadowSpan;
  scene.add(sun);
  // 环境探针的强度：太低看不出反射，太高会让阴影失去对比。直接给材质用的
  // envMapIntensity 才是主控，这里整体权重给 0.85 略微压一点。
  // RoomEnvironment 是"四面白墙 + 几盏顶灯的摄影棚"，漫反射本来就极强。
  // 给 0.85 会把整个场景照爆成一片灰白（实测像素 244,241,239），
  // 真实家居该有的明暗关系全没了。0.22 只留"材质表面有环境反射"这一层，
  // 主体亮度仍交给方向光与房间灯。
  scene.environmentIntensity = 0.14;
  // 补光：从另一侧压深阴影面，避免背面全黑
  const fill = new DirectionalLight(0xe8f0ff, 0.28);
  fill.position.set(8, 6, -6);
  scene.add(fill);

  const camera = new PerspectiveCamera(38, 1, 0.1, 200);
  const lights = new Group();
  scene.add(lights);

  const dispose = (): void => {
    environment?.dispose();
    renderer.dispose();
  };

  return { renderer, scene, camera, lights, dispose };
}

/**
 * 相机按 yaw/pitch 摆位。
 *
 * 与 SVG 版保持同一套语义（yaw 绕竖直轴、pitch 俯仰角），
 * 这样编辑器里保存的视角配置在两版之间通用。
 * pitch=90 是正俯视，pitch 越小越接近水平。
 */
export function positionCamera(
  camera: PerspectiveCamera,
  layer: FloorplanGeometryLayer,
  yawDeg: number,
  pitchDeg: number,
  aspect: number,
  /** 墙体高度（米），要和 buildFloorGroup 传的一致，否则取景盒子按剖切高度算会把全高墙切掉 */
  wallHeightM: number = CUT_WALL_HEIGHT_M
): void {
  const size = layerSize(layer);
  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = (Math.min(Math.max(pitchDeg, 4), 90) * Math.PI) / 180;

  // 取景范围：楼层的外接盒，向上到房名牌顶。
  const top = Math.max(0.4, wallHeightM) + LABEL_LIFT_M + 0.2;
  const midY = top / 2;
  const halfW = size.width / 2;
  const halfD = size.depth / 2;
  const corners: Vector3[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      for (const y of [0, top]) corners.push(new Vector3(sx * halfW, y, sz * halfD));
    }
  }

  /**
   * 按"真实投影"求视距，而不是用 halfWidth/tan + halfDepth·sin 估算。
   *
   * 估算式隐含两个假设：楼层的水平投影恰好等于宽度、高度投影等于
   * 进深·sin + 墙高·cos。两假设在斜视 + 宽扁户型同时成立时才准，
   * 实际用 42° 俯仰看 13×10.6m 的户型时，远端的墙角会投影到估算范围之外，
   * 画面下沿的墙带被切掉一截（改系数只是换成另一种户型再切一次）。
   *
   * 直接迭代：把 8 个角点投到 NDC，量出需要的放大倍数，
   * 视距按倍数缩放后重算，两次就收敛（投影随视距近似线性）。
   */
  const fovRad = (camera.fov * Math.PI) / 180;
  const tanV = Math.tan(fovRad / 2);
  const tanH = tanV * Math.max(0.35, aspect);
  // 初值取"肯定偏近"的量级，再靠下面的投影迭代放大到刚好贴合：
  // 反过来（初值偏远、只放大不收缩）会让户型缩在画面中间一小块，
  // 四周大片空——第一版写成 top 参与估算就是这个结果。
  let distance = Math.max(halfW / tanH, halfD / tanV) * 0.6;

  // 取景目标点：最终会按投影结果平移，初始对准盒子中心
  const target = new Vector3(0, midY, 0);

  const placeAt = (d: number): void => {
    const horizontal = Math.cos(pitch) * d;
    camera.position.set(
      Math.sin(yaw) * horizontal,
      target.y + Math.sin(pitch) * d,
      Math.cos(yaw) * horizontal
    );
    camera.aspect = aspect;
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  };

  const projected = new Vector3();
  const right = new Vector3();
  const up = new Vector3();
  const forward = new Vector3();

  /** 量投影包围盒；有角点跑到相机背后时返回 null。 */
  const measure = (): { span: number; cx: number; cy: number } | null => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const corner of corners) {
      projected.copy(corner).project(camera);
      if (projected.z > 1) return null;
      minX = Math.min(minX, projected.x);
      maxX = Math.max(maxX, projected.x);
      minY = Math.min(minY, projected.y);
      maxY = Math.max(maxY, projected.y);
    }
    return {
      span: Math.max(maxX - minX, maxY - minY) / 2,
      cx: (minX + maxX) / 2,
      cy: (minY + maxY) / 2
    };
  };

  /**
   * 两阶段取景，刻意不把"缩放"和"居中"耦合在一个循环里。
   *
   * 耦合版把每轮算出的平移直接累加进 target，而 target 又是相机位置的
   * 基准——平移改变相机位置，相机位置又改变投影中心，两个反馈叠在一起
   * 会来回振荡，实测最终视距被反复放大、户型缩到画面一半不到。
   *
   * 所以：阶段一只调视距（target 固定），阶段二按最终视距算一次平移。
   * 单次平移是精确的（相机整体平移 = 画面整体平移），不需要迭代。
   */
  for (let pass = 0; pass < 6; pass += 1) {
    placeAt(distance);
    const box = measure();
    if (!box) {
      distance *= 1.8;
      continue;
    }
    if (box.span <= 0.94 && box.span >= 0.88) break;
    distance *= box.span / 0.94;
  }

  placeAt(distance);
  const finalBox = measure();
  if (finalBox) {
    const halfH = Math.tan(((camera.fov / 2) * Math.PI) / 180) * distance;
    const halfW = halfH * aspect;
    camera.matrixWorld.extractBasis(right, up, forward);
    target.addScaledVector(right, finalBox.cx * halfW).addScaledVector(up, finalBox.cy * halfH);
  }

  placeAt(distance);
}

/**
 * 屏幕坐标 → 户型里被点中的家具 id。
 *
 * 只拾有 userData.fixtureId 的网格：地面/墙体没有标记，
 * 用户点空白处不应该选中任何东西。
 */
export function pickFixtureAt(
  context: Pick<Scene3dContext, "camera" | "scene">,
  group: Group,
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number }
): string | null {
  const ndc = new Vector2(
    ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
    -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
  );
  const raycaster = new Raycaster();
  raycaster.setFromCamera(ndc, context.camera);
  const hits = raycaster.intersectObject(group, true);
  for (const hit of hits) {
    const fixtureId = (hit.object.userData as { fixtureId?: string }).fixtureId;
    if (fixtureId) return fixtureId;
  }
  return null;
}

type Disposable = { dispose(): void };

/**
 * 释放一棵 Object3D 子树的几何与材质。
 *
 * 墙体用材质数组（端面/墙面两套），`material.dispose()` 直接调会在第一堵墙抛
 * TypeError 并中断 traverse——后面所有 mesh 的几何都漏在显存里，每转一次视角
 * 漏一份。整套墙共享同一份材质与缓存几何，按引用去重后只释放一次。
 */
export function disposeObject3D(root: Object3D): void {
  const geometries = new Set<Disposable>();
  const materials = new Set<Disposable>();
  root.traverse((child) => {
    const mesh = child as unknown as { geometry?: Disposable; material?: Disposable | Disposable[] };
    if (mesh.geometry) geometries.add(mesh.geometry);
    const material = mesh.material;
    if (Array.isArray(material)) material.forEach((item) => item && materials.add(item));
    else if (material) materials.add(material);
  });
  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => material.dispose());
}
