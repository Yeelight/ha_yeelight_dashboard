import { css } from "lit";

/**
 * 户型图卡的画布容器与 2D 图层：地面、墙线、门洞与门扇、双线窗、家具、房间标签、点击热区。
 * 所有长度都带 px —— SVG 用户单位下无单位的 CSS 长度会被整条声明丢弃。
 */
export const floorplanCanvasStyles = css`
    /* ---------- 画布 ---------- */
    .fp-viewport {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      min-width: 0;
      min-height: 0;
      border-radius: 14px;
      background:
        radial-gradient(120% 90% at 50% 0%, color-mix(in srgb, var(--yd-accent) 4%, transparent), transparent 62%),
        var(--fp-canvas);
      border: 1px solid var(--yd-border);
      overflow: hidden;
    }

    /* 3D 换成更深的空间底：体块只有压在一层暗底上才立得起来。 */
    /* 3D 模式没有 SVG 撑高度：canvas 是替换元素，父容器不给尺寸就塌成 0 高。
       用 aspect-ratio 让它随宽度自适应，并给一个下限防止窄屏时太扁。 */
    .fp-viewport.is-3d {
      aspect-ratio: 16 / 9;
      min-height: 320px;
      background:
        radial-gradient(120% 90% at 50% 10%, color-mix(in srgb, var(--yd-surface) 26%, transparent), transparent 65%),
        var(--fp-stage);
    }

    /* three.js 画布：铺满视口，接收拖拽旋转 */
    .fp-canvas3d {
      display: block;
      width: 100%;
      height: 100%;
      cursor: grab;
      touch-action: none;
    }

    .fp-canvas3d:active {
      cursor: grabbing;
    }

    .fp-svg {
      display: block;
      width: 100%;
      height: 100%;
      max-height: 100%;
      overflow: visible;
      transition: opacity 0.2s ease;
    }

    .fp-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      font-size: 11.5px;
      color: var(--secondary-text-color, #727272);
      min-width: 0;
    }

    .fp-foot span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .fp-empty {
      display: grid;
      place-items: center;
      gap: 6px;
      padding: 28px 16px;
      text-align: center;
      font-size: 13px;
      color: var(--secondary-text-color, #727272);
      border-radius: 14px;
      border: 1px dashed color-mix(in srgb, var(--yd-border) 90%, transparent);
      background: color-mix(in srgb, var(--yd-surface-muted) 40%, transparent);
    }

    /* ============================================================
       2D 户型
       ============================================================ */
    .fp-room {
      fill: var(--fp-room);
      stroke: none;
      transition: fill 0.25s ease;
    }

    /* 亮灯不改房间填充：改了就与门窗洞口的颜色对不上（洞口用的是 --fp-room），
       墙被挖开的地方会比地面更白，看着像贴了张白纸。
       亮灯完全由房间中心的光晕 + 灯数文字表达，地面保持中性，
       观感也更稳——白天不开灯与开了灯的房间，墙线和家具的对比度一致。 */

    /* 房间地面自带一层极淡的下投影：画布被压深之后，
       光靠墙线还是会让地面像贴在纸上，投影把主体托起来。 */
    .fp-room {
      filter: drop-shadow(0 1px 3px rgba(18, 24, 38, 0.045));
    }

    /* 户外区域：石材/防腐木的冷灰底 + 虚线轮廓。
       色相往绿灰偏一点而不是纯灰，否则和"没填充的空白"分不开。 */
    .fp-railing {
      stroke: color-mix(in srgb, var(--fp-wall-solid) 85%, #5b6470);
      stroke-width: var(--fp-w-mid);
      stroke-linecap: square;
    }

    .fp-room.outdoor {
      fill: color-mix(in srgb, var(--fp-canvas) 78%, #8fa58a);
      stroke: color-mix(in srgb, var(--fp-wall-solid) 70%, transparent);
      stroke-width: var(--fp-w-thin);
      stroke-dasharray: calc(var(--fp-w-thin) * 3) calc(var(--fp-w-thin) * 2.5);
    }

    .fp-room-wash {
      pointer-events: none;
      fill: var(--fp-lit);
      opacity: 0;
      transition: opacity 0.3s ease;
    }

    .fp-room-wash.lit {
      opacity: 0.05;
    }

    /* fill 由渲染层用 attribute 动态指定渐变 id（同页多卡不能共用固定 id），
       这里绝不能声明 fill，否则 CSS 压过 attribute 会把光晕画成实心块。 */
    /* 房间中心的柔光团：fill 由渲染层按实例 id 指定，此处不声明 fill。 */
    .fp-room-glow {
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.35s ease;
    }

    .fp-room-glow.lit {
      opacity: 1;
    }

    /* 墙按真实厚度画成矩形带（不是双层描边）。
       描边在转角处会留缺口、相邻墙交叠还会叠色；矩形填充转角是实心的。 */
    .fp-walls {
      fill: var(--fp-wall-solid);
      stroke: color-mix(in srgb, var(--primary-text-color, #212121) 22%, var(--fp-wall-solid));
      pointer-events: none;
    }

    /* 细描边给出墙的截面边缘。没有它，浅色墙在浅色地面上就是模糊一片；
       有了它，墙的厚度与走向才读得出来。 */
    .fp-wall {
      fill: inherit;
      stroke-linejoin: round;
      stroke-width: var(--fp-w-edge, 0.006);
    }

    /* 门洞/窗洞是把墙体抹掉，抹掉的区域露出的是房间地面，不是画布底色。
       用 --fp-canvas 会在墙上留下一条发白的缺口。 */
    .fp-door-gap {
      stroke: var(--fp-room);
      stroke-linecap: butt;
    }

    .fp-door-leaf {
      stroke: var(--fp-line);
      stroke-linecap: round;
    }

    .fp-door-arc {
      fill: none;
      stroke: var(--fp-line);
      opacity: 0.75;
    }

    .fp-window-gap {
      stroke: var(--fp-room);
    }

    /* 窗不用饱和蓝——那是 UI 强调色，画在平面图上像贴了胶带。
       改成与墙同色系的细线，靠"墙体被挖开"的留白表达窗。 */
    .fp-window {
      stroke: color-mix(in srgb, var(--fp-wall) 58%, var(--fp-room));
      stroke-linecap: butt;
    }

    /* 家具：浅白面 + 明确描边。混进强调色会发蓝，和暖色地面打架。 */
    .fp-furniture {
      fill: var(--fp-fill);
      stroke: color-mix(in srgb, var(--fp-line) 34%, transparent);
      rx: 0.05px;
    }

    /* 填充分档以目录 finish 为准（fp-finish-*），与 3D 的材质档一一对应 */

    /* 木器：偏暖的浅棕，与 3D 的木纹材质呼应 */
    .fp-finish-wood .fp-furniture {
      fill: color-mix(in srgb, var(--fp-wood, #c8a97e) 42%, var(--fp-fill));
      stroke: color-mix(in srgb, var(--fp-wood-edge, #8b6f4e) 34%, transparent);
    }
    .fp-finish-wood .fp-furniture-line {
      stroke: color-mix(in srgb, var(--fp-wood-edge, #8b6f4e) 30%, transparent);
    }

    /* 深木：柜架类压一档，和桌面木器拉开层次 */
    .fp-finish-dark .fp-furniture {
      fill: color-mix(in srgb, var(--fp-wood-edge, #8b6f4e) 52%, var(--fp-fill));
      stroke: color-mix(in srgb, var(--fp-wood-edge, #8b6f4e) 60%, transparent);
    }
    .fp-finish-dark .fp-furniture-line {
      stroke: color-mix(in srgb, var(--fp-wood-edge, #8b6f4e) 50%, transparent);
    }

    /* 布艺：偏冷的浅灰，与 3D 的 softMaterial 同族 */
    .fp-finish-soft .fp-furniture {
      fill: color-mix(in srgb, var(--fp-soft, #9aa3ae) 28%, var(--fp-fill));
      stroke: color-mix(in srgb, var(--fp-soft, #9aa3ae) 46%, transparent);
    }
    .fp-finish-soft .fp-furniture-line {
      stroke: color-mix(in srgb, var(--fp-soft, #9aa3ae) 40%, transparent);
    }

    /* 家电：冷白壳 + 更硬的边，一眼和木器分开 */
    .fp-finish-appliance .fp-furniture {
      fill: color-mix(in srgb, var(--fp-soft, #9aa3ae) 14%, var(--fp-fill));
      stroke: color-mix(in srgb, var(--fp-soft, #9aa3ae) 50%, transparent);
    }
    .fp-finish-appliance .fp-furniture-line {
      stroke: color-mix(in srgb, var(--fp-soft, #9aa3ae) 38%, transparent);
    }

    /* 绿植：叶绿低饱和 */
    .fp-finish-leaf .fp-furniture {
      fill: color-mix(in srgb, var(--fp-leaf, #6f9b5a) 32%, var(--fp-fill));
      stroke: color-mix(in srgb, var(--fp-leaf, #6f9b5a) 56%, transparent);
    }
    .fp-finish-leaf .fp-furniture-line {
      stroke: color-mix(in srgb, var(--fp-leaf, #6f9b5a) 44%, transparent);
    }

    /* 建筑结构（楼梯/栏杆/柱）：中性、与墙同族，不属于"家具色" */
    .fp-finish-structure .fp-furniture {
      fill: color-mix(in srgb, var(--fp-wall-solid, #9a9a9a) 22%, var(--fp-fill));
      stroke: color-mix(in srgb, var(--fp-wall-solid, #9a9a9a) 46%, transparent);
    }
    .fp-finish-structure .fp-furniture-line {
      stroke: color-mix(in srgb, var(--fp-wall-solid, #9a9a9a) 36%, transparent);
    }

    /* 水面：泳池/鱼缸 */
    .fp-water {
      fill: color-mix(in srgb, var(--fp-water, #4f9fd6) 38%, var(--fp-fill));
      stroke: color-mix(in srgb, var(--fp-water, #4f9fd6) 56%, transparent);
    }

    .fp-furniture-dot {
      fill: color-mix(in srgb, var(--fp-line) 32%, transparent);
    }

    /* 家具内部结构线（枕头、扶手、分格）：比轮廓更淡，只是"暗示"。 */
    .fp-furniture-line {
      fill: none;
      stroke: color-mix(in srgb, var(--fp-line) 26%, transparent);
      stroke-linecap: round;
      stroke-width: var(--fp-w-hair, 0.008);
    }

    /* 字号由 plan-2d 内联给出（按画布实际宽度换算），这里的值只在脚本失效时兜底 */
    .fp-room-name {
      fill: var(--primary-text-color, #212121);
      font-size: 16px;
      font-weight: 650;
      text-anchor: middle;
      pointer-events: none;
      letter-spacing: 0.01em;
    }

    .fp-room-count {
      fill: var(--secondary-text-color, #727272);
      font-size: 13px;
      font-weight: 600;
      text-anchor: middle;
      pointer-events: none;
      font-variant-numeric: tabular-nums;
    }

    .fp-room-count.lit {
      fill: color-mix(in srgb, var(--fp-lit) 88%, var(--primary-text-color, #212121));
    }

    /* 米制网格：给平面图一个"图纸"的底子。
       细网格几乎不可见、每 5 格加粗一档，退后到地面之下但存在于景深里。 */
    .fp-grid-line {
      stroke: color-mix(in srgb, var(--primary-text-color, #212121) 9%, transparent);
      stroke-linecap: butt;
    }

    .fp-grid-line.major {
      stroke: color-mix(in srgb, var(--primary-text-color, #212121) 16%, transparent);
    }

    /* 房间地面上的网格：只留很淡的一层，够看出格距、不干扰家具与文字。 */
    .fp-grid-on-floor {
      opacity: 0.5;
    }

    /* 尺寸标注：建筑图纸的惯例是比房间名更淡、比网格更实，
       它是参考信息，不该抢房间名的注意力。 */
    .fp-dimensions line {
      stroke: color-mix(in srgb, var(--primary-text-color, #212121) 26%, transparent);
      stroke-linecap: butt;
    }

    .fp-dim-text {
      fill: color-mix(in srgb, var(--primary-text-color, #212121) 55%, var(--secondary-text-color, #727272));
      text-anchor: middle;
      dominant-baseline: middle;
      font-variant-numeric: tabular-nums;
      letter-spacing: 0.02em;
    }

    /* 面积是房名之下的第二层信息：比灯数沉、比房名淡。 */
    .fp-room-area {
      fill: var(--secondary-text-color, #727272);
      text-anchor: middle;
      pointer-events: none;
      font-variant-numeric: tabular-nums;
      opacity: 0.82;
    }

    .fp-hit {
      fill: transparent;
      cursor: pointer;
    }

    .fp-hit:hover {
      fill: color-mix(in srgb, var(--fp-accent) 9%, transparent);
    }

    .fp-hit:focus-visible {
      fill: color-mix(in srgb, var(--fp-accent) 12%, transparent);
    }
`;

