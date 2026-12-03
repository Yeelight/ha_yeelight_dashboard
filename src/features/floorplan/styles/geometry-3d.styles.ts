import { css } from "lit";

/**
 * 户型图卡 3D 轴测视图的视觉。
 *
 * 与 2D 共用 --fp-* 变量（定义在 geometry-card.styles.ts），
 * 但明暗逻辑独立：面朝观察者的墙用实画、背对的用虚线淡画，
 * 让俯视时不会因为墙挡住地面而看不出布局。
 */
export const floorplan3dStyles = css`

    /* ============================================================
       3D 轴测
       ============================================================ */
    .fp3-face {
      stroke-linejoin: round;
      stroke-linecap: round;
      vector-effect: non-scaling-stroke;
    }

    /* 地面：与 2D 同一块地板色，亮灯只提极轻的暖，避免俯视时整片橙黄。 */
    /* ------------------------------------------------------------
       明度阶梯（从亮到暗）：地面 > 顶面 > 近墙 > 远墙 > 侧面 > 空间底。
       全部用实色、不叠透明度 —— 轴测图里所有面共面，
       透明度会跟画布底色互相稀释，最后糊成一片白。
       ------------------------------------------------------------ */
    /* 地板带一点暖调（像木地板），墙面保持近白 ——
       两者都是白的时候，俯视角度下地板和墙就分不开了。 */
    .fp3-face.ground {
      fill: color-mix(in srgb, var(--yl-warm, #f6a400) 4%, color-mix(in srgb, var(--yd-surface) 45%, white));
      stroke: color-mix(in srgb, var(--primary-text-color, #212121) 30%, transparent);
      stroke-width: 1px;
    }

    .fp3-face.ground.lit {
      fill: color-mix(in srgb, var(--fp-lit) 10%, color-mix(in srgb, var(--yd-surface) 45%, white));
    }

    /* 3D 的面一律用**不透明基色**（--primary-text-color / --yd-surface / 地板白）。
       不能用 --fp-wall / --fp-line —— 它们本身含 transparent，
       混出来的面永远是半透明，压在画布上分不出档次。 */
    .fp3-face.wall {
      fill: color-mix(in srgb, var(--primary-text-color, #212121) 9%, var(--yd-surface));
      stroke: color-mix(in srgb, var(--primary-text-color, #212121) 32%, transparent);
      stroke-width: 1px;
    }

    /* 远墙（可视内表面）比近墙实一档，读作"房间的内墙" */
    .fp3-face.wall.shade-far {
      fill: color-mix(in srgb, var(--primary-text-color, #212121) 15%, var(--yd-surface));
    }

    /* 近墙挡住视线：只留虚线轮廓，几乎不填色 ——
       留着白面会在地板前方糊一大块，把刚剖开的空间又堵回去。 */
    .fp3-face.wall.shade-near {
      fill: color-mix(in srgb, var(--primary-text-color, #212121) 3%, var(--yd-surface));
      fill-opacity: 0.32;
      stroke: color-mix(in srgb, var(--primary-text-color, #212121) 30%, transparent);
      stroke-dasharray: 5px 3px;
    }

    .fp3-face.side {
      fill: color-mix(in srgb, var(--primary-text-color, #212121) 22%, var(--yd-surface));
      stroke: color-mix(in srgb, var(--primary-text-color, #212121) 30%, transparent);
      stroke-width: 1px;
    }

    .fp3-face.top {
      fill: color-mix(in srgb, var(--primary-text-color, #212121) 6%, var(--yd-surface));
      stroke: color-mix(in srgb, var(--primary-text-color, #212121) 22%, transparent);
      stroke-width: 1px;
    }

    .fp3-door line {
      stroke: color-mix(in srgb, var(--primary-text-color, #212121) 55%, transparent);
      stroke-width: 1.2px;
      stroke-linecap: round;
    }

    /* 窗：3D 里不用饱和蓝（会像一条荧光带穿墙），改成墙面亮一度的细线。 */
    .fp3-window line {
      stroke: color-mix(in srgb, var(--yd-surface) 78%, var(--fp-wall));
      stroke-width: 2px;
      stroke-linecap: butt;
    }

    /* 字号由 plan-3d 内联给出（按画布宽度换算），这里只做兜底 */
    .fp3-label {
      fill: var(--primary-text-color, #212121);
      font-size: 13px;
      vector-effect: non-scaling-stroke;
      font-weight: 600;
      text-anchor: middle;
      dominant-baseline: middle;
      pointer-events: none;
      paint-order: stroke;
      stroke: color-mix(in srgb, var(--yd-surface) 88%, transparent);
      stroke-width: 3.5px;
      stroke-linejoin: round;
    }

    .fp3-label.lit {
      fill: color-mix(in srgb, var(--fp-lit) 82%, var(--primary-text-color, #212121));
    }
`;
