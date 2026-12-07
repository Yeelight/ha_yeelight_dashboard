import type {
  FloorplanFurnitureGeometry,
  FloorplanGeometryLayer,
  FloorplanPoint,
  FloorplanRoomGeometry
} from "./types";
import { edgeSegmentAt } from "./geometry";

/**
 * 3D 预览（轴测投影）纯函数层。
 * 一份 2D 米制数据（FloorplanDocument 经 buildFloorplanGeometry 吸附后的 layer），
 * 3D 只是渲染视图：绕 z 轴 yaw 旋转 + 固定俯角等轴测投影 + 画法排序（painter's algorithm）。
 * 无依赖、无状态，编辑器与渲染卡共用。
 */

/** 默认俯角 30°（可由滑杆实时调节）。 */
export const DEFAULT_PITCH_DEG = 30;

/** 墙高（米）：与楼层几何无关的展示常量。 */
export const WALL_HEIGHT_M = 2.6;

/**
 * 轴测图的墙高（娃娃屋剖切高度）。
 *
 * 用真实层高 2.6m 画墙，斜视时墙会占据画布的大半，
 * 地板和家具被压到角落，整张图就只剩几个灰盒子。
 * 剖切到 1.15m（比最高的家具 0.9m 高一点），
 * 观感是"墙被拦腰切开"，室内一览无余。
 */
export const CUT_WALL_HEIGHT_M = 1.15;

/** 家具挤出高度（米），按类型给出展示高度。 */
export const FURNITURE_HEIGHT_M: Record<string, number> = {
  bed: 0.55,
  sofa: 0.8,
  table: 0.75,
  tv: 0.5,
  cabinet: 0.9,
  plant: 0.6,
  other: 0.5
};

export type IsoPoint = { sx: number; sy: number };

/** 3D 里的一条线段（门窗示意），两端点已投影。 */
export type IsoLine = { a: IsoPoint; b: IsoPoint };

/** buildIsoScene 输出：渲染卡与编辑器共用的纯数据场景。 */
export type IsoScene = {
  faces: IsoFace[];
  doorLines: IsoLine[];
  windowLines: IsoLine[];
  labels: Array<{ text: string; at: IsoPoint }>;
};

export type IsoFace = {
  kind: "ground" | "wall" | "top" | "side";
  roomId: string;
  name: string | null;
  points: IsoPoint[];
  /** 画法排序深度：投影 sy 均值，越小越远、越先画 */
  depth: number;
  /**
   * 明暗档位 0-1：1 = 正对观察者的近墙（受光），0 = 背向的远墙（背光），
   * 中间值用于相邻房间之间的隔墙。渲染层用它做 fill-opacity，让体块有立体层次。
   */
  tone: number;
};

/** 保留 7 位小数消除浮点尾差（与渲染层 r7 同口径）。 */
function r7(value: number): number {
  return Math.round(value * 1e7) / 1e7;
}

/**
 * 轴测投影（旋转-倾斜模型）：世界坐标 (x,y) 米 + 高度 z 米。
 * 1. 绕 z 轴旋转 yawDeg；2. 绕屏幕水平轴按俯角 pitchDeg 倾斜。
 * sx = rx；sy = ry·sin(pitch) − z·cos(pitch)。
 * pitch=90 退化为正俯视平面图，pitch=0 退化为纯立面；屏幕 sy 向下与 2D 一致。
 */
export function isoYawProject(point: [number, number], z: number, yawDeg: number, pitchDeg: number = DEFAULT_PITCH_DEG): IsoPoint {
  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = (pitchDeg * Math.PI) / 180;
  const rx = point[0] * Math.cos(yaw) - point[1] * Math.sin(yaw);
  const ry = point[0] * Math.sin(yaw) + point[1] * Math.cos(yaw);
  return { sx: r7(rx), sy: r7(ry * Math.sin(pitch) - z * Math.cos(pitch)) };
}

/** 单个面，按深度升序绘制（远处先画）实现遮挡。 */
export function sortFaces(faces: IsoFace[]): IsoFace[] {
  return [...faces].sort((a, b) => a.depth - b.depth);
}

function face(kind: IsoFace["kind"], roomId: string, name: string | null, pts: IsoPoint[], tone = 1): IsoFace {
  const depth = r7(pts.reduce((sum, p) => sum + p.sy, 0) / pts.length);
  return { kind, roomId, name, points: pts, depth, tone: r7(tone) };
}

