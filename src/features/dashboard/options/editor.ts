import { LitElement, html, type TemplateResult } from "lit";

import {
  AREA_MODE_OPTIONS,
  FOLLOW_USER_THEME,
  LAYOUT_OPTIONS,
  PROFILE_OPTIONS,
  SCOPE_OPTIONS,
  THEME_OPTIONS,
  VIEW_OPTIONS,
  normalizeConfig
} from "../config";
import type { DashboardLayoutOverride, DashboardLayoutOverrides, DashboardViewKey, HomeAssistant, LovelaceCardConfig, YeelightDashboardConfig } from "../../../types";
import { localize, type TranslationKey } from "../../../shared/i18n/index";
import { areaEntries } from "../../../domain/home/registry";
import { strategyEditorStyles } from "./editor.styles";
import { withPresetOverrides, type CanvasPresetKey } from "../../../shared/layout/canvas-presets";
import { YeelightDashboardStrategy } from "../strategy";
import {
  buildLayoutOverrides,
  defaultKeyForView,
  defaultLayoutDraft,
  draftFromOverrides,
  parseLayoutOverrides,
  removeLayoutOverride,
  renderLayoutOverridesEditor,
  resetViewLayoutOverrides,
  type LayoutOverrideDraft,
  type LayoutPreviewCards
} from "./layout-overrides";
import { renderProfilePresetsEditor, themeLabel } from "./profile-presets";

export class YeelightDashboardStrategyEditor extends LitElement {
  static override styles = strategyEditorStyles;

  private config = normalizeConfig();
  private _hass?: HomeAssistant;
  private layoutError = "";
  private layoutMessage = "";
  private layoutDraft: LayoutOverrideDraft = defaultLayoutDraft();
  /** 当前草稿视图在画布上的真实卡（异步取自策略），预设围绕它们排骨架。 */
  private layoutPreview?: LayoutPreviewCards;
  private layoutPreviewToken = 0;
  /** 表单里有没有用户正在输入、还没应用的数字（有则不让预览重算覆盖它）。 */
  private layoutDirty = false;

  setConfig(config: Partial<YeelightDashboardConfig>): void {
    this.config = normalizeConfig(config);
    this.layoutDraft = draftFromOverrides(this.config.layout_overrides, this.layoutDraft, this.layoutPreview);
    void this.refreshLayoutPreview();
    this.requestUpdate();
  }

  set hass(value: HomeAssistant | undefined) {
    this._hass = value;
    void this.refreshLayoutPreview();
    this.requestUpdate();
  }

  get hass(): HomeAssistant | undefined {
    return this._hass;
  }

  protected override render(): TemplateResult {
    return html`
      <div class="editor">
        ${renderProfilePresetsEditor(this.hass, this.config, { onApplyProfile: this.applyProfile })}
        ${this.renderSelect("editor.strategy.profile", "profile", PROFILE_OPTIONS)}
        ${this.renderSelect("editor.strategy.theme", "theme", THEME_OPTIONS)}
        ${this.renderThemeNotice()}
        ${this.renderSelect("editor.strategy.scope", "scope", SCOPE_OPTIONS)}
        ${this.renderSelect("editor.strategy.layout", "layout_mode", LAYOUT_OPTIONS)}
        ${this.renderSelect("editor.strategy.areas", "area_mode", AREA_MODE_OPTIONS)}
        ${this.renderAreas()}
        ${this.renderViews()}
        ${this.renderPreferences()}
        ${this.renderLayoutOverrides()}
      </div>
    `;
  }

  private renderSelect(labelKey: TranslationKey, key: keyof YeelightDashboardConfig, options: string[]): TemplateResult {
    const current = String(this.config[key]);
    return html`
      <label>
        <span>${localize(this.hass, labelKey)}</span>
        <select @change=${(event: Event) => this.updateValue(key, (event.target as HTMLSelectElement).value)}>
          ${options.map((option) => html`<option value=${option} ?selected=${option === current}>${this.optionLabel(key, option)}</option>`)}
        </select>
      </label>
    `;
  }

  private renderThemeNotice(): TemplateResult {
    if (themeAvailable(this.hass, this.config.theme) !== false) return html``;
    return html` <div class="notice">${localize(this.hass, "editor.strategy.theme_missing")}</div> `;
  }

