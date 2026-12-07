import type { AreaRegistryEntry } from "../../types";
import type {
  FloorplanDocFloor,
  FloorplanDocument,
  FloorplanDoorGeometry,
  FloorplanFurnitureGeometry,
  FloorplanGeometryLayer,
  FloorplanPoint,
  FloorplanRoomGeometry,
  FloorplanWindowGeometry
} from "./types";
import { CEILING_HEIGHT_DEFAULT_M } from "./appearance";
import { resolveWallThickness } from "./geometry";
import { asFinite } from "./parse";
import { furnitureCategory, isLightKey, lightCategory } from "./catalog";

/** 门窗吸附到墙段的容差（米）：超过这个距离视为「没贴到墙上」。 */
export const SNAP_TOLERANCE_M = 0.3;

/**
 * 户型文档 → 按层的几何模型：房间多边形与 bounds、门窗吸附到墙、家具透传。
 *
 * 吸附只在这里做一次，渲染卡与编辑器都消费同一份结果，
 * 「编辑时看到的门位置」与「仪表盘画出来的门」因此永远一致。
 */

/** 点到线段最近距离与参数位置 t */
function pointToSegment(p: FloorplanPoint, a: FloorplanPoint, b: FloorplanPoint): { dist: number; t: number } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.min(Math.max(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSq, 0), 1);
  const cx = a[0] + t * dx;
  const cy = a[1] + t * dy;
  return { dist: Math.hypot(p[0] - cx, p[1] - cy), t };
}

type WallCandidate = { roomId: string; edgeIndex: number; dist: number; t: number };

function snapToWall(
  at: FloorplanPoint,
  rooms: FloorplanRoomGeometry[]
): { roomId: string; edgeIndex: number; offsetRatio: number } | null {
  let best: WallCandidate | null = null;
  for (const room of rooms) {
    const { polygon } = room;
    for (let edgeIndex = 0; edgeIndex < polygon.length; edgeIndex++) {
      const a = polygon[edgeIndex];
      const b = polygon[(edgeIndex + 1) % polygon.length];
      const { dist, t } = pointToSegment(at, a, b);
      if (dist > SNAP_TOLERANCE_M) continue;
      if (!best || dist < best.dist) best = { roomId: room.roomId, edgeIndex, dist, t };
    }
  }
  return best ? { roomId: best.roomId, edgeIndex: best.edgeIndex, offsetRatio: best.t } : null;
}

/** 吸附结果：投影到墙上的点 + 归属房间 / 边序号 / 边内比例。 */
export type WallSnap = {
  point: FloorplanPoint;
  roomId: string;
  edgeIndex: number;
  offsetRatio: number;
  dist: number;
};

/**
 * 把任意点吸附到最近的墙面上（投影夹在边两端之间）。
 *
 * 与 `snapToWall` 的区别：那个只要"归属信息"（给几何层用），这个要"投影后的坐标"——
 * 放门窗时把鼠标位置换成墙上的点，落件才不会离墙飘着。
 */
export function snapPointToWall(
  at: FloorplanPoint,
  rooms: FloorplanRoomGeometry[],
  tolerance = SNAP_TOLERANCE_M
): WallSnap | null {
  let best: WallSnap | null = null;
  for (const room of rooms) {
    const { polygon } = room;
    for (let edgeIndex = 0; edgeIndex < polygon.length; edgeIndex++) {
      const a = polygon[edgeIndex];
      const b = polygon[(edgeIndex + 1) % polygon.length];
      const { dist, t } = pointToSegment(at, a, b);
      if (dist > tolerance) continue;
      if (best && dist >= best.dist) continue;
      best = {
        point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
        roomId: room.roomId,
        edgeIndex,
        offsetRatio: t,
        dist
      };
    }
  }
  return best;
}

function matchHaFloor(
  floor: FloorplanDocFloor,
  haFloors: Array<Record<string, unknown>>
): { id: string | null; name: string | null } {
  const floorIdOf = (candidate: Record<string, unknown>): string | null =>
    typeof candidate.floor_id === "string" && candidate.floor_id.length > 0 ? candidate.floor_id : null;
  const levelOf = (candidate: Record<string, unknown>): number | null =>
    asFinite(candidate.level) ? candidate.level : null;

  const byId = haFloors.find((candidate) => floorIdOf(candidate) === floor.id);
  if (byId) return { id: floor.id, name: typeof byId.name === "string" ? byId.name : null };
  if (floor.level !== undefined) {
    const byLevel = haFloors.find((candidate) => levelOf(candidate) === floor.level);
    if (byLevel) {
      const id = floorIdOf(byLevel);
      return { id, name: typeof byLevel.name === "string" ? byLevel.name : null };
    }
  }
  return { id: null, name: null };
}

