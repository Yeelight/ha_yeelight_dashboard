import { describe, expect, it } from "vitest";

import { doorPlanSymbol, doorSymbol } from "../src/domain/floorplan/geometry";
import { appearanceSignature } from "../src/domain/floorplan/appearance";
import { parseFloorplanDocument } from "../src/domain/floorplan/parse";
import { buildFloorplanGeometry } from "../src/domain/floorplan/layer";
import type { FloorplanDoorGeometry, FloorplanRoomGeometry } from "../src/domain/floorplan/types";
import {
  addDoor,
  addFixtureFurniture,
  addFloor,
  addWindow,
  applyRoomStyleToAll,
  closeRoom,
  emptyDocument,
  setFloorCeilingHeight,
  updateDoor,
  updateFurnitureStyle,
  updateRoomStyle,
  updateWindow
} from "../src/features/floorplan/editor/drawing";

/** 4×3 的房间：南墙（edgeIndex 2，从 [4,3] 到 [0,3]）上一扇居中的门。 */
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

function door(patch: Partial<FloorplanDoorGeometry> = {}): FloorplanDoorGeometry {
  // state / material / color 由 layer 补默认；这里只补用例没写的几何字段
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

const closeTo = (actual: number, expected: number): void => expect(actual).toBeCloseTo(expected, 5);

/** 两间房 + 门 + 窗 + 一张床，作为文档写操作的公共底座。 */
function seeded() {
  const floor = addFloor(emptyDocument(), { id: "f1", level: 1 })[0];
  const one = closeRoom(floor, "f1", [[0, 0], [4, 0], [4, 3], [0, 3]], "主卧")[0];
  const two = closeRoom(one, "f1", [[4, 0], [8, 0], [8, 3], [4, 3]], "次卧")[0];
  const withDoor = addDoor(two, "f1", [4, 1.5]);
  const withWindow = addWindow(withDoor, "f1", [2, 3]);
  return addFixtureFurniture(withWindow, "f1", "bed", [2, 1.5]);
}

describe("doorPlanSymbol: door state on the 2D plan", () => {
  it("lays a closed leaf flat inside the opening and still sweeps the swing arc from it", () => {
    const symbol = doorPlanSymbol(ROOM, door({ state: "closed" }))!;
    expect(symbol.leaves).toHaveLength(1);
    const [x1, y1, x2, y2] = symbol.leaves[0];
    // 扇的两端都落在洞口线 y=3 上，长度等于洞口宽
    closeTo(y1, 3);
    closeTo(y2, 3);
    closeTo(Math.hypot(x2 - x1, y2 - y1), 0.9);
    // 弧还在：平面图里靠这条弧才认得出是平开门（关着的门 otherwise 只是墙缝里一根线）
    expect(symbol.arcs).toHaveLength(1);
    const open = doorSymbol(ROOM, door())!.leaves[0];
    const numbers = symbol.arcs[0].match(/-?\d+(?:\.\d+)?/g)!.map(Number);
    // M fromX fromY A rx ry 旋转 大弧标志 方向 toX toY
    const [fromX, fromY, radius, , , , , toX, toY] = numbers;
    closeTo(fromX, x2);
    closeTo(fromY, y2);
    closeTo(radius, 0.9);
    closeTo(toX, open[2]);
    closeTo(toY, open[3]);
  });

  it("treats a door without a state as closed (documents saved before states existed)", () => {
    const legacy = { ...door() } as Partial<FloorplanDoorGeometry>;
    delete legacy.state;
    const symbol = doorPlanSymbol(ROOM, legacy as FloorplanDoorGeometry)!;
    expect(symbol.arcs).toHaveLength(1);
    const [, y1, , y2] = symbol.leaves[0];
    closeTo(y1, 3);
    closeTo(y2, 3);
  });

  it("swings an ajar leaf 55° out from the closed position, with an arc", () => {
    const symbol = doorPlanSymbol(ROOM, door({ state: "ajar" }))!;
    expect(symbol.arcs).toHaveLength(1);
    const closed = doorPlanSymbol(ROOM, door({ state: "closed" }))!.leaves[0];
    const open = doorSymbol(ROOM, door())!.leaves[0];
    const tip = [symbol.leaves[0][2], symbol.leaves[0][3]];
    const pivot = [open[0], open[1]];
    const fromClosed = [closed[2] - pivot[0], closed[3] - pivot[1]];
    const fromOpen = [open[2] - pivot[0], open[3] - pivot[1]];
    const cos = (tip[0] - pivot[0]) * fromClosed[0] + (tip[1] - pivot[1]) * fromClosed[1];
    const sin = (tip[0] - pivot[0]) * fromOpen[0] + (tip[1] - pivot[1]) * fromOpen[1];
    const radius = Math.hypot(fromClosed[0], fromClosed[1]);
    closeTo(cos / (radius * radius), Math.cos((55 * Math.PI) / 180));
    closeTo(sin / (radius * radius), Math.sin((55 * Math.PI) / 180));
  });

  it("keeps a fully open door exactly as the classic symbol draws it", () => {
    expect(doorPlanSymbol(ROOM, door({ state: "open" }))).toEqual(doorSymbol(ROOM, door()));
  });

  it("parks a sliding door over the end opposite to the opening", () => {
    const closed = doorPlanSymbol(ROOM, door({ kind: "sliding" }))!;
    // 关着的推拉门：两扇各占一半多一点，首尾相叠
    closeTo(closed.leaves[0][2] - closed.cut.x1, (closed.cut.x2 - closed.cut.x1) * 0.56);
    closeTo(closed.leaves[1][0] - closed.cut.x1, (closed.cut.x2 - closed.cut.x1) * 0.44);

    const openStart = doorPlanSymbol(ROOM, door({ kind: "sliding", state: "open", hinge: "start" }))!;
    // 停靠在起点：两扇都叠到洞口前 56%，后面敞开
    closeTo(openStart.leaves[1][0], openStart.cut.x1);
    closeTo(openStart.leaves[1][2], openStart.leaves[0][2]);

    const openEnd = doorPlanSymbol(ROOM, door({ kind: "sliding", state: "open", hinge: "end" }))!;
    closeTo(openEnd.leaves[0][2], openEnd.cut.x2);
    closeTo(openEnd.leaves[0][0], openEnd.leaves[1][0]);
  });
});

describe("editing appearance fields", () => {
  it("writes door state, material and color, and restores the default color with null", () => {
    const doc = seeded();
    const [next] = updateDoor(doc, "f1", "d-1", { state: "ajar", material: "glass", color: "#AABBCC" });
    expect(next.floors[0].doors![0]).toMatchObject({ state: "ajar", material: "glass", color: "#aabbcc" });
    // 原文档不被改动
    expect(doc.floors[0].doors![0]).not.toHaveProperty("state");

    const [reset] = updateDoor(next, "f1", "d-1", { color: null });
    expect(reset.floors[0].doors![0]).not.toHaveProperty("color");
    // 只动了颜色：开启状态与材质原样保留
    expect(reset.floors[0].doors![0]).toMatchObject({ state: "ajar", material: "glass" });
  });

  it("drops values that are not real states, materials or colors", () => {
    const doc = seeded();
    const [next] = updateDoor(doc, "f1", "d-1", {
      state: "broken" as never,
      material: "gold" as never,
      color: "red"
    });
    const saved = next.floors[0].doors![0];
    expect(saved).not.toHaveProperty("state");
    expect(saved).not.toHaveProperty("material");
    expect(saved).not.toHaveProperty("color");
  });

  it("never gives a window frame a glass material", () => {
    const doc = seeded();
    const [glass] = updateWindow(doc, "f1", "w-1", { material: "glass" as never });
    expect(glass.floors[0].windows![0]).not.toHaveProperty("material");
    const [wood] = updateWindow(doc, "f1", "w-1", { material: "wood", color: "#5b4636" });
    expect(wood.floors[0].windows![0]).toMatchObject({ material: "wood", color: "#5b4636" });
  });

  it("replaces a furniture style whole, slot by slot, and clears it with null", () => {
    const doc = seeded();
    const [styled] = updateFurnitureStyle(doc, "f1", "fu-1", {
      body: { color: "#6b4f3a", material: "wood" },
      soft: { color: "#d9d2c5", material: "fabric" }
    });
    expect(styled.floors[0].furniture![0].style).toEqual({
      body: { color: "#6b4f3a", material: "wood" },
      soft: { color: "#d9d2c5", material: "fabric" }
    });
    const [cleared] = updateFurnitureStyle(styled, "f1", "fu-1", null);
    expect(cleared.floors[0].furniture![0]).not.toHaveProperty("style");
  });

  it("patches floor and wall separately; null restores one of them", () => {
    const doc = seeded();
    const [tiled] = updateRoomStyle(doc, "r-1", { floor: { material: "tile", color: "#dddddd" } });
    expect(tiled.floors[0].rooms[0].floor).toEqual({ material: "tile", color: "#dddddd" });
    expect(tiled.floors[0].rooms[0]).not.toHaveProperty("wall");

    const [painted] = updateRoomStyle(tiled, "r-1", { wall: { material: "wallpaper", color: "#eadfcb" } });
    expect(painted.floors[0].rooms[0].wall).toEqual({ material: "wallpaper", color: "#eadfcb" });
    // 这次没传 floor：地板原样保留
    expect(painted.floors[0].rooms[0].floor).toEqual({ material: "tile", color: "#dddddd" });

    const [back] = updateRoomStyle(painted, "r-1", { floor: null });
    expect(back.floors[0].rooms[0]).not.toHaveProperty("floor");
    expect(back.floors[0].rooms[0].wall).toEqual({ material: "wallpaper", color: "#eadfcb" });
    // 另一间房全程不受影响
    expect(back.floors[0].rooms[1]).not.toHaveProperty("floor");
  });

  it("applies one room's floor and wall to every other room and reports how many changed", () => {
    const styled = updateRoomStyle(seeded(), "r-1", { floor: { material: "carpet", color: "#c9bfae" } })[0];
    const [next, changed] = applyRoomStyleToAll(styled, "r-1");
    expect(changed).toBe(1);
    expect(next.floors[0].rooms[1].floor).toEqual({ material: "carpet", color: "#c9bfae" });
    // 再套一次：没有房间需要改，文档原样返回
    const [again, againChanged] = applyRoomStyleToAll(next, "r-1");
    expect(againChanged).toBe(0);
    expect(again).toBe(next);
  });

  it("clamps the ceiling height and drops it when it is back to the default", () => {
    const doc = seeded();
    expect(setFloorCeilingHeight(doc, "f1", 9)[0].floors[0].ceilingHeight).toBe(4.5);
    expect(setFloorCeilingHeight(doc, "f1", 2)[0].floors[0].ceilingHeight).toBe(2.2);
    expect(setFloorCeilingHeight(doc, "f1", Number.NaN)[0]).toBe(doc);
    const tall = setFloorCeilingHeight(doc, "f1", 3.1)[0];
    expect(tall.floors[0].ceilingHeight).toBe(3.1);
    expect(setFloorCeilingHeight(tall, "f1", 2.7)[0].floors[0]).not.toHaveProperty("ceilingHeight");
  });
});

describe("appearance survives a save / reload round trip", () => {
  it("keeps every appearance field through the strict document parser", () => {
    const doc = updateRoomStyle(
      updateFurnitureStyle(
        updateDoor(seeded(), "f1", "d-1", { state: "open", material: "paint", color: "#f1ede6" })[0],
        "f1",
        "fu-1",
        { body: { color: "#6b4f3a" } }
      )[0],
      "r-1",
      { floor: { material: "stone" }, wall: { material: "wood", color: "#d3b891" } }
    )[0];
    const reloaded = parseFloorplanDocument(JSON.parse(JSON.stringify(doc))).doc;
    expect(reloaded).toEqual(doc);
  });

  it("changes the 3D cache key whenever geometry or appearance changes, and only then", () => {
    const layer = buildFloorplanGeometry(seeded(), [], [])[0];
    const same = buildFloorplanGeometry(parseFloorplanDocument(JSON.parse(JSON.stringify(seeded()))).doc, [], [])[0];
    expect(appearanceSignature(same)).toBe(appearanceSignature(layer));

    const doorOpen = buildFloorplanGeometry(updateDoor(seeded(), "f1", "d-1", { state: "open" })[0], [], [])[0];
    expect(appearanceSignature(doorOpen)).not.toBe(appearanceSignature(layer));

    const tileFloor = buildFloorplanGeometry(
      updateRoomStyle(seeded(), "r-1", { floor: { material: "tile" } })[0],
      [],
      []
    )[0];
    expect(appearanceSignature(tileFloor)).not.toBe(appearanceSignature(layer));
  });
});
