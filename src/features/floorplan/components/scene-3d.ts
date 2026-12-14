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
  Box3,
  BufferGeometry,
  Group,
  LineBasicMaterial,
  Object3D,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  CanvasTexture,
  PlaneGeometry,
  PCFShadowMap,
  PerspectiveCamera,
  Plane,
  PointLight,
  Raycaster,
  SpotLight,
  SRGBColorSpace,
  Scene,
  ShapeUtils,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
  PMREMGenerator,
  RepeatWrapping,
  BufferAttribute,
  type Texture
} from "three";

// 宿主卡（geometry-card）只以类型方式引 three，运行时要从这里拿 Vector3 做投影。
export { Vector3 };
// 自然光输入也从这里出去：宿主动态 import 的是本模块，不必再引 environment-light。
export { readEnvironmentInput, type EnvironmentInput, type EnvironmentPreset } from "./environment-light";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import type { EnvironmentBackdrop } from "../../../domain/floorplan/environment-config";
import { createSceneEnvironment, type SceneEnvironment } from "./scene-3d-environment";

import {
  environmentSignature,
  resolveEnvironment,
  type EnvironmentInput,
  type EnvironmentPreset
} from "./environment-light";

import {
  edgeInwardNormal,
  formatArea,
  layerWallThickness,
  openRatioFromPosition,
  pointInPolygon,
  polygonArea,
  r7,
  roomArea
} from "../../../domain/floorplan/geometry";
import {
  DEFAULT_FLOOR_COLORS,
  DEFAULT_OPENING_COLORS,
  DEFAULT_WALL_COLORS,
  STYLE_SLOTS,
  type SurfaceMaterial
} from "../../../domain/floorplan/appearance";
import {
  buildWallNetwork,
  solidSpans,
  wallBoxes,
  type WallAtom,
  type WallRoomSide,
  type WallRun
} from "../../../domain/floorplan/walls";
import type {
  FloorplanDoorGeometry,
  FloorplanFurnitureStyle,
  FloorplanGeometryLayer,
  FloorplanRoomGeometry,
  FloorplanWindowGeometry
} from "../../../domain/floorplan/types";
import { fixtureFootprint, furnitureCategory, lightCategory, type FurnitureFinish } from "../../../domain/floorplan/catalog";
import {
  defaultLightShadeHeight,
  effectiveFurnitureBaseHeight,
  effectiveFurnitureHeight,
  standingLightDefaults
} from "../../../domain/floorplan/fixture-heights";
import { COVER_FURNITURE_TYPES, SCREEN_FURNITURE_TYPES, isPowerFurniture } from "../../../domain/floorplan/fixture-state";
import { CAMERA_FIT_SPAN } from "../../../domain/floorplan/projection";
import { relativeBrightness, type BoundEntityState } from "../../../domain/floorplan/entities";
import {
  assembleParts,
  emissiveMaterial,
  lightShadeGeometry,
  pendantCord,
  type MaterialSlot
} from "./furniture-models";
import { buildModel } from "./model-registry";
import {
  doorLeafHeight,
  doorPanels,
  windowPanels,
  type OpeningPanel,
  type OpeningPanelRole
} from "./opening-models";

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
/**
 * 挡在相机与房间之间的那几面墙，运行期换成这个高度的矮墙（不透明，见 applyWallView）。
 *
 * 早先的做法是把近墙剖切成半透明：浅色舞台上墙读作一圈玻璃幕墙，深色舞台上
 * 是一圈发黑的玻璃板；全高模式下更像整个户型罩在玻璃罩里。换成不透明矮墙之后，
 * 前排是矮墙、后排是实墙，屋里像被从靠相机的一侧掀开了屋顶。
 * 剖切高度（1.6）对俯视够用，但相机压低后仍挡住后排的家具；1.15 让后排的床和沙发露出来，
 * 外墙的剪影还在。
 */
export const NEAR_WALL_HEIGHT_M = 1.15;
/** 近墙最多挡住它背后这么多米深的地面；俯仰角越低，矮墙跟着压得越矮。 */
export const NEAR_WALL_HIDE_DEPTH_M = 1.25;
/** 朝向系数超过这个值的墙算「挡在相机前面」。0 = 与视线平行，1 = 正对相机。 */
const NEAR_WALL_FACING = 0.3;
/**
 * 已经算「近墙」的墙，要降到这个值以下才换回整墙。
 *
 * 两个阈值不重合 = 迟滞：视角停在 0.3 附近时，一度之间的抖动会让同一面墙在
 * 整墙 / 矮墙之间来回跳，墙上的门窗跟着闪进闪出。隔着 0.12 的带宽，一面墙
 * 在一次转动里只切换一次。
 */
const NEAR_WALL_RELEASE = 0.18;
/** 俯仰低于这个角度才显示门窗立挺（门套、窗套）。 */
const JAMB_PITCH_DEG = 55;
/** 剖切墙的窗顶离墙顶至少留这么宽一条实墙（过梁带）：玻璃顶到压顶的窗读作玻璃围栏。 */
const WINDOW_HEAD_BAND_M = 0.3;
/** 名牌离地高度（米）：压在家具的视线高度以下，不再浮在墙顶上方。 */
const LABEL_HEIGHT_M = 0.42;
/** 房名在屏幕上的最小字号（像素）：低于它读不出来，名牌按比例放大到这个字号；放大到头仍不够的按差距淡出。 */
const LABEL_TITLE_MIN_PX = 16;
/** 窄视口（手机竖屏的卡片）的最小字号：画布只有三百多像素宽，硬撑 16px 名牌会互相挤掉。 */
const LABEL_TITLE_MIN_PX_NARROW = 12;
/** 视口宽度低于它按窄屏字号走。 */
const LABEL_NARROW_VIEWPORT_PX = 480;
/** 房名在屏幕上的最大字号（像素）：放大到单个房间时名牌不再跟着长成巨幅标语。 */
const LABEL_TITLE_MAX_PX = 30;
/**
 * 名牌为了够到最小字号最多放大多少倍。
 *
 * 早先是 2.2：10m 宽的户型在手机竖屏里整层入画时房名原生只有 2~3px，放大 2.2 倍仍不到 9px，
 * 整层名牌全被淡出藏掉；桌面端也有房间放大到极限仍够不到当时的 14px，只能半透明显示（房名"又小又淡"）。
 * 名牌贴图按 64px 字号画，6 倍以内仍是在缩小贴图，不会糊；放大后的重叠交给逐块避让
 * （近的留、被压住的藏），不再靠字号上限压密度。
 */
const LABEL_MAX_GROW = 6;
/** 名牌淡出：放大到极限仍不到最小字号的名牌，从最小字号起越小事越淡，字号低于这个值就不再显示。 */
const LABEL_FADE_HIDE_PX = 9;
/** 墙脚环境光遮蔽条的宽度（米）。 */
const WALL_AO_WIDTH_M = 0.32;

/**
 * 品类材质表（基色 + 粗糙度/金属度）。
 *
 * 只有一套"灰米色"材质时，床、沙发、柜子、桌子在光下反应一样，整张图读起来就是一堆积木；
 * 社区里那些好看的效果，本质是"不同材质在光下反应不同"。家具文档里自定义了
 * color / material 的部件仍以自定义为准（见 styledMaterials），这里只是各品类的出厂值。
 */
const MATERIAL = {
  /** 木地板：暖色、半哑光，太阳与灯下有一条柔和高光 */
  floor: { color: "#D8B98C", roughness: 0.55 },
  /** 墙面：暖白乳胶漆 */
  wall: { color: "#EDE7DC", roughness: 0.78 },
  /** 玻璃：淡青、低粗糙度、半透明近似（不用 transmission：那要多渲染一整遍场景） */
  glass: { color: "#CFE3EA", roughness: 0.05, opacity: 0.4 },
  /** 拉丝铝 / 金属件：高金属度靠环境探针反出高光条 */
  metal: { color: "#B8BDC4", roughness: 0.3, metalness: 0.9 },
  /** 布艺：燕麦色（沙发、床）与炭灰（椅子、凳子）两档 */
  fabricOat: "#CFC6B8",
  fabricOatLight: "#DDD6CA",
  fabricCharcoal: "#4A4D52",
  /** 黄铜：把手、灯杆这类点缀件 */
  brass: { color: "#C9A24A", roughness: 0.3, metalness: 0.9 }
} as const;

/** 用炭灰布艺的件：座面小、放得零散，深色让它们在浅色地板上站得住 */
const CHARCOAL_FABRIC_TYPES = new Set(["office-chair", "chair", "folding-chair", "rocking-chair", "bar-stool", "stool", "bench"]);

/**
 * 单盏房灯在亮度 255 时的点光强度（three 的物理衰减，距离 1m 处约 6.5）。
 * 强度 = 相对亮度 × 这个系数：亮度调到 10% 就只剩 0.65，而不是以前"底薪 1.6 + 提成"。
 */
const ROOM_LIGHT_INTENSITY = 3.5;
/** 灯具自带点光源在亮度 255 时的强度。 */
const FIXTURE_LIGHT_INTENSITY = 2.5;
/** 灯罩自发光：亮度 255 时 1.5，关灯 0。 */
const FIXTURE_EMISSIVE_BASE = 0.25;
const FIXTURE_EMISSIVE_GAIN = 1.3;
/** 最多几间亮灯的房开投影：每盏投影灯多一遍深度 pass，所有材质也多一次阴影采样，只给最大的一间。 */
const ROOM_LIGHT_SHADOW_COUNT = 1;
/** 房灯投影贴图边长：只够看清家具落地的影子，不需要太阳阴影那么细。 */
const ROOM_LIGHT_SHADOW_MAP = 512;
/** 太阳阴影相机的半宽（米）：按户型尺寸给，太阳高时够用；低太阳时 applyEnvironmentLighting 按高度放宽。 */
const SUN_SHADOW_SPAN_M = 12;
/** 太阳阴影的 normalBias ≈ 4 个贴图 texel（跨度 24 m、贴图 2048）；阴影范围放宽时按比例放大。 */
const SUN_SHADOW_NORMAL_BIAS = 0.05;

/** 帘布缩放的下限：全开时也留 4% 的褶，帘布不会缩成一根线。 */
const CLOTH_MIN_SCALE = 0.04;
/** 扇叶转速（弧度 / 秒）：约 3 圈 / 秒，再快在 60fps 下会看着像倒转。 */
const SPIN_RAD_PER_SECOND = Math.PI * 2 * 3;

/**
 * 按开合比例收放一件家具里的帘布零件（userData.cloth，见 assembleParts）。
 * 比例 100 = 全开（帘布收起），0 = 关（帘布展开）；每片布围绕自己的 origin 缩放、
 * 位置随之贴过去，对开帘才收向两端、卷帘才向上卷进辊轴。
 */
function applyClothRatio(model: Group, ratio: number): void {
  const k = Math.max(CLOTH_MIN_SCALE, 1 - Math.max(0, Math.min(1, ratio)));
  model.traverse((child) => {
    const cloth = child.userData.cloth as { axis: "x" | "y"; origin: [number, number, number] } | undefined;
    const base = child.userData.basePosition as [number, number, number] | undefined;
    if (!cloth || !base) return;
    if (cloth.axis === "x") {
      child.scale.x = k;
      child.position.x = cloth.origin[0] + (base[0] - cloth.origin[0]) * k;
    } else {
      child.scale.y = k;
      child.position.y = cloth.origin[1] + (base[1] - cloth.origin[1]) * k;
    }
  });
}

/** 让一组里的旋转件（扇叶）转起来 / 停下；宿主据 hasSpinning 决定要不要跑动画帧。 */
export function setSpinning(group: Group, spinning: boolean): void {
  group.traverse((child) => {
    if (child.userData.spin) child.userData.spinning = spinning;
  });
}

/** 这组里有没有正在转的旋转件。 */
export function hasSpinning(group: Group): boolean {
  let found = false;
  group.traverse((child) => {
    if (child.userData.spinning) found = true;
  });
  return found;
}

/**
 * 推进所有在转的旋转件一帧，返回是否还有在转的件（false = 宿主可以停掉动画帧）。
 * dt 夹到 0.1s 以内：标签页从后台回来时那一帧的间隔会有几秒，不夹扇叶会瞬移。
 */
