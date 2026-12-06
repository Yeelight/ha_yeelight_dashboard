import { css } from "lit";

/**
 * 面板快捷操作（脚本/场景/自动化/按钮/灯开关）：`panel-action*` 系列。
 * 这些块是「一行一个可执行项」的通用容器，被 utility 与 operations 两类板复用。
 */
export const dashboardCardPanelActionStyles = css`
  .utility-board {
    display: grid;
    gap: 8px;
  }

  /* 快捷操作一行一个：名字 + 执行按钮都要放得下。三列时每个只有 110px 左右，名字会被截成“易…”。
     只有卡片足够宽（画布大格、整行）才排两列。 */
  .panel-actions-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }

  @container (min-width: 700px) {
    .panel-actions-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  .panel-action,
  .panel-action-feature,
  .image-feature,
  .image-thumb,
  .note-content {
    min-width: 0;
    border: 0;
    border-radius: 10px;
    background: var(--yd-surface-muted);
  }

  .panel-action,
  .panel-action-feature {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: stretch;
    gap: 8px;
    width: 100%;
    min-height: 64px;
    padding: 12px;
    color: inherit;
    font: inherit;
    text-align: left;
  }

  .panel-action-feature {
    min-height: 76px;
  }

  .panel-action-main {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    width: 100%;
    min-width: 0;
    min-height: 48px;
    border: 0;
    color: inherit;
    background: transparent;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .panel-action-main > span {
    display: grid;
    gap: 4px;
    min-width: 0;
  }

  .panel-action-feature small {
    color: var(--yd-accent-ink);
    font-size: 12px;
    font-weight: 600;
  }

  .panel-action small {
    color: var(--yd-text-muted);
    font-size: 12px;
    line-height: 16px;
  }

  .panel-action strong {
    color: var(--yd-text);
    font-size: 14px;
    font-weight: 500;
    line-height: 20px;
  }

  .panel-action-feature strong {
    color: var(--yd-text);
    font-size: 16px;
    font-weight: 600;
    line-height: 1.25;
  }

  .panel-action strong,
  .panel-action small,
  .panel-action-feature strong,
  .panel-action-feature small {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* 没有可执行动作时右侧退化为状态胶囊，与例程块一致。 */
  .panel-action-feature em {
    display: block;
    align-self: center;
    max-width: 128px;
    padding: 0 16px;
    overflow: hidden;
    border-radius: 999px;
    color: var(--yd-text-muted);
    background: color-mix(in srgb, var(--yd-text) 8%, var(--yd-surface-muted));
    font-size: 14px;
    font-style: normal;
    line-height: 32px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .panel-action-run {
    align-self: center;
    min-width: 0;
    max-width: 112px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .density-compact .panel-action,
  .density-compact .panel-action-feature {
    padding: 8px;
  }

  .panel-action-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .panel-action-chips span,
  .panel-action-chip-link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    padding: 4px 8px;
    border: 0;
    border-radius: 999px;
    color: var(--yd-text-muted);
    background: var(--yd-surface-muted);
    font: inherit;
    font-size: 12px;
    line-height: 20px;
    white-space: nowrap;
  }

  .panel-action-chips ha-icon {
    width: 14px;
    height: 14px;
    color: var(--yd-accent-ink);
  }

  .panel-action-note {
    display: grid;
    gap: 4px;
    min-width: 0;
    padding: 12px;
    border: 0;
    border-radius: 10px;
    background: var(--yd-accent-soft);
  }

  .panel-action-note span {
    color: var(--yd-accent-ink);
    font-size: 12px;
    font-weight: 600;
  }

  .panel-action-note strong {
    color: var(--yd-text);
    font-size: 14px;
    font-weight: 500;
    line-height: 20px;
  }

  .panel-action-note strong,
  .panel-action-note small {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .panel-action-note small {
    color: var(--yd-text-muted);
    font-size: 12px;
  }
`;
