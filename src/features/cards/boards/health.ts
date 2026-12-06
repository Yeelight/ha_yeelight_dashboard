import { html, nothing, type TemplateResult } from "lit";

import { entityReadingText, localize, type TranslationKey } from "../../../shared/i18n/index";
import type { DashboardCardSummary, HomeAssistant, NormalizedEntity } from "../types";
import { updateTrailing, type EntityRowRenderer } from "./entity-tile";
import { excludeConfigEntities } from "../../../domain/entities";

type HealthRenderHost = HTMLElement & { hass?: HomeAssistant };

type HealthGroup = {
  key: string;
  icon: string;
  labelKey: TranslationKey;
  entities: NormalizedEntity[];
  tone: "ok" | "warn" | "neutral";
};

export function renderHealthBoard(
  host: HealthRenderHost,
  summary: DashboardCardSummary,
  subtype: string | undefined,
  limit: number,
  renderEntityRow: EntityRowRenderer,
  zones: readonly string[] = []
): TemplateResult {
  const visible = excludeConfigEntities(summary);
  const focus = healthFocusEntities(visible, subtype).slice(0, Math.max(1, limit));
  const allGroups = visibleHealthGroups(healthGroups(visible), subtype);
  const groups = zones.length ? allGroups.filter((group) => zones.includes(group.key)) : allGroups;
  if (!focus.length && !visible.entities.length) return renderHealthyState(host);
  return html`
    <div class="health-board">
      ${(!zones.length || zones.includes("hero")) && visible.entities.length ? renderHealthHero(host, visible) : nothing}
      ${groups.some((group) => group.entities.length)
        ? html`<div class="health-groups">${groups.filter((group) => group.entities.length).map((group) => renderHealthGroup(host, group))}</div>`
        : nothing}
      ${focus.length
        ? html`
            <div class="section-label">${localize(host.hass, healthFocusLabel(subtype))}</div>
            <div class="entity-list compact health-focus-list">${focus.map((entity) => renderEntityRow(entity, { trailing: updateTrailing(host, host.hass) }))}</div>
          `
        : nothing}
    </div>
  `;
}

function renderHealthHero(host: HealthRenderHost, summary: DashboardCardSummary): TemplateResult {
  const issueCount = summary.issues.length;
  const tone = issueCount ? "warn" : "ok";
  return html`
    <div class=${`health-hero ${tone}`}>
      <ha-icon .icon=${issueCount ? "mdi:alert-circle-outline" : "mdi:check-circle-outline"}></ha-icon>
      <span>
        <strong>${issueCount ? localize(host.hass, "label.health_attention") : localize(host.hass, "label.health_ready")}</strong>
        <small>${summary.online.length} ${localize(host.hass, "metric.online")} · ${summary.updates.length} ${localize(host.hass, "metric.updates")}</small>
      </span>
    </div>
  `;
}

function renderHealthyState(host: HealthRenderHost): TemplateResult {
  return html`
    <div class="health-board">
      <div class="health-ok">
        <ha-icon icon="mdi:check-circle-outline"></ha-icon>
        <span>${localize(host.hass, "empty.no_issues")}</span>
      </div>
    </div>
  `;
}

/** 读数是「未知 / 不可用」时不写在分区块上：一块「6 个事件」下面挂一行「未知」只会让人以为出了问题。 */
const UNKNOWN_STATES = ["unknown", "unavailable"];

function renderHealthGroup(host: HealthRenderHost, group: HealthGroup): TemplateResult {
  return html`
    <div class=${`health-group ${group.tone}`}>
      <ha-icon .icon=${group.icon}></ha-icon>
      <span>
        <strong>${group.entities.length}</strong>
        <small>${localize(host.hass, group.labelKey)}</small>
      </span>
      ${group.entities[0] && !UNKNOWN_STATES.includes(group.entities[0].state)
        ? html`<em>${entityReadingText(host.hass, group.entities[0])}</em>`
        : nothing}
    </div>
  `;
}

