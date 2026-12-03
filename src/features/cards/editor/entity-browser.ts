import { html, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";

import { localize } from "../../../shared/i18n/index";
import { recommendedDomainsForCard, type EntityPickerResult } from "../../../shared/ui/entity-picker";
import type { DashboardCardConfig, HomeAssistant } from "../types";

/**
 * 实体浏览器渲染：搜索框、域筛选、候选下拉、批量添加、计数提示。
 * 全部是纯函数 —— 状态与回调由编辑器传入，方便单测与后续复用到别的面板。
 */
export interface EntityBrowserState {
  hass: HomeAssistant | undefined;
  config: DashboardCardConfig;
  search: string;
  activeDomain: string;
}

export interface EntityBrowserHandlers {
  onSearch: (event: Event) => void;
  onDomainChange: (event: Event) => void;
  onPickDomain: (domain: string) => void;
  onAddSelected: () => void;
  onAddVisible: (entityIds: string[]) => void;
}

export function domainLabel(hass: HomeAssistant | undefined, domain: string): string {
  return localize(hass, "editor.entity_domain_value", { domain });
}

/** 推荐域优先：有推荐时只列推荐域 + 当前选中域，避免几十个域平铺。 */
export function visibleDomainOptions(domains: string[], recommendedDomains: string[], activeDomain: string): string[] {
  if (!recommendedDomains.length) return domains;
  const visible = new Set(recommendedDomains);
  if (activeDomain) visible.add(activeDomain);
  return domains.filter((domain) => visible.has(domain));
}

export function renderEntityBrowser(
  state: EntityBrowserState,
  result: EntityPickerResult,
  handlers: EntityBrowserHandlers
): TemplateResult {
  const { hass, config } = state;
  const firstAvailable = result.options[0];
  const recommendedDomains = recommendedDomainsForCard(config.type, config.subtype).filter((domain) => result.domains.includes(domain));
  const visibleDomains = visibleDomainOptions(result.domains, recommendedDomains, state.activeDomain);
  return html`
    <div class="entity-tools">
      <label>
        <span>${localize(hass, "editor.entity_search")}</span>
        <input .value=${state.search} @input=${handlers.onSearch} placeholder=${localize(hass, "editor.entity_search_placeholder")} />
      </label>
      <label>
        <span>${localize(hass, "editor.entity_domain")}</span>
        <select data-value=${state.activeDomain} .value=${live(state.activeDomain)} @change=${handlers.onDomainChange}>
          <option value="" .selected=${!state.activeDomain}>${localize(hass, "editor.entity_domain_all")}</option>
          ${visibleDomains.map((domain) => html`<option value=${domain} .selected=${domain === state.activeDomain}>${domainLabel(hass, domain)}</option>`)}
        </select>
      </label>
    </div>
    <div class="domain-chips" aria-label=${localize(hass, "editor.entity_browser")}>
      <button class=${state.activeDomain ? "" : "active"} type="button" @click=${() => handlers.onPickDomain("")}>${localize(hass, "editor.entity_domain_all")}</button>
      ${recommendedDomains.length
        ? html`
            <span>${localize(hass, "editor.entity_domain_recommended")}</span>
            ${recommendedDomains.map(
              (domain) => html`
                <button class=${state.activeDomain === domain ? "active" : ""} type="button" @click=${() => handlers.onPickDomain(domain)}>
                  ${domainLabel(hass, domain)}
                </button>
              `
            )}
          `
        : ""}
    </div>
    <div class="entity-picker">
      <label>
        <span>${localize(hass, "editor.entity_picker")}</span>
        <select id="entity-picker" data-value=${firstAvailable?.entityId || ""} .value=${live(firstAvailable?.entityId || "")} ?disabled=${!firstAvailable}>
          ${result.options.map((option) => html`<option value=${option.entityId} .selected=${option.entityId === firstAvailable?.entityId}>${option.name} (${option.entityId})</option>`)}
        </select>
      </label>
      <button type="button" ?disabled=${!firstAvailable} @click=${handlers.onAddSelected}>${localize(hass, "editor.entity_add")}</button>
      <button type="button" ?disabled=${!result.options.length} @click=${() => handlers.onAddVisible(result.options.map((option) => option.entityId))}>
        ${localize(hass, "editor.entity_add_visible")}
      </button>
    </div>
    <span class="entity-count">
      ${localize(hass, "editor.entity_count", {
        shown: result.shown,
        filtered: result.filteredTotal,
        total: result.total
      })}
    </span>
    ${result.filteredTotal > result.shown ? html`<span class="hint">${localize(hass, "editor.entity_limit_hint")}</span>` : ""}
    ${!result.filteredTotal ? html`<span class="hint">${localize(hass, "editor.entity_no_match")}</span>` : ""}
  `;
}
