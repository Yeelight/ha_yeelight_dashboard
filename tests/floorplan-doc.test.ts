import { describe, expect, it } from "vitest";

import { parseFloorplanDocument } from "../src/domain/floorplan/parse";
import { buildFloorplanGeometry } from "../src/domain/floorplan/layer";

const AREAS = [
  { area_id: "living", floor_id: "f1", name: "客厅" },
  { area_id: "study", floor_id: "f1", name: "书房" },
  { area_id: "yard", floor_id: null, name: "院子" }
] as Parameters<typeof buildFloorplanGeometry>[1];

const FLOORS = [
  { floor_id: "f1", name: "一楼", level: 0 },
  { floor_id: "f2", name: "二楼", level: 1 }
] as Array<Record<string, unknown>>;

const MIN_DOC = {
  version: 1,
  unit: "m",
  floors: [
    {
      id: "f1",
      rooms: [{ id: "r-living", name: "客厅", area: "living", points: [[0, 0], [4, 0], [4, 3], [0, 3]] }]
    }
  ]
};

describe("parseFloorplanDocument", () => {
  it("accepts a minimal valid document", () => {
    const { doc, warnings } = parseFloorplanDocument(MIN_DOC);
    expect(doc).not.toBeNull();
    expect(doc!.floors).toHaveLength(1);
    expect(doc!.floors[0].rooms[0].area).toBe("living");
    expect(warnings).toHaveLength(0);
  });

  it("rejects unknown versions and non-meter units", () => {
    expect(parseFloorplanDocument({ ...MIN_DOC, version: 2 }).doc).toBeNull();
    expect(parseFloorplanDocument({ ...MIN_DOC, unit: "cm" }).doc).toBeNull();
    expect(parseFloorplanDocument(null).doc).toBeNull();
    expect(parseFloorplanDocument({}).doc).toBeNull();
  });

  it("drops degenerate rooms with warnings and keeps the rest", () => {
    const { doc, warnings } = parseFloorplanDocument({
      ...MIN_DOC,
      floors: [
        {
          id: "f1",
          rooms: [
            { id: "bad", points: [[0, 0], [1, 1]] },
            { points: [[0, 0], [4, 0], [4, 3], [0, 3]] }
          ]
        }
      ]
    });
    expect(doc!.floors[0].rooms).toHaveLength(1);
    expect(doc!.floors[0].rooms[0].id).toMatch(/^r-/);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("bad");
  });

  it("auto-assigns missing room ids and tolerates loose floors", () => {
    const { doc } = parseFloorplanDocument({
      version: 1,
      unit: "m",
      floors: [{ id: "f1", rooms: [{ points: [[0, 0], [4, 0], [4, 3], [0, 3]] }] }, "junk", null]
    });
    expect(doc!.floors).toHaveLength(1);
    expect(doc!.floors[0].rooms[0].id).toMatch(/^r-/);
  });

  it("keeps the first room and warns on duplicate ids within one floor", () => {
    const { doc, warnings } = parseFloorplanDocument({
      version: 1,
      unit: "m",
      floors: [
        {
          id: "f1",
          rooms: [
            { id: "dup", points: [[0, 0], [4, 0], [4, 3], [0, 3]] },
            { id: "dup", points: [[9, 0], [12, 0], [12, 3], [9, 3]] }
          ]
        }
      ]
    });
    expect(doc!.floors[0].rooms).toHaveLength(1);
    expect(doc!.floors[0].rooms[0].points[0]).toEqual([0, 0]);
    expect(warnings.some((w) => w.includes("dup"))).toBe(true);
  });

  it("allows the same room id on different floors", () => {
    const { doc, warnings } = parseFloorplanDocument({
      version: 1,
      unit: "m",
      floors: [
        { id: "f1", rooms: [{ id: "dup", points: [[0, 0], [4, 0], [4, 3], [0, 3]] }] },
        { id: "f2", rooms: [{ id: "dup", points: [[0, 0], [4, 0], [4, 3], [0, 3]] }] }
      ]
    });
    expect(doc!.floors).toHaveLength(2);
    expect(doc!.floors.every((floor) => floor.rooms[0].id === "dup")).toBe(true);
    expect(warnings).toHaveLength(0);
  });

  it("clamps labelScale and keeps 1 off the document", () => {
    expect(parseFloorplanDocument({ ...MIN_DOC, labelScale: 0.1 }).doc!.labelScale).toBe(0.4);
    expect(parseFloorplanDocument({ ...MIN_DOC, labelScale: 3 }).doc!.labelScale).toBe(2.5);
    expect(parseFloorplanDocument({ ...MIN_DOC, labelScale: 1.3 }).doc!.labelScale).toBe(1.3);
    // 1 是默认值：不落键，导出的 JSON 保持干净。
    expect(parseFloorplanDocument({ ...MIN_DOC, labelScale: 1 }).doc!.labelScale).toBeUndefined();
    expect(parseFloorplanDocument({ ...MIN_DOC, labelScale: "big" }).doc!.labelScale).toBeUndefined();
  });

  it("accepts only name/hidden label modes and keeps full off the document", () => {
    expect(parseFloorplanDocument({ ...MIN_DOC, labelMode: "name" }).doc!.labelMode).toBe("name");
    expect(parseFloorplanDocument({ ...MIN_DOC, labelMode: "hidden" }).doc!.labelMode).toBe("hidden");
    expect(parseFloorplanDocument({ ...MIN_DOC, labelMode: "full" }).doc!.labelMode).toBeUndefined();
    expect(parseFloorplanDocument({ ...MIN_DOC, labelMode: "tiny" }).doc!.labelMode).toBeUndefined();
  });
});

