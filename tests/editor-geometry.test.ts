import { describe, expect, it } from "vitest";

import {
  addDoor,
  addFixtureFurniture,
  addFloor,
  addWindow,
  assignRoom,
  closeRoom,
  deleteFixture,
  deleteFloor,
  deleteRoom,
  duplicateRoom,
  findAlignGuide,
  moveFixture,
  moveVertex,
  nearestEdge,
  nextId,
  rotateFurniture,
  roomBounds,
  slideFixtureOnWall,
  translateSelection,
  viewBoxFromImage
} from "../src/features/floorplan/editor/drawing";
import { emptyDocument } from "../src/features/floorplan/editor/drawing";
import { FloorplanDocument } from "../src/domain/floorplan/types";

const EMPTY = emptyDocument();

describe("editor geometry helpers", () => {
  it("generates unique in-floor ids by prefix", () => {
    expect(nextId("r", [])).toBe("r-1");
    expect(nextId("r", ["r-1"])).toBe("r-2");
    expect(nextId("r", ["r-1", "r-3"])).toBe("r-2");
    expect(nextId("r", ["r-1", "r-2", "r-3"])).toBe("r-4");
  });

  it("computes image viewBox in meters from pixels-per-meter", () => {
    const box = viewBoxFromImage({ widthPx: 2000, heightPx: 1000, ppm: 100 });
    expect(box).toEqual({ width: 20, height: 10 });
    expect(viewBoxFromImage(null)).toBeNull();
  });

  it("rejects rooms with fewer than 3 points", () => {
    const seed = addFloor(EMPTY, { id: "f1", level: 1 })[0];
    const [doc, error] = closeRoom(seed, "f1", [[0, 0], [1, 0]]);
    expect(doc).toBe(seed);
    expect(error).toMatchObject({ code: "too_few_points" });
  });

  it("closes a room with generated id and optional name/area, immutably", () => {
    const seed = addFloor(EMPTY, { id: "f1", level: 1 })[0];
    const [doc] = closeRoom(seed, "f1", [[0, 0], [4, 0], [4, 3], [0, 3]], "客厅", "area-1");
    expect(doc).not.toBe(seed);
    expect(doc.floors[0].rooms).toEqual([
      { id: "r-1", name: "客厅", area: "area-1", points: [[0, 0], [4, 0], [4, 3], [0, 3]] }
    ]);
  });

  it("moves a vertex in place without mutating the source document", () => {
    const seed = addFloor(EMPTY, { id: "f1", level: 1 })[0];
    const [withRoom] = closeRoom(seed, "f1", [[0, 0], [4, 0], [4, 3], [0, 3]]);
    const [doc] = moveVertex(withRoom, "f1", "r-1", 1, [5, 0]);
    expect(doc.floors[0].rooms[0].points[1]).toEqual([5, 0]);
    expect(withRoom.floors[0].rooms[0].points[1]).toEqual([4, 0]);
  });

  it("renames and reassigns an area", () => {
    const seed = addFloor(EMPTY, { id: "f1", level: 1 })[0];
    const [withRoom] = closeRoom(seed, "f1", [[0, 0], [4, 0], [4, 3], [0, 3]], "房间");
    const [doc] = assignRoom(withRoom, "f1", "r-1", { name: "主卧", area: "area-9" });
    expect(doc.floors[0].rooms[0]).toMatchObject({ name: "主卧", area: "area-9" });
  });

  it("flags a room as outdoor and clears it again without leaving the key behind", () => {
    const seed = addFloor(EMPTY, { id: "f1", level: 1 })[0];
    const [withRoom] = closeRoom(seed, "f1", [[0, 0], [4, 0], [4, 3], [0, 3]], "房间");
    expect(withRoom.floors[0].rooms[0]).not.toHaveProperty("outdoor");
    const [outdoor] = assignRoom(withRoom, "f1", "r-1", { name: "阳台", outdoor: true });
    expect(outdoor.floors[0].rooms[0]).toMatchObject({ name: "阳台", outdoor: true });
    // 源文档不可变
    expect(withRoom.floors[0].rooms[0]).not.toHaveProperty("outdoor");
    const [cleared] = assignRoom(outdoor, "f1", "r-1", { outdoor: false });
    expect(cleared.floors[0].rooms[0]).not.toHaveProperty("outdoor");
    // 只改名不碰户外标记
    const [renamed] = assignRoom(outdoor, "f1", "r-1", { name: "生活阳台" });
    expect(renamed.floors[0].rooms[0]).toMatchObject({ name: "生活阳台", outdoor: true });
  });

  it("adds doors and windows with defaults", () => {
    const seed = addFloor(EMPTY, { id: "f1", level: 1 })[0];
    const withDoor = addDoor(seed, "f1", [2, 0]);
    expect(withDoor.floors[0].doors).toEqual([{ id: "d-1", at: [2, 0], width: 0.9 }]);
    const withWindow = addWindow(withDoor, "f1", [2, 3]);
    expect(withWindow.floors[0].windows).toEqual([
      { id: "w-1", at: [2, 3], width: 1.2, height: 1.4, sill: 0.9 }
    ]);
  });

  it("moves and rotates fixtures, wrapping rotation into 0-359", () => {
    const seed = addFloor(EMPTY, { id: "f1", level: 1 })[0];
    const withFurniture: FloorplanDocument = {
      ...seed,
      floors: [
        {
          ...seed.floors[0],
          furniture: [{ id: "fu-1", type: "bed", at: [1, 1], rotation: 350, size: [1.6, 2] }]
        }
      ]
    };
    const [moved] = moveFixture(withFurniture, "f1", "furniture", "fu-1", [2, 2]);
    expect(moved.floors[0].furniture![0].at).toEqual([2, 2]);
    const [rotated] = rotateFurniture(moved, "f1", "fu-1", 20);
    expect(rotated.floors[0].furniture![0].rotation).toBe(10);
  });

  it("deletes rooms and fixtures", () => {
    const seed = addFloor(EMPTY, { id: "f1", level: 1 })[0];
    const withRoom = closeRoom(seed, "f1", [[0, 0], [4, 0], [4, 3], [0, 3]])[0];
    const [withoutRoom] = deleteRoom(withRoom, "f1", "r-1");
    expect(withoutRoom.floors[0].rooms).toEqual([]);
    const [withoutDoor] = deleteFixture(withRoom, "f1", "door", "missing");
    expect(withoutDoor).toBe(withRoom);
  });

  it("adds floors with incrementing level and deletes floors", () => {
    const [withF1] = addFloor(EMPTY, { id: "f1" });
    const [withF2] = addFloor(withF1, { id: "2f" });
    expect(withF2.floors.map((f) => f.level)).toEqual([1, 2]);
    const [backToOne] = deleteFloor(withF2, "2f");
    expect(backToOne.floors.length).toBe(1);
  });

  it("finds the nearest polygon edge within tolerance", () => {
    const polygon: [number, number][] = [[0, 0], [4, 0], [4, 3], [0, 3]];
    const hit = nearestEdge(polygon, [2, -0.05], 0.3);
    expect(hit).toEqual({ edgeIndex: 0, t: 0.5, dist: 0.05 });
    expect(nearestEdge(polygon, [2, -0.5], 0.3)).toBeNull();
    expect(nearestEdge(polygon, [2, 3.1], 0.3)).toEqual({ edgeIndex: 2, t: 0.5, dist: 0.1 });
  });
});

