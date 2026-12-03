import { css } from "lit";

/**
 * 户型图卡的视角控件（仅 3D 展开）：视角/俯仰滑杆与三个预设按钮。
 * 滑杆要同时盖掉 WebKit 与 Moz 的默认轨道，两端选择器不一样，两套都写。
 */
export const floorplanViewbarStyles = css`
    /* ---------- 视角控件 ---------- */
    .fp-viewbar {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
      gap: 10px 16px;
      align-items: center;
      padding: 10px 12px;
      border-radius: 12px;
      background: color-mix(in srgb, var(--yd-surface-muted) 58%, transparent);
      border: 1px solid var(--yd-border);
    }

    .fp-slider {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) 40px;
      align-items: center;
      gap: 8px;
      font-size: 11.5px;
      font-weight: 600;
      color: var(--secondary-text-color, #727272);
      min-width: 0;
    }

    .fp-slider output {
      font-variant-numeric: tabular-nums;
      text-align: right;
      color: var(--primary-text-color, #212121);
      font-weight: 600;
    }

    .fp-slider input[type="range"] {
      appearance: none;
      width: 100%;
      height: 20px;
      margin: 0;
      background: transparent;
      cursor: pointer;
    }

    .fp-slider input[type="range"]::-webkit-slider-runnable-track {
      height: 4px;
      border-radius: 2px;
      background: linear-gradient(
        90deg,
        color-mix(in srgb, var(--fp-accent) 60%, transparent),
        color-mix(in srgb, var(--fp-accent) 18%, var(--yd-border))
      );
    }

    .fp-slider input[type="range"]::-webkit-slider-thumb {
      appearance: none;
      width: 14px;
      height: 14px;
      margin-top: -5px;
      border-radius: 50%;
      background: var(--yd-surface);
      border: 2px solid var(--fp-accent);
      box-shadow: 0 1px 3px rgba(18, 24, 38, 0.22);
    }

    .fp-slider input[type="range"]::-moz-range-track {
      height: 4px;
      border-radius: 2px;
      background: color-mix(in srgb, var(--fp-accent) 30%, var(--yd-border));
    }

    .fp-slider input[type="range"]::-moz-range-thumb {
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: var(--yd-surface);
      border: 2px solid var(--fp-accent);
    }

    .fp-presets {
      display: inline-flex;
      gap: 6px;
      flex-wrap: wrap;
    }
`;
