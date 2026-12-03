import { describe, expect, it } from "vitest";

import { parseFloorplanDocument } from "../src/domain/floorplan/parse";
import { findRoomsWithoutArea, hasAnyAreaAssignment } from "../src/domain/floorplan/validate";
import { FloorplanDocument } from "../src/domain/floorplan/types";

function docWith(rooms: Array<{ id: string; name: string; area?: string; outdoor?: boolean }>): FloorplanDocument {
  return {
    version: 1,
    unit: "m",
    floors: [
      {
        id: "l1",
        rooms: rooms.map((room) => ({
          id: room.id,
          name: room.name,
          ...(room.area === undefined ? {} : { area: room.area }),
          ...(room.outdoor ? { outdoor: true } : {}),
          points: [
            [0, 0],
            [4, 0],
            [4, 3],
            [0, 3]
          ]
        }))
      }
    ]
  };
}

describe("floorplan area assignment validation", () => {
  it("lists every room that has no area", () => {
    const doc = docWith([
      { id: "living", name: "客厅", area: "ke_ting" },
      { id: "study", name: "书房" },
      { id: "yard", name: "院子" }
    ]);
    expect(findRoomsWithoutArea(doc).map((room) => room.roomName)).toEqual(["书房", "院子"]);
    expect(hasAnyAreaAssignment(doc)).toBe(true);
  });

  it("does not require an area for outdoor rooms", () => {
    const doc = docWith([
      { id: "living", name: "客厅", area: "ke_ting" },
      { id: "balcony", name: "阳台", outdoor: true },
      { id: "study", name: "书房" }
    ]);
    expect(findRoomsWithoutArea(doc).map((room) => room.roomName)).toEqual(["书房"]);
  });

  it("treats an empty or blank area as unassigned", () => {
    // 编辑器里选过又清空的情况会留下空字符串，语义等同没关联。
    const doc = docWith([
      { id: "living", name: "客厅", area: "" },
      { id: "study", name: "书房", area: "   " }
    ]);
    expect(findRoomsWithoutArea(doc)).toHaveLength(2);
    expect(hasAnyAreaAssignment(doc)).toBe(false);
  });

  it("flags a document with no assignment at all", () => {
    // 中文注释里说明这个组合必须被拦下——全零户型图等于白画。
    const doc = docWith([{ id: "living", name: "客厅" }]);
    expect(hasAnyAreaAssignment(doc)).toBe(false);
    expect(findRoomsWithoutArea(doc)).toEqual([{ floorId: "l1", roomId: "living", roomName: "客厅" }]);
  });

  it("returns nothing when every room is assigned", () => {
    const doc = docWith([
      { id: "living", name: "客厅", area: "ke_ting" },
      { id: "study", name: "书房", area: "shu_fang" }
    ]);
    expect(findRoomsWithoutArea(doc)).toEqual([]);
  });

  it("sees rooms across every floor, not just the first one", () => {
    const doc: FloorplanDocument = {
      version: 1,
      unit: "m",
      floors: [
        { id: "l1", rooms: [{ id: "a", name: "客厅", area: "ke_ting", points: [[0, 0], [3, 0], [3, 3]] }] },
        { id: "l2", rooms: [{ id: "b", name: "主卧", points: [[0, 0], [3, 0], [3, 3]] }] }
      ]
    };
    expect(findRoomsWithoutArea(doc)).toEqual([{ floorId: "l2", roomId: "b", roomName: "主卧" }]);
  });

  it("works on a document that came back from the parser", () => {
    const parsed = parseFloorplanDocument(
      docWith([
        { id: "living", name: "客厅", area: "ke_ting" },
        { id: "store", name: "储藏" }
      ])
    );
    expect(parsed.doc).not.toBeNull();
    expect(findRoomsWithoutArea(parsed.doc as FloorplanDocument).map((room) => room.roomName)).toEqual(["储藏"]);
  });
});
