import { LitElement, html, nothing, type TemplateResult } from "lit";

import { entityStateText, localize } from "../../shared/i18n/index";
import { excludeConfigEntities, excludeUserPerson, summarizeEntities } from "../../domain/entities";
import {
  actionFor,
  actionLabel,
  executeEntityAction,
  fireMoreInfo,
  navigateToTarget,
  turnOffLights,
  type EntityAction
} from "../../domain/actions";
import { dashboardGridOptions, gridOptionsForConfig } from "./grid-options";
import { NAVIGATE, iconForKind, metricsFor } from "./meta";
import { normalizeDashboardCardConfig, visibleLimit, type NormalizedDashboardCardConfig } from "./config";
import { renderAreaCard, renderAreaPill, renderStatusGroup } from "./boards/areas";
import { renderAirBoard, renderClimateBoard, renderWaterBoard } from "./boards/comfort";
import { renderMetric } from "./boards/metrics";
import { renderEnergyBoard, renderInfrastructureBoard, renderPowerBoard } from "./boards/operations";
import { renderCameraBoard, renderCameraWallBoard, renderMediaBoard, renderPresenceBoard, renderSecurityBoard } from "./boards/media";
import { renderHealthBoard } from "./boards/health";
import { renderLightsBoard } from "./boards/lights";
import { DEVICE_LIST_PAGE, renderDevicesBoard, renderEnvironmentBoard, renderRoutinesBoard } from "./boards/product";
import { renderEntityTile, type EntityTileOptions } from "./boards/entity-tile";
import { renderImageBoard, renderNoteBoard, renderPanelActionsBoard } from "./boards/utility";
import type {
  DashboardAreaSummary,
  DashboardCardGridOptions,
  DashboardCardKind,
  DashboardCardSummary,
  HomeAssistant,
  NormalizedEntity
} from "./types";
import { dashboardCardStyles } from "./styles/index";
import { cancelColorSchemeSync, scheduleColorSchemeSync, themeChanged, themeSignature, type ThemeSignature } from "../../shared/styles/scheme";

export type { DashboardCardKind } from "./types";

/** 按本地时段打招呼：首页第一眼是问候，而不是平台名。 */
function greeting(hass: HomeAssistant | undefined): string {
  const hour = new Date().getHours();
  const key = hour < 6 || hour >= 18 ? "label.greeting_evening" : hour < 12 ? "label.greeting_morning" : "label.greeting_afternoon";
  return localize(hass, key);
}

export function createDashboardCardClass(kind: DashboardCardKind): typeof YeelightDashboardBaseCard {
  return class extends YeelightDashboardBaseCard {
    protected override kind = kind;
  };
}

export class YeelightDashboardBaseCard extends LitElement {
  static override styles = dashboardCardStyles;
  protected kind: DashboardCardKind = "hero";
  protected config: NormalizedDashboardCardConfig = normalizeDashboardCardConfig({ type: "custom:yeelight-dashboard-hero-card" });
  private _hass?: HomeAssistant;
  private feedback = "";

  setConfig(config: Partial<NormalizedDashboardCardConfig>): void {
    this.config = normalizeDashboardCardConfig(config);
    this.revealedPages = 0;
  }

  /** 「设备列表」卡「查看其余 N 条」点过的次数：每点一次多显示一页（DEVICE_LIST_PAGE 行）。 */
  private revealedPages = 0;

  private revealMoreRows = (): void => {
    this.revealedPages += 1;
    this.requestUpdate();
  };

  set hass(value: HomeAssistant | undefined) {
    this._hass = value;
    this.requestUpdate();
  }

  get hass(): HomeAssistant | undefined {
    return this._hass;
  }

  private signature: ThemeSignature | undefined;

  protected override updated(): void {
    // 主题换了（或第一次渲染）之后，按卡面背景的真实亮度标出浅 / 深色，文字级令牌才知道该用哪一组。
    const signature = themeSignature(this._hass);
    if (themeChanged(this.signature, signature)) {
      this.signature = signature;
      scheduleColorSchemeSync(this, { darkMode: signature.darkMode });
    }
  }

  override disconnectedCallback(): void {
    cancelColorSchemeSync(this);
    super.disconnectedCallback();
  }

  getCardSize(): number {
    return this.gridOptions().rows;
  }

  // 分区布局里默认按内容自动撑高；只有配置里显式写了数字行数才固定。
  getGridOptions(): DashboardCardGridOptions {
    return dashboardGridOptions(this.kind, this.config.grid_options);
  }

