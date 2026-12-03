import type {
  FloorplanDocDoor,
  FloorplanDocFloor,
  FloorplanDocFurniture,
  FloorplanDocParseResult,
  FloorplanDocRoom,
  FloorplanDocWindow,
  FloorplanDocument,
  FloorplanPoint
} from "./types";

/**
 * 户型文档的宽松解析：结构错误整体拒绝（返回 doc=null），
 * 字段级坏数据降级保留并记 warnings。用户手改过的 JSON 不该让仪表盘整块白掉。
 */

/** 数值守卫：非有限数（NaN/Infinity/字符串）一律视为缺省，让坏字段降级而不是整块崩。 */
export function asFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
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
    rooms.push({
      id,
      ...(typeof source.name === "string" && source.name.length > 0 ? { name: source.name } : {}),
      ...(typeof source.area === "string" && source.area.length > 0 ? { area: source.area } : {}),
      ...(source.outdoor === true ? { outdoor: true } : {}),
      points
    });
  });
  return rooms;
}

function parseFixtures<T extends FloorplanDocDoor | FloorplanDocWindow | FloorplanDocFurniture>(
  raw: unknown,
  map: (source: Record<string, unknown>) => T | null
): T[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
    .map(map)
    .filter((item): item is T => item !== null);
}

function parseDoor(source: Record<string, unknown>): FloorplanDocDoor | null {
  const at = parsePoint(source.at);
  return at && asFinite(source.width) ? { ...(typeof source.id === "string" ? { id: source.id } : {}), at, width: source.width } : null;
}

function parseWindow(source: Record<string, unknown>): FloorplanDocWindow | null {
  const at = parsePoint(source.at);
  if (!at || !asFinite(source.width)) return null;
  return {
    ...(typeof source.id === "string" ? { id: source.id } : {}),
    at,
    width: source.width,
    ...(asFinite(source.height) ? { height: source.height } : {}),
    ...(asFinite(source.sill) ? { sill: source.sill } : {})
  };
}

function parseFurniture(source: Record<string, unknown>): FloorplanDocFurniture | null {
  const at = parsePoint(source.at);
  const type = typeof source.type === "string" && source.type.length > 0 ? source.type : "other";
  if (!at) return null;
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
    ...(asFinite(source.mountHeight) ? { mountHeight: source.mountHeight } : {})
  };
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
        rooms: parseRooms(floorSource.rooms, warnings, floorId),
        ...(Array.isArray(floorSource.doors) ? { doors: parseFixtures<FloorplanDocDoor>(floorSource.doors, parseDoor) } : {}),
        ...(Array.isArray(floorSource.windows) ? { windows: parseFixtures<FloorplanDocWindow>(floorSource.windows, parseWindow) } : {}),
        ...(Array.isArray(floorSource.furniture)
          ? { furniture: parseFixtures<FloorplanDocFurniture>(floorSource.furniture, parseFurniture) }
          : {})
      });
    });
  }
  const labelScale = asFinite(source.labelScale)
    ? Math.min(Math.max(source.labelScale, 0.4), 2.5)
    : null;
  const labelMode =
    source.labelMode === "name" || source.labelMode === "hidden" ? source.labelMode : null;
  return {
    doc: {
      version: 1,
      unit: "m",
      ...(labelScale !== null && labelScale !== 1 ? { labelScale } : {}),
      ...(labelMode ? { labelMode } : {}),
      floors
    },
    warnings
  };
}
