import { css } from "lit";

/**
 * 户型图卡工具条：按"在做什么"分组——视图（平面/立体 + 楼层）、工具（看板 + 视角控制）、缩放。
 * 组内紧挨、组间一道细分隔线，窄卡换行时整组一起换。
 */
export const floorplanToolbarStyles = css`
    /* ---------- 工具条 ---------- */
    .fp-toolbar {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      min-width: 0;
    }

    .fp-tool-group {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-wrap: nowrap;
      min-width: 0;
      max-width: 100%;
    }

    .fp-tool-divider {
      flex: 0 0 auto;
      width: 1px;
      height: 18px;
      margin: 0 2px;
      background: var(--yd-border);
    }

    .fp-seg {
      display: inline-flex;
      padding: 2px;
      gap: 2px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--yd-surface-muted) 82%, transparent);
      border: 1px solid var(--yd-border);
    }

    .fp-seg button {
      appearance: none;
      border: 0;
      background: transparent;
      color: var(--secondary-text-color, #727272);
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      line-height: 1;
      padding: 6px 13px;
      border-radius: 999px;
      cursor: pointer;
      transition: background 0.18s ease, color 0.18s ease, box-shadow 0.18s ease;
    }

    .fp-seg button:hover {
      color: var(--primary-text-color, #212121);
    }

    .fp-seg button.on {
      background: var(--yd-surface);
      color: var(--primary-text-color, #212121);
      box-shadow: 0 1px 3px rgba(18, 24, 38, 0.14);
    }

    .fp-floors {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      min-width: 0;
    }

    /* 楼层胶囊带这一层的缩略轮廓（多层预览）：选中那一层轮廓填得更实 */
    .fp-floor {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px 4px 6px;
    }

    .fp-floor-mini {
      width: 28px;
      height: 20px;
      flex: 0 0 auto;
      fill: currentColor;
      fill-opacity: 0.18;
      stroke: currentColor;
      stroke-width: 1;
      stroke-linejoin: round;
    }

    .fp-floor.on .fp-floor-mini {
      fill-opacity: 0.36;
    }

    .fp-chip {
      appearance: none;
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      line-height: 1;
      padding: 6px 12px;
      border-radius: 999px;
      cursor: pointer;
      color: var(--secondary-text-color, #727272);
      background: transparent;
      border: 1px solid var(--yd-border);
      transition: color 0.18s ease, border-color 0.18s ease, background 0.18s ease;
    }

    .fp-chip:hover {
      color: var(--primary-text-color, #212121);
      border-color: color-mix(in srgb, var(--fp-accent) 40%, var(--yd-border));
    }

    .fp-chip.on {
      color: var(--fp-accent);
      border-color: color-mix(in srgb, var(--fp-accent) 52%, transparent);
      background: color-mix(in srgb, var(--fp-accent) 10%, transparent);
    }

    .fp-spacer {
      flex: 1 1 auto;
      min-width: 0;
    }

    .fp-toggle {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      color: var(--secondary-text-color, #727272);
      background: transparent;
      border: 1px solid transparent;
      border-radius: 999px;
      padding: 5px 10px;
      cursor: pointer;
      transition: color 0.18s ease, background 0.18s ease;
    }

    .fp-toggle:hover {
      color: var(--primary-text-color, #212121);
      background: color-mix(in srgb, var(--yd-surface-muted) 70%, transparent);
    }

    .fp-toggle[aria-expanded="true"] {
      color: var(--fp-accent);
      background: color-mix(in srgb, var(--fp-accent) 10%, transparent);
    }

    .fp-toggle ha-icon {
      display: block;
      --mdc-icon-size: 18px;
    }

    /* 窄卡：文字按钮只留图标（title / aria 仍在），一行能装下视图 + 楼层 + 工具 + 缩放 */
    @container (max-width: 560px) {
      .fp-toggle {
        padding: 6px;
      }

      .fp-toggle span {
        display: none;
      }
    }

    /* ---------- 缩放控件：2D/3D 共用，与"平面/立体"切换同一种胶囊语言 ---------- */
    .fp-zoomctl {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      flex: 0 0 auto;
      padding: 2px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--yd-surface-muted) 82%, transparent);
      border: 1px solid var(--yd-border);
    }

    .fp-zbtn,
    .fp-zpct {
      appearance: none;
      padding: 0;
      border: 0;
      border-radius: 999px;
      background: transparent;
      color: var(--secondary-text-color, #727272);
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      line-height: 1;
      cursor: pointer;
      transition: color 0.18s ease, background 0.18s ease;
    }

    .fp-zbtn {
      min-width: 26px;
      min-height: 22px;
      font-size: 16px;
    }

    /* 百分比是"复位"按钮：数字等宽，缩放时才不左右跳 */
    .fp-zpct {
      min-width: 48px;
      min-height: 22px;
      padding: 0 8px;
      font-variant-numeric: tabular-nums;
    }

    .fp-zbtn:hover:not(:disabled),
    .fp-zpct:hover {
      color: var(--primary-text-color, #212121);
      background: color-mix(in srgb, var(--yd-surface) 90%, transparent);
      box-shadow: 0 1px 3px rgba(18, 24, 38, 0.14);
    }

    .fp-zbtn:disabled {
      opacity: 0.38;
      cursor: default;
    }

    /* 触屏：热区放大到接近 44px 的可点尺寸 */
    @media (pointer: coarse) {
      .fp-chip,
      .fp-seg button {
        min-height: 34px;
      }

      .fp-toggle {
        min-height: 34px;
      }

      .fp-zbtn {
        min-width: 38px;
        min-height: 34px;
      }

      .fp-zpct {
        min-width: 54px;
        min-height: 34px;
      }
    }

    /* 纯图标按钮（关闭 ×）：视觉 24px、热区 32px */
    .fp-iconbtn {
      appearance: none;
      display: inline-grid;
      place-items: center;
      flex: 0 0 auto;
      width: 32px;
      height: 32px;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: transparent;
      color: var(--secondary-text-color, #727272);
      cursor: pointer;
      transition: color 0.18s ease, background 0.18s ease;
    }

    .fp-iconbtn:hover {
      color: var(--primary-text-color, #212121);
      background: color-mix(in srgb, var(--yd-surface-muted) 70%, transparent);
    }

    .fp-zbtn:focus-visible,
    .fp-zpct:focus-visible,
    .fp-iconbtn:focus-visible,
    .fp-seg button:focus-visible,
    .fp-chip:focus-visible,
    .fp-toggle:focus-visible {
      outline: 2px solid var(--fp-accent);
      outline-offset: 1px;
    }
`;