describe("buildFloorplanGeometry", () => {
  it("parses null documents to empty geometry", () => {
    expect(buildFloorplanGeometry(null, AREAS, FLOORS)).toEqual([]);
  });

  it("resolves rooms with bounds, matched HA floor and area link", () => {
    const { doc } = parseFloorplanDocument(MIN_DOC);
    const layers = buildFloorplanGeometry(doc!, AREAS, FLOORS);
    expect(layers).toHaveLength(1);
    expect(layers[0]).toMatchObject({ docFloorId: "f1", haFloorId: "f1", haFloorName: "一楼" });
    const room = layers[0].rooms[0];
    expect(room.areaId).toBe("living");
    expect(room.bounds).toEqual({ minX: 0, minY: 0, maxX: 4, maxY: 3 });
    // 老文档没有 outdoor 键：按室内处理，不是 undefined
    expect(room.outdoor).toBe(false);
  });

  it("keeps the outdoor flag through parse and geometry, ignoring non-boolean values", () => {
    const { doc } = parseFloorplanDocument({
      ...MIN_DOC,
      floors: [
        {
          id: "f1",
          rooms: [
            { ...MIN_DOC.floors[0].rooms[0], outdoor: true },
            { id: "r-study", name: "书房", area: "study", outdoor: "yes", points: [[4, 0], [7, 0], [7, 3], [4, 3]] }
          ]
        }
      ]
    });
    const layers = buildFloorplanGeometry(doc!, AREAS, FLOORS);
    expect(layers[0].rooms.map((room) => [room.roomId, room.outdoor])).toEqual([
      ["r-living", true],
      ["r-study", false]
    ]);
  });

  it("matches floors by level when the document id is unknown to HA", () => {
    const { doc } = parseFloorplanDocument({
      version: 1,
      unit: "m",
      floors: [
        {
          id: "ground",
          level: 0,
          rooms: [{ points: [[0, 0], [4, 0], [4, 3], [0, 3]] }]
        }
      ]
    });
    const [layer] = buildFloorplanGeometry(doc!, AREAS, FLOORS);
    expect(layer.haFloorId).toBe("f1");
  });

  it("keeps unmatched floors with haFloorId null instead of dropping them", () => {
    const { doc } = parseFloorplanDocument({
      version: 1,
      unit: "m",
      floors: [{ id: "attic", level: 7, rooms: [{ points: [[0, 0], [1, 0], [1, 1], [0, 1]] }] }]
    });
    const [layer] = buildFloorplanGeometry(doc!, AREAS, FLOORS);
    expect(layer.haFloorId).toBeNull();
  });

  it("snaps doors to the nearest room edge and records the offset ratio", () => {
    const { doc } = parseFloorplanDocument({
      ...MIN_DOC,
      floors: [
        {
          id: "f1",
          rooms: [{ id: "r", points: [[0, 0], [4, 0], [4, 3], [0, 3]] }],
          doors: [{ id: "d1", at: [2, 0.05], width: 0.9 }]
        }
      ]
    });
    const [layer] = buildFloorplanGeometry(doc!, AREAS, FLOORS);
    const door = layer.doors[0];
    expect(door.roomId).toBe("r");
    expect(door.edgeIndex).toBe(0);
    expect(door.offsetRatio).toBeCloseTo(0.5, 5);
  });

  it("marks unattached doors instead of guessing a wall", () => {
    const { doc } = parseFloorplanDocument({
      ...MIN_DOC,
      floors: [{ id: "f1", rooms: [{ points: [[0, 0], [4, 0], [4, 3], [0, 3]] }], doors: [{ id: "d1", at: [9, 9], width: 0.9 }] }]
    });
    const [layer] = buildFloorplanGeometry(doc!, AREAS, FLOORS);
    expect(layer.doors[0].roomId).toBeNull();
    expect(layer.doors[0].edgeIndex).toBeNull();
  });

  it("snaps fixtures exactly on the 0.3m tolerance and refuses just beyond it", () => {
    const { doc } = parseFloorplanDocument({
      ...MIN_DOC,
      floors: [
        {
          id: "f1",
          rooms: [{ id: "r", points: [[0, 0], [4, 0], [4, 3], [0, 3]] }],
          doors: [
            { id: "on-edge", at: [0.3, 1.5], width: 0.9 },
            { id: "off-edge", at: [0.35, 1.5], width: 0.9 }
          ]
        }
      ]
    });
    const [layer] = buildFloorplanGeometry(doc!, AREAS, FLOORS);
    const [onEdge, offEdge] = layer.doors;
    // 恰好 0.3m = 容差内（<= 语义），吸附左边（edgeIndex 3: [0,3]→[0,0]），t = (3-1.5)/3
    expect(onEdge.roomId).toBe("r");
    expect(onEdge.edgeIndex).toBe(3);
    expect(onEdge.offsetRatio).toBeCloseTo(0.5, 5);
    expect(offEdge.roomId).toBeNull();
    expect(offEdge.edgeIndex).toBeNull();
  });
});