/**
 * 某条边的外法向（单位向量）：取垂直于边的两个候选方向里背离 (cx, cy) 的那个，
 * 不依赖多边形绘制顺序（顺/逆时针都能得到正确方向）。
 */
function outwardNormalAt(
  a: FloorplanPoint,
  b: FloorplanPoint,
  cx: number,
  cy: number
): [number, number] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len === 0) return [0, 0];
  let nx = dy / len;
  let ny = -dx / len;
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  // 与「指向中心」同向说明拿到的是内法向，翻过来
  if (nx * (cx - mx) + ny * (cy - my) > 0) {
    nx = -nx;
    ny = -ny;
  }
  return [r7(nx), r7(ny)];
}

/** 房间某条边的外法向。 */
function outwardNormal(a: FloorplanPoint, b: FloorplanPoint, room: FloorplanRoomGeometry): [number, number] {
  return outwardNormalAt(a, b, (room.bounds.minX + room.bounds.maxX) / 2, (room.bounds.minY + room.bounds.maxY) / 2);
}

/**
 * 墙面相对观察者的朝向档位：绕 z 轴旋转后外法向的「近端分量」。
 * 返回值 1 = 完全背向观察者（远墙，可视内表面，画实）；0 = 正对观察者（近墙，会挡住室内，画虚）。
 * 这是 3D 户型「娃娃屋剖切」观感的核心：近墙弱化才看得见房间里。
 */
export function wallTone(normal: [number, number], yawDeg: number): number {
  const yaw = (yawDeg * Math.PI) / 180;
  const facing = normal[0] * Math.sin(yaw) + normal[1] * Math.cos(yaw);
  return r7((1 - Math.min(Math.max(facing, -1), 1)) / 2);
}

/**
 * 房间挤出：1 个地面面 + 每条边 1 面墙（高 WALL_HEIGHT_M 由调用方传）。
 * points 已投影，直接可画 polygon。
 */
export function roomFaces(
  room: FloorplanRoomGeometry,
  wallHeightM: number,
  yawDeg: number,
  pitchDeg: number = DEFAULT_PITCH_DEG
): IsoFace[] {
  const faces: IsoFace[] = [];
  const poly = room.polygon;
  faces.push(
    face(
      "ground",
      room.roomId,
      room.name,
      poly.map((p) => isoYawProject(p, 0, yawDeg, pitchDeg))
    )
  );
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    faces.push(
      face(
        "wall",
        room.roomId,
        room.name,
        [
          isoYawProject(a, 0, yawDeg, pitchDeg),
          isoYawProject(b, 0, yawDeg, pitchDeg),
          isoYawProject(b, wallHeightM, yawDeg, pitchDeg),
          isoYawProject(a, wallHeightM, yawDeg, pitchDeg)
        ],
        // 朝向档位让近墙变虚、远墙变实，形成娃娃屋剖切观感
        wallTone(outwardNormal(a, b, room), yawDeg)
      )
    );
  }
  return faces;
}

/**
 * 家具挤出：4 侧面 + 1 顶面（无 size 时默认 0.8×0.8）。
 * rotation 为顺时针角度（v1 契约），与 2D 渲染同口径：先绕家具中心旋转矩形，再整体投影。
 */
export function furnitureFaces(item: FloorplanFurnitureGeometry, yawDeg: number, pitchDeg: number = DEFAULT_PITCH_DEG): IsoFace[] {
  const size = item.size || [0.8, 0.8];
  const height = FURNITURE_HEIGHT_M[item.type] ?? FURNITURE_HEIGHT_M.other;
  const rot = (-item.rotation * Math.PI) / 180;
  const [w, d] = size;
  const corners: [number, number][] = [
    [item.at[0] - w / 2, item.at[1] - d / 2],
    [item.at[0] + w / 2, item.at[1] - d / 2],
    [item.at[0] + w / 2, item.at[1] + d / 2],
    [item.at[0] - w / 2, item.at[1] + d / 2]
  ].map(([x, y]) => {
    const dx = x - item.at[0];
    const dy = y - item.at[1];
    return [item.at[0] + dx * Math.cos(rot) - dy * Math.sin(rot), item.at[1] + dx * Math.sin(rot) + dy * Math.cos(rot)] as [
      number,
      number
    ];
  });
  const faces: IsoFace[] = [];
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i];
    const b = corners[(i + 1) % corners.length];
    faces.push(
      face(
        "side",
        item.id,
        null,
        [
          isoYawProject(a, 0, yawDeg, pitchDeg),
          isoYawProject(b, 0, yawDeg, pitchDeg),
          isoYawProject(b, height, yawDeg, pitchDeg),
          isoYawProject(a, height, yawDeg, pitchDeg)
        ],
        // 家具是实心体块：朝向观察者的近面亮，背面暗，体块才不会糊成一片
        1 - wallTone(outwardNormalAt(a, b, item.at[0], item.at[1]), yawDeg)
      )
    );
  }
  faces.push(
    face(
      "top",
      item.id,
      null,
      corners.map((c) => isoYawProject(c, height, yawDeg, pitchDeg))
    )
  );
  return faces;
}

