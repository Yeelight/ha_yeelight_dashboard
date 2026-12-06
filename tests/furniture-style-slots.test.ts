import { describe, expect, test } from "vitest";
import { FURNITURE_CATALOG, LIGHT_CATALOG } from "../src/domain/floorplan/catalog";
import { FURNITURE_STYLE_SLOTS, styleSlotsOf } from "../src/domain/floorplan/style-slots";
import { buildModel } from "../src/features/floorplan/components/model-registry";

describe("furniture style slots", () => {
  test("matches the slots the 3D models actually use", () => {
    for (const category of FURNITURE_CATALOG) {
      const used = new Set(
        buildModel(category.key, {
          width: category.size[0],
          depth: category.size[1],
          height: category.height
        }).map((part) => part.slot)
      );
      expect(new Set(FURNITURE_STYLE_SLOTS[category.key]), category.key).toEqual(used);
    }
    for (const light of LIGHT_CATALOG) expect(FURNITURE_STYLE_SLOTS[light.key], light.key).toEqual(["body"]);
  });

  test("every catalog key is listed and unknown types fall back to the body slot", () => {
    const keys = [...FURNITURE_CATALOG.map((category) => category.key), ...LIGHT_CATALOG.map((light) => light.key)];
    for (const key of keys) expect(FURNITURE_STYLE_SLOTS[key], key).toBeDefined();
    expect(styleSlotsOf("not-a-type")).toEqual(["body"]);
    expect(styleSlotsOf("bed")).toEqual(["body", "soft"]);
  });
});
