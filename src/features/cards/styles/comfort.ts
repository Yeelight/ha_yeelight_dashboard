import { css } from "lit";

/** 温湿度 / 空气 / 水质：读数优先，动作靠右。 */
export const dashboardCardComfortStyles = css`
  .comfort-feature {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: stretch;
    gap: 8px;
    width: 100%;
    padding: 12px;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .climate-feature,
  .water-feature {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 112px;
  }

  .comfort-main {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    min-width: 0;
    min-height: 100%;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
    appearance: none;
  }

  .comfort-gauge {
    display: grid;
    place-items: center;
    align-content: center;
    gap: 4px;
    flex: none;
    width: 82px;
    min-height: 74px;
    padding: 8px;
    border-radius: 10px;
    color: var(--yd-accent-ink);
    background: var(--yd-accent-soft);
    font-variant-numeric: tabular-nums;
  }

  .comfort-gauge ha-icon {
    color: var(--yd-accent-ink);
  }

  .comfort-gauge strong {
    max-width: 74px;
    color: var(--yd-text);
    font-size: 16px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    line-height: 1.1;
  }

  .comfort-copy {
    display: grid;
    gap: 4px;
    min-width: 0;
  }

  .comfort-copy small {
    color: var(--yd-accent-ink);
    font-size: 12px;
    font-weight: 600;
  }

  .comfort-copy strong {
    color: var(--yd-text);
    font-size: 16px;
    font-weight: 600;
    line-height: 1.25;
  }

  .comfort-copy > span {
    color: var(--yd-text-muted);
    font-size: 14px;
    line-height: 20px;
  }

  .comfort-action {
    align-self: center;
    white-space: nowrap;
  }

  .comfort-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .comfort-reading {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    grid-template-areas:
      "icon value"
      "icon label";
    align-items: center;
    gap: 4px 12px;
    width: 100%;
    min-width: 0;
    min-height: 66px;
    padding: 12px;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .comfort-reading ha-icon {
    grid-area: icon;
    color: var(--yd-accent-ink);
  }

  .comfort-reading strong {
    grid-area: value;
    color: var(--yd-text);
    font-size: 16px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    line-height: 1.1;
  }

  .comfort-reading.is-state strong {
    font-size: 13px;
    font-weight: 500;
    color: var(--yd-text-muted);
  }

  .comfort-reading span {
    grid-area: label;
    color: var(--yd-text-muted);
    font-size: 12px;
    line-height: 16px;
  }

  .comfort-reading strong,
  .comfort-reading span,
  .comfort-copy strong,
  .comfort-copy > span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .comfort-reading.muted ha-icon {
    color: var(--yd-icon-unavailable);
  }

  @container (max-width: 420px) {
    .comfort-feature {
      grid-template-columns: minmax(0, 1fr);
    }

    .comfort-action {
      width: 100%;
    }

    .comfort-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
`;
