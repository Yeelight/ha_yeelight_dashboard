import {
  CEILING_HEIGHT_DEFAULT_M,
  CEILING_HEIGHT_MAX_M,
  CEILING_HEIGHT_MIN_M,
  parseDoorState,
  parseFurnitureStyle,
  parseHexColor,
  parseOpeningMaterial,
  parseRoomFloorStyle,
  parseRoomWallStyle, parseWindowFrameMaterial } from "./appearance";
import type {
  FloorplanDocDoor,
  FloorplanDocFloor,
  FloorplanDocFurniture,
  FloorplanDocLabels,
  FloorplanDocParseResult,
  FloorplanDocRoom,
  FloorplanDocWindow,
  FloorplanDocument,
  FloorplanLabelKind,
  FloorplanPoint
} from "./types";
import { resolveWallThickness, WALL_THICKNESS_M } from "./geometry";
import { CURTAIN_TRACK_CLOTH_MIN_M } from "./fixture-heights";

/**
 * 户型文档的宽松解析：结构错误整体拒绝（返回 doc=null），
 * 字段级坏数据降级保留并记 warnings。用户手改过的 JSON 不该让仪表盘整块白掉。
 */

/** 标注字号倍率的合法区间：再大就撑破房间，再小就看不清（与侧栏滑杆一致）。 */
export const LABEL_SCALE_MIN = 0.4;
export const LABEL_SCALE_MAX = 3;

/** 数值守卫：非有限数（NaN/Infinity/字符串）一律视为缺省，让坏字段降级而不是整块崩。 */
export function asFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * 家具高度覆盖的合法区间（米）：离地与自身高度都不该超过层高上限，
 * 自身高度再矮也得剩 2cm，否则 3D 里是一张看不见的纸。
 */
export const FURNITURE_BASE_HEIGHT_MIN_M = 0;
export const FURNITURE_BASE_HEIGHT_MAX_M = 4.5;
export const FURNITURE_HEIGHT_MIN_M = 0.02;
export const FURNITURE_HEIGHT_MAX_M = 4.5;

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** 离地高度夹到合法区间；NaN 等坏值返回 null（= 跟随类型默认）。 */
export function clampFurnitureBaseHeight(value: number): number | null {
  if (!Number.isFinite(value)) return null;
  return round3(Math.min(Math.max(value, FURNITURE_BASE_HEIGHT_MIN_M), FURNITURE_BASE_HEIGHT_MAX_M));
}

/** 自身高度夹到合法区间；NaN 等坏值返回 null（= 跟随类型默认）。 */
export function clampFurnitureHeight(value: number): number | null {
  if (!Number.isFinite(value)) return null;
  return round3(Math.min(Math.max(value, FURNITURE_HEIGHT_MIN_M), FURNITURE_HEIGHT_MAX_M));
}

/** 标注字号倍率守卫：夹到合法区间，1 视为"默认"不落键。 */
function asLabelScale(value: unknown): number | null {
  if (!asFinite(value)) return null;
  const clamped = Math.min(Math.max(value, LABEL_SCALE_MIN), LABEL_SCALE_MAX);
  return clamped === 1 ? null : Math.round(clamped * 100) / 100;
}

