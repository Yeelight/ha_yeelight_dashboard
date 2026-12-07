import { describe, expect, it } from "vitest";

import { applyCanvasPreset, presetMatches, sameOverrides, withPresetOverrides, type CanvasPresetKey } from "../src/shared/layout/canvas-presets";
import { withCanvasGridOptions } from "../src/features/cards/grid-options";
import type { LovelaceCardConfig } from "../src/types";

function card(kind: string, key: string, extra: Partial<LovelaceCardConfig> = {}): LovelaceCardConfig {
  return withCanvasGridOptions({ type: `custom:yeelight-dashboard-${kind}-card`, view_layout: { key }, ...extra });
}

const floating = (key: string): LovelaceCardConfig => ({ type: "custom:yeelight-dashboard-onboarding-card", view_layout: { key, floating: true } });

/** panel 档总览在验证容器里的真实卡序：向导卡（浮动）+ 主视觉 + 灯光 + 房间 + 提醒。 */
function overviewCards(): LovelaceCardConfig[] {
  return [
    floating("overview.onboarding"),
    card("hero", "overview.hero"),
    card("light", "overview.lights"),
    card("rooms", "overview.rooms"),
    card("notice", "overview.notice")
  ];
}

function boxesOf(layouts: Array<{ key: string; x: number; y: number; w: number; h: number }>) {
  return Object.fromEntries(layouts.map((layout) => [layout.key, layout]));
}

function assertNoOverlap(layouts: Array<{ key: string; x: number; y: number; w: number; h: number }>): void {
  for (const [index, a] of layouts.entries()) {
    for (const b of layouts.slice(index + 1)) {
      const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
      expect(apart, `${a.key} overlaps ${b.key}`).toBe(true);
    }
  }
}

