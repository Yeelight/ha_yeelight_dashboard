import { css } from "lit";

import { colorTextTokens, dashboardColorTokens } from "../../../shared/styles/tokens";

export const canvasViewStyles = css`
  /* 和卡片共用同一组颜色令牌（data-scheme 由 canvas-view 按背景亮度标出来）。 */
  ${dashboardColorTokens}
  ${colorTextTokens}

  :host {
    display: block;
    min-width: 0;
    container-type: inline-size;
  }

  .canvas {
    display: grid;
    grid-template-columns: repeat(var(--yeelight-canvas-columns, 12), minmax(0, 1fr));
    grid-auto-rows: var(--yeelight-canvas-row-height, 72px);
    gap: var(--yeelight-canvas-gap, 12px);
    align-items: stretch;
    /* 画布视图是直接铺在 hui-view 里的，没有 sections 视图那层外边距：不补这一圈，第一列卡片会贴着侧栏 */
    padding: var(--yeelight-canvas-padding, 12px 16px 16px);
    position: relative;
  }

  .slot {
    position: relative;
    min-width: 0;
    min-height: 0;
    border-radius: var(--yd-radius-card);
  }

  /* 悬浮卡自己定位：槽位只是个不参与栅格的容器。 */
  .slot.floating {
    display: contents;
  }

  .slot > :not(.slot-toolbar) {
    display: block;
    height: 100%;
  }

  /* 编辑时卡片让出顶部一条放工具条：工具条不再压在卡片头上。 */
  .slot.editing {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr);
    outline: 1px dashed var(--yd-edge);
    outline-offset: 4px;
  }

  .slot.editing > :not(.slot-toolbar) {
    height: auto;
  }

  .slot.active {
    outline-style: solid;
    outline-width: 2px;
    box-shadow: 0 0 0 4px color-mix(in srgb, var(--yd-selected-color) 18%, transparent);
  }

  .slot.dragging {
    opacity: 0.9;
  }

  .slot-toolbar {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    padding: 0 4px 6px;
    color: var(--secondary-text-color, #727272);
    opacity: 0.72;
    transition: opacity 120ms ease;
  }

  .slot.editing:hover .slot-toolbar,
  .slot.active .slot-toolbar,
  .slot.dragging .slot-toolbar {
    opacity: 1;
  }

  .drag-handle,
  .resize-handle {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border: 0;
    border-radius: 7px;
    background: color-mix(in srgb, var(--secondary-background-color, #f5f5f5) 86%, var(--ha-card-background, #fff));
    color: var(--primary-text-color, #212121);
    cursor: grab;
    touch-action: none;
  }

  .resize-handle {
    cursor: nwse-resize;
  }

  .drag-handle:active {
    cursor: grabbing;
  }

  .slot-key {
    flex: 1 1 auto;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding-inline: 4px 8px;
    color: var(--secondary-text-color, #727272);
    font-size: 12px;
    font-weight: 650;
  }

  /* 工作台贴在视口底部：入口在画布末尾，打开后不用往回滚才找得到「完成」。 */
  .studio {
    position: sticky;
    bottom: 12px;
    z-index: 4;
    display: grid;
    gap: 8px;
    inline-size: fit-content;
    max-inline-size: 100%;
    margin-block: 12px;
    padding: 10px 12px;
    border: 1px solid var(--divider-color, rgba(0, 0, 0, 0.12));
    border-radius: 16px;
    background: color-mix(in srgb, var(--card-background-color, #fff) 92%, var(--secondary-background-color, #f5f5f5));
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.22);
    backdrop-filter: blur(12px);
  }

  /* 悬浮的新手向导胶囊固定在右下角：工作台让出它那一块。 */
  .studio.has-floating {
    max-inline-size: calc(100% - 250px);
  }

  .studio-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    color: var(--secondary-text-color, #727272);
    font-size: 12px;
  }

  .studio-title {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--primary-text-color, #212121);
    font-weight: 700;
  }

  .studio-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .studio-help {
    flex: 1 1 240px;
    min-width: 0;
    color: var(--secondary-text-color, #727272);
    font-size: 12px;
  }

  .studio-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-inline-start: auto;
  }

  .studio-btn,
  .studio-enter-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 34px;
    padding: 0 12px;
    border: 1px solid color-mix(in srgb, var(--divider-color, rgba(0, 0, 0, 0.12)) 70%, transparent);
    border-radius: var(--yd-radius-card);
    background: var(--card-background-color, #fff);
    color: var(--yd-primary-text);
    font: inherit;
    font-size: 12px;
    font-weight: 650;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
  }

  .studio-btn:hover:not(:disabled),
  .studio-enter-btn:hover {
    background: color-mix(in srgb, var(--yd-primary-text) 8%, var(--card-background-color, #fff));
  }

  .studio-btn.is-primary {
    border-color: transparent;
    background: var(--yd-accent);
    color: var(--yd-on-accent);
  }

  .studio-btn:disabled {
    opacity: 0.6;
    cursor: default;
  }

  /* 恢复默认布局的待确认态：用危险色提醒「再点一次就生效了」 */
  .studio-btn.is-armed {
    border-color: var(--yd-danger);
    background: color-mix(in srgb, var(--yd-danger) 14%, var(--card-background-color, #fff));
    color: var(--yd-danger-text);
  }

  .studio-feedback {
    color: var(--yd-danger-text);
    font-size: 12px;
  }

  /* 画布底部的「调整布局」入口：低调的次要按钮，不抢卡片内容的注意力 */
  .studio-enter {
    display: flex;
    justify-content: center;
    padding-block: 4px 12px;
  }

  .studio-enter-btn {
    border-color: transparent;
    background: transparent;
    color: var(--secondary-text-color, #727272);
  }

  .studio-enter-btn:hover {
    border-color: color-mix(in srgb, var(--divider-color, rgba(0, 0, 0, 0.12)) 70%, transparent);
    color: var(--yd-primary-text);
  }

  .studio-grid {
    display: grid;
    grid-template-columns: minmax(180px, 1fr) repeat(5, minmax(54px, 72px));
    gap: 8px;
    align-items: end;
  }

  label {
    display: grid;
    gap: 4px;
    min-width: 0;
    color: var(--secondary-text-color, #727272);
    font-size: 12px;
  }

  select,
  input {
    min-height: 34px;
    min-width: 0;
    border: 1px solid var(--divider-color, rgba(0, 0, 0, 0.12));
    border-radius: var(--yd-radius-card);
    padding: 0 8px;
    background: var(--secondary-background-color, #f5f5f5);
    color: var(--primary-text-color, #212121);
    font: inherit;
  }

  .empty {
    color: var(--secondary-text-color, #727272);
    padding: 16px;
  }

  @container (max-width: 720px) {
    .canvas {
      display: grid;
      grid-template-columns: 1fr;
      grid-auto-rows: auto;
    }

    .slot {
      grid-column: 1 / -1 !important;
      grid-row: auto !important;
      min-height: 0;
    }

    .studio,
    .studio-enter {
      display: none;
    }
  }
`;
