import { domainOf, isAvailable } from "./home/registry";
import type { DashboardCardSummary, NormalizedEntity } from "../features/cards/types";
import type { HassEntity, HomeAssistant } from "../types";

const READ_ONLY_DOMAINS = new Set(["sensor", "binary_sensor", "event", "update", "weather", "camera", "person", "device_tracker", "alarm_control_panel", "lock", "schedule"]);
const ACTION_DOMAINS = new Set(["scene", "button"]);
const CONTROL_DOMAINS = new Set(["light", "switch", "fan", "cover", "climate", "humidifier", "media_player", "remote", "lock"]);

export function normalizeEntity(hass: HomeAssistant | undefined, entityId: string | undefined): NormalizedEntity | undefined {
  if (!hass || !entityId) return undefined;
  const stateObj = hass.states[entityId];
  if (!stateObj) return undefined;
  const domain = domainOf(entityId);
  const registry = hass.entities?.[entityId];
  const device = registry?.device_id ? hass.devices?.[registry.device_id] : undefined;
  return {
    entityId,
    domain,
    state: stateObj.state,
    name: entityName(stateObj),
    icon: iconFor(stateObj, domain),
    available: hass.connected !== false && (isAvailable(stateObj) || ACTION_DOMAINS.has(domain)),
    readOnly: READ_ONLY_DOMAINS.has(domain),
    attributes: stateObj.attributes ?? {},
    ...(registry?.entity_category ? { category: registry.entity_category } : {}),
    ...(cleanText(device?.manufacturer) ? { manufacturer: cleanText(device?.manufacturer) } : {}),
    ...(cleanText(device?.model) ? { model: cleanText(device?.model) } : {}),
    ...(stateObj.last_changed ? { lastChanged: stateObj.last_changed } : {})
  };
}

/** 注册表里标成 config / diagnostic 的实体是设置项而非设备本身，健康类卡不应把它们当故障。 */
export function isConfigEntity(entity: NormalizedEntity): boolean {
  return entity.category === "config" || entity.category === "diagnostic";
}

/** 设备注册表的「厂商 型号」；没有注册表数据时返回空串。 */
export function deviceLabel(entity: NormalizedEntity): string {
  return [entity.manufacturer, entity.model].filter(Boolean).join(" ");
}

function cleanText(value: string | null | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

export function summarizeEntities(hass: HomeAssistant | undefined, entityIds: string[]): DashboardCardSummary {
  const entities = entityIds.map((entityId) => normalizeEntity(hass, entityId)).filter((entity): entity is NormalizedEntity => !!entity);
  return buildSummary(entities);
}

/** 健康类卡的摘要：把注册表里标成 config / diagnostic 的设置项剔掉后再统计，避免把「设置项不可用」报成设备故障。 */
export function excludeConfigEntities(summary: DashboardCardSummary): DashboardCardSummary {
  if (!summary.entities.some(isConfigEntity)) return summary;
  return buildSummary(summary.entities.filter((entity) => !isConfigEntity(entity)));
}

/**
 * 登录用户自己的 person 实体：没带定位设备时状态就是 unknown，但它不是「未知设备」。
 * 属性 user_id 对得上当前登录用户（hass.user.id）的，健康类卡不再把它算进未知。
 */
export function excludeUserPerson(summary: DashboardCardSummary, hass: HomeAssistant | undefined): DashboardCardSummary {
  const userId = hass?.user?.id;
  if (!userId) return summary;
  const rest = summary.entities.filter((entity) => !(entity.domain === "person" && entity.attributes.user_id === userId));
  return rest.length === summary.entities.length ? summary : buildSummary(rest);
}

function buildSummary(entities: NormalizedEntity[]): DashboardCardSummary {
  const lights = entities.filter((entity) => entity.domain === "light");
  const unavailable = entities.filter((entity) => entity.state === "unavailable");
  const unknown = entities.filter((entity) => entity.state === "unknown");
  const updates = entities.filter((entity) => entity.domain === "update" && entity.state === "on");
  return {
    entities,
    lights,
    activeLights: lights.filter((entity) => entity.state === "on"),
    routines: entities.filter((entity) => ["scene", "script", "automation", "button", "schedule"].includes(entity.domain)),
    controllable: entities.filter((entity) => CONTROL_DOMAINS.has(entity.domain)),
    updates,
    unknown,
    issues: uniqueEntities([...unavailable, ...updates]),
    unavailable,
    online: entities.filter((entity) => entity.available)
  };
}

export function actionableEntities(summary: DashboardCardSummary): NormalizedEntity[] {
  return [...summary.activeLights, ...summary.routines, ...summary.unavailable].slice(0, 6);
}

function uniqueEntities(entities: NormalizedEntity[]): NormalizedEntity[] {
  const seen = new Set<string>();
  return entities.filter((entity) => {
    if (seen.has(entity.entityId)) return false;
    seen.add(entity.entityId);
    return true;
  });
}

function entityName(stateObj: HassEntity): string {
  const name = stateObj.attributes?.friendly_name;
  return typeof name === "string" && name.trim() ? name : stateObj.entity_id;
}

function iconFor(stateObj: HassEntity, domain: string): string {
  if (typeof stateObj.attributes?.icon === "string" && stateObj.attributes.icon) return stateObj.attributes.icon;
  return (
    {
      light: "mdi:lightbulb",
      switch: "mdi:toggle-switch",
      cover: "mdi:curtains",
      climate: "mdi:thermostat",
      fan: "mdi:fan",
      humidifier: "mdi:air-humidifier",
      weather: "mdi:weather-partly-cloudy",
      sensor: "mdi:gauge",
      binary_sensor: "mdi:checkbox-marked-circle-outline",
      event: "mdi:calendar-alert",
      scene: "mdi:movie-open-play",
      script: "mdi:script-text",
      automation: "mdi:robot",
      button: "mdi:button-pointer",
      schedule: "mdi:calendar-clock",
      update: "mdi:update",
      media_player: "mdi:play-circle",
      remote: "mdi:remote",
      camera: "mdi:cctv",
      alarm_control_panel: "mdi:shield-home",
      lock: "mdi:lock",
      person: "mdi:account",
      device_tracker: "mdi:crosshairs-gps"
    }[domain] ?? "mdi:devices"
  );
}
