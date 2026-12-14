import type { HomeAssistant } from "../../types";
import { EN, ZH, type TranslationKey } from "./translations";

export type { TranslationKey } from "./translations";

export function localize(
  hass: HomeAssistant | undefined,
  key: TranslationKey,
  values: Record<string, string | number> = {}
): string {
  return localizeLanguage(hass?.locale?.language ?? hass?.language, key, values);
}

export function localizeLanguage(
  language: string | undefined,
  key: TranslationKey,
  values: Record<string, string | number> = {}
): string {
  const dictionary: Record<string, string> = isChinese(language) ? ZH : EN;
  return interpolate(dictionary[key] ?? EN[key], values);
}

export function stateText(hass: HomeAssistant | undefined, state: string): string {
  const key = `state.${state}` as TranslationKey;
  return key in EN ? localize(hass, key) : state;
}

/**
 * 状态有本地化文案才返回它，否则返回 null。
 *
 * stateText 对没有词条的状态是原样返回的——数值类实体（"12.5"）拿到的就是 "12.5"，
 * 调用方没法区分"这是译文"还是"这是原文"，也就没法决定要不要退回自己的备用文案。
 */
export function stateTextOrNull(hass: HomeAssistant | undefined, state: string): string | null {
  const key = `state.${state}` as TranslationKey;
  return key in EN ? localize(hass, key) : null;
}

/**
 * 实体副标题用的状态文案。
 *
 * 场景、按钮、计划这类实体在 HA 里没有面向用户的状态值（原始值是 unknown 或时间戳），
 * 直接翻译会显示成“未知”；这里按域换成有意义的说法，确实没什么可说的就返回空串，由调用方决定是否省略这一行。
 */
/** 传感器读数带上单位（“23.4°C”），其余实体走 entityStateText。 */
export function entityReadingText(
  hass: HomeAssistant | undefined,
  entity: { domain: string; state: string; attributes: Record<string, unknown> }
): string {
  const text = entityStateText(hass, entity);
  const unit = typeof entity.attributes.unit_of_measurement === "string" ? entity.attributes.unit_of_measurement : "";
  if (entity.domain !== "sensor" || !unit || entity.state === "unknown" || entity.state === "unavailable") return text;
  return `${entity.state}${unit}`;
}

export function entityStateText(hass: HomeAssistant | undefined, entity: { domain: string; state: string }): string {
  switch (entity.domain) {
    case "scene":
    case "button":
    case "schedule":
      return "";
    case "script":
      return entity.state === "on" ? localize(hass, "state.running") : "";
    case "automation":
      return localize(hass, entity.state === "on" ? "state.enabled" : "state.disabled");
    case "update":
      // update 实体的 on / off 是「有没有待装的更新」，译成「开启」会出现在提醒列表里
      return entity.state === "on" ? localize(hass, "label.update_available") : "";
    default:
      // 事件类实体的 state 是触发时间（ISO 串）。直接显示原始串既难读又占位，改成「x 分钟前」。
      return ISO_STATE.test(entity.state) ? relativeTime(hass, entity.state) || stateText(hass, entity.state) : stateText(hass, entity.state);
  }
}

const ISO_STATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/**
 * 带域前缀的状态文案（温控的 preset_mode / hvac_action 等）。
 * 先问 HA 自己的本地化（这些词表只有 HA 有），再查我们的 state.* 词条，都没有就返回 null 让调用方省略。
 */
export function domainStateText(hass: HomeAssistant | undefined, domain: string, attribute: string, value: unknown): string | null {
  if (typeof value !== "string" || !value || value === "none" || value === "unavailable" || value === "unknown") return null;
  // HA 把这类文案放在 state.<domain>.<attribute>.<value>（如 state.climate.preset_mode.eco）。
  const haLabel = hass?.localize?.(`state.${domain}.${attribute}.${value}`);
  if (haLabel && !haLabel.includes("state.climate") && !haLabel.includes(`state.${domain}.${attribute}`)) return haLabel;
  return stateTextOrNull(hass, value);
}

/**
 * 「x 分钟前」这类相对时间：走 Intl.RelativeTimeFormat，语言跟随 HA，不另抄词表。
 * 超过一天的直接显示本地日期时间（“12月5日 20:15”），比“37 小时前”好读。
 */
export function relativeTime(hass: HomeAssistant | undefined, iso: string | undefined): string {
  const time = Date.parse(iso || "");
  if (!Number.isFinite(time)) return "";
  const diff = Date.now() - time;
  const locale = hass?.locale?.language || hass?.language || "zh-Hans";
  const format = (value: number, unit: Intl.RelativeTimeFormatUnit): string => new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(value, unit);
  if (diff < 60_000) return format(0, "second");
  if (diff < 3_600_000) return format(-Math.round(diff / 60_000), "minute");
  if (diff < 86_400_000) return format(-Math.round(diff / 3_600_000), "hour");
  // 短月份名在中文里就是「12月3日」，numeric 在 Node/ICU 的中文下会给「12/3」这种美式写法。
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(time);
}

export function isChineseLanguage(language: string | undefined): boolean {
  return isChinese(language);
}

function isChinese(language: string | undefined): boolean {
  return !language || /^zh(?:$|[-_])/i.test(language);
}

function interpolate(template: string, values: Record<string, string | number>): string {
  return Object.entries(values).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, String(value)), template);
}
