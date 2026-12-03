import { html, type TemplateResult } from "lit";

import { localize, type TranslationKey } from "../../../shared/i18n/index";
import { DASHBOARD_CARD_DEFINITIONS } from "../definitions";
import { renderCardTypeControl } from "./card-type";
import {
  contentFormDataFields,
  contentFormSchemaFields,
  contentPatchFields,
  renderImageSourceEditor,
  renderNativeContentFields
} from "./content-fields";
import { renderHaForm } from "./form-ha";
import { helperFor } from "./form-labels";
import { renderNativeSubtypeSelect } from "./form-selectors";
import { selectSelector } from "./form-selectors";
import { has, pickDefined, type EditorPatch, type FormSchema, type FormValue } from "./form-types";
import { asString, cleanPatch } from "./form-types";
import { renderNoteContentEditor } from "./note-content";
import { renderPanelActionsContentEditor } from "./panel-actions-content";
import { subtypeOptionsForType } from "../subtypes";
import type { DashboardCardConfig, HomeAssistant } from "../types";

/** 内容表单：卡片类型、子类型、标题、正文、图片、备注、面板动作。 */
export function renderContentForm(
  hass: HomeAssistant | undefined,
  config: DashboardCardConfig,
  onPatch: (patch: EditorPatch) => void,
  onRecommend: () => void
): TemplateResult {
  if (customElements.get("ha-form")) {
    return html`
      ${renderHaForm(hass, contentFormData(config), contentFormSchema(hass, config), (value) => onPatch(contentPatch(value)), (schema) => helperFor(hass, schema, config))}
      ${renderImageSourceEditor(hass, config, onPatch)}
      ${renderNoteContentEditor(hass, config, onPatch)}
      ${renderPanelActionsContentEditor(hass, config, onPatch)}
      ${renderCardTypeControl(hass, config, (type) => onPatch({ type }), onRecommend, { compact: true })}
    `;
  }
  return html`
    ${renderCardTypeControl(hass, config, (type) => onPatch({ type }), onRecommend)}
    ${renderNativeSubtypeSelect(hass, config, onPatch)}
    <label>
      <span>${localize(hass, "editor.title")}</span>
      <input .value=${config.title || ""} @input=${(event: Event) => onPatch({ title: (event.target as HTMLInputElement).value })} />
    </label>
    <label>
      <span>${localize(hass, "editor.subtitle")}</span>
      <input .value=${config.subtitle || ""} @input=${(event: Event) => onPatch({ subtitle: (event.target as HTMLInputElement).value })} />
    </label>
    ${renderNativeContentFields(hass, config, onPatch)}
    ${renderImageSourceEditor(hass, config, onPatch)}
    ${renderNoteContentEditor(hass, config, onPatch)}
    ${renderPanelActionsContentEditor(hass, config, onPatch)}
    <label>
      <span>${localize(hass, "editor.entities")}</span>
      <textarea .value=${(config.entities || []).join("\n")} @change=${(event: Event) => onPatch({ entities: (event.target as HTMLTextAreaElement).value.split(/\s+/).filter(Boolean) })}></textarea>
      <span class="hint">${localize(hass, "editor.entities_hint")}</span>
    </label>
  `;
}

function contentFormData(config: DashboardCardConfig): FormValue {
  return pickDefined({
    type: config.type,
    subtype: config.subtype,
    title: config.title,
    subtitle: config.subtitle,
    ...contentFormDataFields(config)
  });
}

function contentFormSchema(hass: HomeAssistant | undefined, config: DashboardCardConfig): FormSchema {
  const subtypeOptions = subtypeOptionsForType(config.type);
  const subtypeSchema = subtypeOptions.length
    ? [
        {
          name: "subtype",
          selector: selectSelector(subtypeOptions.map((option) => option.value), (value) => localize(hass, `editor.subtype.${value}` as TranslationKey))
        }
      ]
    : [];
  return [
    {
      name: "type",
      selector: {
        select: {
          mode: "dropdown",
          options: DASHBOARD_CARD_DEFINITIONS.map((definition) => ({
            value: definition.type,
            label: localize(hass, `editor.card_type.${definition.kind}` as TranslationKey)
          }))
        }
      }
    },
    ...subtypeSchema,
    {
      type: "grid",
      name: "",
      schema: [
        { name: "title", selector: { text: {} } },
        { name: "subtitle", selector: { text: {} } }
      ]
    },
    ...contentFormSchemaFields(config.type)
  ];
}

function contentPatch(value: FormValue): EditorPatch {
  return cleanPatch({
    ...(has(value, "type") ? { type: asString(value.type) } : {}),
    ...(has(value, "subtype") ? { subtype: asString(value.subtype) } : {}),
    ...(has(value, "title") ? { title: asString(value.title) } : {}),
    ...(has(value, "subtitle") ? { subtitle: asString(value.subtitle) } : {}),
    ...contentPatchFields(value, has)
  });
}
