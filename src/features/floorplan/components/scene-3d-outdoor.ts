/**
 * 户外环境：楼板外面是什么（草坪庭院 / 小区 / 城市 / 乡村 / 山林 / 水边）。
 *
 * 每种户外环境由两部分组成：
 * · 地面配色：还是 scene-3d-environment 里那张「平顶帽」网格，片元按「到楼板轮廓的距离」「到户型中心的半径」
 *   现场配色（环路、菜畦、农田拼布、林间小径、沙滩……）。颜色都从预设的 ground.grass / soil / paving 派生，
 *   时段与天气的光照、积雪、湿润仍然对得上；
 * · 陈设：低多边形的楼群、树、路灯、树篱、远山、水面，全部实例化，材质是 MeshLambertMaterial——
 *   跟着场景里的太阳、天光、雾走，白天夜里都不用另外调（夜里楼里亮灯是着色器里另加的自发光）。
 *
 * 不挡房子：楼、树这类高物落在相机与户型之间时会遮住房子。每个高物带一个「下沉深度」，相机一动就按
 * 「它相对相机的方位角与距离」算一个系数，让它平滑地沉到地面以下，转开之后再升回来。
 * 矮物（树篱、芦苇、路灯）不参与。
 *
 * 尺度是「模型沙盘」的尺度：户型 3 m 层高，小区板楼 12–21 m、城市高楼 10–28 m、远山 12–20 m。
 * 雾的远端只有「相机到平整地面外沿」距离的 1.0–1.4 倍，更远的本来就在雾里，
 * 所以陈设都摆在平整地面外沿往外的十几米里。
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  type Material,
  Mesh,
  MeshLambertMaterial,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  type PerspectiveCamera,
  type Texture
} from "three";
import type { OutdoorSetting } from "../../../domain/floorplan/environment-config";
import type { SkyPreset } from "./environment-light";

// ───────────── 地形（与 buildGroundGeometry 同一组数） ─────────────

/** 裙边的水平长度与下沉深度（米）：再往外地面下沉并淡出到雾色，地平圈才进得了画面 */
export const SKIRT_RUN_M = 26;
export const SKIRT_DEPTH_M = 12;
/** 裙边从多远处开始淡出（占裙边长度的比例） */
export const SKIRT_FADE_FROM = 0.55;
/** 地面基准高度：楼板顶面在 −0.01，地面要压在它下面 */
export const GROUND_Y = -0.02;

/** 平整地面比楼板的半条对角线再多出这段距离（米）。有环路的类型要留得下路面。 */
export const OUTDOOR_FLAT_MARGIN: Record<OutdoorSetting, number> = {
  garden: 3,
  residential: 6.5,
  city: 6.5,
  village: 4.5,
  forest: 3,
  waterside: 4.5
};

/** 平整地面外沿的半径：楼板对角线的一半，再加这个类型自己的余量。 */
export function groundFlatRadius(width: number, depth: number, margin: number): number {
  return Math.hypot(width, depth) / 2 + margin;
}

/** 距户型中心 radius 米处的地面高度，与 buildGroundGeometry 是同一条曲线：陈设要站在地面上。 */
export function groundHeightAt(radius: number, flatRadius: number): number {
  if (radius <= flatRadius) return GROUND_Y;
  const t = (radius - flatRadius) / SKIRT_RUN_M;
  return GROUND_Y - SKIRT_DEPTH_M * (1 - (1 - t) * (1 - t));
}

/** 与 GLSL 的 smoothstep 同义：x 低于 edge0 得 0、高于 edge1 得 1，中间平滑过渡。 */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** 可复现的伪随机数（陈设的布局每次一致，截图可比对）。 */
export function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  };
}

// ───────────── 地面配色 ─────────────

const GROUND_PARS = /* glsl */ `
uniform vec3 uGrass;
uniform vec3 uSoil;
uniform vec3 uPaving;
uniform vec2 uSlabHalf;
uniform float uOcclusion;
uniform float uFlatRadius;
varying vec2 vTerrainXZ;
// 到楼板轮廓（圆角 0.6 m 的矩形）的有符号距离：楼板外为正
float terrainSd(vec2 p) {
  vec2 q = abs(p) - uSlabHalf - vec2(0.55);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.6;
}
float terrainHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float terrainNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(terrainHash(i), terrainHash(i + vec2(1.0, 0.0)), f.x),
    mix(terrainHash(i + vec2(0.0, 1.0)), terrainHash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}
// 铺装的板缝：size 米一道
float tileJoints(vec2 p, float size) {
  vec2 cell = abs(fract(p / size) * 2.0 - 1.0);
  return max(smoothstep(0.9, 1.0, cell.x), smoothstep(0.9, 1.0, cell.y));
}
`;

const GROUND_HEAD = /* glsl */ `
  vec2 xz = vTerrainXZ;
  float dist = terrainSd(xz);
  float radius = length(xz);
  vec3 asphalt = uPaving * vec3(0.36, 0.37, 0.39);
  vec3 albedo = uGrass;
`;
// 贴图的灰度噪点乘回去，再叠楼板下的环境阴影
const GROUND_TAIL = /* glsl */ `
  float grain = diffuseColor.r;
  float shade = 1.0 - uOcclusion * exp(-max(dist, 0.0) / 0.7);
  diffuseColor.rgb = albedo * grain * shade;
`;

/**
 * 环路：沿楼板轮廓（不是圆形——长方形户型的四个角比边长出很多，圆环在角上会被楼板吃掉）。
 * 路面 3 m 宽，两边路缘石，中间虚线。
 */
const RING_ROAD = /* glsl */ `
  float ringDist = abs(dist - 3.8);
  float road = 1.0 - smoothstep(1.5, 1.62, ringDist);
  float curb = smoothstep(1.5, 1.58, ringDist) * (1.0 - smoothstep(1.68, 1.76, ringDist));
  float lane = fract(atan(xz.y, xz.x) * radius / 1.6);
  float dash = smoothstep(0.3, 0.36, lane) * (1.0 - smoothstep(0.64, 0.7, lane)) * (1.0 - smoothstep(0.05, 0.1, ringDist));
`;

