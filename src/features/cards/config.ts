import type { DashboardAreaSummary, DashboardCardConfig } from "./types";
import { kindFromCardType, normalizeGridOptionsOverride } from "./grid-options";
import { normalizeSubtype } from "./subtypes";

export type NormalizedDashboardCardConfig = DashboardCardConfig & {
  entities: string[];
  area_summaries: DashboardAreaSummary[];
  density: "comfortable" | "compact";
  show_metrics: boolean;
  show_actions: boolean;
  show_area_summaries: boolean;
  variant: "standard" | "compact" | "panel";
  zones: string[];
  area_by_entity: Record<string, string>;
  grid_options?: NonNullable<DashboardCardConfig["grid_options"]>;
};

// 各卡不写 zones 时的默认分区（保持改动前的卡内结构）。
export const DEFAULT_CARD_ZONES: Readonly<Record<string, readonly string[]>> = {
  light: ["hero", "on", "all"],
  routines: ["featured", "scenes", "scripts", "automations", "schedule", "buttons"],
  health: ["hero", "issues", "updates", "repairs", "network", "events"]
};

export function normalizeZones(kind: string, value: unknown): string[] {
  if (Array.isArray(value)) {
    return [...new Set(value.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean))];
  }
  return [...(DEFAULT_CARD_ZONES[kind] ?? [])];
}

export function hasZone(config: Pick<DashboardCardConfig, "zones">, kind: string, zone: string): boolean {
  const zones = Array.isArray(config.zones) ? config.zones : DEFAULT_CARD_ZONES[kind] ?? [];
  return zones.includes(zone);
}

export function normalizeDashboardCardConfig(config: Partial<DashboardCardConfig> = {}): NormalizedDashboardCardConfig {
  const type = typeof config.type === "string" && config.type ? config.type : "custom:yeelight-dashboard-hero-card";
  const kind = kindFromCardType(type);
  return {
    ...config,
    type,
    title: typeof config.title === "string" ? config.title : undefined,
    subtitle: typeof config.subtitle === "string" ? config.subtitle : undefined,
    subtype: normalizeSubtype(kind, config.subtype),
    content: stringValue(config.content),
    image_url: stringValue(config.image_url),
    image_urls: uniqueStrings(config.image_urls),
    url: stringValue(config.url),
    entities: uniqueStrings(config.entities),
    area_summaries: Array.isArray(config.area_summaries) ? config.area_summaries : [],
    density: enumValue(config.density, ["comfortable", "compact"], "comfortable"),
    item_limit: optionalClampedNumber(config.item_limit, 1, 24),
    show_metrics: booleanValue(config.show_metrics, true),
    metrics: Array.isArray(config.metrics) ? uniqueStrings(config.metrics) : undefined,
    show_actions: booleanValue(config.show_actions, true),
    show_area_summaries: booleanValue(config.show_area_summaries, true),
    variant: enumValue(config.variant, ["standard", "compact", "panel"], "standard"),
    zones: normalizeZones(kind, config.zones),
    area_by_entity: recordValue(config.area_by_entity),
    grid_options: normalizeGridOptionsOverride(config.grid_options)
  };
}

function recordValue(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === "string" && item) out[key] = item;
  }
  return out;
}

export function visibleLimit(config: DashboardCardConfig, fallback: number): number {
  return optionalClampedNumber(config.item_limit, 1, 24) ?? fallback;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function uniqueStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean))];
}

function enumValue<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return typeof value === "string" && options.includes(value as T) ? (value as T) : fallback;
}

function optionalClampedNumber(value: unknown, min: number, max: number): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const number = Number(value);
  if (!Number.isFinite(number)) return undefined;
  return Math.min(max, Math.max(min, Math.round(number)));
}

function booleanValue(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}
