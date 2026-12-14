import { afterEach, describe, expect, it, vi } from "vitest";

import {
  FLOORPLAN_DOC_PATHS,
  computeLayerViewBox,
  doorSwingPath,
  edgeSegmentAt,
  loadFloorplanDocument,
  resetFloorplanDocumentCache
} from "../src/features/floorplan/components/geometry-card";
import { type FloorplanRoomGeometry } from "../src/domain/floorplan/types";
import { parseFloorplanDocument } from "../src/domain/floorplan/parse";
import { buildFloorplanGeometry } from "../src/domain/floorplan/layer";
import { roomEntityIds } from "../src/domain/floorplan/geometry";
import type { AreaRegistryEntry } from "../src/types";

const AREAS = [{ area_id: "living", floor_id: "f1", name: "客厅" }] as AreaRegistryEntry[];
const FLOORS = [{ floor_id: "f1", name: "一楼", level: 0 }] as Array<Record<string, unknown>>;

const RECT_ROOM: FloorplanRoomGeometry = {
  roomId: "r",
  name: "客厅",
  areaId: "living",
  outdoor: false,
  labelScale: null,
  floor: null,
  wall: null,
  polygon: [
    [0, 0],
    [4, 0],
    [4, 3],
    [0, 3]
  ],
  bounds: { minX: 0, minY: 0, maxX: 4, maxY: 3 }
};

const DOC = parseFloorplanDocument({
  version: 1,
  unit: "m",
  floors: [
    {
      id: "f1",
      rooms: [{ id: "r", name: "客厅", area: "living", points: [[0, 0], [4, 0], [4, 3], [0, 3]] }],
      doors: [{ id: "d1", at: [2, 0.05], width: 0.9 }]
    }
  ]
});

describe("computeLayerViewBox", () => {
  it("unions room bounds and pads half a meter", () => {
    const { doc } = DOC;
    const [layer] = buildFloorplanGeometry(doc!, AREAS, FLOORS);
    expect(computeLayerViewBox(layer)).toEqual({ minX: -0.5, minY: -0.5, width: 5, height: 4 });
  });

  it("returns null for a floor without rooms", () => {
    const { doc } = parseFloorplanDocument({ version: 1, unit: "m", floors: [{ id: "f9", rooms: [] }] });
    const [layer] = buildFloorplanGeometry(doc!, AREAS, []);
    expect(computeLayerViewBox(layer)).toBeNull();
  });
});

describe("edgeSegmentAt", () => {
  it("centers the opening on the edge at the offset ratio", () => {
    // edge0: [0,0]→[4,0]，t=0.5 → 中心 (2,0)，洞 ±0.45
    expect(edgeSegmentAt(RECT_ROOM, 0, 0.5, 0.9)).toEqual({ x1: 1.55, y1: 0, x2: 2.45, y2: 0 });
  });

  it("clamps the opening so it never pokes past the wall ends", () => {
    // t=0.05 → 中心 (0.2,0)，左端 0.2-0.45 越界，clamp 到 0
    expect(edgeSegmentAt(RECT_ROOM, 0, 0.05, 0.9)).toEqual({ x1: 0, y1: 0, x2: 0.65, y2: 0 });
  });
});

describe("doorSwingPath", () => {
  it("swings the leaf toward the room interior and draws the quarter arc", () => {
    const { doc } = DOC;
    const [layer] = buildFloorplanGeometry(doc!, AREAS, FLOORS);
    const door = layer.doors[0];
    const swing = doorSwingPath(RECT_ROOM, door)!;
    expect(swing).not.toBeNull();
    // 铰链 = 洞起点 (1.55,0)，法向朝质心 (0,1)，叶端 = (1.55,0.9)
    expect(swing.leaf).toEqual([1.55, 0, 1.55, 0.9]);
    // 弧从洞终点 (2.45,0) 扫到叶端 (1.55,0.9)，半径 = 洞宽
    expect(swing.arc).toBe("M 2.45 0 A 0.9 0.9 0 0 1 1.55 0.9");
  });

  it("returns null for an unattached door", () => {
    const door = {
      id: "d",
      at: [9, 9] as [number, number],
      width: 0.9,
      name: null,
      labelScale: null,
      entityId: null,
      roomId: null,
      edgeIndex: null,
      offsetRatio: null
    };
    expect(doorSwingPath(RECT_ROOM, door)).toBeNull();
  });
});

