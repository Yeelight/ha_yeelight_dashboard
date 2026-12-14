import { html, nothing, type TemplateResult } from "lit";

import { domainStateText, entityReadingText, entityStateText, localize, type TranslationKey } from "../../../shared/i18n/index";
import { actionFor, actionLabel, fireMoreInfo, type EntityAction } from "../../../domain/actions";
import { preferMeaningfulEntities } from "../../../domain/entity-priority";
import type { DashboardCardSummary, HomeAssistant, NormalizedEntity } from "../types";

export type ComfortRenderHost = HTMLElement & {
  hass?: HomeAssistant;
  runEntityAction(entity: NormalizedEntity, action: EntityAction): Promise<void>;
};

export function renderClimateBoard(host: ComfortRenderHost, summary: DashboardCardSummary, subtype: string | undefined, limit: number): TemplateResult {
  const entities = climateEntities(summary.entities, subtype).slice(0, limit);
  if (!entities.length) return empty(host, "empty.no_climate");
  const primary = entities[0];
  return html`
    <div class=${`comfort-board climate-board subtype-${subtype || "overview"}`}>
      <button class="comfort-feature climate-feature" type="button" @click=${() => fireMoreInfo(host, primary.entityId)}>
        <span class="comfort-gauge">
          <ha-icon .icon=${primary.icon}></ha-icon>
          <strong>${primaryValue(host.hass, primary)}</strong>
        </span>
        <span class="comfort-copy">
          <small>${localize(host.hass, "label.comfort_focus")}</small>
          <strong>${primary.name}</strong>
          <span>${climateDetail(host.hass, primary)}</span>
        </span>
      </button>
      <div class="comfort-grid">${entities.slice(1, limit).map((entity) => renderComfortReading(host, entity))}</div>
    </div>
  `;
}

export function renderAirBoard(host: ComfortRenderHost, summary: DashboardCardSummary, subtype: string | undefined, limit: number, showActions: boolean): TemplateResult {
  const entities = airEntities(summary.entities, subtype).slice(0, limit);
  if (!entities.length) return empty(host, "empty.no_air");
  const primary = entities[0];
  const action = showActions ? actionFor(primary) : "";
  const gauge = primaryValue(host.hass, primary);
  return html`
    <div class=${`comfort-board air-board subtype-${subtype || "fan"}`}>
      <div class="comfort-feature air-feature">
        <button class="comfort-main" type="button" @click=${() => fireMoreInfo(host, primary.entityId)}>
          <span class="comfort-gauge">
            <ha-icon .icon=${primary.icon}></ha-icon>
            <strong>${gauge}</strong>
          </span>
          <span class="comfort-copy">
            <small>${localize(host.hass, subtype === "humidifier" ? "label.humidity_focus" : "label.air_focus")}</small>
            <strong>${primary.name}</strong>
            <span>${airDetail(host.hass, primary, gauge)}</span>
          </span>
        </button>
        ${action
          ? html`<button class="comfort-action" type="button" ?disabled=${!primary.available || primary.readOnly} @click=${() => host.runEntityAction(primary, action)}>
              ${actionLabel(host.hass, primary, action)}
            </button>`
          : nothing}
      </div>
      <div class="comfort-grid">${entities.slice(1, limit).map((entity) => renderComfortReading(host, entity))}</div>
    </div>
  `;
}

export function renderWaterBoard(host: ComfortRenderHost, summary: DashboardCardSummary, limit: number): TemplateResult {
  const entities = preferMeaningfulEntities(waterEntities(summary.entities)).slice(0, limit);
  if (!entities.length) return empty(host, "empty.no_water");
  const primary = entities[0];
  return html`
    <div class="comfort-board water-board subtype-purifier">
      <button class="comfort-feature water-feature" type="button" @click=${() => fireMoreInfo(host, primary.entityId)}>
        <span class="comfort-gauge">
          <ha-icon .icon=${primary.icon}></ha-icon>
          <strong>${primaryValue(host.hass, primary)}</strong>
        </span>
        <span class="comfort-copy">
          <small>${localize(host.hass, "label.water_focus")}</small>
          <strong>${primary.name}</strong>
          <span>${waterDetail(host.hass, primary)}</span>
        </span>
      </button>
      <div class="comfort-grid">${entities.slice(1, limit).map((entity) => renderComfortReading(host, entity))}</div>
    </div>
  `;
}

