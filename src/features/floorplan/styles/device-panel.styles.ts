import { css } from "lit";

/**
 * 设备控制面板样式。
 *
 * 面板是浮层：要"浮在户型图上但不遮住它"，所以用半透明毛玻璃底 +
 * 一层柔和阴影，观感接近 iOS 的浮动面板，而不是弹窗。
 * 所有颜色走主题变量，深色主题下自动跟随。
 */
export const floorplanDevicePanelStyles = css`
  .fp-panel {
    position: absolute;
    right: 12px;
    bottom: 12px;
    z-index: 3;
    width: min(300px, calc(100% - 24px));
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 14px 13px;
    border-radius: 14px;
    border: 1px solid color-mix(in srgb, var(--yd-border, #e0e0e0) 82%, transparent);
    background: color-mix(in srgb, var(--yd-surface, #ffffff) 92%, transparent);
    backdrop-filter: blur(14px) saturate(1.1);
    box-shadow: 0 10px 28px rgba(18, 24, 38, 0.16);
    animation: fp-panel-in 160ms ease-out;
  }

  @keyframes fp-panel-in {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .fp-panel-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
  }
  .fp-panel-titles {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }
  .fp-panel-title {
    font-size: 14px;
    font-weight: 650;
    color: var(--primary-text-color, #212121);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .fp-panel-sub {
    font-size: 11px;
    color: var(--secondary-text-color, #727272);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .fp-panel-close {
    flex: none;
    width: 24px;
    height: 24px;
    display: grid;
    place-items: center;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: var(--secondary-text-color, #727272);
    font-size: 13px;
    cursor: pointer;
    transition: background 120ms ease;
  }
  .fp-panel-close:hover {
    background: color-mix(in srgb, var(--secondary-text-color, #727272) 12%, transparent);
  }

  .fp-panel-row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 26px;
  }
  .fp-panel-row.wrap {
    flex-wrap: wrap;
  }
  .fp-panel-label {
    flex: none;
    width: 32px;
    font-size: 12px;
    color: var(--secondary-text-color, #727272);
  }
  .fp-panel-value {
    flex: none;
    min-width: 34px;
    text-align: right;
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
    color: var(--secondary-text-color, #727272);
  }

  /* 开关：胶囊形，开着时底色用主题强调色 */
  .fp-panel-switch {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 3px 10px 3px 4px;
    border: 1px solid color-mix(in srgb, var(--yd-border, #e0e0e0) 88%, transparent);
    border-radius: 999px;
    background: color-mix(in srgb, var(--yd-surface-muted, #f4f4f4) 70%, transparent);
    color: var(--primary-text-color, #212121);
    font-size: 12px;
    cursor: pointer;
    transition: background 140ms ease, border-color 140ms ease;
  }
  .fp-panel-switch .knob {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--secondary-text-color, #727272) 60%, transparent);
    transition: background 140ms ease, transform 140ms ease;
  }
  .fp-panel-switch.on {
    border-color: color-mix(in srgb, var(--fp-lit, #f6a400) 52%, transparent);
    background: color-mix(in srgb, var(--fp-lit, #f6a400) 18%, transparent);
  }
  .fp-panel-switch.on .knob {
    background: var(--fp-lit, #f6a400);
    transform: scale(1.08);
  }

  /* 亮度滑杆：与视角滑杆保持同一套视觉 */
  .fp-panel-range {
    flex: 1;
    min-width: 0;
    height: 20px;
    appearance: none;
    -webkit-appearance: none;
    background: transparent;
    cursor: pointer;
  }
  .fp-panel-range::-webkit-slider-runnable-track {
    height: 4px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--secondary-text-color, #727272) 22%, transparent);
  }
  .fp-panel-range::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 14px;
    height: 14px;
    margin-top: -5px;
    border-radius: 50%;
    background: var(--fp-lit, #f6a400);
    box-shadow: 0 1px 3px rgba(18, 24, 38, 0.24);
  }
  .fp-panel-range::-moz-range-track {
    height: 4px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--secondary-text-color, #727272) 22%, transparent);
  }
  .fp-panel-range::-moz-range-thumb {
    width: 14px;
    height: 14px;
    border: none;
    border-radius: 50%;
    background: var(--fp-lit, #f6a400);
  }

  .fp-panel-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .fp-panel-chip {
    padding: 3px 9px;
    border: 1px solid color-mix(in srgb, var(--yd-border, #e0e0e0) 88%, transparent);
    border-radius: 999px;
    background: transparent;
    color: var(--secondary-text-color, #6f6f6f);
    font-size: 11.5px;
    cursor: pointer;
    transition: all 120ms ease;
  }
  .fp-panel-chip:hover {
    border-color: color-mix(in srgb, var(--fp-lit, #f6a400) 46%, transparent);
    color: var(--primary-text-color, #212121);
  }
  .fp-panel-chip.on {
    border-color: color-mix(in srgb, var(--fp-lit, #f6a400) 62%, transparent);
    background: color-mix(in srgb, var(--fp-lit, #f6a400) 16%, transparent);
    color: var(--primary-text-color, #212121);
    font-weight: 600;
  }

  /* 色板：小圆点，选中给一圈描边，避免"选中了但看不出" */
  .fp-panel-swatches {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }
  .fp-panel-swatch {
    width: 18px;
    height: 18px;
    padding: 0;
    border: 1px solid color-mix(in srgb, #000000 12%, transparent);
    border-radius: 50%;
    background: var(--swatch, #ccc);
    cursor: pointer;
    transition: transform 120ms ease, box-shadow 120ms ease;
  }
  .fp-panel-swatch:hover {
    transform: scale(1.12);
  }
  .fp-panel-swatch.on {
    box-shadow: 0 0 0 2px var(--yd-surface, #ffffff), 0 0 0 3.5px color-mix(in srgb, var(--fp-lit, #f6a400) 78%, transparent);
  }

  .fp-panel-note {
    margin: 0;
    font-size: 11.5px;
    line-height: 1.6;
    color: var(--secondary-text-color, #727272);
  }
  .fp-panel-foot {
    display: flex;
    justify-content: flex-end;
    border-top: 1px solid color-mix(in srgb, var(--yd-border, #e0e0e0) 62%, transparent);
    padding-top: 7px;
  }
  .fp-panel-link {
    font-size: 12px;
    font-weight: 600;
    color: var(--yd-accent, var(--primary-color, #03a9f4));
    text-decoration: none;
  }
  .fp-panel-unbound .fp-panel-note { margin: 2px 0 6px; }
  .fp-panel-brightness-hint {
    font-size: 11px;
    color: var(--secondary-text-color, #727272);
    font-variant-numeric: tabular-nums;
  }

  /* 窄屏：面板贴满底部，避免遮住整张户型图 */
  @container (max-width: 420px) {
    .fp-panel {
      left: 8px;
      right: 8px;
      bottom: 8px;
      width: auto;
    }
  }
`;

/** 情景按钮：一次性动作，视觉上要比开关更"重"，暗示它是动作而不是状态。 */
export const floorplanSceneButtonStyles = css`
  .fp-panel-scene {
    width: 100%;
    padding: 9px 12px;
    border: 1px solid color-mix(in srgb, var(--fp-lit, #f6a400) 52%, transparent);
    border-radius: 10px;
    background: color-mix(in srgb, var(--fp-lit, #f6a400) 14%, transparent);
    color: var(--primary-text-color, #212121);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: background 140ms ease, transform 100ms ease;
  }
  .fp-panel-scene:hover {
    background: color-mix(in srgb, var(--fp-lit, #f6a400) 22%, transparent);
  }
  .fp-panel-scene:active {
    transform: scale(0.985);
  }
`;
