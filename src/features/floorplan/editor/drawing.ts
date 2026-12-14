/**
 * 户型编辑器核心纯函数：文档操作与几何换算。
 *
 * 所有操作均不可变（返回新文档，源文档不动），方便撤销栈与测试断言。
 * 门窗的吸附不在编辑层做——文档只存世界坐标锚点 `at`，吸附由渲染管线
 * （buildFloorplanGeometry）统一完成，编辑器画布直接消费同一吸附结果，
 * 保证「编辑器看到的墙」与「渲染卡看到的墙」永远一致。
 */

import { FloorplanDocDoor, FloorplanDocFloor, FloorplanDocFurniture, FloorplanDocument, FloorplanDocRoom, FloorplanDocWindow, FloorplanPoint } from "../../../domain/floorplan/types";
import { FURNITURE_CATALOG, fixtureFootprint, isLightKey } from "../../../domain/floorplan/catalog";
import { SNAP_TOLERANCE_M } from "../../../domain/floorplan/layer";
import { localizeLanguage } from "../../../shared/i18n/index";
import { clampFurnitureBaseHeight, clampFurnitureHeight } from "../../../domain/floorplan/parse";
import { resolveWallThickness, WALL_THICKNESS_M } from "../../../domain/floorplan/geometry";
import {
  CEILING_HEIGHT_DEFAULT_M,
  CEILING_HEIGHT_MAX_M,
  CEILING_HEIGHT_MIN_M,
  type DoorState,
  type FurnitureStyle,
  type OpeningMaterial,
  type RoomFloorStyle,
  type RoomWallStyle,
  parseDoorState,
  parseFurnitureStyle,
  parseHexColor,
  parseOpeningMaterial,
  parseRoomFloorStyle,
  parseRoomWallStyle,
  parseWindowFrameMaterial
} from "../../../domain/floorplan/appearance";

const r3 = (n: number): number => Math.round(n * 1000) / 1000;

export const DEFAULT_DOOR_WIDTH_M = 0.9;
export const DEFAULT_WINDOW_WIDTH_M = 1.2;
export const DEFAULT_WINDOW_HEIGHT_M = 1.4;
export const DEFAULT_WINDOW_SILL_M = 0.9;

/** 新建空白文档（v1 / 米）。 */
export function emptyDocument(): FloorplanDocument {
  return { version: 1, unit: "m", floors: [] };
}

/** 按 prefix 生成层内唯一 id：r-1、r-2…跳过已占用编号。 */
export function nextId(prefix: string, existingIds: string[]): string {
  const used = new Set(existingIds);
  let n = 1;
  while (used.has(`${prefix}-${n}`)) n += 1;
  return `${prefix}-${n}`;
}

/** 底图校准后的画布尺寸（米）；无底图返回 null。 */
export function viewBoxFromImage(image: { widthPx: number; heightPx: number; ppm: number } | null): {
  width: number;
  height: number;
} | null {
  if (!image || image.widthPx <= 0 || image.heightPx <= 0 || image.ppm <= 0) return null;
  return { width: image.widthPx / image.ppm, height: image.heightPx / image.ppm };
}

function cloneFloor(doc: FloorplanDocument, floorId: string): FloorplanDocFloor | null {
  const floor = doc.floors.find((candidate) => candidate.id === floorId);
  if (!floor) return null;
  return {
    ...floor,
    rooms: [...floor.rooms],
    doors: [...(floor.doors || [])],
    windows: [...(floor.windows || [])],
    furniture: [...(floor.furniture || [])]
  };
}

function withFloor(doc: FloorplanDocument, floor: FloorplanDocFloor): FloorplanDocument {
  return { ...doc, floors: doc.floors.map((candidate) => (candidate.id === floor.id ? floor : candidate)) };
}

export type CloseRoomError = { code: "too_few_points" | "floor_missing" };

/** 闭合绘制中的房间：≥3 点，id 层内唯一，可选名称与 area 关联。 */
export function closeRoom(
  doc: FloorplanDocument,
  floorId: string,
  points: FloorplanPoint[],
  name?: string,
  area?: string
): [FloorplanDocument, CloseRoomError?] {
  const floor = doc.floors.find((candidate) => candidate.id === floorId);
  if (!floor) return [doc, { code: "floor_missing" }];
  if (points.length < 3) return [doc, { code: "too_few_points" }];
  const room: FloorplanDocRoom = {
    id: nextId("r", floor.rooms.map((candidate) => candidate.id)),
    points: points.map((point) => [point[0], point[1]] as FloorplanPoint)
  };
  if (name) room.name = name;
  if (area) room.area = area;
  return [withFloor(doc, { ...cloneFloor(doc, floorId)!, rooms: [...floor.rooms, room] })];
}

/** 拖动房间某个顶点到新位置。 */
export function moveVertex(
  doc: FloorplanDocument,
  floorId: string,
  roomId: string,
  vertexIndex: number,
  point: FloorplanPoint
): [FloorplanDocument] {
  const floor = doc.floors.find((candidate) => candidate.id === floorId);
  if (!floor) return [doc];
  const rooms = floor.rooms.map((room) => {
    if (room.id !== roomId || vertexIndex < 0 || vertexIndex >= room.points.length) return room;
    const points = room.points.map((existing, index) =>
      index === vertexIndex ? ([point[0], point[1]] as FloorplanPoint) : existing
    );
    return { ...room, points };
  });
  return [withFloor(doc, { ...cloneFloor(doc, floorId)!, rooms })];
}

export type RoomPatch = { name?: string; area?: string; outdoor?: boolean };

/** 房名命中这些词就当户外区域；中英都收，避免英文系统里画 "Balcony" 要手动勾一次。 */
const OUTDOOR_NAME_PATTERN = /阳台|露台|天台|庭院|花园|院子|车库|门廊|檐廊|balcony|terrace|patio|garden|yard|garage|porch|deck/i;