  private updateValue(key: keyof YeelightDashboardConfig, value: string): void {
    if (key === "profile") {
      this.applyProfile(value as YeelightDashboardConfig["profile"]);
      return;
    }
    this.commit({ ...this.config, [key]: value });
  }

  private applyProfile = (profile: YeelightDashboardConfig["profile"]): void => {
    this.commit({
      profile,
      area_mode: this.config.area_mode,
      selected_areas: this.config.selected_areas,
      labels: this.config.labels,
      layout_overrides: this.config.layout_overrides
    });
  };

  private renderAreas(): TemplateResult {
    const areas = registryAreas(this.hass);
    if (this.config.area_mode !== "selected" || !areas.length) return html``;
    const selected = new Set(this.config.selected_areas);
    return html`
      <fieldset>
        <legend>${localize(this.hass, "editor.strategy.selected_areas")}</legend>
        <div class="check-grid">
          ${areas.map(
            (area) => html`
              <label class="checkbox">
                <input
                  type="checkbox"
                  .checked=${selected.has(area.area_id)}
                  @change=${(event: Event) => this.updateArea(area.area_id, (event.target as HTMLInputElement).checked)}
                />
                <span>${area.name}</span>
              </label>
            `
          )}
        </div>
      </fieldset>
    `;
  }

  private renderViews(): TemplateResult {
    return html`
      <fieldset>
        <legend>${localize(this.hass, "editor.strategy.views")}</legend>
        <div class="check-grid">
          ${VIEW_OPTIONS.map(
            (view) => html`
              <label class="checkbox">
                <input
                  type="checkbox"
                  .checked=${this.config.views[view] !== false}
                  @change=${(event: Event) => this.updateView(view, (event.target as HTMLInputElement).checked)}
                />
                <span>${localize(this.hass, `editor.strategy.view.${view}` as TranslationKey)}</span>
              </label>
            `
          )}
        </div>
      </fieldset>
    `;
  }

  private renderPreferences(): TemplateResult {
    return html`
      <fieldset>
        <legend>${localize(this.hass, "editor.strategy.preferences")}</legend>
        ${this.renderPreferenceSelect("editor.density", "density", ["comfortable", "compact"])}
        ${this.renderPreferenceNumber("editor.strategy.scene_limit", "scene_limit", 1, 24)}
        ${this.renderPreferenceCheckbox("editor.strategy.show_offline", "show_offline")}
      </fieldset>
    `;
  }

  private renderLayoutOverrides(): TemplateResult {
    if (this.config.layout_mode !== "canvas") return html``;
    return renderLayoutOverridesEditor(
      this.hass,
      this.config.layout_overrides,
      this.layoutDraft,
      { error: this.layoutError, message: this.layoutMessage },
      {
        onViewChange: this.updateLayoutDraftView,
        onKeyChange: this.updateLayoutDraftKey,
        onFieldChange: this.updateLayoutDraftField,
        onPreset: this.applyLayoutPreset,
        onUseExisting: this.useExistingLayoutOverride,
        onApply: this.applyLayoutDraft,
        onRemove: this.removeLayoutDraft,
        onJsonChange: this.updateLayoutOverrides,
        onClear: this.clearLayoutOverrides,
        onResetView: this.resetViewLayout
      },
      this.layoutPreview
    );
  }

  /**
   * 取草稿视图在画布上的真实卡。画布模式只在 panel 档 / 手动切 canvas 时出现，
   * 策略生成是异步的：用自增 token 丢弃过期结果（用户已经切到别的视图 / 配置又变了）。
   */
  private async refreshLayoutPreview(): Promise<void> {
    const token = ++this.layoutPreviewToken;
    const view = this.layoutDraft.view;
    if (this.config.layout_mode !== "canvas" || !this._hass) {
      this.layoutPreview = undefined;
      return;
    }
    const config = this.config;
    try {
      const dashboard = await YeelightDashboardStrategy.generate(config, this._hass);
      if (token !== this.layoutPreviewToken) return;
      const target = dashboard.views.find((item) => item.path === view);
      const cards = target?.cards || [];
      this.layoutPreview = {
        view,
        cards,
        columns: canvasColumnsFromStyle(target?.style),
        labels: Object.fromEntries(
          cards.map((card, index) => [canvasCardKey(card, index), cardTitle(this._hass, card, index)] as const)
        )
      };
    } catch {
      if (token !== this.layoutPreviewToken) return;
      this.layoutPreview = undefined;
    }
    // 卡的默认摆位到手后，表单里还没应用过的草稿要按真实默认值重算（用户正在输入、或这张卡已有覆盖时不动）。
    if (this.layoutPreview && !this.config.layout_overrides?.[this.layoutDraft.view]?.[this.layoutDraft.key] && !this.layoutDirty) {
      this.layoutDraft = draftFromOverrides(this.config.layout_overrides, this.layoutDraft, this.layoutPreview);
    }
    this.requestUpdate();
  }

