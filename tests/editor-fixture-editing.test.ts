import { describe, expect, it } from "vitest";

import {
  addDoor,
  addFixtureFurniture,
  addFloor,
  addWindow,
  closeRoom,
  duplicateSelection,
  emptyDocument,
  renameFurniture,
  resizeFurniture,
  rotateFurnitureTo,
  setCategoryLabelScale,
  setObjectLabelScale,
  updateDoor,
  updateWindow
} from "../src/features/floorplan/editor/drawing";
import { parseFloorplanDocument } from "../src/domain/floorplan/parse";
import { buildFloorplanGeometry } from "../src/domain/floorplan/layer";

/** 4×3 的房间 + 一扇门 + 一扇窗 + 一张床，作为编辑用例的公共底座。 */
function seeded() {
  const floor = addFloor(emptyDocument(), { id: "f1", level: 1 })[0];
  const room = closeRoom(floor, "f1", [[0, 0], [4, 0], [4, 3], [0, 3]], "主卧")[0];
  const door = addDoor(room, "f1", [2, 0]);
  const win = addWindow(door, "f1", [2, 3]);
  return addFixtureFurniture(win, "f1", "bed", [2, 1.5]);
}

describe("door / window property editing", () => {
  it("changes door kind, hinge, swing and width, leaving other doors alone", () => {
    const doc = seeded();
    const [next] = updateDoor(doc, "f1", "d-1", { kind: "double", hinge: "end", swing: "out", width: 1.4 });
    const door = next.floors[0].doors![0];
    expect(door).toMatchObject({ kind: "double", hinge: "end", swing: "out", width: 1.4 });
    // 原文档不被改动
    expect(doc.floors[0].doors![0].kind).toBeUndefined();
  });

  it("clamps width / height / sill into sane ranges", () => {
    const doc = seeded();
    const [narrow] = updateDoor(doc, "f1", "d-1", { width: 0.05, height: 9 });
    expect(narrow.floors[0].doors![0].width).toBe(0.4);
    expect(narrow.floors[0].doors![0].height).toBe(3);
    const [wide] = updateWindow(narrow, "f1", "w-1", { width: 99, sill: -1, height: 0.1 });
    expect(wide.floors[0].windows![0]).toMatchObject({ width: 6, sill: 0, height: 0.3 });
  });

  it("drops name and entity keys when set to empty string", () => {
    const doc = seeded();
    const [named] = updateWindow(doc, "f1", "w-1", { name: "落地窗", entity: "cover.x" });
    expect(named.floors[0].windows![0]).toMatchObject({ name: "落地窗", entity: "cover.x" });
    const [cleared] = updateWindow(named, "f1", "w-1", { name: "", entity: "" });
    expect(cleared.floors[0].windows![0]).not.toHaveProperty("name");
    expect(cleared.floors[0].windows![0]).not.toHaveProperty("entity");
  });
});

describe("furniture resize / rotate / rename", () => {
  it("stores an explicit size and clears it back to the catalog default with null", () => {
    const doc = seeded();
    const bedId = doc.floors[0].furniture![0].id!;
    const [bigger] = resizeFurniture(doc, "f1", bedId, [2.4, 3]);
    expect(bigger.floors[0].furniture![0].size).toEqual([2.4, 3]);
    const [reset] = resizeFurniture(bigger, "f1", bedId, null);
    expect(reset.floors[0].furniture![0]).not.toHaveProperty("size");
  });

  it("clamps furniture size to the allowed range", () => {
    const doc = seeded();
    const bedId = doc.floors[0].furniture![0].id!;
    const [tiny] = resizeFurniture(doc, "f1", bedId, [0.01, 100]);
    expect(tiny.floors[0].furniture![0].size).toEqual([0.2, 8]);
  });

  it("rotates to an absolute angle and normalizes it into 0..359", () => {
    const doc = seeded();
    const bedId = doc.floors[0].furniture![0].id!;
    const [rotated] = rotateFurnitureTo(doc, "f1", bedId, -90);
    expect(rotated.floors[0].furniture![0].rotation).toBe(270);
    const [again] = rotateFurnitureTo(rotated, "f1", bedId, 450);
    expect(again.floors[0].furniture![0].rotation).toBe(90);
  });

  it("renames a furniture item and clears the name with an empty string", () => {
    const doc = seeded();
    const bedId = doc.floors[0].furniture![0].id!;
    const [named] = renameFurniture(doc, "f1", bedId, "主卧床");
    expect(named.floors[0].furniture![0].name).toBe("主卧床");
    const [cleared] = renameFurniture(named, "f1", bedId, "");
    expect(cleared.floors[0].furniture![0]).not.toHaveProperty("name");
  });
});

