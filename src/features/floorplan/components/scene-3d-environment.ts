/**
 * 户外环境：天空穹顶、地面、云、雨雪。
 *
 * 外观的来源是 environment-light 的 EnvironmentPreset.sky（只有数字和 "#RRGGBB"），
 * 这里只负责把它们画出来：
 * · 天空 = 一块铺满裁剪空间的四边形，片元着色器按视线方向算渐变、日轮 / 光晕、月亮、星空；
 *   颜色经 three 的 Color 转成线性空间，最后走 tonemapping + colorspace，与场景里的雾无缝衔接；
 * · 地面 = 以户型为中心的一顶"平顶帽"：楼板外一圈草地（含铺装围边与种植土）是平的，再往外
 *   让地面下沉（裙边）并淡出到雾色——默认俯仰 30° 时相机是俯视的，平地面会铺满整幅画面，
 *   看不到天空；裙边把地平圈压进画面上沿，天空才露出来；
 * · 云 = 一批实例化公告板（一张 canvas 贴图），绕着户型缓慢漂移；
 * · 雨 / 雪 = LineSegments / Points，下落动画完全在顶点着色器里做（CPU 每帧只改一个 uTime）。
 *
 * 性能：软件渲染（SwiftShader）也要能跑——天空着色器只有在星星可见时才算哈希，晴天不画云，
 * 雨不超过 1500 条线、雪不超过 800 个点，整块户外加起来不到 10 个 draw call。
 * 动画只在宿主的 rAF 循环里推进（卡片在视口内且没有 prefers-reduced-motion），静止时一帧都不多画。
 */
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Fog,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LessEqualDepth,
  LineBasicMaterial,
  LineSegments,
  Matrix3,
  Mesh,
  PlaneGeometry,
  Points,
  PointsMaterial,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  type PerspectiveCamera,
  type Texture
} from "three";
import type { EnvironmentPreset } from "./environment-light";
import { OUTDOOR_DEFAULT, type OutdoorSetting } from "../../../domain/floorplan/environment-config";
import {
  GROUND_Y,
  OUTDOOR_FLAT_MARGIN,
  SKIRT_DEPTH_M,
  SKIRT_FADE_FROM,
  SKIRT_RUN_M,
  createOutdoorStyle,
  groundFlatRadius,
  seededRandom,
  smoothstep
} from "./scene-3d-outdoor";

/** 雨丝上限（条）；小雨 / 雨 / 大雨按 450 / 1000 / 1500 画 */
export const RAIN_MAX = 1500;
/** 雪花上限（个） */
export const SNOW_MAX = 800;
/** 云的实例上限（个） */
export const CLOUD_MAX = 28;

/** 降水体积：以户型为中心的盒子，雨丝 / 雪花在其中循环下落 */
const PRECIP_HALF_M = 16;
const PRECIP_TOP_M = 15;
/** 雨丝长度（米）与风的水平分量（米） */
const RAIN_LENGTH_M = 0.5;
const RAIN_WIND_M = 0.08;
/** 云环半径（米）与云底高度（米） */
const CLOUD_RADIUS_M = 150;
/** 月亮的高度（度） */
const MOON_ELEVATION_DEG = 8;
/**
 * 天空带的仰角压缩（两档，都作用在「离地面剪影的仰角」上）：
 * - 渐变 / 暖带 / 星星按 SKY_ELEVATION_SCALE 压低，默认俯视时画面上沿在地平线以下、草坪尽头之上只露出几度天空带，
 *   压低了渐变才铺得开；
 * - 日月另按 CELESTIAL_ELEVATION_SCALE 压得更低：日出日落的日轮（约 8°）、刚升起的月亮落在天空带中段而不是顶边之外。
 * 片元里的 e2 与 CPU 换算的日月方向必须在同一个空间里（都以剪影为地平线）。
 */
const SKY_ELEVATION_SCALE = 0.5;
const CELESTIAL_ELEVATION_SCALE = 0.24;

const SKY_VERTEX = /* glsl */ `
uniform mat3 uBasis;
uniform vec2 uTanHalf;
varying vec3 vDir;
void main() {
  vDir = uBasis * vec3(position.xy * uTanHalf, 1.0);
  gl_Position = vec4(position.xy, 1.0, 1.0);
}
`;