/** 空气重点的第二行：风扇这类没有读数的设备，状态词已经在左侧圆标里写过，这里不再重复一遍「关闭」。 */
function airDetail(hass: HomeAssistant | undefined, entity: NormalizedEntity, gauge: string): string {
  const reading = entityReadingText(hass, entity);
  if (reading && reading !== gauge) return reading;
  const state = entityStateText(hass, entity);
  return state === gauge ? "" : state;
}

function renderComfortReading(host: ComfortRenderHost, entity: NormalizedEntity): TemplateResult {
  const value = primaryValue(host.hass, entity);
  const isNumeric = /\d/.test(value);
  return html`
    <button class=${`comfort-reading ${entity.available ? "" : "muted"} ${isNumeric ? "" : "is-state"}`} type="button" @click=${() => fireMoreInfo(host, entity.entityId)}>
      <ha-icon .icon=${entity.icon}></ha-icon>
      <strong>${value}</strong>
      <span>${entity.name}</span>
    </button>
  `;
}

function climateEntities(entities: NormalizedEntity[], subtype: string | undefined): NormalizedEntity[] {
  if (subtype === "single") return pickByDomain(entities, ["climate"]);
  const thermostats = preferMeaningfulEntities(pickByDomain(entities, ["climate"]));
  const readings = preferMeaningfulEntities(entities.filter(isClimateReading));
  // 室外天气不是温控设备，不和温控器混排；只有家里一个温控器都没有时才拿它兜底。
  const weather = thermostats.length ? [] : preferMeaningfulEntities(pickByDomain(entities, ["weather"]));
  return [...thermostats, ...weather, ...readings];
}

function airEntities(entities: NormalizedEntity[], subtype: string | undefined): NormalizedEntity[] {
  if (subtype === "humidifier") return [...preferMeaningfulEntities(pickByDomain(entities, ["humidifier"])), ...preferMeaningfulEntities(entities.filter(isHumidityOrAirReading))];
  return [...preferMeaningfulEntities(pickByDomain(entities, ["fan"])), ...preferMeaningfulEntities(entities.filter(isHumidityOrAirReading)), ...preferMeaningfulEntities(pickByDomain(entities, ["humidifier"]))];
}

function waterEntities(entities: NormalizedEntity[]): NormalizedEntity[] {
  return entities.filter((entity) => entity.domain === "sensor" || entity.domain === "binary_sensor");
}

function renderValue(value: unknown, unit: unknown, fallbackUnit = ""): string {
  if (typeof value === "number" || typeof value === "string") return `${value}${unitText(unit) || fallbackUnit}`;
  return "";
}

/** HA 的温度单位在 hass.config.unit_system 里；实体自己没带单位属性时用它兜底，卡上每个温度读数都带单位。 */
function temperatureUnit(hass: HomeAssistant | undefined): string {
  return unitText(hass?.config?.unit_system?.temperature);
}

function temperatureValue(hass: HomeAssistant | undefined, value: unknown, unit: unknown): string {
  return renderValue(value, unit, temperatureUnit(hass));
}

