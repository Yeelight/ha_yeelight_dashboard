import { LitElement, html, nothing, type TemplateResult } from "lit";

import { areaNativePath, navigateToNativePath } from "../../../domain/actions";
import { floorplanCardStyles } from "../styles/floorplan";
import { localize, type TranslationKey } from "../../../shared/i18n/index";
import { loadRegistry, buildRegistryIndex, type RegistryIndex } from "../../../domain/home/registry";
import type { AreaRegistryEntry, HassEntity, HomeAssistant, LovelaceCardConfig } from "../../../types";

export const FLOORPLAN_TAG = "yeelight-dashboard-floorplan-card";

export type FloorplanAreaBlock = {
  areaId: string;
  /** null = 未分配楼层 */
  floorId: string | null;
  name: string;
  /** 该区域内 registry 中的 light 实体，保持 registry 顺序 */
  entityIds: string[];
  lightTotal: number;
  lightOn: number;
  /** 区域亮度 0-1：on 灯亮度按全部灯数平均，off 灯贡献 0，on 但未报 brightness（开关型）按全亮 */
  brightness: number;
};

export type FloorplanFloorGroup = {
  /** 楼层显示名；null = 不属于任何楼层的区域组，恒排最后 */
  name: string | null;
  areas: FloorplanAreaBlock[];
};

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** on 灯的亮度贡献：未报 brightness 的开关型灯按全亮，其余 clamp 到 0-1 */
export function brightnessOf(entityId: string, states: Record<string, HassEntity | undefined>): number {
  const state = states[entityId];
  if (state?.state !== "on") return 0;
  const raw = asNumber((state.attributes as Record<string, unknown> | undefined)?.brightness);
  return raw === null ? 1 : Math.min(Math.max(raw / 255, 0), 1);
}

/**
 * 把 HA area/floor registry 折成按楼层分组的平面模型：
 * 楼层按 level 降序（HA 官方视图同规则），无 level 的楼层排在有 level 楼层之后，
 * 未分配楼层的区域合成 name=null 的一组垫底。灯的开关数来自实时 states，
 * 只统计 registry 中真实存在的 light 实体。
 */
export function buildFloorplanModel(
  areas: AreaRegistryEntry[],
  floors: Array<Record<string, unknown>>,
  states: Record<string, HassEntity | undefined>,
  entitiesByArea: Map<string, string[]>
): FloorplanFloorGroup[] {
  const lightsOf = (areaId: string): string[] =>
    (entitiesByArea.get(areaId) || []).filter(
      (entityId) => entityId.startsWith("light.") && states[entityId] !== undefined
    );

  const areaBlocks = areas.map((area) => {
    const entityIds = lightsOf(area.area_id);
    const lightOn = entityIds.filter((entityId) => states[entityId]?.state === "on").length;
    const brightness =
      entityIds.length > 0 ? entityIds.reduce((sum, id) => sum + brightnessOf(id, states), 0) / entityIds.length : 0;
    return {
      areaId: area.area_id,
      floorId: asString(area.floor_id),
      name: area.name,
      entityIds,
      lightTotal: entityIds.length,
      lightOn,
      brightness
    };
  });

  const blocksOnFloor = (floorId: string) => areaBlocks.filter((block) => block.floorId === floorId);
  const unassigned: FloorplanFloorGroup = {
    name: null,
    areas: areaBlocks.filter((block) => block.floorId === null)
  };

  const leveled = floors
    .map((floor) => ({ floorId: asString(floor.floor_id), name: asString(floor.name), level: asNumber(floor.level) }))
    .filter(
      (floor): floor is { floorId: string; name: string | null; level: number } =>
        floor.floorId !== null && floor.level !== null
    )
    .sort((a, b) => b.level - a.level || (a.name || a.floorId).localeCompare(b.name || b.floorId))
    .map((floor) => ({ name: floor.name || floor.floorId, areas: blocksOnFloor(floor.floorId) }));

  const unleveled = floors
    .map((floor) => ({ floorId: asString(floor.floor_id), name: asString(floor.name), level: asNumber(floor.level) }))
    .filter((floor): floor is { floorId: string; name: string | null; level: number | null } => floor.floorId !== null && floor.level === null)
    .sort((a, b) => (a.name || a.floorId).localeCompare(b.name || b.floorId))
    .map((floor) => ({ name: floor.name || floor.floorId, areas: blocksOnFloor(floor.floorId) }));

  return [...leveled, ...unleveled, unassigned];
}