export type LandingReport = { areaMatches: number; outdoorMarks: number };

/**
 * 识别 / 导入结果落地前的"顺手自动化"：房名与 HA 区域同名就关联、名字像户外就标记。
 * 只做精确匹配（模糊匹配 "主卧"↔"卧室" 在真实家庭里经常出错，错绑区域会让灯具统计全部跑偏）；
 * 只补空缺，不覆盖文档里已有的 area。
 */
export function autoLinkRooms(
  doc: FloorplanDocument,
  areas: Array<{ id: string; name: string }>,
  matchName: (name: string) => string | null
): [FloorplanDocument, LandingReport] {
  const report: LandingReport = { areaMatches: 0, outdoorMarks: 0 };
  const keyOf = (name: string) => name.trim().toLowerCase();
  const floors = doc.floors.map((floor) => ({
    ...floor,
    rooms: floor.rooms.map((room) => {
      const next: FloorplanDocRoom = { ...room };
      if (!next.area && next.name) {
        const own = areas.find((area) => keyOf(area.name) === keyOf(next.name!));
        const matched = own ? own.id : matchName(next.name!);
        if (matched && areas.some((area) => area.id === matched)) {
          next.area = matched;
          report.areaMatches += 1;
        }
      }
      if (!next.outdoor && next.name && OUTDOOR_NAME_PATTERN.test(next.name)) {
        next.outdoor = true;
        report.outdoorMarks += 1;
      }
      return next;
    })
  }));
  return [{ ...doc, floors }, report];
}

/** 改名与重关联 HA 区域。 */
export function assignRoom(
  doc: FloorplanDocument,
  floorId: string,
  roomId: string,
  patch: RoomPatch
): [FloorplanDocument] {
  const floor = doc.floors.find((candidate) => candidate.id === floorId);
  if (!floor) return [doc];
  const rooms = floor.rooms.map((room) => {
    if (room.id !== roomId) return room;
    const next: FloorplanDocRoom = { ...room };
    if (patch.name !== undefined) next.name = patch.name;
    if (patch.area !== undefined) next.area = patch.area;
    // 户外标记只在 true 时落盘：文档里不出现 outdoor 键就是室内，老文档不用迁移
    if (patch.outdoor === true) next.outdoor = true;
    else if (patch.outdoor === false) delete next.outdoor;
    return next;
  });
  return [withFloor(doc, { ...cloneFloor(doc, floorId)!, rooms })];
}

/** 删除房间（吸附在它墙上的门窗不连删，吸附失败自然失去渲染）。 */
export function deleteRoom(doc: FloorplanDocument, floorId: string, roomId: string): [FloorplanDocument] {
  const floor = doc.floors.find((candidate) => candidate.id === floorId);
  if (!floor) return [doc];
  return [withFloor(doc, { ...cloneFloor(doc, floorId)!, rooms: floor.rooms.filter((room) => room.id !== roomId) })];
}

/** 放一扇门（默认 0.9m 门洞）。 */
export function addDoor(doc: FloorplanDocument, floorId: string, at: FloorplanPoint, width = DEFAULT_DOOR_WIDTH_M): FloorplanDocument {
  const floor = doc.floors.find((candidate) => candidate.id === floorId);
  if (!floor) return doc;
  const door: FloorplanDocDoor = {
    id: nextId("d", (floor.doors || []).map((candidate) => candidate.id || "")),
    at: [at[0], at[1]],
    width
  };
  return withFloor(doc, { ...cloneFloor(doc, floorId)!, doors: [...(floor.doors || []), door] });
}

/** 放一扇窗（默认 1.2m 宽 / 1.4m 高 / 0.9m 窗台）。 */
export function addWindow(
  doc: FloorplanDocument,
  floorId: string,
  at: FloorplanPoint,
  width = DEFAULT_WINDOW_WIDTH_M
): FloorplanDocument {
  const floor = doc.floors.find((candidate) => candidate.id === floorId);
  if (!floor) return doc;
  const win: FloorplanDocWindow = {
    id: nextId("w", (floor.windows || []).map((candidate) => candidate.id || "")),
    at: [at[0], at[1]],
    width,
    height: DEFAULT_WINDOW_HEIGHT_M,
    sill: DEFAULT_WINDOW_SILL_M
  };
  return withFloor(doc, { ...cloneFloor(doc, floorId)!, windows: [...(floor.windows || []), win] });
}

export type FixtureKind = "door" | "window" | "furniture";

/** 移动门窗/家具锚点。目标不存在时原样返回。 */
export function moveFixture(
  doc: FloorplanDocument,
  floorId: string,
  kind: FixtureKind,
  id: string,
  at: FloorplanPoint
): [FloorplanDocument] {
  const floor = doc.floors.find((candidate) => candidate.id === floorId);
  if (!floor) return [doc];
  const next = cloneFloor(doc, floorId)!;
  if (kind === "door") {
    next.doors = (next.doors || []).map((item) => (item.id === id ? { ...item, at: [at[0], at[1]] as FloorplanPoint } : item));
  } else if (kind === "window") {
    next.windows = (next.windows || []).map((item) => (item.id === id ? { ...item, at: [at[0], at[1]] as FloorplanPoint } : item));
  } else {
    next.furniture = (next.furniture || []).map((item) => (item.id === id ? { ...item, at: [at[0], at[1]] as FloorplanPoint } : item));
  }
  return [withFloor(doc, next)];
}

