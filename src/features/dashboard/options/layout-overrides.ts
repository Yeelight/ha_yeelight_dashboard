import { html, type TemplateResult } from "lit";

import { localize, type TranslationKey } from "../../../shared/i18n/index";
import type { DashboardLayoutOverride, DashboardLayoutOverrides, DashboardViewKey, HomeAssistant, LovelaceCardConfig } from "../../../types";
import { CANVAS_PRESET_KEYS, applyCanvasPreset, canvasColumns, presetMatches, type CanvasPresetKey, type CanvasPresetResult } from "../../../shared/layout/canvas-presets";
import { defaultCanvasLayouts } from "../../../shared/layout/canvas-layout";
import { VIEW_OPTIONS } from "../config";

export type LayoutOverrideDraft = DashboardLayoutOverride & {
  view: DashboardViewKey;
  key: string;
};

/** 某个页面当前的画布卡（配方生成、未套覆盖），预设围绕它们排骨架；拿不到时预设不可用。 */
export type LayoutPreviewCards = {
  view: DashboardViewKey;
  cards: LovelaceCardConfig[];
  columns: number;
  /** 卡 key → 人话名字，预览用。 */
  labels: Record<string, string>;
};

export type LayoutOverrideEditorCallbacks = {
  onViewChange: (view: DashboardViewKey) => void;
  onKeyChange: (key: string) => void;
  onFieldChange: (field: keyof DashboardLayoutOverride, value: string) => void;
  onPreset: (preset: CanvasPresetKey) => void;
  onUseExisting: (view: DashboardViewKey, key: string) => void;
  onApply: () => void;
  onRemove: () => void;
  onJsonChange: (value: string) => void;
  onClear: () => void;
  onResetView: () => void;
};

export type LayoutOverrideStatus = {
  error: string;
  message: string;
};

export const DEFAULT_BOX = { x: 0, y: 0, w: 12, h: 4, z: 0 } as const;

const DEFAULT_LAYOUT_KEYS: Partial<Record<DashboardViewKey, string[]>> = {
  overview: ["overview.hero", "overview.status", "overview.lights", "overview.rooms", "overview.routines", "overview.notice", "overview.ecosystem", "overview.health"],
  lighting: ["lighting.overview", "lighting.rooms"],
  areas: ["areas.devices", "areas.devices_list", "areas.devices_universal", "areas.device_focus", "areas.rooms"],
  routines: ["routines.summary"],
  environment: ["environment.summary", "environment.climate", "environment.air", "environment.power", "environment.energy", "environment.water"],
  media: ["media.hub", "media.players", "media.cameras", "media.camera_single", "media.camera_wall", "media.image_carousel"],
  health: ["health.summary", "health.security", "health.presence", "health.infrastructure"],
  floorplan: ["floorplan.core"]
};

export function defaultLayoutDraft(view: DashboardViewKey = "overview"): LayoutOverrideDraft {
  return { view, key: defaultKeyForView(view), ...DEFAULT_BOX };
}

export function draftFromOverrides(
  overrides: DashboardLayoutOverrides | undefined,
  current: LayoutOverrideDraft,
  preview?: LayoutPreviewCards
): LayoutOverrideDraft {
  const view = VIEW_OPTIONS.includes(current.view) ? current.view : "overview";
  const key = current.key.trim() || defaultKeyForView(view);
  const box = overrides?.[view]?.[key];
  if (box) return { ...defaultLayoutDraft(view), key, ...box };
  // 没有覆盖时表单里显示这张卡的实际默认摆位（画布会把它放在哪），而不是一张空白的 12 x 4。
  const fallback = defaultLayoutFor(view, key, preview);
  return { view, key, x: fallback?.x ?? 0, y: fallback?.y ?? 0, w: fallback?.w ?? 6, h: fallback?.h ?? 4, z: 0 };
}

function defaultLayoutFor(view: DashboardViewKey, key: string, preview?: LayoutPreviewCards) {
  if (!preview || preview.view !== view) return undefined;
  return defaultCanvasLayouts(preview.cards, { columns: preview.columns }).find((item) => item.key === key && !item.floating);
}