function healthGroups(summary: DashboardCardSummary): HealthGroup[] {
  // 「备份修复」单列：名字里带修复/备份/问题的实体，从「需处理」里挪出来，避免同一实体出现两次。
  const repairs = summary.issues.filter((entity) => hasEntityText(entity, REPAIRS_PATTERN));
  const issues = summary.issues.filter((entity) => !repairs.includes(entity));
  return [
    { key: "issues", icon: "mdi:alert-circle-outline", labelKey: "label.issue_list", entities: issues, tone: issues.length ? "warn" : "ok" },
    { key: "updates", icon: "mdi:update", labelKey: "label.updates_focus", entities: summary.entities.filter((entity) => entity.domain === "update"), tone: "neutral" },
    { key: "repairs", icon: "mdi:backup-restore", labelKey: "label.repairs_focus", entities: repairs, tone: repairs.length ? "warn" : "neutral" },
    { key: "network", icon: "mdi:lan", labelKey: "label.network_focus", entities: networkEntities(summary.entities), tone: "neutral" },
    { key: "events", icon: "mdi:calendar-alert", labelKey: "label.events_focus", entities: eventEntities(summary.entities), tone: "neutral" }
  ];
}

const REPAIRS_PATTERN = /\b(repair|backup|restore|修复|备份)\b/i;

function visibleHealthGroups(groups: HealthGroup[], subtype: string | undefined): HealthGroup[] {
  if (subtype === "updates") return groups.filter((group) => group.key === "issues" || group.key === "updates");
  if (subtype === "repairs-backup") return groups.filter((group) => group.key === "issues");
  if (subtype === "network") return groups.filter((group) => group.key === "network");
  if (subtype === "events") return groups.filter((group) => group.key === "events");
  if (subtype === "history") return [];
  return groups;
}

function healthFocusEntities(summary: DashboardCardSummary, subtype: string | undefined): NormalizedEntity[] {
  if (subtype === "updates") return summary.entities.filter((entity) => entity.domain === "update");
  if (subtype === "repairs-backup") return summary.issues.filter((entity) => hasEntityText(entity, REPAIRS_PATTERN));
  if (subtype === "network") return networkEntities(summary.entities);
  if (subtype === "events") return eventEntities(summary.entities);
  if (subtype === "history") return summary.entities.filter((entity) => entity.domain === "sensor");
  // 没有故障时退回「未知状态的设备」：场景、按钮、计划这些实体的 unknown 是常态，不算需要关注。
  return summary.issues.length ? summary.issues : uniqueEntities([...summary.updates, ...summary.unknown.filter((entity) => HEALTH_STATE_DOMAINS.has(entity.domain))]);
}

const HEALTH_STATE_DOMAINS = new Set(["sensor", "binary_sensor", "update", "device_tracker", "person", "camera", "alarm_control_panel", "lock"]);

function healthFocusLabel(subtype: string | undefined): TranslationKey {
  if (subtype === "updates") return "label.updates_focus";
  if (subtype === "repairs-backup") return "label.repairs_focus";
  if (subtype === "network") return "label.network_focus";
  if (subtype === "events") return "label.events_focus";
  if (subtype === "history") return "label.history_focus";
  return "label.issue_list";
}

function networkEntities(entities: NormalizedEntity[]): NormalizedEntity[] {
  return entities.filter((entity) => hasEntityText(entity, /\b(router|gateway|network|wan|lan|wifi|zigbee|thread|matter|iot|路由|网关|网络)\b/i));
}

function eventEntities(entities: NormalizedEntity[]): NormalizedEntity[] {
  return entities.filter((entity) => ["event", "calendar", "todo"].includes(entity.domain));
}

function uniqueEntities(entities: NormalizedEntity[]): NormalizedEntity[] {
  const seen = new Set<string>();
  return entities.filter((entity) => {
    if (seen.has(entity.entityId)) return false;
    seen.add(entity.entityId);
    return true;
  });
}

function hasEntityText(entity: NormalizedEntity, pattern: RegExp): boolean {
  return pattern.test(`${entity.name} ${entity.entityId} ${entity.state} ${String(entity.attributes.device_class || "")}`);
}