describe("label scale: per object, per category, document default", () => {
  it("writes an object-level scale and removes it when reset to null", () => {
    const doc = seeded();
    const [scaled] = setObjectLabelScale(doc, "f1", { kind: "room", id: "r-1" }, 1.8);
    expect(scaled.floors[0].rooms[0].labelScale).toBe(1.8);
    const [reset] = setObjectLabelScale(scaled, "f1", { kind: "room", id: "r-1" }, null);
    expect(reset.floors[0].rooms[0]).not.toHaveProperty("labelScale");
  });

  it("keeps category scales per kind and drops the labels map when empty", () => {
    const doc = seeded();
    const [rooms] = setCategoryLabelScale(doc, "room", 1.4);
    const [both] = setCategoryLabelScale(rooms, "fixture", 0.8);
    expect(both.labels).toEqual({ room: 1.4, fixture: 0.8 });
    const [back] = setCategoryLabelScale(both, "room", 1);
    expect(back.labels).toEqual({ fixture: 0.8 });
    const [none] = setCategoryLabelScale(back, "fixture", null);
    expect(none).not.toHaveProperty("labels");
  });
});

describe("round trip: new fields survive parse + serialize", () => {
  it("keeps door kind/hinge/swing/name/labelScale/entity and labels map", () => {
    const doc = seeded();
    const [edited] = updateDoor(doc, "f1", "d-1", {
      kind: "sliding",
      hinge: "end",
      swing: "out",
      name: "入户门",
      labelScale: 1.6,
      height: 2.2
    });
    const [withCategory] = setCategoryLabelScale(edited, "room", 1.4);
    const text = JSON.stringify(withCategory);
    const { doc: parsed } = parseFloorplanDocument(JSON.parse(text));

    expect(parsed).not.toBeNull();
    expect(parsed!.floors[0].doors![0]).toMatchObject({
      kind: "sliding",
      hinge: "end",
      swing: "out",
      name: "入户门",
      labelScale: 1.6,
      height: 2.2
    });
    expect(parsed!.labels).toEqual({ room: 1.4 });
  });

  it("keeps window kind and drops unknown enum values", () => {
    const doc = seeded();
    const [edited] = updateWindow(doc, "f1", "w-1", { kind: "casement" });
    const parsed = parseFloorplanDocument(JSON.parse(JSON.stringify(edited))).doc;
    expect(parsed!.floors[0].windows![0].kind).toBe("casement");

    const bogus = JSON.parse(JSON.stringify(edited));
    bogus.floors[0].windows[0].kind = "卫星窗";
    expect(parseFloorplanDocument(bogus).doc!.floors[0].windows![0].kind).toBeUndefined();
  });
});

describe("geometry layer carries the new fixture fields", () => {
  it("passes name / labelScale / entity / kind / hinge through to the layer", () => {
    const doc = seeded();
    const [edited] = updateDoor(doc, "f1", "d-1", {
      kind: "double",
      hinge: "end",
      swing: "out",
      name: "入户门",
      labelScale: 1.5,
      entity: "binary_sensor.front_door"
    });
    const layer = buildFloorplanGeometry(edited, [], [])[0];
    expect(layer.doors[0]).toMatchObject({
      kind: "double",
      hinge: "end",
      swing: "out",
      name: "入户门",
      labelScale: 1.5,
      entityId: "binary_sensor.front_door"
    });
  });

  it("defaults kind/hinge/swing when the document leaves them out", () => {
    const layer = buildFloorplanGeometry(seeded(), [], [])[0];
    expect(layer.doors[0]).toMatchObject({ kind: "single", hinge: "start", swing: "in" });
    expect(layer.windows[0]).toMatchObject({ kind: "fixed" });
  });
});

describe("duplicateSelection：批量复制房间", () => {
  const doc = () =>
    parseFloorplanDocument({
      version: 1,
      unit: "m",
      floors: [
        {
          id: "f1",
          rooms: [
            { id: "r1", name: "客厅", area: "living", points: [[0, 0], [4, 0], [4, 3], [0, 3]] },
            { id: "r2", name: "厨房", points: [[5, 0], [8, 0], [8, 3], [5, 3]] }
          ]
        }
      ]
    }).doc!;

  it("复制多间，副本错开且不继承区域关联", () => {
    const [next, created] = duplicateSelection(doc(), "f1", ["r1", "r2"]);
    expect(created).toHaveLength(2);
    const rooms = next.floors[0].rooms;
    expect(rooms).toHaveLength(4);
    const copy = rooms.find((room) => room.id === created[0])!;
    expect(copy.name).toBe("客厅 副本");
    expect(copy.area).toBeUndefined();
    // 按自身宽度（4m）向右让开半米，副本不压在原件上
    expect(copy.points[0]).toEqual([4.5, 0]);
  });

  it("空输入不动文档", () => {
    const source = doc();
    const [next, created] = duplicateSelection(source, "f1", []);
    expect(created).toEqual([]);
    expect(next).toBe(source);
  });
});