/**
 * 拖门窗时让它"贴着墙滑"：把鼠标位置投影到最近的墙边（所有房间），并夹在墙的两端之间
 * （留出半个门宽，避免门被挤出墙角）。鼠标离墙超过 SNAP_TOLERANCE_M、或顺着墙的方向越过墙端
 * 超过半个门宽，都返回 null——调用方保持原位，门窗不会变成"离墙悬空"的孤件，
 * 也不会跳到共线的另一面墙上去。返回的点一定落在墙上，渲染管线的吸附必然命中。
 */
export function slideFixtureOnWall(
  doc: FloorplanDocument,
  floorId: string,
  kind: "door" | "window",
  id: string,
  at: FloorplanPoint
): FloorplanPoint | null {
  const floor = doc.floors.find((candidate) => candidate.id === floorId);
  if (!floor) return null;
  const item = kind === "door" ? floor.doors?.find((d) => d.id === id) : floor.windows?.find((w) => w.id === id);
  if (!item) return null;
  const width = item.width ?? (kind === "door" ? DEFAULT_DOOR_WIDTH_M : DEFAULT_WINDOW_WIDTH_M);
  let best: { point: FloorplanPoint; dist: number } | null = null;
  for (const room of floor.rooms) {
    const polygon = room.points;
    for (let i = 0; i < polygon.length; i += 1) {
      const a = polygon[i];
      const b = polygon[(i + 1) % polygon.length];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const lenSq = dx * dx + dy * dy;
      if (lenSq === 0) continue;
      const len = Math.sqrt(lenSq);
      // 离墙多远要用"未夹取"的投影判定：拖到墙角外侧时夹取后的点离鼠标反而更远
      const rawLen = ((at[0] - a[0]) * dx + (at[1] - a[1]) * dy) / len;
      const freeX = a[0] + (rawLen / len) * dx;
      const freeY = a[1] + (rawLen / len) * dy;
      const dist = Math.hypot(at[0] - freeX, at[1] - freeY);
      // 两端各留半个宽；墙比门窗还窄时就居中
      const half = Math.min(width / 2, len / 2);
      // 鼠标顺着墙的方向越过墙端多远：门扇中心最远只能贴到离墙端半个宽处，所以允许越过这么多；
      // 再远就不算在这面墙上了。只看垂直距离的话，与这面墙共线、隔着半个户型远的另一面墙
      // 也会被当成"就在旁边"，门会瞬移到那面墙的末端。
      const overshoot = Math.max(-rawLen, rawLen - len, 0);
      if (overshoot > Math.max(half, SNAP_TOLERANCE_M)) continue;
      if (best && dist >= best.dist) continue;
      const clamped = Math.min(Math.max(rawLen, half), len - half);
      best = { point: [r3(a[0] + (clamped / len) * dx), r3(a[1] + (clamped / len) * dy)], dist };
    }
  }
  if (!best || best.dist > SNAP_TOLERANCE_M) return null;
  return best.point;
}

/**
 * 复制一个房间（Shift+拖）：多边形整体平移 offset，新 id；门窗与家具不跟着复制——
 * 用户复制的是"这间的形状"，放好后再摆家具。返回 [新文档, 新房间 id]。
 */
export function duplicateRoom(
  doc: FloorplanDocument,
  floorId: string,
  roomId: string,
  offset: FloorplanPoint,
  language?: string
): [FloorplanDocument, string | null] {
  const floor = doc.floors.find((candidate) => candidate.id === floorId);
  if (!floor) return [doc, null];
  const room = floor.rooms.find((candidate) => candidate.id === roomId);
  if (!room) return [doc, null];
  const next = cloneFloor(doc, floorId)!;
  const id = nextId("r", next.rooms.map((item) => item.id));
  const copy: FloorplanDocRoom = {
    ...room,
    id,
    name: room.name ? localizeLanguage(language, "fp_editor.copy_suffix", { name: room.name }) : undefined,
    // 副本不该继承原房间的区域关联：两间房绑同一个区域会让灯光统计翻倍
    area: undefined,
    points: room.points.map((point) => [r3(point[0] + offset[0]), r3(point[1] + offset[1])] as FloorplanPoint)
  };
  next.rooms = [...next.rooms, copy];
  return [withFloor(doc, next), id];
}

/**
 * 批量复制选中的房间（多选面板 / Ctrl+D）。
 *
 * 副本要"看得出是另一间"：按自身宽度向右让开半米，而不是固定的小偏移——
 * 固定 0.6m 在密集户型里会让副本压在原房间上，两个房名叠在一起没法认。
 */
export function duplicateSelection(
  doc: FloorplanDocument,
  floorId: string,
  roomIds: string[],
  language?: string
): [FloorplanDocument, string[]] {
  let next = doc;
  const created: string[] = [];
  for (const roomId of roomIds) {
    const floor = next.floors.find((candidate) => candidate.id === floorId);
    const room = floor?.rooms.find((candidate) => candidate.id === roomId);
    if (!room) continue;
    const width = roomBounds(room).maxX - roomBounds(room).minX;
    const [candidate, id] = duplicateRoom(next, floorId, roomId, [r3(width + 0.5), 0], language);
    if (id) {
      next = candidate;
      created.push(id);
    }
  }
  return [next, created];
}