export function defaultKeyForView(view: DashboardViewKey): string {
  return DEFAULT_LAYOUT_KEYS[view]?.[0] || "overview.hero";
}

/**
 * 把一个视图的布局覆盖并进整份覆盖表。这个视图没有要覆盖的卡时，连视图键一起删掉——
 * 留一个空对象只会让人以为这里配过东西。
 */
export function withViewLayoutOverrides(
  overrides: DashboardLayoutOverrides | undefined,
  view: string,
  next: Record<string, DashboardLayoutOverride>
): DashboardLayoutOverrides {
  const merged: DashboardLayoutOverrides = { ...(overrides ?? {}) };
  if (Object.keys(next).length > 0) merged[view] = next;
  else delete merged[view];
  return merged;
}

export function parseLayoutOverrides(value: string): DashboardLayoutOverrides {
  const parsed = JSON.parse(value) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid layout overrides");
  }
  const object = parsed as Record<string, unknown>;
  if (object.layout_overrides && typeof object.layout_overrides === "object" && !Array.isArray(object.layout_overrides)) {
    return object.layout_overrides as DashboardLayoutOverrides;
  }
  const strategy = object.strategy as Record<string, unknown> | undefined;
  if (strategy?.layout_overrides && typeof strategy.layout_overrides === "object" && !Array.isArray(strategy.layout_overrides)) {
    return strategy.layout_overrides as DashboardLayoutOverrides;
  }
  return object as DashboardLayoutOverrides;
}

/**
 * 单卡微调：草稿里没填的尺寸回落到这张卡在画布默认表里的尺寸（拿不到页面卡时用通用 6 x 4），
 * 而不是一律 12 x 4——那样一张半宽的卡只要改个「上」就会被拉成通栏。
 */
export function buildLayoutOverrides(
  overrides: DashboardLayoutOverrides | undefined,
  draft: LayoutOverrideDraft,
  preview?: LayoutPreviewCards
): DashboardLayoutOverrides | undefined {
  const key = draft.key.trim();
  if (!key) return undefined;
  const size = defaultBoxFor(draft.view, key, preview);
  const columns = preview?.view === draft.view ? canvasColumns({ columns: preview.columns }) : 12;
  return {
    ...(overrides || {}),
    [draft.view]: {
      ...(overrides?.[draft.view] || {}),
      [key]: {
        x: numberOrZero(draft.x),
        y: numberOrZero(draft.y),
        w: clampNumber(draft.w, 1, columns, size.w),
        h: clampNumber(draft.h, 1, 12, size.h),
        z: numberOrZero(draft.z)
      }
    }
  };
}

export function removeLayoutOverride(overrides: DashboardLayoutOverrides | undefined, draft: LayoutOverrideDraft): DashboardLayoutOverrides | undefined {
  const viewOverrides = { ...(overrides?.[draft.view] || {}) };
  delete viewOverrides[draft.key];
  const next: DashboardLayoutOverrides = { ...(overrides || {}) };
  if (Object.keys(viewOverrides).length) next[draft.view] = viewOverrides;
  else delete next[draft.view];
  return Object.keys(next).length ? next : undefined;
}

export function resetViewLayoutOverrides(overrides: DashboardLayoutOverrides | undefined, view: string): DashboardLayoutOverrides | undefined {
  const next: DashboardLayoutOverrides = { ...(overrides || {}) };
  delete next[view];
  return Object.keys(next).length ? next : undefined;
}

