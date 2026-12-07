import { css } from "lit";

export const dashboardCardControlStyles = css`
  /* 可点的整块（指标、状态组、区域卡、读数、功能块）：底色就是内层面，悬停只提亮背景，不做位移。 */
  .metric-link,
  .status-group-link,
  .area-card-link,
  .area-pill-link,
  .entity-text-button,
  .routine-feature-main,
  .environment-zone-link,
  .environment-primary,
  .environment-stat,
  .panel-action-chip-link,
  .ops-insight-link,
  .ops-reading,
  .comfort-reading,
  .compact-status,
  .media-feature,
  .camera-feature,
  .security-feature,
  .presence-person,
  .panel-action,
  .panel-action-feature,
  .routine-hero-action,
  .climate-feature,
  .water-feature,
  .energy-feature,
  .infrastructure-feature,
  .icon-button {
    min-width: 0;
    border: 0;
    color: inherit;
    background: var(--yd-surface-muted);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background 120ms ease;
  }

  .metric-link:hover,
  .status-group-link:hover,
  .area-card-link:hover,
  .area-pill-link:hover,
  .routine-feature-main:hover,
  .environment-zone-link:hover,
  .environment-primary:hover,
  .environment-stat:hover,
  .panel-action-chip-link:hover,
  .ops-insight-link:hover,
  .ops-reading:hover,
  .comfort-reading:hover,
  .compact-status:hover,
  .media-feature:hover,
  .camera-feature:hover,
  .security-feature:hover,
  .presence-person:hover,
  .panel-action:hover,
  .panel-action-feature:hover,
  .routine-hero-action:hover,
  .climate-feature:hover,
  .water-feature:hover,
  .energy-feature:hover,
  .infrastructure-feature:hover,
  .icon-button:hover,
  .entity-tile:hover,
  .entity-row:hover,
  .device-row:hover {
    background: var(--yd-surface-hover);
  }

  button:disabled {
    cursor: not-allowed;
    opacity: 0.55;
  }

  button:focus-visible {
    outline: 2px solid var(--yd-ring);
    outline-offset: 2px;
  }

  /* 实体行 / 磁贴：对齐 ha-tile —— 40px 状态圆 + 名称 + 状态，右侧 chevron，整行可点。 */
  .entity-tile,
  .entity-row,
  .device-row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    min-height: 56px;
    padding: 8px;
  }

  .tile-icon {
    display: grid;
    place-items: center;
    flex: none;
    width: 40px;
    height: 40px;
    padding: 0;
    border: 0;
    border-radius: 999px;
    color: var(--yd-state-ink);
    background: var(--yd-state-fill);
    font: inherit;
    transition: background 120ms ease;
  }

  button.tile-icon {
    cursor: pointer;
  }

  button.tile-icon:hover:not(:disabled) {
    --yd-state-fill: color-mix(in srgb, var(--yd-state-color) 26%, var(--yd-surface-muted));
  }

  .entity-main {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-width: 0;
    min-height: 40px;
    padding: 0;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--yd-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .entity-main span {
    display: grid;
    min-width: 0;
  }

  .entity-main strong,
  .entity-main small {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .entity-main strong {
    color: var(--yd-text);
    font-size: 14px;
    font-weight: 500;
    line-height: 20px;
  }

  .entity-main small {
    color: var(--yd-text-muted);
    font-size: 12px;
    line-height: 16px;
  }

  /* 灯光行的第二行：状态 + 亮度 / 色温读数，读数用等宽数字避免跳动。 */
  .entity-main small .tile-reading {
    margin-left: 6px;
    color: color-mix(in srgb, var(--yd-text-muted) 70%, var(--yd-text));
    font-style: normal;
    font-variant-numeric: tabular-nums;
  }

  .entity-main small .tile-reading::before {
    content: "·";
    margin-right: 6px;
  }

  /* 快捷场景格：图标在上、名字在下（最多两行）。和状态圆、箭头挤在一行时，一格只剩几十像素给名字，全被截成「易来示…」。 */
  .routine-grid .entity-tile {
    grid-template-columns: minmax(0, 1fr);
    justify-items: center;
    gap: 8px;
    min-height: 0;
    padding: 10px 8px;
    text-align: center;
  }

  .routine-grid .entity-main {
    grid-template-columns: minmax(0, 1fr);
    justify-items: center;
    gap: 0;
    min-height: 0;
  }

  .routine-grid .entity-main strong,
  .routine-grid .entity-main small {
    display: -webkit-box;
    overflow: hidden;
    font-size: 13px;
    line-height: 17px;
    text-align: center;
    white-space: normal;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
  }

  .routine-grid .entity-main small {
    -webkit-line-clamp: 1;
  }

  .routine-grid .tile-chevron {
    display: none;
  }

  .tile-chevron {
    width: 20px;
    height: 20px;
    color: var(--yd-text-muted);
  }

  /* 动作按钮统一为胶囊：浅琥珀底 + 一圈描边（描边和卡面 ≥ 3:1，不然按钮的边界看不出来）；主按钮实色琥珀底。 */
  .primary-action,
  .secondary-action,
  .device-feature-action,
  .comfort-action,
  .ops-action,
  .routine-feature-action,
  .panel-action-run {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-height: 32px;
    padding: 0 16px;
    border: 1px solid var(--yd-edge);
    border-radius: 999px;
    color: var(--yd-primary-text);
    background: var(--yd-accent-soft);
    font: inherit;
    font-size: 14px;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
    transition: background 120ms ease;
  }

  .secondary-action:hover:not(:disabled),
  .device-feature-action:hover:not(:disabled),
  .comfort-action:hover:not(:disabled),
  .ops-action:hover:not(:disabled),
  .routine-feature-action:hover:not(:disabled),
  .panel-action-run:hover:not(:disabled) {
    background: color-mix(in srgb, var(--yd-accent) 20%, var(--yd-surface-muted));
  }

  .primary-action,
  .secondary-action {
    min-height: 36px;
  }

  /* 列表底部的「查看其余 N 条」：居中一整行，读起来是一个去向，不像又多了一条数据 */
  .list-more {
    display: flex;
    justify-content: center;
    margin-top: 8px;
  }

  /* 主按钮实色琥珀底；次级按钮保持浅琥珀，不跟标题抢视线。 */
  .primary-action {
    color: var(--yd-on-accent);
    background: var(--yd-accent);
  }

  .primary-action:hover:not(:disabled) {
    background: color-mix(in srgb, var(--yd-accent) 88%, var(--yd-text));
  }

  .variant-panel .primary-action,
  .variant-panel .secondary-action {
    min-height: 40px;
  }

  /* 行尾附加动作（自动化启停、更新安装）：小一号的胶囊，放在整行按钮右侧，行网格多出一列 auto。 */
  .tile-action {
    display: inline-flex;
    align-items: center;
    align-self: center;
    min-height: 28px;
    padding: 0 12px;
    border: 1px solid var(--yd-edge);
    border-radius: 999px;
    color: var(--yd-primary-text);
    background: var(--yd-accent-soft);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
    transition: background 120ms ease;
  }

  .tile-action:hover {
    background: color-mix(in srgb, var(--yd-accent) 20%, var(--yd-surface-muted));
  }

  .tile-action-state {
    color: var(--yd-text-muted);
    background: var(--yd-surface-muted);
    cursor: default;
  }

  .tile-action-state:hover {
    background: var(--yd-surface-muted);
  }

  .entity-tile.has-trailing,
  .entity-row.has-trailing,
  .device-row.has-trailing {
    grid-template-columns: auto minmax(0, 1fr) auto;
  }

  /* 带行尾动作的行没有放箭头的余量：整行本来就能点开详情，箭头省掉，第二行读数允许折成两行而不是被截成「上次触…」。 */
  .entity-tile.has-trailing .tile-chevron,
  .entity-row.has-trailing .tile-chevron,
  .device-row.has-trailing .tile-chevron {
    display: none;
  }

  .entity-tile.has-trailing .entity-main small,
  .entity-row.has-trailing .entity-main small,
  .device-row.has-trailing .entity-main small {
    display: -webkit-box;
    white-space: normal;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
  }

  .feedback {
    border-radius: 10px;
    padding: 8px 12px;
    color: var(--yd-danger);
    background: color-mix(in srgb, var(--yd-danger) 12%, var(--yd-surface-muted));
    font-size: 14px;
    line-height: 20px;
  }

  .entity-text-button,
  .metric-link,
  .routine-feature-main {
    min-height: 0;
  }

  .entity-text-button {
    display: block;
    width: 100%;
  }

  .routine-feature-main,
  .environment-primary,
  .environment-stat {
    width: 100%;
  }

  .icon-button {
    display: grid;
    place-items: center;
    width: 40px;
    padding: 0;
    border-radius: 999px;
  }

  @container (max-width: 460px) {
    .header {
      grid-template-columns: minmax(0, 1fr);
    }

    .tile-chevron {
      display: none;
    }

    /* 分区里的卡片常见只有 350px 左右：四列的条带退成两列仍然放得下，
        不要一窄就全部退成单列，否则每块各占一行、页面被拉得很长。 */
    .area-strip,
    .compact-strip,
    .quick-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .primary-action,
    .secondary-action {
      width: 100%;
    }
  }

  /* 窄到两列确实放不下（手机全宽、画布小格）才退回单列。 */
  @container (max-width: 300px) {
    .room-grid,
    .status-groups {
      grid-template-columns: minmax(0, 1fr);
    }
  }
`;