const GROUND_BODY: Record<OutdoorSetting, string> = {
  // 草坪庭院：铺装围边 1.6 m、种植土环 1.2 m，其余草坪
  garden: /* glsl */ `
  float paving = 1.0 - smoothstep(1.48, 1.72, dist);
  float soil = smoothstep(1.48, 1.72, dist) * (1.0 - smoothstep(2.65, 2.95, dist));
  albedo = mix(mix(uGrass, uSoil, soil), uPaving, paving);
  albedo *= 1.0 - 0.14 * tileJoints(xz, 0.6) * paving;
`,
  // 小区：步道、草坪、环路；路外还是草坪（绿化带）
  residential: /* glsl */ `
  ${RING_ROAD}
  float path = 1.0 - smoothstep(1.18, 1.4, dist);
  albedo *= 0.94 + 0.12 * terrainNoise(xz * 0.35);
  albedo = mix(albedo, asphalt, road);
  albedo = mix(albedo, asphalt * 1.4, dash * road);
  albedo = mix(albedo, uPaving * 0.82, curb);
  albedo = mix(albedo, uPaving * (1.0 - 0.12 * tileJoints(xz, 0.6)), path);
`,
  // 城市：广场铺装、人行道、环路；平整地面之外是街区（12 个扇区 × 一圈圈格子，格与格之间是路）
  city: /* glsl */ `
  ${RING_ROAD}
  float plaza = 1.0 - smoothstep(2.2, 2.45, dist);
  albedo = uPaving * 0.9 * (1.0 - 0.1 * tileJoints(xz, 0.9));
  albedo = mix(albedo, uPaving * (1.0 - 0.14 * tileJoints(xz, 0.8)), plaza);
  albedo = mix(albedo, asphalt, road);
  albedo = mix(albedo, asphalt * 1.4, dash * road);
  albedo = mix(albedo, uPaving * 0.7, curb);
  float t = max(radius - uFlatRadius, 0.0) / ${SKIRT_RUN_M.toFixed(1)};
  vec2 block = vec2((atan(xz.y, xz.x) + 3.14159265) / 0.5235988, (t - 0.04) / 0.3);
  vec2 blockCell = fract(block);
  float blockRoad = max(step(blockCell.x, 0.13) + step(0.87, blockCell.x), step(blockCell.y, 0.1) + step(0.9, blockCell.y));
  vec3 blockCol = uPaving * (0.78 + 0.1 * terrainHash(floor(block))) * (1.0 - 0.12 * tileJoints(xz, 1.5));
  vec3 blocks = mix(blockCol, asphalt * 0.9, clamp(blockRoad, 0.0, 1.0));
  albedo = mix(albedo, blocks, smoothstep(0.0, 0.03, t));
`,
  // 乡村：踩实的土院、一垄一垄的菜畦，往外是拼布农田（田埂分开的一块块地）
  village: /* glsl */ `
  float plot = smoothstep(2.3, 2.6, dist) * (1.0 - smoothstep(5.4, 5.8, dist));
  float row = 0.5 + 0.5 * sin(xz.y * 7.0 + sin(xz.x * 0.4) * 0.6);
  vec3 veg = mix(uSoil * 0.85, uGrass * 1.2, row);
  veg *= 1.0 - 0.25 * smoothstep(0.9, 1.0, abs(fract(xz.x / 2.4) * 2.0 - 1.0));
  mat2 turn = mat2(0.94, 0.34, -0.34, 0.94);
  vec2 field = turn * xz / vec2(8.0, 5.5);
  vec2 fieldCell = floor(field);
  vec2 fieldFrac = fract(field);
  float crop = terrainHash(fieldCell);
  vec3 cropCol = crop < 0.42
    ? uGrass * vec3(1.05, 1.1, 0.7)
    : crop < 0.7 ? uGrass * vec3(1.3, 1.2, 0.5) : crop < 0.86 ? uSoil * 1.05 : uGrass;
  cropCol *= (0.9 + 0.2 * terrainNoise(field * 5.0 + fieldCell * 7.0)) * (0.94 + 0.08 * (0.5 + 0.5 * sin(fieldFrac.y * 40.0 + crop * 6.0)));
  float ridge = max(smoothstep(0.045, 0.025, fieldFrac.x), smoothstep(0.045, 0.025, fieldFrac.y));
  cropCol = mix(cropCol, uSoil * 0.55, ridge);
  albedo = mix(uSoil * 1.08, veg, plot);
  albedo = mix(albedo, cropCol, smoothstep(5.4, 5.8, dist));
`,
  // 山林：一圈林间小径，其余是腐殖土、苔藓斑块与树影般的明暗
  forest: /* glsl */ `
  float path = smoothstep(1.15, 1.35, dist) * (1.0 - smoothstep(2.5, 2.75, dist));
  float moss = terrainNoise(xz * 0.5);
  float dapple = terrainNoise(xz * 0.9 + 3.0);
  vec3 forestFloor = mix(uSoil * 0.72, uGrass * 0.62, smoothstep(0.42, 0.68, moss));
  forestFloor *= (0.82 + 0.3 * terrainNoise(xz * 2.3 + 11.0)) * (0.88 + 0.24 * smoothstep(0.5, 0.8, dapple));
  albedo = mix(uSoil * 0.95, forestFloor, smoothstep(2.5, 2.75, dist));
  albedo = mix(albedo, uSoil * (0.9 + 0.2 * terrainNoise(xz * 3.0)), path);
`,
  // 滨水：+Z 一侧是水。岸线跟着平整地面的外沿走：草坪 → 一弯沙滩 → 湖床（水面盖在上面）
  waterside: /* glsl */ `
  float path = 1.0 - smoothstep(1.4, 1.62, dist);
  float toShore = uFlatRadius - radius;
  float shoreBand = smoothstep(-0.4, 0.0, toShore) * (1.0 - smoothstep(2.4, 3.0, toShore));
  float towardWater = smoothstep(-1.0, 1.5, xz.y);
  float sand = shoreBand * towardWater;
  float bed = smoothstep(0.0, 0.5, radius - uFlatRadius) * towardWater;
  vec3 sandCol = mix(uPaving, uSoil, 0.35) * 1.12 * (0.94 + 0.12 * terrainNoise(xz * 1.7));
  albedo *= 0.94 + 0.12 * terrainNoise(xz * 0.35);
  albedo = mix(albedo, sandCol, sand);
  albedo = mix(albedo, mix(uGrass * 0.5, uSoil * 0.45, 0.5), bed);
  albedo = mix(albedo, uPaving * (1.0 - 0.12 * tileJoints(xz, 0.6)), path);
`
};

type TerrainUniforms = {
  uGrass: { value: Color };
  uSoil: { value: Color };
  uPaving: { value: Color };
  uSlabHalf: { value: Vector2 };
  uOcclusion: { value: number };
  uFlatRadius: { value: number };
};

function buildGroundMaterial(setting: OutdoorSetting, noise: Texture, uniforms: TerrainUniforms): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ color: "#FFFFFF", map: noise, vertexColors: true, transparent: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vTerrainXZ;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvTerrainXZ = position.xz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${GROUND_PARS}`)
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>\n{\n${GROUND_HEAD}\n${GROUND_BODY[setting]}\n${GROUND_TAIL}\n}`
      );
  };
  return material;
}

// ───────────── 陈设 ─────────────

type Placement = {
  x: number;
  z: number;
  /** 底面所在高度；不写 = 站在平整地面上 */
  y?: number;
  rotY?: number;
  /** 三个轴的尺寸（米）：几何都按 1 米建，靠它放大 */
  size?: [number, number, number];
  /** 高物：挡在相机与户型之间时要沉下去的深度（米）；不写 = 矮物，不沉 */
  sink?: number;
  /** 实例颜色，叠在材质色上（材质色要是白的才准） */
  color?: string;
};

type PropPart = { geometry: BufferGeometry; material: Material };

type TallItem = {
  x: number;
  y: number;
  z: number;
  sink: number;
  last: number;
  quat: Quaternion;
  size: Vector3;
};

type Plan = { halfWidth: number; halfDepth: number; flatRadius: number };
type FogState = { color: Color; near: number; far: number };

const UP = new Vector3(0, 1, 0);
const IDENTITY_SIZE: [number, number, number] = [1, 1, 1];
const writeMatrix = new Matrix4();
const writePosition = new Vector3();
const writeScale = new Vector3();

function writeInstance(mesh: InstancedMesh, index: number, item: TallItem, sink: number): void {
  writePosition.set(item.x, item.y - sink, item.z);
  writeScale.copy(item.size);
  writeMatrix.compose(writePosition, item.quat, writeScale);
  mesh.setMatrixAt(index, writeMatrix);
}

/**
 * 一套户外环境的全部陈设。几何与材质由户外环境自己登记、统一释放；实例缓冲跟着 mesh 走。
 * 高物每帧按相机位置重写实例矩阵（只在相机挪动之后才算）。
 */
