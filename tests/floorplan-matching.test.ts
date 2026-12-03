import { describe, expect, it } from "vitest";

import { nameSimilarity, suggestBindings, type MatchCandidate } from "../src/domain/floorplan/matching";
import type { FloorplanDocFurniture } from "../src/domain/floorplan/types";

const item = (patch: Partial<FloorplanDocFurniture> & Pick<FloorplanDocFurniture, "id" | "type" | "at">): FloorplanDocFurniture => patch;

const candidates: MatchCandidate[] = [
  { entityId: "light.ke_ting_diao_deng", name: "客厅吊灯", domain: "light", areaId: "ke_ting" },
  { entityId: "light.ke_ting_deng_dai", name: "客厅灯带", domain: "light", areaId: "ke_ting" },
  { entityId: "light.chu_fang", name: "厨房灯", domain: "light", areaId: "chu_fang" },
  { entityId: "cover.chuang_lian", name: "客厅窗帘", domain: "cover", areaId: "ke_ting" },
  { entityId: "binary_sensor.motion", name: "客厅人体传感器", domain: "binary_sensor", areaId: "ke_ting" },
  { entityId: "switch.socket", name: "插座", domain: "switch", areaId: null }
];

describe("nameSimilarity", () => {
  it("ignores common suffixes so 吊灯 and 客厅吊灯 still match", () => {
    expect(nameSimilarity("吊灯", "客厅吊灯")).toBe(0.7);
    expect(nameSimilarity("客厅吊灯", "客厅吊灯")).toBe(1);
  });
  it("returns 0 for unrelated names", () => {
    expect(nameSimilarity("沙发", "厨房灯")).toBe(0);
  });
});

describe("suggestBindings", () => {
  it("binds by room when the room has exactly one entity of that domain", () => {
    const result = suggestBindings(
      [item({ id: "lamp-kitchen", type: "ceiling", light: "ceiling", at: [6, 2] })],
      () => "chu_fang",
      candidates,
      new Set()
    );
    expect(result).toEqual([
      { furnitureId: "lamp-kitchen", entityId: "light.chu_fang", reason: "area", score: 1 }
    ]);
  });

  it("refuses to guess between two same-domain entities in one room", () => {
    const result = suggestBindings(
      [item({ id: "lamp-living", type: "ceiling", light: "ceiling", at: [2, 2] })],
      () => "ke_ting",
      candidates,
      new Set()
    );
    // 客厅有两盏灯（吊灯、灯带），没有名称线索时不该乱绑
    expect(result).toEqual([]);
  });

  it("uses the name to disambiguate within a room", () => {
    const result = suggestBindings(
      [item({ id: "lamp-living", type: "ceiling", light: "ceiling", name: "吊灯", at: [2, 2] })],
      () => "ke_ting",
      candidates,
      new Set()
    );
    expect(result[0]?.entityId).toBe("light.ke_ting_diao_deng");
    expect(result[0]?.reason).toBe("both");
  });

  it("only offers entities of a domain the device kind accepts", () => {
    const result = suggestBindings(
      [item({ id: "curtain", type: "curtain-motor", at: [2, 0] }), item({ id: "sensor", type: "motion-sensor", at: [1, 1] })],
      () => "ke_ting",
      candidates,
      new Set()
    );
    expect(result.map((entry) => entry.entityId)).toEqual(["cover.chuang_lian", "binary_sensor.motion"]);
  });

  it("skips entities already bound to another fixture and already-bound items", () => {
    const result = suggestBindings(
      [
        item({ id: "a", type: "ceiling", light: "ceiling", at: [6, 2] }),
        item({ id: "b", type: "ceiling", light: "ceiling", at: [6, 3] })
      ],
      () => "chu_fang",
      candidates,
      new Set(["light.chu_fang"])
    );
    expect(result).toEqual([]);
  });

  it("leaves items without any candidate unmatched", () => {
    const result = suggestBindings([item({ id: "x", type: "camera", at: [0, 0] })], () => null, candidates, new Set());
    expect(result).toEqual([]);
  });
});
