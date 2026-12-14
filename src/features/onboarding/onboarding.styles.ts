import { css } from "lit";

import { dashboardCardBaseStyles } from "../../shared/styles/base";

export const onboardingCardStyles = [
  dashboardCardBaseStyles,
  css`
    /* 引导是辅助流程，不该在正常页面里占一格。整卡改为右下角悬浮面板：
       :host 铺满视口但 pointer-events 全穿透，只有 .sheet 自己接事件，
       页面其余部分（含侧栏）照常可点。 */
    :host {
      position: fixed;
      inset: 0;
      z-index: 30;
      display: block;
      pointer-events: none;
    }

    /* 不用全屏遮罩：遮罩会吃掉整页点击，用户连侧栏都点不动。
       向导只需要"看得见、不挡事"，右下角悬浮面板足够。 */
    /* 卡片贴在右下角，只有它自己接事件，其余区域全部穿透给页面。 */
    .sheet {
      position: absolute;
      right: max(16px, env(safe-area-inset-right, 0px));
      bottom: calc(16px + env(safe-area-inset-bottom, 0px));
      width: min(340px, calc(100vw - 32px));
      max-height: min(64vh, 560px);
      display: flex;
      pointer-events: auto;
    }

    ha-card {
      height: auto;
      max-height: inherit;
      overflow: hidden;
      /* 悬浮面板比卡面大一号：圆角走 20 这一档（卡面是 14）。 */
      border-radius: var(--yd-radius-panel);
      box-shadow: 0 12px 36px rgba(18, 24, 38, 0.28);
    }

    .card.onboarding {
      display: flex;
      flex-direction: column;
      gap: 12px;
      height: auto;
      min-height: 0;
      overflow: auto;
      padding: 14px 16px 16px;
    }

    /* 基础卡的 .header 是两列栅格（标题 + 右侧图标），本卡标题区是竖排四段，
       不重置列定义会被挤进很窄的第一列，标题逐字换行。 */
    .header {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .header-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }

    .header-top .eyebrow {
      flex: 1;
      min-width: 0;
    }

    .collapse {
      appearance: none;
      border: 0;
      background: transparent;
      color: var(--secondary-text-color, #5f6368);
      font: inherit;
      font-size: 12px;
      line-height: 1;
      padding: 4px 6px;
      border-radius: 8px;
      cursor: pointer;
    }

    .collapse:hover {
      background: color-mix(in srgb, var(--yd-accent) 10%, transparent);
      color: var(--yd-primary-text);
    }

    .card.onboarding.collapsed {
      gap: 0;
      padding: 10px 14px;
    }

    /* 收起后缩为贴边轻胶囊：留出底边安全区、半透明磨砂背景，不死压底部卡片的操作按钮。 */
    :host(.is-collapsed) .sheet {
      right: max(12px, env(safe-area-inset-right, 0px));
      bottom: calc(12px + env(safe-area-inset-bottom, 0px));
      width: auto;
      max-width: min(248px, calc(100vw - 24px));
    }

    :host(.is-collapsed) ha-card {
      border-radius: 999px;
      background: color-mix(in srgb, var(--yd-surface) 88%, transparent);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      box-shadow: 0 6px 20px rgba(18, 24, 38, 0.2);
    }

    /* 收起态：一枚胶囊，只报进度，不占版面。 */
    .pill {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      padding: 10px 14px;
      border: none;
      background: none;
      color: var(--primary-text-color, #212121);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }

    .pill ha-icon {
      color: var(--yd-primary-text);
      --mdc-icon-size: 20px;
    }

    .pill-text {
      display: grid;
      gap: 1px;
      min-width: 0;
      flex: 1;
    }

    .pill-text strong {
      font-size: 12px;
      font-weight: 600;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .pill-text small {
      font-size: 12px;
      color: var(--secondary-text-color, #727272);
      font-variant-numeric: tabular-nums;
    }

    .pill-chevron {
      color: var(--secondary-text-color, #727272);
      --mdc-icon-size: 18px;
    }

    .pill:hover {
      background: color-mix(in srgb, var(--yd-accent) 7%, transparent);
    }

    @media (max-width: 600px) {
      .sheet {
        right: 8px;
        bottom: 8px;
        left: 8px;
        width: auto;
      }

      :host(.is-collapsed) .sheet {
        left: auto;
      }

      /* 手机上收起态只留「图标 + 进度」：整句标题会把它撑到半个屏宽，正好盖住底部一行的内容 */
      :host(.is-collapsed) .pill-text strong {
        display: none;
      }
    }

    .eyebrow {
      font-size: 15px;
      font-weight: 600;
      letter-spacing: 0.2px;
      color: var(--primary-text-color, #212121);
    }

    .intro {
      margin-top: 4px;
      font-size: 12px;
      line-height: 1.5;
      color: var(--secondary-text-color, #5f6368);
    }

    .progress {
      margin-top: 12px;
      height: 6px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--yd-surface-muted) 100%, transparent);
      overflow: hidden;
    }

    .progress-bar {
      height: 100%;
      border-radius: inherit;
      background: var(--yd-accent);
      transition: width 240ms ease;
    }

    .progress-text {
      margin-top: 6px;
      font-size: 12px;
      color: var(--secondary-text-color, #5f6368);
    }

    ol.steps {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .step {
      display: grid;
      grid-template-columns: 28px minmax(0, 1fr) auto;
      align-items: start;
      gap: 12px;
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--yd-border);
      background: color-mix(in srgb, var(--yd-surface-muted) 55%, transparent);
    }

    .step.current {
      border-color: var(--yd-edge);
      background: color-mix(in srgb, var(--yd-accent) 7%, var(--yd-surface));
    }

    .step.done {
      opacity: 0.82;
    }

    .marker {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      font-size: 12px;
      font-weight: 600;
      color: var(--yd-primary-text);
      background: color-mix(in srgb, var(--yd-accent) 12%, transparent);
    }

    .step.done .marker {
      color: var(--yd-on-accent);
      background: var(--yd-accent);
    }

    .body {
      min-width: 0;
    }

    .step-title {
      font-size: 14px;
      font-weight: 600;
      color: var(--primary-text-color, #212121);
    }

    .step-detail {
      margin-top: 2px;
      font-size: 12px;
      line-height: 1.5;
      color: var(--secondary-text-color, #5f6368);
    }

    .step-status {
      margin-top: 4px;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.3px;
      text-transform: uppercase;
      color: var(--secondary-text-color, #5f6368);
    }

    .step.done .step-status {
      color: var(--yd-primary-text);
    }

    button.action,
    .footer button {
      appearance: none;
      border: 1px solid var(--yd-edge);
      background: transparent;
      color: var(--yd-primary-text);
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      padding: 6px 14px;
      border-radius: 999px;
      cursor: pointer;
      white-space: nowrap;
    }

    button.action:hover,
    .footer button:hover:not(:disabled) {
      background: color-mix(in srgb, var(--yd-accent) 10%, transparent);
    }

    .footer {
      display: flex;
      justify-content: flex-end;
    }

    .footer button {
      background: var(--yd-accent);
      color: var(--yd-on-accent);
      border-color: transparent;
      padding: 8px 20px;
    }

    .footer button:disabled {
      opacity: 0.45;
      cursor: default;
    }
  `
];
