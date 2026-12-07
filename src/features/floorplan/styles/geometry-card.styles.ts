import { css, type CSSResultGroup } from "lit";

import { floorplanCanvasStyles } from "./geometry-canvas.styles";
import { floorplanDeviceSheetStyles } from "./geometry-device.styles";
import { floorplanEnvbarStyles } from "./geometry-envbar.styles";
import { floorplanToolbarStyles } from "./geometry-toolbar.styles";
import { floorplanSheetStyles } from "./geometry-sheet.styles";
import { floorplanViewbarStyles } from "./geometry-viewbar.styles";
import { floorplanWidgetStyles } from "./geometry-widget.styles";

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
      /* [plan] 是画布那一行，挂件层与它叠在同一行（见下面的挂件层规则）。
         视角控件 / 环境面板展开时各多占一行（否则会挤进画布行、被压成 22px 盖在画布上），
         行数用变量拼：四种展开组合共用这一张行表，窄屏那版也只改最后几行。 */
      grid-template-rows: auto auto var(--fp-bar-rows, ) [plan] minmax(0, 1fr) auto;
      &.has-viewbar,
      &.has-envbar {
        --fp-bar-rows: auto;
      }
      &.has-viewbar.has-envbar {
        --fp-bar-rows: auto auto;
      }
      /* 高度跟着内容走，但不超过一屏：上限由卡片按它在页面上的起点写进 --fp-card-max-h。
         没有它时上游整条链都是内容撑高，svg 按 viewBox 固有比例把卡顶到 1100px。 */
      height: auto;
      max-height: var(--fp-card-max-h, calc(100dvh - 72px));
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
      --fp-accent: var(--yd-accent, var(--primary-color, #1976d2));
      /* 主题里的 --yl-* 语义色（文字 / 次级文字 / 抬起面 / 柔和底 / 状态色）：
         户型图卡与挂件抽屉真正消费它们，主题换色时这里的浮层和条形一起跟着走；
         主题没定义时退回 HA 原生 token，再退回固定色。 */
      --fp-text: var(--yl-text, var(--primary-text-color, #212121));
      /* 平面图的墨色：自定义颜色的描边由锚色掺它得到（plan-appearance.ts），深浅主题各自跟着文字色走 */
      --fp-ink: var(--primary-text-color, #212121);
      --fp-text-muted: var(--yl-muted, var(--secondary-text-color, #727272));
      --fp-surface-raised: var(--yl-surface-elevated, var(--yd-surface));
      --fp-surface-soft: var(--yl-surface-soft, var(--yd-surface-muted));
      --fp-accent-soft: var(--yl-accent-soft, var(--yd-accent-soft));
      --fp-border: var(--yl-border, var(--yd-border));
      --fp-good: var(--yl-state-good-color, var(--success-color, #0f9d58));
      --fp-warn: var(--yl-state-warn-color, var(--warning-color, #f29900));
      --fp-danger: var(--yl-state-danger-color, var(--error-color, #db4437));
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
      /* 手势提示有一整句，单行省略会把"怎么操作"切掉：允许两行，再长才省略 */
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      overflow: hidden;
      white-space: normal;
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

    /* 画布和挂件层都显式放进 [plan] 那一格：只写挂件层的话，它先占了这一格，
       自动排版的画布会被挤到下一行（画布行变成 0 高，挂件层跟着塌成一条线）。 */
    .card.floorplan-geometry > .fp-viewport,
    yeelight-dashboard-floorplan-widget-layer {
      grid-row: plan;
      grid-column: 1;
    }

    /* 手机竖屏：挂件挪到画布下方独占一行，不再盖住户型图（挂件层自己会切成两列窄卡） */
    @container (max-width: 639px) {
      .card.floorplan-geometry {
        grid-template-rows: auto auto var(--fp-bar-rows, ) [plan] minmax(300px, 1fr) [widgets] auto auto;
        /* 手机上页面本来就上下滚：挂件排在画布下方后整卡比一屏高，不再按一屏封顶
           （封顶的话 1fr 的画布行会被挤成一条缝，户型图又没了） */
        max-height: none;
      }

      yeelight-dashboard-floorplan-widget-layer {
        grid-row: widgets;
      }
    }

    /* ---------- 小屏 ---------- */
    @container (max-width: 420px) {
      .fp-legend {
        display: none;
      }

      .fp-viewbar,
      .fp-envbar {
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
  floorplanEnvbarStyles,
  floorplanCanvasStyles,
  floorplanSheetStyles,
  floorplanDeviceSheetStyles,
  floorplanWidgetStyles
];
