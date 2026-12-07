import type { DashboardLayoutOverride, DashboardLayoutOverrides, LovelaceCardConfig } from "../../types";
import { defaultCanvasLayouts } from "./canvas-layout";
import type { CanvasLayoutBox, CanvasLayoutOptions } from "./types";

/**
 * 画布布局预设：整页骨架，而不是单张卡的位置。
 *
 * 画布默认摆位是「主视觉满宽、其余两列」（defaultCanvasLayouts），所以预设只描述和默认哪里不一样：
 * - 输入是这一页真实的卡（配方生成，带 grid_options），骨架围绕第一张非浮动卡（主视觉）展开；
 * - 输出只含与默认摆位不同的卡——和画布「恢复默认布局」、layoutDiff 的比对基准是同一份默认摆位，
 *   没被骨架改动的卡不写覆盖，以后默认表调整它们能跟着变；
 * - 浮动卡（向导卡）不占格子，预设不碰它。
 */
export type CanvasPresetKey = "top" | "left" | "right" | "wide" | "compact";

export const CANVAS_PRESET_KEYS: readonly CanvasPresetKey[] = ["top", "left", "right", "wide", "compact"];

export type CanvasPresetBox = { x: number; y: number; w: number; h: number; z: number };

export type CanvasPresetResult = {
  overrides: Record<string, DashboardLayoutOverride>;
  /** 骨架落定后每张非浮动卡的位置，给预览用。 */
  layouts: Array<CanvasPresetBox & { key: string }>;
  /** 骨架明确摆位的卡键；回填到底部两列的卡不算（left / right），它们保留用户的手动覆盖。 */
  owned: Record<string, true>;
};

const MAIN_WIDTH = 8;
const SIDE_WIDTH = 4;
const WIDE_MIN_LEAD_ROWS = 6;

type Placed = CanvasPresetBox & { key: string };

export function canvasColumns(options: CanvasLayoutOptions = {}): number {
  const columns = Math.floor(Number(options.columns));
  return Number.isFinite(columns) ? Math.max(4, Math.min(24, columns)) : 12;
}

/**
 * 按骨架摆一页卡。`cards` 是配方给这一页的原始卡（未套覆盖）。
 */
export function applyCanvasPreset(preset: CanvasPresetKey, cards: LovelaceCardConfig[], options: CanvasLayoutOptions = {}): CanvasPresetResult {
  const columns = canvasColumns(options);
  const defaults = defaultCanvasLayouts(cards, options).filter((layout) => !layout.floating);
  const lead = defaults[0];
  if (!lead) return { overrides: {}, layouts: [], owned: {} };
  const rest = defaults.slice(1);
  const placed: Placed[] = [];
  const owned: Record<string, true> = {};

  const put = (layout: CanvasLayoutBox & { key: string }, box: { x: number; y: number; w: number; h: number }, owns = true) => {
    placed.push({ key: layout.key, x: box.x, y: box.y, w: Math.min(box.w, columns), h: box.h, z: layout.z ?? 0 });
    if (owns) owned[layout.key] = true;
  };

  if (preset === "left" || preset === "right") {
    // 主视觉占 8 列，旁边留 4 列窄栏；半宽（6 列）及更窄的次卡在窄栏里自上而下叠，叠到主视觉底部为止，
    // 再多出来的卡骨架不表态（回底部两列，保留手动覆盖）。满宽卡进不了窄栏，直接回底部。
    const leadX = preset === "left" ? 0 : columns - MAIN_WIDTH;
    put(lead, { x: leadX, y: 0, w: MAIN_WIDTH, h: lead.h });
    const sideX = preset === "left" ? MAIN_WIDTH : 0;
    const sideWidth = columns - MAIN_WIDTH;
    let railBottom = 0;
    const side: Array<CanvasLayoutBox & { key: string }> = [];
    for (const layout of rest) {
      if (layout.w > sideWidth + 2 || railBottom + layout.h > lead.h) continue;
      side.push(layout);
      railBottom += layout.h;
    }
    const below = rest.filter((layout) => !side.includes(layout));
    for (const layout of side) put(layout, findOpenBox(placed, { w: sideWidth, h: layout.h }, columns, sideX, sideWidth));
    for (const layout of below) put(layout, findOpenBox(placed, { w: layout.w, h: layout.h }, columns), false);
  } else if (preset === "wide") {
    // 单列通栏：每张卡都满宽，主视觉再加高。
    put(lead, { x: 0, y: 0, w: columns, h: Math.max(lead.h, WIDE_MIN_LEAD_ROWS) });
    for (const layout of rest) put(layout, findOpenBox(placed, { w: columns, h: layout.h }, columns));
  } else if (preset === "compact") {
    // 主视觉压到 3 行，其余卡三栏（各 4 列）并排。
    put(lead, { x: 0, y: 0, w: columns, h: lead.h });
    for (const layout of rest) put(layout, findOpenBox(placed, { w: Math.min(4, columns), h: layout.h }, columns));
  } else {
    // top：主视觉满宽置顶、其余两列——有满宽主视觉的页面这就是默认摆位。骨架对所有卡表态（都回默认位），
    // 但只写与默认不同的卡：在默认页面上应用它等于清空这一页的覆盖，与「恢复默认布局」同一语义。
    put(lead, { x: 0, y: 0, w: columns, h: lead.h });
    for (const layout of rest) put(layout, findOpenBox(placed, { w: layout.w, h: layout.h }, columns));
  }

  // 只给骨架明确摆位的卡写覆盖；回填到底部的卡交给画布自己的默认落位（它们保留手动覆盖）。
  const overrides: Record<string, DashboardLayoutOverride> = {};
  for (const item of placed) {
    if (!owned[item.key]) continue;
    const fallback = defaults.find((layout) => layout.key === item.key);
    if (fallback && sameBox(fallback, item)) continue;
    overrides[item.key] = { x: item.x, y: item.y, w: item.w, h: item.h, z: 0 };
  }
  return { overrides, layouts: placed, owned };
}

