import { css } from "lit";

import { colorTextTokens, dashboardColorTokens } from "./tokens";

export const dashboardCardBaseStyles = css`
  /* 颜色令牌在 tokens.ts：看板视图（canvas）和卡片共用同一份。 */
  ${dashboardColorTokens}
  ${colorTextTokens}

  :host {
    display: block;
    height: 100%;
    container-type: inline-size;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }

  /* 影子树里默认是 content-box：写了 width: 100% 的块再加上内边距，就会超出卡片右侧被裁掉
     （「推荐操作」的执行按钮原来就是被这样切掉的）。统一按 border-box 算尺寸。 */
  :host,
  :host *,
  :host *::before,
  :host *::after {
    box-sizing: border-box;
  }

  /* 一张卡只有 ha-card 这一层边框和阴影；里面全是实色内层面，不再套细线框。 */
  ha-card {
    display: block;
    box-sizing: border-box;
    height: 100%;
    overflow: hidden;
    background: var(--yd-surface);
    color: var(--yd-text);
    border-radius: var(--yd-radius-card);
    border: 1px solid var(--yd-border);
    box-shadow: var(--yd-shadow);
  }

  .card {
    --yd-card-gap: 12px;
    display: grid;
    grid-template-rows: auto auto minmax(0, 1fr) auto;
    gap: var(--yd-card-gap);
    box-sizing: border-box;
    min-width: 0;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    padding: 16px;
    position: relative;
  }

  .card.density-compact {
    --yd-card-gap: 8px;
    padding: 12px;
  }

  .card.variant-panel {
    --yd-card-gap: 16px;
    padding: 20px;
  }

  /* 正文是卡片栅格里的一个整体：里面的“小标题 + 列表”保持自己的节奏，
     不会再被拆成两行、让小标题那一行被拉伸成一片空白。 */
  .card-body {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
    gap: var(--yd-card-gap);
    min-height: 0;
    /* 负外边距配等量内边距：给内部按钮的焦点环留余量，视觉位置不变 */
    margin: -4px;
    padding: 4px;
    overflow: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: color-mix(in srgb, var(--yd-text-muted) 45%, transparent) transparent;
  }

  .card.hero {
    gap: 16px;
  }

  .header {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }

  .title-row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    min-width: 0;
  }

  .header-icon {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 10px;
    color: var(--yd-accent-ink);
    background: var(--yd-accent-soft);
  }

  .title,
  .subtitle {
    margin: 0;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .title {
    color: var(--yd-text);
    font-size: 16px;
    font-weight: 600;
    line-height: 1.25;
  }

  .variant-panel .title {
    font-size: 20px;
  }

  .subtitle,
  .entity-text span,
  .empty {
    color: var(--yd-text-muted);
    font-size: 14px;
    line-height: 20px;
  }

  .metrics {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }

  .metrics.count-2 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .metrics.count-4 {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }

  /* 只有一个指标时数字和名称并排，不占满一格留两格空白。 */
  .metrics.count-1 {
    grid-template-columns: minmax(0, 1fr);
  }

  .metrics.count-1 .metric {
    display: flex;
    align-items: baseline;
    gap: 8px;
    padding: 8px 12px;
  }

  /* 内层块：实色内层面、无边框、10px 圆角（胶囊类各自改成 999px）。 */
  .metric,
  .device-feature,
  .comfort-feature,
  .comfort-reading,
  .ops-feature,
  .ops-reading,
  .ops-insights span,
  .ops-insight-link,
  .environment-zones button,
  .environment-zone,
  .health-hero,
  .health-group,
  .area-card,
  .area-pill,
  .entity-tile,
  .entity-row,
  .device-row,
  .routine-hero-action,
  .environment-primary,
  .environment-stat,
  .media-feature,
  .media-row,
  .camera-feature,
  .camera-thumb,
  .security-feature,
  .security-row,
  .presence-row,
  .presence-person,
  .status-group,
  .health-ok,
  .devices-clear {
    min-width: 0;
    border: 0;
    border-radius: 10px;
    background: var(--yd-surface-muted);
  }

  .metric {
    display: block;
    width: 100%;
    padding: 12px;
    color: var(--yd-text);
    font: inherit;
    font-variant-numeric: tabular-nums;
    text-align: left;
  }

  .metric strong,
  .metric span,
  .metric small {
    display: block;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* 指标数字默认正文色，只有 ok / warn / danger 语义才着色；标签固定 12px 纯 muted。 */
  .metric strong {
    color: var(--yd-text);
    font-size: 20px;
    font-weight: 600;
    line-height: 1.1;
  }

  .metric span {
    margin-top: 4px;
    color: var(--yd-text-muted);
    font-size: 12px;
    line-height: 16px;
  }

  .metric small {
    margin-top: 4px;
    color: var(--yd-text-muted);
    font-size: 12px;
    font-weight: 500;
    line-height: 16px;
  }

  .metric.ok strong {
    color: var(--yd-good-text);
  }

  .metric.warn strong {
    color: var(--yd-warn-text);
  }

  .metric.danger strong {
    color: var(--yd-danger-text);
  }

  /* 实体行状态圆：默认「关」；.active 取 HA 主题的域状态色；不可用时只让图标变灰，文字不降透明度。 */
  .entity-tile,
  .entity-row,
  .device-row {
    --yd-state-color: var(--yd-text);
    --yd-state-fill: color-mix(in srgb, var(--yd-state-color) 8%, var(--yd-surface-muted));
    --yd-state-ink: var(--yd-text-muted);
  }

  .entity-tile.active,
  .entity-row.active,
  .device-row.active {
    --yd-state-color: var(--state-active-color, var(--yd-accent));
    --yd-state-fill: color-mix(in srgb, var(--yd-state-color) 18%, var(--yd-surface-muted));
    --yd-state-ink: color-mix(in srgb, var(--yd-state-color) 60%, var(--yd-text));
  }

  /* 亮灯 / 通电走琥珀暖色（--yl-warm），和「选中」（走 accent）不是一回事；
     状态文字用文字级主色：浅色下把淡琥珀直接当字只有 3 点多的对比度，读不清。 */
  .active.domain-light,
  .active.domain-switch {
    --yd-state-color: var(--yd-lit-color);
    --yd-state-ink: var(--yd-primary-text);
  }

  .active.domain-fan,
  .active.domain-media_player {
    --yd-state-color: var(--state-fan-active-color, var(--yd-accent));
  }

  .active.domain-cover {
    --yd-state-color: var(--state-cover-active-color, var(--yd-accent));
  }

  .active.domain-climate,
  .active.domain-water_heater {
    --yd-state-color: var(--state-climate-active-color, var(--yd-accent));
  }

  /* 需要留意的行（未锁的门、触发的报警）：状态圆和状态文字直接走警示色，不用逐行读文字才发现。 */
  .entity-tile.attention.warn,
  .entity-row.attention.warn,
  .device-row.attention.warn {
    --yd-state-color: var(--yd-warn);
    --yd-state-fill: color-mix(in srgb, var(--yd-warn) 20%, var(--yd-surface-muted));
    --yd-state-ink: var(--yd-warn-text);
  }

  .entity-tile.attention.danger,
  .entity-row.attention.danger,
  .device-row.attention.danger {
    --yd-state-color: var(--yd-danger);
    --yd-state-fill: color-mix(in srgb, var(--yd-danger) 20%, var(--yd-surface-muted));
    --yd-state-ink: var(--yd-danger-text);
  }

  .entity-tile.attention.warn .tile-state,
  .entity-row.attention.warn .tile-state,
  .device-row.attention.warn .tile-state {
    color: var(--yd-warn-text);
    font-weight: 600;
  }

  .entity-tile.attention.danger .tile-state,
  .entity-row.attention.danger .tile-state,
  .device-row.attention.danger .tile-state {
    color: var(--yd-danger-text);
    font-weight: 600;
  }

  .entity-tile.muted,
  .entity-row.muted,
  .device-row.muted {
    --yd-state-fill: color-mix(in srgb, var(--yd-text) 8%, var(--yd-surface-muted));
    --yd-state-ink: var(--yd-icon-unavailable);
  }
`;
