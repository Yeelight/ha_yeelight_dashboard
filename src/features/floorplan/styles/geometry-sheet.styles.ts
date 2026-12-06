import { css } from "lit";

/**
 * 户型图卡里叠在画布上的三样东西：房间清单、轻提示、缩放提示角标。
 * 三者都绝对定位在 .fp-viewport 内（视口 overflow: hidden，不会溢出卡外），
 * 颜色全部取 HA 主题变量，亮/暗主题自动成立。
 */
export const floorplanSheetStyles = css`
    /* ---------- 轻提示 ---------- */
    .fp-tip {
      position: absolute;
      z-index: 4;
      left: 50%;
      bottom: 14px;
      display: flex;
      align-items: center;
      gap: 10px;
      max-width: calc(100% - 24px);
      padding: 8px 6px 8px 14px;
      border-radius: 999px;
      /* 文字色当底色、卡底色当文字色：亮暗主题下都自然反相 */
      background: color-mix(in srgb, var(--primary-text-color, #212121) 90%, transparent);
      color: var(--card-background-color, #ffffff);
      font-size: 12.5px;
      transform: translateX(-50%);
      box-shadow: 0 8px 24px rgba(18, 24, 38, 0.28);
      animation: fp-tip-in 0.18s ease-out;
    }

    @keyframes fp-tip-in {
      from {
        opacity: 0;
        transform: translate(-50%, 6px);
      }
      to {
        opacity: 1;
        transform: translateX(-50%);
      }
    }

    .fp-tip > span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .fp-tip-action {
      appearance: none;
      flex: 0 0 auto;
      padding: 5px 10px;
      border: 0;
      border-radius: 999px;
      background: transparent;
      color: var(--fp-lit, #f6a400);
      font: inherit;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.15s ease;
    }

    .fp-tip-action:hover {
      background: color-mix(in srgb, var(--fp-lit, #f6a400) 16%, transparent);
    }

    .fp-tip .fp-iconbtn {
      color: inherit;
    }

    .fp-tip .fp-iconbtn:hover {
      color: inherit;
      background: color-mix(in srgb, var(--card-background-color, #fff) 14%, transparent);
    }

    /* ---------- 缩放提示角标 ---------- */
    .fp-zoom-pill {
      position: absolute;
      z-index: 2;
      /* 底部居中：左下、右下两个角留给看板挂件 */
      left: 50%;
      bottom: 12px;
      padding: 5px 10px;
      border-radius: 999px;
      white-space: nowrap;
      transform: translateX(-50%);
      border: 1px solid var(--yd-border);
      background: color-mix(in srgb, var(--card-background-color, #fff) 72%, transparent);
      color: var(--secondary-text-color, #727272);
      font-size: 11.5px;
      backdrop-filter: blur(6px);
      pointer-events: none;
      animation: fp-pill-in 0.3s ease-out;
    }

    @keyframes fp-pill-in {
      from {
        opacity: 0;
      }
      to {
        opacity: 1;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .fp-tip,
      .fp-zoom-pill {
        animation: none;
      }
    }
`;