const SKY_FRAGMENT = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGlow;
uniform vec3 uSunColor;
/** 日 / 月在压缩空间里的方位角与仰角（弧度）：方位角 0 = -Z（户型图的北）、90 = +X */
uniform vec2 uSunAngles;
uniform vec2 uMoonAngles;
uniform float uGlowStrength;
uniform float uSunDisc;
uniform float uMoon;
uniform float uStars;
/** 仰角压缩系数（与 CPU 的 SKY_ELEVATION_SCALE 同值） */
uniform float uElevScale;
/** 地面剪影的仰角（弧度，负数：俯视时裙边尽头在水平线以下）：天空以它为地平线 */
uniform float uDip;
/** 太阳光晕的强度：太阳沉到地平线以下十几度后归零，夜里不漏出日轮的余光 */
uniform float uSunHalo;
varying vec3 vDir;

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
// 程序化星空：方向球上按 3D 网格撒点，每格最多一颗，大小 / 亮度随机
float starfield(vec3 d) {
  vec3 p = d * 90.0;
  vec3 cell = floor(p);
  vec3 h = hash33(cell);
  float dist = length(fract(p) - 0.5 - (h - 0.5) * 0.8);
  float rnd = hash13(cell + 17.0);
  float size = 0.05 + 0.12 * rnd * rnd;
  return smoothstep(size, size * 0.25, dist) * step(0.78, h.x) * (0.45 + 0.55 * rnd);
}
vec2 safeDir(vec2 v) {
  float l = length(v);
  return l > 1e-4 ? v / l : vec2(1.0, 0.0);
}
float wrapPi(float a) {
  return mod(a + 3.14159265, 6.2831853) - 3.14159265;
}
// 到天体的角距离（弧度）：仰角差直接相减；方位角差按天体仰角的余弦收缩，再乘同一个仰角压缩系数——
// 天空带的仰角被压低了一半，方位角也按同比例算，日轮 / 月亮在屏幕上才是圆的而不是竖长的椭圆
float angleTo(vec2 body, float az, float elev) {
  return length(vec2(wrapPi(az - body.x) * max(cos(body.y), 0.2) * uElevScale, elev - body.y));
}