export function buildFloorplanCard(): LovelaceCardConfig {
  // 同向导卡：不带 entities，渲染数据全部来自 registry + hass.states
  return { type: `custom:${FLOORPLAN_TAG}`, view_layout: { key: "floorplan.core" } };
}

type LovelaceCardElement = HTMLElement & {
  hass?: HomeAssistant;
  setConfig(config: LovelaceCardConfig): void;
  getCardSize(): number;
};

const MAX_DOTS = 24;

export class YeelightDashboardFloorplanCard extends LitElement implements LovelaceCardElement {
  static override properties = {
    hass: { attribute: false }
  };

  static override styles = floorplanCardStyles;

  hass?: HomeAssistant;
  private index?: RegistryIndex;
  private model: FloorplanFloorGroup[] = [];
  private loadToken = 0;

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hass && !this.index) void this.refreshModel();
  }

  protected override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has("hass") && this.hass) {
      void this.refreshModel();
    }
  }

  private async refreshModel(): Promise<void> {
    const hass = this.hass;
    if (!hass) return;
    const token = ++this.loadToken;
    try {
      const registry = await loadRegistry(hass);
      if (token !== this.loadToken || hass !== this.hass) return;
      this.index = buildRegistryIndex(hass, registry);
      this.model = buildFloorplanModel(
        this.index.areas as AreaRegistryEntry[],
        registry.floors,
        hass.states,
        this.index.entitiesByArea
      );
      this.requestUpdate();
    } catch {
      if (token !== this.loadToken || hass !== this.hass) return;
      // registry 拉不到时保持空模型，卡片显示空态而不是崩掉整个视图
      this.index = this.index || undefined;
      this.model = [];
      this.requestUpdate();
    }
  }

  setConfig(_config: LovelaceCardConfig): void {}

  getCardSize(): number {
    return 6;
  }

  private openArea(areaId: string): void {
    navigateToNativePath(areaNativePath(areaId));
  }

  private renderArea(block: FloorplanAreaBlock): TemplateResult {
    const dots = block.entityIds.slice(0, MAX_DOTS);
    const overflow = block.entityIds.length - dots.length;
    return html`
      <button
        class="area-block"
        type="button"
        @click=${() => this.openArea(block.areaId)}
        aria-label=${block.name}
      >
        <span class="area-name">${block.name}</span>
        <span class="area-count">${block.lightOn}/${block.lightTotal}</span>
        ${block.lightTotal > 0
          ? html`<span class="brightness-track"
              ><span class="brightness-fill" style=${`width:${Math.round(block.brightness * 100)}%`}></span
            ></span>`
          : nothing}
        <span class="light-dots">
          ${dots.map(
            (entityId) =>
              html`<span class="dot ${this.hass?.states?.[entityId]?.state === "on" ? "on" : ""}"></span>`
          )}
          ${overflow > 0 ? html`<span class="area-count">+${overflow}</span>` : nothing}
        </span>
      </button>
    `;
  }

  private renderGroup(group: FloorplanFloorGroup): TemplateResult {
    const name = group.name === null ? localize(this.hass, "floorplan.unassigned" as TranslationKey) : group.name;
    return html`
      <div class="floor-group">
        <div class="floor-name">${name}</div>
        <div class="area-grid">${group.areas.map((block) => this.renderArea(block))}</div>
      </div>
    `;
  }

  override render(): TemplateResult {
    const visible = this.model.filter((group) => group.areas.length > 0);
    return html`
      <div class="card floorplan">
        <div>
          <div class="eyebrow">${localize(this.hass, "floorplan.title" as TranslationKey)}</div>
          <div class="hint">${localize(this.hass, "floorplan.hint" as TranslationKey)}</div>
        </div>
        ${visible.length
          ? visible.map((group) => this.renderGroup(group))
          : html`<div class="empty">${localize(this.hass, "floorplan.no_areas" as TranslationKey)}</div>`}
      </div>
    `;
  }
}
