import { css, type CSSResultGroup } from "lit";

import { floorplanCanvasStyles } from "./geometry-canvas.styles";
import { floorplanToolbarStyles } from "./geometry-toolbar.styles";
import { floorplanViewbarStyles } from "./geometry-viewbar.styles";

/**
 * 户型图卡（2D 平面 / 3D 轴测）的外框：卡壳四行栅格、标题与图例、小屏收敛。
 * 工具条、视角控件、画布图层各自成文件，本文件只负责「框」与汇总顺序。
 */
const floorplanShellStyles = css`
    /* ============================================================
       户型图卡（2D 平面 / 3D 轴测）—— Yeelight 卡片体系内的产品级视觉
       结构与其它卡一致：.card 四行栅格 = 标题 / 工具条 / 画布 / 说明
       ============================================================ */
    .card.floorplan-geometry {
      grid-template-rows: auto auto minmax(0, 1fr) auto;
      gap: 12px;
      padding: 15px;
      /* 三层明度关系：画布最深（承托纸面）→ 房间地面最亮（主体）→ 家具居中。
         与 white/black 混合而不是和 muted-surface 混合 —— 后两者在亮色主题下
         几乎同色，混出来的画布和房间一样白，整张图会"浮"在空白里没有层次；
         与黑白混能保证亮/暗两种主题下明度差都成立。 */
      --fp-room: color-mix(in srgb, var(--yd-surface) 88%, white);
      --fp-canvas: color-mix(in srgb, var(--yd-surface) 94%, black);
      --fp-wall: color-mix(in srgb, var(--primary-text-color, #212121) 72%, transparent);
      --fp-line: color-mix(in srgb, var(--secondary-text-color, #727272) 82%, transparent);
      --fp-fill: color-mix(in srgb, var(--yd-surface) 72%, var(--fp-line));
      /* 3D 需要一层比地面更深的空间底，否则墙、地、背景三白糊成一片。 */
      --fp-stage: color-mix(in srgb, var(--primary-text-color, #212121) 10%, var(--yd-surface-muted));
      --fp-lit: var(--yl-warm, #f6a400);
      /* 墙的实色：带厚度的墙是实体块，不能用带 transparent 的 --fp-wall 填充，
         否则墙会和背后的网格、地面互相透出来。 */
      --fp-wall-solid: color-mix(in srgb, var(--primary-text-color, #212121) 34%, var(--yd-surface));
      --fp-lit-soft: color-mix(in srgb, var(--fp-lit) 26%, transparent);
      --fp-accent: var(--yd-accent);
    }

    .fp-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      min-width: 0;
    }

    .fp-titles {
      display: grid;
      gap: 3px;
      min-width: 0;
    }

    .fp-title {
      font-size: 16px;
      font-weight: 700;
      line-height: 1.2;
      color: var(--primary-text-color, #212121);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .fp-subtitle {
      font-size: 12.5px;
      line-height: 1.45;
      color: var(--secondary-text-color, #727272);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .fp-legend {
      display: flex;
      align-items: center;
      gap: 10px;
      flex: 0 0 auto;
      font-size: 11.5px;
      color: var(--secondary-text-color, #727272);
    }

    .fp-legend i {
      display: inline-block;
      width: 9px;
      height: 9px;
      margin-right: 4px;
      border-radius: 50%;
      vertical-align: -1px;
      background: color-mix(in srgb, var(--divider-color, #e0e0e0) 88%, transparent);
    }

    .fp-legend i.on {
      background: var(--fp-lit);
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--fp-lit) 18%, transparent);
    }

    /* ---------- 小屏 ---------- */
    @container (max-width: 420px) {
      .fp-legend {
        display: none;
      }

      .fp-viewbar {
        grid-template-columns: minmax(0, 1fr);
      }

      .fp-title {
        font-size: 15px;
      }
    }
`;

export const floorplanGeometryStyles: CSSResultGroup = [
  floorplanShellStyles,
  floorplanToolbarStyles,
  floorplanViewbarStyles,
  floorplanCanvasStyles
];
