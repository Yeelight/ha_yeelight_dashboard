import { localize, type TranslationKey } from "../../../shared/i18n/index";
import { recommendedDomainsForCard } from "../../../shared/ui/entity-picker";
import { contentHelper } from "./content-fields";
import type { DashboardCardConfig, HomeAssistant } from "../types";

/** 表单字段 → 翻译键。新增字段必须在这里登记，否则表单会显示原始英文键名。 */
export const FORM_LABELS: Record<string, TranslationKey> = {
  type: "editor.card_type",
  subtype: "editor.subtype",
  title: "editor.title",
  subtitle: "editor.subtitle",
  content: "editor.content",
  image_url: "editor.image_url",
  image_urls_text: "editor.image_urls",
  url: "editor.url",
  item_limit: "editor.item_limit",
  grid_columns: "editor.grid_columns",
  grid_rows: "editor.grid_rows",
  density: "editor.density",
  variant: "editor.variant",
  show_metrics: "editor.show_metrics",
  show_actions: "editor.show_actions",
  show_area_summaries: "editor.show_area_summaries"
};

/** ha-form 的 computeLabel 回调。 */
export function labelFor(hass: HomeAssistant | undefined, schema: Record<string, unknown>): string {
  const name = typeof schema.name === "string" ? schema.name : "";
  const key = FORM_LABELS[name];
  return key ? localize(hass, key) : name;
}

/** ha-form 的 computeHelper 回调：给字段补一句"这个字段在做什么"。 */
export function helperFor(
  hass: HomeAssistant | undefined,
  schema: Record<string, unknown>,
  config: DashboardCardConfig
): string {
  if (schema.name === "type") {
    return localize(hass, "editor.card_type_domains", {
      domains: recommendedDomainsForCard(config.type, config.subtype).join(", ") || "-"
    });
  }
  if (schema.name === "subtype") return localize(hass, "editor.subtype_hint");
  if (typeof schema.name === "string") return contentHelper(hass, config.type, schema.name);
  return "";
}