class Props {
  readonly group = new Group();
  private readonly tall: Array<{ mesh: InstancedMesh; items: TallItem[] }> = [];
  private readonly fixed: Mesh[] = [];
  private lastAzimuth = Number.NaN;
  private lastDistance = Number.NaN;

  /** 不随楼板尺寸重摆的固定物件（水面）：清空陈设之后还留在场景里 */
  addFixed(mesh: Mesh): void {
    this.fixed.push(mesh);
    this.group.add(mesh);
  }

  /** ownedGeometry：这份几何是为这批实例现做的，清空时一并释放。 */
  add(name: string, parts: PropPart[], placements: Placement[], ownedGeometry = false): void {
    if (placements.length === 0) return;
    const items = placements.map((placement) => ({
      x: placement.x,
      y: placement.y ?? GROUND_Y,
      z: placement.z,
      sink: placement.sink ?? 0,
      last: 0,
      quat: new Quaternion().setFromAxisAngle(UP, placement.rotY ?? 0),
      size: new Vector3(...(placement.size ?? IDENTITY_SIZE))
    }));
    for (const part of parts) {
      const mesh = new InstancedMesh(part.geometry, part.material, items.length);
      mesh.name = name;
      // 实例散在整片户外的各处，按单个几何的包围球剔除会把整批一起剔掉
      mesh.frustumCulled = false;
      if (ownedGeometry) mesh.userData.outdoorOwnedGeometry = true;
      items.forEach((item, index) => {
        writeInstance(mesh, index, item, 0);
        const color = placements[index]?.color;
        if (color) mesh.setColorAt(index, new Color(color));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.group.add(mesh);
      if (items.some((item) => item.sink > 0)) this.tall.push({ mesh, items });
    }
  }

  clear(): void {
    for (const mesh of [...this.group.children]) {
      if (!(mesh instanceof InstancedMesh)) continue;
      this.group.remove(mesh);
      mesh.dispose();
      if (mesh.userData.outdoorOwnedGeometry === true) mesh.geometry.dispose();
    }
    this.tall.length = 0;
    this.lastAzimuth = Number.NaN;
  }

  /** 换了摆位之后先按当前相机算一遍下沉，免得第一帧高物全立着。 */
  refresh(): void {
    this.lastAzimuth = Number.NaN;
  }

  /** 高物避开相机：落在相机与户型之间（方位角约 80° 以内、比相机还靠近户型）的平滑沉下去。 */
  frame(camera: PerspectiveCamera): void {
    if (this.tall.length === 0) return;
    const camX = camera.position.x;
    const camZ = camera.position.z;
    const distance = Math.hypot(camX, camZ);
    if (distance < 1e-3) return;
    const azimuth = Math.atan2(camZ, camX);
    if (Math.abs(azimuth - this.lastAzimuth) < 0.002 && Math.abs(distance - this.lastDistance) < 0.02) return;
    this.lastAzimuth = azimuth;
    this.lastDistance = distance;
    for (const set of this.tall) {
      let changed = false;
      set.items.forEach((item, index) => {
        const itemDistance = Math.hypot(item.x, item.z);
        const facing = itemDistance > 0.05 ? (item.x * camX + item.z * camZ) / (itemDistance * distance) : 1;
        const sink = smoothstep(distance * 1.3, distance * 0.85, itemDistance) * smoothstep(-0.17, 0.79, facing) * item.sink;
        if (Math.abs(sink - item.last) < 0.01) return;
        writeInstance(set.mesh, index, item, sink);
        item.last = sink;
        changed = true;
      });
      if (changed) set.mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

// ───────────── 几何与材质的小零件 ─────────────

/** 底面在 y=0、顶面在 y=1 的单位盒 */
function boxUnit(): BufferGeometry {
  return new BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
}

/**
 * 楼体：顶面在 y=1，底面再往下多出 30%——裙边是斜的，楼站在上面时下坡那一侧才不悬空。
 * 每个实例的真实尺寸另存成属性 aSize，着色器按它排窗格。
 */
function buildingBox(placements: Placement[]): BufferGeometry {
  const buried = 0.3;
  const geometry = new BoxGeometry(1, 1 + buried, 1).translate(0, (1 - buried) / 2, 0);
  const size = new Float32Array(placements.length * 3);
  const seed = new Float32Array(placements.length);
  placements.forEach((placement, index) => {
    const [w, h, d] = placement.size ?? IDENTITY_SIZE;
    size[index * 3] = w;
    size[index * 3 + 1] = h;
    size[index * 3 + 2] = d;
    seed[index] = Math.abs((Math.sin(placement.x * 12.9898 + placement.z * 78.233) * 43758.5453) % 1);
  });
  geometry.setAttribute("aSize", new InstancedBufferAttribute(size, 3));
  geometry.setAttribute("aSeed", new InstancedBufferAttribute(seed, 1));
  return geometry;
}

/** 人字屋顶：屋脚 1×1 在 y=0，屋脊沿 x、高 1。没有底面。 */
function gableRoofUnit(): BufferGeometry {
  const a = [-0.5, 0, -0.5];
  const b = [0.5, 0, -0.5];
  const c = [0.5, 0, 0.5];
  const d = [-0.5, 0, 0.5];
  const e = [-0.5, 1, 0];
  const f = [0.5, 1, 0];
  const triangles = [a, f, b, a, e, f, c, e, d, c, f, e, a, d, e, c, b, f];
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(triangles.flat()), 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** 把几个几何拼成一个（都转成非索引再拼接）：一棵树、一座栈桥只占一个 draw call。 */
function mergeGeometries(parts: BufferGeometry[]): BufferGeometry {
  const flat = parts.map((part) => (part.index ? part.toNonIndexed() : part));
  const merged = new BufferGeometry();
  for (const name of ["position", "normal"] as const) {
    const data: number[] = [];
    for (const part of flat) data.push(...Array.from(part.getAttribute(name).array as ArrayLike<number>));
    merged.setAttribute(name, new BufferAttribute(new Float32Array(data), 3));
  }
  parts.forEach((part, index) => {
    if (flat[index] !== part) part.dispose();
  });
  return merged;
}

function pick<T>(random: () => number, items: readonly T[]): T {
  return items[Math.floor(random() * items.length)] as T;
}

/** 造一种户外环境时用的工具箱：登记资源、挂回调。 */
type StyleKit = {
  props: Props;
  track<T extends BufferGeometry | Material>(resource: T): T;
  onPreset(listener: (sky: SkyPreset, night: boolean) => void): void;
  onPlan(listener: (plan: Plan) => void): void;
  onFrame(listener: (camera: PerspectiveCamera, fog: FogState, time: number) => void): void;
  addFixed(mesh: Mesh): void;
  setAnimated(): void;
};

// ───────────── 楼：窗格与夜里亮灯 ─────────────

type FacadeUniforms = { uNight: { value: number }; uWindowLight: { value: Color }; uGlassTint: { value: Color } };

const FACADE_PARS = /* glsl */ `
uniform float uNight;
uniform float uGlass;
uniform vec3 uWindowLight;
uniform vec3 uGlassTint;
varying vec3 vLocal;
varying vec3 vObjNormal;
varying vec3 vSize;
varying float vSeed;
float facadeHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
`;

const FACADE_BODY = /* glsl */ `
{
  vec3 an = abs(vObjNormal);
  float side = step(an.y, 0.5);
  float alongX = step(an.x, an.z);
  float uu = mix(vLocal.x, vLocal.z, alongX) * mix(vSize.x, vSize.z, alongX);
  float vv = vLocal.y * vSize.y;
  vec2 grid = vec2(uu / 1.9, vv / 2.9);
  vec2 cell = floor(grid);
  vec2 f = fract(grid);
  // 实墙楼：一个个窗洞；幕墙楼：整面都是玻璃，只留窗框
  float punched = step(0.22, f.x) * step(f.x, 0.78) * step(0.28, f.y) * step(f.y, 0.78);
  float curtain = step(0.08, f.x) * step(f.x, 0.92) * step(0.1, f.y) * step(f.y, 0.9);
  float win = mix(punched, curtain, uGlass) * side;
  // 屋顶上沿 0.5 m 是女儿墙带（不开窗、颜色提亮）；首层留一段墙裙
  float parapet = smoothstep(vSize.y - 0.5, vSize.y - 0.25, vv) * side;
  win *= (1.0 - parapet) * smoothstep(0.7, 0.9, vv);
  float rnd = facadeHash(cell + vec2(vSeed * 37.0, vSeed * 11.0));
  float lit = win * uNight * step(0.42, rnd) * (0.55 + 0.45 * facadeHash(cell.yx + vSeed));
  vec3 glassCol = mix(uGlassTint, vec3(0.03, 0.035, 0.05), uNight * 0.85);
  diffuseColor.rgb = mix(diffuseColor.rgb, glassCol, win);
  diffuseColor.rgb *= 1.0 + 0.12 * parapet;
  totalEmissiveRadiance += uWindowLight * lit;
}
`;

function facadeMaterial(glass: boolean, shared: FacadeUniforms): MeshLambertMaterial {
  const material = new MeshLambertMaterial({ color: "#FFFFFF" });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, { uGlass: { value: glass ? 1 : 0 } });
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec3 aSize;\nattribute float aSeed;\nvarying vec3 vLocal;\nvarying vec3 vObjNormal;\nvarying vec3 vSize;\nvarying float vSeed;"
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvLocal = position;\nvObjNormal = normal;\nvSize = aSize;\nvSeed = aSeed;"
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${FACADE_PARS}`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n${FACADE_BODY}`);
  };
  return material;
}

// ───────────── 树 ─────────────

const BROADLEAF_TINTS = ["#4F7F3A", "#5C8C3C", "#6E9A45", "#43753A", "#7A9A3E"];
const CONIFER_TINTS = ["#2F5D3C", "#356743", "#3B6B3F", "#2A5538"];
const POPLAR_TINTS = ["#6F9A44", "#7DA54A", "#86A650"];
const HEDGE_TINTS = ["#3F6B35", "#4A7A3C", "#356030"];
const SLAB_TINTS = ["#E9E2D6", "#D9C7AE", "#D5D8DA", "#E6D9B8", "#CFB0A0"];
const GLASS_TINTS = ["#8FB0C6", "#9DB7C4", "#A9B9BD", "#7F9FB5"];
const TOWER_TINTS = ["#D8D3CA", "#CFC6B8", "#C9CDD1", "#BFC5C9"];
const HOUSE_TINTS = ["#E7DDCB", "#DCCDB4", "#E3D3C1", "#CDB79B"];
const ROOF_TINTS = ["#6B6F78", "#8A5A44", "#5D6B73", "#7A4E3C"];
const HILL_TINTS = ["#5F7F6A", "#557666", "#6A8A72"];
const REED_TINTS = ["#9A9A5A", "#7F8F4A", "#A8A468"];

type TreeKit = { trunk: BufferGeometry; crown: BufferGeometry; height: number };

function broadleafKit(): TreeKit {
  return {
    trunk: new CylinderGeometry(0.14, 0.22, 2.2, 6).translate(0, 1.1, 0),
    crown: new SphereGeometry(1, 7, 5).scale(2.3, 1.9, 2.3).translate(0, 4.3, 0),
    height: 6.2
  };
}

function coniferKit(): TreeKit {
  return {
    trunk: new CylinderGeometry(0.12, 0.2, 1.2, 6).translate(0, 0.6, 0),
    crown: mergeGeometries([
      new ConeGeometry(2.0, 3.0, 8).translate(0, 2.6, 0),
      new ConeGeometry(1.5, 2.6, 8).translate(0, 4.4, 0),
      new ConeGeometry(0.95, 2.4, 8).translate(0, 6.2, 0)
    ]),
    height: 7.4
  };
}

function poplarKit(): TreeKit {
  return {
    trunk: new CylinderGeometry(0.12, 0.2, 2.4, 6).translate(0, 1.2, 0),
    crown: new SphereGeometry(1, 7, 6).scale(1.25, 3.6, 1.25).translate(0, 5.6, 0),
    height: 9.2
  };
}

/** 登记一套树的几何：树干、树冠各自算一份资源。 */
function trackTree(kit: StyleKit, make: () => TreeKit): TreeKit {
  const tree = make();
  return { trunk: kit.track(tree.trunk), crown: kit.track(tree.crown), height: tree.height };
}

/** 一棵树：尺寸在 sMin–sMax 之间、朝向与颜色随机；y 不写 = 站在平整地面上。 */
function treePlacement(
  x: number,
  z: number,
  y: number | undefined,
  random: () => number,
  sMin: number,
  sMax: number,
  height: number,
  tints: readonly string[]
): Placement {
  const s = sMin + (sMax - sMin) * random();
  return {
    x,
    y,
    z,
    rotY: random() * Math.PI * 2,
    size: [s * (0.9 + random() * 0.2), s, s * (0.9 + random() * 0.2)],
    // 沉到「树顶落到脚下地面」还不够：裙边是斜的，下坡那一侧的地比脚下低两三米
    sink: s * height + 3,
    color: pick(random, tints)
  };
}

/** 树干不上色、树冠按实例上色：同一个实例颜色会叠在所有部件上，所以分两次。 */
function addTrees(kit: StyleKit, tree: TreeKit, bark: Material, leaf: Material, placements: Placement[]): void {
  kit.props.add(
    "outdoor-tree-trunks",
    [{ geometry: tree.trunk, material: bark }],
    placements.map((placement) => ({ x: placement.x, y: placement.y, z: placement.z, rotY: placement.rotY, size: placement.size, sink: placement.sink }))
  );
  kit.props.add("outdoor-tree-crowns", [{ geometry: tree.crown, material: leaf }], placements);
}

// ───────────── 摆位 ─────────────

/** 整圈（或一段弧）上等分、带抖动的点：平整地面外沿再往外 tMin–tMax（占裙边长度的比例）。 */
function ringPoints(
  plan: Plan,
  random: () => number,
  count: number,
  tMin: number,
  tMax: number,
  fromAngle = -Math.PI,
  toAngle = Math.PI
): Array<{ x: number; z: number; r: number; angle: number }> {
  const points: Array<{ x: number; z: number; r: number; angle: number }> = [];
  for (let i = 0; i < count; i++) {
    const angle = fromAngle + ((toAngle - fromAngle) * (i + 0.15 + random() * 0.7)) / count;
    const radius = plan.flatRadius + (tMin + (tMax - tMin) * random()) * SKIRT_RUN_M;
    points.push({ x: Math.cos(angle) * radius, z: Math.sin(angle) * radius, r: radius, angle });
  }
  return points;
}

/** 到楼板轮廓的有符号距离，与地面着色器 terrainSd 是同一个公式。 */
function slabDistance(plan: Plan, x: number, z: number): number {
  const qx = Math.abs(x) - plan.halfWidth - 0.55;
  const qz = Math.abs(z) - plan.halfDepth - 0.55;
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - 0.6;
}

/** 平整地面上的点：离楼板轮廓至少 clearance 米、彼此不挤，面积上均匀。 */
function flatPoints(
  plan: Plan,
  random: () => number,
  count: number,
  clearance: number,
  maxRadius: number,
  accept: (x: number, z: number) => boolean = () => true
): Array<{ x: number; z: number }> {
  const points: Array<{ x: number; z: number }> = [];
  for (let guard = 0; points.length < count && guard < count * 40; guard++) {
    const angle = random() * Math.PI * 2;
    const radius = Math.sqrt(random()) * maxRadius;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    if (slabDistance(plan, x, z) < clearance || !accept(x, z)) continue;
    if (points.some((point) => Math.hypot(point.x - x, point.z - z) < clearance)) continue;
    points.push({ x, z });
  }
  return points;
}

/** 贴着楼板四条边各摆一排（树篱、路灯共用）：offset = 离楼板边的距离，每边 count 段。 */
function outlineSpots(
  plan: Plan,
  random: () => number,
  offset: number,
  count: number,
  skipChance: number
): Array<{ x: number; z: number; rotY: number }> {
  const spots: Array<{ x: number; z: number; rotY: number }> = [];
  const side = (length: number, spot: (along: number) => { x: number; z: number; rotY: number }): void => {
    const step = length / count;
    for (let i = 0; i < count; i++) {
      if (random() < skipChance) continue;
      spots.push(spot(-length / 2 + step * (i + 0.5)));
    }
  };
  const hw = plan.halfWidth + offset;
  const hd = plan.halfDepth + offset;
  const alongX = Math.max(plan.halfWidth * 2 - 1.2, 0);
  const alongZ = Math.max(plan.halfDepth * 2 - 1.2, 0);
  side(alongX, (x) => ({ x, z: hd, rotY: 0 }));
  side(alongX, (x) => ({ x, z: -hd, rotY: 0 }));
  side(alongZ, (z) => ({ x: hw, z, rotY: Math.PI / 2 }));
  side(alongZ, (z) => ({ x: -hw, z, rotY: Math.PI / 2 }));
  return spots;
}

function outlineHedges(plan: Plan, random: () => number): Placement[] {
  return outlineSpots(plan, random, 2.75, 5, 0.3).map((spot) => ({
    ...spot,
    size: [2.2, 0.7 + random() * 0.3, 0.55],
    color: pick(random, HEDGE_TINTS)
  }));
}

function addLamps(
  kit: StyleKit,
  pole: BufferGeometry,
  poleMaterial: Material,
  head: BufferGeometry,
  headMaterial: Material,
  lampHeight: number,
  lamps: Placement[]
): void {
  // 灯杆挨着相机时会立在画面前景、灯头挡住半个画面：也按高物处理，挡在相机与户型之间就沉下去
  const placed = lamps.map((lamp) => ({ ...lamp, sink: lampHeight + 1 }));
  kit.props.add("outdoor-lamp-poles", [{ geometry: pole, material: poleMaterial }], placed);
  kit.props.add("outdoor-lamp-heads", [{ geometry: head, material: headMaterial }], placed);
}

/** 楼站在裙边上：脚取下坡那一侧的地面（更靠外、更低），再往下压一点。 */
function slopeBase(plan: Plan, radius: number, depth: number): number {
  return groundHeightAt(radius + depth / 2, plan.flatRadius) - 0.15;
}

/** 积雪：预设的草色被雪盖住时，树叶、山顶也铺一层白（用自发光，不用换材质）。 */
function snowy(sky: SkyPreset): boolean {
  const grass = new Color(sky.ground.grass);
  return grass.r + grass.g + grass.b > 1.8;
}

function treeMaterials(kit: StyleKit): { bark: Material; leaf: MeshLambertMaterial } {
  return {
    bark: kit.track(new MeshLambertMaterial({ color: "#6B5540" })),
    leaf: kit.track(new MeshLambertMaterial({ color: "#FFFFFF" }))
  };
}

/** 夜里路灯、树顶积雪这两样与摆位无关，跟着预设走。 */
function lampMaterials(kit: StyleKit): { pole: Material; head: MeshLambertMaterial } {
  return {
    pole: kit.track(new MeshLambertMaterial({ color: "#4A4F55" })),
    head: kit.track(new MeshLambertMaterial({ color: "#E9E5DA" }))
  };
}

function lampGeometries(kit: StyleKit, height: number): { pole: BufferGeometry; head: BufferGeometry } {
  return {
    pole: kit.track(new CylinderGeometry(0.05, 0.07, height, 6).translate(0, height / 2, 0)),
    head: kit.track(new SphereGeometry(0.2, 8, 6).translate(0, height + 0.1, 0))
  };
}

// ───────────── 各个户外环境 ─────────────

/** 小区：步道、草坪、环路，几栋多层板楼，行道树与院墙树篱，路灯。 */
function buildResidential(kit: StyleKit): void {
  const facade: FacadeUniforms = {
    uNight: { value: 0 },
    uWindowLight: { value: new Color("#FFD9A3") },
    uGlassTint: { value: new Color("#6E88A0") }
  };
  const slabWall = kit.track(facadeMaterial(false, facade));
  const { bark, leaf } = treeMaterials(kit);
  const hedgeMaterial = kit.track(new MeshLambertMaterial({ color: "#FFFFFF" }));
  const hedgeBox = kit.track(boxUnit());
  const tree = trackTree(kit, broadleafKit);
  const { pole, head } = lampMaterials(kit);
  const lamp = lampGeometries(kit, 4.2);
  kit.onPreset((sky, night) => {
    facade.uNight.value = smoothstep(8, -2, sky.elevationDeg);
    facade.uGlassTint.value.set(sky.horizon).multiplyScalar(0.5);
    head.emissive.set("#FFD9A0").multiplyScalar(night ? 1.4 : 0);
    leaf.emissive.setScalar(snowy(sky) ? 0.26 : 0);
  });
  kit.onPlan((plan) => {
    // 每次重摆都从同一个种子开始：楼板重建之后楼群不会换位置
    const random = seededRandom(23);
    kit.props.clear();
    const slabs: Placement[] = [];
    for (const [tMin, tMax, count] of [
      [0.07, 0.2, 8],
      [0.3, 0.42, 6]
    ] as const) {
      for (const point of ringPoints(plan, random, count, tMin, tMax)) {
        if (random() < 0.22) continue;
        const depth = 6 + random() * 2;
        const height = 12 + random() * 9;
        slabs.push({
          x: point.x,
          y: slopeBase(plan, point.r, depth),
          z: point.z,
          rotY: -point.angle - Math.PI / 2,
          size: [11 + random() * 6, height, depth],
          sink: height + 5,
          color: pick(random, SLAB_TINTS)
        });
      }
    }
    kit.props.add("outdoor-slabs", [{ geometry: buildingBox(slabs), material: slabWall }], slabs, true);
    const near = flatPoints(plan, random, 12, 3.4, plan.flatRadius - 6.2).map((point) =>
      treePlacement(point.x, point.z, undefined, random, 0.5, 0.72, 6.2, BROADLEAF_TINTS)
    );
    const street = ringPoints(plan, random, 22, 0.03, 0.26).map((point) =>
      treePlacement(point.x, point.z, groundHeightAt(point.r, plan.flatRadius) - 0.1, random, 0.75, 1, 6.2, BROADLEAF_TINTS)
    );
    addTrees(kit, tree, bark, leaf, [...near, ...street]);
    kit.props.add("outdoor-hedges", [{ geometry: hedgeBox, material: hedgeMaterial }], outlineHedges(plan, random));
    addLamps(
      kit,
      lamp.pole,
      pole,
      lamp.head,
      head,
      4.2,
      outlineSpots(plan, random, 6.9, 3, 0.2).map((spot) => ({ x: spot.x, z: spot.z }))
    );
  });
}

/** 城市：广场、人行道、环路，平整地面之外是街区网格：幕墙高楼与实墙高楼混着，路灯。 */
function buildCity(kit: StyleKit): void {
  const facade: FacadeUniforms = {
    uNight: { value: 0 },
    uWindowLight: { value: new Color("#FFE2B0") },
    uGlassTint: { value: new Color("#6E88A0") }
  };
  const towerWall = kit.track(facadeMaterial(false, facade));
  const towerGlass = kit.track(facadeMaterial(true, facade));
  const { pole, head } = lampMaterials(kit);
  const lamp = lampGeometries(kit, 5);
  kit.onPreset((sky, night) => {
    facade.uNight.value = smoothstep(8, -2, sky.elevationDeg);
    // 白天玻璃映着天：拿地平线色当反光；夜里楼里的灯是暖黄的
    facade.uGlassTint.value.set(sky.horizon).multiplyScalar(0.62);
    head.emissive.set("#FFD9A0").multiplyScalar(night ? 1.4 : 0);
  });
  kit.onPlan((plan) => {
    // 每次重摆都从同一个种子开始：楼板重建之后楼群不会换位置
    const random = seededRandom(31);
    kit.props.clear();
    const sector = (Math.PI * 2) / 12;
    const walls: Placement[] = [];
    const glass: Placement[] = [];
    for (const [tMin, tMax, low, high] of [
      [0.09, 0.2, 10, 20],
      [0.4, 0.52, 15, 28]
    ] as const) {
      for (let s = 0; s < 12; s++) {
        if (random() < 0.28) continue;
        const angle = -Math.PI + (s + 0.5 + (random() - 0.5) * 0.12) * sector;
        const radius = plan.flatRadius + (tMin + (tMax - tMin) * random()) * SKIRT_RUN_M;
        const depth = 4.4 + random() * 1.4;
        const height = low + (high - low) * random();
        const isGlass = random() < 0.6;
        const tower: Placement = {
          x: Math.cos(angle) * radius,
          y: slopeBase(plan, radius, depth),
          z: Math.sin(angle) * radius,
          rotY: -angle - Math.PI / 2,
          size: [Math.min(radius * sector * 0.62, 10) * (0.7 + 0.3 * random()), height, depth],
          sink: height + 6,
          color: pick(random, isGlass ? GLASS_TINTS : TOWER_TINTS)
        };
        (isGlass ? glass : walls).push(tower);
      }
    }
    kit.props.add("outdoor-tower-walls", [{ geometry: buildingBox(walls), material: towerWall }], walls, true);
    kit.props.add("outdoor-tower-glass", [{ geometry: buildingBox(glass), material: towerGlass }], glass, true);
    addLamps(
      kit,
      lamp.pole,
      pole,
      lamp.head,
      head,
      5,
      outlineSpots(plan, random, 6.9, 4, 0.2).map((spot) => ({ x: spot.x, z: spot.z }))
    );
  });
}

/** 乡村：土院、菜畦、拼布农田，农舍（人字屋顶），白杨与圆冠树。 */
function buildVillage(kit: StyleKit): void {
  const { bark, leaf } = treeMaterials(kit);
  const wallMaterial = kit.track(new MeshLambertMaterial({ color: "#FFFFFF" }));
  const roofMaterial = kit.track(new MeshLambertMaterial({ color: "#FFFFFF", side: DoubleSide }));
  const roofGeometry = kit.track(gableRoofUnit());
  const poplar = trackTree(kit, poplarKit);
  const broad = trackTree(kit, broadleafKit);
  kit.onPreset((sky) => leaf.emissive.setScalar(snowy(sky) ? 0.26 : 0));
  kit.onPlan((plan) => {
    // 每次重摆都从同一个种子开始：楼板重建之后楼群不会换位置
    const random = seededRandom(41);
    kit.props.clear();
    const houses: Placement[] = [];
    const roofs: Placement[] = [];
    for (const point of ringPoints(plan, random, 8, 0.12, 0.4)) {
      if (random() < 0.25) continue;
      const depth = 5.5 + random() * 2;
      const height = 3.2 + random();
      const width = 7 + random() * 3;
      const roofHeight = 2.2 + random() * 0.8;
      const base = slopeBase(plan, point.r, depth);
      const rotY = -point.angle - Math.PI / 2 + (random() - 0.5) * 0.6;
      // 墙和屋顶是两批实例：同一个下沉深度，避开相机时一起沉
      const sink = height + roofHeight + 5;
      houses.push({
        x: point.x,
        y: base,
        z: point.z,
        rotY,
        size: [width, height, depth],
        sink,
        color: pick(random, HOUSE_TINTS)
      });
      roofs.push({
        x: point.x,
        y: base + height,
        z: point.z,
        rotY,
        size: [width + 0.8, roofHeight, depth + 0.8],
        sink,
        color: pick(random, ROOF_TINTS)
      });
    }
    kit.props.add("outdoor-house-walls", [{ geometry: buildingBox(houses), material: wallMaterial }], houses, true);
    kit.props.add("outdoor-house-roofs", [{ geometry: roofGeometry, material: roofMaterial }], roofs);
    addTrees(
      kit,
      poplar,
      bark,
      leaf,
      ringPoints(plan, random, 16, 0.04, 0.42).map((point) =>
        treePlacement(point.x, point.z, groundHeightAt(point.r, plan.flatRadius) - 0.1, random, 0.7, 1, 9.2, POPLAR_TINTS)
      )
    );
    addTrees(kit, broad, bark, leaf, [
      ...flatPoints(plan, random, 14, 3.5, plan.flatRadius - 5.2).map((point) =>
        treePlacement(point.x, point.z, undefined, random, 0.7, 0.95, 6.2, BROADLEAF_TINTS)
      ),
      ...ringPoints(plan, random, 16, 0.05, 0.5).map((point) =>
        treePlacement(point.x, point.z, groundHeightAt(point.r, plan.flatRadius) - 0.1, random, 0.75, 1.05, 6.2, BROADLEAF_TINTS)
      )
    ]);
  });
}

/** 山林：密林（针叶为主混着阔叶），裙边尽头一圈远山。 */
function buildForest(kit: StyleKit): void {
  const { bark, leaf } = treeMaterials(kit);
  const hillMaterial = kit.track(new MeshLambertMaterial({ color: "#FFFFFF", flatShading: true }));
  const hillGeometry = kit.track(new ConeGeometry(1, 1, 6).translate(0, 0.5, 0));
  const conifer = trackTree(kit, coniferKit);
  const broad = trackTree(kit, broadleafKit);
  kit.onPreset((sky) => {
    leaf.emissive.setScalar(snowy(sky) ? 0.26 : 0);
    hillMaterial.emissive.setScalar(snowy(sky) ? 0.16 : 0);
  });
  kit.onPlan((plan) => {
    // 每次重摆都从同一个种子开始：楼板重建之后楼群不会换位置
    const random = seededRandom(53);
    kit.props.clear();
    addTrees(
      kit,
      conifer,
      bark,
      leaf,
      ringPoints(plan, random, 84, 0.03, 0.72).map((point) =>
        treePlacement(
          point.x,
          point.z,
          groundHeightAt(point.r, plan.flatRadius) - 0.1,
          random,
          0.7,
          1.25,
          7.4,
          CONIFER_TINTS
        )
      )
    );
    addTrees(kit, broad, bark, leaf, [
      ...flatPoints(plan, random, 10, 3.2, plan.flatRadius - 3.6).map((point) =>
        treePlacement(point.x, point.z, undefined, random, 0.8, 1, 6.2, BROADLEAF_TINTS)
      ),
      ...ringPoints(plan, random, 44, 0.05, 0.6).map((point) =>
        treePlacement(point.x, point.z, groundHeightAt(point.r, plan.flatRadius) - 0.1, random, 0.8, 1.2, 6.2, BROADLEAF_TINTS)
      )
    ]);
    // 远山只立在裙边尽头，从来不挡房子，所以不下沉
    const hills: Placement[] = ringPoints(plan, random, 9, 0.82, 0.95).map((point): Placement => {
      const radius = 12 + random() * 8;
      return {
        x: point.x,
        y: groundHeightAt(point.r + radius * 0.5, plan.flatRadius) - 2,
        z: point.z,
        rotY: random() * Math.PI,
        size: [radius, 12 + random() * 8, radius * 0.85],
        color: pick(random, HILL_TINTS)
      };
    });
    kit.props.add("outdoor-hills", [{ geometry: hillGeometry, material: hillMaterial }], hills);
  });
}

// ───────────── 水面 ─────────────

/** 水面高度：平整地面在 −0.02，裙边一开始下沉水面就露出来 */
const WATER_Y = -0.26;

const WATER_VERTEX = /* glsl */ `
varying vec3 vWorld;
varying float vFogDepth;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vec4 mvPosition = viewMatrix * world;
  vFogDepth = -mvPosition.z;
  gl_Position = projectionMatrix * mvPosition;
}
`;

const WATER_FRAGMENT = /* glsl */ `
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform vec3 uSky;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunStrength;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform vec3 uCamera;
uniform float uShoreRadius;
uniform float uTime;
varying vec3 vWorld;
varying float vFogDepth;
float waterHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float waterNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(waterHash(i), waterHash(i + vec2(1.0, 0.0)), f.x),
    mix(waterHash(i + vec2(0.0, 1.0)), waterHash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}
void main() {
  // 只画 +Z 一侧：岸线由地形决定（裙边一下沉，水面就露出来）
  if (vWorld.z < 0.0) discard;
  vec2 p = vWorld.xz;
  float t = uTime;
  float n1 = waterNoise(p * 1.6 + vec2(t * 0.35, t * 0.22));
  float n2 = waterNoise(p * 4.1 - vec2(t * 0.5, t * 0.3));
  float n3 = waterNoise(p * 9.0 + vec2(t * 0.8, -t * 0.6));
  vec3 normal = normalize(vec3((n1 - 0.5) * 0.22 + (n2 - 0.5) * 0.14 + (n3 - 0.5) * 0.08, 1.0, (n1 - 0.5) * 0.12 + (n2 - 0.5) * 0.2 + (n3 - 0.5) * 0.1));
  vec3 viewDir = normalize(uCamera - vWorld);
  // 掠射角越大水面越像一面镜子映着天
  float fresnel = mix(0.06, 1.0, pow(1.0 - max(dot(normal, viewDir), 0.0), 4.0));
  float depth = length(p) - uShoreRadius;
  vec3 col = mix(mix(uShallow, uDeep, smoothstep(0.0, 9.0, depth)), uSky, fresnel * 0.75);
  // 岸边一圈泡沫
  float foam = (1.0 - smoothstep(0.0, 0.55, depth)) * (0.55 + 0.45 * waterNoise(p * 6.0 + t * 0.4));
  col = mix(col, uSky * 1.08, foam * 0.55);
  vec3 refl = reflect(-viewDir, normal);
  float align = max(dot(refl, uSunDir), 0.0);
  col += uSunColor * (pow(align, 220.0) * 1.6 + pow(align, 24.0) * 0.18) * uSunStrength;
  // 自己接雾：天空与地面的雾都收在这两个距离上
  col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar, vFogDepth));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

type WaterUniforms = {
  uShallow: { value: Color };
  uDeep: { value: Color };
  uSky: { value: Color };
  uSunDir: { value: Vector3 };
  uSunColor: { value: Color };
  uSunStrength: { value: number };
  uFogColor: { value: Color };
  uFogNear: { value: number };
  uFogFar: { value: number };
  uCamera: { value: Vector3 };
  uShoreRadius: { value: number };
  uTime: { value: number };
};

const DEEP_TINT = new Color("#1D4B6E");
const SHALLOW_TINT = new Color("#59B9A6");
const SNOW_TINT = new Color("#EEF3F6");

/** 滨水：+Z 一侧是湖。水面常在（固定物件），颜色、太阳耀斑、雾跟着预设和相机走。 */
function buildWaterside(kit: StyleKit): void {
  const { bark, leaf } = treeMaterials(kit);
  const hillMaterial = kit.track(new MeshLambertMaterial({ color: "#FFFFFF", flatShading: true }));
  const hillGeometry = kit.track(new ConeGeometry(1, 1, 6).translate(0, 0.5, 0));
  const reedMaterial = kit.track(new MeshLambertMaterial({ color: "#FFFFFF" }));
  const reedGeometry = kit.track(new ConeGeometry(0.045, 1.5, 4).translate(0, 0.75, 0));
  const wood = kit.track(new MeshLambertMaterial({ color: "#9A7B55" }));
  const broad = trackTree(kit, broadleafKit);

  const uniforms: WaterUniforms = {
    uShallow: { value: new Color() },
    uDeep: { value: new Color() },
    uSky: { value: new Color() },
    uSunDir: { value: new Vector3(0, 1, 0) },
    uSunColor: { value: new Color() },
    uSunStrength: { value: 1 },
    uFogColor: { value: new Color() },
    uFogNear: { value: 40 },
    uFogFar: { value: 60 },
    uCamera: { value: new Vector3() },
    uShoreRadius: { value: 10 },
    uTime: { value: 0 }
  };
  const waterMaterial = kit.track(new ShaderMaterial({ uniforms, vertexShader: WATER_VERTEX, fragmentShader: WATER_FRAGMENT }));
  const waterGeometry = kit.track(new PlaneGeometry(260, 150).rotateX(-Math.PI / 2));
  const water = new Mesh(waterGeometry, waterMaterial);
  water.name = "outdoor-water";
  water.position.set(0, WATER_Y, 75);
  // 画在地面之后：地形低于水面的地方才露出来，岸线不用另算
  water.renderOrder = -9;
  water.frustumCulled = false;
  kit.addFixed(water);
  kit.setAnimated();

  kit.onPreset((sky) => {
    const night = smoothstep(8, -2, sky.elevationDeg);
    const zenith = new Color(sky.zenith);
    const horizon = new Color(sky.horizon);
    uniforms.uSky.value.copy(horizon).lerp(zenith, 0.35);
    uniforms.uDeep.value.copy(zenith).lerp(DEEP_TINT, 0.55).multiplyScalar(1 - 0.62 * night);
    uniforms.uShallow.value.copy(horizon).lerp(SHALLOW_TINT, 0.55).multiplyScalar(1 - 0.6 * night);
    if (snowy(sky)) {
      uniforms.uDeep.value.lerp(SNOW_TINT, 0.5);
      uniforms.uShallow.value.lerp(SNOW_TINT, 0.5);
    }
    const azimuth = (sky.azimuthDeg * Math.PI) / 180;
    const elevation = (sky.elevationDeg * Math.PI) / 180;
    uniforms.uSunDir.value.set(
      Math.sin(azimuth) * Math.cos(elevation),
      Math.sin(elevation),
      -Math.cos(azimuth) * Math.cos(elevation)
    );
    uniforms.uSunColor.value.set(sky.sunColor);
    uniforms.uSunStrength.value = sky.sunDisc;
    leaf.emissive.setScalar(snowy(sky) ? 0.26 : 0);
    hillMaterial.emissive.setScalar(snowy(sky) ? 0.16 : 0);
  });
  kit.onFrame((camera, fog, time) => {
    uniforms.uCamera.value.copy(camera.position);
    uniforms.uFogColor.value.copy(fog.color);
    uniforms.uFogNear.value = fog.near;
    uniforms.uFogFar.value = fog.far;
    uniforms.uTime.value = time;
  });
  kit.onPlan((plan) => {
    // 每次重摆都从同一个种子开始：楼板重建之后楼群不会换位置
    const random = seededRandom(67);
    kit.props.clear();
    uniforms.uShoreRadius.value = plan.flatRadius + 0.24;
    // 芦苇长在岸线上
    const reeds: Placement[] = [];
    for (let i = 0; i < 90; i++) {
      const angle = 0.15 + random() * (Math.PI - 0.3);
      const radius = plan.flatRadius - 0.8 + random() * 0.9;
      const s = 0.7 + random() * 0.6;
      reeds.push({
        x: Math.cos(angle) * radius,
        y: GROUND_Y - 0.05,
        z: Math.sin(angle) * radius,
        rotY: random() * Math.PI,
        size: [s, s, s],
        color: pick(random, REED_TINTS)
      });
    }
    kit.props.add("outdoor-reeds", [{ geometry: reedGeometry, material: reedMaterial }], reeds);
    // 栈桥：甲板 + 六根木桩拼成一个，从岸边伸进水里
    const pierLength = 6.6;
    const pier = new Mesh(kit.track(mergeGeometries([
      new BoxGeometry(1.8, 0.12, pierLength).translate(0, -0.06, 0),
      ...[-2.8, 0, 2.8].flatMap((z) => [
        new CylinderGeometry(0.08, 0.08, 1.6, 6).translate(-0.75, -0.86, z),
        new CylinderGeometry(0.08, 0.08, 1.6, 6).translate(0.75, -0.86, z)
      ])
    ])), wood);
    pier.name = "outdoor-pier";
    pier.position.set(plan.halfWidth * 0.3, 0.02, plan.flatRadius + 0.1);
    kit.props.group.add(pier);
    // 陆地那一侧（−Z）才有树
    const land = (x: number, z: number): boolean => z < -(plan.halfDepth + 1.5);
    addTrees(kit, broad, bark, leaf, [
      ...flatPoints(plan, random, 8, 3.2, plan.flatRadius - 3.6, land).map((point) =>
        treePlacement(point.x, point.z, undefined, random, 0.6, 0.85, 6.2, BROADLEAF_TINTS)
      ),
      ...ringPoints(plan, random, 20, 0.05, 0.5, Math.PI + 0.25, Math.PI * 2 - 0.25).map((point) =>
        treePlacement(point.x, point.z, groundHeightAt(point.r, plan.flatRadius) - 0.1, random, 0.8, 1.1, 6.2, BROADLEAF_TINTS)
      )
    ]);
    const hills: Placement[] = ringPoints(plan, random, 5, 0.8, 0.94, 0.35, Math.PI - 0.35).map((point): Placement => {
      const radius = 14 + random() * 6;
      return {
        x: point.x,
        y: groundHeightAt(point.r + radius * 0.5, plan.flatRadius) - 2,
        z: point.z,
        rotY: random() * Math.PI,
        size: [radius, 12 + random() * 8, radius * 0.85],
        color: pick(random, HILL_TINTS)
      };
    });
    kit.props.add("outdoor-hills", [{ geometry: hillGeometry, material: hillMaterial }], hills);
  });
}

// ───────────── 对外 ─────────────

export type OutdoorStyle = {
  readonly setting: OutdoorSetting;
  readonly groundMaterial: MeshLambertMaterial;
  readonly props: Group;
  readonly animated: boolean;
  applyPreset(sky: SkyPreset, night: boolean): void;
  setPlan(halfWidth: number, halfDepth: number, flatRadius: number): void;
  frame(camera: PerspectiveCamera, fog: FogState, time: number): void;
  dispose(): void;
};

const BUILDERS: Record<OutdoorSetting, (kit: StyleKit) => void> = {
  garden: () => undefined,
  residential: buildResidential,
  city: buildCity,
  village: buildVillage,
  forest: buildForest,
  waterside: buildWaterside
};

export function createOutdoorStyle(setting: OutdoorSetting, noise: Texture): OutdoorStyle {
  const resources: Array<BufferGeometry | Material> = [];
  const presetListeners: Array<(sky: SkyPreset, night: boolean) => void> = [];
  const planListeners: Array<(plan: Plan) => void> = [];
  const frameListeners: Array<(camera: PerspectiveCamera, fog: FogState, time: number) => void> = [];
  let animated = false;
  const props = new Props();
  const kit: StyleKit = {
    props,
    track: (resource) => {
      resources.push(resource);
      return resource;
    },
    onPreset: (listener) => presetListeners.push(listener),
    onPlan: (listener) => planListeners.push(listener),
    onFrame: (listener) => frameListeners.push(listener),
    addFixed: (mesh) => props.addFixed(mesh),
    setAnimated: () => {
      animated = true;
    }
  };
  const uniforms: TerrainUniforms = {
    uGrass: { value: new Color("#5F8C49") },
    uSoil: { value: new Color("#7B6549") },
    uPaving: { value: new Color("#B8B4AA") },
    uSlabHalf: { value: new Vector2(6.5, 5.2) },
    uOcclusion: { value: 0.5 },
    uFlatRadius: { value: 9 }
  };
  const groundMaterial = buildGroundMaterial(setting, noise, uniforms);
  BUILDERS[setting](kit);
  return {
    setting,
    groundMaterial,
    props: props.group,
    get animated() {
      return animated;
    },
    applyPreset(sky, night) {
      uniforms.uGrass.value.set(sky.ground.grass);
      uniforms.uSoil.value.set(sky.ground.soil);
      uniforms.uPaving.value.set(sky.ground.paving);
      for (const listener of presetListeners) listener(sky, night);
    },
    setPlan(halfWidth, halfDepth, flatRadius) {
      const plan = { halfWidth, halfDepth, flatRadius };
      uniforms.uSlabHalf.value.set(halfWidth, halfDepth);
      uniforms.uFlatRadius.value = flatRadius;
      for (const listener of planListeners) listener(plan);
      props.refresh();
    },
    frame(camera, fog, time) {
      props.frame(camera);
      for (const listener of frameListeners) listener(camera, fog, time);
    },
    dispose() {
      props.clear();
      for (const resource of resources) resource.dispose();
      groundMaterial.dispose();
    }
  };
}
