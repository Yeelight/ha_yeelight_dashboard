import { html, type TemplateResult } from "lit";

import { localize, type TranslationKey } from "../../../shared/i18n/index";
import { renderHaForm } from "./form-ha";
import { renderNativeSelect, selectSelector } from "./form-selectors";
import {
  asDensity,
  asOptionalNumber,
  asVariant,
  cleanPatch,
  gridPatch,
  has,
  pickDefined,
  setOptionalNumber,
  valueAsNumber,
  type EditorPatch,
  type FormSchema,
  type FormValue
} from "./form-types";
import type { DashboardCardConfig, HomeAssistant } from "../types";

/** 布局表单：条目上限、栅格尺寸、密度、变体。 */
export function renderLayoutForm(
  hass: HomeAssistant | undefined,
  config: DashboardCardConfig,
  onPatch: (patch: EditorPatch) => void
): TemplateResult {
  if (customElements.get("ha-form")) {
    return renderHaForm(hass, layoutFormData(config), layoutFormSchema(hass), (value) => onPatch(layoutPatch(value, config)));
  }
  return html`
    <div class="grid">
      <label>
        <span>${localize(hass, "editor.item_limit")}</span>
        <input type="number" min="1" max="24" .value=${config.item_limit === undefined ? "" : String(config.item_limit)} @change=${(event: Event) => onPatch({ item_limit: valueAsNumber(event) })} />
      </label>
      <label>
        <span>${localize(hass, "editor.grid_columns")}</span>
        <input type="number" min="2" max="12" .value=${config.grid_options?.columns === undefined ? "" : String(config.grid_options.columns)} @change=${(event: Event) => onPatch(gridPatch(config, "columns", valueAsNumber(event)))} />
      </label>
      <label>
        <span>${localize(hass, "editor.grid_rows")}</span>
        <input type="number" min="1" max="12" .value=${config.grid_options?.rows === undefined ? "" : String(config.grid_options.rows)} @change=${(event: Event) => onPatch(gridPatch(config, "rows", valueAsNumber(event)))} />
      </label>
      ${renderNativeSelect(hass, config, "density", ["comfortable", "compact"], onPatch)}
      ${renderNativeSelect(hass, config, "variant", ["standard", "compact", "panel"], onPatch)}
    </div>
  `;
}

function layoutFormData(config: DashboardCardConfig): FormValue {
  return pickDefined({
    item_limit: config.item_limit,
    grid_columns: config.grid_options?.columns,
    grid_rows: config.grid_options?.rows,
    density: config.density,
    variant: config.variant
  });
}

function layoutFormSchema(hass: HomeAssistant | undefined): FormSchema {
  return [
    {
      type: "grid",
      name: "",
      schema: [
        { name: "item_limit", selector: { number: { min: 1, max: 24, mode: "box" } } },
        { name: "density", selector: selectSelector(["comfortable", "compact"], (value) => localize(hass, `editor.density.${value}` as TranslationKey)) },
        { name: "variant", selector: selectSelector(["standard", "compact", "panel"], (value) => localize(hass, `editor.variant.${value}` as TranslationKey)) }
      ]
    },
    {
      type: "grid",
      name: "",
      schema: [
        { name: "grid_columns", selector: { number: { min: 2, max: 12, mode: "box" } } },
        { name: "grid_rows", selector: { number: { min: 1, max: 12, mode: "box" } } }
      ]
    }
  ];
}

function layoutPatch(value: FormValue, config: DashboardCardConfig): EditorPatch {
  const patch: EditorPatch = cleanPatch({
    ...(has(value, "item_limit") ? { item_limit: asOptionalNumber(value.item_limit) } : {}),
    ...(has(value, "density") ? { density: asDensity(value.density) } : {}),
    ...(has(value, "variant") ? { variant: asVariant(value.variant) } : {})
  });
  if (has(value, "grid_columns") || has(value, "grid_rows")) {
    const gridOptions = { ...(config.grid_options || {}) };
    if (has(value, "grid_columns")) setOptionalNumber(gridOptions, "columns", value.grid_columns);
    if (has(value, "grid_rows")) setOptionalNumber(gridOptions, "rows", value.grid_rows);
    patch.grid_options = Object.keys(gridOptions).length ? gridOptions : undefined;
  }
  return patch;
}