  static getConfigElement(): HTMLElement {
    return document.createElement("yeelight-dashboard-card-editor");
  }

  protected override render(): TemplateResult {
    // 健康类卡把注册表里标成 config / diagnostic 的设置项排除在外：指标、分区、列表用同一份过滤后的摘要，数字才对得上。
    const rawSummary = summarizeEntities(this.hass, this.config.entities || []);
    // 登录用户自己的 person 实体（没有定位设备时是 unknown）不算未知设备。
    const summary = this.kind === "health" || this.kind === "infrastructure" ? excludeConfigEntities(excludeUserPerson(rawSummary, this.hass)) : rawSummary;
    const areas = this.config.show_area_summaries ? this.areaSummaries() : [];
    const title = this.config.title || localize(this.hass, `card.${this.kind}.title`);
    const subtypeClass = this.config.subtype ? ` subtype-${this.config.subtype.replace(/[^a-z0-9-]/gi, "-")}` : "";
    const heightClass = typeof this.getGridOptions().rows === "number" ? " rows-fixed" : "";
    return html`
      <ha-card>
        <div class=${`card ${this.kind} density-${this.config.density} variant-${this.config.variant}${subtypeClass}${heightClass}`} aria-label=${title}>
          <!-- 「关闭全部灯光」是卡上最重的按钮：一盏灯都没开着时点了什么也不会发生，按灰掉处理。 -->
          ${this.renderHeader(title, summary.activeLights.length > 0)} ${this.renderMetrics(summary, areas)}
          <!-- 正文统一包一层：小标题和列表是同一个栅格项，不会被卡片栅格拆到两行去拉伸；
               固定行数时超出正文也只在这一层内滚动。 -->
          <div class="card-body">${this.renderBody(summary, areas)}</div>
          ${this.feedback ? html`<div class="feedback" role="status">${this.feedback}</div>` : nothing}
        </div>
      </ha-card>
    `;
  }

  /** 一盏灯都没有时「关闭全部灯光」不可点：亮着一个按不动的按钮只会让人困惑。 */
  private renderHeader(title: string, lightsOn: boolean): TemplateResult {
    return html`
      <header class="header">
        <div class="title-row">
          <span class="header-icon"><ha-icon .icon=${iconForKind(this.kind)}></ha-icon></span>
          <div>
            <h2 class="title">${title}</h2>
            <p class="subtitle">${this.config.subtitle || localize(this.hass, `card.${this.kind}.subtitle`)}</p>
          </div>
        </div>
        <!-- 「关闭全部灯光」只放在灯光卡：hero 与灯光卡同屏各出一个、点下去范围还不一样（hero 传的是全部实体），
             用户没法预判两者是否等价。hero 的职责是一眼看清，操作归灯光区。 -->
        ${this.config.show_actions && this.kind === "light"
          ? html`<button class="primary-action" ?disabled=${!lightsOn} @click=${this.turnOffAllLights}>${localize(this.hass, "action.turn_off_all")}</button>`
          : nothing}
      </header>
    `;
  }

  private renderMetrics(summary: DashboardCardSummary, areas: DashboardAreaSummary[]): TemplateResult | typeof nothing {
    if (!this.config.show_metrics) return nothing;
    // 配置了白名单就只留白名单里的指标（顺序仍按卡片自己的节奏）：同一个数字一页只出现一次。
    const allowed = Array.isArray(this.config.metrics) ? new Set(this.config.metrics) : undefined;
    const metrics = metricsFor(this.hass, this.kind, summary, areas).filter((metric) => !allowed || allowed.has(metric.key));
    if (!metrics.length) return nothing;
    return html`<div class=${`metrics count-${metrics.length}`}>${metrics.map((metric) => renderMetric(this, this.hass, metric))}</div>`;
  }