describe("canvas layout presets", () => {
  it("only ever writes cards that exist on the page and never touches floating cards", () => {
    for (const preset of ["top", "left", "right", "wide", "compact"] as const) {
      const result = applyCanvasPreset(preset, overviewCards());
      const known = new Set(["overview.hero", "overview.lights", "overview.rooms", "overview.notice"]);
      expect(Object.keys(result.overrides).every((key) => known.has(key))).toBe(true);
      expect(result.layouts.some((layout) => layout.key === "overview.onboarding")).toBe(false);
      assertNoOverlap(result.layouts);
    }
  });

  it("top is the default placement: full-width hero over two half-width columns, nothing to store", () => {
    const result = applyCanvasPreset("top", overviewCards());
    const boxes = boxesOf(result.layouts);
    expect(boxes["overview.hero"]).toMatchObject({ x: 0, y: 0, w: 12, h: 5 });
    expect(boxes["overview.lights"]).toMatchObject({ x: 0, y: 5, w: 6 });
    expect(boxes["overview.rooms"]).toMatchObject({ x: 6, y: 5, w: 6 });
    // 与默认摆位完全一致 → 覆盖表为空，等于「恢复默认布局」。
    expect(result.overrides).toEqual({});
    expect(presetMatches("top", {}, overviewCards())).toBe(false);
  });
  it("left puts the hero on the left with a narrow rail on the right", () => {
    const result = applyCanvasPreset("left", overviewCards());
    const boxes = boxesOf(result.layouts);
    expect(boxes["overview.hero"]).toMatchObject({ x: 0, y: 0, w: 8, h: 5 });
    // 主视觉 5 行、灯卡 5 行：窄栏正好被灯卡填满；房间卡（6 行）叠不进去，回到底部两列。
    expect(boxes["overview.lights"]).toMatchObject({ x: 8, y: 0, w: 4, h: 5 });
    expect(boxes["overview.rooms"]).toMatchObject({ x: 0, y: 5, w: 6 });
    expect(boxes["overview.notice"]).toMatchObject({ x: 6, y: 5, w: 6 });
    assertNoOverlap(result.layouts);
    // 骨架只给主视觉和窄栏里的灯卡写覆盖；回到底部的卡交给画布默认落位，不写。
    expect(Object.keys(result.overrides).sort()).toEqual(["overview.hero", "overview.lights"]);
    expect(Object.keys(result.owned).sort()).toEqual(["overview.hero", "overview.lights"]);
    expect(presetMatches("left", result.overrides, overviewCards())).toBe(true);
    expect(presetMatches("right", result.overrides, overviewCards())).toBe(false);
  });

  it("right mirrors left", () => {
    const left = applyCanvasPreset("left", overviewCards()).layouts;
    const right = applyCanvasPreset("right", overviewCards()).layouts;
    for (const box of left) {
      const mirror = right.find((item) => item.key === box.key)!;
      // 回填到底部的卡由 findOpenBox 决定，行优先扫描时左右不镜像；骨架明确摆位的卡（主视觉、窄栏）必须镜像。
      if (box.key === "overview.hero" || box.key === "overview.lights") {
        expect(mirror).toMatchObject({ y: box.y, w: box.w, x: 12 - box.x - box.w });
      }
    }
    expect(boxesOf(right)["overview.hero"]).toMatchObject({ x: 4, w: 8 });
    expect(boxesOf(right)["overview.lights"]).toMatchObject({ x: 0, w: 4 });
    expect(Object.keys(applyCanvasPreset("right", overviewCards()).overrides).sort()).toEqual(["overview.hero", "overview.lights"]);
    expect(presetMatches("right", applyCanvasPreset("right", overviewCards()).overrides, overviewCards())).toBe(true);
  });

  it("stacks several short side cards in the rail until it reaches the hero's bottom", () => {
    // 主视觉 5 行，两张 4 行的短卡：第一张进窄栏，第二张叠不下（4 + 4 > 5）回底部。
    const cards = [card("hero", "overview.hero"), card("air", "environment.air"), card("power", "environment.power"), card("climate", "environment.climate")];
    const result = applyCanvasPreset("left", cards);
    const boxes = boxesOf(result.layouts);
    expect(boxes["environment.air"]).toMatchObject({ x: 8, y: 0, w: 4, h: 4 });
    expect(boxes["environment.power"]!.x).not.toBe(8);
    expect(Object.keys(result.owned).sort()).toEqual(["environment.air", "overview.hero"]);
    // 主视觉矮（3 行）时窄栏只放得下 3 行以内的卡；放不下任何卡就只剩主视觉一处覆盖。
    const tall = [card("note", "overview.note"), card("light", "overview.lights"), card("rooms", "overview.rooms")];
    const tallResult = applyCanvasPreset("left", tall);
    expect(Object.keys(tallResult.owned)).toEqual(["overview.note"]);
    expect(Object.keys(tallResult.overrides)).toEqual(["overview.note"]);
  });

  it("wide stacks every card full width and makes the hero taller", () => {
    const result = applyCanvasPreset("wide", overviewCards());
    const boxes = boxesOf(result.layouts);
    expect(boxes["overview.hero"]).toMatchObject({ x: 0, y: 0, w: 12, h: 6 });
    expect(boxes["overview.lights"]).toMatchObject({ x: 0, y: 6, w: 12 });
    expect(boxes["overview.rooms"]).toMatchObject({ x: 0, y: 11, w: 12 });
    expect(result.overrides["overview.hero"]).toEqual({ x: 0, y: 0, w: 12, h: 6, z: 0 });
  });

  it("compact keeps the hero at its canvas height and lays the rest out in three lanes", () => {
    // 卡片的默认行数是按内容量出来的：压矮主视觉会被 ha-card 的 overflow:hidden 裁掉，所以紧凑只动其余卡。
    const cards = [card("hero", "overview.hero"), card("light", "overview.lights"), card("rooms", "overview.rooms"), card("notice", "overview.notice")];
    const result = applyCanvasPreset("compact", cards);
    const boxes = boxesOf(result.layouts);
    expect(boxes["overview.hero"]).toMatchObject({ x: 0, y: 0, w: 12, h: 5 });
    expect(boxes["overview.lights"]).toMatchObject({ x: 0, y: 5, w: 4, h: 5 });
    expect(boxes["overview.rooms"]).toMatchObject({ x: 4, y: 5, w: 4, h: 6 });
    expect(boxes["overview.notice"]).toMatchObject({ x: 8, y: 5, w: 4, h: 4 });
    assertNoOverlap(result.layouts);
    // 主视觉等于默认摆位，不写覆盖；只写三栏里的卡。
    expect(Object.keys(result.overrides).sort()).toEqual(["overview.lights", "overview.notice", "overview.rooms"]);
    // 8 列画布放得下两个 4 列：三栏退成两栏，而不是把卡压扁。
    const narrow = boxesOf(applyCanvasPreset("compact", cards, { columns: 8 }).layouts);
    expect(narrow["overview.rooms"]).toMatchObject({ x: 4, y: 5, w: 4 });
    expect(narrow["overview.notice"]).toMatchObject({ x: 0, y: 10, w: 4 });
  });

  it("produces five visibly different skeletons for the same cards", () => {
    const signatures = new Set(
      (["top", "left", "right", "wide", "compact"] as const).map(
        (preset) => JSON.stringify(applyCanvasPreset(preset, overviewCards()).layouts.map(({ key, x, y, w, h }) => [key, x, y, w, h]))
      )
    );
    expect(signatures.size).toBe(5);
  });

  it("handles a page with a single card and an empty page", () => {
    // 单卡页面：第一张卡就是主视觉。left 把它从满宽改成 8 列；top 把半宽的卡拉成满宽置顶
    //（这一页没有默认满宽的主视觉，所以 top 不等于默认）；本来就是满宽的主视觉，top 什么都不写。
    expect(applyCanvasPreset("left", [card("routines", "routines.summary")]).overrides["routines.summary"]).toMatchObject({ w: 8, h: 4 });
    expect(applyCanvasPreset("top", [card("routines", "routines.summary")]).overrides["routines.summary"]).toEqual({ x: 0, y: 0, w: 12, h: 4, z: 0 });
    expect(applyCanvasPreset("top", [card("hero", "overview.hero")]).overrides).toEqual({});
    expect(applyCanvasPreset("wide", [])).toEqual({ overrides: {}, layouts: [], owned: {} });
    expect(applyCanvasPreset("compact", [floating("overview.onboarding")])).toEqual({ overrides: {}, layouts: [], owned: {} });
  });

  it("respects a non-default column count", () => {
    const result = applyCanvasPreset("left", overviewCards(), { columns: 8 });
    const boxes = boxesOf(result.layouts);
    expect(boxes["overview.hero"]).toMatchObject({ x: 0, w: 8 });
    // 8 列时窄栏只剩 0 列，次卡进不了窄栏，回到底部而不是被压成 0 宽。
    for (const layout of result.layouts) expect(layout.w).toBeGreaterThan(0);
    assertNoOverlap(result.layouts);
  });

  it("withPresetOverrides keeps manual overrides of cards the skeleton did not place and drops dead keys", () => {
    const existing = {
      overview: {
        "overview.notice": { x: 3, y: 9, w: 6, h: 4 },
        "overview.lights": { x: 2, y: 7, w: 6, h: 5 },
        "overview.retired": { x: 0, y: 0, w: 6, h: 4 }
      },
      lighting: { "lighting.overview": { x: 0, y: 0, w: 6, h: 5 } }
    };
    const next = withPresetOverrides(existing, "overview", "left", overviewCards());
    // 进窄栏的灯卡由骨架接管；提醒卡回到底部两列、骨架不表态，手动覆盖保留；
    // 房间卡同样回底部但本来没有覆盖，不写；已下线的卡键清掉；别的页面不受影响。
    expect(next.overview["overview.lights"]).toEqual({ x: 8, y: 0, w: 4, h: 5, z: 0 });
    expect(next.overview["overview.notice"]).toEqual({ x: 3, y: 9, w: 6, h: 4 });
    expect(next.overview["overview.rooms"]).toBeUndefined();
    expect(next.overview["overview.retired"]).toBeUndefined();
    expect(next.lighting).toEqual(existing.lighting);
    // wide / compact 对每张卡都表态：旧的手动覆盖全部被骨架覆盖。
    expect(withPresetOverrides(existing, "overview", "wide", overviewCards()).overview["overview.notice"]).toMatchObject({ w: 12 });
    // top 就是默认摆位：应用它等于清空这一页的覆盖，与「恢复默认布局」同一语义。
    expect(withPresetOverrides(existing, "overview", "top", overviewCards()).overview).toBeUndefined();
    expect(withPresetOverrides({ overview: { "overview.retired": { x: 1 } } }, "overview", "top", overviewCards()).overview).toBeUndefined();
  });

  it("sameOverrides compares boxes regardless of key order and ignores z defaults", () => {
    expect(sameOverrides({ a: { x: 0, y: 1, w: 2, h: 3 } }, { a: { x: 0, y: 1, w: 2, h: 3, z: 0 } })).toBe(true);
    expect(sameOverrides({ a: { x: 0, y: 1, w: 2, h: 3 } }, { a: { x: 0, y: 1, w: 2, h: 4 } })).toBe(false);
    expect(sameOverrides({ a: { x: 0, y: 1, w: 2, h: 3 } }, { b: { x: 0, y: 1, w: 2, h: 3 } })).toBe(false);
  });

  it("every preset round-trips through the canvas builder without overlap", async () => {
    const { buildCanvasCards } = await import("../src/shared/layout/canvas-layout");
    for (const preset of ["top", "left", "right", "wide", "compact"] as CanvasPresetKey[]) {
      const { overrides } = applyCanvasPreset(preset, overviewCards());
      const built = buildCanvasCards(
        [{ type: "grid", cards: overviewCards() }],
        { overrides }
      );
      const placed = built
        .filter((item) => !(item.view_layout as { floating?: boolean }).floating)
        .map((item) => item.view_layout as { key: string; x: number; y: number; w: number; h: number })
        .map(({ key, x, y, w, h }) => ({ key, x, y, w, h }));
      assertNoOverlap(placed);
      // 落盘的覆盖套回画布，得到的摆位必须就是骨架摆位（预览所见即所得）。
      const expected = applyCanvasPreset(preset, overviewCards()).layouts.map(({ key, x, y, w, h }) => ({ key, x, y, w, h }));
      for (const box of placed) expect(box, `${preset}:${box.key}`).toEqual(expected.find((item) => item.key === box.key));
    }
  });
});
