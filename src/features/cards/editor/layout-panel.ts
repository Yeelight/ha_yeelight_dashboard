import { html, type TemplateResult } from "lit";

import { localize, type TranslationKey } from "../../../shared/i18n/index";
import { GRID_SIZE_PRESETS } from "./presets";
import type { DashboardCardConfig, HomeAssistant } from "../types";

/** 栅格预览 + 尺寸预设按钮（布局面板的右半部分）。 */
export interface LayoutPanelState {
  hass: HomeAssistant | undefined;
  config: DashboardCardConfig;
  current: { columns: number; rows: number };
}

export function renderGridPreview(hass: HomeAssistant | undefined, options: { columns: number; rows: number }): TemplateResult {
  return html`
    <div class="grid-preview" aria-label=${localize(hass, "editor.grid_preview")}>
      <div class="grid-preview-head">
        <span>${localize(hass, "editor.grid_preview")}</span>
        <strong>${localize(hass, "editor.grid_preview_size", { columns: options.columns, rows: options.rows })}</strong>
      </div>
      <div class="grid-preview-track" aria-hidden="true">
        <span style=${`--preview-columns:${options.columns}; --preview-rows:${options.rows}`}></span>
      </div>
    </div>
  `;
}

/** 预设是否为当前尺寸：同时比较列与行，缺省视为空串参与比较。 */
export function isGridPresetActive(config: DashboardCardConfig, preset: DashboardCardConfig["grid_options"]): boolean {
  const current = config.grid_options || {};
  const target = preset || {};
  return (current.columns ?? "") === (target.columns ?? "") && (current.rows ?? "") === (target.rows ?? "");
}

export function renderGridPresets(
  hass: HomeAssistant | undefined,
  config: DashboardCardConfig,
  onApply: (gridOptions: DashboardCardConfig["grid_options"]) => void
): TemplateResult {
  return html`
    <div class="preset-bar" aria-label=${localize(hass, "editor.grid_preset")}>
      <span>${localize(hass, "editor.grid_preset")}</span>
      <div class="preset-actions">
        ${GRID_SIZE_PRESETS.map(
          (preset) => html`
            <button class=${isGridPresetActive(config, preset.grid_options) ? "active" : ""} type="button" @click=${() => onApply(preset.grid_options)}>
              ${localize(hass, `editor.grid_preset.${preset.key}` as TranslationKey)}
            </button>
          `
        )}
      </div>
    </div>
  `;
}