export function renderLayoutOverridesEditor(
  hass: HomeAssistant | undefined,
  overrides: DashboardLayoutOverrides | undefined,
  draft: LayoutOverrideDraft,
  status: LayoutOverrideStatus,
  callbacks: LayoutOverrideEditorCallbacks,
  preview?: LayoutPreviewCards
): TemplateResult {
  const keys = keyOptions(overrides, draft.view, draft.key);
  const existing = existingOverrideKeys(overrides);
  const hasCurrentOverride = Boolean(overrides?.[draft.view]?.[draft.key]);
  const previewReady = preview !== undefined && preview.view === draft.view;
  const page = previewReady ? (preview as LayoutPreviewCards) : undefined;
  const presetOptions = page ? { columns: page.columns } : {};
  // 整页预览 = 这一页已落盘的覆盖套到真实卡上（没存过就是默认摆位），和画布的落位规则一致。
  const pageLayouts = page ? buildLayoutsWithOverrides(page.cards, overrides?.[draft.view] || {}, page.columns) : [];
  return html`
    <fieldset>
      <legend>${localize(hass, "editor.strategy.layout_overrides")}</legend>
      <div class="layout-visual">
        <div class="layout-visual-head">
          <strong>${localize(hass, "editor.strategy.layout_visual")}</strong>
          <span>${localize(hass, "editor.strategy.layout_visual_help")}</span>
        </div>
        <div class="layout-grid">
          <label>
            <span>${localize(hass, "editor.strategy.layout_view")}</span>
            <select @change=${(event: Event) => callbacks.onViewChange((event.target as HTMLSelectElement).value as DashboardViewKey)}>
              ${VIEW_OPTIONS.map((view) => html`<option value=${view} ?selected=${view === draft.view}>${localize(hass, `editor.strategy.view.${view}` as TranslationKey)}</option>`)}
            </select>
          </label>
        </div>
        <div class="layout-presets" role="group" aria-label=${localize(hass, "editor.strategy.layout_presets")}>
          <div class="layout-presets-head">
            <span>${localize(hass, "editor.strategy.layout_presets")}</span>
            <em>${localize(hass, "editor.strategy.layout_presets_help")}</em>
          </div>
          <div class="layout-preset-grid" role="radiogroup" aria-label=${localize(hass, "editor.strategy.layout_presets")}>
            ${CANVAS_PRESET_KEYS.map((preset) => {
              const result = page ? applyCanvasPreset(preset, page.cards, presetOptions) : undefined;
              const active = page ? presetMatches(preset, overrides?.[draft.view], page.cards, presetOptions) : false;
              return html`
                <button
                  type="button"
                  class="layout-preset ${active ? "active" : ""}"
                  aria-pressed=${active}
                  ?disabled=${!page}
                  title=${localize(hass, `editor.strategy.layout_preset_hint.${preset}` as TranslationKey)}
                  @click=${() => callbacks.onPreset(preset)}
                >
                  ${renderSkeleton(result)}
                  <span class="layout-preset-label">${localize(hass, `editor.strategy.layout_preset.${preset}` as TranslationKey)}</span>
                  <span class="layout-preset-hint">${localize(hass, `editor.strategy.layout_preset_hint.${preset}` as TranslationKey)}</span>
                </button>
              `;
            })}
          </div>
          <div class="layout-inline-note">
            <button type="button" ?disabled=${!overrides?.[draft.view] || !Object.keys(overrides?.[draft.view] || {}).length} @click=${callbacks.onResetView}>
              ${localize(hass, "canvas.studio_reset")}
            </button>
            <span>${localize(hass, "editor.strategy.layout_reset_view_help")}</span>
          </div>
        </div>
        ${page ? renderPagePreview(hass, draft, page, pageLayouts) : html`<p class="layout-preview-missing">${localize(hass, "editor.strategy.layout_preview_unavailable")}</p>`}
        <div class="layout-grid">
          <label>
            <span>${localize(hass, "editor.strategy.layout_card_key")}</span>
            <select @change=${(event: Event) => callbacks.onKeyChange((event.target as HTMLSelectElement).value)}>
              ${keys.map((key) => html`<option value=${key} ?selected=${key === draft.key}>${cardOptionLabel(key, page, draft.view)}</option>`)}
            </select>
          </label>
          <label class="wide">
            <span>${localize(hass, "editor.strategy.layout_custom_key")}</span>
            <input .value=${draft.key} @input=${(event: Event) => callbacks.onKeyChange((event.target as HTMLInputElement).value)} />
          </label>
          ${layoutNumberField(hass, "x", draft.x, callbacks)}
          ${layoutNumberField(hass, "y", draft.y, callbacks)}
          ${layoutNumberField(hass, "w", draft.w, callbacks)}
          ${layoutNumberField(hass, "h", draft.h, callbacks)}
          ${layoutNumberField(hass, "z", draft.z, callbacks)}
        </div>
        <div class="inline-actions">
          <button type="button" @click=${callbacks.onApply}>${localize(hass, "editor.strategy.apply_layout")}</button>
          <button type="button" ?disabled=${!hasCurrentOverride} @click=${callbacks.onRemove}>${localize(hass, "editor.strategy.remove_card_layout")}</button>
        </div>
        ${existing.length
          ? html`
              <div class="layout-existing">
                <span>${localize(hass, "editor.strategy.existing_layouts")}</span>
                <div>
                  ${existing.map(
                    (item) => html`
                      <button type="button" class=${item.view === draft.view && item.key === draft.key ? "active" : ""} @click=${() => callbacks.onUseExisting(item.view, item.key)}>
                        ${item.view} · ${item.key}
                      </button>
                    `
                  )}
                </div>
              </div>
            `
          : html`<span>${localize(hass, "editor.strategy.no_layouts")}</span>`}
      </div>
      <details>
        <summary>${localize(hass, "editor.strategy.advanced_json")}</summary>
        <label>
          <span>${localize(hass, "editor.strategy.managed_canvas_json")}</span>
          <textarea .value=${JSON.stringify(overrides || {}, null, 2)} @change=${(event: Event) => callbacks.onJsonChange((event.target as HTMLTextAreaElement).value)}></textarea>
        </label>
        <div class="inline-actions">
          <button type="button" @click=${callbacks.onClear}>${localize(hass, "editor.strategy.reset_layout")}</button>
        </div>
      </details>
      ${status.error
        ? html`<span class="error" role="alert">${status.error}</span>`
        : status.message
          ? html`<span class="success" role="status">${status.message}</span>`
          : html`<span>${localize(hass, "editor.strategy.layout_help")}</span>`}
    </fieldset>
  `;
}

