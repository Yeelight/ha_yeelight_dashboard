import { css } from "lit";

/**
 * 跨板的强调与细节：图标着色、次级文字、圆角收边。
 *
 * 早期叫 product-polish（"打磨"是过程词，不是职责），
 * 实际承担的是「让各板细节语气一致」这件事，改名 accents 更说明它是什么。
 * 强调色只有琥珀一个来源（--yd-accent-ink / --yd-accent-soft）；ok / warn 用语义色。
 */
export const dashboardCardAccentStyles = css`
  .device-feature ha-icon,
  .device-lane ha-icon,
  .routine-type-chips ha-icon,
  .environment-zone ha-icon,
  .media-context ha-icon,
  .security-groups ha-icon,
  .presence-summary ha-icon,
  .health-hero ha-icon,
  .health-group ha-icon {
    color: var(--yd-accent-ink);
  }

  .device-feature small {
    color: var(--yd-accent-ink);
    font-size: 12px;
    font-weight: 600;
  }

  .device-feature strong {
    color: var(--yd-text);
    font-size: 16px;
    font-weight: 600;
    line-height: 1.25;
  }

  .device-feature em {
    color: var(--yd-text-muted);
    font-size: 14px;
    font-style: normal;
  }

  .device-feature {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: stretch;
    gap: 12px;
    min-height: 96px;
  }

  .device-feature.muted ha-icon {
    color: var(--yd-icon-unavailable);
  }

  .device-feature-main {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    min-width: 0;
    border: 0;
    padding: 0;
    color: inherit;
    background: transparent;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .device-feature-main > ha-icon {
    color: var(--yd-accent-ink);
  }

  .device-feature-main > span {
    display: grid;
    gap: 4px;
    min-width: 0;
  }

  .device-feature-action {
    align-self: center;
    white-space: nowrap;
  }

  .device-lanes,
  .environment-zones,
  .health-groups {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }

  .environment-zones,
  .health-groups {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }

  /* 类型小计是入口不是数据块：做成一行胶囊，不和下面的场景抢高度。 */
  .routine-type-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .routine-type-chips button,
  .routine-type-chips span {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    padding: 8px 16px;
    border: 0;
    border-radius: 999px;
    color: var(--yd-text);
    background: var(--yd-surface-muted);
    font: inherit;
    text-align: left;
  }

  .routine-type-chips button {
    cursor: pointer;
  }

  .routine-type-chips button:hover {
    background: var(--yd-surface-hover);
  }

  .device-lane,
  .environment-zones button,
  .environment-zone,
  .health-group {
    display: grid;
    align-content: center;
    justify-items: start;
    gap: 4px;
    min-width: 0;
    min-height: 72px;
  }

  .routine-type-chips strong,
  .device-lane strong,
  .environment-zones button strong,
  .environment-zone strong,
  .health-group strong {
    color: var(--yd-text);
    font-size: 20px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    line-height: 1.1;
  }

  .routine-type-chips strong {
    font-size: 16px;
  }

  .routine-type-chips small,
  .device-lane span,
  .environment-zones button span,
  .environment-zone span,
  .health-group small,
  .health-group em {
    min-width: 0;
    overflow: hidden;
    color: var(--yd-text-muted);
    font-size: 12px;
    font-style: normal;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .routine-type-chips button:hover {
    background: var(--yd-surface-hover);
  }

  .routine-type-chips button strong {
    font-size: 16px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .routine-type-chips button small {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .device-lane.hot ha-icon {
    color: var(--yd-accent-ink);
  }

  .device-lane.ok ha-icon,
  .health-hero.ok ha-icon,
  .health-group.ok ha-icon {
    color: var(--yd-ok);
  }

  .device-lane.warn ha-icon,
  .health-hero.warn ha-icon,
  .health-group.warn ha-icon {
    color: var(--yd-warn);
  }

  .routine-feature-main ha-icon {
    color: var(--yd-accent-ink);
  }

  .routine-feature-main span {
    color: var(--yd-accent-ink);
    font-size: 12px;
    font-weight: 600;
  }

  .routine-disabled ha-icon {
    color: var(--yd-icon-unavailable);
  }

  .environment-zones button {
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background 120ms ease;
  }

  .environment-zones button:hover {
    background: var(--yd-surface-hover);
  }

  /* 选中态走 accent：浅琥珀底 + 一圈选中环（环和卡面 ≥ 3:1，一眼看得出选的是哪个）。 */
  .routine-type-chips button.active,
  .environment-zones button.active,
  .environment-zone.active {
    color: var(--yd-primary-text);
    background: var(--yd-accent-soft);
    box-shadow: inset 0 0 0 1.5px var(--yd-selected-ring);
  }

  .routine-type-chips button.active strong {
    color: var(--yd-primary-text);
  }

  .device-feature strong,
  .device-feature small,
  .device-feature em,
  .health-hero strong,
  .health-hero small {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .health-hero {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    min-height: 84px;
  }

  .health-hero span {
    display: grid;
    gap: 4px;
    min-width: 0;
  }

  .health-hero strong {
    color: var(--yd-text);
    font-size: 16px;
    font-weight: 600;
    line-height: 1.25;
  }

  .health-hero small {
    color: var(--yd-text-muted);
    font-size: 14px;
  }

  .health-group {
    min-height: 84px;
  }

  .media-context,
  .security-groups,
  .presence-summary {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }

  .media-context span,
  .security-groups span,
  .presence-summary span {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    grid-template-areas:
      "icon value"
      "icon label";
    align-items: center;
    gap: 4px 12px;
    min-width: 0;
    min-height: 60px;
    padding: 12px;
    border-radius: 10px;
    background: var(--yd-surface-muted);
  }

  .media-context ha-icon,
  .security-groups ha-icon,
  .presence-summary ha-icon {
    grid-area: icon;
    color: var(--yd-accent-ink);
  }

  .media-context strong,
  .security-groups strong,
  .presence-summary strong {
    grid-area: value;
    color: var(--yd-text);
    font-size: 16px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    line-height: 1.1;
  }

  .media-context small,
  .security-groups small,
  .presence-summary small {
    grid-area: label;
    min-width: 0;
    overflow: hidden;
    color: var(--yd-text-muted);
    font-size: 12px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .security-groups .warn ha-icon,
  .presence-summary .warn ha-icon {
    color: var(--yd-warn);
  }

  .security-groups .ok ha-icon,
  .presence-summary .ok ha-icon {
    color: var(--yd-ok);
  }

  .media-art {
    overflow: hidden;
  }

  .media-art img,
  .camera-preview img,
  .camera-thumb-frame img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .media-art.has-image {
    background: #000;
  }

  .camera-preview {
    position: relative;
    overflow: hidden;
  }

  .camera-preview img {
    position: absolute;
    inset: 0;
  }

  .camera-preview > ha-icon {
    z-index: 1;
  }

  .camera-preview > span {
    position: absolute;
    left: 12px;
    right: 12px;
    bottom: 12px;
    display: inline-grid;
    grid-auto-flow: column;
    justify-content: start;
    align-items: center;
    gap: 4px;
    max-width: calc(100% - 24px);
    padding: 4px 8px;
    border-radius: 999px;
    color: white;
    background: color-mix(in srgb, black 52%, transparent);
    font-size: 12px;
    line-height: 16px;
  }

  .camera-preview > span ha-icon {
    width: 14px;
    height: 14px;
    color: currentColor;
  }

  .camera-thumb-frame {
    position: relative;
    display: block;
    width: 100%;
    min-height: 58px;
    overflow: hidden;
    border-radius: 10px;
    background: color-mix(in srgb, var(--yd-text) 8%, var(--yd-surface-muted));
  }

  .camera-thumb-frame ha-icon {
    position: absolute;
    left: 8px;
    bottom: 8px;
    width: 18px;
    height: 18px;
    padding: 4px;
    border-radius: 999px;
    color: white;
    background: color-mix(in srgb, black 48%, transparent);
  }

  @container (max-width: 420px) {
    .device-lanes,
    .environment-zones,
    .media-context,
    .security-groups,
    .presence-summary,
    .health-groups {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .device-feature {
      grid-template-columns: minmax(0, 1fr);
    }
  }
`;