/**
 * 整层 3D 场景（纯数据，渲染卡与编辑器共用）：
 * faces 已按深度排序；门窗取吸附成功的做示意线（门=洞口两竖线+顶梁线，窗=sill 高度线段）；
 * 房间名标签放地面中心。无房间层返回 null。
 */
export function buildIsoScene(
  layer: FloorplanGeometryLayer,
  yawDeg: number,
  pitchDeg: number
): IsoScene | null {
  if (layer.rooms.length === 0) return null;
  const faces: IsoFace[] = [];
  for (const room of layer.rooms) faces.push(...roomFaces(room, CUT_WALL_HEIGHT_M, yawDeg, pitchDeg));
  for (const item of layer.furniture) faces.push(...furnitureFaces(item, yawDeg, pitchDeg));
  const doorLines: IsoLine[] = [];
  const windowLines: IsoLine[] = [];
  for (const door of layer.doors) {
    const room = layer.rooms.find((candidate) => candidate.roomId === door.roomId);
    if (!room || door.edgeIndex === null || door.offsetRatio === null) continue;
    const seg = edgeSegmentAt(room, door.edgeIndex, door.offsetRatio, door.width);
    const a0 = isoYawProject([seg.x1, seg.y1], 0, yawDeg, pitchDeg);
    const b0 = isoYawProject([seg.x2, seg.y2], 0, yawDeg, pitchDeg);
    const a1 = isoYawProject([seg.x1, seg.y1], CUT_WALL_HEIGHT_M, yawDeg, pitchDeg);
    const b1 = isoYawProject([seg.x2, seg.y2], CUT_WALL_HEIGHT_M, yawDeg, pitchDeg);
    doorLines.push({ a: a0, b: a1 }, { a: b0, b: b1 }, { a: a1, b: b1 });
  }
  for (const win of layer.windows) {
    const room = layer.rooms.find((candidate) => candidate.roomId === win.roomId);
    if (!room || win.edgeIndex === null || win.offsetRatio === null) continue;
    const seg = edgeSegmentAt(room, win.edgeIndex, win.offsetRatio, win.width);
    const sill = win.sill ?? 1;
    windowLines.push({
      a: isoYawProject([seg.x1, seg.y1], sill, yawDeg, pitchDeg),
      b: isoYawProject([seg.x2, seg.y2], sill, yawDeg, pitchDeg)
    });
  }
  const labels = layer.rooms
    .filter((room) => room.name)
    .map((room) => ({
      text: room.name as string,
      at: isoYawProject([(room.bounds.minX + room.bounds.maxX) / 2, (room.bounds.minY + room.bounds.maxY) / 2], 0, yawDeg, pitchDeg)
    }));
  return { faces: sortFaces(faces), doorLines, windowLines, labels };
}

/** 场景包围盒（含门窗线点），四周加 pad 米。 */
export function isoSceneViewBox(scene: IsoScene, pad: number = 0.5): { minX: number; minY: number; width: number; height: number } {
  const pts = [...scene.faces.flatMap((f) => f.points), ...scene.doorLines.flatMap((l) => [l.a, l.b]), ...scene.windowLines.flatMap((l) => [l.a, l.b])];
  const minX = Math.min(...pts.map((p) => p.sx)) - pad;
  const minY = Math.min(...pts.map((p) => p.sy)) - pad;
  return {
    minX,
    minY,
    width: Math.max(...pts.map((p) => p.sx)) + pad - minX,
    height: Math.max(...pts.map((p) => p.sy)) + pad - minY
  };
}
/** ---------- 视角预设与持久化 ---------- */

/** 滑杆量程与预设值集中定义（渲染卡与编辑器共用）。 */
export const ISO_PRESET = {
  minPitch: 5,
  maxPitch: 90,
  /** 经典等轴测 = yaw 45° + pitch arctan(1/√2) ≈ 35.26° */
  yaw: 45,
  pitch: 35.3
};

