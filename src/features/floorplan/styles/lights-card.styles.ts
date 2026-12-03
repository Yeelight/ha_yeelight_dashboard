import { css } from "lit";

/** L1 灯光平面卡（无户型文档时的降级视图）：按楼层/区域分组的开关清单。 */
export const floorplanLightsStyles = css`
    .card.floorplan {
      display: flex;
      flex-direction: column;
      gap: 12px;
      height: auto;
      min-height: 0;
      overflow: visible;
    }

    .eyebrow {
      font-size: 15px;
      font-weight: 600;
      letter-spacing: 0.2px;
      color: var(--primary-text-color, #212121);
    }

    .hint {
      margin-top: 4px;
      font-size: 13px;
      line-height: 1.5;
      color: var(--secondary-text-color, #5f6368);
    }

    .floor-group {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .floor-name {
      font-size: 13px;
      font-weight: 600;
      color: var(--secondary-text-color, #5f6368);
    }

    .area-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
      gap: 8px;
    }

    .area-block {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 12px;
      border: 1px solid var(--divider-color, #e0e0e0);
      border-radius: 12px;
      cursor: pointer;
      background: transparent;
      text-align: left;
      font: inherit;
    }

    .area-block:focus-visible {
      outline: 2px solid var(--primary-color, #03a9f4);
      outline-offset: 1px;
    }

    .area-name {
      font-size: 14px;
      font-weight: 600;
      color: var(--primary-text-color, #212121);
    }

    .area-count {
      font-size: 12px;
      color: var(--secondary-text-color, #5f6368);
    }

    .brightness-track {
      display: block;
      width: 100%;
      height: 4px;
      border-radius: 2px;
      overflow: hidden;
      background: var(--divider-color, #e0e0e0);
    }

    .brightness-fill {
      display: block;
      height: 100%;
      border-radius: 2px;
      background: var(--primary-color, #03a9f4);
      transition: width 0.3s ease;
    }

    .light-dots {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }

    .dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--divider-color, #e0e0e0);
    }

    .dot.on {
      background: var(--primary-color, #03a9f4);
    }

    .empty {
      font-size: 13px;
      color: var(--secondary-text-color, #5f6368);
    }
`;
