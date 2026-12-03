import { css } from "lit";

/**
 * 户型图卡工具条：平面/立体切换、楼层胶囊、视角展开按钮。
 */
export const floorplanToolbarStyles = css`
    /* ---------- 工具条 ---------- */
    .fp-toolbar {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
      min-width: 0;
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
`;
