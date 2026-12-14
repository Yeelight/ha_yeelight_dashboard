import { css } from "lit";

/**
 * 文字级令牌：拿主色 / 状态色当文字或细描边时用这一组；色块、图标底仍用 --yd-accent / --yd-accent-soft。
 *
 * 易来主题（根上带 --yl-accent）按浅 / 深色各给一组定值，浅色下正文 ≥ 4.5:1、大字和图形 ≥ 3:1；
 * 别的主题沿用向正文色混色的算法。浅 / 深色看的是卡面背景的实际亮度（见 scheme.ts），
 * 不看 HA 的 dark 开关：不带 modes 的静态主题，HA 是按系统偏好决定 color-scheme 的，和主题真实明暗无关。
 */
/** 基础令牌：全部从主题的 --yl-* 变量派生，Yeelight Light / Yeelight Dark 共用同一组公式。 */
export const dashboardColorTokens = css`
  :host {
    --yd-text: var(--yl-text, var(--primary-text-color, #212121));
    --yd-text-muted: var(--yl-muted, var(--secondary-text-color, #727272));
    --yd-accent: var(--yl-accent, var(--primary-color, #1976d2));
    --yd-accent-ink: color-mix(in srgb, var(--yd-accent) 60%, var(--yd-text));
    --yd-accent-soft: color-mix(in srgb, var(--yd-accent) 12%, transparent);
    --yd-on-accent: var(--text-primary-color, #17120b);
    --yd-ok: color-mix(in srgb, var(--yl-state-good-color, var(--success-color, #26a269)) 70%, var(--yd-text));
    --yd-warn: color-mix(in srgb, var(--yl-state-warn-color, var(--warning-color, #d78100)) 60%, var(--yd-text));
    --yd-danger: color-mix(in srgb, var(--yl-state-danger-color, var(--error-color, #d64545)) 70%, var(--yd-text));
    --yd-surface: var(--yl-surface, var(--ha-card-background, var(--card-background-color, #fff)));
    --yd-surface-muted: var(--yl-surface-soft, var(--secondary-background-color, #f4f0e9));
    --yd-surface-hover: color-mix(in srgb, var(--yd-text) 5%, var(--yd-surface-muted));
    --yd-border: var(--yl-border, var(--divider-color, rgba(0, 0, 0, 0.12)));
    --yd-shadow: var(--ha-card-box-shadow, 0 3px 16px rgba(0, 0, 0, 0.36));
    --yd-icon-unavailable: color-mix(in srgb, var(--yd-text-muted) 85%, var(--yd-surface-muted));
    --yd-radius-card: var(--ha-card-border-radius, 12px);
    --yd-radius-panel: 20px;
  }
`;

export const colorTextTokens = css`
  :host {
    --yd-primary-text: var(--yl-primary-text, var(--yd-accent-ink));
    --yd-good-text: var(--yd-ok);
    --yd-warn-text: var(--yd-warn);
    --yd-danger-text: var(--yd-danger);
    /* 选中态走 accent，亮灯态走琥珀暖色：两种状态各有各的色，不再共用一个淡琥珀。 */
    --yd-selected-color: var(--yd-accent);
    --yd-selected-ring: var(--yd-primary-text);
    --yd-lit-color: var(--yl-warm, var(--yd-accent));
    /* 焦点环、细描边：描边属于图形，最低 3:1，所以用主色的文字级，不用主色本身。 */
    --yd-ring: var(--yd-primary-text);
    --yd-edge: color-mix(in srgb, var(--yd-primary-text) 72%, transparent);
  }

  :host([data-brand="yeelight"]) {
    --yd-primary-text: var(--yl-primary-text, #ffc56d);
    --yd-warn-text: #ff9a5c;
    --yd-danger-text: #ff8e8e;
  }

  :host([data-brand="yeelight"][data-scheme="light"]) {
    --yd-primary-text: var(--yl-primary-text, #8f5800);
    --yd-good-text: #0b7340;
    --yd-warn-text: #a34d08;
    --yd-danger-text: #be3030;
  }
`;
