import { describe, expect, it } from "vitest";

import { type FloorplanDocument, type FloorplanPoint } from "../src/domain/floorplan/types";
import { parseFloorplanDocument } from "../src/domain/floorplan/parse";
import { addFloor, autoLinkRooms, closeRoom } from "../src/features/floorplan/editor/drawing";

const square: FloorplanPoint[] = [
  [0, 0],
  [4, 0],
  [4, 4],
  [0, 4]
];

function docWithRooms(names: Array<string | undefined>): FloorplanDocument {
  let doc: FloorplanDocument = { version: 1, unit: "m", floors: [] };
  doc = addFloor(doc, { id: "f1", level: 0 })[0];
  names.forEach((name) => {
    const [next, error] = closeRoom(doc, "f1", square, name);
    if (error) throw new Error(error.code);
    doc = next;
  });
  return doc;
}

const AREAS = [
  { id: "ke_ting", name: "客厅" },
  { id: "chu_fang", name: "厨房" },
  { id: "yang_tai", name: "阳台" }
];

describe("autoLinkRooms", () => {
  it("links rooms whose name equals an HA area (case/whitespace insensitive) and reports the count", () => {
    const [linked, report] = autoLinkRooms(docWithRooms([" 客厅 ", "Kitchen"]), AREAS, () => null);
    const rooms = linked.floors[0].rooms;
    expect(rooms[0].area).toBe("ke_ting");
    expect(rooms[1].area).toBeUndefined();
    expect(report).toEqual({ areaMatches: 1, outdoorMarks: 0 });
  });

  it("never overrides an area that is already set", () => {
    let doc = docWithRooms(["客厅"]);
    doc.floors[0].rooms[0].area = "chu_fang";
    const [linked, report] = autoLinkRooms(doc, AREAS, () => null);
    expect(linked.floors[0].rooms[0].area).toBe("chu_fang");
    expect(report.areaMatches).toBe(0);
  });

  it("marks balcony-like names as outdoor without touching indoor rooms", () => {
    const [linked, report] = autoLinkRooms(docWithRooms(["主卧", "南阳台", "Balcony"]), AREAS, () => null);
    const rooms = linked.floors[0].rooms;
    expect(rooms[0].outdoor).toBeUndefined();
    expect(rooms[1].outdoor).toBe(true);
    expect(rooms[2].outdoor).toBe(true);
    expect(report.outdoorMarks).toBe(2);
    // 精确匹配不猜 "南阳台"→"阳台"：户外标记与区域关联互不干扰，宁可让用户手选
    expect(rooms[1].area).toBeUndefined();
  });

  it("falls back to the caller's matcher but only accepts areas that exist", () => {
    const [linked, report] = autoLinkRooms(docWithRooms(["起居室"]), AREAS, () => "ghost");
    expect(linked.floors[0].rooms[0].area).toBeUndefined();
    expect(report.areaMatches).toBe(0);
    const [ok] = autoLinkRooms(docWithRooms(["起居室"]), AREAS, () => "ke_ting");
    expect(ok.floors[0].rooms[0].area).toBe("ke_ting");
  });

  it("leaves a manual outdoor flag alone even when the name changes later", () => {
    let doc = docWithRooms(["书房"]);
    doc.floors[0].rooms[0].outdoor = true;
    const [linked] = autoLinkRooms(doc, AREAS, () => null);
    expect(linked.floors[0].rooms[0].outdoor).toBe(true);
  });
});

describe("floor name", () => {
  it("addFloor stores the name and parse round-trips it", () => {
    const doc = addFloor({ version: 1, unit: "m", floors: [] }, { id: "f1", level: 0, name: "1F" })[0];
    expect(doc.floors[0].name).toBe("1F");
    const parsed = parseFloorplanDocument(JSON.parse(JSON.stringify(doc)));
    expect(parsed.doc?.floors[0].name).toBe("1F");
  });

  it("addFloor without a name does not emit a name key", () => {
    const doc = addFloor({ version: 1, unit: "m", floors: [] }, { id: "f1" })[0];
    expect(JSON.parse(JSON.stringify(doc)).floors[0]).not.toHaveProperty("name");
  });
});
