import { css } from "lit";

/**
 * 设备 / 例程 / 环境 / 媒体 / 安防 / 在场各板的产品化排版。
 *
 * 结构约定：大块（feature）= 左侧 40px 图标 + 中间文案（kicker / 名称 / 状态）+ 右侧动作；
 * 小块（stat）= 图标 + 读数（20/600）+ 名称（12 muted）。所有数值 tabular-nums。
 */
export const dashboardCardProductStyles = css`
  .routine-hero-action {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: stretch;
    gap: 12px;
    width: 100%;
    min-height: 96px;
    text-align: left;
  }

  /* 功能块左侧图标：与实体行的状态圆同一尺寸语言（40px 圆）。 */
  .device-feature-main > ha-icon,
  .routine-feature-main > ha-icon,
  .environment-primary > ha-icon,
  .panel-action-main > ha-icon,
  .presence-person > ha-icon {
    flex: none;
    width: 40px;
    height: 40px;
    padding: 8px;
    border-radius: 999px;
    color: var(--yd-accent-ink);
    background: var(--yd-accent-soft);
  }

  .routine-feature-main {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    grid-template-areas:
      "icon label"
      "icon title"
      "icon state";
    align-items: center;
    gap: 4px 12px;
    min-width: 0;
    min-height: 72px;
    border: 0;
    color: inherit;
    background: transparent;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .routine-feature-main > ha-icon {
    grid-area: icon;
  }

  .routine-feature-main > span {
    grid-area: label;
  }

  .routine-feature-main > strong {
    grid-area: title;
  }

  .routine-feature-main > small {
    grid-area: state;
  }

  .routine-feature-state {
    display: inline-grid;
    place-items: center;
    align-self: center;
    min-width: 78px;
    min-height: 32px;
    padding: 0 16px;
    border-radius: 999px;
    color: var(--yd-text-muted);
    background: color-mix(in srgb, var(--yd-text) 8%, var(--yd-surface-muted));
    font-size: 14px;
    white-space: nowrap;
  }

  .routine-feature-action {
    align-self: center;
    min-width: 78px;
    white-space: nowrap;
  }

  .routine-feature-main span,
  .environment-primary span {
    color: var(--yd-accent-ink);
    font-size: 12px;
    font-weight: 600;
  }

  .routine-feature-main strong {
    color: var(--yd-text);
    font-size: 16px;
    font-weight: 600;
    line-height: 1.25;
  }

  .environment-primary {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 104px;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .environment-primary > div {
    display: grid;
    gap: 4px;
    min-width: 0;
  }

  .environment-primary strong {
    color: var(--yd-text);
    font-size: 20px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    line-height: 1.1;
  }

  .routine-feature-main small,
  .environment-primary small {
    color: var(--yd-text-muted);
    font-size: 12px;
    font-style: normal;
  }

  .environment-stat {
    display: grid;
    align-content: center;
    justify-items: start;
    gap: 4px;
    width: 100%;
    min-width: 0;
    min-height: 70px;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .environment-stat ha-icon {
    color: var(--yd-accent-ink);
  }

  .environment-stat strong {
    color: var(--yd-text);
    font-size: 20px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    line-height: 1.1;
  }

  .environment-stat span {
    color: var(--yd-text-muted);
    font-size: 12px;
  }

  .environment-stat.muted ha-icon {
    color: var(--yd-icon-unavailable);
  }

  .device-feature strong,
  .device-feature small,
  .device-feature em,
  .routine-feature-main strong,
  .routine-feature-main small,
  .environment-primary strong,
  .environment-primary small,
  .environment-stat strong,
  .environment-stat span,
  .media-copy > *,
  .camera-copy > *,
  .camera-thumb > span,
  .camera-thumb > small,
  .security-feature strong,
  .security-feature em,
  .presence-person strong,
  .presence-person small,
  .subtype-chips span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .media-feature {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 104px;
    padding: 12px;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .media-art {
    display: grid;
    place-items: center;
    width: 54px;
    height: 54px;
    color: var(--yd-accent-ink);
    background: var(--yd-accent-soft);
  }

  .media-art ha-icon {
    color: var(--yd-accent-ink);
  }

  .media-copy,
  .camera-copy,
  .security-feature span,
  .presence-person span {
    display: grid;
    gap: 4px;
    min-width: 0;
  }

  .media-copy > span,
  .security-feature small {
    color: var(--yd-accent-ink);
    font-size: 12px;
    font-weight: 600;
  }

  .media-copy strong,
  .camera-copy strong,
  .security-feature strong,
  .presence-person strong,
  .camera-thumb span {
    color: var(--yd-text);
    font-size: 14px;
    font-weight: 500;
    line-height: 20px;
  }

  .media-copy small,
  .camera-copy small,
  .security-feature em,
  .presence-person small,
  .camera-thumb small {
    color: var(--yd-text-muted);
    font-size: 12px;
    font-style: normal;
    line-height: 16px;
  }

  .media-list,
  .status-list {
    display: grid;
    gap: 4px;
  }

  .camera-strip,
  .presence-people,
  .subtype-chips {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }

  .subtype-chips {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }

  .subtype-chips span {
    padding: 4px 12px;
    border-radius: 999px;
    color: var(--yd-text-muted);
    background: var(--yd-surface-muted);
    font-size: 12px;
    line-height: 20px;
    text-align: center;
  }

  .subtype-chips span.active {
    color: var(--yd-primary-text);
    background: var(--yd-accent-soft);
    box-shadow: inset 0 0 0 1.5px var(--yd-selected-ring);
  }

  .camera-feature {
    display: grid;
    grid-template-rows: minmax(112px, auto) auto;
    gap: 0;
    width: 100%;
    padding: 0;
    overflow: hidden;
    text-align: left;
    cursor: pointer;
  }

  .camera-preview {
    display: grid;
    place-items: center;
    min-height: 112px;
    color: var(--yd-accent-ink);
    background: color-mix(in srgb, var(--yd-accent) 8%, var(--yd-surface-muted));
  }

  .camera-copy {
    padding: 12px;
  }

  .camera-wall-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }

  .camera-thumb {
    display: grid;
    grid-template-rows: auto 1fr auto;
    gap: 4px;
    min-height: 92px;
    padding: 12px;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .camera-thumb.large {
    min-height: 112px;
  }

  .camera-strip .camera-thumb {
    grid-template-rows: 1fr auto auto;
    align-content: start;
  }

  .security-feature {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 92px;
    padding: 12px;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .security-feature ha-icon {
    color: var(--yd-accent-ink);
  }

  .security-feature.ok ha-icon {
    color: var(--yd-ok);
  }

  .security-feature.warn ha-icon {
    color: var(--yd-warn);
  }

  .security-feature.danger ha-icon {
    color: var(--yd-danger);
  }

  .security-feature.danger em {
    color: var(--yd-danger-text);
    font-weight: 600;
  }

  .security-feature.warn em {
    color: var(--yd-warn-text);
    font-weight: 600;
  }

  .presence-people {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .presence-person {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    min-width: 0;
    min-height: 78px;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  @container (max-width: 420px) {
    .camera-wall-grid,
    .camera-strip,
    .presence-people {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
`;