  private renderBody(summary: DashboardCardSummary, areas: DashboardAreaSummary[]): TemplateResult | typeof nothing {
    if (!summary.entities.length) {
      if (this.kind === "rooms" && areas.length) return this.renderRooms(areas);
      if (this.kind === "media") return renderMediaBoard(this, summary, this.config.subtype, this.limit(5));
      if (this.kind === "camera") return renderCameraBoard(this, summary, this.config.subtype, this.limit(4));
      if (this.kind === "cameraWall") return renderCameraWallBoard(this, summary, this.limit(6));
      if (this.kind === "climate") return renderClimateBoard(this, summary, this.config.subtype, this.limit(5));
      if (this.kind === "air") return renderAirBoard(this, summary, this.config.subtype, this.limit(5), this.config.show_actions);
      if (this.kind === "water") return renderWaterBoard(this, summary, this.limit(5));
      if (this.kind === "power") return renderPowerBoard(this, summary, this.config.subtype, this.limit(5), this.config.show_actions);
      if (this.kind === "energy") return renderEnergyBoard(this, summary, this.config.subtype, this.limit(5));
      if (this.kind === "infrastructure") return renderInfrastructureBoard(this, summary, this.config.subtype, this.limit(5));
      if (this.kind === "security") return renderSecurityBoard(this, summary, this.config.subtype, this.limit(5));
      if (this.kind === "presence") return renderPresenceBoard(this, summary, this.config.subtype, this.limit(5));
      if (this.kind === "panelActions") return renderPanelActionsBoard(this, summary, this.limit(6), this.config.show_actions, this.config);
      if (this.kind === "image") return renderImageBoard(this, summary, this.config.subtype, this.config, this.limit(6));
      if (this.kind === "note") return renderNoteBoard(this, summary, this.config, this.limit(4));
      if (this.kind === "health") return renderHealthBoard(this, summary, this.config.subtype, this.limit(4), (entity, options) => this.renderEntityRow(entity, options), this.config.zones);
      return html`<div class="empty">${localize(this.hass, this.kind === "light" ? "empty.no_lights" : "empty.no_entities")}</div>`;
    }
    if (this.kind === "hero") return this.renderHero(summary, areas);
    if (this.kind === "status") return this.renderStatus(summary, areas);
    if (this.kind === "notice") return this.renderNotice(summary);
    if (this.kind === "light") return this.renderLights(summary, areas);
    if (this.kind === "rooms") return this.renderRooms(areas);
    if (this.kind === "room") return this.renderRoom(summary, areas[0]);
    if (this.kind === "devices") {
      return renderDevicesBoard(this, summary, areas, this.limit(5) + this.revealedPages * DEVICE_LIST_PAGE, this.config.show_actions, (area) => this.renderAreaPill(area), this.config.subtype, this.revealMoreRows);
    }
    if (this.kind === "routines") return renderRoutinesBoard(this, summary, this.limit(6), this.config.show_actions, (entity) => this.renderActionTile(entity), this.config.subtype, this.config.zones);
    if (this.kind === "environment") return renderEnvironmentBoard(this, summary, this.limit(6), this.config.subtype);
    if (this.kind === "media") return renderMediaBoard(this, summary, this.config.subtype, this.limit(5));
    if (this.kind === "camera") return renderCameraBoard(this, summary, this.config.subtype, this.limit(4));
    if (this.kind === "cameraWall") return renderCameraWallBoard(this, summary, this.limit(6));
    if (this.kind === "climate") return renderClimateBoard(this, summary, this.config.subtype, this.limit(5));
    if (this.kind === "air") return renderAirBoard(this, summary, this.config.subtype, this.limit(5), this.config.show_actions);
    if (this.kind === "water") return renderWaterBoard(this, summary, this.limit(5));
    if (this.kind === "power") return renderPowerBoard(this, summary, this.config.subtype, this.limit(5), this.config.show_actions);
    if (this.kind === "energy") return renderEnergyBoard(this, summary, this.config.subtype, this.limit(5));
    if (this.kind === "infrastructure") return renderInfrastructureBoard(this, summary, this.config.subtype, this.limit(5));
    if (this.kind === "security") return renderSecurityBoard(this, summary, this.config.subtype, this.limit(5));
    if (this.kind === "presence") return renderPresenceBoard(this, summary, this.config.subtype, this.limit(5));
    if (this.kind === "panelActions") return renderPanelActionsBoard(this, summary, this.limit(6), this.config.show_actions, this.config);
    if (this.kind === "image") return renderImageBoard(this, summary, this.config.subtype, this.config, this.limit(6));
    if (this.kind === "note") return renderNoteBoard(this, summary, this.config, this.limit(4));
    if (this.kind === "ecosystem") return this.renderEcosystem(summary, areas);
    return renderHealthBoard(this, summary, this.config.subtype, this.limit(4), (entity, options) => this.renderEntityRow(entity, options), this.config.zones);
  }

