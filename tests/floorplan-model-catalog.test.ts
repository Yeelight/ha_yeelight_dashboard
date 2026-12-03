import { describe, expect, it } from "vitest";

import { FURNITURE_CATALOG, FURNITURE_GROUP_LABEL, FurnitureGroup, furnitureCategory, furnitureByGroup, roomFurnitureHint, similarFurniture } from "../src/domain/floorplan/catalog";
import { buildModel } from "../src/features/floorplan/components/model-registry";
import { furnitureSymbol } from "../src/features/floorplan/components/plan-2d";
import type { ModelSize } from "../src/features/floorplan/components/furniture-models";

const size: ModelSize = { width: 1, depth: 0.5, height: 1 };

describe("floorplan model catalog", () => {
  it("has unique keys and non-empty labels for every entry", () => {
    const keys = FURNITURE_CATALOG.map((entry) => entry.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(FURNITURE_CATALOG.every((entry) => entry.label.trim().length > 0)).toBe(true);
  });

  it("covers every declared group with at least a handful of entries", () => {
    const groups = Object.keys(FURNITURE_GROUP_LABEL) as FurnitureGroup[];
    expect(groups.length).toBeGreaterThanOrEqual(20);
    for (const group of groups) {
      const count = FURNITURE_CATALOG.filter((entry) => entry.group === group).length;
      expect(count, `group ${group} is too small`).toBeGreaterThanOrEqual(6);
    }
    // 编辑器下拉按组展示：返回的分组顺序与标签表一致，且一条不丢
    const byGroup = furnitureByGroup();
    expect(byGroup.map((group) => group.group)).toEqual(groups);
    expect(byGroup.reduce((sum, group) => sum + group.items.length, 0)).toBe(FURNITURE_CATALOG.length);
  });

  it("every catalog key (except other) resolves to a real multi-part model", () => {
    // 平铺件（地毯/地垫/草坪）天然只有一层，不要求多零件
    const flat = new Set(["rug", "bath-mat", "play-mat", "yoga-mat", "lawn"]);
    const degenerate: string[] = [];
    for (const entry of FURNITURE_CATALOG) {
      if (entry.key === "other" || flat.has(entry.key)) continue;
      const parts = buildModel(entry.key, size);
      if (parts.length < 2) degenerate.push(entry.key);
    }
    expect(degenerate, `single-part models: ${degenerate.join(", ")}`).toEqual([]);
  });

  it("every catalog key has positive size and height", () => {
    const bad = FURNITURE_CATALOG.filter((entry) => !(entry.size[0] > 0 && entry.size[1] > 0 && entry.height > 0));
    expect(bad.map((entry) => entry.key)).toEqual([]);
  });

  it("wall / ceiling mounted entries carry a mount height", () => {
    const missing = FURNITURE_CATALOG.filter((entry) => entry.mount && !(typeof entry.mountHeight === "number" && entry.mountHeight > 0));
    expect(missing.map((entry) => entry.key)).toEqual([]);
  });

  it("every catalog entry declares a finish (3D base colour / 2D fill)", () => {
    // 没标 finish 的品类在 3D 里会掉回同一个木色，整屋家具看起来像一套积木
    const missing = FURNITURE_CATALOG.filter((entry) => !entry.finish);
    expect(missing.map((entry) => entry.key)).toEqual([]);
  });

  it("every catalog key draws a 2D symbol with internal detail", () => {
    // 平铺件（地毯/地垫/草皮/平台）本来就是一个色块；贴墙的薄条设备（门磁/窗帘轨道）是一个细条，都算合格
    const FLAT = new Set(["rug", "bath-mat", "play-mat", "yoga-mat", "lawn", "deck", "other"]);
    const bare: string[] = [];
    const flat = (value: unknown): string => {
      if (value == null || typeof value === "number" || typeof value === "string") return String(value ?? "");
      if (Array.isArray(value)) return value.map(flat).join("");
      const template = value as { strings?: readonly string[]; values?: unknown[] };
      if (template.strings) return template.strings.map((part, index) => part + flat(template.values?.[index])).join("");
      return "";
    };
    for (const entry of FURNITURE_CATALOG) {
      if (FLAT.has(entry.key)) continue;
      const html = flat(furnitureSymbol(entry.key, 1, 1, entry.size[0], entry.size[1], 0.008));
      const elements = (html.match(/<(rect|circle|line|path|polygon|ellipse)\b/g) ?? []).length;
      const deviceBar = /class="fp-device"/.test(html);
      if (elements <= 1 && !deviceBar) bare.push(entry.key);
    }
    expect(bare).toEqual([]);
  });

  it("covers HA device classes as smart-home entries", () => {
    const mustHave = [
      "smart-switch",
      "smart-plug",
      "curtain",
      "blind",
      "shutter",
      "garage-opener",
      "motion-sensor",
      "door-sensor",
      "smoke-alarm",
      "gas-alarm",
      "co2-sensor",
      "air-sensor",
      "smart-lock",
      "camera",
      "vacuum",
      "alarm-panel",
      "siren",
      "thermostat",
      "robot-mower",
      "water-valve",
      "gas-valve",
      "smart-speaker",
      "smart-display",
      "pet-feeder",
      "wifi-ap",
      "intercom",
      "ir-hub"
    ];
    expect(mustHave.filter((key) => furnitureCategory(key).key !== key)).toEqual([]);
  });
});

describe("roomFurnitureHint / similarFurniture", () => {
  it("maps room names to the groups that room usually needs", () => {
    expect(roomFurnitureHint("主卧")?.groups[0]).toBe("sleeping");
    expect(roomFurnitureHint("厨房")?.groups.slice(0, 2)).toEqual(["kitchen", "appliance"]);
    expect(roomFurnitureHint("主卫")?.groups[0]).toBe("bathroom");
    expect(roomFurnitureHint("南阳台")?.label).toBe("户外");
    expect(roomFurnitureHint("书房")?.groups[0]).toBe("office");
    expect(roomFurnitureHint("神秘空间")).toBeNull();
    expect(roomFurnitureHint("")).toBeNull();
  });

  it("returns same-group items within ±20% size as the similar family", () => {
    const sofa = furnitureCategory("sofa");
    const family = similarFurniture("sofa");
    expect(family.length).toBeGreaterThan(0);
    for (const item of family) {
      expect(item.group).toBe(sofa.group);
      expect(item.key).not.toBe("sofa");
      expect(Math.abs(item.size[0] - sofa.size[0]) / sofa.size[0]).toBeLessThanOrEqual(0.2);
    }
    expect(similarFurniture("nope-xyz")).toEqual([]);
  });
});