/** 这一页的现有覆盖是否恰好等于某个骨架（用来高亮预设按钮）。 */
export function presetMatches(
  preset: CanvasPresetKey,
  overrides: Record<string, DashboardLayoutOverride> | undefined,
  cards: LovelaceCardConfig[],
  options: CanvasLayoutOptions = {}
): boolean {
  if (!overrides || !Object.keys(overrides).length) return false;
  return sameOverrides(overrides, applyCanvasPreset(preset, cards, options).overrides);
}

export function sameOverrides(a: Record<string, DashboardLayoutOverride>, b: Record<string, DashboardLayoutOverride>): boolean {
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  if (keysA.length !== keysB.length || keysA.some((key, index) => key !== keysB[index])) return false;
  return keysA.every((key) => sameBox(a[key] as Required<DashboardLayoutOverride>, b[key] as Required<DashboardLayoutOverride>));
}

/**
 * 把骨架并进整份覆盖表。骨架接管它明确摆位的卡（主视觉、窄栏 / 通栏 / 三栏里的每张卡、top 的全部卡）；
 * left / right 里「回填到底部」的卡骨架不表态，用户已有的手动覆盖原样保留，没动过的按默认两列排。
 * 已经不在页面上的键（换档位 / 关视图）一并清掉，覆盖表里只留真实存在的卡。
 */
export function withPresetOverrides(
  overrides: DashboardLayoutOverrides | undefined,
  view: string,
  preset: CanvasPresetKey,
  cards: LovelaceCardConfig[],
  options: CanvasLayoutOptions = {}
): DashboardLayoutOverrides {
  const presetResult = applyCanvasPreset(preset, cards, options);
  // 浮动卡（向导卡）不占格子、也不带覆盖，不算「页面里真实存在的键」。
  const liveKeys = new Set(defaultCanvasLayouts(cards, options).filter((layout) => !layout.floating).map((layout) => layout.key));
  const kept = Object.fromEntries(
    Object.entries(overrides?.[view] || {}).filter(([key]) => liveKeys.has(key) && !(key in presetResult.owned))
  );
  const merged = { ...kept, ...presetResult.overrides };
  const next: DashboardLayoutOverrides = { ...(overrides || {}) };
  if (Object.keys(merged).length) next[view] = merged;
  else delete next[view];
  return next;
}

function findOpenBox(
  occupied: Placed[],
  size: { w: number; h: number },
  columns: number,
  minX = 0,
  span = columns
): { x: number; y: number; w: number; h: number } {
  const w = Math.max(1, Math.min(size.w, span, columns - minX));
  const h = Math.max(1, size.h);
  const maxX = minX + span - w;
  for (let y = 0; y < 200; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      if (!occupied.some((box) => intersects(box, { x, y, w, h }))) return { x, y, w, h };
    }
  }
  return { x: minX, y: occupied.reduce((max, box) => Math.max(max, box.y + box.h), 0), w, h };
}

function intersects(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function sameBox(a: Partial<CanvasLayoutBox>, b: Partial<CanvasLayoutBox>): boolean {
  return (a.x ?? 0) === (b.x ?? 0) && (a.y ?? 0) === (b.y ?? 0) && (a.w ?? 0) === (b.w ?? 0) && (a.h ?? 0) === (b.h ?? 0) && (a.z ?? 0) === (b.z ?? 0);
}
