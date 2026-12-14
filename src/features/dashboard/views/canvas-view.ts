import { LitElement, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { styleMap } from "lit/directives/style-map.js";

import { canWriteDashboardConfig } from "../../../domain/floorplan/dashboard-access";
import { cardDefinitionFromType } from "../../cards/definitions";
import { defaultCanvasLayouts, isFloatingCard } from "../../../shared/layout/canvas-layout";
import { StrategyConfigWriter } from "../../../shared/lovelace/strategy-config";
import { takeHandover, claimHandover } from "../../../shared/view-handover";
import type { DashboardLayoutOverride, DashboardLayoutOverrides, HomeAssistant, LovelaceCardConfig, LovelaceViewConfig } from "../../../types";
import { withViewLayoutOverrides } from "../options/layout-overrides";
import type { CanvasLayoutBox } from "../../../shared/layout/types";
import { layoutFromPointerDelta, normalizeCanvasBox, type CanvasGridMetrics, type CanvasPointerMode } from "../../../shared/layout/canvas-pointer";
import { localize, type TranslationKey } from "../../../shared/i18n/index";
import { canvasViewStyles } from "./canvas-view.styles";
import { cancelColorSchemeSync, scheduleColorSchemeSync, themeChanged, themeSignature, type ThemeSignature } from "../../../shared/styles/scheme";

export const CANVAS_VIEW_TAG = "yeelight-dashboard-canvas-view";

type LovelaceCardElement = HTMLElement & {
  getCardSize?: () => number;
};

type CanvasLayoutEntry = CanvasLayoutBox & {
  key: string;
};

/** 保存布局后 HA 会把整个视图重画，这些状态要交给重建出来的新视图（见 shared/view-handover.ts）。 */
type CanvasTransientState = {
  studioOpen: boolean;
  activeKey: string;
  /** 画布通常比一屏长：重画后回到刚才的滚动位置 */
  scrollY: number;
  /** 存盘成功后 HA 的重画常常先于 WS 应答到达，新视图据此先把「已保存」显示出来 */
  saving: boolean;
};

/** 「恢复默认布局」是两步确认：按钮变色后这么久没再点就自动解除。 */
const RESET_ARM_MS = 4000;
/** 「已保存」这类提示自动消失；失败原因留得久一些。 */
const FEEDBACK_TTL_MS = 2500;
const FEEDBACK_ERROR_TTL_MS = 8000;

type ActivePointer = {
  pointerId: number;
  key: string;
  mode: CanvasPointerMode;
  startX: number;
  startY: number;
  origin: CanvasLayoutEntry;
  metrics: CanvasGridMetrics;
};

export class YeelightDashboardCanvasView extends LitElement {
  static override properties = {
    cards: { attribute: false },
    badges: { attribute: false },
    hass: { attribute: false },
    lovelace: { attribute: false },
    index: { attribute: false }
  };

  static override styles = canvasViewStyles;

  cards?: LovelaceCardElement[];
  badges?: HTMLElement[];
  hass?: HomeAssistant;
  lovelace?: unknown;
  index?: number;

  private config: LovelaceViewConfig = { title: "Yeelight Canvas", path: "yeelight-canvas", cards: [] };
  private activeKey = "";
  private pointer?: ActivePointer;
  private studioFeedback = "";
  private signature: ThemeSignature | undefined;

  private studioOpen = false;
  /** 内存里的摆位和已存盘的不一样 */
  private studioDirty = false;
  private studioSaving = false;
  private resetArmed = false;
  private resetTimer?: number;
  private feedbackTimer?: number;
  /** 视图交接：是否已登记为在屏视图；续期函数，未登记时为 null */
  private viewClaimed = false;
  private touchView: (() => void) | null = null;
  private strategyWriter = new StrategyConfigWriter(() => this.hass, () => this.touchView?.());

  setConfig(config: LovelaceViewConfig): void {
    this.config = { ...config, cards: Array.isArray(config.cards) ? config.cards : [] };
    this.requestUpdate();
  }

  protected override willUpdate(changed: PropertyValues): void {
    if (changed.has("hass") && !this.viewClaimed) this.claimViewHandover();
  }

  override requestUpdate(name?: PropertyKey, oldValue?: unknown): void {
    super.requestUpdate(name, oldValue);
    this.touchView?.();
  }

  protected override updated(): void {
    // 看板视图没有卡面，按自己的背景判断浅 / 深色（读不到就退回 HA 的深色开关）。
    const signature = themeSignature(this.hass);
    if (themeChanged(this.signature, signature)) {
      this.signature = signature;
      scheduleColorSchemeSync(this, { probe: this, darkMode: signature.darkMode });
    }
  }

  override disconnectedCallback(): void {
    cancelColorSchemeSync(this);
    window.clearTimeout(this.resetTimer);
    window.clearTimeout(this.feedbackTimer);
    window.removeEventListener("pointermove", this.handlePointerMove);
    window.removeEventListener("pointerup", this.finishPointerEdit);
    window.removeEventListener("pointercancel", this.finishPointerEdit);
    this.pointer = undefined;
    super.disconnectedCallback();
  }

  protected override render(): TemplateResult {
    const cards = this.cards || [];
    if (!cards.length) {
      return html`<div class="empty">${localize(this.hass, "canvas.empty")}</div>`;
    }
    const studio = this.layoutStudioEnabled();
    return html`
      <div class="canvas" style=${styleMap(this.config.style || {})}>${cards.map((card, index) => this.renderCard(card, index))}</div>
      ${studio ? this.renderLayoutStudio() : nothing}
      ${this.canWrite() && !studio ? this.renderStudioEnter() : nothing}
    `;
  }

  private renderCard(card: LovelaceCardElement, index: number): TemplateResult {
    const layout = this.layoutFor(index);
    if (layout.floating) {
      return html`<div class="slot floating" data-layout-key=${layout.key}>${card}</div>`;
    }
    const editing = this.layoutStudioEnabled();
    const active = editing && this.activeKey === layout.key;
    return html`
      <div
        class=${`slot ${editing ? "editing" : ""} ${active ? "active" : ""} ${this.pointer?.key === layout.key ? "dragging" : ""}`}
        style=${styleMap(slotStyle(layout))}
        data-layout-key=${layout.key}
        @click=${() => editing && this.selectLayout(layout.key)}
      >
        ${editing ? this.renderSlotToolbar(layout, this.config.cards?.[index]) : ""} ${card}
      </div>
    `;
  }

  private layoutFor(index: number): CanvasLayoutEntry {
    return this.layoutEntryFor(index);
  }

  private layoutEntryFor(index: number): CanvasLayoutEntry {
    const config = this.config.cards?.[index];
    return readViewLayout(config) || fallbackLayout(config, index);
  }

  private renderLayoutStudio(): TemplateResult {
    const layouts = (this.config.cards || []).map((_, index) => this.layoutEntryFor(index)).filter((layout) => !layout.floating);
    const current = layouts.find((layout) => layout.key === this.activeKey) || layouts[0];
    if (!current) return html``;
    return html`
      <div class=${`studio${(this.config.cards || []).some(isFloatingCard) ? " has-floating" : ""}`} ?data-dirty=${this.studioDirty}>
        <div class="studio-head">
          <span class="studio-title"><ha-icon icon="mdi:gesture-tap-button"></ha-icon>${localize(this.hass, "canvas.studio_title")}</span>
          <span class="studio-help" role="status">${this.studioStatus()}</span>
          <span class="studio-actions">
            <button
              class=${`studio-btn ${this.resetArmed ? "is-armed" : ""}`}
              data-studio-reset
              @click=${this.resetLayout}
            >
              <ha-icon icon="mdi:undo-variant"></ha-icon>
              ${localize(this.hass, this.resetArmed ? "canvas.studio_reset_confirm" : "canvas.studio_reset")}
            </button>
            <button class="studio-btn is-primary" data-studio-done ?disabled=${this.studioSaving} @click=${this.closeStudio}>
              <ha-icon icon="mdi:check"></ha-icon>
              ${localize(this.hass, "canvas.studio_done")}
            </button>
          </span>
        </div>
        <div class="studio-grid">
          <label>
            ${localize(this.hass, "canvas.card")}
            <select @change=${(event: Event) => this.selectLayout((event.target as HTMLSelectElement).value)}>
              ${layouts.map((layout) => {
                const config = (this.config.cards || []).find((_, index) => this.layoutEntryFor(index).key === layout.key);
                return html`<option value=${layout.key} ?selected=${layout.key === current.key}>${cardLabel(this.hass, config, layout.key)} · ${layout.key}</option>`;
              })}
            </select>
          </label>
          ${(["x", "y", "w", "h", "z"] as const).map(
            (key) => html`
              <label>
                ${localize(this.hass, `editor.strategy.layout_${key}` as TranslationKey)}
                <input
                  type="number"
                  .value=${String(current[key] ?? 0)}
                  @change=${(event: Event) => this.updateLayout(current.key, key, (event.target as HTMLInputElement).value)}
                />
              </label>
            `
          )}
        </div>
      </div>
    `;
  }

  /** 工作台下方画布底部的入口：管理员才有（保存要写仪表盘配置）。手机上画布是单列、不排版，入口不出现。 */
  private renderStudioEnter(): TemplateResult {
    return html`
      <div class="studio-enter">
        <button class="studio-enter-btn" data-studio-open @click=${() => this.setStudioOpen(true)}>
          <ha-icon icon="mdi:grid-large"></ha-icon>
          <span>${localize(this.hass, "canvas.studio_enter")}</span>
        </button>
      </div>
    `;
  }

  private renderSlotToolbar(layout: CanvasLayoutEntry, config: LovelaceCardConfig | undefined): TemplateResult {
    const label = cardLabel(this.hass, config, layout.key);
    return html`
      <div class="slot-toolbar" aria-label=${localize(this.hass, "canvas.layout_controls")}>
        <button
          class="drag-handle"
          title=${localize(this.hass, "canvas.move_card")}
          aria-label=${localize(this.hass, "canvas.move_card")}
          @pointerdown=${(event: PointerEvent) => this.startPointerEdit(event, layout.key, "move")}
        >
          <ha-icon icon="mdi:drag"></ha-icon>
        </button>
        <span class="slot-key" title=${layout.key}>${label}</span>
        <button
          class="resize-handle"
          title=${localize(this.hass, "canvas.resize_card")}
          aria-label=${localize(this.hass, "canvas.resize_card")}
          @pointerdown=${(event: PointerEvent) => this.startPointerEdit(event, layout.key, "resize")}
        >
          <ha-icon icon="mdi:arrow-bottom-right"></ha-icon>
        </button>
      </div>
    `;
  }

  /** 布局工作台：管理员点「调整布局」打开，或 HA 自己的编辑模式。普通用户看不到，也存不了。 */
  private layoutStudioEnabled(): boolean {
    const lovelace = this.lovelace as { editMode?: unknown } | undefined;
    return this.canWrite() && (this.studioOpen || lovelace?.editMode === true);
  }

  private canWrite(): boolean {
    return canWriteDashboardConfig(this.hass?.user);
  }

  private setStudioOpen(open: boolean): void {
    this.studioOpen = open;
    this.clearReset();
    this.requestUpdate();
  }

  /** 工作台标题旁的一句话：保存中 / 已保存 / 失败原因优先，其次提示有没有没保存的改动。 */
  private studioStatus(): string {
    if (this.studioSaving) return localize(this.hass, "canvas.studio_saving");
    if (this.studioFeedback) return this.studioFeedback;
    if (this.studioDirty) return localize(this.hass, "canvas.studio_dirty");
    return localize(this.hass, "canvas.studio_help");
  }

  private setFeedback(text: string, ttl: number = FEEDBACK_TTL_MS): void {
    this.studioFeedback = text;
    window.clearTimeout(this.feedbackTimer);
    this.feedbackTimer = window.setTimeout(() => {
      this.studioFeedback = "";
      this.requestUpdate();
    }, ttl);
  }

  /** 「完成」：有没保存的改动先存；存不下来就留在工作台里（原因已经在提示条上）。 */
  private async closeStudio(): Promise<void> {
    if (this.studioDirty) await this.persistLayout();
    if (this.studioDirty) return;
    this.setStudioOpen(false);
  }

  /**
   * 「恢复默认布局」要连点两次：这个操作会抹掉这个视图里自己摆过的每一张卡，
   * 误触的代价不小，所以第一次只把按钮点亮（4 秒内不点就熄灭）。
   */
  private resetLayout(): void {
    if (!this.resetArmed) {
      this.resetArmed = true;
      window.clearTimeout(this.resetTimer);
      this.resetTimer = window.setTimeout(() => {
        this.resetArmed = false;
        this.requestUpdate();
      }, RESET_ARM_MS);
      this.requestUpdate();
      return;
    }
    this.clearReset();
    this.restoreDefaultLayout();
    if (this.studioDirty) void this.persistLayout();
  }

  private clearReset(): void {
    this.resetArmed = false;
    window.clearTimeout(this.resetTimer);
  }

  /** 所有卡回到默认摆位（只改内存，存盘由调用方决定）。 */
  private restoreDefaultLayout(): void {
    const defaults = defaultCanvasLayouts(this.config.cards || [], { columns: this.canvasColumns() });
    (this.config.cards || []).forEach((_, index) => {
      const layout = this.layoutEntryFor(index);
      const base = defaults[index];
      if (layout.floating || !base) return;
      this.commitLayout(layout.key, { x: base.x, y: base.y, w: base.w, h: base.h, z: base.z, key: layout.key });
    });
  }

  /**
   * 把当前摆位存进仪表盘配置的 layout_overrides[这个视图]。
   * 只存和默认摆位不同的卡：没动过的卡不留覆盖，以后默认网格再调整它们能跟着变；
   * 一张都没动过时等于删掉这个视图的覆盖。
   *
   * 存盘会让 HA 把整个视图重画（卡片回到默认状态），所以先续上视图交接，重建出来的视图接着留在工作台里。
   */
  private async persistLayout(): Promise<void> {
    if (!this.hass?.callWS) {
      this.setFeedback(`${localize(this.hass, "canvas.studio_save_failed")}${localize(this.hass, "canvas.studio_offline")}`, FEEDBACK_ERROR_TTL_MS);
      this.requestUpdate();
      return;
    }
    const diff = this.layoutDiff();
    this.studioSaving = true;
    this.requestUpdate();
    try {
      await this.strategyWriter.save((strategy) => ({
        layout_overrides: withViewLayoutOverrides(
          strategy.layout_overrides as DashboardLayoutOverrides | undefined,
          this.config.path,
          diff
        )
      }));
      this.studioDirty = false;
      this.setFeedback(localize(this.hass, "canvas.studio_saved"));
    } catch (error) {
      this.setFeedback(`${localize(this.hass, "canvas.studio_save_failed")}${errorReason(error)}`, FEEDBACK_ERROR_TTL_MS);
    } finally {
      this.studioSaving = false;
      this.requestUpdate();
    }
  }

  private layoutDiff(): Record<string, DashboardLayoutOverride> {
    const cards = this.config.cards || [];
    const defaults = defaultCanvasLayouts(cards, { columns: this.canvasColumns() });
    const diff: Record<string, DashboardLayoutOverride> = {};
    cards.forEach((_, index) => {
      const layout = this.layoutEntryFor(index);
      const base = defaults[index];
      if (layout.floating || !base || sameBox(layout, base)) return;
      diff[layout.key] = { x: layout.x, y: layout.y, w: layout.w, h: layout.h, z: layout.z };
    });
    return diff;
  }

  private claimViewHandover(): void {
    this.viewClaimed = true;
    // 键带上视图路径：同一张仪表盘里每个画布视图各留一份，也不和户型图卡的那份混在一起
    const key = `${this.hass?.panelUrl || "yeelight"}#canvas:${this.config.path}`;
    const saved = takeHandover<CanvasTransientState>(key);
    if (saved) {
      this.studioOpen = saved.studioOpen;
      this.activeKey = saved.activeKey;
      if (saved.scrollY > 0) requestAnimationFrame(() => window.scrollTo(0, saved.scrollY));
      if (saved.saving) this.setFeedback(localize(this.hass, "canvas.studio_saved"));
    }
    this.touchView = claimHandover(
      key,
      () => ({ studioOpen: this.studioOpen, activeKey: this.activeKey, scrollY: window.scrollY, saving: this.studioSaving })
    );
  }

  private selectLayout(key: string): void {
    this.activeKey = key;
    this.requestUpdate();
  }

  private updateLayout(key: string, field: keyof CanvasLayoutBox, value: string): void {
    const number = Math.round(Number(value));
    if (!Number.isFinite(number)) return;
    this.commitLayout(key, { ...this.layoutEntryByKey(key), [field]: number, key });
    if (this.studioDirty) void this.persistLayout();
  }

  private startPointerEdit(event: PointerEvent, key: string, mode: CanvasPointerMode): void {
    if (event.button !== 0) return;
    const origin = this.layoutEntryByKey(key);
    const canvas = this.shadowRoot?.querySelector<HTMLElement>(".canvas");
    if (!canvas) return;
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.activeKey = key;
    this.pointer = {
      pointerId: event.pointerId,
      key,
      mode,
      startX: event.clientX,
      startY: event.clientY,
      origin,
      metrics: gridMetrics(canvas)
    };
    window.addEventListener("pointermove", this.handlePointerMove);
    window.addEventListener("pointerup", this.finishPointerEdit);
    window.addEventListener("pointercancel", this.finishPointerEdit);
    this.requestUpdate();
  }

  private handlePointerMove = (event: PointerEvent): void => {
    if (!this.pointer || event.pointerId !== this.pointer.pointerId) return;
    event.preventDefault();
    const next = layoutFromPointerDelta(
      this.pointer.origin,
      event.clientX - this.pointer.startX,
      event.clientY - this.pointer.startY,
      this.pointer.metrics,
      this.pointer.mode
    );
    this.commitLayout(this.pointer.key, { ...next, key: this.pointer.key });
  };

  private finishPointerEdit = (event: PointerEvent): void => {
    if (!this.pointer || event.pointerId !== this.pointer.pointerId) return;
    this.pointer = undefined;
    window.removeEventListener("pointermove", this.handlePointerMove);
    window.removeEventListener("pointerup", this.finishPointerEdit);
    window.removeEventListener("pointercancel", this.finishPointerEdit);
    this.requestUpdate();
    // 松手才存盘：拖动过程中每格都存的话，HA 每次都会把视图重画
    if (this.studioDirty) void this.persistLayout();
  };

  private layoutEntryByKey(key: string): CanvasLayoutEntry {
    const layouts = (this.config.cards || []).map((_, index) => this.layoutEntryFor(index));
    return layouts.find((layout) => layout.key === key) || layouts[0] || { key, x: 0, y: 0, w: 1, h: 1 };
  }

  private commitLayout(key: string, next: CanvasLayoutEntry): void {
    const columns = this.canvasColumns();
    const normalized = { ...normalizeCanvasBox(next, columns), key };
    const previous = this.layoutEntryByKey(key);
    // 指针事件会连续触发：落点没变就不算改动，免得什么都没动也标成「未保存」
    if (previous && sameBox(previous, normalized)) return;
    const cards = (this.config.cards || []).map((card, index) => {
      const layout = this.layoutEntryFor(index);
      if (layout.key !== key) return card;
      return {
        ...card,
        view_layout: normalized
      };
    });
    this.config = { ...this.config, cards };
    this.studioDirty = true;
    this.activeKey = key;
    this.dispatchLayoutChange(key);
    this.requestUpdate();
  }

  private dispatchLayoutChange(key: string): void {
    this.dispatchEvent(
      new CustomEvent("yeelight-layout-overrides-changed", {
        bubbles: true,
        composed: true,
        detail: { view: this.config.path, key, override: this.layoutDiff()[key] ?? null, overrides: this.layoutDiff() }
      })
    );
  }

  private canvasColumns(): number {
    const value = this.config.style?.["--yeelight-canvas-columns"];
    return clampInt(value, 1, 24, 12);
  }
}

function readViewLayout(card: LovelaceCardConfig | undefined): CanvasLayoutEntry | undefined {
  const layout = card?.view_layout;
  if (!layout || typeof layout !== "object") return undefined;
  const candidate = layout as Partial<CanvasLayoutEntry>;
  const key = typeof candidate.key === "string" && candidate.key.trim() ? candidate.key.trim() : "";
  const x = toFinite(candidate.x);
  const y = toFinite(candidate.y);
  const w = toFinite(candidate.w);
  const h = toFinite(candidate.h);
  if (x === undefined || y === undefined || w === undefined || h === undefined) return undefined;
  return { key, x, y, w, h, z: toFinite(candidate.z), ...(candidate.floating === true ? { floating: true } : {}) };
}

function fallbackLayout(card: LovelaceCardConfig | undefined, index: number): CanvasLayoutEntry {
  const options = card?.grid_options as { columns?: unknown; rows?: unknown } | undefined;
  const w = clampInt(options?.columns, 2, 12, 6);
  const h = clampInt(options?.rows, 1, 12, 2);
  return { key: `card.${index}`, x: 0, y: index * h, w, h };
}

function sameBox(a: CanvasLayoutBox, b: CanvasLayoutBox): boolean {
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && (a.z ?? 0) === (b.z ?? 0);
}

/** HA 的报错对象带 error.message；其余按字符串处理。 */
/** 卡片在工作台里的名字：易来卡片取本地化名称，别的卡退回标题，再不行才显示布局键。 */
function cardLabel(hass: HomeAssistant | undefined, config: LovelaceCardConfig | undefined, key: string): string {
  const kind = cardDefinitionFromType(config?.type)?.kind;
  if (kind) return localize(hass, `editor.card_type.${kind}` as TranslationKey);
  const title = (config as { title?: unknown } | undefined)?.title;
  return typeof title === "string" && title ? title : key;
}

function errorReason(error: unknown): string {
  const message =
    error && typeof error === "object" && "error" in error
      ? String((error as { error?: { message?: unknown } }).error?.message ?? "")
      : error instanceof Error
        ? error.message
        : String(error ?? "");
  return message.trim() ? ` ${message}` : "";
}

function slotStyle(layout: CanvasLayoutBox): Record<string, string> {
  return {
    gridColumn: `${Math.floor(layout.x) + 1} / span ${Math.max(1, Math.floor(layout.w))}`,
    gridRow: `${Math.floor(layout.y) + 1} / span ${Math.max(1, Math.floor(layout.h))}`,
    zIndex: String(Math.floor(layout.z ?? 0))
  };
}

function gridMetrics(canvas: HTMLElement): CanvasGridMetrics {
  const styles = getComputedStyle(canvas);
  const columns = readGridColumnCount(styles);
  const rowHeight = parseFloat(styles.getPropertyValue("grid-auto-rows")) || 72;
  const gap = parseFloat(styles.columnGap || styles.gap) || 12;
  const width = canvas.getBoundingClientRect().width;
  const columnWidth = columns > 0 ? (width - gap * Math.max(0, columns - 1)) / columns : width;
  return { columns: Math.max(1, columns), columnWidth, rowHeight, gap };
}

function readGridColumnCount(styles: CSSStyleDeclaration): number {
  const customColumns = Number(styles.getPropertyValue("--yeelight-canvas-columns"));
  if (Number.isFinite(customColumns) && customColumns > 0) return Math.floor(customColumns);
  const trimmed = styles.getPropertyValue("grid-template-columns").trim();
  if (!trimmed || trimmed === "none") return 12;
  const repeat = trimmed.match(/^repeat\((\d+),/);
  if (repeat) return Number(repeat[1]);
  return trimmed.split(/\s+/).length;
}

function toFinite(value: unknown): number | undefined {
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const number = Math.floor(Number(value));
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, number));
}
