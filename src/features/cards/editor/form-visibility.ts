import { html, type TemplateResult } from "lit";

import { renderHaForm } from "./form-ha";
import { renderNativeCheckbox } from "./form-selectors";
import {
  asBoolean,
  cleanPatch,
  has,
  pickDefined,
  type EditorPatch,
  type FormSchema,
  type FormValue
} from "./form-types";
import type { DashboardCardConfig, HomeAssistant } from "../types";

/** 可见性表单：卡片内部的指标/动作/房间摘要是否显示。 */
export function renderVisibilityForm(
  hass: HomeAssistant | undefined,
  config: DashboardCardConfig,
  onPatch: (patch: EditorPatch) => void
): TemplateResult {
  if (customElements.get("ha-form")) {
    return renderHaForm(hass, visibilityFormData(config), visibilityFormSchema(), (value) => onPatch(visibilityPatch(value)));
  }
  return html`
    ${renderNativeCheckbox(hass, config, "show_metrics", onPatch)}
    ${renderNativeCheckbox(hass, config, "show_actions", onPatch)}
    ${renderNativeCheckbox(hass, config, "show_area_summaries", onPatch)}
  `;
}

function visibilityFormData(config: DashboardCardConfig): FormValue {
  return pickDefined({
    show_metrics: config.show_metrics,
    show_actions: config.show_actions,
    show_area_summaries: config.show_area_summaries
  });
}

function visibilityFormSchema(): FormSchema {
  return [
    {
      type: "grid",
      name: "",
      schema: [
        { name: "show_metrics", selector: { boolean: {} } },
        { name: "show_actions", selector: { boolean: {} } },
        { name: "show_area_summaries", selector: { boolean: {} } }
      ]
    }
  ];
}

function visibilityPatch(value: FormValue): EditorPatch {
  return cleanPatch({
    ...(has(value, "show_metrics") ? { show_metrics: asBoolean(value.show_metrics) } : {}),
    ...(has(value, "show_actions") ? { show_actions: asBoolean(value.show_actions) } : {}),
    ...(has(value, "show_area_summaries") ? { show_area_summaries: asBoolean(value.show_area_summaries) } : {})
  });
}