/**
 * 家具尺寸缺省值：优先取灯具目录（灯具的尺寸和家具不一样），
 * 其次取家具目录，都没有就按 0.8×0.8 兜底。
 */
function defaultSizeFor(type: string, lightKind: string | null): [number, number] {
  const light = lightCategory(lightKind ?? type);
  if (light) return light.size;
  return furnitureCategory(type).size;
}

/**
 * 把 户型文档折成按层的几何模型：房间多边形/bounds、门窗墙吸附、家具透传。
 * 楼层按 id → HA floor_id 优先、level 兜底匹配；都不匹配 haFloorId=null（纯几何层不丢弃）。
 */
export function buildFloorplanGeometry(
  doc: FloorplanDocument | null,
  areas: AreaRegistryEntry[],
  haFloors: Array<Record<string, unknown>>
): FloorplanGeometryLayer[] {
  if (!doc) return [];
  const areaIds = new Set(areas.map((area) => area.area_id));

  return doc.floors.map((floor) => {
    const ha = matchHaFloor(floor, haFloors);
    const rooms: FloorplanRoomGeometry[] = floor.rooms.map((room) => {
      const xs = room.points.map((p) => p[0]);
      const ys = room.points.map((p) => p[1]);
      return {
        roomId: room.id,
        name: room.name ?? null,
        areaId: room.area !== undefined && areaIds.has(room.area) ? room.area : null,
        outdoor: room.outdoor === true,
        labelScale: room.labelScale ?? null,
        floor: room.floor ?? null,
        wall: room.wall ?? null,
        polygon: room.points,
        bounds: { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) }
      };
    });
    const doors: FloorplanDoorGeometry[] = (floor.doors ?? []).map((door) => ({
      id: door.id ?? `door-${door.at[0]}-${door.at[1]}`,
      at: door.at,
      width: door.width,
      name: door.name ?? null,
      labelScale: door.labelScale ?? null,
      entityId: door.entity ?? null,
      kind: door.kind ?? "single",
      hinge: door.hinge ?? "start",
      swing: door.swing ?? "in",
      height: door.height ?? null,
      // 开启状态缺省关闭：门扇半开会占地面、挡住门后的家具，想要开启线效果的用户自己打开
      state: door.state ?? "closed",
      // 推拉门缺省玻璃（住宅里最常见的室内推拉门），其余缺省木质
      material: door.material ?? (door.kind === "sliding" ? "glass" : "wood"),
      color: door.color ?? null,
      ...(snapToWall(door.at, rooms) ?? { roomId: null, edgeIndex: null, offsetRatio: null })
    }));
    const windows: FloorplanWindowGeometry[] = (floor.windows ?? []).map((win) => ({
      id: win.id ?? `window-${win.at[0]}-${win.at[1]}`,
      at: win.at,
      width: win.width,
      name: win.name ?? null,
      labelScale: win.labelScale ?? null,
      entityId: win.entity ?? null,
      kind: win.kind ?? "fixed",
      height: win.height ?? null,
      sill: win.sill ?? null,
      material: win.material ?? "paint",
      color: win.color ?? null,
      ...(snapToWall(win.at, rooms) ?? { roomId: null, edgeIndex: null, offsetRatio: null })
    }));
    const furniture: FloorplanFurnitureGeometry[] = (floor.furniture ?? []).map((item) => ({
      id: item.id ?? `furniture-${item.at[0]}-${item.at[1]}`,
      type: item.type,
      name: item.name ?? null,
      at: item.at,
      rotation: item.rotation ?? 0,
      // 尺寸缺省时用目录里的默认值：没有默认尺寸的话 3D 里就没法建模，
      // 用户放了个沙发不填尺寸，整件家具直接消失，比尺寸不准更糟。
      size: item.size ?? defaultSizeFor(item.type, item.light ?? (isLightKey(item.type) ? item.type : null)),
      entityId: item.entity ?? null,
      // 灯具子类型：显式写了 light 就用它，否则看 type 本身是不是灯具键
      lightKind: item.light ?? (isLightKey(item.type) ? item.type : null),
      mountHeight: item.mountHeight ?? null,
      // 高度覆盖：文档里没写就是 null（= 跟随类型默认），渲染层各自决定默认值
      baseHeightM: item.baseHeightM ?? null,
      heightM: item.heightM ?? null,
      labelScale: item.labelScale ?? null,
      style: item.style ?? null
    }));
    return {
      docFloorId: floor.id,
      haFloorId: ha.id,
      haFloorName: ha.name,
      ceilingHeight: floor.ceilingHeight ?? CEILING_HEIGHT_DEFAULT_M,
      wallThickness: resolveWallThickness(doc?.wallThickness),
      rooms,
      doors,
      windows,
      furniture
    };
  });
}