describe("editor room label size", () => {
  it("scales with the room short side and the label multiplier, clamped", async () => {
    const { roomLabelSizeM } = await import("../src/features/floorplan/editor/canvas-render");
    const room = (minX: number, minY: number, maxX: number, maxY: number) =>
      ({
        roomId: "r",
        name: "x",
        areaId: null,
        polygon: [
          [minX, minY],
          [maxX, minY],
          [maxX, maxY],
          [minX, maxY]
        ],
        bounds: { minX, minY, maxX, maxY }
      }) as Parameters<typeof roomLabelSizeM>[0];
    // 3m 短边 → 0.36m；4m 以上不再放大
    expect(roomLabelSizeM(room(0, 0, 6, 3))).toBe(0.36);
    expect(roomLabelSizeM(room(0, 0, 6, 5))).toBe(0.36);
    // 1.2m 短边的小间 → 0.144m，不会撑满
    expect(roomLabelSizeM(room(0, 0, 1.2, 4))).toBe(0.144);
    // 极小间夹到 0.14m 下限；倍率线性叠加
    expect(roomLabelSizeM(room(0, 0, 0.5, 0.5))).toBe(0.14);
    expect(roomLabelSizeM(room(0, 0, 6, 3), 0.5)).toBe(0.18);
  });
});