/** 灯具与可点击设备：2D 里必须一眼可辨、一点就有反馈。 */
export const floorplanFixtureStyles = css`
  /* 灯具：同心圆 + 十字光芒。平面图上灯具是从上方看的，形状不重要，符号才重要 */
  .fp-light-fixture {
    fill: color-mix(in srgb, var(--fp-fill) 78%, var(--yd-surface));
    stroke: color-mix(in srgb, var(--fp-line) 62%, transparent);
    stroke-width: var(--fp-w-hair, 0.008);
  }
  .fp-light-fixture-core {
    fill: color-mix(in srgb, var(--fp-line) 34%, transparent);
    stroke: none;
  }
  .fp-light-ray {
    stroke: color-mix(in srgb, var(--fp-line) 42%, transparent);
    stroke-linecap: round;
  }

  /* 点亮态：灯罩变暖、光芒线变亮，是"这盏灯开着"最直接的信号 */
  .is-lit .fp-light-fixture {
    fill: var(--fp-lit, #f6a400);
    fill-opacity: 0.82;
    stroke: color-mix(in srgb, var(--fp-lit, #f6a400) 70%, var(--fp-line));
    filter: drop-shadow(0 0 0.12px color-mix(in srgb, var(--fp-lit, #f6a400) 70%, transparent));
  }
  .is-lit .fp-light-fixture-core {
    fill: color-mix(in srgb, #ffffff 72%, var(--fp-lit, #f6a400));
  }
  .is-lit .fp-light-ray {
    stroke: color-mix(in srgb, var(--fp-lit, #f6a400) 72%, transparent);
  }

  /* 可点热区：默认完全透明，只负责接事件；hover 时给一圈淡色反馈 */
  .fp-fixture.is-clickable {
    cursor: pointer;
    outline: none;
  }
  .fp-fixture-hit {
    fill: transparent;
    stroke: none;
  }
  .fp-fixture.is-clickable:hover .fp-fixture-hit {
    fill: color-mix(in srgb, var(--fp-accent, #f6a400) 10%, transparent);
  }
  .fp-fixture.is-clickable:focus-visible .fp-fixture-hit {
    fill: color-mix(in srgb, var(--fp-accent, #f6a400) 16%, transparent);
    stroke: color-mix(in srgb, var(--fp-accent, #f6a400) 70%, transparent);
    stroke-width: var(--fp-w-thin, 0.012);
  }
  .fp-fixture.is-clickable:active .fp-fixture-hit {
    fill: color-mix(in srgb, var(--fp-accent, #f6a400) 20%, transparent);
  }
`;