  private renderPreferenceSelect(labelKey: TranslationKey, key: keyof YeelightDashboardConfig["preferences"], options: string[]): TemplateResult {
    const current = String(this.config.preferences[key]);
    return html`
      <label>
        <span>${localize(this.hass, labelKey)}</span>
        <select @change=${(event: Event) => this.updatePreference(key, (event.target as HTMLSelectElement).value)}>
          ${options.map((option) => html`<option value=${option} ?selected=${option === current}>${this.optionLabel(key, option)}</option>`)}
        </select>
      </label>
    `;
  }

  private renderPreferenceNumber(labelKey: TranslationKey, key: keyof YeelightDashboardConfig["preferences"], min: number, max: number): TemplateResult {
    return html`
      <label>
        <span>${localize(this.hass, labelKey)}</span>
        <input
          type="number"
          min=${min}
          max=${max}
          .value=${String(this.config.preferences[key])}
          @change=${(event: Event) => this.updatePreferenceNumber(event.target as HTMLInputElement, key, min, max)}
        />
      </label>
    `;
  }

  /**
   * 数字项改完按范围收回来并写回输入框。原来直接提交 Number(输入值)：清空输入框会被当成 0，
   * 存成下限 1；输入 99 保存的是 24，输入框里却还显示 99——看得见的数字和存下的配置对不上。
   */
  private updatePreferenceNumber(input: HTMLInputElement, key: keyof YeelightDashboardConfig["preferences"], min: number, max: number): void {
    const current = this.config.preferences[key];
    const parsed = Number(input.value);
    const next = input.value.trim() && Number.isFinite(parsed) ? Math.min(max, Math.max(min, Math.round(parsed))) : current;
    this.commit({ ...this.config, preferences: { ...this.config.preferences, [key]: next } });
    input.value = String(next);
  }

  private renderPreferenceCheckbox(labelKey: TranslationKey, key: keyof YeelightDashboardConfig["preferences"]): TemplateResult {
    return html`
      <label class="checkbox">
        <input
          type="checkbox"
          .checked=${Boolean(this.config.preferences[key])}
          @change=${(event: Event) => this.updatePreference(key, (event.target as HTMLInputElement).checked)}
        />
        <span>${localize(this.hass, labelKey)}</span>
      </label>
    `;
  }

  private optionLabel(key: keyof YeelightDashboardConfig | keyof YeelightDashboardConfig["preferences"], option: string): string {
    if (key === "theme") return themeLabel(this.hass, option);
    const map: Partial<Record<string, string>> = {
      profile: `editor.strategy.profile.${option}`,
      scope: `editor.strategy.scope.${option}`,
      layout_mode: `editor.strategy.layout.${option}`,
      area_mode: `editor.strategy.area.${option}`,
      density: `editor.density.${option}`
    };
    const keyPath = map[String(key)];
    return keyPath ? localize(this.hass, keyPath as TranslationKey) : option;
  }

  private updateArea(areaId: string, enabled: boolean): void {
    const next = new Set(this.config.selected_areas);
    if (enabled) next.add(areaId);
    else next.delete(areaId);
    this.commit({ ...this.config, selected_areas: [...next] });
  }

  private updateView(view: DashboardViewKey, enabled: boolean): void {
    this.commit({ ...this.config, views: { ...this.config.views, [view]: enabled } });
  }

  private updatePreference(key: keyof YeelightDashboardConfig["preferences"], value: string | number | boolean): void {
    this.commit({ ...this.config, preferences: { ...this.config.preferences, [key]: value } });
  }