/** 非空字符串守卫。 */
function asText(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function parsePoint(value: unknown): FloorplanPoint | null {
  return (
    Array.isArray(value) && value.length >= 2 && asFinite(value[0]) && asFinite(value[1])
      ? [value[0], value[1]]
      : null
  );
}

function parseRooms(raw: unknown, warnings: string[], floorId: string): FloorplanDocRoom[] {
  if (!Array.isArray(raw)) return [];
  const rooms: FloorplanDocRoom[] = [];
  const seenIds = new Set<string>();
  raw.forEach((item, index) => {
    if (typeof item !== "object" || item === null) return;
    const source = item as Record<string, unknown>;
    const points: FloorplanPoint[] = [];
    if (Array.isArray(source.points)) {
      for (const candidate of source.points) {
        const point = parsePoint(candidate);
        if (point) points.push(point);
      }
    }
    if (points.length < 3) {
      const label = typeof source.id === "string" && source.id.length > 0 ? source.id : `room#${index}`;
      warnings.push(`${floorId}: ${label} dropped (needs >=3 valid points)`);
      return;
    }
    // 房间 id 层内唯一（跨层允许重名）：重复时保留首个，丢弃后续并记 warning
    const id = typeof source.id === "string" && source.id.length > 0 ? source.id : `r-${index}`;
    if (seenIds.has(id)) {
      warnings.push(`${floorId}: ${id} dropped (duplicate room id)`);
      return;
    }
    seenIds.add(id);
    const roomScale = asLabelScale(source.labelScale);
    const floor = parseRoomFloorStyle(source.floor);
    const wall = parseRoomWallStyle(source.wall);
    rooms.push({
      id,
      ...(typeof source.name === "string" && source.name.length > 0 ? { name: source.name } : {}),
      ...(typeof source.area === "string" && source.area.length > 0 ? { area: source.area } : {}),
      ...(source.outdoor === true ? { outdoor: true } : {}),
      ...(roomScale !== null ? { labelScale: roomScale } : {}),
      ...(floor ? { floor } : {}),
      ...(wall ? { wall } : {}),
      points
    });
  });
  return rooms;
}

/**
 * 解析门窗/家具数组，并给缺 id 的项补一个稳定 id。
 *
 * 为什么必须补：几何层对缺 id 的门窗会用坐标派生一个临时 id
 * （`door-3-2`）供渲染用，而所有写操作（删除、拖动、改属性）都按
 * 「实体 id === 参数」匹配原对象——原对象 id 是 undefined 就永远匹配不上，
 * 用户选中老户型里的门点删除会毫无反应。补 id 之后文档里始终有 id，
 * 派生逻辑不再触发。按数组下标生成、避开已有 id，重复解析结果一致。
 */
function parseFixtures<T extends FloorplanDocDoor | FloorplanDocWindow | FloorplanDocFurniture>(
  raw: unknown,
  map: (source: Record<string, unknown>) => T | null,
  idPrefix: string
): T[] {
  if (!Array.isArray(raw)) return [];
  const parsed = raw
    .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
    .map(map)
    .filter((item): item is T => item !== null);
  const taken = new Set(parsed.map((item) => item.id).filter((id): id is string => typeof id === "string"));
  let counter = 0;
  return parsed.map((item) => {
    if (typeof item.id === "string" && item.id.length > 0) return item;
    let id: string;
    do {
      counter += 1;
      id = `${idPrefix}-${counter}`;
    } while (taken.has(id));
    taken.add(id);
    return { ...item, id };
  });
}

/** 门窗共用的可选属性：名称、标注倍率、绑定实体。 */
function sharedFixtureFields(source: Record<string, unknown>): {
  name?: string;
  labelScale?: number;
  entity?: string;
} {
  const name = asText(source.name);
  const scale = asLabelScale(source.labelScale);
  const entity = asText(source.entity);
  return {
    ...(name !== null ? { name } : {}),
    ...(scale !== null ? { labelScale: scale } : {}),
    ...(entity !== null ? { entity } : {})
  };
}

/** 门窗共用的外观字段：开启状态（仅门有意义，窗上出现也不保留）、材质、颜色。 */
function openingStyleFields(
  source: Record<string, unknown>,
  kind: "door" | "window"
): Pick<FloorplanDocDoor, "state" | "material" | "color"> {
  const state = kind === "door" ? parseDoorState(source.state) : undefined;
  const material = kind === "door" ? parseOpeningMaterial(source.material) : parseWindowFrameMaterial(source.material);
  const color = parseHexColor(source.color);
  return {
    ...(state ? { state } : {}),
    ...(material ? { material } : {}),
    ...(color ? { color } : {})
  };
}

const DOOR_KINDS = new Set(["single", "double", "sliding", "opening"]);
const WINDOW_KINDS = new Set(["fixed", "sliding", "casement", "opening"]);

function parseDoor(source: Record<string, unknown>): FloorplanDocDoor | null {
  const at = parsePoint(source.at);
  if (!at || !asFinite(source.width)) return null;
  return {
    ...(typeof source.id === "string" ? { id: source.id } : {}),
    at,
    width: source.width,
    ...(asFinite(source.height) ? { height: source.height } : {}),
    // 未登记的取值直接丢键，让渲染层走缺省（single / start / in），不保留脏数据
    ...(typeof source.kind === "string" && DOOR_KINDS.has(source.kind) ? { kind: source.kind as FloorplanDocDoor["kind"] } : {}),
    ...(source.hinge === "start" || source.hinge === "end" ? { hinge: source.hinge } : {}),
    ...(source.swing === "in" || source.swing === "out" ? { swing: source.swing } : {}),
    ...openingStyleFields(source, "door"),
    ...sharedFixtureFields(source)
  };
}

function parseWindow(source: Record<string, unknown>): FloorplanDocWindow | null {
  const at = parsePoint(source.at);
  if (!at || !asFinite(source.width)) return null;
  return {
    ...(typeof source.id === "string" ? { id: source.id } : {}),
    at,
    width: source.width,
    ...(asFinite(source.height) ? { height: source.height } : {}),
    ...(asFinite(source.sill) ? { sill: source.sill } : {}),
    ...(typeof source.kind === "string" && WINDOW_KINDS.has(source.kind) ? { kind: source.kind as FloorplanDocWindow["kind"] } : {}),
    ...openingStyleFields(source, "window"),
    ...sharedFixtureFields(source)
  };
}

function parseFurniture(source: Record<string, unknown>): FloorplanDocFurniture | null {
  const at = parsePoint(source.at);
  const type = typeof source.type === "string" && source.type.length > 0 ? source.type : "other";
  if (!at) return null;
  const labelScale = asLabelScale(source.labelScale);
  // 高度覆盖：白名单里必须点名，否则 parse 时被静默丢掉；超范围的夹回去而不是丢弃用户意图
  const baseHeightM = asFinite(source.baseHeightM) ? clampFurnitureBaseHeight(source.baseHeightM) : null;
  const clampedHeightM = asFinite(source.heightM) ? clampFurnitureHeight(source.heightM) : null;
  // 窗帘轨道的自身高度现在是帘布高度；旧文档里填的轨道粗细（不超过 CURTAIN_TRACK_CLOTH_MIN_M）
  // 不是有效的帘布高，读进来就当"跟随默认"，免得属性面板继续显示一个 6cm 的帘布
  const heightM = type === "curtain-track" && clampedHeightM !== null && clampedHeightM <= CURTAIN_TRACK_CLOTH_MIN_M
    ? null
    : clampedHeightM;
  return {
    ...(typeof source.id === "string" ? { id: source.id } : {}),
    type,
    ...(typeof source.name === "string" && source.name.length > 0 ? { name: source.name } : {}),
    at,
    ...(asFinite(source.rotation) ? { rotation: source.rotation } : {}),
    ...(Array.isArray(source.size) && source.size.length >= 2 && asFinite(source.size[0]) && asFinite(source.size[1])
      ? { size: [source.size[0], source.size[1]] as [number, number] }
      : {}),
    // 实体绑定与灯具子类型：只做类型守卫，不校验实体是否真实存在
    // （实体可能在 registry 之外，比如刚建的自动化实体，渲染层按 state 缺失降级）
    ...(typeof source.entity === "string" && source.entity.length > 0 ? { entity: source.entity } : {}),
    ...(typeof source.light === "string" && source.light.length > 0 ? { light: source.light } : {}),
    ...(asFinite(source.mountHeight) ? { mountHeight: source.mountHeight } : {}),
    ...(baseHeightM !== null ? { baseHeightM } : {}),
    ...(heightM !== null ? { heightM } : {}),
    ...(labelScale !== null ? { labelScale } : {}),
    ...(() => {
      const style = parseFurnitureStyle(source.style);
      return style ? { style } : {};
    })()
  };
}

const LABEL_KINDS: FloorplanLabelKind[] = ["room", "furniture", "fixture"];

/** 分类标注字号：逐类守卫，全空则不落键（保持旧文档字节不变）。 */
function parseLabels(raw: unknown): FloorplanDocLabels | null {
  if (typeof raw !== "object" || raw === null) return null;
  const source = raw as Record<string, unknown>;
  const labels: FloorplanDocLabels = {};
  for (const kind of LABEL_KINDS) {
    const scale = asLabelScale(source[kind]);
    if (scale !== null) labels[kind] = scale;
  }
  return Object.keys(labels).length > 0 ? labels : null;
}

/** 宽松解析 户型文档：结构错误整体拒绝，字段级坏数据降级保留并记 warnings。 */
export function parseFloorplanDocument(raw: unknown): FloorplanDocParseResult {
  const warnings: string[] = [];
  if (typeof raw !== "object" || raw === null) return { doc: null, warnings };
  const source = raw as Record<string, unknown>;
  if (source.version !== 1) return { doc: null, warnings };
  if (source.unit !== "m") return { doc: null, warnings };

  const floors: FloorplanDocFloor[] = [];
  if (Array.isArray(source.floors)) {
    source.floors.forEach((item, index) => {
      if (typeof item !== "object" || item === null) return;
      const floorSource = item as Record<string, unknown>;
      const floorId = typeof floorSource.id === "string" && floorSource.id.length > 0 ? floorSource.id : `floor-${index}`;
      floors.push({
        id: floorId,
        ...(typeof floorSource.name === "string" && floorSource.name.length > 0 ? { name: floorSource.name } : {}),
        ...(asFinite(floorSource.level) ? { level: floorSource.level } : {}),
        ...(() => {
          if (!asFinite(floorSource.ceilingHeight)) return {};
          const meters = Math.round(
            Math.min(Math.max(floorSource.ceilingHeight, CEILING_HEIGHT_MIN_M), CEILING_HEIGHT_MAX_M) * 100
          ) / 100;
          return meters === CEILING_HEIGHT_DEFAULT_M ? {} : { ceilingHeight: meters };
        })(),
        rooms: parseRooms(floorSource.rooms, warnings, floorId),
        ...(Array.isArray(floorSource.doors) ? { doors: parseFixtures<FloorplanDocDoor>(floorSource.doors, parseDoor, "door") } : {}),
        ...(Array.isArray(floorSource.windows) ? { windows: parseFixtures<FloorplanDocWindow>(floorSource.windows, parseWindow, "window") } : {}),
        ...(Array.isArray(floorSource.furniture)
          ? { furniture: parseFixtures<FloorplanDocFurniture>(floorSource.furniture, parseFurniture, "furniture") }
          : {})
      });
    });
  }
  const labelScale = asFinite(source.labelScale)
    ? Math.min(Math.max(source.labelScale, 0.4), 2.5)
    : null;
  const labelMode =
    source.labelMode === "name" || source.labelMode === "hidden" ? source.labelMode : null;
  const labels = parseLabels(source.labels);
  // 墙厚：缺字段 / 非数字 = 默认；超出区间夹回去、保留到厘米。等于默认值不落键，文档里只留改过的
  const wallThickness = asFinite(source.wallThickness) ? resolveWallThickness(source.wallThickness) : WALL_THICKNESS_M;
  return {
    doc: {
      version: 1,
      unit: "m",
      ...(labelScale !== null && labelScale !== 1 ? { labelScale } : {}),
      ...(labelMode ? { labelMode } : {}),
      ...(labels !== null ? { labels } : {}),
      ...(wallThickness !== WALL_THICKNESS_M ? { wallThickness } : {}),
      floors
    },
    warnings
  };
}