/** 地毯：只表示"地上的一块区域"，绝不能像家具一样实心。 */
export const floorplanRugStyles = css`
  .fp-rug {
    fill: color-mix(in srgb, var(--fp-lit, #f6a400) 7%, var(--fp-room, #fff));
    stroke: color-mix(in srgb, var(--fp-line, #999) 26%, transparent);
    stroke-width: var(--fp-w-hair, 0.008);
    stroke-dasharray: var(--fp-dash, 0.06 0.04);
  }
`;

/**
 * 房间标签的可读性：用描边光晕而不是底衬矩形。
 *
 * paint-order: stroke 让描边画在填充下面，等于文字外圈套了一圈与地面同色的边，
 * 压在灯具符号、家具上都读得清，而且不用像矩形底衬那样估算尺寸。
 */
export const floorplanLabelPlateStyles = css`
  .fp-room-name,
  .fp-room-area,
  .fp-room-count {
    paint-order: stroke;
    stroke: var(--fp-room, #ffffff);
    stroke-width: var(--fp-label-halo, 0.03);
    stroke-linejoin: round;
  }
`;

/**
 * 智能设备的 2D 符号。
 * 设备本体是几厘米的小东西，在平面图上靠"符号"而不是"尺寸"辨认；
 * 颜色用强调色淡淡一层，让它与家具（中性灰）拉开，又不至于像灯具那样抢眼。
 */
export const floorplanDeviceSymbolStyles = css`
  .fp-device {
    fill: color-mix(in srgb, var(--fp-accent, var(--primary-color, #03a9f4)) 16%, var(--fp-room, #ffffff));
    stroke: color-mix(in srgb, var(--fp-accent, var(--primary-color, #03a9f4)) 55%, transparent);
    stroke-width: var(--fp-w-hair, 0.008);
  }
  .fp-device-key,
  .fp-device-screen {
    fill: color-mix(in srgb, var(--fp-accent, var(--primary-color, #03a9f4)) 42%, var(--fp-room, #ffffff));
  }
  .fp-device-screen {
    fill: color-mix(in srgb, var(--primary-text-color, #212121) 55%, var(--fp-room, #ffffff));
  }
  .fp-device-wave {
    fill: none;
    stroke: color-mix(in srgb, var(--fp-accent, var(--primary-color, #03a9f4)) 45%, transparent);
    stroke-dasharray: var(--fp-dash, 0.04 0.03);
  }
  .fp-device-dot {
    fill: color-mix(in srgb, var(--primary-text-color, #212121) 60%, transparent);
  }
  .fp-device-line {
    stroke: color-mix(in srgb, var(--primary-text-color, #212121) 55%, transparent);
  }
`;