  private renderHero(summary: DashboardCardSummary, areas: DashboardAreaSummary[]): TemplateResult {
    if (this.config.subtype === "time") {
      const locale = this.hass?.locale?.language || "zh-CN";
      const now = new Date();
      return html`
        <div class="hero-board">
          <div class="hero-copy">
            <span class="hero-kicker">${localize(this.hass, "label.home_time")}</span>
            <strong>${now.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}</strong>
            <span>${now.toLocaleDateString(locale, { weekday: "long", month: "short", day: "numeric" })}</span>
          </div>
        ${areas.length ? html`<div class="area-strip">${areas.slice(0, this.limit(4)).map((area) => this.renderAreaPill(area))}</div>` : nothing}
        </div>
      `;
    }
    if (this.config.subtype === "quote") {
      return html`
        <div class="hero-board">
          <div class="hero-copy">
            <span class="hero-kicker">${localize(this.hass, "label.daily_quote")}</span>
            <strong>${this.config.content || localize(this.hass, "label.daily_quote_default")}</strong>
            <span>${summary.activeLights.length} ${localize(this.hass, "metric.lights_on")} · ${summary.issues.length} ${localize(this.hass, "metric.issues")}</span>
          </div>
          ${summary.routines.length ? html`<div class="quick-grid hero-actions">${summary.routines.slice(0, this.limit(3)).map((entity) => this.renderActionTile(entity))}</div>` : nothing}
        </div>
      `;
    }
    const limit = this.limit(4);
    const on = summary.activeLights.length;
    const headline = on
      ? localize(this.hass, on === 1 ? "label.hero_light_on" : "label.hero_lights_on", { count: on })
      : localize(this.hass, "empty.no_active_lights");
    return html`
      <div class="hero-board">
        <div class="hero-copy">
          <span class="hero-kicker">${greeting(this.hass)}</span>
          <strong>${headline}</strong>
          <span>${summary.controllable.length} ${localize(this.hass, "metric.controls")} · ${summary.routines.length} ${localize(this.hass, "metric.routines")}</span>
        </div>
        ${areas.length ? html`<div class="area-strip">${areas.slice(0, limit).map((area) => this.renderAreaPill(area))}</div>` : nothing}
      </div>
    `;
  }

  private renderStatus(summary: DashboardCardSummary, _areas: DashboardAreaSummary[]): TemplateResult {
    // 房间摘要只在 hero 卡上显示一次；这里再铺一排会和它重复。
    const controlGroups = [
      { icon: "mdi:lightbulb-group", label: localize(this.hass, "metric.lights"), value: summary.lights.length, target: { viewPath: "lighting", nativePath: "/light?historyBack=1" } },
      { icon: "mdi:gesture-tap-button", label: localize(this.hass, "metric.routines"), value: summary.routines.length, target: { viewPath: "scenes", nativePath: "/config/scene/dashboard?historyBack=1" } },
      { icon: "mdi:tune-variant", label: localize(this.hass, "metric.controls"), value: summary.controllable.length, target: { viewPath: "areas", nativePath: "/config/entities?historyBack=1" } }
    ];
    return html`
      <div class="status-board">
        <div class="status-groups">${controlGroups.map((group) => renderStatusGroup(this.hass, group.icon, group.label, group.value, group.target))}</div>
      </div>
    `;
  }

  private renderNotice(summary: DashboardCardSummary): TemplateResult {
    const notices = summary.issues.slice(0, this.limit(3));
    if (!notices.length) {
      return html`
        <div class="health-ok">
          <ha-icon icon="mdi:check-circle-outline"></ha-icon>
          <span>${localize(this.hass, "empty.no_issues")}</span>
        </div>
      `;
    }
    // 头部写的是问题总数，正文只列前三条：剩下的给一个去向，别让人对着「5 问题 · 3 条」数不出来
    const rest = summary.issues.length - notices.length;
    return html`
      <div class="section-label">${localize(this.hass, "label.issue_list")}</div>
      <div class="entity-list compact">${notices.map((entity) => this.renderEntityRow(entity))}</div>
      ${rest > 0
        ? html`<div class="list-more">
            <button class="secondary-action" @click=${() => navigateToTarget(NAVIGATE.health)}>
              ${localize(this.hass, "label.show_more", { count: rest })}
            </button>
          </div>`
        : nothing}
    `;
  }

  private renderLights(summary: DashboardCardSummary, areas: DashboardAreaSummary[]): TemplateResult | typeof nothing {
    if (!summary.lights.length) return html`<div class="empty">${localize(this.hass, "empty.no_lights")}</div>`;
    return renderLightsBoard(this, this.hass, summary, {
      subtype: this.config.subtype ?? "",
      zones: this.config.zones,
      limit: this.limit(this.config.subtype === "status" ? 4 : 8),
      showActions: this.config.show_actions,
      areas,
      detailed: this.config.zones.includes("detailed"),
      areaByEntity: this.config.area_by_entity
    });
  }