/** 批量平移：房间里所有顶点、门窗与家具锚点一起移动（框选后拖动）。 */
export function translateSelection(
  doc: FloorplanDocument,
  floorId: string,
  targets: Array<{ kind: "room" | "door" | "window" | "furniture"; id: string }>,
  offset: FloorplanPoint
): FloorplanDocument {
  const floor = doc.floors.find((candidate) => candidate.id === floorId);
  const next = cloneFloor(doc, floorId);
  if (!floor || !next) return doc;
  const dx = offset[0];
  const dy = offset[1];
  const shift = (point: FloorplanPoint): FloorplanPoint => [r3(point[0] + dx), r3(point[1] + dy)];
  const movingRoomIds = new Set(targets.filter((target) => target.kind === "room").map((target) => target.id));
  const movingFixtureKeys = new Set(
    targets.filter((target) => target.kind !== "room").map((target) => `${target.kind}:${target.id}`)
  );
  // 房间带着"贴在它墙上"的门窗一起走：文档里门窗没有 roomId，归属按锚点是否在平移**前**的
  // 房间包围盒（外扩吸附容差）内判定
  const before = floor;
  const belongsToMovingRoom = (at: FloorplanPoint): boolean => {
    for (const room of before.rooms) {
      if (!movingRoomIds.has(room.id)) continue;
      const b = roomBounds(room);
      if (at[0] >= b.minX - SNAP_TOLERANCE_M && at[0] <= b.maxX + SNAP_TOLERANCE_M && at[1] >= b.minY - SNAP_TOLERANCE_M && at[1] <= b.maxY + SNAP_TOLERANCE_M) {
        return true;
      }
    }
    return false;
  };
  for (const target of targets) {
    if (target.kind === "room") {
      next.rooms = next.rooms.map((room) =>
        room.id === target.id ? { ...room, points: room.points.map(shift) } : room
      );
    } else if (target.kind === "door") {
      next.doors = (next.doors || []).map((door) => (door.id === target.id ? { ...door, at: shift(door.at) } : door));
    } else if (target.kind === "window") {
      next.windows = (next.windows || []).map((win) => (win.id === target.id ? { ...win, at: shift(win.at) } : win));
    } else {
      next.furniture = (next.furniture || []).map((item) => (item.id === target.id ? { ...item, at: shift(item.at) } : item));
    }
  }
  if (movingRoomIds.size > 0) {
    next.doors = (next.doors || []).map((door) =>
      movingFixtureKeys.has(`door:${door.id}`) || !belongsToMovingRoom(door.at) ? door : { ...door, at: shift(door.at) }
    );
    next.windows = (next.windows || []).map((win) =>
      movingFixtureKeys.has(`window:${win.id}`) || !belongsToMovingRoom(win.at) ? win : { ...win, at: shift(win.at) }
    );
  }
  return withFloor(doc, next);
}

/** 房间/家具的轴对齐包围盒（米）。 */
export type Bounds = { minX: number; minY: number; maxX: number; maxY: number };

export function roomBounds(room: FloorplanDocRoom): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of room.points) {
    minX = Math.min(minX, point[0]);
    minY = Math.min(minY, point[1]);
    maxX = Math.max(maxX, point[0]);
    maxY = Math.max(maxY, point[1]);
  }
  return { minX, minY, maxX, maxY };
}

export type AlignGuide = { axis: "x" | "y"; pos: number; offset: number };

/**
 * 拖动时的对齐参考线（Figma / NextFloor 都有）：把被拖对象的包围盒边与中心，和其他房间的
 * 包围盒边与中心比对，容差内的最近一次命中给出"该往哪挪多少"与参考线位置。
 */
export function findAlignGuide(
  moving: Bounds,
  others: Bounds[],
  tolerance: number
): AlignGuide | null {
  const xs: Array<{ pos: number; offset: number }> = [];
  const ys: Array<{ pos: number; offset: number }> = [];
  const candidatesX = [moving.minX, moving.maxX, (moving.minX + moving.maxX) / 2];
  const candidatesY = [moving.minY, moving.maxY, (moving.minY + moving.maxY) / 2];
  for (const other of others) {
    const targetsX = [other.minX, other.maxX, (other.minX + other.maxX) / 2];
    const targetsY = [other.minY, other.maxY, (other.minY + other.maxY) / 2];
    for (const c of candidatesX) {
      for (const t of targetsX) {
        const d = t - c;
        if (Math.abs(d) <= tolerance) xs.push({ pos: t, offset: d });
      }
    }
    for (const c of candidatesY) {
      for (const t of targetsY) {
        const d = t - c;
        if (Math.abs(d) <= tolerance) ys.push({ pos: t, offset: d });
      }
    }
  }
  const pick = (list: Array<{ pos: number; offset: number }>) => list.sort((a, b) => Math.abs(a.offset) - Math.abs(b.offset))[0];
  // offset/pos 取整到毫米：浮点残差（如 0.040000000000000036）会让"已对齐"判定与参考线抖动
  const guide = (axis: "x" | "y", hit: { pos: number; offset: number }): AlignGuide => ({ axis, pos: r3(hit.pos), offset: r3(hit.offset) });
  const bestX = pick(xs);
  const bestY = pick(ys);
  if (bestX && bestY) return Math.abs(bestX.offset) <= Math.abs(bestY.offset) ? guide("x", bestX) : guide("y", bestY);
  if (bestX) return guide("x", bestX);
  if (bestY) return guide("y", bestY);
  return null;
}

/** 家具旋转（顺时针度数增量，wrap 到 0-359）。 */
export function rotateFurniture(
  doc: FloorplanDocument,
  floorId: string,
  id: string,
  deltaDeg: number
): [FloorplanDocument] {
  const floor = doc.floors.find((candidate) => candidate.id === floorId);
  if (!floor) return [doc];
  const next = cloneFloor(doc, floorId)!;
  next.furniture = (next.furniture || []).map((item) => {
    if (item.id !== id) return item;
    const base = ((item.rotation || 0) + deltaDeg) % 360;
    return { ...item, rotation: base < 0 ? base + 360 : base };
  });
  return [withFloor(doc, next)];
}

/** 编辑器放家具：按类型给默认外包尺寸，id 层内唯一。 */
/**
 * 家具默认尺寸改由目录提供。
 *
 * 早先这里手写一份 7 项的尺寸表，与渲染层的家具库是两套枚举，
 * 加一个品类要改两处、漏改就会出现"编辑器发 0.8×0.8、3D 里按沙发画"。
 * 现在唯一来源是 FURNITURE_CATALOG，这里只做兼容导出。
 */