describe("slideFixtureOnWall", () => {
  function seed() {
    const withFloor = addFloor(EMPTY, { id: "f1", level: 1 })[0];
    const [withRoom] = closeRoom(withFloor, "f1", [[0, 0], [5, 0], [5, 4], [0, 4]]);
    return addDoor(withRoom, "f1", [2.5, 0]);
  }

  it("projects a dragged door onto the nearest wall and clamps it away from corners", () => {
    const doc = seed();
    const door = doc.floors[0].doors![0];
    // 鼠标拖到墙外侧 0.2m（容差内）：投影回墙上，y 回到 0
    expect(slideFixtureOnWall(doc, "f1", "door", door.id!, [2.5, -0.2])).toEqual([2.5, 0]);
    // 拖到墙角外：夹住半个门宽 0.45
    expect(slideFixtureOnWall(doc, "f1", "door", door.id!, [-0.1, -0.1])).toEqual([0.45, 0]);
  });

  it("returns null when the pointer is far from any wall so the caller keeps the door in place", () => {
    const doc = seed();
    const door = doc.floors[0].doors![0];
    expect(slideFixtureOnWall(doc, "f1", "door", door.id!, [2.5, 2])).toBeNull();
  });

  it("snaps to the adjacent wall when dragged around a corner", () => {
    const doc = seed();
    const door = doc.floors[0].doors![0];
    // 鼠标贴着右墙（x=5.1）：应吸附到右墙而不是留在上墙
    expect(slideFixtureOnWall(doc, "f1", "door", door.id!, [5.1, 2])).toEqual([5, 2]);
  });
});