function buildLayoutsWithOverrides(cards: LovelaceCardConfig[], current: Record<string, DashboardLayoutOverride>, columns: number): CanvasPresetResult["layouts"] {
  // 与画布同一套落位：有覆盖的卡按覆盖落位（撞了往下推），其余卡回填空位。
  const entries = defaultCanvasLayouts(cards, { columns }).filter((layout) => !layout.floating);
  const placed: CanvasPresetResult["layouts"] = [];
  for (const layout of entries) {
    const override = current[layout.key];
    const box = override
      ? { x: numberOrZero(override.x), y: numberOrZero(override.y), w: clampNumber(override.w, 1, columns, layout.w), h: clampNumber(override.h, 1, 12, layout.h) }
      : { x: layout.x, y: layout.y, w: layout.w, h: layout.h };
    const boxX = Math.max(0, Math.min(box.x, columns - box.w));
    let y = Math.max(0, box.y);
    while (placed.some((other) => intersects(other, { ...box, x: boxX, y }))) y += 1;
    placed.push({ key: layout.key, x: boxX, y, w: box.w, h: box.h, z: numberOrZero(override?.z) });
  }
  return placed;
}

function renderSkeleton(result: CanvasPresetResult | undefined): TemplateResult {
  // 按钮里的迷你骨架：拿这一页真实的卡（最多 5 张）按骨架摆，看不出差别就没法选。
  const layouts = (result?.layouts || []).slice(0, 5);
  const columns = layouts.reduce((max, layout) => Math.max(max, layout.x + layout.w), 12);
  // 骨架最多画 10 行：单列通栏这种长骨架整体缩小，而不是把按钮撑高。
  const rows = Math.max(1, Math.min(10, layouts.reduce((max, layout) => Math.max(max, layout.y + layout.h), 0)));
  return html`
    <span class="layout-skeleton" style=${`--skeleton-columns:${columns}; --skeleton-rows:${rows}; --skeleton-row-size:${Math.max(3, Math.floor(60 / rows))}px`} aria-hidden="true">
      ${layouts.map(
        (layout) => html`
          <span
            class=${layout.key === layouts[0]?.key ? "lead" : ""}
            style=${`grid-column:${layout.x + 1} / span ${layout.w}; grid-row:${layout.y + 1} / span ${layout.h}`}
          ></span>
        `
      )}
    </span>
  `;
}

