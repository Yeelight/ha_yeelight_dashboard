import { LitElement, html, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";

import { localize } from "../../../shared/i18n/index";
import { renderDisplayPresetPanel } from "./display-presets";
import { renderEntityBrowser } from "./entity-browser";
import { renderSelectedEntities } from "./entities";
import { renderContentForm } from "./form-content";
import { loadCardEditorHaComponents } from "./form-ha";
import { renderLayoutForm } from "./form-layout";
import { renderVisibilityForm } from "./form-visibility";
import { renderGridPreview, renderGridPresets } from "./layout-panel";
import { renderModeGuide } from "./mode-guide";
import { recommendedCardSetupPatch } from "./presets";
import {
  appendEntities,
  dropMissingEntities,
  reorderEntities,
  resolveDragSourceId,
  sortByRecommendation
} from "./selected-entities-controls";
import { renderSubtypePalette } from "./subtype-palette";
import { cardEditorStyles } from "./editor.styles";
import { normalizeDashboardCardConfig } from "../config";
import { buildEntityOptions, defaultDomainForCard, filterEntityOptions } from "../../../shared/ui/entity-picker";
import { gridOptionsForConfig, kindFromCardType } from "../grid-options";
import { syncSelectValues } from "../../../domain/select-sync";
import type { DashboardCardConfig, HomeAssistant } from "../types";

const SELECTED_ENTITY_COLLAPSED_LIMIT = 5;

export class YeelightDashboardCardEditor extends LitElement {
  static override styles = cardEditorStyles;

  private config = normalizeDashboardCardConfig({ type: "custom:yeelight-dashboard-hero-card" });
  private _cardType = "";
  private _hass?: HomeAssistant;
  private entitySearch = "";
  private entityDomainFilter: string | undefined;
  private draggingEntityId: string | undefined;
  private selectedEntitiesExpanded = false;

  override connectedCallback(): void {
    super.connectedCallback();
    loadCardEditorHaComponents();
  }

  set cardType(value: string | undefined) {
    this._cardType = value || "";
    if (value && this.config.type === "custom:yeelight-dashboard-hero-card") {
      this.config = normalizeDashboardCardConfig({ type: value });
      this.requestUpdate();
    }
  }

  get cardType(): string {
    return this._cardType;
  }

  setConfig(config: DashboardCardConfig): void {
    this.config = normalizeDashboardCardConfig({ ...(this._cardType && !config.type ? { type: this._cardType } : {}), ...config });
    this.requestUpdate();
  }

  set hass(value: HomeAssistant | undefined) {
    this._hass = value;
    this.requestUpdate();
  }

  protected override render(): TemplateResult {
    const entityOptions = buildEntityOptions(this._hass, this.config);
    const entityDomain = this.activeEntityDomain(entityOptions);
    const pickerResult = filterEntityOptions(entityOptions, {
      query: this.entitySearch,
      domain: entityDomain,
      selected: this.config.entities
    });
    return html`
      <div class="editor">
        <fieldset>
          <legend>${localize(this._hass, "editor.card.content")}</legend>
          ${renderContentForm(this._hass, this.config, this.commitPatch, this.applyRecommendedCardSetup)}
          ${renderSubtypePalette(this._hass, this.config, this.commitPatch)}
          ${renderModeGuide(this._hass, this.config, entityOptions, this.commitPatch, this.addRecommendedEntities)}
          ${entityOptions.length
            ? renderEntityBrowser(
                { hass: this._hass, config: this.config, search: this.entitySearch, activeDomain: entityDomain },
                pickerResult,
                {
                  onSearch: (event) => this.updateEntitySearch(event),
                  onDomainChange: (event) => this.updateEntityDomain(event),
                  onPickDomain: (domain) => this.setEntityDomain(domain),
                  onAddSelected: () => this.addSelectedEntity(),
                  onAddVisible: (entityIds) => this.addVisibleEntities(entityIds)
                }
              )
            : ""}
          ${renderSelectedEntities(this._hass, this.config.entities, entityOptions, this.draggingEntityId, {
            onClear: this.clearEntities,
            onCleanMissing: () => this.cleanMissingEntities(entityOptions),
            onDragStart: (event, entityId) => this.startEntityDrag(event, entityId),
            onDragEnd: this.endEntityDrag,
            onDragOver: (event) => this.allowEntityDrop(event),
            onDrop: (event, entityId) => this.dropEntity(event, entityId),
            onMove: (entityId, direction) => this.moveEntity(entityId, direction),
            onRemove: (entityId) => this.removeEntity(entityId),
            onSortRecommended: () => this.sortEntitiesByRecommendation(entityOptions)
          }, {
            expanded: this.selectedEntitiesExpanded,
            visibleLimit: SELECTED_ENTITY_COLLAPSED_LIMIT,
            onToggleExpanded: this.toggleSelectedEntitiesExpanded
          })}
        </fieldset>
        <fieldset>
          <legend>${localize(this._hass, "editor.card.layout")}</legend>
          ${renderLayoutForm(this._hass, this.config, this.commitPatch)}
          ${renderGridPreview(this._hass, this.currentGridOptions())}
          ${renderGridPresets(this._hass, this.config, this.applyGridPreset)}
        </fieldset>
        <fieldset>
          <legend>${localize(this._hass, "editor.card.visibility")}</legend>
          ${renderVisibilityForm(this._hass, this.config, this.commitPatch)}
          ${renderDisplayPresetPanel(this._hass, this.config, this.commitPatch)}
        </fieldset>
      </div>
    `;
  }

  private applyRecommendedCardSetup = (): void => {
    this.commit(recommendedCardSetupPatch(this.config.type));
  };

  private commitPatch = (patch: Partial<DashboardCardConfig>): void => {
    if ((patch.type && patch.type !== this.config.type) || (patch.subtype && patch.subtype !== this.config.subtype)) {
      this.entityDomainFilter = undefined;
    }
    this.commit(patch);
  };

  private updateEntitySearch = (event: Event): void => {
    this.entitySearch = (event.target as HTMLInputElement).value;
    this.requestUpdate();
  };

  private updateEntityDomain = (event: Event): void => {
    this.setEntityDomain((event.target as HTMLSelectElement).value);
  };

  private setEntityDomain(domain: string): void {
    this.entityDomainFilter = domain;
    this.requestUpdate();
  }

  private toggleSelectedEntitiesExpanded = (): void => {
    this.selectedEntitiesExpanded = !this.selectedEntitiesExpanded;
    this.requestUpdate();
  };

  private addSelectedEntity = (): void => {
    const select = this.renderRoot.querySelector<HTMLSelectElement>("#entity-picker");
    const entityId = select?.value;
    if (!entityId || this.config.entities.includes(entityId)) return;
    this.commit({ entities: [...this.config.entities, entityId] });
  };

  private addVisibleEntities = (entityIds: string[]): void => {
    const entities = appendEntities(this.config.entities, entityIds);
    if (entities) this.commit({ entities });
  };

  private addRecommendedEntities = (entityIds: string[]): void => {
    this.addVisibleEntities(entityIds);
  };

  private clearEntities = (): void => {
    if (!this.config.entities.length) return;
    this.commit({ entities: [] });
  };

  private cleanMissingEntities(options: ReturnType<typeof buildEntityOptions>): void {
    const entities = dropMissingEntities(this.config.entities, options.map((option) => option.entityId));
    if (entities) this.commit({ entities });
  }

  private sortEntitiesByRecommendation(options: ReturnType<typeof buildEntityOptions>): void {
    const entities = sortByRecommendation(this.config.entities, options.map((option) => option.entityId));
    if (entities) this.commit({ entities });
  }

  private removeEntity(entityId: string): void {
    this.commit({ entities: this.config.entities.filter((item) => item !== entityId) });
  }

  private moveEntity(entityId: string, direction: -1 | 1): void {
    const from = this.config.entities.indexOf(entityId);
    const to = from + direction;
    this.reorderEntity(from, to);
  }

  private startEntityDrag(event: DragEvent, entityId: string): void {
    this.draggingEntityId = entityId;
    event.dataTransfer?.setData("text/plain", entityId);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    this.requestUpdate();
  }

  private allowEntityDrop(event: DragEvent): void {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
  }

  private dropEntity(event: DragEvent, targetEntityId: string): void {
    event.preventDefault();
    const sourceEntityId = resolveDragSourceId(this.draggingEntityId, event.dataTransfer?.getData("text/plain"));
    this.draggingEntityId = undefined;
    const changed = this.reorderEntity(this.config.entities.indexOf(sourceEntityId), this.config.entities.indexOf(targetEntityId));
    if (!changed) this.requestUpdate();
  }

  private endEntityDrag = (): void => {
    this.draggingEntityId = undefined;
    this.requestUpdate();
  };

  private reorderEntity(from: number, to: number): boolean {
    const entities = reorderEntities(this.config.entities, from, to);
    if (!entities) return false;
    this.commit({ entities });
    return true;
  }

  private applyGridPreset = (gridOptions: DashboardCardConfig["grid_options"]): void => {
    this.commit({ grid_options: gridOptions ? { ...gridOptions } : undefined });
  };

  private currentGridOptions(): { columns: number; rows: number } {
    return gridOptionsForConfig(kindFromCardType(this.config.type), this.config.grid_options);
  }

  private commit(patch: Partial<DashboardCardConfig>): void {
    this.config = normalizeDashboardCardConfig({ ...this.config, ...patch });
    this.dispatchEvent(new CustomEvent("config-changed", { bubbles: true, composed: true, detail: { config: this.config } }));
    this.requestUpdate();
  };

  private activeEntityDomain(options: ReturnType<typeof buildEntityOptions>): string {
    const domain = this.entityDomainFilter === undefined ? defaultDomainForCard(this.config, options) : this.entityDomainFilter;
    if (!domain) return "";
    return options.some((option) => option.domain === domain) ? domain : "";
  }

  protected override updated(): void {
    syncSelectValues(this.renderRoot);
  }
}
