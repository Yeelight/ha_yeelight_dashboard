import { html, type TemplateResult } from "lit";

import { labelFor } from "./form-labels";
import type { FormSchema, FormValue } from "./form-types";
import type { HomeAssistant } from "../types";

/** ha-form 外壳：三个表单（内容/布局/可见性）共用。 */
export function renderHaForm(
  hass: HomeAssistant | undefined,
  data: FormValue,
  schema: FormSchema,
  onValue: (value: FormValue) => void,
  computeHelper: (schema: Record<string, unknown>) => string = () => ""
): TemplateResult {
  return html`
    <ha-form
      .hass=${hass}
      .data=${data}
      .schema=${schema}
      .computeLabel=${(item: Record<string, unknown>) => labelFor(hass, item)}
      .computeHelper=${computeHelper}
      @value-changed=${(event: CustomEvent<{ value?: FormValue }>) => onValue(event.detail.value || {})}
    ></ha-form>
  `;
}

/**
 * 唤醒 ha-form 及其依赖：HA 的卡片编辑器组件是懒加载的，
 * 通过 hui-tile-card.getConfigElement() 触发注册，不能直接 import。
 */
export function loadCardEditorHaComponents(): void {
  if (!customElements.get("ha-form")) {
    (customElements.get("hui-tile-card") as { getConfigElement?: () => unknown } | undefined)?.getConfigElement?.();
  }
}