function primaryValue(hass: HomeAssistant | undefined, entity: NormalizedEntity): string {
  const temperature = temperatureValue(hass, entity.attributes.current_temperature, entity.attributes.temperature_unit || entity.attributes.unit_of_measurement);
  if (temperature) return temperature;
  if (entity.domain === "weather" && typeof entity.attributes.temperature !== "undefined") {
    return temperatureValue(hass, entity.attributes.temperature, entity.attributes.temperature_unit || entity.attributes.unit_of_measurement);
  }
  if (entity.domain === "fan" && entity.state === "on" && typeof entity.attributes.percentage === "number") {
    return `${Math.round(entity.attributes.percentage)}%`;
  }
  if (entity.domain === "humidifier" && entity.state === "on" && typeof entity.attributes.humidity === "number") {
    return `${Math.round(entity.attributes.humidity)}%`;
  }
  return entity.domain === "sensor" ? sensorValue(hass, entity) : entityStateText(hass, entity);
}

/** 温控副标题：「目标温度 24°C · 制热中 · 节能」——当前动作与预设模式有译文才显示（词表由 HA 提供）。 */
function climateDetail(hass: HomeAssistant | undefined, entity: NormalizedEntity): string {
  const parts: string[] = [];
  const target = temperatureValue(hass, entity.attributes.temperature, entity.attributes.temperature_unit || entity.attributes.unit_of_measurement);
  if (target) parts.push(`${localize(hass, "label.target_temperature")} ${target}`);
  const action = domainStateText(hass, "climate", "hvac_action", entity.attributes.hvac_action);
  if (action && action !== localize(hass, "state.idle") && action !== localize(hass, "state.off")) parts.push(action);
  const preset = domainStateText(hass, "climate", "preset_mode", entity.attributes.preset_mode);
  if (preset) parts.push(preset);
  return parts.length ? parts.join(" · ") : entityStateText(hass, entity);
}

function waterDetail(hass: HomeAssistant | undefined, entity: NormalizedEntity): string {
  if (entity.state === "on") return localize(hass, "label.water_attention");
  return entityStateText(hass, entity);
}

function sensorValue(hass: HomeAssistant | undefined, entity: NormalizedEntity): string {
  if (entity.state === "unknown" || entity.state === "unavailable") return entityStateText(hass, entity);
  // 温湿度传感器偶尔不带单位属性：按设备类别补上系统温度单位 / %，读数不会光秃秃地只剩数字。
  const deviceClass = String(entity.attributes.device_class || "");
  const unit = unitText(entity.attributes.unit_of_measurement) || (deviceClass === "temperature" ? temperatureUnit(hass) : deviceClass === "humidity" ? "%" : "");
  return unit ? `${entity.state}${unit}` : entityStateText(hass, entity);
}

function unitText(unit: unknown): string {
  return typeof unit === "string" ? unit : "";
}

function isClimateReading(entity: NormalizedEntity): boolean {
  return entity.domain === "sensor" && (hasDeviceClass(entity, ["temperature", "humidity"]) || hasText(entity, /\b(temp|temperature|humidity|comfort|climate)\b/i));
}

function isHumidityOrAirReading(entity: NormalizedEntity): boolean {
  if (entity.domain !== "sensor" && entity.domain !== "binary_sensor") return false;
  return hasDeviceClass(entity, ["humidity", "pm1", "pm10", "pm25", "volatile_organic_compounds", "carbon_dioxide"]) || hasText(entity, /\b(air|aqi|pm2?5|pm10|co2|voc|humidity|hepa)\b/i);
}

function hasDeviceClass(entity: NormalizedEntity, values: string[]): boolean {
  return values.includes(String(entity.attributes.device_class || ""));
}

function hasText(entity: NormalizedEntity, pattern: RegExp): boolean {
  return pattern.test(`${entity.name} ${entity.entityId}`);
}

function pickByDomain(entities: NormalizedEntity[], domains: string[]): NormalizedEntity[] {
  return entities.filter((entity) => domains.includes(entity.domain));
}

function empty(host: ComfortRenderHost, key: TranslationKey): TemplateResult {
  return html`<div class="empty">${localize(host.hass, key)}</div>`;
}
