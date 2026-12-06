import { describe, expect, it } from "vitest";

import { fixtureFootprint, furnitureCategory, lightCategory } from "../src/domain/floorplan/catalog";

describe("fixtureFootprint", () => {
  it("keeps the size written in the document", () => {
    expect(fixtureFootprint({ type: "sofa", size: [2.4, 1.1] })).toEqual([2.4, 1.1]);
  });

  it("falls back to the catalog default when the document has no size", () => {
    // 右键「尺寸复位」后 size 被删掉：仪表盘 2D、编辑器 2D、3D 必须给出同一个答案
    const [w, d] = fixtureFootprint({ type: "sofa", size: null });
    expect([w, d]).toEqual(furnitureCategory("sofa").size);
    expect(w).not.toBe(0.8);
  });

  it("ignores a broken size instead of drawing a zero-sized or infinite object", () => {
    expect(fixtureFootprint({ type: "bed", size: [0, 2] })).toEqual(furnitureCategory("bed").size);
    expect(fixtureFootprint({ type: "bed", size: [Number.NaN, 2] })).toEqual(furnitureCategory("bed").size);
  });

  it("uses the light catalog for lights, whichever field carries the light key", () => {
    const expected = lightCategory("downlight")!.size;
    expect(fixtureFootprint({ type: "ceiling", size: null, lightKind: "downlight" })).toEqual(expected);
    expect(fixtureFootprint({ type: "ceiling", light: "downlight" })).toEqual(expected);
  });

  it("falls back to the generic object for unknown keys", () => {
    expect(fixtureFootprint({ type: "not-a-real-type", size: null })).toEqual(furnitureCategory("other").size);
  });
});
