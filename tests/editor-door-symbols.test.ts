import { describe, expect, it } from "vitest";

import { doorSymbol, windowSymbol } from "../src/domain/floorplan/geometry";
import type { FloorplanDoorGeometry, FloorplanRoomGeometry, FloorplanWindowGeometry } from "../src/domain/floorplan/types";

/** 4×3 的房间：底边 y=3 是"南墙"，顶边 y=0 是"北墙"，门装在南墙上方便断言朝内。 */
const ROOM: FloorplanRoomGeometry = {
  roomId: "r-1",
  name: "客厅",
  areaId: null,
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

/** 南墙（edgeIndex 2，从 [4,3] 到 [0,3]）上一扇居中的门。 */
function door(patch: Partial<FloorplanDoorGeometry> = {}): FloorplanDoorGeometry {
  return {
    id: "d-1",
    at: [3, 3],
    width: 0.9,
    roomId: "r-1",
    edgeIndex: 2,
    offsetRatio: 0.25,
    name: null,
    labelScale: null,
    entityId: null,
    kind: "single",
    hinge: "start",
    swing: "in",
    height: null,
    ...patch
  } as FloorplanDoorGeometry;
}

function window(patch: Partial<FloorplanWindowGeometry> = {}): FloorplanWindowGeometry {
  return {
    id: "w-1",
    at: [3, 3],
    width: 1.2,
    roomId: "r-1",
    edgeIndex: 2,
    offsetRatio: 0.25,
    name: null,
    labelScale: null,
    entityId: null,
    kind: "fixed",
    height: 1.4,
    sill: 0.9,
    ...patch
  } as FloorplanWindowGeometry;
}

describe("door symbols", () => {
  it("single door: one leaf, one arc, and a cut through the wall", () => {
    const symbol = doorSymbol(ROOM, door())!;
    expect(symbol.leaves).toHaveLength(1);
    expect(symbol.arcs).toHaveLength(1);
    expect(symbol.cut.y1).toBe(3);
    expect(symbol.cut.y2).toBe(3);
  });

  it("double door: two leaves and two arcs meeting in the middle", () => {
    const symbol = doorSymbol(ROOM, door({ kind: "double" }))!;
    expect(symbol.leaves).toHaveLength(2);
    expect(symbol.arcs).toHaveLength(2);
  });

  it("sliding door: two parallel offset panels and no swing arc", () => {
    const symbol = doorSymbol(ROOM, door({ kind: "sliding" }))!;
    expect(symbol.leaves).toHaveLength(2);
    expect(symbol.arcs).toHaveLength(0);
    // 两扇板不在同一条线上：错位平行才是推拉门的语言
    expect(symbol.leaves[0][1]).not.toBe(symbol.leaves[1][1]);
  });

  it("opening: only cuts the wall, draws no leaf", () => {
    const symbol = doorSymbol(ROOM, door({ kind: "opening" }))!;
    expect(symbol.leaves).toHaveLength(0);
    expect(symbol.arcs).toHaveLength(0);
  });

  it("flipping the hinge moves the pivot to the other end of the opening", () => {
    const start = doorSymbol(ROOM, door({ hinge: "start" }))!;
    const end = doorSymbol(ROOM, door({ hinge: "end" }))!;
    expect(start.leaves[0][0]).not.toBe(end.leaves[0][0]);
  });

  it("swinging outward mirrors the leaf to the outside of the room", () => {
    const inward = doorSymbol(ROOM, door({ swing: "in" }))!;
    const outward = doorSymbol(ROOM, door({ swing: "out" }))!;
    // 南墙的室内在 y<3 一侧：内开叶尖 y 更小，外开叶尖 y 更大
    expect(inward.leaves[0][3]).toBeLessThan(outward.leaves[0][3]);
  });

  it("returns null for a door that is not attached to this room", () => {
    expect(doorSymbol(ROOM, door({ roomId: null, edgeIndex: null, offsetRatio: null }))).toBeNull();
    expect(doorSymbol(ROOM, door({ roomId: "r-9" }))).toBeNull();
  });
});

describe("window symbols", () => {
  it("fixed window: two parallel panes on both sides of the wall, no arc", () => {
    const symbol = windowSymbol(ROOM, window())!;
    expect(symbol.arcs).toHaveLength(0);
    expect(symbol.frames.length).toBeGreaterThanOrEqual(2);
  });

  it("sliding window: two offset panes with end caps", () => {
    const symbol = windowSymbol(ROOM, window({ kind: "sliding" }))!;
    expect(symbol.leaves).toHaveLength(2);
    expect(symbol.frames.length).toBeGreaterThanOrEqual(4);
  });

  it("casement window: a pane plus a swing arc", () => {
    const symbol = windowSymbol(ROOM, window({ kind: "casement" }))!;
    expect(symbol.arcs).toHaveLength(1);
    expect(symbol.leaves.length).toBeGreaterThanOrEqual(1);
  });

  it("opening: cuts the wall and draws nothing else", () => {
    const symbol = windowSymbol(ROOM, window({ kind: "opening" }))!;
    expect(symbol.leaves).toHaveLength(0);
    expect(symbol.arcs).toHaveLength(0);
    expect(symbol.frames).toHaveLength(0);
  });
});
