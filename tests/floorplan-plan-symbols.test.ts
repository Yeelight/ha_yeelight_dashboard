import { describe, expect, it } from "vitest";

import { FURNITURE_CATALOG, LIGHT_CATALOG } from "../src/domain/floorplan/catalog";
import { furnitureSymbol } from "../src/features/floorplan/components/plan-2d";
import { LIGHT_SYMBOL_KEYS, lightSymbol } from "../src/features/floorplan/components/plan-symbols-light";

/** 把 lit 模板结果拍平成最终写进 DOM 的字符串（和现有 catalog 测试同一套办法） */
function flat(value: unknown): string {
  if (value == null || typeof value === "number" || typeof value === "string") return String(value ?? "");
  if (Array.isArray(value)) return value.map(flat).join("");
  const template = value as { strings?: readonly string[]; values?: unknown[] };
  if (template.strings) return template.strings.map((part, index) => part + flat(template.values?.[index])).join("");
  return "";
}

const SHAPE = /<(path|rect|circle|ellipse|line|polygon|polyline)\b/g;

/** 符号里的图元数量（不含外层的 <g>） */
const elementCount = (html: string): number => (html.match(SHAPE) ?? []).length;

/** 平铺件（地毯、地垫、草皮、平台）本来就只是一层铺层，细部只有一道虚线内框 */
const FLAT = new Set(["rug", "bath-mat", "play-mat", "yoga-mat", "lawn", "deck"]);

/** 智能设备走的是设备符号（面板 / 圆点），不是家具符号，只要求它有形状和特征 */
const isSmartDevice = (key: string): boolean => FURNITURE_CATALOG.find((entry) => entry.key === key)?.group === "smart";

describe("2D plan symbols", () => {
  const rendered = new Map<string, string>();
  for (const entry of FURNITURE_CATALOG) {
    rendered.set(entry.key, flat(furnitureSymbol(entry.key, 1, 1, entry.size[0], entry.size[1], 0.008)));
  }
  for (const entry of LIGHT_CATALOG) {
    rendered.set(entry.key, flat(furnitureSymbol(entry.key, 1, 1, entry.size[0], entry.size[1], 0.008, entry.key)));
  }

  it("draws a symbol for every furniture and light key in the catalog", () => {
    const keys = [...FURNITURE_CATALOG.map((entry) => entry.key), ...LIGHT_CATALOG.map((entry) => entry.key)];
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) {
      const html = rendered.get(key) ?? "";
      if (!isSmartDevice(key)) expect(html, key).toContain('class="fp-sym"');
      expect(elementCount(html), key).toBeGreaterThan(0);
    }
  });

  it("covers every light key with a plan symbol (ring + cross / strip)", () => {
    expect([...LIGHT_SYMBOL_KEYS].sort()).toEqual(LIGHT_CATALOG.map((entry) => entry.key).sort());
    for (const key of LIGHT_SYMBOL_KEYS) {
      const html = rendered.get(key) ?? "";
      expect(html, key).toContain("fp-light-fixture");
      expect(elementCount(html), key).toBeGreaterThanOrEqual(2);
    }
  });

  it("never writes NaN or undefined into an attribute", () => {
    for (const [key, html] of rendered) {
      expect(html, key).not.toMatch(/NaN|undefined|Infinity/);
      if (!isSmartDevice(key)) {
        // 线宽走样式表（--fp-sym-hair），家具/灯具符号里不出现内联 stroke-width
        expect(html, key).not.toContain("stroke-width");
      }
    }
  });

  it("gives every furniture type internal detail (not a bare box)", () => {
    // 细部：结构线 / 零件面 / 特征点 / 灯芯 / 光芒 / 虚线，至少占一样
    const DETAIL = /fp-furniture-line|fp-furniture-part|fp-furniture-dot|fp-light-fixture-core|fp-light-ray|fp-sym-dash/;
    for (const [key, html] of rendered) {
      if (isSmartDevice(key)) {
        // 设备符号沿用原有的画法（面板 + 按键、圆 + 点、贴墙细条），不在这次家具符号的范围内
        expect(elementCount(html), key).toBeGreaterThanOrEqual(1);
        continue;
      }
      expect(elementCount(html), `${key} (flat: ${FLAT.has(key)})`).toBeGreaterThanOrEqual(2);
      expect(html, key).toMatch(DETAIL);
    }
  });

  it("keeps each symbol under the element budget (grids merge into one path)", () => {
    for (const [key, html] of rendered) expect(elementCount(html), key).toBeLessThanOrEqual(30);
  });

  it("still draws something for tiny, zero and invalid sizes", () => {
    const sizes: Array<[number, number]> = [
      [0.05, 0.05],
      [0.05, 3],
      [3, 0.02],
      [0, 0],
      [Number.NaN, 0.6],
      [0.6, Number.POSITIVE_INFINITY],
      [-1, 0.6]
    ];
    for (const key of ["bed", "sofa", "wardrobe", "kitchen-sink", "toilet", "tree", "stove", "curtain", "rug", "pendant", "light-strip", "smart-switch", "no-such-type"]) {
      for (const [w, d] of sizes) {
        const html = flat(furnitureSymbol(key, 1, 1, w, d, 0.008, key === "pendant" || key === "light-strip" ? key : null));
        if (!isSmartDevice(key)) expect(html, `${key} ${w}x${d}`).toContain('class="fp-sym"');
        expect(html, `${key} ${w}x${d}`).not.toMatch(/NaN|undefined|Infinity/);
        expect(elementCount(html), `${key} ${w}x${d}`).toBeGreaterThan(0);
      }
    }
  });

  it("falls back to a plain footprint for unknown types and borrows a known shape by name", () => {
    const unknown = flat(furnitureSymbol("no-such-type", 0, 0, 1, 0.5, 0.008));
    expect(unknown).toContain("fp-furniture");
    expect(elementCount(unknown)).toBe(1);

    const borrowed = flat(furnitureSymbol("special-bed", 0, 0, 2, 1.6, 0.008));
    expect(borrowed).toBe(flat(furnitureSymbol("bed", 0, 0, 2, 1.6, 0.008)));
    expect(flat(furnitureSymbol("corner-table", 0, 0, 1.2, 0.6, 0.008))).toBe(flat(furnitureSymbol("table", 0, 0, 1.2, 0.6, 0.008)));
  });

  it("renders legacy fixtures that only carry a lightKind", () => {
    const legacy = flat(furnitureSymbol("light", 0, 0, 0.4, 0.4, 0.008, "pendant"));
    expect(legacy).toBe(flat(furnitureSymbol("pendant", 0, 0, 0.4, 0.4, 0.008)));
    expect(typeof lightSymbol("not-a-light", 0.4, 0.4)).toBe("symbol");
    // 非法尺寸也钳到 1cm 照画，不会写出 NaN / Infinity
    expect(flat(lightSymbol("ceiling", Number.NaN, 0))).not.toMatch(/NaN|undefined|Infinity/);
    expect(elementCount(flat(lightSymbol("ceiling", Number.NaN, 0)))).toBeGreaterThan(0);
  });
});