// ---------- 多路径文档加载 ----------

describe("loadFloorplanDocument", () => {
  function resetAndStub(responder: (url: string) => { status: number; body?: unknown }) {
    resetFloorplanDocumentCache();
    const seen: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        // 加载器会给 URL 加防缓存查询串；这里记下去掉查询串的路径，并校验确实带了
        const path = url.split("?")[0];
        seen.push(path);
        expect(url).toMatch(/\?t=\d+$/);
        expect(init?.cache).toBe("no-store");
        const { status, body } = responder(path);
        return { ok: status < 400, status, json: async () => body } as unknown as Response;
      })
    );
    return seen;
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    resetFloorplanDocumentCache();
  });

  it("skips /media/local when no HA auth is available to avoid 401 http.ban warnings", async () => {
    const seen = resetAndStub(() => ({ status: 404 }));
    expect(await loadFloorplanDocument()).toBeNull();
    expect(seen).toEqual(["/local/floorplan.json"]);
  });

  it("falls back to the media-library path using hass.fetchWithAuth when /local has no document", async () => {
    const doc = { version: 1, unit: "m", floors: [] };
    const seen = resetAndStub(() => ({ status: 404 }));
    const authSeen: string[] = [];
    const hass = {
      auth: { accessToken: "tok" },
      fetchWithAuth: vi.fn(async (url: string) => {
        authSeen.push(url.split("?")[0]);
        expect(url).toMatch(/\?t=\d+$/);
        return { ok: true, status: 200, json: async () => doc } as unknown as Response;
      }),
    };
    expect(await loadFloorplanDocument(hass)).toEqual(doc);
    expect(seen).toEqual(["/local/floorplan.json"]);
    expect(authSeen).toEqual(["/media/local/floorplan.json"]);
  });

  it("prefers /local when it serves a document", async () => {
    const doc = { version: 1, unit: "m", floors: [] };
    const seen = resetAndStub((url) =>
      url.startsWith("/local/") ? { status: 200, body: doc } : { status: 404 }
    );
    expect(await loadFloorplanDocument()).toEqual(doc);
    expect(seen).toEqual(["/local/floorplan.json"]);
  });

  it("skips a path whose json cannot parse and falls back to authenticated media path", async () => {
    const doc = { version: 1, unit: "m", floors: [] };
    const seen = resetAndStub(() => ({ status: 200, body: "not json" }));
    const authSeen: string[] = [];
    const hass = {
      auth: { accessToken: "tok" },
      fetchWithAuth: vi.fn(async (url: string) => {
        authSeen.push(url.split("?")[0]);
        return { ok: true, status: 200, json: async () => doc } as unknown as Response;
      }),
    };
    expect(await loadFloorplanDocument(hass)).toEqual(doc);
    expect(seen).toEqual(["/local/floorplan.json"]);
    expect(authSeen).toEqual(["/media/local/floorplan.json"]);
  });
});

describe("roomEntityIds", () => {
  const room = { ...RECT_ROOM, areaId: "bed" };
  const lamp = (id: string, entityId: string | null, at: [number, number]) =>
    ({ id, type: "floor-lamp", name: id, at, rotation: 0, size: null, entityId, lightKind: null, mountHeight: null, labelScale: null, style: null }) as never;
  const layer = { rooms: [room], furniture: [lamp("f1", "light.bed", [1, 1]), lamp("f2", "light.elsewhere", [40, 40]), lamp("f3", null, [1, 1])] } as never;

  it("adds a bound device placed inside the room when HA has not assigned it to any area", () => {
    expect(roomEntityIds("bed", [], layer, () => undefined)).toEqual(["light.bed"]);
  });

  it("defers to HA when the entity already belongs to an area", () => {
    expect(roomEntityIds("bed", [], layer, (entityId) => (entityId === "light.bed" ? "other" : null))).toEqual([]);
    expect(roomEntityIds("bed", ["light.bed"], layer, () => "bed")).toEqual(["light.bed"]);
  });

  it("ignores devices outside the room and unbound decoration", () => {
    expect(roomEntityIds("bed", [], layer, () => null)).toEqual(["light.bed"]);
  });

  it("returns the HA list untouched when the room is not linked to a geometry room", () => {
    expect(roomEntityIds("missing", ["light.x"], layer, () => undefined)).toEqual(["light.x"]);
  });
});
