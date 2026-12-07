import { css } from "lit";

export const dashboardCardContentStyles = css`
  .hero-board,
  .entity-list,
  .status-board,
  .devices-board,
  .routine-board,
  .lights-board,
  .environment-board,
  .health-board,
  .media-board,
  .camera-board,
  .security-board,
  .presence-board,
  .ecosystem-board {
    display: grid;
    gap: 8px;
    min-height: 0;
    overflow: hidden;
  }

  /* 正文内部的各块只负责排自己，滚动统一交给 .card-body，避免套两层滚动。 */
  .card-body > .hero-board,
  .card-body > .entity-list,
  .card-body > .status-board,
  .card-body > .devices-board,
  .card-body > .routine-board,
  .card-body > .lights-board,
  .card-body > .environment-board,
  .card-body > .health-board,
  .card-body > .media-board,
  .card-body > .camera-board,
  .card-body > .camera-wall-grid,
  .card-body > .security-board,
  .card-body > .presence-board,
  .card-body > .ecosystem-board,
  .card-body > .comfort-board,
  .card-body > .ops-board,
  .card-body > .utility-board,
  .card-body > .health-ok,
  .card-body > .devices-clear,
  .card-body > .empty {
    min-height: 0;
  }

  .card-body > .health-ok,
  .card-body > .devices-clear,
  .card-body > .empty {
    align-self: stretch;
  }

  .hero-copy {
    display: grid;
    gap: 4px;
    padding: 16px;
    border-radius: 10px;
    color: var(--yd-text);
    background: var(--yd-surface-muted);
  }

  .hero-copy strong {
    font-size: 28px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    line-height: 1.1;
    overflow-wrap: anywhere;
  }

  .hero-copy span {
    color: var(--yd-text-muted);
    font-size: 14px;
    line-height: 20px;
  }

  /* 眉题比正文句子高一级：琥珀墨色 + 12/600（选择器带 .hero-copy 才能压过上面的通配 span）。 */
  .hero-copy .hero-kicker {
    color: var(--yd-accent-ink);
    font-size: 12px;
    font-weight: 600;
    line-height: 16px;
  }

  .section-label,
  .area-card-stats {
    color: var(--yd-text-muted);
    font-size: 12px;
    line-height: 16px;
  }

  .section-label {
    font-weight: 500;
  }

  .area-strip,
  .room-grid,
  .tile-grid,
  .quick-grid,
  .status-groups {
    display: grid;
    gap: 8px;
  }

  .area-strip {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }

  .room-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .tile-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .quick-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }

  .routine-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .environment-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .status-groups {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .compact-strip {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  /* 内层块统一 12px 内边距；实体行（56px 高、带状态圆）固定 8px，不随密度变。 */
  .area-card,
  .device-feature,
  .environment-zone,
  .health-hero,
  .health-group,
  .environment-stat,
  .media-row,
  .camera-thumb,
  .security-row,
  .presence-row,
  .presence-person,
  .status-group,
  .health-ok,
  .devices-clear {
    padding: 12px;
  }

  .routine-hero-action,
  .environment-primary {
    padding: 16px;
  }

  .area-pill {
    padding: 8px 12px;
  }

  .density-compact .area-card,
  .density-compact .device-feature,
  .density-compact .environment-zone,
  .density-compact .health-hero,
  .density-compact .health-group,
  .density-compact .routine-hero-action,
  .density-compact .environment-primary,
  .density-compact .environment-stat,
  .density-compact .media-row,
  .density-compact .camera-thumb,
  .density-compact .security-row,
  .density-compact .presence-row,
  .density-compact .presence-person,
  .density-compact .status-group,
  .density-compact .health-ok,
  .density-compact .devices-clear,
  .density-compact .area-pill {
    padding: 8px;
  }

  .variant-panel .area-card,
  .variant-panel .device-feature,
  .variant-panel .health-hero,
  .variant-panel .routine-hero-action,
  .variant-panel .environment-primary,
  .variant-panel .environment-stat,
  .variant-panel .camera-thumb,
  .variant-panel .presence-person,
  .variant-panel .status-group,
  .variant-panel .health-ok,
  .variant-panel .devices-clear {
    min-height: 84px;
    padding: 16px;
  }

  .status-group {
    display: grid;
    align-content: center;
    justify-items: start;
    gap: 4px;
    min-height: 82px;
  }

  .status-group ha-icon {
    color: var(--yd-accent-ink);
  }

  .status-group strong {
    color: var(--yd-text);
    font-size: 20px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    line-height: 1.1;
  }

  .status-group span {
    color: var(--yd-text-muted);
    font-size: 12px;
  }

  .area-card,
  .environment-stat {
    min-height: 70px;
  }

  .area-card {
    display: grid;
    align-content: space-between;
    gap: 8px;
    position: relative;
    overflow: hidden;
  }

  .area-card-link,
  .area-pill-link,
  .status-group-link {
    font: inherit;
    text-align: left;
  }

  .area-card.warning {
    background: color-mix(in srgb, var(--yd-warn) 10%, var(--yd-surface-muted));
  }

  .area-card-head {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
  }

  .area-card-head strong,
  .area-pill strong {
    color: var(--yd-text);
    font-size: 14px;
    font-weight: 500;
  }

  .area-card-head span {
    min-width: 24px;
    border-radius: 999px;
    padding: 0 8px;
    font-size: 12px;
    font-weight: 600;
    line-height: 20px;
    text-align: center;
    color: var(--yd-warn);
    background: color-mix(in srgb, var(--yd-warn) 14%, transparent);
  }

  .area-card-stats {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
  }

  .area-progress {
    height: 4px;
    overflow: hidden;
    border-radius: 999px;
    background: color-mix(in srgb, var(--yd-text) 12%, var(--yd-surface-muted));
  }

  .area-progress span {
    display: block;
    width: var(--area-progress, 0%);
    height: 100%;
    border-radius: inherit;
    background: var(--yd-accent);
  }

  .area-pill {
    display: grid;
    gap: 4px;
    min-width: 0;
  }

  .area-pill span,
  .area-card-stats span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .variant-compact .subtitle,
  .variant-compact .section-label {
    display: none;
  }

  .area-card-head strong,
  .area-pill strong,
  .area-pill span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .health-ok,
  .devices-clear {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    color: var(--yd-ok);
    font-size: 14px;
    background: color-mix(in srgb, var(--yd-ok) 12%, var(--yd-surface-muted));
  }

  .health-ok ha-icon,
  .devices-clear ha-icon {
    color: var(--yd-ok);
  }

  .entity-list.compact {
    gap: 4px;
  }

  /* ===== 灯光卡（overview）：头部房间摘要 / 在开行 / 全部灯光按房间折叠 ===== */
  .lights-board,
  .lights-zone {
    display: grid;
    gap: 8px;
    min-width: 0;
  }

  /* 房间摘要条：胶囊自动换行，窄卡也不会被压成一列。 */
  .lights-room-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .lights-room-strip .area-pill {
    flex: 1 1 calc(50% - 6px);
    min-width: 0;
  }

  .lights-on-row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
  }

  /* 每个房间一个可折叠块：有灯在开的房间默认展开，全关的收起。 */
  .lights-room {
    border-radius: 10px;
    background: var(--yd-surface-muted);
  }

  .lights-room-head {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    align-items: center;
    gap: 8px;
    min-height: 40px;
    padding: 6px 12px;
    color: var(--yd-text);
    font: inherit;
    cursor: pointer;
    list-style: none;
  }

  .lights-room-head::-webkit-details-marker {
    display: none;
  }

  .lights-room-head strong,
  .lights-room-head small {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .lights-room-head strong {
    font-size: 14px;
    font-weight: 500;
  }

  .lights-room-head small {
    color: var(--yd-text-muted);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }

  .lights-room-head ha-icon {
    width: 18px;
    height: 18px;
    color: var(--yd-text-muted);
    transition: transform 120ms ease;
  }

  .lights-room[open] > .lights-room-head ha-icon {
    transform: rotate(90deg);
  }

  .lights-room > .entity-list {
    padding: 0 8px 8px;
  }

  /* ===== 场景卡（overview）：五个分区各列各的 ===== */
  .routine-zones {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start;
  }

  .routine-zone {
    display: grid;
    gap: 6px;
    min-width: 0;
  }

  .routine-zone-head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 20px;
    color: var(--yd-accent-ink);
  }

  .routine-zone-head ha-icon {
    width: 16px;
    height: 16px;
  }

  .routine-zone-head .section-label {
    flex: 1;
  }

  .routine-zone-head small {
    color: var(--yd-text-muted);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }

  /* 分区里的行带读数和行尾动作，半宽（约 225px）放不下名字：卡片窄于 620px 时各分区独占一行 */
  @container (max-width: 620px) {
    .routine-zones {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  @container (max-width: 460px) {
    .tile-grid,
    .lights-on-row {
      grid-template-columns: minmax(0, 1fr);
    }
  }
`;