  private renderRooms(areas: DashboardAreaSummary[]): TemplateResult {
    if (!areas.length) return html`<div class="empty">${localize(this.hass, "empty.no_rooms")}</div>`;
    return html`
      <div class="section-label">${localize(this.hass, "label.favorite_rooms")}</div>
      <div class="room-grid">${areas.slice(0, this.limit(2)).map((area) => this.renderAreaCard(area))}</div>
    `;
  }

  private renderRoom(summary: DashboardCardSummary, area?: DashboardAreaSummary): TemplateResult {
    // 关着的灯也算：房间里全是关着的灯时，不能一边写“暂未匹配到实体”，一边下面还列着这些灯。
    const featured = [
      ...summary.activeLights,
      ...summary.lights.filter((entity) => entity.state !== "on"),
      ...summary.routines,
      ...summary.controllable.filter((entity) => entity.domain !== "light")
    ].slice(0, this.limit(3));
    return html`
      ${area ? html`<div class="room-hero">${this.renderAreaPill(area)}</div>` : nothing}
      ${featured.length
        ? html`<div class="entity-list compact">${featured.map((entity) => this.renderEntityRow(entity))}</div>`
        : html`<div class="empty">${localize(this.hass, "empty.no_entities")}</div>`}
    `;
  }

  private renderEcosystem(summary: DashboardCardSummary, areas: DashboardAreaSummary[]): TemplateResult {
    const groups = [
      { icon: "mdi:home-group", label: localize(this.hass, "metric.rooms"), value: areas.length, target: { viewPath: "areas", nativePath: "/config/areas/dashboard?historyBack=1" } },
      { icon: "mdi:checkbox-marked-circle-outline", label: localize(this.hass, "metric.online"), value: summary.online.length, target: { viewPath: "health", nativePath: "/config/entities?historyBack=1" } },
      { icon: "mdi:alert-circle-outline", label: localize(this.hass, "metric.issues"), value: summary.issues.length, target: { viewPath: "health", nativePath: "/config/repairs?historyBack=1" } }
    ];
    const focusAreas = areas.slice(0, this.limit(2));
    return html`
      <div class="ecosystem-board">
        <div class="status-groups">${groups.map((group) => renderStatusGroup(this.hass, group.icon, group.label, group.value, group.target))}</div>
        ${focusAreas.length ? html`<div class="room-grid">${focusAreas.map((area) => this.renderAreaCard(area))}</div>` : nothing}
      </div>
    `;
  }

  private renderAreaCard(area: DashboardAreaSummary): TemplateResult {
    return renderAreaCard(this.hass, area);
  }

  private renderAreaPill(area: DashboardAreaSummary): TemplateResult {
    return renderAreaPill(this.hass, area);
  }

  private renderEntityTile(entity: NormalizedEntity): TemplateResult {
    return renderEntityTile(this, this.hass, entity, this.config.show_actions ? actionFor(entity) : "", "entity-tile");
  }

  private renderActionTile(entity: NormalizedEntity): TemplateResult {
    return this.renderEntityTile(entity);
  }

  private renderEntityRow(entity: NormalizedEntity, options?: EntityTileOptions): TemplateResult {
    return renderEntityTile(this, this.hass, entity, this.config.show_actions ? actionFor(entity) : "", "entity-row", options);
  }

  private areaSummaries(): DashboardAreaSummary[] {
    return Array.isArray(this.config.area_summaries) ? this.config.area_summaries : [];
  }

  private limit(fallback: number): number {
    return visibleLimit(this.config, fallback);
  }

  private gridOptions(): Record<string, number> {
    return gridOptionsForConfig(this.kind, this.config.grid_options);
  }

  private turnOffAllLights = async (): Promise<void> => {
    await this.withFeedback(async () => {
      await turnOffLights(this.hass, this.config.entities || []);
    });
  };

  async runEntityAction(entity: NormalizedEntity, action: EntityAction): Promise<void> {
    await this.withFeedback(() => executeEntityAction(this.hass, entity.entityId, action));
  }

  private async withFeedback(action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
      this.feedback = "";
    } catch (error) {
      this.feedback = error instanceof Error ? error.message : String(error);
    }
    this.requestUpdate();
  }
}