export const FURNITURE_DEFAULT_SIZES: Record<string, [number, number]> = Object.fromEntries(
  FURNITURE_CATALOG.map((item) => [item.key, item.size])
);

export function addFixtureFurniture(
  doc: FloorplanDocument,
  floorId: string,
  type: string,
  at: FloorplanPoint,
  /** 绑定的 HA 实体（可选）：放下去就能直接控制 */
  entity?: string
): FloorplanDocument {
  const floor = doc.floors.find((candidate) => candidate.id === floorId);
  if (!floor) return doc;
  const furniture: FloorplanDocFurniture = {
    id: nextId("fu", (floor.furniture || []).map((candidate) => candidate.id || "")),
    type,
    at: [at[0], at[1]],
    rotation: 0,
    size: fixtureFootprint({ type, light: isLightKey(type) ? type : null }),
    ...(typeof entity === "string" && entity.length > 0 ? { entity } : {}),
    // 家具 key 本身就是灯具键时自动补 light，省得用户放个吸顶灯还要再选一次类型
    ...(isLightKey(type) ? { light: type } : {})
  };
  return withFloor(doc, { ...cloneFloor(doc, floorId)!, furniture: [...(floor.furniture || []), furniture] });
}

/** 删除门窗/家具；目标不存在时返回源文档（引用相等，便于幂等判断）。 */
export function deleteFixture(
  doc: FloorplanDocument,
  floorId: string,
  kind: FixtureKind,
  id: string
): [FloorplanDocument] {
  const floor = doc.floors.find((candidate) => candidate.id === floorId);
  if (!floor) return [doc];
  const next = cloneFloor(doc, floorId)!;
  const before =
    (floor.doors || []).length + (floor.windows || []).length + (floor.furniture || []).length;
  if (kind === "door") next.doors = (next.doors || []).filter((item) => item.id !== id);
  else if (kind === "window") next.windows = (next.windows || []).filter((item) => item.id !== id);
  else next.furniture = (next.furniture || []).filter((item) => item.id !== id);
  const after = (next.doors || []).length + (next.windows || []).length + (next.furniture || []).length;
  return [after === before ? doc : withFloor(doc, next)];
}

/** 加楼层：level 缺省取现有最大 level+1。 */
export function addFloor(doc: FloorplanDocument, floor: { id: string; level?: number; name?: string }): [FloorplanDocument] {
  if (doc.floors.some((candidate) => candidate.id === floor.id)) return [doc];
  const level = floor.level ?? doc.floors.reduce((max, candidate) => Math.max(max, candidate.level ?? 0), 0) + 1;
  const next: FloorplanDocFloor = { id: floor.id, level, rooms: [], doors: [], windows: [], furniture: [] };
  if (floor.name) next.name = floor.name;
  return [{ ...doc, floors: [...doc.floors, next] }];
}

export function deleteFloor(doc: FloorplanDocument, floorId: string): [FloorplanDocument] {
  return [{ ...doc, floors: doc.floors.filter((floor) => floor.id !== floorId) }];
}

export type NearestEdge = { edgeIndex: number; t: number; dist: number };

