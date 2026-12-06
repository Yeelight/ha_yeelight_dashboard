// 素材库的纯函数：搜索、分类栏、分类回落、最近使用。
// 模板部分（图标网格）靠浏览器断言，这里只锁住「搜得到、分得对、选得回来」。
import { describe, expect, it } from "vitest";

import { furnitureByGroup, LIGHT_CATALOG } from "../src/domain/floorplan/catalog";
import {
  libraryCategories,
  LIBRARY_RECENT_LIMIT,
  normalizeQuery,
  pushRecent,
  resolveCategory,
  searchLibrary
} from "../src/features/floorplan/editor/library-render";

const totalFurniture = furnitureByGroup().reduce((sum, bucket) => sum + bucket.items.length, 0);

describe("furniture library search", () => {
  it("finds by part of the Chinese label", () => {
    const keys = searchLibrary("沙发").map((item) => item.key);
    expect(keys).toContain("sofa");
    expect(keys.length).toBeGreaterThan(1);
    expect(keys.every((key) => !LIGHT_CATALOG.some((light) => light.key === key))).toBe(true);
  });

  it("matches the catalog key, with hyphens typed as spaces", () => {
    expect(searchLibrary("smart switch").map((item) => item.key)).toContain("smart-switch");
    expect(searchLibrary("smart-switch").map((item) => item.key)).toContain("smart-switch");
  });

  it("requires every word to match", () => {
    // 「双人」单独能搜到双人床和双人沙发；加上「沙发」后只剩双人沙发
    expect(searchLibrary("双人").map((item) => item.key)).toEqual(expect.arrayContaining(["bed", "loveseat"]));
    expect(searchLibrary("双人 沙发").map((item) => item.key)).toEqual(["loveseat"]);
  });

  it("returns nothing for a blank query instead of the whole catalog", () => {
    expect(searchLibrary("   ")).toEqual([]);
  });

  it("searches lights too", () => {
    expect(searchLibrary("吸顶灯").map((item) => item.key)).toContain("ceiling");
  });

  it("caps very broad queries", () => {
    expect(searchLibrary("灯").length).toBeLessThanOrEqual(60);
  });
});

describe("furniture library categories", () => {
  it("always lists lights and every furniture group, and never loses an item", () => {
    const categories = libraryCategories({ recent: [], roomName: null });
    expect(categories.map((category) => category.id)).not.toContain("recent");
    expect(categories.map((category) => category.id)).not.toContain("fit");
    expect(categories.find((category) => category.id === "light")?.items.length).toBe(LIGHT_CATALOG.length);
    const furniture = categories.flatMap((category) => category.items).filter((item) => !item.light);
    expect(furniture.length).toBe(totalFurniture);
  });

  it("recommends by room name and keeps the group order of the catalog", () => {
    const categories = libraryCategories({ recent: [], roomName: "主卧" });
    const fit = categories.find((category) => category.id === "fit");
    expect(fit?.label).toBe("适合 · 卧室");
    expect(fit?.items.length).toBeGreaterThan(0);
    // 适合栏排在全量分组之前：选中房间时先看到常用件
    expect(categories[0].id).toBe("fit");
  });

  it("shows recently used items first and drops unknown keys", () => {
    const categories = libraryCategories({ recent: ["sofa", "no-such-type", "ceiling"], roomName: null });
    expect(categories[0].id).toBe("recent");
    expect(categories[0].items.map((item) => item.key)).toEqual(["sofa", "ceiling"]);
  });

  it("gives each category a label, a short name and an icon that exists", () => {
    for (const category of libraryCategories({ recent: [], roomName: null })) {
      expect(category.label.length).toBeGreaterThan(0);
      expect(category.short.length).toBeGreaterThan(0);
      expect(category.items.some((item) => item.key === category.icon)).toBe(true);
    }
  });
});

describe("furniture library category selection", () => {
  const categories = libraryCategories({ recent: ["sofa"], roomName: "主卧" });

  it("honours an explicit choice", () => {
    expect(resolveCategory(categories, "light", "bed")?.id).toBe("light");
  });

  it("falls back to the room recommendation, then recent, when the choice no longer exists", () => {
    expect(resolveCategory(categories, "", "bed")?.id).toBe("fit");
    const noRoom = libraryCategories({ recent: ["sofa"], roomName: "神秘空间" });
    expect(resolveCategory(noRoom, "fit", "bed")?.id).toBe("recent");
  });

  it("opens on the group holding the current type when there is nothing more specific", () => {
    const bare = libraryCategories({ recent: [], roomName: null });
    expect(resolveCategory(bare, "", "bed")?.id).toBe("sleeping");
    expect(resolveCategory(bare, "", "ceiling")?.id).toBe("light");
  });

  it("returns null rather than throwing when there are no categories at all", () => {
    expect(resolveCategory([], "", "bed")).toBeNull();
  });
});

describe("furniture library recents", () => {
  it("puts the newest first, removes the duplicate and caps the list", () => {
    expect(pushRecent(["bed", "sofa"], "sofa")).toEqual(["sofa", "bed"]);
    const capped = pushRecent(Array.from({ length: 30 }, (_, index) => `type-${index}`), "sofa");
    expect(capped.length).toBe(LIBRARY_RECENT_LIMIT);
    expect(capped[0]).toBe("sofa");
  });
});

describe("furniture library query normalisation", () => {
  it("lowercases, trims and treats hyphens and underscores as spaces", () => {
    expect(normalizeQuery("  Smart-Switch ")).toBe("smart switch");
    expect(normalizeQuery("smart_switch")).toBe("smart switch");
  });
});