function renderPagePreview(
  hass: HomeAssistant | undefined,
  draft: LayoutOverrideDraft,
  preview: LayoutPreviewCards,
  current: CanvasPresetResult["layouts"]
): TemplateResult {
  const columns = canvasColumns({ columns: preview.columns });
  // 正在微调的卡用草稿里的数字画（还没点「应用」也能看见），其余卡按已落盘的覆盖。
  const editing = draft.key.trim();
  const draftBox = editing
    ? {
        key: editing,
        x: clampNumber(draft.x, 0, columns - 1, 0),
        y: clampNumber(draft.y, 0, 23, 0),
        w: clampNumber(draft.w, 1, columns, defaultBoxFor(draft.view, editing, preview).w),
        h: clampNumber(draft.h, 1, 12, defaultBoxFor(draft.view, editing, preview).h)
      }
    : undefined;
  const boxes = draftBox
    ? current.map((box) => (box.key === draftBox.key ? draftBox : box)).concat(current.some((box) => box.key === draftBox.key) ? [] : [draftBox])
    : current;
  const rows = boxes.reduce((max, box) => Math.max(max, box.y + box.h), 1);
  const rowsPx = Math.min(360, Math.max(72, rows * 14));
  return html`
    <div class="layout-page-preview" aria-label=${localize(hass, "editor.strategy.layout_preview")}>
      <div class="layout-footprint-head">
        <span>${localize(hass, "editor.strategy.layout_preview")}</span>
        <strong>${localize(hass, "editor.strategy.layout_preview_size", { x: draftBox?.x ?? 0, y: draftBox?.y ?? 0, w: draftBox?.w ?? 0, h: draftBox?.h ?? 0 })}</strong>
      </div>
      <div class="layout-page-track" style=${`--preview-columns:${columns}; --preview-rows:${rows}; block-size:${rowsPx}px`} aria-hidden="true">
        ${boxes.map(
          (box) => html`
            <span
              class=${box.key === editing ? "editing" : ""}
              style=${`grid-column:${box.x + 1} / span ${box.w}; grid-row:${box.y + 1} / span ${box.h}`}
              title=${preview.labels[box.key] || box.key}
            >
              ${preview.labels[box.key] || box.key}
            </span>
          `
        )}
      </div>
    </div>
  `;
}

function layoutNumberField(
  hass: HomeAssistant | undefined,
  field: keyof DashboardLayoutOverride,
  value: number | undefined,
  callbacks: LayoutOverrideEditorCallbacks
): TemplateResult {
  return html`
    <label>
      <span>${localize(hass, `editor.strategy.layout_${field}` as TranslationKey)}</span>
      <input type="number" .value=${value === undefined ? "" : String(value)} @change=${(event: Event) => callbacks.onFieldChange(field, (event.target as HTMLInputElement).value)} />
    </label>
  `;
}

function defaultBoxFor(view: DashboardViewKey, key: string, preview?: LayoutPreviewCards): { w: number; h: number } {
  if (preview && preview.view === view) {
    const layout = defaultCanvasLayouts(preview.cards, { columns: preview.columns }).find((item) => item.key === key && !item.floating);
    if (layout) return { w: layout.w, h: layout.h };
  }
  return { w: 6, h: 4 };
}

function cardOptionLabel(key: string, preview: LayoutPreviewCards | undefined, view: DashboardViewKey): string {
  if (preview && preview.view === view && preview.labels[key]) return `${preview.labels[key]} · ${key}`;
  return key;
}

function keyOptions(overrides: DashboardLayoutOverrides | undefined, view: DashboardViewKey, currentKey: string): string[] {
  return uniqueStrings([...(DEFAULT_LAYOUT_KEYS[view] || []), ...Object.keys(overrides?.[view] || {}), currentKey]);
}

function existingOverrideKeys(overrides: DashboardLayoutOverrides | undefined): Array<{ view: DashboardViewKey; key: string }> {
  if (!overrides) return [];
  return VIEW_OPTIONS.flatMap((view) => Object.keys(overrides[view] || {}).map((key) => ({ view, key })));
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function intersects(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function numberOrZero(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number) : 0;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, Math.round(number)));
}