  private updateLayoutDraftView = (view: DashboardViewKey): void => {
    const key = this.config.layout_overrides?.[view]?.[this.layoutDraft.key] ? this.layoutDraft.key : defaultKeyForView(view);
    this.layoutDraft = draftFromOverrides(this.config.layout_overrides, { ...defaultLayoutDraft(view), key }, this.layoutPreview);
    this.layoutMessage = "";
    this.layoutError = "";
    this.layoutDirty = false;
    // 换了页面：先把预览收掉，等新页面的卡取回来再画，免得拿上一页的卡冒充。
    if (this.layoutPreview && this.layoutPreview.view !== view) this.layoutPreview = undefined;
    void this.refreshLayoutPreview();
    this.requestUpdate();
  };

  private updateLayoutDraftKey = (key: string): void => {
    this.layoutDraft = draftFromOverrides(this.config.layout_overrides, { ...this.layoutDraft, key }, this.layoutPreview);
    this.layoutMessage = "";
    this.layoutError = "";
    this.layoutDirty = false;
    this.requestUpdate();
  };

  private updateLayoutDraftField = (field: keyof LayoutOverrideDraft, value: string): void => {
    if (field === "view" || field === "key") return;
    const number = Number(value);
    this.layoutDraft = { ...this.layoutDraft, [field]: Number.isFinite(number) ? Math.round(number) : undefined };
    this.layoutMessage = "";
    this.layoutError = "";
    this.layoutDirty = true;
    this.requestUpdate();
  };

  /**
   * 骨架预设直接落盘：它改的是整页，不像单卡微调那样还需要「应用」这一步。
   * 点完之后草稿切到这一页的主视觉，单卡表单里显示它在这个骨架里的位置，可以接着微调。
   */
  private applyLayoutPreset = (preset: CanvasPresetKey): void => {
    const preview = this.layoutPreview;
    if (!preview || preview.view !== this.layoutDraft.view) {
      this.layoutError = localize(this.hass, "editor.strategy.layout_preview_unavailable");
      this.layoutMessage = "";
      this.requestUpdate();
      return;
    }
    const next = withPresetOverrides(this.config.layout_overrides, preview.view, preset, preview.cards, { columns: preview.columns });
    const lead = this.layoutDraft.key.trim() || defaultKeyForView(preview.view);
    this.layoutDraft = draftFromOverrides(next, { ...defaultLayoutDraft(preview.view), key: lead }, preview);
    this.layoutDirty = false;
    this.layoutError = "";
    this.layoutMessage = localize(this.hass, "editor.strategy.layout_preset_applied");
    this.commit({ ...this.config, layout_overrides: next });
  };

  /** 与画布视图里的「恢复默认布局」同一语义：清掉这一页的覆盖，卡回到默认摆位。 */
  private resetViewLayout = (): void => {
    this.layoutError = "";
    this.layoutMessage = localize(this.hass, "editor.strategy.layout_reset");
    this.layoutDraft = draftFromOverrides(undefined, defaultLayoutDraft(this.layoutDraft.view), this.layoutPreview);
    this.layoutDirty = false;
    this.commit({ ...this.config, layout_overrides: resetViewLayoutOverrides(this.config.layout_overrides, this.layoutDraft.view) });
  };

  private useExistingLayoutOverride = (view: DashboardViewKey, key: string): void => {
    this.layoutDraft = draftFromOverrides(this.config.layout_overrides, { ...defaultLayoutDraft(view), key }, this.layoutPreview);
    this.layoutMessage = "";
    this.layoutError = "";
    this.layoutDirty = false;
    this.requestUpdate();
  };

  private applyLayoutDraft = (): void => {
    const key = this.layoutDraft.key.trim();
    if (!key) {
      this.layoutError = localize(this.hass, "editor.strategy.layout_key_required");
      this.layoutMessage = "";
      this.requestUpdate();
      return;
    }
    const next = buildLayoutOverrides(this.config.layout_overrides, this.layoutDraft, this.layoutPreview);
    this.layoutDraft = { ...this.layoutDraft, key };
    this.layoutError = "";
    this.layoutDirty = false;
    this.layoutMessage = localize(this.hass, "editor.strategy.layout_applied");
    this.commit({ ...this.config, layout_overrides: next });
  };

