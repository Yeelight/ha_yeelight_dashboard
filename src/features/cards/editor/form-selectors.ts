import { html, type TemplateResult } from "lit";

import { localize, type TranslationKey } from "../../../shared/i18n/index";
import { subtypeOptionsForType } from "../subtypes";
import { FORM_LABELS } from "./form-labels";
import type { EditorPatch } from "./form-types";
import type { DashboardCardConfig, HomeAssistant } from "../types";

/** ha-form 的 select selector（下拉）。 */
export function selectSelector(
  values: string[],
  labelForValue: (value: string) => string
): Record<string, unknown> {
  return {
    select: {
      mode: "dropdown",
      options: values.map((value) => ({ value, label: labelForValue(value) }))
    }
  };
}

/** 原生 select：ha-form 没注册时（老前端/精简环境）的退路。 */
export function renderNativeSelect(
  hass: HomeAssistant | undefined,
  config: DashboardCardConfig,
  key: "density" | "variant",
  values: string[],
  onPatch: (patch: EditorPatch) => void
): TemplateResult {
  return html`
    <label>
      <span>${localize(hass, FORM_LABELS[key])}</span>
      <select .value=${config[key] || ""} @change=${(event: Event) => onPatch({ [key]: (event.target as HTMLSelectElement).value })}>
        ${values.map((value) => html`<option value=${value} .selected=${config[key] === value}>${localize(hass, `editor.${key}.${value}` as TranslationKey)}</option>`)}
      </select>
    </label>
  `;
}

/** 原生 subtype 下拉；当前卡片类型没有子类型时返回空串（不渲染）。 */
export function renderNativeSubtypeSelect(
  hass: HomeAssistant | undefined,
  config: DashboardCardConfig,
  onPatch: (patch: EditorPatch) => void
): TemplateResult | "" {
  const options = subtypeOptionsForType(config.type);
  if (!options.length) return "";
  return html`
    <label>
      <span>${localize(hass, "editor.subtype")}</span>
      <select .value=${config.subtype || ""} @change=${(event: Event) => onPatch({ subtype: (event.target as HTMLSelectElement).value })}>
        ${options.map((option) => html`<option value=${option.value} .selected=${config.subtype === option.value}>${localize(hass, `editor.subtype.${option.value}` as TranslationKey)}</option>`)}
      </select>
      <span class="hint">${localize(hass, "editor.subtype_hint")}</span>
    </label>
  `;
}

/** 原生勾选框。 */
export function renderNativeCheckbox(
  hass: HomeAssistant | undefined,
  config: DashboardCardConfig,
  key: "show_metrics" | "show_actions" | "show_area_summaries",
  onPatch: (patch: EditorPatch) => void
): TemplateResult {
  return html`
    <label class="checkbox">
      <input type="checkbox" .checked=${Boolean(config[key])} @change=${(event: Event) => onPatch({ [key]: (event.target as HTMLInputElement).checked })} />
      <span>${localize(hass, FORM_LABELS[key])}</span>
    </label>
  `;
}