export type IsoViewPreset = "iso" | "top" | "elevation";

/**
 * 立体视图"整层入画"时，取景盒占画面半宽/半高的比例。
 *
 * 取景盒 = 房间外接盒 + 墙厚与户外余量。留 12% 给四角：墙体、窗台、立在墙边的家具
 * 都比房间轮廓多出一圈，贴着 94% 取景时它们正好压在画布边缘上，读作"户型被裁掉了"。
 * 平移上限（clampPan3d）按同一个数算，两处必须一致。
 */
export const CAMERA_FIT_SPAN = 0.88;

/**
 * 预设切换：等轴测固定 yaw+pitch；正俯视/立面只改 pitch、保留当前 yaw。
 * 返回值会 clamp 进滑杆量程。
 */
export function applyViewPreset(
  preset: IsoViewPreset,
  currentYaw: number,
  currentPitch: number
): { yaw: number; pitch: number } {
  const clamp = (v: number) => Math.min(Math.max(v, ISO_PRESET.minPitch), ISO_PRESET.maxPitch);
  const yaw = ((Math.round(currentYaw) % 360) + 360) % 360;
  switch (preset) {
    case "iso":
      return { yaw: ISO_PRESET.yaw, pitch: clamp(ISO_PRESET.pitch) };
    case "top":
      return { yaw, pitch: ISO_PRESET.maxPitch };
    case "elevation":
      return { yaw, pitch: ISO_PRESET.minPitch };
  }
}

/**
 * 当前视角落在哪个预设上：俯仰到顶是正俯视、到底是立面，角度回到等轴测的 45° / 35° 是等轴测。
 * 用来标出选中的预设按钮；用户手动拖过之后多半哪个都不属于，返回 null（三个按钮都不亮）。
 */
export function matchedViewPreset(yaw: number, pitch: number): IsoViewPreset | null {
  if (pitch >= ISO_PRESET.maxPitch) return "top";
  if (pitch <= ISO_PRESET.minPitch) return "elevation";
  const normalized = ((Math.round(yaw) % 360) + 360) % 360;
  if (normalized === ISO_PRESET.yaw && Math.abs(pitch - ISO_PRESET.pitch) < 0.5) return "iso";
  return null;
}

export const VIEW_STORAGE_KEY = "lucore-floorplan-view-v1";

/** 读取持久化视角（localStorage 与 AI 配置同源共享），缺失/损坏/越界按 null/截断处理。 */
export function loadIsoViewConfig(): { yaw: number; pitch: number } | null {
  try {
    const raw = localStorage.getItem(VIEW_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const yaw = (parsed as { yaw?: unknown }).yaw;
    const pitch = (parsed as { pitch?: unknown }).pitch;
    if (typeof yaw !== "number" || typeof pitch !== "number" || !Number.isFinite(yaw) || !Number.isFinite(pitch)) {
      return null;
    }
    return {
      yaw: ((Math.round(yaw) % 360) + 360) % 360,
      pitch: Math.min(Math.max(pitch, ISO_PRESET.minPitch), ISO_PRESET.maxPitch)
    };
  } catch (_error) {
    return null;
  }
}

const NEAR_WALLS_STORAGE_KEY = "lucore.floorplan.near-walls.v1";

/** 「面向我的墙变矮」是看图习惯而不是户型配置：存在这台浏览器里，默认关（整墙、门窗都在）。 */
export function loadNearWallsPref(): boolean {
  try {
    return localStorage.getItem(NEAR_WALLS_STORAGE_KEY) === "1";
  } catch (_error) {
    return false;
  }
}

export function saveNearWallsPref(lowered: boolean): void {
  try {
    localStorage.setItem(NEAR_WALLS_STORAGE_KEY, lowered ? "1" : "0");
  } catch (_error) {
    // 隐私模式/配额异常时静默放弃持久化，本次会话内仍然生效
  }
}

export function saveIsoViewConfig(config: { yaw: number; pitch: number }): void {
  const yaw = ((Math.round(config.yaw) % 360) + 360) % 360;
  const pitch = Math.min(Math.max(config.pitch, ISO_PRESET.minPitch), ISO_PRESET.maxPitch);
  try {
    localStorage.setItem(VIEW_STORAGE_KEY, JSON.stringify({ yaw, pitch }));
  } catch (_error) {
    // 隐私模式/配额异常时静默放弃持久化，视角仍本次会话可用
  }
}