describe("duplicateRoom", () => {
  it("copies the polygon with an offset, drops the area link and names it 副本", () => {
    const withFloor = addFloor(EMPTY, { id: "f1", level: 1 })[0];
    const [withRoom] = closeRoom(withFloor, "f1", [[0, 0], [3, 0], [3, 3], [0, 3]]);
    const linked = assignRoom(withRoom, "f1", "r-1", { name: "主卧", area: "bedroom" })[0];
    const [next, id] = duplicateRoom(linked, "f1", "r-1", [5, 0]);
    expect(id).toBe("r-2");
    const copy = next.floors[0].rooms[1];
    expect(copy.area).toBeUndefined();
    expect(copy.name).toBe("主卧 副本");
    expect(copy.points).toEqual([[5, 0], [8, 0], [8, 3], [5, 3]]);
    expect(next.floors[0].rooms[0]).toBe(linked.floors[0].rooms[0]);
  });
});

describe("translateSelection", () => {
  it("moves rooms with the doors/windows on their walls and the furniture inside", () => {
    const withFloor = addFloor(EMPTY, { id: "f1", level: 1 })[0];
    const [withRoom] = closeRoom(withFloor, "f1", [[0, 0], [4, 0], [4, 4], [0, 4]]);
    const [withDoor] = [addDoor(withRoom, "f1", [2, 0])];
    const withFurniture = addFixtureFurniture(withDoor, "f1", "bed", [1, 1]);
    const next = translateSelection(withFurniture, "f1", [{ kind: "room", id: "r-1" }], [10, 0]);
    const floor = next.floors[0];
    expect(floor.rooms[0].points[0]).toEqual([10, 0]);
    expect(floor.doors![0].at).toEqual([12, 0]);
    // 家具不在选择里就不动
    expect(floor.furniture![0].at).toEqual([1, 1]);
  });

  it("moves only the picked fixtures when no room is selected", () => {
    const withFloor = addFloor(EMPTY, { id: "f1", level: 1 })[0];
    const [withRoom] = closeRoom(withFloor, "f1", [[0, 0], [4, 0], [4, 4], [0, 4]]);
    const withDoor = addDoor(withRoom, "f1", [2, 0]);
    const next = translateSelection(withDoor, "f1", [{ kind: "door", id: withDoor.floors[0].doors![0].id! }], [0, 1]);
    expect(next.floors[0].doors![0].at).toEqual([2, 1]);
    expect(next.floors[0].rooms[0].points[0]).toEqual([0, 0]);
  });
});

describe("findAlignGuide", () => {
  it("returns the nearest edge/centre alignment within tolerance", () => {
    const moving = { minX: 3.04, minY: 0.5, maxX: 6.04, maxY: 3.3 };
    const others = [{ minX: 0, minY: 0, maxX: 3, maxY: 4 }];
    const guide = findAlignGuide(moving, others, 0.1);
    expect(guide).toEqual({ axis: "x", pos: 3, offset: -0.04 });
    expect(findAlignGuide(moving, others, 0.01)).toBeNull();
  });

  it("prefers the axis with the smaller offset", () => {
    const moving = { minX: 2.95, minY: 0.02, maxX: 5.95, maxY: 3.02 };
    const others = [{ minX: 0, minY: 0, maxX: 3, maxY: 4 }];
    expect(findAlignGuide(moving, others, 0.1)?.axis).toBe("y");
  });
});

describe("roomBounds", () => {
  it("returns the axis-aligned bounds of a room", () => {
    const withFloor = addFloor(EMPTY, { id: "f1", level: 1 })[0];
    const [withRoom] = closeRoom(withFloor, "f1", [[1, 2], [3, 2], [3, 5], [1, 5]]);
    expect(roomBounds(withRoom.floors[0].rooms[0])).toEqual({ minX: 1, minY: 2, maxX: 3, maxY: 5 });
  });
});
