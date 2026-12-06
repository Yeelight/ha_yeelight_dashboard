import { html, nothing, type TemplateResult } from "lit";

import type { DashboardAreaSummary, DashboardCardSummary, HomeAssistant, NormalizedEntity } from "../types";
import { localize } from "../../../shared/i18n/index";
import { renderAreaPill } from "./areas";
import { renderEntityTile, type EntityTileHost } from "./entity-tile";

export type LightsRenderHost = EntityTileHost & { hass?: HomeAssistant };

export type LightsRenderOptions = {
  subtype: string;
  zones: string[];
  limit: number;
  showActions: boolean;
  areas: DashboardAreaSummary[];
  /** 进阶档增量：行内带亮度 / 色温读数。 */
  detailed: boolean;
  /** 实体 → 区域 id，配方从注册表算好写进卡配置。 */
  areaByEntity: Record<string, string>;
};

/**
 * 灯光卡（overview 子类型）：一张卡里分三个分区——
 * ① 头部指标 + 房间摘要；②「在开」行；③「全部灯光」按房间分组折叠。
 * 老的 status / devices / favorites 子类型仍按原结构渲染。
 */
export function renderLightsBoard(host: LightsRenderHost, hass: HomeAssistant | undefined, summary: DashboardCardSummary, options: LightsRenderOptions): TemplateResult | typeof nothing {
  if (options.subtype !== "overview") return renderLegacyLights(host, hass, summary, options);
  const allLights = orderedLights(summary);
  const onLights = allLights.filter((entity) => entity.state === "on");
  const hero = options.zones.includes("hero") ? renderRoomSummary(hass, allLights, options) : nothing;
  const onRow = options.zones.includes("on") && onLights.length
    ? html`<div class="lights-zone">
        <span class="section-label">${localize(hass, "label.lights_on_row")}</span>
        <div class="lights-on-row">${onLights.slice(0, Math.max(1, options.limit)).map((entity) => renderLightRow(host, hass, entity, options, "entity-tile"))}</div>
      </div>`
    : nothing;
  const all = options.zones.includes("all") && allLights.length
    ? html`<div class="lights-zone">
        <span class="section-label">${localize(hass, "label.all_lights")}</span>
        <div class="lights-rooms">${groupLightsByRoom(allLights, options).map((room) => renderRoomGroup(host, hass, room, options))}</div>
      </div>`
    : nothing;
  if (hero === nothing && onRow === nothing && all === nothing) return nothing;
  return html`<div class="lights-board">${hero}${onRow}${all}</div>`;
}

/** 在开的灯排前面，其余保持实体顺序。 */
function orderedLights(summary: DashboardCardSummary): NormalizedEntity[] {
  return [...summary.activeLights, ...summary.lights.filter((entity) => entity.state !== "on")];
}

/** ① 房间摘要：每个有灯的房间一颗胶囊，点进去看这个房间。 */
function renderRoomSummary(hass: HomeAssistant | undefined, lights: NormalizedEntity[], options: LightsRenderOptions): TemplateResult | typeof nothing {
  const rooms = options.areas.filter((area) => area.lightCount > 0);
  if (!rooms.length && !lights.length) return nothing;
  if (!rooms.length) return nothing;
  return html`<div class="lights-zone lights-room-summary">
    <div class="area-strip lights-room-strip">${rooms.slice(0, Math.max(1, options.limit)).map((area) => renderAreaPill(hass, area))}</div>
  </div>`;
}

type LightRoom = { area: DashboardAreaSummary | undefined; name: string; lights: NormalizedEntity[] };

function groupLightsByRoom(lights: NormalizedEntity[], options: LightsRenderOptions): LightRoom[] {
  const byArea = new Map<string, NormalizedEntity[]>();
  const loose: NormalizedEntity[] = [];
  for (const light of lights) {
    const areaId = options.areaByEntity[light.entityId];
    const known = areaId ? options.areas.find((area) => area.areaId === areaId) : undefined;
    if (known) {
      const bucket = byArea.get(known.areaId) ?? [];
      bucket.push(light);
      byArea.set(known.areaId, bucket);
    } else {
      loose.push(light);
    }
  }
  const rooms: LightRoom[] = options.areas
    .filter((area) => byArea.has(area.areaId))
    .map((area) => ({ area, name: area.name, lights: byArea.get(area.areaId) ?? [] }));
  if (loose.length) rooms.push({ area: undefined, name: "", lights: loose });
  return rooms;
}

/** ③ 按房间折叠：有灯亮着的房间默认展开，全关的收起。 */
function renderRoomGroup(host: LightsRenderHost, hass: HomeAssistant | undefined, room: LightRoom, options: LightsRenderOptions): TemplateResult {
  const active = room.lights.filter((entity) => entity.state === "on").length;
  const name = room.name || localize(hass, "label.unassigned_room");
  return html`<details class="lights-room" ?open=${active > 0}>
    <summary class="lights-room-head">
      <strong>${name}</strong>
      <small>${localize(hass, "label.lights_room_count", { on: active, total: room.lights.length })}</small>
      <ha-icon class="tile-chevron" .icon=${"mdi:chevron-down"}></ha-icon>
    </summary>
    <div class="entity-list compact">${room.lights.map((entity) => renderLightRow(host, hass, entity, options, "entity-row"))}</div>
  </details>`;
}

function renderLightRow(host: LightsRenderHost, hass: HomeAssistant | undefined, entity: NormalizedEntity, options: LightsRenderOptions, className: "entity-tile" | "entity-row"): TemplateResult {
  const action = options.showActions ? "toggle" : "";
  return options.showActions
    ? renderEntityTile(host, hass, entity, action, className, { detailed: options.detailed })
    : renderEntityTile(host as HTMLElement, hass, entity, "", className, { detailed: options.detailed });
}

/** 老的 status / devices / favorites 子类型：保持改动前的结构。 */
function renderLegacyLights(host: LightsRenderHost, hass: HomeAssistant | undefined, summary: DashboardCardSummary, options: LightsRenderOptions): TemplateResult {
  const allLights = orderedLights(summary);
  const label = options.subtype === "status" ? "label.light_status" : options.subtype === "devices" ? "label.light_devices" : "label.active_lights";
  const className = options.subtype === "favorites" ? "entity-tile" : "entity-row";
  return html`
    <div class="section-label">${localize(hass, label)}</div>
    ${className === "entity-tile"
      ? html`<div class="tile-grid">${allLights.slice(0, Math.max(1, options.limit)).map((entity) => renderLightRow(host, hass, entity, options, "entity-tile"))}</div>`
      : html`<div class="entity-list compact">${allLights.slice(0, Math.max(1, options.limit)).map((entity) => renderLightRow(host, hass, entity, options, "entity-row"))}</div>`}
  `;
}