/** 最近多边形边查找（门窗放置提示用；吸附判定仍由渲染管线统一做）。 */
export function nearestEdge(polygon: FloorplanPoint[], point: FloorplanPoint, tolerance: number): NearestEdge | null {
  let best: NearestEdge | null = null;
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lenSq = dx * dx + dy * dy;
    const t = lenSq === 0 ? 0 : Math.min(Math.max(((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / lenSq, 0), 1);
    const projX = a[0] + t * dx;
    const projY = a[1] + t * dy;
    const dist = Math.round(Math.hypot(point[0] - projX, point[1] - projY) * 1e7) / 1e7;
    if (dist <= tolerance && (best === null || dist < best.dist)) {
      best = { edgeIndex: i, t, dist };
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// 门窗属性编辑、家具缩放、标注字号
// ---------------------------------------------------------------------------

/**
 * 门窗共同的可编辑属性（name/labelScale/entity 是两者共有的）。
 * 外观三项：`state` 只对门有意义（窗会忽略）；`color` 传 null 表示恢复默认。
 */
export type FixturePatch = {
  name?: string;
  width?: number;
  /** 门高 / 窗高 / 窗台高：null = 清掉覆盖、回到默认值 */
  height?: number | null;
  sill?: number | null;
  kind?: string;
  hinge?: "start" | "end";
  swing?: "in" | "out";
  labelScale?: number;
  entity?: string;
  state?: DoorState;
  material?: OpeningMaterial;
  color?: string | null;
};

/** 文字类字段：空串表示"清除这个键"，不留空字符串在文档里。 */
function optionalText(value: string | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function dropUndefined<T extends Record<string, unknown>>(value: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry !== undefined && entry !== null) out[key] = entry;
  }
  return out as T;
}

/** 门宽夹在 0.4~3m；超范围的输入直接夹回去，不静默丢弃用户意图。 */
export const MIN_DOOR_WIDTH_M = 0.4;
export const MAX_DOOR_WIDTH_M = 3;
export const MIN_WINDOW_WIDTH_M = 0.3;
export const MAX_WINDOW_WIDTH_M = 6;
const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

/**
 * 改一扇门的属性。
 *
 * 只改传进来的键：`width` 会按合理区间夹住，`name`/`entity` 传空串等于清除，
 * 其余未传的键保持原值——右键菜单与属性面板可以只提交自己关心的那一项。
 */
export function updateDoor(doc: FloorplanDocument, floorId: string, id: string, patch: FixturePatch): [FloorplanDocument] {
  const floor = doc.floors.find((candidate) => candidate.id === floorId);
  if (!floor) return [doc];
  const next = cloneFloor(doc, floorId)!;
  next.doors = (next.doors || []).map((door) => {
    if (door.id !== id) return door;
    const name = optionalText(patch.name);
    const entity = optionalText(patch.entity);
    const state = patch.state === undefined ? undefined : parseDoorState(patch.state);
    const material = patch.material === undefined ? undefined : parseOpeningMaterial(patch.material);
    const color = patch.color === null ? null : patch.color === undefined ? undefined : parseHexColor(patch.color);
    const merged: FloorplanDocDoor = {
      ...door,
      ...(patch.width !== undefined && Number.isFinite(patch.width)
        ? { width: r3(clamp(patch.width, MIN_DOOR_WIDTH_M, MAX_DOOR_WIDTH_M)) }
        : {}),
      ...(patch.height !== undefined && patch.height !== null && Number.isFinite(patch.height)
        ? { height: r3(clamp(patch.height, 1.6, 3)) }
        : {}),
      ...(patch.kind !== undefined ? { kind: patch.kind as FloorplanDocDoor["kind"] } : {}),
      ...(patch.hinge !== undefined ? { hinge: patch.hinge } : {}),
      ...(patch.swing !== undefined ? { swing: patch.swing } : {}),
      ...(state !== undefined ? { state } : {}),
      ...(material !== undefined ? { material } : {}),
      ...(patch.labelScale !== undefined && Number.isFinite(patch.labelScale)
        ? { labelScale: r3(clamp(patch.labelScale, 0.5, 2.5)) }
        : {})
    };
    if (name === null) delete merged.name;
    else if (typeof name === "string") merged.name = name;
    if (entity === null) delete merged.entity;
    else if (typeof entity === "string") merged.entity = entity;
    if (color === null) delete merged.color;
    else if (color) merged.color = color;
    if (patch.height === null) delete merged.height;
    return dropUndefined(merged);
  });
  return [withFloor(doc, next)];
}

/** 改一扇窗的属性；窗宽区间比门宽（落地窗更宽），窗高与窗台按建筑常识夹住。 */
export function updateWindow(doc: FloorplanDocument, floorId: string, id: string, patch: FixturePatch): [FloorplanDocument] {
  const floor = doc.floors.find((candidate) => candidate.id === floorId);
  if (!floor) return [doc];
  const next = cloneFloor(doc, floorId)!;
  next.windows = (next.windows || []).map((win) => {
    if (win.id !== id) return win;
    const name = optionalText(patch.name);
    const entity = optionalText(patch.entity);
    // 窗框没有玻璃这个选项：材质只认烤漆 / 木质 / 金属
    const material = patch.material === undefined ? undefined : parseWindowFrameMaterial(patch.material);
    const color = patch.color === null ? null : patch.color === undefined ? undefined : parseHexColor(patch.color);
    const merged: FloorplanDocWindow = {
      ...win,
      ...(patch.width !== undefined && Number.isFinite(patch.width)
        ? { width: r3(clamp(patch.width, MIN_WINDOW_WIDTH_M, MAX_WINDOW_WIDTH_M)) }
        : {}),
      ...(patch.height !== undefined && patch.height !== null && Number.isFinite(patch.height)
        ? { height: r3(clamp(patch.height, 0.3, 3)) }
        : {}),
      ...(patch.sill !== undefined && patch.sill !== null && Number.isFinite(patch.sill)
        ? { sill: r3(clamp(patch.sill, 0, 2.2)) }
        : {}),
      ...(patch.kind !== undefined ? { kind: patch.kind as FloorplanDocWindow["kind"] } : {}),
      ...(material !== undefined ? { material } : {}),
      ...(patch.labelScale !== undefined && Number.isFinite(patch.labelScale)
        ? { labelScale: r3(clamp(patch.labelScale, 0.5, 2.5)) }
        : {})
    };
    if (name === null) delete merged.name;
    else if (typeof name === "string") merged.name = name;
    if (entity === null) delete merged.entity;
    else if (typeof entity === "string") merged.entity = entity;
    if (color === null) delete merged.color;
    else if (color) merged.color = color;
    if (patch.height === null) delete merged.height;
    if (patch.sill === null) delete merged.sill;
    return dropUndefined(merged);
  });
  return [withFloor(doc, next)];
}

// ---------------------------------------------------------------------------
// 外观：家具分部件样式、房间地板与墙面、层高
// ---------------------------------------------------------------------------

/**
 * 改一件家具的外观（逐材质槽的颜色 / 材质）。
 *
 * 整件替换而不是逐槽合并：侧栏每次提交的都是完整的一份，合并反而会让「恢复默认」删不掉槽位。
 * `style` 为 null、空对象或全是坏值时清掉外观，回到目录默认。
 */
export function updateFurnitureStyle(
  doc: FloorplanDocument,
  floorId: string,
  id: string,
  style: FurnitureStyle | null
): [FloorplanDocument] {
  const floor = doc.floors.find((candidate) => candidate.id === floorId);
  if (!floor) return [doc];
  const next = cloneFloor(doc, floorId)!;
  const cleaned = parseFurnitureStyle(style);
  next.furniture = (next.furniture || []).map((item) => {
    if (item.id !== id) return item;
    const merged: FloorplanDocFurniture = { ...item };
    if (cleaned) merged.style = cleaned;
    else delete merged.style;
    return merged;
  });
  return [withFloor(doc, next)];
}

/** 家具高度覆盖的改动：`null` = 清除覆盖（跟随类型默认），缺省的键不动。 */
export type FurnitureHeightPatch = {
  baseHeightM?: number | null;
  heightM?: number | null;
};

/**
 * 改一件家具的离地高度 / 自身高度覆盖（随文档保存）。
 * 数值按解析层同一套范围夹紧（baseHeightM 0–4.5、heightM 0.02–4.5），传 null 清掉覆盖；
 * 两个键都清掉时等于回到"跟随类型默认"。
 */
export function updateFurnitureHeight(
  doc: FloorplanDocument,
  floorId: string,
  id: string,
  patch: FurnitureHeightPatch
): [FloorplanDocument] {
  const floor = doc.floors.find((candidate) => candidate.id === floorId);
  if (!floor) return [doc];
  const target = (floor.furniture ?? []).find((item) => item.id === id);
  // 没这件家具（或两个键都没给）：文档原样返回，别往撤销栈里推一张一样的快照
  if (!target || (!("baseHeightM" in patch) && !("heightM" in patch))) return [doc];
  const next = cloneFloor(doc, floorId)!;
  next.furniture = (next.furniture || []).map((item) => {
    if (item.id !== id) return item;
    const merged: FloorplanDocFurniture = { ...item };
    if ("baseHeightM" in patch) {
      const value = patch.baseHeightM === null ? null : clampFurnitureBaseHeight(patch.baseHeightM ?? NaN);
      if (value === null) delete merged.baseHeightM;
      else merged.baseHeightM = value;
    }
    if ("heightM" in patch) {
      const value = patch.heightM === null ? null : clampFurnitureHeight(patch.heightM ?? NaN);
      if (value === null) delete merged.heightM;
      else merged.heightM = value;
    }
    return merged;
  });
  return [withFloor(doc, next)];
}

/** 房间外观补丁：地板与墙面各管各的，传 null 表示恢复默认；未传的不动。 */
export type RoomStylePatch = { floor?: RoomFloorStyle | null; wall?: RoomWallStyle | null };

/**
 * 改一间房的地板 / 墙面样式。
 *
 * 只动了传进来的那一项：调地板颜色不该把已经配好的墙面冲掉。
 */
export function updateRoomStyle(doc: FloorplanDocument, roomId: string, patch: RoomStylePatch): [FloorplanDocument] {
  const floor = doc.floors.find((candidate) => candidate.rooms.some((room) => room.id === roomId));
  if (!floor) return [doc];
  const next = cloneFloor(doc, floor.id)!;
  next.rooms = next.rooms.map((room) => {
    if (room.id !== roomId) return room;
    const merged: FloorplanDocRoom = { ...room };
    if (patch.floor !== undefined) {
      const cleaned = parseRoomFloorStyle(patch.floor);
      if (cleaned) merged.floor = cleaned;
      else delete merged.floor;
    }
    if (patch.wall !== undefined) {
      const cleaned = parseRoomWallStyle(patch.wall);
      if (cleaned) merged.wall = cleaned;
      else delete merged.wall;
    }
    return merged;
  });
  return [withFloor(doc, next)];
}

/**
 * 把一间房的地板与墙面样式套到整个户型的所有房间（含其它楼层）。
 *
 * 家装里全屋同一种地板、同一桶墙漆是常态，一间间点过去太啰嗦。
 * 户外区域不参与：它们的"墙面"是栏杆，地板多半也不是室内材质。
 * 返回 `[新文档, 改动的房间数]`；样板间自己不计入。
 */
export function applyRoomStyleToAll(doc: FloorplanDocument, roomId: string): [FloorplanDocument, number] {
  let sample: { floor?: RoomFloorStyle; wall?: RoomWallStyle } | null = null;
  for (const floor of doc.floors) {
    const room = floor.rooms.find((candidate) => candidate.id === roomId);
    if (room) {
      sample = room;
      break;
    }
  }
  if (!sample) return [doc, 0];
  let changed = 0;
  const floors = doc.floors.map((floor) => ({
    ...floor,
    rooms: floor.rooms.map((room) => {
      if (room.id === roomId || room.outdoor) return room;
      const sameFloor = JSON.stringify(room.floor ?? null) === JSON.stringify(sample!.floor ?? null);
      const sameWall = JSON.stringify(room.wall ?? null) === JSON.stringify(sample!.wall ?? null);
      if (sameFloor && sameWall) return room;
      changed += 1;
      const merged: FloorplanDocRoom = { ...room };
      if (sample!.floor) merged.floor = { ...sample!.floor };
      else delete merged.floor;
      if (sample!.wall) merged.wall = { ...sample!.wall };
      else delete merged.wall;
      return merged;
    })
  }));
  return changed === 0 ? [doc, 0] : [{ ...doc, floors }, changed];
}

/** 设置某一层的层高（米）；超出合理区间的输入夹回去。 */
export function setFloorCeilingHeight(doc: FloorplanDocument, floorId: string, height: number): [FloorplanDocument] {
  if (!Number.isFinite(height)) return [doc];
  const next = r3(clamp(height, CEILING_HEIGHT_MIN_M, CEILING_HEIGHT_MAX_M));
  return [
    {
      ...doc,
      floors: doc.floors.map((floor) => {
        if (floor.id !== floorId) return floor;
        const merged: FloorplanDocFloor = { ...floor };
        // 等于默认值时不落键：文档里只留用户真正改过的东西
        if (Math.abs(next - CEILING_HEIGHT_DEFAULT_M) < 1e-9) delete merged.ceilingHeight;
        else merged.ceilingHeight = next;
        return merged;
      })
    }
  ];
}

/**
 * 设置整份文档的墙厚（米）：平面图的墙带 / 洞口、立体图的墙体 / 门窗套、并线容差都跟着走。
 * 超出合理区间的输入由 resolveWallThickness 夹回去；等于默认值时删键，文档里只留改过的。
 */
export function setWallThickness(doc: FloorplanDocument, value: number): [FloorplanDocument] {
  const next = resolveWallThickness(value);
  // 值没变就返回原文档：调用方按引用比较决定要不要提交
  if (doc.wallThickness === next) return [doc];
  if (next === WALL_THICKNESS_M) {
    if (doc.wallThickness === undefined) return [doc];
    const rest = { ...doc };
    delete rest.wallThickness;
    return [rest];
  }
  return [{ ...doc, wallThickness: next }];
}

/** 家具最小外形（米）：比这小就只剩一个抓不住的点。 */
export const MIN_FURNITURE_SIZE_M = 0.2;
export const MAX_FURNITURE_SIZE_M = 8;

/**
 * 缩放家具外包尺寸。
 *
 * `size` 是 [宽, 深]，两个方向独立夹取——单边手柄只改一边、角手柄传两边。
 * 传 `null` 表示清掉自定义尺寸、回到目录默认值。
 */
export function resizeFurniture(
  doc: FloorplanDocument,
  floorId: string,
  id: string,
  size: [number, number] | null
): [FloorplanDocument] {
  const floor = doc.floors.find((candidate) => candidate.id === floorId);
  if (!floor) return [doc];
  const next = cloneFloor(doc, floorId)!;
  next.furniture = (next.furniture || []).map((item) => {
    if (item.id !== id) return item;
    if (size === null) {
      const cleared = { ...item };
      delete cleared.size;
      return cleared;
    }
    return {
      ...item,
      size: [
        r3(clamp(Number.isFinite(size[0]) ? size[0] : MIN_FURNITURE_SIZE_M, MIN_FURNITURE_SIZE_M, MAX_FURNITURE_SIZE_M)),
        r3(clamp(Number.isFinite(size[1]) ? size[1] : MIN_FURNITURE_SIZE_M, MIN_FURNITURE_SIZE_M, MAX_FURNITURE_SIZE_M))
      ] as [number, number]
    };
  });
  return [withFloor(doc, next)];
}

/** 改家具显示名（空串清除，渲染层退回按类型名显示）。 */
export function renameFurniture(doc: FloorplanDocument, floorId: string, id: string, name: string): [FloorplanDocument] {
  const floor = doc.floors.find((candidate) => candidate.id === floorId);
  if (!floor) return [doc];
  const next = cloneFloor(doc, floorId)!;
  next.furniture = (next.furniture || []).map((item) => {
    if (item.id !== id) return item;
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      const cleared = { ...item };
      delete cleared.name;
      return cleared;
    }
    return { ...item, name: trimmed };
  });
  return [withFloor(doc, next)];
}

/**
 * 设置某个对象的标注字号倍率（房间 / 门窗 / 家具）。
 *
 * 传 `null` 清除对象级设置，回到类别设置；传 1 也当清除——1 是默认值，
 * 落键只会让 JSON 变长而视觉无变化。
 */
export function setObjectLabelScale(
  doc: FloorplanDocument,
  floorId: string,
  target: { kind: "room" | "door" | "window" | "furniture"; id: string },
  scale: number | null
): [FloorplanDocument] {
  const floor = doc.floors.find((candidate) => candidate.id === floorId);
  if (!floor) return [doc];
  const next = cloneFloor(doc, floorId)!;
  const apply = <T extends { id?: string; labelScale?: number }>(item: T): T => {
    if (item.id !== target.id) return item;
    if (scale === null) {
      const cleared = { ...item };
      delete cleared.labelScale;
      return cleared;
    }
    return { ...item, labelScale: r3(clamp(scale, 0.5, 2.5)) };
  };
  if (target.kind === "room") next.rooms = next.rooms.map(apply);
  else if (target.kind === "door") next.doors = (next.doors || []).map(apply);
  else if (target.kind === "window") next.windows = (next.windows || []).map(apply);
  else next.furniture = (next.furniture || []).map(apply);
  return [withFloor(doc, next)];
}

/**
 * 设置类别标注字号（`labels`）。
 *
 * 与 `labelScale` 的区别：`labelScale` 是"全文档统一缩放"，`labels` 是"按类别分别设"。
 * 回退链是 物件 → 类别 → 全局 → 1，不做相乘，用户在三处看到同一个数字就是同一个大小。
 */
export function setCategoryLabelScale(
  doc: FloorplanDocument,
  kind: "room" | "furniture" | "fixture",
  scale: number | null
): [FloorplanDocument] {
  const labels = { ...(doc.labels ?? {}) };
  if (scale === null || Math.abs(scale - 1) < 1e-9) delete labels[kind];
  else labels[kind] = r3(clamp(scale, 0.5, 2.5));
  const next = { ...doc };
  if (Object.keys(labels).length === 0) delete next.labels;
  else next.labels = labels;
  return [next];
}

/** 绑门窗到 HA 实体（门磁/智能锁/窗帘电机）；空串解绑。 */
export function bindFixtureEntity(
  doc: FloorplanDocument,
  floorId: string,
  kind: "door" | "window",
  id: string,
  entityId: string
): [FloorplanDocument] {
  return kind === "door" ? updateDoor(doc, floorId, id, { entity: entityId }) : updateWindow(doc, floorId, id, { entity: entityId });
}

/** 把家具旋转到指定绝对角度（手柄拖动用；rotateFurniture 是增量）。 */
export function rotateFurnitureTo(
  doc: FloorplanDocument,
  floorId: string,
  id: string,
  deg: number
): [FloorplanDocument] {
  const floor = doc.floors.find((candidate) => candidate.id === floorId);
  if (!floor) return [doc];
  const next = cloneFloor(doc, floorId)!;
  const normalized = ((Math.round(deg) % 360) + 360) % 360;
  next.furniture = (next.furniture || []).map((item) => (item.id === id ? { ...item, rotation: normalized } : item));
  return [withFloor(doc, next)];
}