import { css, LitElement, html, nothing } from "lit";

import { navigateToNativePath } from "../../domain/actions";
import { dashboardCardBaseStyles } from "../../shared/styles/base";
import { cancelColorSchemeSync, scheduleColorSchemeSync } from "../../shared/styles/scheme";
import type { LovelaceCardConfig } from "../../types";

export const EMPTY_STATE_TAG = "yeelight-dashboard-empty-state-card";

type EmptyStateLink = { label: string; path: string };

type EmptyStateConfig = {
  title: string;
  icon?: string;
  text?: string;
  action_label?: string;
  action_path?: string;
  links?: EmptyStateLink[];
};

const emptyStateStyles = css`
  ha-card {
    height: auto;
  }

  .empty-state {
    display: grid;
    justify-items: center;
    gap: 10px;
    box-sizing: border-box;
    padding: 40px 24px;
    text-align: center;
  }

  .badge {
    display: grid;
    place-items: center;
    width: 64px;
    height: 64px;
    border-radius: 50%;
    background: var(--yd-accent-soft);
    color: var(--yd-primary-text);
  }

  .badge ha-icon {
    --mdc-icon-size: 30px;
  }

  h3 {
    margin: 6px 0 0;
    font-size: 18px;
    font-weight: 650;
    line-height: 1.3;
  }

  p {
    margin: 0;
    max-width: 44ch;
    font-size: 14px;
    line-height: 1.65;
    color: var(--secondary-text-color, #727272);
  }

  .cta,
  .link {
    appearance: none;
    min-height: 38px;
    padding: 0 20px;
    border: 0;
    border-radius: 999px;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
    transition:
      background 120ms ease,
      transform 120ms ease;
  }

  .cta {
    margin-top: 8px;
    background: var(--yd-accent);
    color: var(--yd-on-accent);
  }

  .link {
    background: var(--yd-surface-muted);
    color: var(--yd-text);
  }

  .cta:hover,
  .link:hover {
    transform: translateY(-1px);
  }

  .links {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    justify-content: center;
    margin-top: 2px;
  }
`;

/**
 * 空状态卡：视图或分区里没有可展示的内容时用它替掉一行冷冰冰的“暂未匹配到实体”。
 * 图标 + 一句人话 + 一个能点的去向，让用户知道下一步该做什么。
 */
export class YeelightDashboardEmptyStateCard extends LitElement {
  static override styles = [dashboardCardBaseStyles, emptyStateStyles];

  private config: EmptyStateConfig = { title: "" };

  setConfig(config: Partial<EmptyStateConfig> & { type?: string }): void {
    this.config = {
      title: typeof config.title === "string" ? config.title : "",
      icon: typeof config.icon === "string" ? config.icon : undefined,
      text: typeof config.text === "string" ? config.text : undefined,
      action_label: typeof config.action_label === "string" ? config.action_label : undefined,
      action_path: typeof config.action_path === "string" ? config.action_path : undefined,
      links: Array.isArray(config.links) ? config.links.filter(isLink) : undefined
    };
  }

  // 高度跟着内容走；画布布局里的槽位高度按 3 行算。
  getGridOptions(): { columns: number; rows: "auto" } {
    return { columns: 12, rows: "auto" };
  }

  getCardSize(): number {
    return 3;
  }

  protected override updated(): void {
    // 这张卡不接 hass，明暗只能看卡面背景。
    scheduleColorSchemeSync(this);
  }

  override disconnectedCallback(): void {
    cancelColorSchemeSync(this);
    super.disconnectedCallback();
  }

  protected override render() {
    const { icon, title, text, action_label, action_path, links } = this.config;
    return html`
      <ha-card>
        <div class="empty-state">
          <span class="badge"><ha-icon .icon=${icon || "mdi:inbox-outline"}></ha-icon></span>
          <h3>${title}</h3>
          ${text ? text.split(/\n{2,}/).map((paragraph) => html`<p>${paragraph}</p>`) : nothing}
          ${action_label && action_path
            ? html`<button class="cta" type="button" @click=${() => navigateToNativePath(action_path)}>${action_label}</button>`
            : nothing}
          ${links?.length
            ? html`<div class="links">
                ${links.map((link) => html`<button class="link" type="button" @click=${() => navigateToNativePath(link.path)}>${link.label}</button>`)}
              </div>`
            : nothing}
        </div>
      </ha-card>
    `;
  }
}



function isLink(value: unknown): value is EmptyStateLink {
  if (!value || typeof value !== "object") return false;
  const link = value as Partial<EmptyStateLink>;
  return typeof link.label === "string" && typeof link.path === "string";
}

export function emptyStateCard(config: EmptyStateConfig, key: string): LovelaceCardConfig {
  return { type: `custom:${EMPTY_STATE_TAG}`, ...config, view_layout: { key } };
}
