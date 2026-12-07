import { css } from "lit";

/**
 * 户型图卡的「环境」面板（仅 3D 展开）：自然光来源、时间 / 太阳 / 强度滑杆、天气与天空 chips、保存。
 * 外框、滑杆与 chips 直接复用视角控件（.fp-viewbar / .fp-slider / .fp-chip）的视觉语言，
 * 本文件只补面板自己的排布：标签在左、控件在右的行，以及收尾的动作行。
 */
export const floorplanEnvbarStyles = css`
    /* ---------- 环境面板 ---------- */
    .fp-envbar {
      display: grid;
      /* 列最小宽度按「来源」那一行（标签 + 两个分段按钮）定，再窄就该换行了 */
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 10px 16px;
      align-items: center;
      padding: 10px 12px;
      border-radius: 12px;
      background: color-mix(in srgb, var(--yd-surface-muted) 58%, transparent);
      border: 1px solid var(--yd-border);
    }

    .fp-envbar-row {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      align-items: center;
      gap: 8px;
      min-width: 0;
    }

    .fp-envbar-label {
      font-size: 11.5px;
      font-weight: 600;
      color: var(--secondary-text-color, #727272);
      white-space: nowrap;
    }

    .fp-envbar-actions {
      grid-column: 1 / -1;
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }

    .fp-envbar-hint {
      grid-column: 1 / -1;
      margin: 0;
      font-size: 11.5px;
      color: var(--secondary-text-color, #727272);
    }

    .fp-envbar .fp-chip:disabled {
      opacity: 0.45;
      cursor: default;
    }

    /* 夜里太阳在地平线下，高度 / 方位滑杆不起作用：整条（标签 + 读数一起）压暗，不让人白拖 */
    .fp-envbar .fp-slider:has(input:disabled) {
      opacity: 0.45;
    }

    .fp-envbar .fp-slider input:disabled {
      cursor: default;
    }

    /* 非管理员：保存按钮换成一句说明，靠左站，右边仍是「恢复跟随 HA」 */
    .fp-envbar-actions .fp-envbar-hint {
      margin-right: auto;
      align-self: center;
    }

    /* 「保存」是这排的主操作：主色描边，与旁边纯选择的 chips 区分开 */
    .fp-envbar .fp-envbar-save:not(:disabled) {
      color: var(--fp-accent);
      border-color: color-mix(in srgb, var(--fp-accent) 52%, transparent);
      background: color-mix(in srgb, var(--fp-accent) 10%, transparent);
    }
`;
