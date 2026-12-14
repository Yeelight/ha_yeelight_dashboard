import { css } from "lit";

/** 电工 / 能耗 / 基础设施：读数在前，洞察在后。 */
export const dashboardCardOperationsStyles = css`
  .ops-feature {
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

  .energy-feature,
  .infrastructure-feature {
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    min-height: 98px;
  }

  .ops-main {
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

  .ops-icon {
    display: grid;
    place-items: center;
    flex: none;
    width: 52px;
    height: 52px;
    border-radius: 10px;
    color: var(--yd-accent-ink);
    background: var(--yd-accent-soft);
  }

  .ops-icon ha-icon {
    color: var(--yd-accent-ink);
  }

  .ops-copy {
    display: grid;
    gap: 4px;
    min-width: 0;
  }

  .ops-copy small {
    color: var(--yd-accent-ink);
    font-size: 12px;
    font-weight: 600;
  }

  .ops-copy strong {
    color: var(--yd-text);
    font-size: 16px;
    font-weight: 600;
    line-height: 1.25;
  }

  .ops-copy span {
    color: var(--yd-text-muted);
    font-size: 14px;
    line-height: 20px;
  }

  .ops-copy strong,
  .ops-copy span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ops-action {
    align-self: center;
    white-space: nowrap;
  }

  .ops-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .ops-insights {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }

  .ops-insights span,
  .ops-insight-link {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    grid-template-areas:
      "icon value"
      "icon label";
    align-items: center;
    gap: 4px 12px;
    min-width: 0;
    min-height: 62px;
    padding: 12px;
    color: inherit;
    font: inherit;
    text-align: left;
  }

  .ops-insights ha-icon {
    grid-area: icon;
    color: var(--yd-accent-ink);
  }

  .ops-insights strong {
    grid-area: value;
    color: var(--yd-text);
    font-size: 16px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    line-height: 1.1;
  }

  .ops-insights small {
    grid-area: label;
    color: var(--yd-text-muted);
    font-size: 12px;
  }

  .ops-insights strong,
  .ops-insights small {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ops-insights .ok ha-icon {
    color: var(--yd-ok);
  }

  .ops-insights .warn ha-icon {
    color: var(--yd-warn);
  }

  .ops-reading {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    grid-template-areas:
      "icon value"
      "icon label";
    align-items: center;
    gap: 4px 12px;
    width: 100%;
    min-width: 0;
    min-height: 62px;
    padding: 12px;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .ops-reading ha-icon {
    grid-area: icon;
    color: var(--yd-accent-ink);
  }

  .ops-reading strong {
    grid-area: value;
    color: var(--yd-text);
    font-size: 16px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    line-height: 1.1;
  }

  .ops-reading span {
    grid-area: label;
    color: var(--yd-text-muted);
    font-size: 12px;
    line-height: 16px;
  }

  .ops-reading strong,
  .ops-reading span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ops-reading.muted ha-icon {
    color: var(--yd-icon-unavailable);
  }

  @container (max-width: 420px) {
    .ops-feature {
      grid-template-columns: minmax(0, 1fr);
    }

    .ops-action {
      width: 100%;
    }

    .ops-grid {
      grid-template-columns: minmax(0, 1fr);
    }

    .ops-insights {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
`;