  private removeLayoutDraft = (): void => {
    this.layoutError = "";
    this.layoutMessage = localize(this.hass, "editor.strategy.layout_removed");
    this.commit({ ...this.config, layout_overrides: removeLayoutOverride(this.config.layout_overrides, this.layoutDraft) });
  };

  private updateLayoutOverrides = (value: string): void => {
    const trimmed = value.trim();
    if (!trimmed) {
      this.layoutError = "";
      this.layoutMessage = "";
      this.commit({ ...this.config, layout_overrides: undefined });
      return;
    }
    try {
      const parsed = parseLayoutOverrides(trimmed);
      this.layoutError = "";
      this.layoutMessage = "";
      this.layoutDraft = draftFromOverrides(parsed, this.layoutDraft, this.layoutPreview);
      this.layoutDirty = false;
      this.commit({ ...this.config, layout_overrides: parsed });
    } catch {
      this.layoutError = localize(this.hass, "editor.strategy.invalid_json");
      this.layoutMessage = "";
      this.requestUpdate();
    }
  };
  private clearLayoutOverrides = (): void => {
    this.layoutError = "";
    this.layoutMessage = localize(this.hass, "editor.strategy.layout_reset");
    this.layoutDraft = defaultLayoutDraft(this.layoutDraft.view);
    this.commit({ ...this.config, layout_overrides: undefined });
  };

  private commit(config: Partial<YeelightDashboardConfig>): void {
    this.config = normalizeConfig(config);
    this.dispatchEvent(
      new CustomEvent("config-changed", {
        bubbles: true,
        composed: true,
        detail: { config: this.config }
      })
    );
    // 范围 / 视图开关 / 档位都会改这一页有哪些卡，预览要跟着重取。
    void this.refreshLayoutPreview();
    this.requestUpdate();
  }
}

function registryAreas(hass: HomeAssistant | undefined): Array<{ area_id: string; name: string }> {
  return areaEntries(hass).filter(
    (area): area is { area_id: string; name: string } => typeof area.area_id === "string" && typeof area.name === "string"
  );
}

/** 与画布视图 canvasColumns() 同源：列数写在视图 style 的自定义属性里。 */
function canvasColumnsFromStyle(style: Record<string, string> | undefined): number {
  const columns = Math.floor(Number(style?.["--yeelight-canvas-columns"]));
  return Number.isFinite(columns) && columns > 0 ? Math.max(1, Math.min(24, columns)) : 12;
}

/** 与 canvas-layout semanticKey() 同一规则：view_layout.key 优先，否则 type:title。 */
function canvasCardKey(card: LovelaceCardConfig, index: number): string {
  const layout = card.view_layout as { key?: unknown } | undefined;
  if (layout && typeof layout.key === "string" && layout.key.trim()) return layout.key.trim();
  const title = typeof card.title === "string" ? card.title : "";
  const entity = typeof card.entity === "string" ? card.entity : "";
  const type = card.type.replace(/^custom:/, "");
  return [type, title || entity || index].join(":").toLowerCase().replace(/[^a-z0-9_.:-]+/g, "-");
}

function cardTitle(hass: HomeAssistant | undefined, card: LovelaceCardConfig, index: number): string {
  if (typeof card.title === "string" && card.title.trim()) return card.title;
  if (typeof card.entity === "string" && hass?.states?.[card.entity]) {
    const name = hass.states[card.entity]?.attributes.friendly_name;
    if (typeof name === "string" && name.trim()) return name;
  }
  const kind = card.type.replace(/^custom:yeelight-dashboard-/, "").replace(/-card$/, "");
  const typeLabel = localize(hass, `editor.card_type.${kind}` as TranslationKey);
  return typeLabel !== `editor.card_type.${kind}` ? typeLabel : card.type || `#${index + 1}`;
}

function themeAvailable(hass: HomeAssistant | undefined, theme: string): boolean | undefined {
  // 「跟随用户主题」不靠易来主题集，主题没装好也能选。
  if (theme === FOLLOW_USER_THEME) return true;
  const themes = hass?.themes?.themes;
  if (!themes || typeof themes !== "object" || !Object.keys(themes).length) return undefined;
  return Object.prototype.hasOwnProperty.call(themes, theme);
}