export function advanceSpinners(group: Group, dtSeconds: number): boolean {
  const step = Math.max(0, Math.min(0.1, dtSeconds)) * SPIN_RAD_PER_SECOND;
  let spinning = false;
  group.traverse((child) => {
    const axis = child.userData.spin as "x" | "y" | "z" | undefined;
    if (!axis || !child.userData.spinning) return;
    spinning = true;
    child.rotation[axis] += step;
  });
  return spinning;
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

/** 程序化表面贴图：木地板之外的材质（瓷砖 / 石材 / 地毯 / 水泥 / 壁纸条纹）。 */
type SurfaceKind = "tile" | "stone" | "carpet" | "concrete" | "stripes";

/** 每种材质一张贴图铺多少米见方。木地板的 3m 在 makeFloorTexture 里。 */
const SURFACE_TILE_M: Record<SurfaceKind, number> = {
  tile: 1.2,
  stone: 1.6,
  carpet: 1,
  concrete: 1.6,
  stripes: 0.6
};

const surfaceTextureCache = new Map<string, CanvasTexture>();

/** 给整张贴图叠一层细噪点：地毯绒面、水泥抹面的"颗粒感"。amount 是明度抖动幅度。 */
function speckle(context: CanvasRenderingContext2D, size: number, amount: number): void {
  const image = context.getImageData(0, 0, size, size);
  const data = image.data;
  for (let index = 0; index < data.length; index += 4) {
    const factor = 1 + (Math.random() - 0.5) * amount;
    data[index] = Math.min(255, data[index] * factor);
    data[index + 1] = Math.min(255, data[index + 1] * factor);
    data[index + 2] = Math.min(255, data[index + 2] * factor);
  }
  context.putImageData(image, 0, 0);
}

function surfaceTexture(kind: SurfaceKind, baseHex: string): CanvasTexture {
  const key = `${kind}|${baseHex}`;
  const cached = surfaceTextureCache.get(key);
  if (cached) return cached;
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  const base = new Color(baseHex);
  const shade = (light: number): string => `#${base.clone().offsetHSL(0, 0, light).getHexString()}`;
  if (context) {
    context.fillStyle = baseHex;
    context.fillRect(0, 0, size, size);
    if (kind === "tile") {
      // 4×4 的 300mm 砖，砖缝浅灰
      const cell = size / 4;
      for (let row = 0; row < 4; row += 1) {
        for (let col = 0; col < 4; col += 1) {
          context.fillStyle = shade((Math.random() - 0.5) * 0.03);
          context.fillRect(col * cell + 1.5, row * cell + 1.5, cell - 3, cell - 3);
        }
      }
      context.strokeStyle = "rgba(0, 0, 0, 0.16)";
      context.lineWidth = 3;
      for (let index = 0; index <= 4; index += 1) {
        const at = Math.min(size - 1.5, Math.max(1.5, index * cell));
        context.beginPath();
        context.moveTo(at, 0);
        context.lineTo(at, size);
        context.moveTo(0, at);
        context.lineTo(size, at);
        context.stroke();
      }
    } else if (kind === "stone") {
      // 石材：几道淡淡的风化云纹
      for (let vein = 0; vein < 9; vein += 1) {
        context.strokeStyle = vein % 2 === 0 ? "rgba(255, 255, 255, 0.16)" : "rgba(0, 0, 0, 0.06)";
        context.lineWidth = 1 + Math.random() * 2.5;
        const startX = Math.random() * size;
        const startY = Math.random() * size;
        context.beginPath();
        context.moveTo(startX, startY);
        context.bezierCurveTo(
          startX + (Math.random() - 0.5) * 300,
          startY + (Math.random() - 0.5) * 300,
          startX + (Math.random() - 0.5) * 500,
          startY + (Math.random() - 0.5) * 500,
          startX + (Math.random() - 0.5) * 600,
          startY + (Math.random() - 0.5) * 600
        );
        context.stroke();
      }
      speckle(context, size, 0.05);
    } else if (kind === "carpet") {
      speckle(context, size, 0.1);
    } else if (kind === "stripes") {
      // 壁纸：等宽竖条纹，明暗相差一档半
      const stripe = size / 6;
      for (let index = 0; index < 6; index += 2) {
        context.fillStyle = "rgba(255, 255, 255, 0.1)";
        context.fillRect(index * stripe, 0, stripe, size);
      }
      speckle(context, size, 0.03);
    } else {
      speckle(context, size, 0.07);
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  texture.repeat.set(1 / SURFACE_TILE_M[kind], 1 / SURFACE_TILE_M[kind]);
  surfaceTextureCache.set(key, texture);
  return texture;
}

/**
 * 把 BoxGeometry 的 UV 从"每面 0–1"改成"米"。
 *
 * 盒子的六个面默认各占满一张贴图：墙长 6m 与 0.3m 时，同一条砖缝被拉成不同粗细。
 * 换成米制之后，贴图按 repeat（每米多少张）在所有面上等比重复。
 */
function meterBoxUv(geometry: BoxGeometry, width: number, height: number, depth: number): void {
  const uv = geometry.getAttribute("uv") as BufferAttribute;
  // 面序：+x −x +y −y +z −z，每面 4 个顶点
  const faceSize: Array<[number, number]> = [
    [depth, height],
    [depth, height],
    [width, depth],
    [width, depth],
    [width, height],
    [width, height]
  ];
  for (let face = 0; face < 6; face += 1) {
    const [u, v] = faceSize[face] ?? [1, 1];
    for (let corner = 0; corner < 4; corner += 1) {
      const index = face * 4 + corner;
      uv.setXY(index, uv.getX(index) * u, uv.getY(index) * v);
    }
  }
  uv.needsUpdate = true;
}

/**
 * 把材质预设套到一个基色上：反光度、金属度、透明度、要不要贴木纹。
 *
 * 家具部件、门扇、窗框共用这一套——"亮面"在门上是烤漆，在家具上是钢琴漆，
 * 是同一种反光，不该各写一遍。
 */
function applySurface(material: MeshStandardMaterial, surface: SurfaceMaterial | undefined, tintHex: string): void {
  switch (surface) {
    case "gloss":
      material.roughness = 0.18;
      material.metalness = 0.02;
      break;
    case "metal":
      // 拉丝铝：高金属度靠环境探针反出高光条，颜色仍以自定义色为准
      material.roughness = MATERIAL.metal.roughness;
      material.metalness = MATERIAL.metal.metalness;
      break;
    case "fabric":
      material.roughness = 0.96;
      material.metalness = 0;
      break;
    case "wood":
      material.roughness = MATERIAL.floor.roughness;
      material.metalness = 0.02;
      material.map = floorTextureFor(tintHex);
      break;
    case "glass":
      material.roughness = MATERIAL.glass.roughness;
      material.metalness = 0.1;
      material.transparent = true;
      material.opacity = MATERIAL.glass.opacity;
      material.side = 2;
      material.depthWrite = false;
      break;
    case "matte":
    default:
      material.roughness = 0.8;
      material.metalness = 0;
  }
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

/** 楼层层级包围盒中心，用于把模型摆到相机前方。宿主卡把户型坐标换算成世界坐标时也要用它。 */
export function layerCenter(layer: FloorplanGeometryLayer): [number, number] {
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

/**
 * 立体视图真正要装进画面的范围（米，户型坐标）：房间外接盒，再并上房间外的家具，
 * 外扩半个墙厚与一段户外余量（窗台、门套、阳台栏板都比房间轮廓多出一圈）。
 */
export function layerExtent(layer: FloorplanGeometryLayer): { minX: number; minY: number; maxX: number; maxY: number } {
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
  for (const item of layer.furniture) {
    const [w, d] = fixtureFootprint(item);
    // 不看旋转：取对角线的一半，转任何角度都不会超出
    const r = Math.hypot(w, d) / 2;
    minX = Math.min(minX, item.at[0] - r);
    minY = Math.min(minY, item.at[1] - r);
    maxX = Math.max(maxX, item.at[0] + r);
    maxY = Math.max(maxY, item.at[1] + r);
  }
  if (!Number.isFinite(minX)) return { minX: -0.5, minY: -0.5, maxX: 0.5, maxY: 0.5 };
  const pad = layerWallThickness(layer) / 2 + CAMERA_FIT_PADDING_M;
  return { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
}

/** 取景盒在房间轮廓之外再留的余量（米）：窗台、门套、阳台栏板的出挑。 */
const CAMERA_FIT_PADDING_M = 0.25;

/** 楼层整体尺寸（米），光源高度等按它自适应。 */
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
  wallHeightM: number = CUT_WALL_HEIGHT_M,
  /**
   * 重建前那一组的 wallView（宿主换代时传旧组的）：把每面墙"上一帧是不是近墙"的迟滞状态搬过来。
   * 不传的话新组按严格阈值重判，视角恰好落在迟滞带里时，一次设备状态更新就会让一面矮墙突然长回整墙。
   */
  previousRule?: WallViewRule
): Group {
  const group = new Group();
  // 全高模式下不能用"墙顶"当地板/贴图的参考平面，统一走这个局部量
  const wallH = Math.max(0.4, wallHeightM);
  const center = layerCenter(layer);
  const extent = layerSize(layer);
  // 舞台明暗（仪表盘卡片接近白，编辑器 3D 弹窗是深灰）决定阴影与暗带该压多重
  const darkStage = relativeLuminance(palette.background) < 0.4;

  // 地面：按品类表走木地板色，再随主题的 --fp-room 偏一点（深浅两套主题不会同一张图）。
  // 与墙的明度差是"看起来像张图"的基础：地面要比墙深一档且偏暖——这是"木地板"与"白墙"的区分。
  const floorTint = new Color(MATERIAL.floor.color).lerp(new Color(palette.floor), 0.22);
  const floorTexture = floorTextureFor(`#${floorTint.getHexString()}`);
  const floorMaterial = new MeshStandardMaterial({
    normalMap: floorNormalMap(),
    normalScale: new Vector2(0.35, 0.35),
    map: floorTexture,
    // 贴图已经带色，color 保持白色只做微调
    color: 0xffffff,
    // 半哑光木地板：粗糙度 0.92 时地板吸光、一点高光都没有，读起来像铺了一层纸；
    // 0.55 让太阳与房灯在板面上拉出一条柔和高光，木纹才有"漆面"的质感
    roughness: MATERIAL.floor.roughness,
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
    roughness: MATERIAL.floor.roughness + 0.05,
    metalness: 0,
    emissive: new Color(palette.floorLit),
    emissiveIntensity: 0.05
  });
  // 墙体颜色决定 3D 图的"材质感"：纯白墙配白地就是泡沫盒。
  // 墙比地面深一档、外加一点冷调，明暗对比才出得来。
  // clone：lerp 就地改色，不 clone 会把 palette.wall 对象改掉，
  // 后面所有用 palette.wall 的地方（灯罩、地毯）都跟着偏色。
  // 墙面走暖白乳胶漆，随主题的 --fp-wall-solid 偏一点；墙是背景，必须比家具暗一档。
  const wallColor = new Color(MATERIAL.wall.color).lerp(new Color(palette.wall), 0.2);
  const wallMaterial = new MeshStandardMaterial({
    roughnessMap: wallRoughnessMap(),
    color: wallColor,
    roughness: MATERIAL.wall.roughness,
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
    color: new Color(`#${floorTint.getHexString()}`).multiplyScalar(0.62),
    roughness: 0.96,
    metalness: 0,
    // 楼板整块躺在房间地面正下方：深度上再往后推一点，远处 / 低俯仰角下不与地面抢同一个深度值
    //（见下面楼板定位处的说明）
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1
  });
  // 户外栏杆：深色金属扶手与立柱 + 透明玻璃栏板
  const railingMaterial = new MeshStandardMaterial({
    color: new Color("#5b6470"),
    roughness: 0.38,
    metalness: 0.55
  });
  const railingGlassMaterial = new MeshStandardMaterial({
    color: new Color(MATERIAL.glass.color),
    roughness: MATERIAL.glass.roughness,
    metalness: 0.1,
    transparent: true,
    opacity: MATERIAL.glass.opacity - 0.08,
    side: 2,
    depthWrite: false
  });
  // 挡在相机与房间之间的墙不做成半透明，而是在运行期换成一面不透明的矮墙
  // （见 NEAR_WALL_HEIGHT_M 与 applyWallView）。每节墙的「实墙」「矮墙」各成一组，
  // 转视角时只切显隐：以前"哪面墙近"按建组时的视角烘死，拖动旋转每转 1° 就要重建整个场景。
  const wallSides: WallViewRule["sides"] = [];
  // 门窗模型按所在墙归组：墙降成矮墙时，墙上的门窗跟着收起
  const wallOpenings: WallViewRule["openings"] = [];
  const wallOfFixture = new Map<string, number>();
  // 立挺（门套 / 窗套）单独成组：俯仰跨过阈值时整组显隐
  const jambNodes: Group[] = [];
  const wallPiers: WallViewRule["piers"] = [];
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
  // 布艺走燕麦色：暖灰、不偏色，和暖棕木器是同一族里更浅的一档，
  // 靠"布吸光、木反光"的粗糙度差区分，而不再靠以前那种偏蓝的冷灰——
  // 蓝灰布艺在暖光下会发脏，整间屋像蒙了一层灰。
  // 炭灰给椅子/凳子这类小件：座面小、放得零散，燕麦色在浅色地板上会直接消失。
  const softMaterial = new MeshStandardMaterial({
    color: new Color(MATERIAL.fabricOat).clone().lerp(new Color(palette.furniture).clone(), 0.12),
    roughness: 0.94,
    metalness: 0
  });
  // 座垫、床垫：比外框浅一档的燕麦色
  const softLightMaterial = new MeshStandardMaterial({
    color: new Color(MATERIAL.fabricOatLight).clone().lerp(new Color(palette.furniture).clone(), 0.18),
    roughness: 0.96,
    metalness: 0
  });
  const softDarkMaterial = new MeshStandardMaterial({
    color: new Color(MATERIAL.fabricCharcoal).clone().lerp(new Color(palette.wallEdge).clone(), 0.12),
    roughness: 0.92,
    metalness: 0
  });
  // 地毯材质：几乎与地面同色，只靠一点点色差和厚度暗示它是软装
  // 地毯：比地面深一点点的暖灰，既不像色斑也不至于消失
  const rugMaterial = new MeshStandardMaterial({
    color: new Color("#c4b8a8").clone().lerp(new Color(palette.floor).clone(), 0.30),
    roughness: 0.96,
    metalness: 0
  });
  // 点缀材质：把手、把手槽、水龙头这类小件，走黄铜——木器上一道暖金属是"有质感"最便宜的信号
  const accentMaterial = new MeshStandardMaterial({
    color: new Color(MATERIAL.brass.color),
    roughness: MATERIAL.brass.roughness,
    metalness: MATERIAL.brass.metalness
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
  // 结构件金属（栏杆/桌腿/管路）：拉丝铝，高金属度靠环境探针反出高光条
  const metalMaterial = new MeshStandardMaterial({
    color: new Color(MATERIAL.metal.color),
    roughness: MATERIAL.metal.roughness,
    metalness: MATERIAL.metal.metalness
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

  // 玻璃：淡青、低粗糙度 + 四成透明，能反出环境光又不完全透明。
  // 用半透明近似而不是 MeshPhysicalMaterial 的 transmission：transmission 要把整张场景
  // 再渲染一遍到透射缓冲，绘制调用直接翻倍。
  const windowMaterial = new MeshStandardMaterial({
    color: new Color(MATERIAL.glass.color),
    roughness: MATERIAL.glass.roughness,
    metalness: 0.1,
    transparent: true,
    opacity: MATERIAL.glass.opacity,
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
    color: wallColor.clone().lerp(new Color("#c9b79b").clone(), 0.52),
    roughness: 0.58,
    metalness: 0.02
  });
  const edgeMaterial = new LineBasicMaterial({
    color: new Color(palette.furnitureEdge),
    transparent: true,
    opacity: 0.55
  });

  // 墙不按"房间的边"画，按墙网画（domain/floorplan/walls.ts）。
  //
  // 按边画时，相邻两间房共用的一堵墙是两条边：完全重合的能靠端点去重合并，
  // T 型相接、部分重合的共线墙却是两条不同的边——各画各的，门洞只开在
  // 自己那条短边上，旁边的长边把它焊死。墙网先把所有边按"共线"归并成
  // 墙线，再按两侧有没有房间切成原子段，洞口按几何位置落到墙线上：
  // 一条墙只画一次，洞口是从哪间房的边上录的都一样。
  const network = buildWallNetwork(layer);
  const roomById = new Map(layer.rooms.map((room) => [room.roomId, room] as const));
  // 同一种外观只建一次材质：全屋 30 面墙共用一堵"白墙"的材质对象
  const styleCache = new Map<string, MeshStandardMaterial>();
  const cachedStyle = (key: string, make: () => MeshStandardMaterial): MeshStandardMaterial => {
    const hit = styleCache.get(key);
    if (hit) return hit;
    const material = make();
    styleCache.set(key, material);
    return material;
  };
  const wallHex = `#${wallColor.getHexString()}`;
  // 地面：没自定义时沿用主题派生的木地板；自定义了就按"材质 + 颜色"现画贴图
  // 房间多边形会互相重叠：AI 识图常把客餐厅画成一整块、再把卧室落在里面。两块地面完全共面时
  // 谁盖住谁只取决于深度值的浮点舍入——转视角时整片地面在两种地板之间翻来覆去，就是"闪烁的色块"。
  // 根治靠几何：按面积分层（最大的 0 层，依次往下），大房间的地面把压在它上面的小房间那块挖掉，
  // 场景里不再有互相重叠的地面（roomFloorPieces）。以前靠 polygonOffset / 亮灯抬高几毫米分先后，
  // 都是在赌 GPU 的深度精度：精度差的设备上照闪，抬高的大房间还会整个盖住嵌在里面的卧室。
  const floorTier = new Map<string, number>();
  layer.rooms
    .map((room, index) => ({ roomId: room.roomId, area: Math.abs(polygonArea(room.polygon)), index }))
    .sort((a, b) => b.area - a.area || a.index - b.index)
    .forEach((entry, tier) => floorTier.set(entry.roomId, tier));
  // 每间房上面压着哪些更小的重叠房间：它们的地面要从这间房的地面里挖掉
  const roomsAbove = new Map<string, FloorplanRoomGeometry[]>();
  for (const room of layer.rooms) {
    const tier = floorTier.get(room.roomId) ?? 0;
    roomsAbove.set(
      room.roomId,
      layer.rooms.filter(
        (other) => other !== room && (floorTier.get(other.roomId) ?? 0) > tier && polygonsOverlap(room.polygon, other.polygon)
      )
    );
  }
  const floorMaterialFor = (room: FloorplanRoomGeometry, lit: boolean): MeshStandardMaterial => {
    const style = room.floor;
    const kind = style?.material ?? "wood";
    // 选了木地板但没指定颜色 = 保持默认观感
    if (!style || (kind === "wood" && !style.color)) {
      return lit ? litMaterial : room.outdoor ? outdoorFloorMaterial : floorMaterial;
    }
    const color = style.color ?? mixHex(DEFAULT_FLOOR_COLORS[kind], palette.floor, 0.35);
    return cachedStyle(`floor|${kind}|${color}|${lit ? "lit" : "plain"}`, () => {
      const texture =
        kind === "wood" ? floorTextureFor(color)
        : kind === "tile" ? surfaceTexture("tile", color)
        : kind === "stone" ? surfaceTexture("stone", color)
        : kind === "carpet" ? surfaceTexture("carpet", color)
        : surfaceTexture("concrete", color);
      const material = new MeshStandardMaterial({
        map: texture,
        // 贴图已经带色，color 保持白色；亮灯时往灯色偏一点
        color: lit ? new Color("#ffffff").lerp(new Color(palette.floorLit), 0.1) : 0xffffff,
        roughness:
          kind === "tile" ? 0.3
          : kind === "stone" ? 0.5
          : kind === "carpet" ? 1
          : kind === "concrete" ? 0.95
          : MATERIAL.floor.roughness
      });
      if (kind === "wood" || kind === "stone") {
        material.normalMap = floorNormalMap();
        material.normalScale = new Vector2(0.35, 0.35);
      }
      if (lit) {
        material.emissive = new Color(palette.floorLit);
        material.emissiveIntensity = 0.05;
      }
      return material;
    });
  };
  // 墙面：按"墙的这一面朝哪间房"取那间房的墙面样式
  const wallFaceMaterialFor = (side: WallRoomSide | null): MeshStandardMaterial => {
    const style = side?.roomId ? (roomById.get(side.roomId)?.wall ?? null) : null;
    const kind = style?.material ?? "paint";
    // 乳胶漆不指定颜色 = 保持默认观感
    if (!style || (kind === "paint" && !style.color)) return wallMaterial;
    const color = style.color ?? mixHex(DEFAULT_WALL_COLORS[kind], palette.wall, 0.5);
    return cachedStyle(`wall|${kind}|${color}`, () => {
      const material = new MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.02 });
      if (kind === "wallpaper") {
        material.map = surfaceTexture("stripes", color);
        material.roughness = 0.85;
      } else if (kind === "tile") {
        material.map = surfaceTexture("tile", color);
        material.roughness = 0.3;
      } else if (kind === "wood") {
        material.map = floorTextureFor(color);
        material.roughness = 0.55;
      } else if (kind === "concrete") {
        material.map = surfaceTexture("concrete", color);
        material.roughness = 0.95;
      }
      return material;
    });
  };
  // 门窗的板件材质：同一樘门/窗的各个部件共用一套"材质 + 颜色"的配色
  const openingColor = (material: string, color: string | null): string => {
    if (color) return color;
    if (material === "wood") return mixHex(wallHex, DEFAULT_OPENING_COLORS.wood, 0.62);
    if (material === "paint") return mixHex(wallHex, DEFAULT_OPENING_COLORS.paint, 0.55);
    if (material === "metal") return DEFAULT_OPENING_COLORS.metal;
    return "#3f444c";
  };
  const openingPart = (color: string, surface: SurfaceMaterial): MeshStandardMaterial =>
    cachedStyle(`opening|${color}|${surface}`, () => {
      const material = new MeshStandardMaterial({ color, roughness: 0.6, metalness: 0 });
      applySurface(material, surface, color);
      return material;
    });
  const doorPartMaterial = (door: FloorplanDoorGeometry, role: OpeningPanelRole): MeshStandardMaterial => {
    const material = door.material ?? "wood";
    if (role === "glass") return windowMaterial;
    // 执手永远是金属：门是木质还是烤漆不改把手；轨道、门槛是深色金属与石材，不吃门扇配色
    if (role === "handle") return openingPart("#5c6068", "metal");
    if (role === "track") return openingPart("#4a4f57", "metal");
    if (role === "threshold") return openingPart("#9a8c7c", "matte");
    // 木质门不指定颜色 = 保持默认门色
    if (material === "wood" && !door.color) return doorMaterial;
    const color = openingColor(material, door.color);
    return openingPart(color, material === "paint" ? "gloss" : material === "metal" ? "metal" : "matte");
  };
  const windowFrameMaterial = (win: FloorplanWindowGeometry): MeshStandardMaterial => {
    const material = win.material ?? "paint";
    // 烤漆窗框不指定颜色 = 保持默认窗框色
    if (material === "paint" && !win.color) return frameMaterial;
    return openingPart(openingColor(material, win.color), material === "wood" ? "matte" : material === "metal" ? "metal" : "gloss");
  };
  // 家具的部件材质：只看这一件家具改过哪些槽位，没改的沿用目录默认。
  const styledMaterials = (
    base: Record<MaterialSlot, MeshStandardMaterial>,
    style: FloorplanFurnitureStyle | null
  ): Record<MaterialSlot, MeshStandardMaterial> => {
    if (!style) return base;
    const materials = { ...base };
    for (const slot of STYLE_SLOTS) {
      const custom = style[slot];
      const baseMaterial = base[slot];
      if (!custom || !baseMaterial || (!custom.color && !custom.material)) continue;
      const color = custom.color ?? `#${baseMaterial.color.getHexString()}`;
      materials[slot] = cachedStyle(`${baseMaterial.uuid}|${color}|${custom.material ?? ""}`, () => {
        const material = baseMaterial.clone();
        material.color = new Color(color);
        applySurface(material, custom.material, color);
        return material;
      });
    }
    return materials;
  };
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
  //
  // 板顶真的要落到 −1cm：以前 position.y = −0.021、板厚 0.04，板顶只在地面的 −1mm，
  // 相机退到十几米外时 1mm 已接近深度缓冲的分辨率，地面与楼板在同一片像素上轮流赢，
  // 转动视角就是一块块闪烁的暗色斑（楼板色比地面深 38%），转远了又"恢复正常"。
  // 配合材质上的 polygonOffset，近处低角度也不会再抢。
  {
    const site = new Mesh(
      new BoxGeometry(extent.width * 1.04, 0.04, extent.depth * 1.04),
      siteSlabMaterial
    );
    site.position.set(0, -0.03, 0);
    site.receiveShadow = true;
    group.add(site);
  }

  // ── 户外栏杆 ──
  // 户外区域的边扣掉与室内共用的墙之后，剩下的那几段才是栏杆（墙网已经算好）
  for (const rail of network.rails) {
    const length = Math.hypot(rail.x2 - rail.x1, rail.y2 - rail.y1);
    if (length <= 0.01) continue;
    addRailing(
      [rail.x1, rail.y1],
      [rail.x2, rail.y2],
      length,
      Math.atan2(rail.y2 - rail.y1, rail.x2 - rail.x1),
      (rail.x1 + rail.x2) / 2,
      (rail.y1 + rail.y2) / 2
    );
  }

  // ── 墙体 ──
  // 墙线的 left 侧是平面法向 (−uy, ux) 的一侧；盒子绕 y 轴转 −angle 之后，
  // 本地 +z 面正对着 left 侧，本地 −z 面正对着 right 侧——两面墙各用各的房间墙面样式。
  // 墙厚跟文档走（默认 0.12）：墙身、门窗套、转角短墙的判定都按这一个值
  const thickness = layerWallThickness(layer);
  // 墙比矮墙高不出多少时（自定义的低墙）不做矮墙形态，只保留实墙
  const stubHeight = wallH > NEAR_WALL_HEIGHT_M + 0.15 ? NEAR_WALL_HEIGHT_M : 0;
  type WallPiece = { start: number; end: number; bottom: number; top: number };

  // 实墙的墙身：沿墙按洞口下刀，每一小节再按高度带切（门洞上方留过梁，窗洞上下留墙），
  // 然后把落进过梁带的窗洞补回一条实墙——剖切高度下窗顶够到墙顶，
  // 不补这一条，玻璃就顶到压顶，窗读作玻璃围栏（见 WINDOW_HEAD_BAND_M）。
  // 每个原子段只立自己区间内的盒子（以前按整条墙段立，相邻原子段重复画了同一堵墙）。
  const solidPieces = (run: WallRun, atom: WallAtom): WallPiece[] => {
    const boxes = wallBoxes(run, atom.start, atom.end, wallH).slice();
    const bandBottom = wallH - WINDOW_HEAD_BAND_M;
    if (bandBottom > 0.3) {
      for (const opening of run.openings) {
        if (opening.kind !== "window" || opening.sill >= bandBottom || opening.top < wallH - 0.01) continue;
        const start = Math.max(opening.start, atom.start);
        const end = Math.min(opening.end, atom.end);
        if (end - start > 0.005) boxes.push({ start, end, bottom: bandBottom, top: wallH });
      }
    }
    return boxes;
  };

  // 矮墙的墙身：门洞照常断开，窗洞不另开（窗随墙一起收起）——取门洞沿墙的补集，每段一根整高的盒子
  const stubPieces = (run: WallRun, atom: WallAtom): WallPiece[] => {
    const from = atom.start;
    const to = atom.end;
    const cuts = run.openings
      .filter((opening) => opening.kind === "door" && opening.end > from && opening.start < to)
      .map((opening) => [Math.max(opening.start, from), Math.min(opening.end, to)] as const)
      .sort((a, b) => a[0] - b[0]);
    const pieces: WallPiece[] = [];
    let cursor = from;
    for (const [cutStart, cutEnd] of cuts) {
      if (cutStart > cursor + 0.005) pieces.push({ start: cursor, end: cutStart, bottom: 0, top: stubHeight });
      cursor = Math.max(cursor, cutEnd);
    }
    if (to > cursor + 0.005) pieces.push({ start: cursor, end: to, bottom: 0, top: stubHeight });
    return pieces;
  };

  // 一节墙的一种形态（实墙到 wallH，或矮墙到 stubHeight）：墙身 + 压顶 + 踢脚线。
  // capSpans 是这段墙"连续不断"的沿墙区间：压顶逐段盖，矮墙的门洞上方不横一根悬空的杆。
  const buildWallPiece = (
    into: Group,
    run: WallRun,
    atom: WallAtom,
    pieces: readonly WallPiece[],
    top: number,
    capSpans: ReadonlyArray<readonly [number, number]>
  ): void => {
    const angle = Math.atan2(run.uy, run.ux);
    const originX = run.ox - center[0];
    const originZ = run.oy - center[1];
    const hasLeft = Boolean(atom.left?.roomId);
    const hasRight = Boolean(atom.right?.roomId);
    const leftFace = wallFaceMaterialFor(atom.left);
    const rightFace = wallFaceMaterialFor(atom.right);
    for (const piece of pieces) {
      const spanLength = piece.end - piece.start;
      const pieceHeight = piece.top - piece.bottom;
      if (spanLength <= 0.005 || pieceHeight <= 0.005) continue;
      const geometry = new BoxGeometry(spanLength, pieceHeight, thickness);
      meterBoxUv(geometry, spanLength, pieceHeight, thickness);
      // 面序 +x −x +y −y +z −z：两端、顶、底、left 面、right 面
      const box = new Mesh(geometry, [wallEndMaterial, wallEndMaterial, wallCapMaterial, wallEndMaterial, leftFace, rightFace]);
      const along = (piece.start + piece.end) / 2;
      box.position.set(originX + run.ux * along, (piece.bottom + piece.top) / 2, originZ + run.uy * along);
      box.rotation.y = -angle;
      box.castShadow = true;
      box.receiveShadow = true;
      into.add(box);
    }
    // 压顶：墙顶一条略宽的亮边。墙线两端的压顶各伸出半个墙厚，
    // 转角处两条压顶互相咬合，否则墙角会露一个 2cm 的小缺口
    const firstAtom = run.atoms[0];
    const lastAtom = run.atoms[run.atoms.length - 1];
    for (const [capFrom, capTo] of capSpans) {
      const capLead = capFrom <= atom.start + 1e-6 && atom === firstAtom ? thickness / 2 : 0;
      const capTail = capTo >= atom.end - 1e-6 && atom === lastAtom ? thickness / 2 : 0;
      const capLength = capTo - capFrom + capLead + capTail;
      if (capLength <= 0.01) continue;
      const cap = new Mesh(new BoxGeometry(capLength, 0.02, thickness * 1.1), wallCapMaterial);
      const along = (capFrom - capLead + capTo + capTail) / 2;
      cap.position.set(originX + run.ux * along, top + 0.01, originZ + run.uy * along);
      cap.rotation.y = -angle;
      cap.castShadow = false;
      cap.receiveShadow = false;
      into.add(cap);
    }
    // 踢脚线：墙脚一条 8cm 高的细带，贴在房间那一侧的墙面上。
    // 它是"装修完的房子"和"几个盒子"的分界——墙与地面之间原本是一条生硬的直角缝。
    // 门洞处墙断开，踢脚线跟着断；窗下有墙，踢脚线不断。
    const skirtBand = solidSpans(run, 0, 0.08);
    for (const side of [{ has: hasLeft, sign: 1 }, { has: hasRight, sign: -1 }]) {
      if (!side.has) continue;
      for (const [spanFrom, spanTo] of capSpans) {
        for (const band of skirtBand) {
          const from = Math.max(band.start, spanFrom);
          const to = Math.min(band.end, spanTo);
          if (to - from <= 0.005) continue;
          // 墙线两端那一段各向外多伸一点，与转角咬合
          const lead = from <= atom.start + 1e-6 && atom === firstAtom ? thickness * 0.3 : 0;
          const tail = to >= atom.end - 1e-6 && atom === lastAtom ? thickness * 0.3 : 0;
          const skirtFrom = from - lead;
          const skirtTo = to + tail;
          if (skirtTo - skirtFrom <= 0.02) continue;
          const skirt = new Mesh(new BoxGeometry(skirtTo - skirtFrom, 0.08, 0.02), skirtMaterial);
          const along = (skirtFrom + skirtTo) / 2;
          const offset = (thickness / 2 + 0.01) * side.sign;
          skirt.position.set(
            originX + run.ux * along - run.uy * offset,
            0.04,
            originZ + run.uy * along + run.ux * offset
          );
          skirt.rotation.y = -angle;
          skirt.castShadow = false;
          skirt.receiveShadow = true;
          into.add(skirt);
        }
      }
    }
  };

  for (const run of network.runs) {
    for (const atom of run.atoms) {
      const hasLeft = Boolean(atom.left?.roomId);
      const hasRight = Boolean(atom.right?.roomId);
      if (!hasLeft && !hasRight) continue;
      const solid = new Group();
      const stub = new Group();
      group.add(solid, stub);
      const whole: ReadonlyArray<readonly [number, number]> = [[atom.start, atom.end]];
      buildWallPiece(solid, run, atom, solidPieces(run, atom), wallH, whole);
      const stubs = stubHeight > 0 ? stubPieces(run, atom) : [];
      buildWallPiece(stub, run, atom, stubs, stubHeight, stubs.map((piece) => [piece.start, piece.end] as const));
      // 两侧都是房间：墙横在相机和某一间房之间，哪一侧迎面都算近墙；
      // 只有一侧是房间：背离房间的那面朝外，它迎着相机才挡视线
      // （哪面近由 applyWallView 按当前视角判定，建组时不判）
      wallSides.push({
        solid,
        stub,
        ux: run.ux,
        uy: run.uy,
        both: hasLeft && hasRight,
        leftOnly: hasLeft,
        // 这节墙在平面上的线段（文档坐标，中点 + 方向 + 半长）：转角短墙按它判定落在哪条矮墙上
        line: { x: run.ox + run.ux * ((atom.start + atom.end) / 2), y: run.oy + run.uy * ((atom.start + atom.end) / 2), ux: run.ux, uy: run.uy, half: (atom.end - atom.start) / 2 }
      });
      const sideIndex = wallSides.length - 1;
      // 墙线首尾那节不足一个半墙厚的，是与另一条墙线在转角处重叠出的一小截。
      // 它归这条墙线管，但位置在另一条墙上：另一条墙降矮时它也得跟着降，
      // 否则矮墙头上立着一根到顶的短柱。
      if ((atom === run.atoms[0] || atom === run.atoms[run.atoms.length - 1]) && atom.end - atom.start <= thickness * 1.6) {
        const mid = (atom.start + atom.end) / 2;
        wallPiers.push({ node: solid, x: run.ox + run.ux * mid, y: run.oy + run.uy * mid });
      }
      // 这节墙上的门窗记到它名下：墙降成矮墙时门窗跟着收起
      for (const opening of run.openings) {
        const mid = (Math.max(opening.start, atom.start) + Math.min(opening.end, atom.end)) / 2;
        if (mid >= atom.start && mid <= atom.end && !wallOfFixture.has(opening.fixtureId))
          wallOfFixture.set(opening.fixtureId, sideIndex);
      }
    }
  }

  // 墙脚环境光遮蔽：墙与地面之间原本是一条生硬的直角缝，贴着墙脚压一条渐变暗带，
  // 墙才像"立在地上"，而不是"插在地板上"。这是接触阴影之外最便宜的一层落地感。
  const wallAoMaterial = new MeshBasicMaterial({
    map: wallAoTexture(),
    transparent: true,
    depthWrite: false,
    opacity: darkStage ? 0.34 : 0.2
  });
  // 家具脚下的软阴影：太阳光的阴影贴图分辨率有限，家具脚下贴着地面的那一圈暗影出不来，
  // 家具像悬在地板上方半厘米。一块径向渐变的贴片补上这一圈。
  const contactShadowMaterial = new MeshBasicMaterial({
    map: contactShadowTexture(),
    transparent: true,
    depthWrite: false,
    // 落地感靠这一圈：再淡家具就像悬在地板上方半厘米
    opacity: darkStage ? 0.5 : 0.38
  });
  const addContactShadow = (x: number, z: number, rotation: number, width: number, depth: number): void => {
    const blob = new Mesh(new PlaneGeometry(width, depth), contactShadowMaterial);
    blob.position.set(x, 0.012, z);
    // 旋转顺序是默认的 XYZ：先绕自身法线转（等价于绕世界 y 轴转 rotation），再摊平
    blob.rotation.set(-Math.PI / 2, 0, rotation);
    blob.renderOrder = 2;
    group.add(blob);
  };
  // 房名落点要避开的家具：按中心落在哪间房算，隔壁的家具不影响本间房
  const labelObstacles = layer.furniture.map((item) => {
    const [width, depth] = fixtureFootprint(item);
    return { x: item.at[0], y: item.at[1], radius: Math.max(width, depth) / 2 + 0.1 };
  });
  // 房名牌描边用的地面色：与 floorMaterialFor 同一套取色规则（自定义色 > 材质默认色 > 主题木地板）
  const floorTintHex = `#${floorTint.getHexString()}`;
  const roomFloorHex = (room: FloorplanRoomGeometry): string => {
    const style = room.floor;
    if (!style) return floorTintHex;
    if (style.color) return style.color;
    const kind = style.material ?? "wood";
    return kind === "wood" ? floorTintHex : mixHex(DEFAULT_FLOOR_COLORS[kind], palette.floor, 0.35);
  };

  for (const room of layer.rooms) {
    const poly = room.polygon;
    // 地面：用房间多边形（Shape 支持任意多边形；直接用 PlaneGeometry 覆盖 bounds 会溢到墙外）。
    // 压在它上面的小房间那块挖掉，全场没有两块重叠的地面——所有房间同一高度、不分亮灯与否，
    // 不再靠抬高 4 毫米或深度偏移分先后（抬高的那一块会整个盖住嵌在里面的卧室，深度偏移在
    // 精度不够的 GPU 上又压不住，转视角就闪）。
    const lit = litRoomIds.has(room.roomId);
    // 裁剪结果为空 = 这间房被上面的小房间整个盖住了，不画
    const floorPieces = roomFloorPieces(room, roomsAbove.get(room.roomId) ?? []);
    const geometry = floorPieces.length ? piecesToGeometry(floorPieces, center) : null;
    if (geometry) {
      const mesh = new Mesh(geometry, floorMaterialFor(room, lit));
      mesh.position.y = 0;
      mesh.receiveShadow = true;
      // 标记房间 id：仪表盘点地面要能打开这个房间的设备清单（pickRoomAt）；面积留给 pickRoomAt 在重叠时挑最小的那间
      mesh.userData.roomId = room.roomId;
      mesh.userData.roomArea = Math.abs(polygonArea(room.polygon));
      group.add(mesh);

      // 墙脚暗带：房间每条边内侧贴一条，深色那一边贴墙
      if (!room.outdoor) {
        for (let index = 0; index < poly.length; index += 1) {
          const a = poly[index];
          const b = poly[(index + 1) % poly.length];
          const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const normal = edgeInwardNormal(room, index);
          if (length < 0.3 || !normal) continue;
          const strip = new Mesh(new PlaneGeometry(length, WALL_AO_WIDTH_M), wallAoMaterial);
          strip.position.set(
            r7((a[0] + b[0]) / 2) - center[0] + normal[0] * (WALL_AO_WIDTH_M / 2),
            0.006,
            r7((a[1] + b[1]) / 2) - center[1] + normal[1] * (WALL_AO_WIDTH_M / 2)
          );
          // 先绕 y 轴转到墙的朝向、再摊平（欧拉序 YXZ）：贴图的深色边（画布顶行）
          // 落在 local +y，摊平后指向 −normal，正好贴墙那一侧
          strip.rotation.order = "YXZ";
          strip.rotation.set(-Math.PI / 2, Math.atan2(normal[0], normal[1]), 0);
          strip.renderOrder = 1;
          group.add(strip);
        }
      }
    }

    // 窗户玻璃与门扇。
    //
    // 只有洞口没有玻璃/门扇时，3D 的观感是"一堵被掏了几个洞的墙"——
    // 这是"空壳感"最直接的来源。社区里那些真实的效果，
    // 关键就是这些细节件：玻璃有反射、门板有厚度且半开。
    //
    // 每块板落在哪、朝哪开，不在这里另算：opening-models 从 2D 符号推出板件
    // （类型 / 铰链端 / 内外开向 / 门高 / 窗台高全部跟随配置），
    // 这里只把平面线段立成有厚度的网格——2D 与 3D 于是不可能各画各的。
    // 一樘门窗的全部模型装进一组：它所在的那节墙降成矮墙时，窗整组收起、门照旧立着（applyWallView）；
    // 立挺另成一组，只在低俯仰角显示。两件事都在运行期切显隐，不重建几何。
    const mountOpening = (fixtureId: string, kind: "door" | "window"): { node: Group; jambs: Group } => {
      const node = new Group();
      const jambs = new Group();
      node.add(jambs);
      jambNodes.push(jambs);
      const sideIndex = wallOfFixture.get(fixtureId);
      if (sideIndex !== undefined) wallOpenings.push({ node, side: sideIndex, kind });
      group.add(node);
      return { node, jambs };
    };
    const addPanel = (
      into: Group,
      panel: OpeningPanel,
      material: MeshStandardMaterial,
      fixtureId: string
    ): Mesh => {
      const alongX = panel.x2 - panel.x1;
      const alongY = panel.y2 - panel.y1;
      const length = Math.max(0.02, Math.hypot(alongX, alongY));
      const geometry = new BoxGeometry(length, panel.height, panel.thickness);
      meterBoxUv(geometry, length, panel.height, panel.thickness);
      const mesh = new Mesh(geometry, material);
      mesh.position.set(
        (panel.x1 + panel.x2) / 2 - center[0],
        panel.yBottom + panel.height / 2,
        (panel.y1 + panel.y2) / 2 - center[1]
      );
      // 平面方向 (dx, dy) 的板绕 y 轴转 -atan2(dy, dx)，与墙、踢脚线同一套朝向
      mesh.rotation.y = Math.atan2(-alongY, alongX);
      // 门绑了门磁/智能锁、窗绑了窗帘电机/窗磁时可以点开它（pickFixtureAt 按 fixtureId 拾取）
      mesh.userData.fixtureId = fixtureId;
      into.add(mesh);
      return mesh;
    };

    for (const win of layer.windows) {
      if (win.roomId !== room.roomId) continue;
      const sill = win.sill ?? 0.9;
      // 窗顶按配置；墙被剖切到窗顶附近时，墙顶留一条过梁带（WINDOW_HEAD_BAND_M），
      // 玻璃不再顶到压顶——顶到压顶的窗读作一圈玻璃围栏，墙也不像墙。
      const headLimit = wallH - WINDOW_HEAD_BAND_M;
      const glassWall = headLimit - sill >= 0.2 ? headLimit : wallH;
      // 纯洞口：墙上的洞就是全部，不装玻璃也不包边。
      // 实时开合（绑了报位置的 cover / 未绑定时的本地滑杆）按比例推拉或转扇，没数据时保持静态画法
      const panels = windowPanels(room, win, glassWall, openRatioFromPosition(boundStates?.get(win.id)?.position));
      if (!panels || panels.length === 0) continue;
      const edge = edgePlacement(poly, win.edgeIndex ?? 0, win.offsetRatio ?? 0.5, center);
      if (!edge) continue;
      const top = Math.min(glassWall, sill + (win.height ?? 1.4));
      const glassHeight = Math.max(0.2, top - sill);
      const { node, jambs } = mountOpening(win.id, "window");
      for (const panel of panels) {
        const glass = addPanel(node, panel, windowMaterial, win.id);
        glass.castShadow = false;
        glass.receiveShadow = false;
        // 平开窗扇、推拉窗的两扇玻璃都描一圈边：只画玻璃时，半开的窗扇和一块悬空的
        // 玻璃片分不开，推拉窗的两扇也只剩一条颜色略深的叠带
        if (panel.role === "sash" || (panel.role === "glass" && win.kind === "sliding"))
          glass.add(new LineSegments(new EdgesGeometry(glass.geometry), edgeMaterial));
      }
      // 窗框四边：上下横档 + 左右立挺。
      //
      // 只做上下两条时，洞口左右两个侧壁是裸露的墙剖面——
      // 12cm 厚的深色端面在斜视下就是两条竖带，看起来像渲染接缝。
      // 补上立挺把侧壁包进去之后，观感才从"墙上的洞"变成"一扇窗"。
      for (const frameY of [sill, top]) {
        const rail = new Mesh(new BoxGeometry(win.width, 0.035, thickness * 0.96), windowFrameMaterial(win));
        rail.position.set(edge.x, frameY, edge.z);
        rail.rotation.y = -edge.angle;
        node.add(rail);
      }
      // 竖向立挺只在低角度画：俯视时它贴在浅色墙上就是一条条短竖线，
      // 会被当成渲染接缝；低角度看进洞里时，它把洞口侧壁包成"一扇窗"。
      for (const side of [-1, 1]) {
        const jamb = new Mesh(new BoxGeometry(0.04, glassHeight, thickness * 0.96), windowFrameMaterial(win));
        const offset = (win.width / 2 - 0.02) * side;
        jamb.position.set(edge.x + Math.cos(edge.angle) * offset, sill + glassHeight / 2, edge.z + Math.sin(edge.angle) * offset);
        jamb.rotation.y = -edge.angle;
        jambs.add(jamb);
      }
    }
    for (const door of layer.doors) {
      if (door.roomId !== room.roomId) continue;
      const panels = doorPanels(room, door, wallH, openRatioFromPosition(boundStates?.get(door.id)?.position));
      if (!panels) continue;
      const edge = edgePlacement(poly, door.edgeIndex ?? 0, door.offsetRatio ?? 0.5, center);
      if (!edge) continue;
      const doorHeight = doorLeafHeight(door, wallH);
      const { node, jambs } = mountOpening(door.id, "door");
      for (const panel of panels) {
        const leaf = addPanel(node, panel, doorPartMaterial(door, panel.role), door.id);
        leaf.castShadow = panel.role !== "track" && panel.role !== "glass" && panel.role !== "threshold";
        leaf.receiveShadow = true;
        // 门板、门框描一圈边：门板色只比墙深一档，关着的门贴在墙面上、推拉门叠在墙面上，
        // 不描边就只剩一块浅色面，读不出"这里有一扇门"；玻璃门的横档立挺全靠描边才看得出框
        if (panel.role === "leaf" || panel.role === "frame") {
          leaf.add(new LineSegments(new EdgesGeometry(leaf.geometry), edgeMaterial));
        }
      }
      // 门套立挺只在低角度画（理由同窗）
      for (const side of [-1, 1]) {
        const jamb = new Mesh(new BoxGeometry(0.04, doorHeight, thickness * 0.96), doorPartMaterial(door, "frame"));
        const offset = (door.width / 2 + 0.02) * side;
        jamb.position.set(edge.x + Math.cos(edge.angle) * offset, doorHeight / 2, edge.z + Math.sin(edge.angle) * offset);
        jamb.rotation.y = -edge.angle;
        jambs.add(jamb);
      }
      // 门头只在洞口上方还有墙时画：剖切视图里标准门洞顶够到剖切面，
      // 再横一根梁就是悬在墙顶上的一截短杆
      if (doorHeight < wallH - 0.01) {
        const head = new Mesh(
          new BoxGeometry(door.width + 0.04, 0.04, thickness * 0.96),
          doorPartMaterial(door, "frame")
        );
        head.position.set(edge.x, doorHeight, edge.z);
        head.rotation.y = -edge.angle;
        node.add(head);
      }
    }

    // 房间名牌：立在房间里离墙、离家具都最远的那块空地上，高度压到家具的视线高度以下。
    // 以前按包围盒中心放、浮在墙顶上方：卧室的名牌正好压在床中间，客厅的压在茶几上。
    const label = labels.get(room.roomId);
    if (label) {
      // 名牌高度跟着户型走：大平层里 0.5m 的名牌只占屏宽几个百分点，字糊成一团；
      // 小户型自动缩小一点，避免名牌互相重叠。
      // 名牌跟着房间走：按整层宽度定一个上限，再按房间短边缩，小卫生间的名牌才不会盖住整间房
      const roomShort = Math.min(room.bounds.maxX - room.bounds.minX, room.bounds.maxY - room.bounds.minY);
      const pillHeight = Math.min(0.46, extent.width * 0.032, Math.max(0.24, roomShort * 0.2));
      // 描边取这间房地面的颜色：字像是"落在地板上"，而不是贴在画面上的一块贴纸
      const sprite = buildLabelSprite(label, room.outdoor ? "" : formatArea(roomArea(room)), palette, lit, pillHeight, roomFloorHex(room));
      // 标记成名牌：declutterLabels 靠它找出所有房名，按屏幕位置决定谁先让位
      sprite.userData.label = true;
      const anchor = labelAnchor(room, labelObstacles, [Math.sin((yawDeg * Math.PI) / 180), Math.cos((yawDeg * Math.PI) / 180)]);
      sprite.position.set(r7(anchor[0]) - center[0], LABEL_HEIGHT_M, r7(anchor[1]) - center[1]);
      group.add(sprite);
    }
  }

  // 家具与灯具：按品类用程序化几何建模（furniture-models.ts）。
  // 早先用一个盒子代表所有家具，30 件家具就是 30 块砖，"玩具感"主要来自这里。
  for (const item of layer.furniture) {
    const [w, d] = fixtureFootprint(item);
    const lightKind = lightCategory(item.lightKind);
    const bound = boundStates?.get(item.id) ?? null;
    const x = item.at[0] - center[0];
    const z = item.at[1] - center[1];
    const rotation = -(item.rotation * Math.PI) / 180;

    if (lightKind) {
      // 灯具：灯罩几何 + 发光材质 + 点光源，安装高度按品类给，离地 / 自身高度可覆盖（见 fixture-heights）。
      // 关键：灯泡装高（吸顶灯 2.75m）远超剖切墙顶（1.6m），
      // 直接放原位会变成悬在户型上方的一个孤零零的球。
      // 这里把灯罩压到剖切面下方一点，视觉上"从顶上挂下来"，
      // 与 2D 平面图里"灯具就该在天花板"的认知一致，又不会跑到画外。
      // 高度语义与普通家具一致：离地高度（baseHeightM）= 安装高度，自身高度（heightM）= 灯体高度。
      // 两者都优先于旧字段 mountHeight（早期文档的「安装高度」），再退回品类默认。
      // 落地式灯具（落地灯 / 台灯 / 草坪灯）是从底座往上立的：离地高度 = 底座所在面，
      // 自身高度 = 底座到灯罩顶的整灯高度；旧文档的 mountHeight 给的是灯罩离地高，折算成整灯高度。
      const baseOverride = Number.isFinite(item.baseHeightM) ? (item.baseHeightM as number) : null;
      const legacyMount = Number.isFinite(item.mountHeight) ? (item.mountHeight as number) : null;
      const naturalShadeHeight = defaultLightShadeHeight(lightKind.shape, [w, d]);
      const standing = standingLightDefaults(lightKind.key);
      let mountY: number;
      let shadeHeight: number;
      let baseY = 0;
      if (standing) {
        baseY = Math.min(baseOverride ?? standing.base, wallH - 0.2);
        const lampHeight = Math.max(
          0.12,
          Math.min(item.heightM ?? (legacyMount !== null ? legacyMount + naturalShadeHeight / 2 : standing.height), wallH - 0.1 - baseY)
        );
        // 灯罩保持自然尺寸，灯太矮时才压矮，灯罩顶 = 整灯高度
        shadeHeight = Math.min(naturalShadeHeight, Math.max(0.04, lampHeight - 0.06));
        mountY = baseY + lampHeight - shadeHeight / 2;
      } else {
        const installY = baseOverride ?? legacyMount ?? lightKind.mountHeight;
        mountY = Math.min(installY, wallH - 0.08);
        shadeHeight = Number.isFinite(item.heightM) ? Math.max(0.01, item.heightM as number) : naturalShadeHeight;
        if (shadeHeight > naturalShadeHeight) {
          // 灯罩比自然尺寸高（文档把自身高度调大了）：整体挪到墙顶以下、地面以上，
          // 不会穿出天花伸到户型上空，也不会钻进地板
          shadeHeight = Math.min(shadeHeight, wallH - 0.1);
          mountY = Math.max(0.02 + shadeHeight / 2, Math.min(mountY, wallH - 0.02 - shadeHeight / 2));
        }
      }
      const shadeTop = mountY + shadeHeight / 2;
      const on = bound?.on ?? false;
      const lit = on && lightKind.key !== "light-strip" ? true : on;

      // 吊线/支臂：没有它，吊灯就是悬在空中的球（从灯罩顶垂到剖切墙顶）
      if (lightKind.pendant && shadeTop < wallH - 0.2) {
        const cord = pendantCord(wallH - shadeTop);
        const cordMesh = new Mesh(cord.geometry, accentMaterial);
        cordMesh.position.set(x, shadeTop, z);
        group.add(cordMesh);
      }

      const shadeGeometry = lightShadeGeometry(lightKind.shape, { width: w, depth: d, height: shadeHeight });
      // 灯罩是漫射体，不是有色玻璃。
      //
      // 直接把实体光色（比如粉色灯 #ff7f7d）刷到灯罩上，会得到一个饱和色的
      // 锥形色块，读起来像塑料道具而不是"正在发光的灯"。真实灯罩会把手里的
      // 光散射开，观感是"白里透出一点灯色"，所以往白提 38%。
      // 关灯时的灯罩色：用户给这件灯配了「灯罩颜色」就用它，否则按调色板推
      const rawShade = lit ? bound?.hex ?? palette.floorLit : item.style?.body?.color ?? shadeGeometryColor(palette);
      // getHexString() 不带 "#"，而 Color 只认带 # 的十六进制串——少了它灯罩会静默变成
      // "白色灯罩 + 黑色自发光"，亮度开满也没有一点亮斑
      const shadeColor = lit
        ? `#${new Color(rawShade).clone().lerp(new Color("#ffffff").clone(), 0.38).getHexString()}`
        : rawShade;
      // 灯罩自发光跟着亮度走：满亮 1.5，调到 10% 只剩 0.38；关灯是普通瓷罩材质，一点亮斑都没有
      const level = relativeBrightness(bound);
      const shadeMaterial = lit
        ? emissiveMaterial(shadeColor, FIXTURE_EMISSIVE_BASE + level * FIXTURE_EMISSIVE_GAIN)
        : new MeshStandardMaterial({ color: shadeColor, roughness: 0.5, metalness: 0.05 });
      // 吸顶/筒灯/射灯没有吊线，只放一个圆盘会读成"悬空的盘子"。
      // 补一段向上的短柱通到剖切墙顶之外，观感上就是"装在天花板上"。
      if (standing) {
        // 落地灯 / 台灯 / 草坪灯是从下往上立的：灯杆从底座面立到灯罩底下，加一个圆底座。
        // 以前这里给它接的是一根通到剖切墙顶的短柱——灯罩悬在半空，
        // 顶上还凭空多出一截，在深色门洞前看着像挂在天花板上的锥体。
        // 灯杆与底座走黄铜：一盏灯上是全屋最合适的金属点缀位。
        const poleBottom = baseY + 0.02;
        const poleHeight = Math.max(0.02, mountY - shadeHeight / 2 - poleBottom);
        const pole = new Mesh(new CylinderGeometry(0.016, 0.016, poleHeight, 8), accentMaterial);
        pole.position.set(x, poleBottom + poleHeight / 2, z);
        pole.castShadow = true;
        group.add(pole);
        const baseRadius = Math.max(0.07, Math.min(w, d) * 0.28);
        const base = new Mesh(new CylinderGeometry(baseRadius, baseRadius, 0.02, 16), accentMaterial);
        base.position.set(x, baseY + 0.01, z);
        base.receiveShadow = true;
        group.add(base);
        // 底座落在地面上才补脚下阴影；抬到台面高度的（离地高度 > 0）下面没有地可接
        if (baseY < 0.05) addContactShadow(x, z, rotation, 0.7, 0.7);
      } else if (!lightKind.pendant && shadeTop <= wallH - 0.2) {
        const stubHeight = Math.max(0.06, wallH - shadeTop + 0.12);
        const stub = new Mesh(new CylinderGeometry(0.018, 0.018, stubHeight, 8), furnitureMaterial);
        stub.position.set(x, shadeTop + stubHeight / 2, z);
        group.add(stub);
      }

      const shade = new Mesh(shadeGeometry, shadeMaterial);
      shade.position.set(x, mountY, z);
      // 灯罩跟着配置的方向转：灯带、格栅灯是长条形，不转的话图上横着、3D 里竖着。
      // 吊线、灯杆、短柱都是圆柱，转不转都一样，不用管。
      shade.rotation.y = rotation;
      shade.castShadow = false;
      shade.receiveShadow = false;
      // 打标记给射线拾取：3D 里点灯要能认出点的是哪件家具
      shade.userData.fixtureId = item.id;
      shade.userData.pickable = true;
      group.add(shade);

      // 灯亮时给一盏真实点光源：只有自发光而没有光，地上不会有光斑，
      // 观感是"贴了张亮纸"而不是"灯开着"。
      // 强度 = 相对亮度 × 系数，没有底薪：亮度调低光斑就真的暗下去，关灯根本不建这盏灯。
      if (lit) {
        const point = new PointLight(
          lightTint(bound?.hex ?? palette.floorLit),
          level * FIXTURE_LIGHT_INTENSITY,
          Math.max(2.4, Math.min(7, Math.max(w, d) * 6))
        );
        point.position.set(x, mountY - shadeHeight / 2 + 0.03, z);
        point.castShadow = false;
        group.add(point);

        // 不再额外叠地面光斑：彩色灯会把地面糊成一大块饱和色、还会溢出房间边界。
        // 点光源本身就是真实照明，地面亮度由它决定才跟真实一致。
      }
      continue;
    }

    // 普通家具/设备：先查设备模型库（易来产品线），没有再回落到家具库，最后才是通用盒
    const category = furnitureCategory(item.type);
    // 自身高度：文档覆盖（heightM）优先，否则按品类默认（domain 里统一给答案，与属性面板一致）
    const itemHeight = effectiveFurnitureHeight(item);
    const modelSize = { width: w, depth: d, height: itemHeight };
    // 窗帘轨道：自身高度 = 帘布高度（用户要的就是"帘布多高"），轨道粗细固定用目录值（0.06），
    // 轨道顶边跟着离地高度走。模型库里轨道的帘布是定高的短褶，这里换成 heightM 高的一整片
    const isCurtainTrack = item.type === "curtain-track";
    const railHeight = furnitureCategory("curtain-track").height;
    const rawMount = effectiveFurnitureBaseHeight(item);
    const railTop = Math.min(rawMount, wallH - 0.02);
    // 剖切墙只画到 1.6m：帘布垂到墙顶下沿为止，不会伸到"墙外"
    const clothHeight = Math.max(0.05, Math.min(itemHeight, railTop - railHeight - 0.02));
    // 按品类 finish 挑底色：地毯几乎与地面同色、布艺走燕麦色（椅子类炭灰）、柜架深木、家电冷白、
    // 建筑结构灰白、其余暖棕木器。目录里每一项都标了 finish，这里不再按品类名猜。
    // 全屋家具一个颜色是"积木感"的主要来源之一。
    const finish: FurnitureFinish = category.finish ?? "wood";
    const isRug = finish === "rug";
    const charcoal = finish === "soft" && CHARCOAL_FABRIC_TYPES.has(item.type);
    const bodyMaterial =
      finish === "rug"
        ? rugMaterial
        : charcoal
          ? softDarkMaterial
          : finish === "soft"
            ? softMaterial
            : finish === "dark"
              ? woodDarkMaterial
              : finish === "structure"
                ? structureMaterial
                : finish === "appliance"
                  ? applianceMaterial
                  : furnitureMaterial;
    const parts = buildModel(
      item.type,
      isRug ? { ...modelSize, height: Math.max(0.015, Math.min(itemHeight, 0.04)) } : isCurtainTrack ? { ...modelSize, height: railHeight } : modelSize
    );
    if (isCurtainTrack) {
      for (const part of parts) {
        if (!part.cloth) continue;
        part.geometry.computeBoundingBox();
        const fold = part.geometry.boundingBox?.getSize(new Vector3());
        if (!fold) continue;
        part.geometry = new BoxGeometry(fold.x, clothHeight, fold.z);
        part.position = [part.position[0], -clothHeight / 2, part.position[2]];
      }
    }
    const baseMaterials: Record<MaterialSlot, MeshStandardMaterial> = {
      body: bodyMaterial,
      // 软包件内部的分块（座垫、枕头、床垫）比外框浅一档，层次才立起来
      soft: charcoal ? softMaterial : finish === "soft" ? softLightMaterial : finish === "appliance" ? applianceMaterial : furnitureMaterial,
      accent: accentMaterial,
      glass: glassMaterial,
      leaf: leafMaterial,
      metal: metalMaterial,
      water: waterMaterial
    };
    // 自定义外观：按部件槽位各改各的颜色与材质，没改的槽位沿用目录默认
    const materials = styledMaterials(baseMaterials, item.style);
    const model = assembleParts(parts, materials);
    // 帘轨类按实时开合比例收放：窗帘收向两端、卷帘 / 百叶向上卷（见 furniture-models 的 cloth 零件）
    if (COVER_FURNITURE_TYPES.has(item.type)) {
      const ratio = openRatioFromPosition(bound?.position);
      if (ratio !== null) applyClothRatio(model, ratio);
    }
    // 风扇开着：扇叶组进入旋转态，宿主看到 hasSpinning 才起动画帧
    if (item.type === "fan" && bound?.available && bound.on) setSpinning(model, true);
    // 安装高度（rawMount）：目录里标了 mountHeight 的（开关 1.3m、吸顶传感器 2.6m、窗帘电机 2.45m…）
    // 抬到对应高度，文档里的 baseHeightM / mountHeight 可覆盖。
    // 墙只画到剖切面（1.6m）：装得比墙高的件会悬在户型上空，所以
    //  - 贴墙件：安装高度压到剖切面附近；
    //  - 吸顶件 / 顶部悬挂件（hangs）：原点在顶边，整体压到剖切面下沿再往下垂，
    //    垂下的长度按可见高度裁掉（帘布不会伸到地板以下）。
    const topAnchored = category.mount === "ceiling" || Boolean(category.hangs);
    let mountHeight = rawMount;
    if (isCurtainTrack) {
      // 轨道底边 = 顶边减轨道粗细；帘布从轨道底下垂 clothHeight
      mountHeight = railTop - railHeight;
    } else if (topAnchored) {
      const top = Math.min(rawMount, wallH - 0.02);
      const visible = Math.max(0.05, Math.min(itemHeight, top - 0.02));
      model.scale.y = itemHeight > 0 ? visible / itemHeight : 1;
      mountHeight = top - visible;
    } else if (category.mount === "wall") {
      mountHeight = Math.min(rawMount, Math.max(wallH - itemHeight, 0.05));
    }
    // 离地高度 = 物件底边离地多高（types.ts 的约定）。模型库里不少模型的原点在中心（挂画、空调、微波炉…）
    // 或自带悬空 / 入地的零件（摇椅、蹦床、太阳能板…），直接摆会半截陷进地板或浮在半空，
    // 所以落地件 / 贴墙件统一按"模型最低点 = 离地高度"对齐；地毯是贴地层，保持原样
    if (!topAnchored && !isRug && !isCurtainTrack) {
      model.rotation.y = rotation;
      model.updateMatrixWorld(true);
      const local = new Box3().setFromObject(model);
      if (Number.isFinite(local.min.y)) mountHeight -= local.min.y;
    }
    model.position.set(x, mountHeight, z);
    model.rotation.y = rotation;
    // 整组打标记：点家具的任意零件都要能选中这件家具
    model.traverse((child) => {
      child.userData.fixtureId = item.id;
      child.userData.pickable = Boolean(item.entityId);
    });
    group.add(model);
    // 落地件脚下补一圈软阴影；地毯自己就是贴地层，贴墙件、吸顶件、悬挂件不落地，都不补
    if (!isRug && !topAnchored && category.mount !== "wall" && rawMount < 0.05) {
      addContactShadow(x, z, rotation, w + 0.34, d + 0.34);
    }

    // 开着的屏幕类电器（电视 / 显示器 / 智慧屏…）给一点状态提示：屏幕亮、关着是黑的。
    // 绑定实体与未绑定时的本地开关走同一条：都读 boundStates 里的 on。
    if (bound && bound.available && bound.on && SCREEN_FURNITURE_TYPES.has(item.type)) {
      const glowHeight = Math.min(itemHeight, w * 0.56) * 0.86;
      const glowGeometry = new BoxGeometry(w * 0.92, glowHeight, 0.012);
      const glow = new Mesh(glowGeometry, emissiveMaterial(bound.hex === "#c8c8c8" ? "#8fd0ff" : bound.hex, 0.55));
      glow.position.set(x, mountHeight + itemHeight * 0.52, z);
      glow.rotation.y = rotation;
      group.add(glow);
    } else if (bound && bound.available && bound.on && isPowerFurniture(item.type)) {
      // 其它电器开着：顶上一枚指示灯点（挂在模型里，随物件一起转）
      const dot = new Mesh(new SphereGeometry(0.018, 10, 8), emissiveMaterial("#ffb259", 1.2));
      dot.position.set(w * 0.3, itemHeight + 0.02, d * 0.18);
      dot.userData.fixtureId = item.id;
      model.add(dot);
    }
  }

  group.userData.wallView = {
    sides: wallSides,
    openings: wallOpenings,
    jambs: jambNodes,
    piers: wallPiers,
    wallHeight: wallH,
    wallThickness: thickness
  } satisfies WallViewRule;
  applyWallView(group, yawDeg, pitchDeg, previousRule);
  return group;
}

/**
 * 一张立在房间里的房名字标：地面色描边 + 房名，第二行面积，亮灯时带一个状态点。
 *
 * 没有底板：以前的灰色胶囊贴在画面上像一枚枚按钮，还把家具挡掉一块。
 * 现在字直接"落在地板上"——描边取这间房地面的颜色，把字和背后的木纹、阴影隔开；
 * 字色按地面明暗翻转：浅地面用深字，深地面翻成浅字 + 深描边，两套主题下都读得出。
 *
 * 用 Sprite 而不是贴在地面的 Mesh：贴地的字被墙一挡就看不见，
 * 而 Sprite 永远朝向相机，斜视、俯视、转视角都能读到房名。
 *
 * 画布尺寸按【文字本身】裁，不按固定 256×96：早先固定画布 + 固定世界宽度，
 * 短房名（"次卧"两个字）只占画布中间一小条，落到屏幕上只有几个像素高。
 * 现按 measureText 裁到文字外框 + 内边距，高度由调用方以米给出，房名再短也是同一字号。
 * 屏幕上的最小/最大字号由 declutterLabels 在摆放相机之后统一保证。
 */
function buildLabelSprite(
  title: string,
  detail: string,
  palette: ScenePalette,
  lit: boolean,
  heightM: number,
  floorHex: string
): Sprite {
  const titleSize = 64;
  const detailSize = 46;
  const titleFont = `600 ${titleSize}px system-ui, -apple-system, 'PingFang SC', sans-serif`;
  const detailFont = `500 ${detailSize}px system-ui, -apple-system, 'PingFang SC', sans-serif`;
  const measure = document.createElement("canvas").getContext("2d");
  const widthOf = (text: string, font: string): number => {
    if (!measure) return text.length * titleSize * 0.9;
    measure.font = font;
    return measure.measureText(text).width;
  };
  const dotRadius = lit ? Math.round(titleSize * 0.17) : 0;
  const dotGap = lit ? Math.round(titleSize * 0.2) : 0;
  // 内边距只留描边的宽度：没有底板，画布每多一圈，透明贴片就多占一块
  const padX = 12;
  const padY = 10;
  const gap = 4;
  const titleWidth = widthOf(title, titleFont) + dotRadius * 2 + dotGap;
  const detailWidth = detail ? widthOf(detail, detailFont) : 0;
  const titleLine = Math.round(titleSize * 1.12);
  const detailLine = detail ? Math.round(detailSize * 1.22) : 0;
  const width = Math.ceil(Math.max(titleWidth, detailWidth) + padX * 2);
  const height = Math.ceil(titleLine + (detail ? gap + detailLine : 0) + padY * 2);
  const floor = new Color(floorHex);
  // 阈值压到 0.32：地面在场景里是被灯打亮的，反照率 0.35 左右的木地板渲染出来已经是浅色，
  // 再按 0.42 判就会给出浅字，浅字压在浅木地板上只剩一团白雾。
  const darkFloor = relativeLuminance(floorHex) < 0.32;
  const darkStroke = `#${floor.clone().multiplyScalar(0.55).getHexString()}`;
  // 浅字配的描边固定用近黑的暖墨：夜里没开灯的房间，浅色木地板渲染出来是深褐，
  // 再拿"地面色调暗"当描边就成了深色描边压深色地面，字和地面之间没有分界。
  const nightStroke = "#1F1B18";
  const paint = (lightText: boolean): CanvasTexture => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    const textColor = lightText ? "#F7F3EC" : "#241F1B";
    const strokeColor = lightText ? (darkFloor ? darkStroke : nightStroke) : floorHex;
    if (ctx) {
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      ctx.miterLimit = 2;
      // 描边宽 = 字号的 14%：64px 的字描 9px，缩到屏幕上 13px 时还有 2px 宽的轮廓
      const strokeFor = (size: number): number => Math.max(2, Math.round(size * 0.16));
      const titleY = padY + titleLine / 2;
      // 状态点 + 房名作为一整块居中
      const titleCenter = width / 2 + (dotRadius * 2 + dotGap) / 2;
      const titleLeft = titleCenter - titleWidth / 2;
      // 先描边后填充：描边压在字形外圈，字腹保持实色
      ctx.lineWidth = strokeFor(titleSize);
      ctx.strokeStyle = strokeColor;
      ctx.font = titleFont;
      ctx.strokeText(title, titleCenter + dotRadius, titleY);
      if (dotRadius > 0) {
        ctx.beginPath();
        ctx.arc(titleLeft + dotRadius, titleY, dotRadius, 0, Math.PI * 2);
        ctx.fillStyle = palette.floorLit;
        ctx.fill();
        ctx.lineWidth = Math.max(2, strokeFor(titleSize) * 0.6);
        ctx.stroke();
      }
      ctx.fillStyle = textColor;
      ctx.fillText(title, titleCenter + dotRadius, titleY);
      if (detail) {
        ctx.font = detailFont;
        ctx.lineWidth = strokeFor(detailSize);
        ctx.strokeText(detail, width / 2, padY + titleLine + gap + detailLine / 2);
        ctx.fillStyle = lightText ? "rgba(244,241,234,0.78)" : "rgba(43,38,34,0.7)";
        ctx.fillText(detail, width / 2, padY + titleLine + gap + detailLine / 2);
      }
    }
    const texture = new CanvasTexture(canvas);
    // 默认的线性过滤会把斜视时被压扁的名牌糊成一片灰，用各向异性过滤保住可读性。
    texture.anisotropy = 8;
    return texture;
  };
  // 只绘制实际用到的字色纹理，避免未引用的 CanvasTexture 变成孤儿泄漏显存。
  // 白天地面被自然光照亮，深字更干净；夜里没开灯的房间是深褐的，只剩浅字读得出。
  // 开着灯的房间两种光线下地面都是亮的，始终用白天那一套。
  const dayUsesLight = darkFloor;
  const nightUsesLight = darkFloor || !lit;
  const darkText = !dayUsesLight || !nightUsesLight ? paint(false) : undefined;
  const lightText = dayUsesLight || nightUsesLight ? paint(true) : undefined;
  const dayMap = (dayUsesLight ? lightText : darkText)!;
  const nightMap = (nightUsesLight ? lightText : darkText)!;
  // depthTest: false + 高 renderOrder：名牌是"标注"而不是场景里的物体，
  // 被电视、柜子挡住就完全失去作用。
  // 关掉深度测试后它永远浮在最上层，像是贴在画面上的一层 UI 文字。
  const sprite = new Sprite(
    new SpriteMaterial({ map: dayMap, transparent: true, depthWrite: false, depthTest: false })
  );
  sprite.renderOrder = 20;
  sprite.userData.labelMaps = { day: dayMap, night: nightMap };
  // 世界单位：高 = heightM 米，宽按画布宽高比推出来
  const baseScale: [number, number] = [(heightM * width) / height, heightM];
  sprite.scale.set(baseScale[0], baseScale[1], 1);
  // declutterLabels 按这些标记在屏幕上保证最小字号、远处淡出
  sprite.userData.labelBaseScale = baseScale;
  sprite.userData.labelTitleRatio = titleLine / height;
  return sprite;
}

/**
 * 昼夜切换房名字色：夜里（自然光预设的 night）把没开灯房间的名牌换成浅字，回到白天换回深字。
 *
 * 字色取决于"地面此刻渲染出来是亮还是暗"，而这件事在建场景之后还会变：
 * 太阳落山、用户切主题都不会重建整组几何，所以每张名牌备两套贴图，这里只换 material.map。
 */
export function applyLabelNight(group: Group, night: boolean): void {
  group.traverse((node) => {
    const maps = node.userData.labelMaps as { day: CanvasTexture; night: CanvasTexture } | undefined;
    if (!maps) return;
    const material = (node as Sprite).material as SpriteMaterial;
    const map = night ? maps.night : maps.day;
    if (material.map !== map) {
      material.map = map;
      material.needsUpdate = true;
    }
  });
}

/**
 * 房间里的点 `[x, y]` 到房间各条边的最短距离（米）。
 * camera 是相机在平面上的方向：外侧朝着相机的那条边是这间房的"前墙"，
 * 当前视角下它会降成矮墙、在屏幕上盖住贴着它的东西，所以按打折后的距离算（离它要更远才算空）。
 */
function distanceToRoomEdges(
  x: number,
  y: number,
  polygon: ReadonlyArray<readonly [number, number]>,
  room?: FloorplanRoomGeometry,
  camera?: readonly [number, number]
): number {
  let best = Infinity;
  for (let index = 0; index < polygon.length; index += 1) {
    const a = polygon[index];
    const b = polygon[(index + 1) % polygon.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lengthSq = dx * dx + dy * dy;
    const t = lengthSq > 1e-9 ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / lengthSq)) : 0;
    let distance = Math.hypot(x - (a[0] + dx * t), y - (a[1] + dy * t));
    if (room && camera) {
      const normal = edgeInwardNormal(room, index);
      // 内法向与相机方向相反 = 房间在边的后方，这条边挡在房间与相机之间
      if (normal && normal[0] * camera[0] + normal[1] * camera[1] < -0.2) distance *= 0.45;
    }
    best = Math.min(best, distance);
  }
  return best;
}

/**
 * 房名落点：房间里离墙、离家具都最远的一块空地（略偏向房间中心）。
 *
 * 名牌按包围盒中心放时，卧室的名牌正好压在床中间、客厅的压在茶几上。
 * 这里在房间里按网格采样，取「离墙距离」与「离家具距离」的较小值最大的那个点；
 * 家具只算中心落在本间房内的，隔壁的家具不影响本间房；
 * 当前视角下的"前墙"按更远的距离要求算，名牌不贴着矮墙放。
 */
function labelAnchor(
  room: FloorplanRoomGeometry,
  obstacles: ReadonlyArray<{ x: number; y: number; radius: number }>,
  camera: readonly [number, number]
): [number, number] {
  const bounds = room.bounds;
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;
  const inside = obstacles.filter((item) => pointInPolygon([item.x, item.y], room.polygon));
  const span = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, 0.5);
  const step = Math.max(0.35, span / 18);
  let best: [number, number] = [centerX, centerY];
  let bestScore = -Infinity;
  for (let x = bounds.minX + step / 2; x < bounds.maxX + step / 2; x += step) {
    for (let y = bounds.minY + step / 2; y < bounds.maxY + step / 2; y += step) {
      if (!pointInPolygon([x, y], room.polygon)) continue;
      let clearance = distanceToRoomEdges(x, y, room.polygon, room, camera);
      for (const item of inside) clearance = Math.min(clearance, Math.hypot(x - item.x, y - item.y) - item.radius);
      // 离墙 2.2m 以外不再加分：否则大房间里的名牌总往离墙最远的一角跑；离中心越远略减分
      const score = Math.min(clearance, 2.2) - (Math.hypot(x - centerX, y - centerY) / span) * 0.4;
      if (score > bestScore) {
        bestScore = score;
        best = [x, y];
      }
    }
  }
  return best;
}

/** 实体光色往白拉一截：点光源直接用饱和的实体色，会把地板染成一大块色块。 */
function lightTint(hex: string): Color {
  return new Color(hex).lerp(new Color("#ffffff"), 0.5);
}

let wallAoTextureCache: Texture | null = null;
/** 墙脚环境光遮蔽条：画布顶行最深、往下渐透明（贴图顶边贴墙）。 */
function wallAoTexture(): Texture {
  if (!wallAoTextureCache) {
    const canvas = document.createElement("canvas");
    canvas.width = 8;
    canvas.height = 128;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const gradient = ctx.createLinearGradient(0, 0, 0, canvas.height);
      gradient.addColorStop(0, "rgba(0,0,0,0.55)");
      gradient.addColorStop(0.35, "rgba(0,0,0,0.22)");
      gradient.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    wallAoTextureCache = new CanvasTexture(canvas);
  }
  return wallAoTextureCache;
}

let contactShadowTextureCache: Texture | null = null;
/** 家具脚下的软阴影：径向渐变，中间深、边缘透明。 */
function contactShadowTexture(): Texture {
  if (!contactShadowTextureCache) {
    const size = 128;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      // 中心压到 0.6：贴片要在太阳阴影之外单独读出"家具脚下的那一圈暗"
      const gradient = ctx.createRadialGradient(size / 2, size / 2, size * 0.12, size / 2, size / 2, size / 2);
      gradient.addColorStop(0, "rgba(0,0,0,0.6)");
      gradient.addColorStop(0.62, "rgba(0,0,0,0.3)");
      gradient.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, size, size);
    }
    contactShadowTextureCache = new CanvasTexture(canvas);
  }
  return contactShadowTextureCache;
}

/** 一间房的照明摘要：亮着的灯数量、平均亮度、平均色温。 */
export type RoomLightInfo = {
  on: number;
  brightness: number;
  colorTempKelvin: number | null;
};

/** 色温轨迹的三个锚点：2200K 偏橙（烛光 / 白炽灯的暖）、3000K 暖白、6000K 冷白。 */
const KELVIN_WARM = 0xffc48c;
const KELVIN_SOFT = 0xffe2bd;
const KELVIN_COOL = 0xf2f7ff;

/**
 * 色温 → 灯光颜色。3000K 以下暖白、6000K 以上冷白，中间线性过渡。
 * warmth（0–1，太阳越低越大）把色温往下探：3000K 的灯入夜后约 2500K，冷白灯只略暖，不低于 2200K；
 * warmth 为 0 时与不带环境预设时完全一致（编辑器里的 3D 预览走的就是这条）。
 */
function kelvinToColor(kelvin: number | null, warmth = 0): Color {
  const base = Math.max(kelvin ?? 3000, 3000);
  const k = base - Math.min(1, Math.max(0, warmth)) * Math.min(base - 2200, 1400) * 0.6;
  if (k >= 6000) return new Color(KELVIN_COOL);
  if (k > 3000) return new Color(KELVIN_SOFT).lerp(new Color(KELVIN_COOL), (k - 3000) / 3000);
  return new Color(KELVIN_SOFT).lerp(new Color(KELVIN_WARM), (3000 - k) / 800);
}

/**
 * 按房间的灯光状态放灯。
 *
 * 这是 3D 户型图真正有价值的地方：灯亮着，房间就真的被照亮，
 * 亮度、色温跟着实体状态走。只把地面刷成橙色是"示意"，加了光才是"看家"。
 *
 * 每间亮灯的房一盏朝下的聚光灯（吸顶灯的照射方向），强度 = 相对亮度 × 系数：
 * 调光到 30% 房间就真的只剩三成亮。聚光而不是点光，是为了投影：
 * 点光的阴影是立方体贴图，一盏灯要画 6 遍深度；聚光只要 1 遍。
 * 只给最大的几间开投影（ROOM_LIGHT_SHADOW_COUNT），贴图 512——
 * 家具脚下那圈落地的影子要看得出来，又不能把帧率拖垮。
 *
 * warmth（0–1）是自然光预设的 indoorWarmth：太阳越低房间灯越暖（见 kelvinToColor）。
 */
export function buildRoomLights(
  layer: FloorplanGeometryLayer,
  roomLights: Map<string, RoomLightInfo>,
  /** 墙高（米）：光源要抬到这面墙的 72% 高处，全高模式不能还按剖切高度挂 */
  wallHeightM: number = CUT_WALL_HEIGHT_M,
  /** 室内灯光变暖的程度：自然光预设的 indoorWarmth，缺省不变暖 */
  warmth: number = 0
): Group {
  const group = new Group();
  const center = layerCenter(layer);
  const lightY = Math.max(0.4, wallHeightM) * 0.72;
  const candidates: Array<{ light: SpotLight; area: number }> = [];
  for (const room of layer.rooms) {
    const info = roomLights.get(room.roomId);
    if (!info || info.on <= 0) continue;
    const bounds = room.bounds;
    const x = r7((bounds.minX + bounds.maxX) / 2) - center[0];
    const z = r7((bounds.minY + bounds.maxY) / 2) - center[1];
    const spanX = bounds.maxX - bounds.minX;
    const spanY = bounds.maxY - bounds.minY;
    // 半对角线 + 余量：光锥要罩住整间房的地板，墙根才不会留一圈暗带
    const halfDiag = Math.hypot(spanX, spanY) / 2;
    const angle = Math.min(1.45, Math.atan2(halfDiag + 0.4, lightY));
    // 强度 = 相对亮度 × 系数。以前是"1.7 底薪 + 4.2 提成"，亮度调到 10% 也还剩 2.1，
    // 调光在 3D 里几乎看不出变化
    // 亮度量纲两边不一样：仪表盘卡（geometry-card.roomStats → brightnessOf）给的是 0~1，
    // 编辑器预览（panel.roomLightsFor）给的是 0~255；≤1 当作已归一化，否则按 255 折算
    const level = info.brightness > 1 ? info.brightness / 255 : info.brightness;
    const light = new SpotLight(
      kelvinToColor(info.colorTempKelvin, warmth),
      Math.max(0.02, level) * ROOM_LIGHT_INTENSITY,
      // 衰减半径按房间大小给，避免穿到隔壁
      Math.max(2.5, Math.min(9, halfDiag * 2 + 1.5)),
      angle,
      0.6,
      1.8
    );
    light.position.set(x, lightY, z);
    light.target.position.set(x, 0, z);
    light.castShadow = false;
    group.add(light);
    group.add(light.target);
    candidates.push({ light, area: spanX * spanY });
  }
  // 投影名额给最大的几间：小卫生间/走廊的影子没人看，大房间家具的落地影才值一遍深度 pass
  candidates.sort((a, b) => b.area - a.area);
  for (const { light } of candidates.slice(0, ROOM_LIGHT_SHADOW_COUNT)) {
    light.castShadow = true;
    light.shadow.mapSize.set(ROOM_LIGHT_SHADOW_MAP, ROOM_LIGHT_SHADOW_MAP);
    // 远裁面压到刚过地板：光锥在地板以下继续张开，会把隔壁房间的网格也拉进深度 pass
    // 投影视场只取光锥的 70%：深度 pass 按视场剔除网格，收窄一圈能少画一半物体；
    // 光锥外围还有光但没有影子，落地感主要来自房间中部，看不出区别
    light.shadow.focus = 0.7;
    light.shadow.camera.near = 0.3;
    light.shadow.camera.far = lightY + 0.15;
    light.shadow.bias = -0.0006;
    light.shadow.normalBias = 0.03;
    light.shadow.radius = 3;
  }
  return group;
}

// ---- 地面裁剪：房间多边形互相重叠时，大房间的地面把压在它上面的小房间那块挖掉 ----
//
// 两块共面的地面谁盖住谁，只取决于深度值的浮点舍入——按层 polygonOffset、亮灯抬高几毫米都只是在
// 赌深度精度（嵌入式 GPU、手机上赌输就是转视角时整片地面在两种地板间翻来覆去）。真正的解法是
// 场景里不出现重叠的地面：每间房的地面 = 自己的多边形 − 压在它上面的重叠房间。做法是把两边都
// 三角剖分成凸块，再用小房间每个三角形的边当刀，一次次把大房间的凸块切成"内侧 / 外侧"，外侧留下。

/** 平面坐标点（米）。 */
type PlanPoint = [number, number];
/** 切出来的碎块面积小于这个数就不要了（1 平方毫米）：共边、擦边时会切出零面积的细条。 */
const PIECE_MIN_AREA_M2 = 1e-6;
/** 边的左右判定容差（叉积，平方米）。 */
const EDGE_EPS = 1e-9;

type PlanBounds = { minX: number; minY: number; maxX: number; maxY: number };

function planBounds(points: readonly PlanPoint[]): PlanBounds {
  const bounds: PlanBounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const [x, y] of points) {
    bounds.minX = Math.min(bounds.minX, x);
    bounds.minY = Math.min(bounds.minY, y);
    bounds.maxX = Math.max(bounds.maxX, x);
    bounds.maxY = Math.max(bounds.maxY, y);
  }
  return bounds;
}

function boundsOverlap(a: PlanBounds, b: PlanBounds): boolean {
  return a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;
}

/** 点 p 在有向边 a→b 的哪一侧：左（逆时针多边形的内部）为正。 */
function edgeSide(a: PlanPoint, b: PlanPoint, p: PlanPoint): number {
  return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
}

function planSignedArea(a: PlanPoint, b: PlanPoint, c: PlanPoint): number {
  return edgeSide(a, b, c) / 2;
}

/** 凸多边形面积（顶点顺序不限）。 */
function convexArea(poly: readonly PlanPoint[]): number {
  let sum = 0;
  for (let index = 1; index + 1 < poly.length; index += 1) sum += planSignedArea(poly[0], poly[index], poly[index + 1]);
  return Math.abs(sum);
}

function onSegment(p: PlanPoint, s: PlanPoint, e: PlanPoint): boolean {
  return (
    p[0] >= Math.min(s[0], e[0]) - EDGE_EPS &&
    p[0] <= Math.max(s[0], e[0]) + EDGE_EPS &&
    p[1] >= Math.min(s[1], e[1]) - EDGE_EPS &&
    p[1] <= Math.max(s[1], e[1]) + EDGE_EPS
  );
}

/** 线段 a–b 与 c–d 是否相交（端点相触、共线重叠都算）。 */
function segmentsCross(a: PlanPoint, b: PlanPoint, c: PlanPoint, d: PlanPoint): boolean {
  const d1 = edgeSide(c, d, a);
  const d2 = edgeSide(c, d, b);
  const d3 = edgeSide(a, b, c);
  const d4 = edgeSide(a, b, d);
  if (d1 * d2 < 0 && d3 * d4 < 0) return true;
  return (
    (Math.abs(d1) <= EDGE_EPS && onSegment(a, c, d)) ||
    (Math.abs(d2) <= EDGE_EPS && onSegment(b, c, d)) ||
    (Math.abs(d3) <= EDGE_EPS && onSegment(c, a, b)) ||
    (Math.abs(d4) <= EDGE_EPS && onSegment(d, a, b))
  );
}

/** 两个房间多边形有没有重叠。共边也算：裁剪时共边那一侧切不出面积，无害。 */
function polygonsOverlap(a: ReadonlyArray<PlanPoint>, b: ReadonlyArray<PlanPoint>): boolean {
  if (!boundsOverlap(planBounds(a), planBounds(b))) return false;
  if (a.some((point) => pointInPolygon(point, b)) || b.some((point) => pointInPolygon(point, a))) return true;
  for (let i = 0; i < a.length; i += 1) {
    for (let j = 0; j < b.length; j += 1) {
      if (segmentsCross(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true;
    }
  }
  return false;
}

/** 平面多边形 → 三角形（earcut，和 ShapeGeometry 同一套，凹多边形的切法一致）。 */
function triangulatePlan(polygon: ReadonlyArray<PlanPoint>): PlanPoint[][] {
  if (polygon.length < 3) return [];
  const contour = polygon.map(([x, y]) => new Vector2(x, y));
  return ShapeUtils.triangulateShape(contour, []).map(([i, j, k]) => [
    [contour[i].x, contour[i].y],
    [contour[j].x, contour[j].y],
    [contour[k].x, contour[k].y]
  ]);
}

function toCounterClockwise(tri: PlanPoint[]): PlanPoint[] {
  return planSignedArea(tri[0], tri[1], tri[2]) < 0 ? [tri[0], tri[2], tri[1]] : tri;
}

/** 凸块沿有向边 a→b 切成内侧（左侧，含线上的点）和外侧；线上的点两边都放，切点也两边都放。 */
function splitByEdge(piece: readonly PlanPoint[], a: PlanPoint, b: PlanPoint): { inside: PlanPoint[]; outside: PlanPoint[] } {
  const inside: PlanPoint[] = [];
  const outside: PlanPoint[] = [];
  for (let index = 0; index < piece.length; index += 1) {
    const p = piece[index];
    const q = piece[(index + 1) % piece.length];
    const dp = edgeSide(a, b, p);
    const dq = edgeSide(a, b, q);
    if (dp >= 0) inside.push(p);
    if (dp <= 0) outside.push(p);
    if (dp * dq < 0) {
      const t = dp / (dp - dq);
      const cross: PlanPoint = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      inside.push(cross);
      outside.push(cross);
    }
  }
  return { inside, outside };
}

/** 凸块 − 一个逆时针的凸多边形：返回落在它外面的所有凸块（落在里面的那块丢弃）。 */
function subtractConvex(piece: readonly PlanPoint[], cutter: readonly PlanPoint[]): PlanPoint[][] {
  const out: PlanPoint[][] = [];
  let rest: PlanPoint[] = [...piece];
  for (let index = 0; index < cutter.length && rest.length >= 3; index += 1) {
    const { inside, outside } = splitByEdge(rest, cutter[index], cutter[(index + 1) % cutter.length]);
    if (outside.length >= 3 && convexArea(outside) > PIECE_MIN_AREA_M2) out.push(outside);
    rest = inside;
  }
  return out;
}

/**
 * 房间的地面区域：房间多边形 − 压在它上面的重叠房间，返回凸块列表。
 * 房间被整个盖住、或多边形退化时返回空数组（调用方决定要不要兜底）。
 */
export function roomFloorPieces(room: FloorplanRoomGeometry, roomsAbove: readonly FloorplanRoomGeometry[]): PlanPoint[][] {
  if (roomsAbove.length === 0) return triangulatePlan(room.polygon);
  const cutters = roomsAbove
    .flatMap((other) => triangulatePlan(other.polygon))
    .map((tri) => ({ tri: toCounterClockwise(tri), bounds: planBounds(tri) }));
  const pieces: PlanPoint[][] = [];
  for (const tri of triangulatePlan(room.polygon)) {
    let current: PlanPoint[][] = [tri];
    for (const cutter of cutters) {
      current = current.flatMap((piece) =>
        boundsOverlap(planBounds(piece), cutter.bounds) ? subtractConvex(piece, cutter.tri) : [piece]
      );
      if (!current.length) break;
    }
    pieces.push(...current.filter((piece) => convexArea(piece) > PIECE_MIN_AREA_M2));
  }
  return pieces;
}

/**
 * 地面凸块 → 贴地几何体。
 *
 * 不用包围盒：L 形/折线房间用包围盒会溢出到墙外，3D 俯视时一眼就能看出地面盖住了别的房间。
 * 顶点、法线、UV 都直接写成 ShapeGeometry 摊平后的样子：平面三角形的顶点按 (x, y) 顺时针排，
 * 绕 X 转 −90° 后法线才朝上（平面 y 轴向下，和 Shape 的 y 轴相反）；UV 取 (x, −z)，
 * 和以前 Shape 的 (x, y) 一致，贴图相位不变。
 */
function piecesToGeometry(pieces: readonly PlanPoint[][], center: [number, number]): BufferGeometry | null {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const push = (a: PlanPoint, b: PlanPoint, c: PlanPoint) => {
    // 平面顺时针 → 世界法线朝上
    const [p, q, r] = planSignedArea(a, b, c) > 0 ? [a, c, b] : [a, b, c];
    for (const point of [p, q, r]) {
      const world = toWorld(point[0], point[1], 0, center);
      positions.push(world.x, world.y, world.z);
      normals.push(0, 1, 0);
      uvs.push(world.x, -world.z);
    }
  };
  for (const piece of pieces) {
    for (let index = 1; index + 1 < piece.length; index += 1) push(piece[0], piece[index], piece[index + 1]);
  }
  if (!positions.length) return null;
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute("normal", new BufferAttribute(new Float32Array(normals), 3));
  geometry.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
  return geometry;
}

/** 渲染器 + 场景 + 相机的一次性初始化产物。 */
export type Scene3dContext = {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  /** 灯具点光源挂在独立组里，重建楼层时只清这一组 */
  lights: Group;
  /** 当前生效的自然光预设（sun.sun / weather.* / 本地时段） */
  environment?: EnvironmentPreset;
  /** 重新套一遍自然光：宿主在 hass 的 sun / weather 状态变化时调用，缺省回退到固定预设 */
  setEnvironment?: (input?: EnvironmentInput | null) => EnvironmentPreset;
  /** 自然光灯具组（太阳、天光、环境光、补光）。宿主只该用 setEnvironment，不要自己拧灯 */
  lightRig?: { sun: DirectionalLight; hemi: HemisphereLight; ambient: AmbientLight; fill: DirectionalLight };
  /** 主题舞台色（palette.background）：天空着色器画不出来时画布的 CSS 兜底色 */
  stageBackground?: Color;
  /**
   * 出一帧：先按相机更新天空 / 雾 / 云的朝向并推进天气动画（dt 秒，0 = 静止），再渲染。
   * 带天气动画（云 / 雨 / 雪）时宿主必须走这里而不是 renderer.render，否则粒子不动。
   * dynamicShadows：这一帧里有会投影的东西在动（扇叶），阴影贴图跟着重画；只有天气粒子在动时不必。
   */
  render?: (dt?: number, dynamicShadows?: boolean) => void;
  /** 当前环境是否带动画（云 / 雨 / 雪）：宿主据此决定开不开 rAF 循环 */
  readonly animated: boolean;
  /** 带下落的雨 / 雪：比只有云飘动需要更密的帧 */
  readonly precipitating?: boolean;
  /** prefers-reduced-motion：关掉天气动画，粒子静止但仍然画 */
  setMotionEnabled?: (enabled: boolean) => void;
  /** 楼板尺寸（米）：户外的铺装围边、种植土、楼板阴影与地面平顶半径按它摆。建完楼层组后调用一次 */
  setPlanSize?: (width: number, depth: number) => void;
  /** 当前环境预设里"室内灯光该多暖"（0–1）：宿主把它并进房灯的重建键 */
  readonly indoorWarmth?: number;
  /** 户外环境（天空穹顶 / 地面 / 云 / 降水）；applyEnvironmentLighting 每次套预设时一并更新 */
  outdoor?: SceneEnvironment;
  dispose: () => void;
};

/**
 * 把自然光预设套到场景上：曝光、环境探针权重、太阳方位/色温/强度、天光、阴影软硬，
 * 以及户外（天空穹顶 / 雾 / 地面 / 云 / 降水）的外观。
 *
 * 夜里不关 sun.castShadow（灯数变了 three 会重编译所有材质的着色器），只把强度归零、
 * 阴影贴图停更；回到白天再打开 autoUpdate。
 */
export function applyEnvironmentLighting(context: Scene3dContext, input?: EnvironmentInput | null): EnvironmentPreset {
  const preset = resolveEnvironment(input);
  const rig = context.lightRig;
  const { renderer, scene } = context;
  renderer.toneMappingExposure = preset.exposure;
  scene.environmentIntensity = preset.environmentIntensity;
  // 舞台背景：有户外环境时天空穹顶铺满整幅画面，scene.background 置空（着色器失效时透出画布的 CSS 舞台色）；
  // 没有户外环境（编辑器预览）沿用底图染色
  scene.background = context.outdoor ? null : backdropColor(context.stageBackground ?? new Color("#eceff3"), preset.backdrop);
  context.outdoor?.apply(preset);
  if (!rig) {
    context.environment = preset;
    return preset;
  }
  rig.ambient.intensity = preset.ambient;
  rig.hemi.color.set(preset.hemi.sky);
  rig.hemi.groundColor.set(preset.hemi.ground);
  rig.hemi.intensity = preset.hemi.intensity;
  rig.fill.intensity = preset.fill;
  // 太阳方位：北 = 0°、顺时针（与 sun.sun 的 azimuth 同约定）；户型 y 轴向南，
  // three 的 +z 对应户型 +y，所以南 = +z
  const azimuth = (preset.sun.azimuthDeg * Math.PI) / 180;
  const elevation = (preset.sun.elevationDeg * Math.PI) / 180;
  rig.sun.position.set(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), -Math.cos(azimuth) * Math.cos(elevation)).multiplyScalar(20);
  rig.sun.color.set(preset.sun.color);
  rig.sun.intensity = preset.sun.intensity;
  rig.sun.shadow.radius = preset.shadowRadius;
  rig.sun.shadow.autoUpdate = !preset.night;
  if (!preset.night) rig.sun.shadow.needsUpdate = true;
  // 低太阳时墙影拉得很长（1 m 墙在 8° 高度下影子 7 m）：阴影相机范围按太阳高度放宽，
  // 免得影子在户外的地面上被裁成方块。范围变了才更新投影矩阵；normalBias 跟着 texel 尺寸放大，否则压不住条纹。
  const span = sunShadowSpan(preset.sun.elevationDeg);
  if (span !== rig.sun.shadow.camera.right) {
    const shadowCamera = rig.sun.shadow.camera;
    shadowCamera.left = -span;
    shadowCamera.right = span;
    shadowCamera.top = span;
    shadowCamera.bottom = -span;
    shadowCamera.updateProjectionMatrix();
    rig.sun.shadow.normalBias = SUN_SHADOW_NORMAL_BIAS * (span / SUN_SHADOW_SPAN_M);
  }
  context.environment = preset;
  return preset;
}

/** 底图各档在舞台色上的染色：白天原样，黄昏染暖，夜里压成深蓝。只在没有户外环境的场景（编辑器预览）里用。 */
const BACKDROP_TINT: Record<Exclude<EnvironmentBackdrop, "auto" | "day">, { color: string; amount: number }> = {
  dusk: { color: "#E9A86B", amount: 0.6 },
  night: { color: "#101623", amount: 0.9 }
};

/** 预设的底图 → 场景背景色。没有底图（跟随 HA）或「白天」就是舞台色本身。 */
function backdropColor(stage: Color, backdrop?: EnvironmentBackdrop): Color {
  if (!backdrop || backdrop === "auto" || backdrop === "day") return stage;
  const tint = BACKDROP_TINT[backdrop];
  return stage.clone().lerp(new Color(tint.color), tint.amount);
}

/** 有户外地面时相机的最低高度（米）：俯角压得很低时取景会把相机送到草坪以下，地面是单面的，从下面看整块消失 */
const MIN_CAMERA_Y_OVER_GROUND = 0.9;

/** 相机不低于地面：抬到 MIN_CAMERA_Y_OVER_GROUND，之后仍看向注视点（等效俯角变大一点，户型仍然居中）。 */
function liftAboveGround(camera: PerspectiveCamera): void {
  const minY = camera.userData.minY;
  if (typeof minY === "number" && camera.position.y < minY) camera.position.y = minY;
}

/** 太阳阴影相机的半宽（米）：太阳高时 12 m 够用，越低影子越长，最多放宽到 20 m */
function sunShadowSpan(elevationDeg: number): number {
  const low = Math.min(1, Math.max(0, (30 - elevationDeg) / 30));
  return SUN_SHADOW_SPAN_M + low * 8;
}

/**
 * 初始化 WebGL 渲染上下文（一次），之后每次刷新只换场景内容。
 *
 * environment 是 sun.sun / weather.* 的摘要（readEnvironmentInput 的产物），或用户手动设定时
 * environmentInputFor 合成的输入（带 manual），可缺省：缺省时按固定的晴天正午布光。
 *
 * options.outdoor：建户外环境（天空穹顶 / 地面 / 云 / 降水）。仪表盘卡片开；编辑器的 3D 预览不开，
 * 保持原来「户型放在舞台色上」的样子。
 */
export function createScene3d(
  canvas: HTMLCanvasElement,
  palette: ScenePalette,
  environment: EnvironmentInput | null = null,
  options: { outdoor?: boolean } = {}
): Scene3dContext {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  // PCF 阴影：shadow.radius 在这一档才生效——晴天硬阴影、阴雨天软阴影靠它切，不用重编译材质
  // （PCFSoftShadowMap 忽略 radius，软硬都一样）。
  renderer.shadowMap.type = PCFShadowMap;
  // 色调映射压住高光，浅色墙在强光下不会一片死白
  renderer.toneMapping = ACESFilmicToneMapping;
  // 曝光是"颜色能不能看见"的总闸门。具体数值由自然光预设给（白天 0.95，雨天略降），
  // 这里先给一个初值，applyEnvironmentLighting 马上会覆盖。
  renderer.toneMappingExposure = 0.95;
  renderer.outputColorSpace = SRGBColorSpace;

  const stageBackground = new Color(palette.background);
  const scene = new Scene();
  // 背景由天空穹顶着色器铺满；这里置空，着色器失效时透出画布的 CSS 舞台色
  scene.background = null;
  // 户外环境：天空穹顶、地面、云、雨雪。要在第一次渲染之前建好——scene.fog 一旦从无到有，
  // three 会把所有材质重编译一遍
  const outdoor = options.outdoor ? createSceneEnvironment(scene) : undefined;
  if (!outdoor) scene.background = stageBackground;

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
  let environmentMap: Texture | null = null;
  try {
    environmentMap = pmrem.fromScene(roomEnv, 0.04).texture;
    scene.environment = environmentMap;
  } catch {
    // 环境探针失败（极老的 GPU / 上下文限制）不能让整张图挂掉，降级为纯直射光
    environmentMap = null;
  }
  pmrem.dispose();
  roomEnv.traverse((node) => {
    const mesh = node as Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
  });

  // 环境光给整体亮度打底，平行光提供方向感与阴影。
  // 具体强度全部由 applyEnvironmentLighting 按自然光预设给，这里只建灯。
  const ambient = new AmbientLight(0xffffff, 0.05);
  scene.add(ambient);
  /**
   * 半球光：天空色在上、地面反射色在下。
   *
   * 只有太阳 + 一盏反向补光时，背光面（朝西南的墙面内侧）只能拿到
   * 一点环境光，深色舞台上这些面直接糊成黑块，房间内部读不出墙面与地面的分界。
   * 半球光按法线朝上/朝下插值，是给"朝上的地面更亮、朝下的檐口更暗"
   * 这种自然关系，比再加一盏平行光更像天光。
   */
  const hemi = new HemisphereLight(0xdfe9ff, 0x6b6055, 0.62);
  scene.add(hemi);
  const sun = new DirectionalLight(0xfff4e6, 1.0);
  // 初位：午后从西南侧打过来（applyEnvironmentLighting 会按 sun.sun / 时段重摆）
  sun.position.set(-5.5, 12, 5.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 40;
  // 阴影相机范围按户型尺寸给；太小会有阴影被裁掉的方块（低太阳时 applyEnvironmentLighting 会按高度放宽）
  const shadowSpan = SUN_SHADOW_SPAN_M;
  // shadow acne 修复。
  // 默认 bias 为 0 时，墙这种大平面对角照射会在表面打出一片网格状条纹
  // （典型的 self-shadowing），远看像砖墙、近看是锯齿。
  // bias 沿光线方向微推、normalBias 沿法线微推，两者配合能彻底消掉，
  // 且不会像调大 bias 那样让阴影脱离物体。
  // normalBias 必须大于阴影贴图的 texel 尺寸，否则等于没给。
  // 这里阴影相机跨度 24m、贴图 2048，一个 texel ≈ 1.2cm；
  // 0.05 ≈ 4 texel（与 1024 贴图时实测干净的 0.09 同比例）。
  // 贴图加倍是为了家具脚下那一圈贴地的暗影：1024 时桌椅腿的阴影只有一个 texel 宽，糊成一片灰。
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = SUN_SHADOW_NORMAL_BIAS;
  sun.shadow.camera.left = -shadowSpan;
  sun.shadow.camera.right = shadowSpan;
  sun.shadow.camera.top = shadowSpan;
  sun.shadow.camera.bottom = -shadowSpan;
  scene.add(sun);
  // 环境探针的权重由自然光预设给（白天 0.45 上下，夜里压到 0.16）：
  // 材质表面的环境反射要看得出来，又不能把明暗关系冲平。
  scene.environmentIntensity = 0.45;
  // 补光：从另一侧压深阴影面，避免背面全黑
  const fill = new DirectionalLight(0xe8f0ff, 0.28);
  fill.position.set(8, 6, -6);
  scene.add(fill);

  const camera = new PerspectiveCamera(38, 1, 0.1, 200);
  if (outdoor) camera.userData.minY = MIN_CAMERA_Y_OVER_GROUND;
  const lights = new Group();
  scene.add(lights);

  const lightRig: NonNullable<Scene3dContext["lightRig"]> = { sun, hemi, ambient, fill };
  /** 太阳 + 房间点光源的阴影贴图要不要重画（three 按每盏灯的 autoUpdate / needsUpdate 决定） */
  const setShadowUpdates = (auto: boolean, once: boolean): void => {
    sun.shadow.autoUpdate = auto;
    if (once) sun.shadow.needsUpdate = true;
    lights.traverse((node) => {
      const light = node as SpotLight;
      if (!light.isSpotLight || !light.castShadow) return;
      light.shadow.autoUpdate = auto;
      if (once) light.shadow.needsUpdate = true;
    });
  };
  const context: Scene3dContext = {
    renderer,
    scene,
    camera,
    lights,
    lightRig,
    stageBackground,
    outdoor,
    get animated() {
      return outdoor?.animated ?? false;
    },
    get precipitating() {
      return outdoor?.precipitating ?? false;
    },
    get indoorWarmth() {
      return context.environment?.indoorWarmth ?? 0;
    },
    setMotionEnabled: (enabled) => outdoor?.setMotionEnabled(enabled),
    setPlanSize: (width, depth) => outdoor?.setPlan(width, depth),
    render: (dt = 0, dynamicShadows = false) => {
      outdoor?.frame(camera, dt);
      // 阴影贴图 = 把能投影的东西再画一遍（软件渲染下是几百个 draw call）。
      // 只有天气粒子在动的帧里，能投影的东西都没变：阴影贴图不重画；静止帧（dt = 0）与扇叶在转的帧才重画。
      setShadowUpdates(dynamicShadows, dt === 0);
      renderer.render(scene, camera);
    },
    dispose: () => {
      outdoor?.dispose();
      environmentMap?.dispose();
      renderer.dispose();
    }
  };
  context.setEnvironment = (input) => applyEnvironmentLighting(context, input);
  applyEnvironmentLighting(context, environment);
  return context;
}

/** 自然光预设的指纹：宿主拿它比较"sun / weather 变了没有"，变了才调 setEnvironment。 */
export function environmentKey(preset: EnvironmentPreset): string {
  return environmentSignature(preset);
}

/** buildFloorGroup 登记在 group.userData.wallView 上的信息：applyWallView 据此在运行期切墙。 */
export type WallViewRule = {
  sides: Array<{
    solid: Group;
    stub: Group;
    ux: number;
    uy: number;
    both: boolean;
    leftOnly: boolean;
    line: { x: number; y: number; ux: number; uy: number; half: number };
    /** 上一帧是不是近墙（迟滞用） */
    near?: boolean;
  }>;
  openings: Array<{ node: Group; side: number; kind: "door" | "window" }>;
  jambs: Group[];
  /** 转角处那一小截墙：归一条墙线管、位置在另一条墙上，按位置判定是否降矮 */
  piers: Array<{ node: Group; x: number; y: number }>;
  wallHeight: number;
  /** 墙厚（米）：转角短墙"落在哪条矮墙上"按它量 */
  wallThickness: number;
};

/** 一面墙在平面上的身份：中点 + 方向 + 半长，重建前后同一面墙算出同一个键。 */
function wallSideKey(line: WallViewRule["sides"][number]["line"]): string {
  return [line.x, line.y, line.ux, line.uy, line.half].map((value) => value.toFixed(4)).join("|");
}

/**
 * 按当前视角切换墙体形态（宿主在每次摆放相机之后调用，不重建几何）：
 *
 * - 正对着相机、挡在相机与房间之间的墙，换成一面不透明的矮墙（NEAR_WALL_HEIGHT_M），
 *   门洞在矮墙上照常留缺口；
 * - 矮墙上的窗整组收起：窗是墙上的洞，墙切掉了就没有窗可挂；矮墙上的门照旧立着——
 *   门是立在墙洞里的物件，不是墙的一部分。以前门窗一起收起，而室内墙两面迎向相机都算近墙，
 *   转一圈下来八成时间室内墙都是矮墙，门就跟着"转过去消失、转回来又出现"；
 * - 俯仰角低于 JAMB_PITCH_DEG 时显示门窗立挺，否则隐藏（俯视时立挺读作渲染接缝）。
 *
 * 早先的近墙是建组时按视角烘死的半透明剖切，所以转一下视角就得重建整个场景。
 *
 * `lowerNearWalls` 为 false 时整套降矮都不做：墙全是整高，门窗全在。这是默认——
 * 矮墙上的窗要收起，用户就没法操作正对着自己的那面墙上的窗和门；想看房间内部再打开。
 *
 * `previous` 是重建前那一组的规则：按墙线把迟滞状态搬过来，重建不让矮墙长回整墙。
 */
export function applyWallView(
  group: Group,
  yawDeg: number,
  pitchDeg: number,
  previous?: WallViewRule,
  lowerNearWalls = true
): void {
  const rule = group.userData.wallView as WallViewRule | undefined;
  if (!rule) return;
  // 「面向我的墙变矮」默认关：整墙、门窗都在，墙上的东西随时能点。关着时清掉迟滞状态，
  // 免得下次打开时沿着一串已经不成立的「上一帧是近墙」接着判。
  if (!lowerNearWalls) {
    for (const side of rule.sides) {
      side.near = false;
      side.stub.visible = false;
      side.solid.visible = true;
    }
    for (const opening of rule.openings) opening.node.visible = true;
    for (const pier of rule.piers) pier.node.scale.y = 1;
    const showJambs = pitchDeg < JAMB_PITCH_DEG;
    for (const node of rule.jambs) node.visible = showJambs;
    return;
  }
  const yaw = (yawDeg * Math.PI) / 180;
  const cameraX = Math.sin(yaw);
  const cameraZ = Math.cos(yaw);
  // 矮墙挡住的是它背后一条地面，挡多深 = 高度 / tan(俯仰角)。
  // 俯仰角低时仍按固定的 1.15m 画，一堵墙能吞掉小半个房间；
  // 把高度压到"最多挡住 NEAR_WALL_HIDE_DEPTH_M"，各个角度下露出的房间面积才一致。
  const stubHeight = Math.min(NEAR_WALL_HEIGHT_M, NEAR_WALL_HIDE_DEPTH_M * Math.tan((pitchDeg * Math.PI) / 180));
  const stubScale = Math.max(0.3, stubHeight / NEAR_WALL_HEIGHT_M);
  const previousNear = new Map<string, boolean>();
  if (previous) {
    for (const side of previous.sides) if (side.near !== undefined) previousNear.set(wallSideKey(side.line), side.near);
  }
  const nearLines: typeof rule.sides[number]["line"][] = [];
  for (const side of rule.sides) {
    const facingLeft = -side.uy * cameraX + side.ux * cameraZ;
    const strength = side.both ? Math.abs(facingLeft) : side.leftOnly ? -facingLeft : facingLeft;
    const inherited = previousNear.get(wallSideKey(side.line));
    const wasNear = side.near ?? inherited;
    const isNear = wasNear === true ? strength > NEAR_WALL_RELEASE : strength > NEAR_WALL_FACING;
    side.near = isNear;
    side.stub.visible = isNear;
    side.stub.scale.y = stubScale;
    side.solid.visible = !isNear;
    if (isNear) nearLines.push(side.line);
  }
  // 矮墙上的窗收起，门留着（理由见函数头）。判定取切完之后的 stub.visible，同一帧内自洽
  for (const opening of rule.openings) {
    const near = rule.sides[opening.side]?.stub.visible === true;
    opening.node.visible = opening.kind === "door" || !near;
  }
  const showJambs = pitchDeg < JAMB_PITCH_DEG;
  for (const node of rule.jambs) node.visible = showJambs;
  for (const pier of rule.piers) {
    let onNearWall = false;
    for (const line of nearLines) {
      const dx = pier.x - line.x;
      const dy = pier.y - line.y;
      const along = dx * line.ux + dy * line.uy;
      const across = Math.abs(-dx * line.uy + dy * line.ux);
      if (Math.abs(along) <= line.half + 0.3 && across <= rule.wallThickness * 0.9) {
        onNearWall = true;
        break;
      }
    }
    pier.node.scale.y = onNearWall ? (NEAR_WALL_HEIGHT_M * stubScale) / Math.max(0.01, rule.wallHeight) : 1;
  }
}

/** positionCamera 的取景结果：注视点与视距。缩放、平移都在它的基础上叠加。 */
export type CameraFit = { distance: number; target: Vector3 };

/**
 * 相机的标准摆位：绕过注视点的竖直轴，按 yaw/pitch 退到 distance。
 *
 * positionCamera 求取景、applyCameraView 做缩放平移，两处必须是同一个公式——
 * 否则"先取景再推拉"时画面会跳一下。
 */
function placeCameraAt(
  camera: PerspectiveCamera,
  target: Vector3,
  yaw: number,
  pitch: number,
  distance: number,
  aspect: number
): void {
  const horizontal = Math.cos(pitch) * distance;
  camera.position.set(
    Math.sin(yaw) * horizontal,
    target.y + Math.sin(pitch) * distance,
    Math.cos(yaw) * horizontal
  );
  camera.aspect = aspect;
  liftAboveGround(camera);
  camera.lookAt(target);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

/**
 * 相机按 yaw/pitch 摆位，返回取景结果（整层刚好装进画面 = 缩放 100%）。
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
): CameraFit {
  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = (Math.min(Math.max(pitchDeg, 4), 90) * Math.PI) / 180;

  // 取景范围：整层的外接范围（含墙厚与户外余量），向上到压顶之上一点（名牌立在房间里，
  // 不再占墙顶上方的空间）。范围以楼层中心为原点——模型建组时也是挪到这个中心上的。
  const top = Math.max(0.4, wallHeightM) + 0.2;
  const midY = top / 2;
  const [cx, cy] = layerCenter(layer);
  const extent = layerExtent(layer);
  const x0 = extent.minX - cx;
  const x1 = extent.maxX - cx;
  const z0 = extent.minY - cy;
  const z1 = extent.maxY - cy;
  const corners: Vector3[] = [];
  for (const x of [x0, x1]) {
    for (const z of [z0, z1]) {
      for (const y of [0, top]) corners.push(new Vector3(x, y, z));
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
  let distance = Math.max((x1 - x0) / 2 / tanH, (z1 - z0) / 2 / tanV) * 0.6;

  // 取景目标点：最终会按投影结果平移，初始对准盒子中心
  const target = new Vector3(0, midY, 0);

  const placeAt = (d: number): void => {
    placeCameraAt(camera, target, yaw, pitch, d, aspect);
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
    if (box.span <= CAMERA_FIT_SPAN && box.span >= CAMERA_FIT_SPAN - 0.06) break;
    distance *= box.span / CAMERA_FIT_SPAN;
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
  return { distance, target };
}

/**
 * 在 positionCamera 的取景上叠加缩放与平移。
 *
 * - 缩放（zoom > 1 放大）：沿"相机 → 注视点"的视线推拉，画面中心的内容原地不动；
 * - 平移（panX/panY = 内容被拖动的距离占画面宽/高的比例）：相机与注视点一起
 *   沿屏幕的右/上轴平移，画面整体挪动而视角不变。
 *
 * 平移用"画面比例"而不是世界米：放大后同样的拖动距离仍移动同样的画面距离，
 * 与 2D 平面的手感一致。
 */
export function applyCameraView(
  camera: PerspectiveCamera,
  fit: CameraFit,
  yawDeg: number,
  pitchDeg: number,
  zoom: number,
  panX: number,
  panY: number
): void {
  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = (Math.min(Math.max(pitchDeg, 4), 90) * Math.PI) / 180;
  const aspect = camera.aspect;
  const target = fit.target.clone();
  placeCameraAt(camera, target, yaw, pitch, fit.distance, aspect);
  if (zoom === 1 && panX === 0 && panY === 0) return;

  if (zoom !== 1) camera.position.sub(target).multiplyScalar(1 / zoom).add(target);

  const viewDist = camera.position.distanceTo(target);
  const halfH = Math.tan(((camera.fov / 2) * Math.PI) / 180) * viewDist;
  const halfW = halfH * aspect;
  const right = new Vector3().setFromMatrixColumn(camera.matrix, 0);
  const up = new Vector3().setFromMatrixColumn(camera.matrix, 1);
  const shift = new Vector3()
    .addScaledVector(right, -panX * 2 * halfW)
    .addScaledVector(up, panY * 2 * halfH);
  camera.position.add(shift);
  target.add(shift);
  liftAboveGround(camera);
  camera.lookAt(target);
  camera.updateMatrixWorld();
}

/** 屏幕坐标 → 穿过该点的视线。三个拾取/求交函数共用。 */
function screenRay(
  context: Pick<Scene3dContext, "camera" | "scene">,
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number }
): Raycaster {
  const ndc = new Vector2(
    ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
    -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
  );
  const raycaster = new Raycaster();
  raycaster.setFromCamera(ndc, context.camera);
  return raycaster;
}

/**
 * 房名名牌在屏幕上怕叠：视角一压低，后排房间的名牌就撞到前排的名牌上，读成一串连字。
 * 离相机近的先留，被压住的这一帧先藏起来；转动视角，让位的名牌会自己回来。
 *
 * 顺带保证字号：名牌是按米挂在房间里的，默认视角下小房间的房名可能只有七八个像素高，
 * 放大到单间时又会涨成巨幅标语。这里按屏幕字号把名牌缩放到 [最小字号, 最大字号] 之间，
 * 再小的（远处的小卫生间）直接不显示；离得远、字变小的名牌适度淡出。
 * 返回这一帧显示了几块名牌。
 */
export function declutterLabels(camera: PerspectiveCamera, root: Object3D, viewport: { width: number; height: number }): number {
  const labels: Sprite[] = [];
  root.traverse((node) => {
    if (node.userData.label) labels.push(node as Sprite);
  });
  const focal = 1 / Math.tan(((camera.fov / 2) * Math.PI) / 180);
  // 手机竖屏的卡片只有三百多像素宽：按 14px 要名牌全被挤掉，窄视口放低到 12px
  const minTitlePx = viewport.width < LABEL_NARROW_VIEWPORT_PX ? LABEL_TITLE_MIN_PX_NARROW : LABEL_TITLE_MIN_PX;
  const point = new Vector3();
  type Slot = { sprite: Sprite; depth: number; left: number; top: number; right: number; bottom: number };
  const slots: Slot[] = [];
  for (const sprite of labels) {
    const base = sprite.userData.labelBaseScale as [number, number] | undefined;
    const baseScaleY = base?.[1] ?? sprite.scale.y;
    const baseScaleX = base?.[0] ?? sprite.scale.x;
    const titleRatio = typeof sprite.userData.labelTitleRatio === "number" ? sprite.userData.labelTitleRatio : 0.6;
    point.copy(sprite.position).applyMatrix4(camera.matrixWorldInverse);
    const depth = -point.z;
    if (depth <= 0.01) {
      sprite.visible = false;
      sprite.userData.labelRect = undefined;
      continue;
    }
    // 名牌是面向相机的贴片：屏幕高度 = 焦距 × 世界高度 ÷ 视距，宽度按贴片宽高比推
    const heightPx = ((focal * baseScaleY) / depth) * viewport.height * 0.5;
    const titlePx = heightPx * titleRatio;
    // 字号区间：不够最小字号就放大（最多 LABEL_MAX_GROW 倍）；超过最大字号就缩小
    const grow = Math.min(LABEL_MAX_GROW, minTitlePx / Math.max(1e-3, titlePx));
    const scale = titlePx > LABEL_TITLE_MAX_PX ? LABEL_TITLE_MAX_PX / titlePx : Math.max(1, grow);
    const shownTitlePx = titlePx * scale;
    // 远处淡出：缩放到极限还是不够最小字号的，从最小字号起越小事越淡，淡到 LABEL_FADE_HIDE_PX 以下就不再显示。
    // 能放大到最小字号的名牌保持完全不透明——默认视角下每块名牌都是放大出来的，不能一上来就半透明。
    const fade = (minTitlePx - shownTitlePx) / (minTitlePx - LABEL_FADE_HIDE_PX);
    if (fade >= 1) {
      sprite.visible = false;
      sprite.userData.labelRect = undefined;
      continue;
    }
    sprite.scale.set(baseScaleX * scale, baseScaleY * scale, 1);
    const material = sprite.material as SpriteMaterial;
    // 够到最小字号的名牌 fade 为负，这里要夹回 1：opacity 超过 1 会让贴片过曝发白
    material.opacity = Math.min(1, Math.max(0, 1 - fade));
    const shownHeight = heightPx * scale;
    const widthPx = (shownHeight * sprite.scale.x) / Math.max(1e-6, sprite.scale.y);
    point.copy(sprite.position).project(camera);
    const cx = ((point.x + 1) / 2) * viewport.width;
    const cy = ((1 - point.y) / 2) * viewport.height;
    sprite.visible = true;
    slots.push({ sprite, depth, left: cx - widthPx / 2, right: cx + widthPx / 2, top: cy - shownHeight / 2, bottom: cy + shownHeight / 2 });
  }
  // 近处的先占位，远处的让位：让不开的藏起来（名牌可以少，不能叠成一团）
  slots.sort((x, y) => x.depth - y.depth);
  const kept: Slot[] = [];
  const pad = 4;
  for (const slot of slots) {
    const clash = kept.some(
      (other) => other.left - pad < slot.right && other.right + pad > slot.left && other.top - pad < slot.bottom && other.bottom + pad > slot.top
    );
    slot.sprite.visible = !clash;
    if (!clash) kept.push(slot);
  }
  // 留在屏幕上的名牌把占位矩形记在自己身上：3D 徽标排版时绕开它们（见 labelRectsOf），不再盖住房名
  for (const slot of slots) {
    slot.sprite.userData.labelRect = slot.sprite.visible
      ? { left: slot.left, top: slot.top, right: slot.right, bottom: slot.bottom }
      : undefined;
  }
  return kept.length;
}

/** 名牌在画布上的占位矩形（画布像素，原点左上）。 */
export interface LabelRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** 这一帧留在屏幕上的房名牌占位矩形：徽标、浮层都按它避让。 */
export function labelRectsOf(root: Object3D): LabelRect[] {
  const rects: LabelRect[] = [];
  root.traverse((node) => {
    const rect = node.userData.labelRect as LabelRect | undefined;
    if (node.userData.label && rect) rects.push(rect);
  });
  return rects;
}

/** 世界坐标 → NDC（x、y 均在 -1 ~ 1，y 向上）。 */
export function projectToNdc(context: Pick<Scene3dContext, "camera">, point: Vector3): { x: number; y: number; z: number } {
  const ndc = point.clone().project(context.camera);
  return { x: ndc.x, y: ndc.y, z: ndc.z };
}

/**
 * 每件带 fixtureId 的对象的世界坐标锚点：包围盒顶面中心再抬高一点。
 *
 * 3D 里的设备太小，读数和开关状态画在模型上看不清；卡片把锚点投影到屏幕上，
 * 用 HTML 徽标盖在模型正上方，和 2D 的状态徽标是同一套样子。
 */
export function collectFixtureAnchors(group: Group): Map<string, Vector3> {
  const boxes = fixtureBoundsOf(group);
  const anchors = new Map<string, Vector3>();
  for (const [id, box] of boxes) {
    if (box.isEmpty()) continue;
    const center = new Vector3();
    box.getCenter(center);
    anchors.set(id, new Vector3(center.x, box.max.y + 0.1, center.z));
  }
  return anchors;
}

/**
 * 每件带 fixtureId 的对象的世界包围盒（按 id 合并），缓存在 group.userData 上：
 * 悬停 / 选中高亮框（createFixtureHighlight）按它摆。建组后几何不再变，算一次就够。
 */
export function fixtureBoundsOf(group: Group): Map<string, Box3> {
  const cached = group.userData.fixtureBounds as Map<string, Box3> | undefined;
  if (cached) return cached;
  const boxes = new Map<string, Box3>();
  group.updateWorldMatrix(true, true);
  group.traverse((obj) => {
    const id = obj.userData.fixtureId;
    if (typeof id !== "string" || id === "") return;
    let box = boxes.get(id);
    if (!box) {
      box = new Box3();
      boxes.set(id, box);
    }
    box.expandByObject(obj);
  });
  group.userData.fixtureBounds = boxes;
  return boxes;
}

/**
 * 悬停 / 选中高亮框：一件设备的世界包围盒外罩一层半透明强调色加描边。
 * 不去改设备自己的材质——材质按样式缓存、多件共用，改一盏灯的灯罩材质会让同款灯一起亮。
 * 描边关掉深度测试，框被家具挡住的那几条边也看得见。
 */
export function createFixtureHighlight(color: number | string, strength: "hover" | "selected"): Group {
  const fill = new Mesh(
    new BoxGeometry(1, 1, 1),
    new MeshBasicMaterial({ color, transparent: true, opacity: strength === "selected" ? 0.2 : 0.09, depthWrite: false })
  );
  const edges = new LineSegments(
    new EdgesGeometry(fill.geometry),
    new LineBasicMaterial({ color, transparent: true, opacity: strength === "selected" ? 0.95 : 0.6, depthTest: false })
  );
  fill.renderOrder = 8;
  edges.renderOrder = 9;
  fill.add(edges);
  const group = new Group();
  group.add(fill);
  group.visible = false;
  group.userData.highlightBox = fill;
  return group;
}

/**
 * 把高亮框套到一件设备上（box 为 null 或空盒 = 藏起来）。
 * 包围盒各面向外放一点：框不贴着模型表面，不会和模型抢深度。
 * 落地或矮脚的设备底边拉到地面（柜子、床的下沿被地板吃掉一截时不至于框悬空）；
 * 吊灯、壁开关这类离地高的只框模型本身，不然吊灯下面会罩出一根顶天立地的柱子。
 */
export function fitFixtureHighlight(target: Group, box: Box3 | null): void {
  const fill = target.userData.highlightBox as Mesh | undefined;
  if (!fill || !box || box.isEmpty()) {
    target.visible = false;
    return;
  }
  const pad = 0.03;
  const min = box.min.clone();
  const max = box.max.clone();
  min.x -= pad;
  min.z -= pad;
  if (min.y < 0.6) min.y = Math.min(min.y, 0);
  max.x += pad;
  max.y += pad;
  max.z += pad;
  const size = max.clone().sub(min);
  fill.position.set((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2);
  fill.scale.set(size.x, size.y, size.z);
  target.visible = true;
}

const GROUND_PLANE = new Plane(new Vector3(0, 1, 0), 0);

/** 屏幕坐标对应的地面点（y = 0 平面）；视线朝上、不与地面相交时返回 null。 */
export function groundPointAt(
  context: Pick<Scene3dContext, "camera" | "scene">,
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number }
): Vector3 | null {
  const point = new Vector3();
  return screenRay(context, clientX, clientY, rect).ray.intersectPlane(GROUND_PLANE, point) ? point : null;
}

/**
 * 屏幕坐标 → 户型里被点中的家具 id。
 *
 * 只拾有 userData.fixtureId 的网格：地面/墙体没有标记，
 * 用户点空白处不应该选中任何东西。
 */
/** 命中的节点此刻是否真的画在画面上：它或它到 root 之间的任一级祖先被隐藏就不算。 */
function shownIn(node: Object3D, root: Object3D): boolean {
  for (let current: Object3D | null = node; current; current = current.parent) {
    if (!current.visible) return false;
    if (current === root) return true;
  }
  return true;
}

export function pickFixtureAt(
  context: Pick<Scene3dContext, "camera" | "scene">,
  group: Group,
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number }
): string | null {
  const hits = screenRay(context, clientX, clientY, rect).intersectObject(group, true);
  for (const hit of hits) {
    // 降成矮墙的墙上，门窗模型是隐藏的：点它原来的位置不该选中它
    if (!shownIn(hit.object, group)) continue;
    const fixtureId = (hit.object.userData as { fixtureId?: string }).fixtureId;
    if (fixtureId) return fixtureId;
  }
  return null;
}

/**
 * 屏幕坐标 → 被点中的房间 id（地面网格带 userData.roomId）。
 *
 * 墙体、家具没有 roomId 会被跳过，射线继续走到它们后面的地面：
 * 点在墙上，打开的是这堵墙后面的房间。
 */
export function pickRoomAt(
  context: Pick<Scene3dContext, "camera" | "scene">,
  group: Group,
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number }
): string | null {
  const hits = screenRay(context, clientX, clientY, rect).intersectObject(group, true);
  // 地面重叠时（卧室落在客餐厅多边形里）几块地面被同一条射线先后打中、距离几乎相同：
  // 与画面一致，取最小的那间——点到卧室里打开的是卧室，不是包着它的客餐厅
  let best: { roomId: string; distance: number; area: number } | null = null;
  for (const hit of hits) {
    if (!shownIn(hit.object, group)) continue;
    const roomId = (hit.object.userData as { roomId?: string }).roomId;
    if (!roomId) continue;
    const area = (hit.object.userData as { roomArea?: number }).roomArea ?? 0;
    if (best && hit.distance > best.distance + 0.05) break;
    if (best && best.area <= area) continue;
    best = { roomId, distance: best ? Math.min(best.distance, hit.distance) : hit.distance, area };
  }
  return best?.roomId ?? null;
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
  const textures = new Set<Disposable>();
  root.traverse((child) => {
    const mesh = child as unknown as { geometry?: Disposable; material?: Disposable | Disposable[] };
    if (mesh.geometry) geometries.add(mesh.geometry);
    const material = mesh.material;
    if (Array.isArray(material)) material.forEach((item) => item && materials.add(item));
    else if (material) materials.add(material);
    const labelMaps = (child.userData as { labelMaps?: { day?: Disposable; night?: Disposable } } | undefined)?.labelMaps;
    if (labelMaps?.day && typeof labelMaps.day.dispose === "function") textures.add(labelMaps.day);
    if (labelMaps?.night && typeof labelMaps.night.dispose === "function") textures.add(labelMaps.night);
  });
  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => material.dispose());
  textures.forEach((texture) => texture.dispose());
}