void main() {
  vec3 d = normalize(vDir);
  // 以「地面剪影」为地平线：立体视图是俯视，画面上沿多在地平线以下，草坪尽头之上只露出几度天空带。
  // 离剪影的仰角再按 uElevScale 压缩，与日月方向（CPU 按同一系数换算）对得上；剪影以下（低俯角时
  // 真地平线与地面剪影之间那段）是平的地平线色，像远处的雾气
  float elev = asin(clamp(d.y, -1.0, 1.0));
  float e2 = (elev - uDip) * uElevScale;
  vec3 d2 = vec3(safeDir(d.xz) * cos(e2), sin(e2));
  float h = d2.y;
  // 地平线色到天顶色，指数压低让渐变贴着地平线；剪影以下是平的地平线色
  vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.45));
  // 日出日落的暖带：贴着地平线、偏太阳一侧
  float az = atan(d.x, -d.z);
  float sunSide = max(cos(wrapPi(az - uSunAngles.x)), 0.0);
  float band = exp(-max(e2, 0.0) / 0.22) * (0.35 + 0.65 * sunSide * sunSide);
  col = mix(col, uGlow, uGlowStrength * band);
  // 日轮 + 光晕（云层遮住日轮时光晕还在）：按角距离画，日轮直径约 2.7°（风格化，真实日轮在俯视图里只有几个像素）
  float sunAng = angleTo(uSunAngles, az, e2);
  float halo = exp(-sunAng / 0.05) * 0.6 + exp(-sunAng / 0.22) * 0.16;
  col += uSunColor * halo * (0.25 + 0.75 * uSunDisc) * uSunHalo;
  float disc = 1.0 - smoothstep(0.016, 0.024, sunAng);
  col = mix(col, uSunColor * 1.2, disc * uSunDisc);
  // 月亮：直径约 1.8°，带一圈冷色光晕
  float moonAng = angleTo(uMoonAngles, az, e2);
  float moonDisc = 1.0 - smoothstep(0.011, 0.016, moonAng);
  float moonHalo = exp(-moonAng / 0.06) * 0.22;
  col += vec3(0.92, 0.94, 1.0) * (moonDisc * 0.9 + moonHalo) * uMoon;
  // 星星贴着剪影就出现
  if (uStars > 0.001) col += vec3(0.85, 0.9, 1.0) * starfield(d2) * uStars * smoothstep(0.0, 0.03, e2);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const CLOUD_VERTEX = /* glsl */ `
attribute vec3 aCloud;
attribute vec2 aScale;
attribute float aPhase;
uniform vec3 uRight;
uniform vec3 uUp;
uniform float uTime;
varying vec2 vUv;
void main() {
  vUv = uv;
  // 绕着户型缓慢漂移：方位角随时间转，高度与半径不变
  float azimuth = aPhase + uTime * aCloud.z;
  vec3 center = vec3(cos(azimuth) * aCloud.x, aCloud.y, sin(azimuth) * aCloud.x);
  vec3 world = center + uRight * (position.x * aScale.x) + uUp * (position.y * aScale.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const CLOUD_FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  float shape = texture2D(uMap, vUv).a;
  gl_FragColor = vec4(uColor, shape * uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** 平顶帽地面：中心到 flatRadius 平坦，往外按平方下沉；裙边末段顶点透明度淡出，地面与天空在剪影处无缝相接。 */
function buildGroundGeometry(flatRadius: number): BufferGeometry {
  const segments = 72;
  const skirtSteps = 16;
  const outerRadius = flatRadius + SKIRT_RUN_M;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  // 顶点 0 是中心，第 ring 圈（ring ≥ 1）占 1 + (ring - 1) * segments 起的 segments 个顶点
  const push = (radius: number, ring: number): void => {
    const t = (radius - flatRadius) / (outerRadius - flatRadius);
    // 先陡后缓（1 − (1 − t)²)：紧挨草坪外沿就往下掉，画面里天空带更宽；远处趋平，像一片下沉的远景
    const y = radius <= flatRadius ? 0 : -SKIRT_DEPTH_M * (1 - (1 - t) * (1 - t));
    const fade = t <= SKIRT_FADE_FROM ? 1 : 1 - Math.min(1, (t - SKIRT_FADE_FROM) / (1 - SKIRT_FADE_FROM)) ** 1.5;
    for (let s = 0; s < segments; s++) {
      const angle = (s / segments) * Math.PI * 2;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      positions.push(x, GROUND_Y + y, z);
      uvs.push(x / 2, z / 2);
      colors.push(1, 1, 1, fade);
    }
    if (ring > 1) {
      const base = 1 + (ring - 1) * segments;
      const prev = base - segments;
      for (let s = 0; s < segments; s++) {
        const next = (s + 1) % segments;
        // 三角形朝上（法线 +y）：角度增大时顶点在屏幕上是顺时针，故按 内圈 → 内圈下一点 → 外圈 的顺序连
        indices.push(prev + s, prev + next, base + s, prev + next, base + next, base + s);
      }
    }
  };
  // 中心一个顶点 + 平坦外圈一圈 + 裙边若干圈
  positions.push(0, GROUND_Y, 0);
  uvs.push(0, 0);
  colors.push(1, 1, 1, 1);
  push(flatRadius, 1);
  for (let s = 0; s < segments; s++) indices.push(0, 1 + ((s + 1) % segments), 1 + s);
  for (let ring = 2; ring <= skirtSteps + 1; ring++) push(flatRadius + (SKIRT_RUN_M * (ring - 1)) / skirtSteps, ring);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute("uv", new BufferAttribute(new Float32Array(uvs), 2));
  geometry.setAttribute("color", new BufferAttribute(new Float32Array(colors), 4));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** 草地的灰度噪点贴图：让大面积地面在光下有颗粒，不是一整块平涂。 */
function makeGroundNoiseTexture(): Texture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const image = ctx.createImageData(size, size);
    for (let i = 0; i < size * size; i++) {
      const x = i % size;
      const y = Math.floor(i / size);
      const wave = Math.sin(x * 0.9) * Math.cos(y * 1.3) * 10 + Math.sin((x + y) * 0.31) * 8;
      const grain = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
      const value = 200 + wave + grain * 24;
      image.data[i * 4] = value;
      image.data[i * 4 + 1] = value;
      image.data[i * 4 + 2] = value;
      image.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  return texture;
}

/** 一朵云：若干团重叠的径向渐变，alpha 通道是形状。 */
function makeCloudTexture(): Texture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const blobs = [
      [0.3, 0.62, 0.26],
      [0.5, 0.5, 0.34],
      [0.7, 0.6, 0.28],
      [0.42, 0.7, 0.3],
      [0.6, 0.72, 0.3]
    ];
    for (const [cx, cy, r] of blobs) {
      const gradient = ctx.createRadialGradient(cx * w, cy * h, 0, cx * w, cy * h, r * w);
      gradient.addColorStop(0, "rgba(255, 255, 255, 0.9)");
      gradient.addColorStop(0.55, "rgba(255, 255, 255, 0.45)");
      gradient.addColorStop(1, "rgba(255, 255, 255, 0)");
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, w, h);
    }
  }
  return new CanvasTexture(canvas);
}

/** 雪花贴图：柔和的圆点。 */
function makeSnowTexture(): Texture {
  const size = 32;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, "rgba(255, 255, 255, 1)");
    gradient.addColorStop(0.5, "rgba(255, 255, 255, 0.8)");
    gradient.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
  }
  return new CanvasTexture(canvas);
}

/** 户外环境的渲染对象与每帧更新。 */
export type SceneEnvironment = {
  /** 换一套外观：天空 / 雾 / 地面色 / 云量 / 降水种类。宿主在 setEnvironment 之后调用 */
  apply: (preset: EnvironmentPreset) => void;
  /** 楼板尺寸变了（重建楼层）：重摆铺装围边、种植土与楼板阴影，地面平顶半径跟着楼板走 */
  setPlan: (width: number, depth: number) => void;
  /** 每帧：按相机更新天空 / 雾 / 云的朝向，推进动画时间。dt = 0 表示静止 */
  frame: (camera: PerspectiveCamera, dt: number) => void;
  /** 当前外观是否带动画（云 / 雨 / 雪），宿主据此决定开不开 rAF 循环 */
  readonly animated: boolean;
  /** 带下落的雨 / 雪（比只有云飘动需要更密的帧） */
  readonly precipitating: boolean;
  /** 动画时钟累计的秒数（动效被关掉时不再增长） */
  readonly elapsed: number;
  /** prefers-reduced-motion：关掉动画时间，粒子静止但仍然画 */
  setMotionEnabled: (enabled: boolean) => void;
  dispose: () => void;
};

export function createSceneEnvironment(scene: Scene): SceneEnvironment {
  const group = new Group();
  group.name = "outdoor";
  scene.add(group);
  scene.fog = new Fog(0xb3d6f4, 48, 110);
  const random = seededRandom(7);

  // ── 天空 ──
  const skyUniforms = {
    uBasis: { value: new Matrix3() },
    uTanHalf: { value: new Vector2(1, 1) },
    uZenith: { value: new Color("#1F66C8") },
    uHorizon: { value: new Color("#B3D6F4") },
    uGlow: { value: new Color("#D8E6F2") },
    uSunColor: { value: new Color("#FFF6EA") },
    uSunAngles: { value: new Vector2(Math.PI, 1) },
    uMoonAngles: { value: new Vector2(0, 0.1) },
    uGlowStrength: { value: 0 },
    uSunDisc: { value: 1 },
    uMoon: { value: 0 },
    uStars: { value: 0 },
    uElevScale: { value: SKY_ELEVATION_SCALE },
    uDip: { value: 0.3 },
    uSunHalo: { value: 1 }
  };
  const skyMaterial = new ShaderMaterial({
    uniforms: skyUniforms,
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    depthWrite: false,
    depthTest: true,
    depthFunc: LessEqualDepth,
    fog: false
  });
  const sky = new Mesh(new PlaneGeometry(2, 2), skyMaterial);
  sky.frustumCulled = false;
  // 排在不透明物体最后画：深度是 1，只有没被楼体 / 地面盖住的像素才过得了深度测试——
  // 天空着色器只算露出来的那一条带，而不是整屏算完再被楼体盖掉（软件渲染下省一大块填充）
  sky.renderOrder = 1000;
  group.add(sky);

  // ── 地面与陈设（草坪 / 小区 / 城市 / 乡村 / 山林 / 水边，见 scene-3d-outdoor.ts） ──
  // 一张网格一次画完：片元里按「到楼板轮廓的距离」「到户型中心的半径」现场配色，颜色随预设换、几何不用重建；
  // 楼、树、路灯、远山、水面都是实例化的陈设，跟着同一个太阳、天光与雾走
  const noiseTexture = makeGroundNoiseTexture();
  let ground: Mesh | null = null;
  let planWidth = 13;
  let planDepth = 10.4;
  let flatRadius = 9;
  let style = createOutdoorStyle(OUTDOOR_DEFAULT, noiseTexture);
  group.add(style.props);
  const rebuildGround = (): void => {
    if (ground) {
      group.remove(ground);
      ground.geometry.dispose();
    }
    ground = new Mesh(buildGroundGeometry(flatRadius), style.groundMaterial);
    ground.receiveShadow = true;
    ground.renderOrder = -10;
    group.add(ground);
  };
  // 楼板比户型外沿每边宽约 2%（建楼层时的底板外扩），围边、路面与阴影都从楼板轮廓往外量
  const fitStyleToPlan = (): void => {
    flatRadius = groundFlatRadius(planWidth, planDepth, OUTDOOR_FLAT_MARGIN[style.setting]);
    style.setPlan((planWidth * 1.04) / 2, (planDepth * 1.04) / 2, flatRadius);
    rebuildGround();
  };
  // 换户外环境：换一套地面配色、按新类型的平整半径重建网格、陈设重摆
  const switchStyle = (setting: OutdoorSetting): void => {
    group.remove(style.props);
    style.dispose();
    style = createOutdoorStyle(setting, noiseTexture);
    group.add(style.props);
    fitStyleToPlan();
  };

  // ── 云 ──
  const cloudTexture = makeCloudTexture();
  const cloudUniforms = {
    uMap: { value: cloudTexture },
    uColor: { value: new Color("#FFFFFF") },
    uOpacity: { value: 0 },
    uRight: { value: new Vector3(1, 0, 0) },
    uUp: { value: new Vector3(0, 1, 0) },
    uTime: { value: 0 }
  };
  const cloudBase = new PlaneGeometry(1, 1);
  const cloudGeometry = new InstancedBufferGeometry();
  cloudGeometry.index = cloudBase.index;
  cloudGeometry.setAttribute("position", cloudBase.getAttribute("position"));
  cloudGeometry.setAttribute("uv", cloudBase.getAttribute("uv"));
  const cloudCenters: number[] = [];
  const cloudScales: number[] = [];
  const cloudPhases: number[] = [];
  for (let i = 0; i < CLOUD_MAX; i++) {
    cloudCenters.push(CLOUD_RADIUS_M * (0.85 + random() * 0.3), 5 + random() * 17, 0.004 + random() * 0.006);
    cloudScales.push(40 + random() * 50, 14 + random() * 14);
    cloudPhases.push(random() * Math.PI * 2);
  }
  cloudGeometry.setAttribute("aCloud", new InstancedBufferAttribute(new Float32Array(cloudCenters), 3));
  cloudGeometry.setAttribute("aScale", new InstancedBufferAttribute(new Float32Array(cloudScales), 2));
  cloudGeometry.setAttribute("aPhase", new InstancedBufferAttribute(new Float32Array(cloudPhases), 1));
  cloudGeometry.instanceCount = 0;
  const cloudMaterial = new ShaderMaterial({
    uniforms: cloudUniforms,
    vertexShader: CLOUD_VERTEX,
    fragmentShader: CLOUD_FRAGMENT,
    transparent: true,
    depthWrite: false,
    fog: false
  });
  const clouds = new Mesh(cloudGeometry, cloudMaterial);
  clouds.frustumCulled = false;
  clouds.renderOrder = -6;
  clouds.visible = false;
  group.add(clouds);

  // ── 降水共用的动画时钟 ──
  const timeUniform = { value: 0 };

  // ── 雨 ──
  const rainGeometry = new BufferGeometry();
  {
    const positions: number[] = [];
    const base: number[] = [];
    const end: number[] = [];
    const speed: number[] = [];
    for (let i = 0; i < RAIN_MAX; i++) {
      const x = (random() * 2 - 1) * PRECIP_HALF_M;
      const z = (random() * 2 - 1) * PRECIP_HALF_M;
      const y0 = random() * PRECIP_TOP_M;
      const v = 9 + random() * 4;
      for (let vertex = 0; vertex < 2; vertex++) {
        positions.push(x, 0, z);
        base.push(y0);
        end.push(vertex);
        speed.push(v);
      }
    }
    rainGeometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
    rainGeometry.setAttribute("aBase", new BufferAttribute(new Float32Array(base), 1));
    rainGeometry.setAttribute("aEnd", new BufferAttribute(new Float32Array(end), 1));
    rainGeometry.setAttribute("aSpeed", new BufferAttribute(new Float32Array(speed), 1));
  }
  const rainMaterial = new LineBasicMaterial({ color: "#AEBBCB", transparent: true, opacity: 0.38, depthWrite: false });
  rainMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = timeUniform;
    shader.vertexShader = `attribute float aBase;\nattribute float aEnd;\nattribute float aSpeed;\nuniform float uTime;\n${shader.vertexShader}`;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `vec3 transformed = vec3(position);
       transformed.y = mod(aBase - uTime * aSpeed, ${PRECIP_TOP_M.toFixed(1)}) + aEnd * ${RAIN_LENGTH_M.toFixed(2)};
       transformed.x += aEnd * ${RAIN_WIND_M.toFixed(2)};`
    );
  };
  const rain = new LineSegments(rainGeometry, rainMaterial);
  rain.frustumCulled = false;
  rain.visible = false;
  rain.renderOrder = -4;
  group.add(rain);

  // ── 雪 ──
  const snowGeometry = new BufferGeometry();
  {
    const positions: number[] = [];
    const base: number[] = [];
    const phase: number[] = [];
    const speed: number[] = [];
    for (let i = 0; i < SNOW_MAX; i++) {
      positions.push((random() * 2 - 1) * PRECIP_HALF_M, 0, (random() * 2 - 1) * PRECIP_HALF_M);
      base.push(random() * PRECIP_TOP_M);
      phase.push(random() * Math.PI * 2);
      speed.push(0.8 + random() * 0.7);
    }
    snowGeometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
    snowGeometry.setAttribute("aBase", new BufferAttribute(new Float32Array(base), 1));
    snowGeometry.setAttribute("aPhase", new BufferAttribute(new Float32Array(phase), 1));
    snowGeometry.setAttribute("aSpeed", new BufferAttribute(new Float32Array(speed), 1));
  }
  const snowTexture = makeSnowTexture();
  const snowMaterial = new PointsMaterial({ color: "#FFFFFF", size: 0.16, map: snowTexture, transparent: true, opacity: 0.85, depthWrite: false, sizeAttenuation: true });
  snowMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = timeUniform;
    shader.vertexShader = `attribute float aBase;\nattribute float aPhase;\nattribute float aSpeed;\nuniform float uTime;\n${shader.vertexShader}`;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `vec3 transformed = vec3(position);
       transformed.y = mod(aBase - uTime * aSpeed, ${PRECIP_TOP_M.toFixed(1)});
       transformed.x += sin(uTime * 0.9 + aPhase) * 0.5;
       transformed.z += cos(uTime * 0.7 + aPhase) * 0.4;`
    );
  };
  const snow = new Points(snowGeometry, snowMaterial);
  snow.frustumCulled = false;
  snow.visible = false;
  snow.renderOrder = -4;
  group.add(snow);

  let motionEnabled = true;
  let animated = false;
  let precipitating = false;
  let fogNearK = 1;
  let fogFarK = 1.45;
  const right = new Vector3();
  const up = new Vector3();
  const back = new Vector3();

  const environment: SceneEnvironment = {
    apply(preset) {
      const next = preset.sky;
      skyUniforms.uZenith.value.set(next.zenith);
      skyUniforms.uHorizon.value.set(next.horizon);
      skyUniforms.uGlow.value.set(next.glow);
      skyUniforms.uSunColor.value.set(next.sunColor);
      skyUniforms.uGlowStrength.value = next.glowStrength;
      skyUniforms.uSunDisc.value = next.sunDisc;
      skyUniforms.uMoon.value = next.moon;
      skyUniforms.uStars.value = next.stars;
      // 日月在「以剪影为地平线、仰角压缩」的空间里给方位角 / 仰角，片元按同一套换算
      skyUniforms.uSunAngles.value.set((next.azimuthDeg * Math.PI) / 180, (next.elevationDeg * CELESTIAL_ELEVATION_SCALE * Math.PI) / 180);
      skyUniforms.uSunHalo.value = smoothstep(-14, -4, next.elevationDeg);
      // 月亮：太阳方位再转 160°，挂在 8° 高——刚升起来
      skyUniforms.uMoonAngles.value.set((((next.azimuthDeg + 160) % 360) * Math.PI) / 180, (MOON_ELEVATION_DEG * CELESTIAL_ELEVATION_SCALE * Math.PI) / 180);
      const fog = scene.fog as Fog | null;
      if (fog) fog.color.set(next.fogColor);
      fogNearK = next.fogNearK;
      fogFarK = next.fogFarK;
      if (preset.outdoor !== style.setting) switchStyle(preset.outdoor);
      style.applyPreset(next, preset.night);
      // 云：数量与不透明度随云量；晴（0）整组隐藏，不参与排序也不动画
      const cloudCount = Math.round(next.clouds * CLOUD_MAX);
      clouds.visible = cloudCount > 0;
      cloudGeometry.instanceCount = cloudCount;
      cloudUniforms.uOpacity.value = Math.min(1, next.clouds * 1.3);
      cloudUniforms.uColor.value.set(next.cloudColor);
      // 降水：小雨 / 雨 / 大雨 → 雨丝条数；雪 → 雪花
      const weather = preset.weather;
      rain.visible = weather === "drizzle" || weather === "rain" || weather === "heavy-rain";
      rainGeometry.setDrawRange(0, weather === "drizzle" ? 450 * 2 : weather === "heavy-rain" ? RAIN_MAX * 2 : 1000 * 2);
      rainMaterial.opacity = weather === "drizzle" ? 0.26 : weather === "heavy-rain" ? 0.5 : 0.38;
      snow.visible = weather === "snow";
      snowGeometry.setDrawRange(0, SNOW_MAX);
      // 整片阴天的云盖看不出漂移：不为它常驻动画（软件渲染下省一整条帧循环）
      animated = rain.visible || snow.visible || (clouds.visible && next.clouds < 0.95 && weather !== "fog");
      precipitating = rain.visible || snow.visible;
    },
    setPlan(width, depth) {
      planWidth = width;
      planDepth = depth;
      fitStyleToPlan();
    },
    frame(camera, dt) {
      if (motionEnabled && animated) timeUniform.value += dt;
      cloudUniforms.uTime.value = timeUniform.value;
      camera.updateMatrixWorld();
      camera.matrixWorld.extractBasis(right, up, back);
      const tanHalf = Math.tan(((camera.fov * Math.PI) / 180) / 2);
      skyUniforms.uBasis.value.set(right.x, up.x, -back.x, right.y, up.y, -back.y, right.z, up.z, -back.z);
      skyUniforms.uTanHalf.value.set(tanHalf * camera.aspect, tanHalf);
      cloudUniforms.uRight.value.copy(right);
      cloudUniforms.uUp.value.copy(up);
      // 雾：以「相机到平整地面外沿」的距离为基准，按天气的倍率取起止——晴天从草坪外沿才开始发雾，
      // 到裙边淡出处正好全雾（地面淡出之前已经被雾色接住，与天空的地平线色无缝相接）；雾天从楼板近角就开始发虚。
      // 楼层组以户型中心为原点，所以按相机到原点的水平距离算即可：缩放、换俯仰角都不用重新调参
      const flat = Math.hypot(camera.position.x, camera.position.z);
      const reach = flat + flatRadius;
      const fog = scene.fog as Fog | null;
      if (fog) {
        fog.near = Math.max(1, reach * fogNearK);
        fog.far = Math.max(fog.near + 2, reach * fogFarK);
      }
      // 相机看向户型中心时，沿视线到裙边外沿的水平距离 = 相机水平距离 + 裙边半径；地面剪影就在那条视线上
      const dip = Math.atan2(GROUND_Y - SKIRT_DEPTH_M - camera.position.y, flat + flatRadius + SKIRT_RUN_M); // 负数
      skyUniforms.uDip.value = dip;
      style.frame(camera, scene.fog as Fog, timeUniform.value);
    },
    get animated() {
      return animated || style.animated;
    },
    get precipitating() {
      return precipitating;
    },
    get elapsed() {
      return timeUniform.value;
    },
    setMotionEnabled(enabled) {
      motionEnabled = enabled;
    },
    dispose() {
      group.removeFromParent();
      for (const node of [sky, ground, clouds, rain, snow]) node?.geometry.dispose();
      cloudBase.dispose();
      for (const material of [skyMaterial, cloudMaterial, rainMaterial, snowMaterial]) material.dispose();
      style.dispose();
      noiseTexture.dispose();
      cloudTexture.dispose();
      snowTexture.dispose();
      scene.fog = null;
    }
  };
  return environment;
}
