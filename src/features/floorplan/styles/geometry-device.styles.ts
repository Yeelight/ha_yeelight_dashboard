import { css } from "lit";

/**
 * 选中浮层：点户型图上的设备 / 房间就地弹出，贴着被点的那个物件。
 *
 * 外观跟随 HA 自己的对话框（圆角、投影、卡底色），比原生详情更轻、更近一步：
 * 不跳走，关掉就回到图上。控件全部用 HA 主题变量，亮/暗主题自动成立。
 */
export const floorplanDeviceSheetStyles = css`
    /* ---------- 浮层外壳 ---------- */
    /* 位置由宿主按被选中物件算好写在变量上（--fp-left / --fp-top / --fp-tip / --fp-max-h，
       见 popover.ts 的 placePopover）：点中谁，快捷操作就贴在谁旁边。
       摆好之前不显示——位置要等浮层画出来、量过尺寸才定，否则会先在 (0,0) 闪一下。 */
    .fp-pop {
      position: absolute;
      z-index: 5;
      left: var(--fp-left, 12px);
      top: var(--fp-top, 12px);
      display: flex;
      flex-direction: column;
      gap: 12px;
      /* border-box：width 就是外宽，贴近视口右缘时不会被截掉一截。 */
      box-sizing: border-box;
      width: min(340px, calc(100% - 24px));
      max-height: var(--fp-max-h, calc(100% - 24px));
      padding: 16px 16px 12px;
      /* 圆角与投影跟随 HA 自己的对话框：与原生详情是同一套语言，不另立一套 */
      border-radius: var(--ha-dialog-border-radius, 20px);
      background: var(--card-background-color, var(--yd-surface));
      border: 1px solid var(--yd-border);
      box-shadow: var(--ha-dialog-box-shadow, 0 14px 36px rgba(18, 24, 38, 0.26));
      /* 箭头伸在盒子外面，外壳不能裁切；滚动交给里面的 .fp-pop-body / .fp-pop-rows */
      overflow: visible;
      visibility: hidden;
    }

    .fp-pop[data-placed] {
      visibility: visible;
      animation: fp-pop-in 0.16s ease-out;
    }

    /* 箭头：一枚转了 45° 的小方块，只留朝外的两条边当描边，底色与浮层一致 */
    .fp-pop:not([data-side="none"]):not([data-side=""])::before {
      content: "";
      position: absolute;
      width: 12px;
      height: 12px;
      background: inherit;
      border: 0 solid var(--yd-border);
      transform: rotate(45deg);
      pointer-events: none;
    }

    /* 浮层在物件右侧：箭头在左沿，露出的是方块的左、下两条边 */
    .fp-pop[data-side="right"]::before {
      left: -7px;
      top: calc(var(--fp-tip, 18px) - 6px);
      border-left-width: 1px;
      border-bottom-width: 1px;
    }

    /* 浮层在物件左侧：箭头在右沿，露出上、右两条边 */
    .fp-pop[data-side="left"]::before {
      right: -7px;
      top: calc(var(--fp-tip, 18px) - 6px);
      border-top-width: 1px;
      border-right-width: 1px;
    }

    /* 浮层在物件下方：箭头在上沿，露出上、左两条边 */
    .fp-pop[data-side="bottom"]::before {
      top: -7px;
      left: calc(var(--fp-tip, 18px) - 6px);
      border-top-width: 1px;
      border-left-width: 1px;
    }

    /* 浮层在物件上方：箭头在下沿，露出右、下两条边 */
    .fp-pop[data-side="top"]::before {
      bottom: -7px;
      left: calc(var(--fp-tip, 18px) - 6px);
      border-right-width: 1px;
      border-bottom-width: 1px;
    }

    @keyframes fp-pop-in {
      from {
        opacity: 0;
        transform: translateY(4px) scale(0.98);
      }
      to {
        opacity: 1;
        transform: none;
      }
    }

    .fp-pop-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 8px;
    }

    .fp-pop-titles {
      display: grid;
      gap: 2px;
      min-width: 0;
    }

    .fp-pop-title {
      font-size: 16px;
      font-weight: 600;
      line-height: 1.25;
      color: var(--primary-text-color, #212121);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .fp-pop-state {
      font-size: 12px;
      color: var(--secondary-text-color, #727272);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    /* 从房间清单点进来时的返回按钮：贴着标题左侧，不抢标题的视觉重量 */
    .fp-pop-back {
      margin-left: -6px;
      flex: 0 0 auto;
    }

    /* 控件区：高度超出浮层上限时在这里滚动，标题与底部入口始终可见 */
    .fp-pop-body {
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-height: 0;
      overflow-y: auto;
      overscroll-behavior: contain;
      /* 负外边距 + 等量内边距：滑杆的焦点环不被滚动容器裁掉 */
      margin: -4px;
      padding: 4px;
    }

    /* ---------- 主开关：一行，一眼看出现在是开还是关 ---------- */
    .fp-pop-power {
      appearance: none;
      display: flex;
      align-items: center;
      gap: 12px;
      width: 100%;
      min-height: 56px;
      padding: 8px 10px 8px 8px;
      border: 0;
      border-radius: 14px;
      background: transparent;
      color: var(--fp-text, var(--primary-text-color, #212121));
      font: inherit;
      text-align: left;
      cursor: pointer;
      transition: background 0.16s ease;
    }

    .fp-pop-power:hover {
      background: color-mix(in srgb, var(--fp-accent) 8%, transparent);
    }

    .fp-pop-power:active {
      background: color-mix(in srgb, var(--fp-accent) 14%, transparent);
    }

    .fp-pop-power:focus-visible {
      outline: 2px solid var(--fp-accent);
      outline-offset: -2px;
    }

    /* 状态圆：开着时是暖色，与户型图里亮着的灯同一种"亮" */
    .fp-power-icon {
      flex: 0 0 auto;
      display: grid;
      place-items: center;
      width: 40px;
      height: 40px;
      border-radius: 50%;
      background: color-mix(in srgb, var(--fp-text, #212121) 9%, transparent);
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
      transition: background 0.2s ease, color 0.2s ease, box-shadow 0.2s ease;
    }

    .fp-power-icon ha-icon {
      --mdc-icon-size: 20px;
    }

    .fp-pop-power.is-on .fp-power-icon {
      background: color-mix(in srgb, var(--fp-lit) 26%, var(--yd-surface, #fff));
      color: var(--fp-lit);
      box-shadow: 0 0 0 4px color-mix(in srgb, var(--fp-lit) 12%, transparent);
    }

    .fp-power-text {
      display: grid;
      gap: 1px;
      min-width: 0;
    }

    .fp-power-text strong {
      font-size: 14px;
      font-weight: 500;
      line-height: 1.3;
    }

    .fp-power-text small {
      font-size: 12px;
      line-height: 1.3;
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
    }

    /* 拨杆：外形与 HA 的 ha-switch 一致，但不依赖 HA 按需加载的组件 */
    .fp-switch {
      position: relative;
      flex: 0 0 auto;
      margin-left: auto;
      width: 40px;
      height: 20px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--fp-text, #212121) 26%, transparent);
      transition: background 0.18s ease;
    }

    .fp-switch-thumb {
      position: absolute;
      top: 2px;
      left: 2px;
      width: 16px;
      height: 16px;
      border-radius: 50%;
      background: #fff;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.32);
      transition: transform 0.18s ease;
    }

    .fp-pop-power.is-on .fp-switch {
      background: var(--fp-accent);
    }

    .fp-pop-power.is-on .fp-switch-thumb {
      transform: translateX(20px);
    }

    /* ---------- 滑杆行 ---------- */
    .fp-pop-row {
      display: grid;
      gap: 4px;
    }

    .fp-pop-row-head {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      color: var(--secondary-text-color, #727272);
    }

    .fp-pop-row-head ha-icon {
      --mdc-icon-size: 15px;
    }

    .fp-pop-row-head b {
      margin-left: auto;
      font-weight: 600;
      color: var(--primary-text-color, #212121);
      font-variant-numeric: tabular-nums;
    }

    .fp-pop-slider {
      -webkit-appearance: none;
      appearance: none;
      width: 100%;
      height: 22px;
      margin: 0;
      background: transparent;
      cursor: pointer;
    }

    .fp-pop-slider::-webkit-slider-runnable-track {
      height: 6px;
      border-radius: 999px;
      background: linear-gradient(
        to right,
        var(--fp-accent) 0,
        var(--fp-accent) var(--fp-fill, 50%),
        color-mix(in srgb, var(--fp-line) 60%, transparent) var(--fp-fill, 50%),
        color-mix(in srgb, var(--fp-line) 60%, transparent) 100%
      );
    }

    .fp-pop-slider::-moz-range-track {
      height: 6px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--fp-line) 60%, transparent);
    }

    .fp-pop-slider::-moz-range-progress {
      height: 6px;
      border-radius: 999px;
      background: var(--fp-accent);
    }

    .fp-pop-slider::-webkit-slider-thumb {
      -webkit-appearance: none;
      appearance: none;
      width: 16px;
      height: 16px;
      margin-top: -5px;
      border-radius: 50%;
      border: 2px solid var(--card-background-color, #fff);
      background: var(--fp-accent);
      box-shadow: 0 1px 4px rgba(18, 24, 38, 0.3);
    }

    .fp-pop-slider::-moz-range-thumb {
      width: 16px;
      height: 16px;
      border-radius: 50%;
      border: 2px solid var(--card-background-color, #fff);
      background: var(--fp-accent);
      box-shadow: 0 1px 4px rgba(18, 24, 38, 0.3);
    }

    /* 色温滑杆：轨道直接铺一条冷暖渐变，拖到哪段就是哪个色温 */
    .fp-pop-slider.is-kelvin::-webkit-slider-runnable-track {
      background: linear-gradient(to right, #ffb46b 0%, #fff1e0 50%, #bcd6ff 100%);
    }

    .fp-pop-slider.is-kelvin::-moz-range-track {
      background: linear-gradient(to right, #ffb46b 0%, #fff1e0 50%, #bcd6ff 100%);
    }

    .fp-pop-slider.is-kelvin::-moz-range-progress {
      background: transparent;
    }

    .fp-pop-slider:focus-visible {
      outline: 2px solid var(--fp-accent);
      outline-offset: 2px;
      border-radius: 999px;
    }

    /* ---------- 动作按钮组（窗帘开/关/停、媒体播放控制） ---------- */
    .fp-pop-actions {
      display: flex;
      gap: 6px;
    }

    .fp-pop-action {
      appearance: none;
      flex: 1 1 0;
      display: grid;
      justify-items: center;
      gap: 3px;
      padding: 8px 4px;
      border: 1px solid var(--yd-border);
      border-radius: 12px;
      background: color-mix(in srgb, var(--yd-surface-muted) 60%, transparent);
      color: var(--primary-text-color, #212121);
      font: inherit;
      font-size: 11.5px;
      cursor: pointer;
      transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease;
    }

    .fp-pop-action:hover {
      border-color: color-mix(in srgb, var(--fp-accent) 40%, var(--yd-border));
    }

    .fp-pop-action.is-active {
      background: color-mix(in srgb, var(--fp-accent) 14%, transparent);
      border-color: color-mix(in srgb, var(--fp-accent) 46%, transparent);
      color: var(--fp-accent);
    }

    .fp-pop-action:focus-visible {
      outline: 2px solid var(--fp-accent);
      outline-offset: 2px;
    }

    .fp-pop-action ha-icon {
      --mdc-icon-size: 18px;
    }

    /* ---------- 模式切换（空调） ---------- */
    .fp-pop-modes {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .fp-pop-mode {
      appearance: none;
      padding: 6px 11px;
      border: 1px solid var(--yd-border);
      border-radius: 999px;
      background: transparent;
      color: var(--secondary-text-color, #727272);
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: color 0.16s ease, border-color 0.16s ease, background 0.16s ease;
    }

    .fp-pop-mode:hover {
      color: var(--primary-text-color, #212121);
    }

    .fp-pop-mode.is-active {
      background: color-mix(in srgb, var(--fp-accent) 14%, transparent);
      border-color: color-mix(in srgb, var(--fp-accent) 52%, transparent);
      color: var(--fp-accent);
    }

    .fp-pop-mode:focus-visible {
      outline: 2px solid var(--fp-accent);
      outline-offset: 2px;
    }

    /* ---------- 调色 ----------
       8 个预设 + 取色器尽量挤在同一行：浮层内容宽 246px（272 外宽 - 两侧 12px padding - 2px 边框），
       9 个 22px 圆点 + 8 个 5px 间距 + 取色器 2px 左间距 = 240px，正好一排。
       换行会让"更多设置"被挤到下一屏，所以间距取 5px 而不是 6px 来保住一行；
       但仍然允许 wrap：卡片被压窄（窄屏 / 3D 侧栏）时宁可多一行，
       也不能让最右边的取色器被裁掉——被裁掉的正是"任意颜色"这个入口。 */
    .fp-pop-swatches {
      display: flex;
      gap: 5px;
      flex-wrap: wrap;
      align-items: center;
    }

    .fp-pop-swatch {
      appearance: none;
      flex: 0 0 auto;
      width: 22px;
      height: 22px;
      padding: 0;
      border: 2px solid var(--card-background-color, #fff);
      border-radius: 50%;
      cursor: pointer;
      box-shadow: 0 0 0 1px var(--yd-border);
      transition: transform 0.14s ease, box-shadow 0.14s ease;
    }

    .fp-pop-swatch:hover {
      transform: scale(1.12);
    }

    .fp-pop-swatch.is-active {
      box-shadow: 0 0 0 2px var(--fp-accent);
    }

    .fp-pop-swatch:focus-visible {
      outline: 2px solid var(--fp-accent);
      outline-offset: 2px;
    }

    /* 取色器不能长得像第 9 个预设。
       原生 <input type="color"> 画出来的就是"当前颜色"的圆点，灯是红色时
       它和第一个预设（#ff3b30）一模一样，用户会以为预设多了一个。
       做法：原生输入透明铺满、只负责弹系统取色板；视觉交给外层彩虹环，
       中心留一个当前色小点。彩虹环一眼就能读成"任意颜色"。 */
    .fp-pop-picker {
      position: relative;
      flex: 0 0 auto;
      width: 22px;
      height: 22px;
      margin-left: 2px;
      cursor: pointer;
    }

    .fp-pop-picker-ring {
      position: absolute;
      inset: 0;
      border-radius: 50%;
      transition: transform 0.14s ease;
    }

    /* 彩虹环本身要挖空，所以 mask 必须落在 ::before 上。
       如果把 mask 加在 .fp-pop-picker-ring 上，它会连 ::after 里的当前色圆点一起挖掉，
       中心就只剩背景色了。 */
    .fp-pop-picker-ring::before {
      content: "";
      position: absolute;
      inset: 0;
      border-radius: 50%;
      background: conic-gradient(
        from 0deg,
        #ff3b30,
        #ff9500,
        #ffd60a,
        #34c759,
        #32ade6,
        #0a84ff,
        #bf5af2,
        #ff375f,
        #ff3b30
      );
      -webkit-mask: radial-gradient(circle, transparent 0 5px, #000 5.5px);
      mask: radial-gradient(circle, transparent 0 5px, #000 5.5px);
    }

    /* 中心小点 = 当前颜色，让人看得出"现在是什么色"，点下去改的是它 */
    .fp-pop-picker-ring::after {
      content: "";
      position: absolute;
      inset: 8px;
      border-radius: 50%;
      background: var(--fp-current, #fff);
    }

    .fp-pop-picker:hover .fp-pop-picker-ring {
      transform: scale(1.12);
    }

    .fp-pop-picker-input {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      margin: 0;
      padding: 0;
      border: 0;
      opacity: 0;
      cursor: pointer;
    }

    .fp-pop-picker:focus-within .fp-pop-picker-ring {
      outline: 2px solid var(--fp-accent);
      outline-offset: 2px;
    }


    /* ---------- 只读说明 / 摄像头快照 ---------- */
    .fp-pop-note {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 10px;
      border-radius: 10px;
      background: color-mix(in srgb, var(--yd-surface-muted) 60%, transparent);
      font-size: 12.5px;
      color: var(--primary-text-color, #212121);
    }

    .fp-pop-note ha-icon {
      --mdc-icon-size: 16px;
      color: var(--secondary-text-color, #727272);
      flex: 0 0 auto;
    }

    .fp-pop-camera {
      display: grid;
      gap: 6px;
    }

    .fp-pop-camera img {
      display: block;
      width: 100%;
      border-radius: 10px;
      background: color-mix(in srgb, var(--fp-line) 30%, transparent);
      aspect-ratio: 16 / 9;
      object-fit: cover;
    }

    /* ---------- 底部：原生详情兜底 + 报错 ---------- */
    .fp-pop-foot {
      display: flex;
      align-items: center;
      gap: 8px;
      padding-top: 2px;
    }

    .fp-pop-more {
      appearance: none;
      margin-left: auto;
      padding: 5px 10px;
      border: 0;
      border-radius: 999px;
      background: transparent;
      color: var(--secondary-text-color, #727272);
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.16s ease, color 0.16s ease;
    }

    .fp-pop-more:hover {
      color: var(--primary-text-color, #212121);
      background: color-mix(in srgb, var(--fp-accent) 10%, transparent);
    }

    .fp-pop-more:focus-visible {
      outline: 2px solid var(--fp-accent);
      outline-offset: 2px;
    }

    /* 未绑定物件的浮层里它是唯一的出路：做成实心主按钮，别让用户找不到下一步 */
    .fp-pop-more.is-primary,
    .fp-pop-more.is-primary:hover {
      background: var(--fp-accent, #ffa811);
      color: var(--yd-on-accent, #1b1e25);
    }

    /* 与挂件抽屉的错误条同一种样子：图标 + 文字，淡红底、细红边 */
    .fp-pop-error {
      display: flex;
      align-items: flex-start;
      gap: 6px;
      padding: 7px 10px;
      border-radius: 10px;
      background: color-mix(in srgb, var(--fp-danger, var(--error-color, #db4437)) 9%, transparent);
      border: 1px solid color-mix(in srgb, var(--fp-danger, var(--error-color, #db4437)) 32%, transparent);
      font-size: 11.5px;
      line-height: 1.4;
      color: var(--fp-danger, var(--error-color, #db4437));
    }

    .fp-pop-error ha-icon {
      --mdc-icon-size: 15px;
      flex: 0 0 auto;
      margin-top: 1px;
    }

    .fp-pop-empty {
      font-size: 12.5px;
      color: var(--secondary-text-color, #727272);
      padding: 4px 2px;
    }

    /* ============================================================
       房间设备清单（点房间 → 贴着点击处的浮层）
       行的结构对齐 HA 自己的 ha-tile：状态圆 + 名称 + 状态 + 右侧箭头。
       行首的状态圆本身就是开关：灯 / 开关点一下直接切换，不必先进详情。
       ============================================================ */
    .fp-pop-room {
      width: min(360px, calc(100% - 24px));
    }

    .fp-pop-rows {
      display: grid;
      gap: 2px;
      min-height: 0;
      overflow-y: auto;
      overscroll-behavior: contain;
      margin: -4px;
      padding: 4px;
    }

    .fp-pop-rowline {
      display: grid;
      grid-template-columns: 40px minmax(0, 1fr);
      align-items: center;
      gap: 12px;
      min-width: 0;
      border-radius: 14px;
      transition: background 0.16s ease;
    }

    .fp-pop-rowline:hover {
      background: color-mix(in srgb, var(--fp-accent) 9%, transparent);
    }

    .fp-pop-dot {
      appearance: none;
      display: grid;
      place-items: center;
      width: 40px;
      height: 40px;
      padding: 0;
      border: 0;
      border-radius: 999px;
      background: color-mix(in srgb, var(--fp-text) 9%, transparent);
      color: var(--fp-text-muted);
      cursor: pointer;
      transition: background 0.16s ease, color 0.16s ease;
    }

    .fp-pop-dot ha-icon {
      --mdc-icon-size: 20px;
    }

    .fp-pop-dot.is-on {
      background: color-mix(in srgb, var(--fp-dot, var(--fp-lit)) 22%, transparent);
      color: var(--fp-dot, var(--fp-lit));
    }

    .fp-pop-dot.is-static {
      cursor: default;
      background: color-mix(in srgb, var(--fp-text) 6%, transparent);
    }

    .fp-pop-dot.is-static.is-on {
      color: var(--fp-text);
    }

    .fp-pop-dot.is-missing {
      color: var(--fp-danger, var(--error-color, #db4437));
    }

    .fp-pop-dot:focus-visible {
      outline: 2px solid var(--fp-accent);
      outline-offset: 2px;
    }

    .fp-pop-line {
      appearance: none;
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto 16px;
      align-items: center;
      gap: 8px;
      min-width: 0;
      min-height: 44px;
      padding: 0 6px 0 0;
      border: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
    }

    .fp-pop-line:focus-visible {
      outline: 2px solid var(--fp-accent);
      outline-offset: -2px;
      border-radius: 14px;
    }

    .fp-pop-name {
      font-size: 14px;
      font-weight: 500;
      color: var(--fp-text);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .fp-pop-val {
      font-size: 12px;
      color: var(--fp-text-muted);
      white-space: nowrap;
    }

    .fp-pop-chevron {
      display: grid;
      color: var(--fp-text-muted);
    }

    .fp-pop-room .fp-pop-foot {
      padding-top: 4px;
    }

    /* ---------- 一句提示（没绑定 / 没关联区域 / 实体已失效）---------- */
    /* ---------- 提示浮层：图钉 + 一段话 + 一个去处 ---------- */
    .fp-pop-notice {
      width: min(340px, calc(100% - 24px));
    }

    .fp-notice-icon {
      flex: 0 0 auto;
      display: grid;
      place-items: center;
      width: 36px;
      height: 36px;
      margin: -4px 0 -4px -4px;
      border-radius: 50%;
      background: color-mix(in srgb, var(--fp-accent) 12%, transparent);
      color: var(--fp-accent);
    }

    .fp-pop-notice-text {
      font-size: 14px;
      font-weight: 500;
      line-height: 1.45;
      white-space: normal;
      overflow: visible;
      text-overflow: clip;
    }

    .fp-pop-notice .fp-pop-foot {
      justify-content: flex-end;
    }

    .fp-pop-chip {
      appearance: none;
      flex: 0 0 auto;
      padding: 8px 14px;
      border: 0;
      border-radius: 999px;
      background: var(--fp-accent);
      color: var(--yd-on-accent, var(--text-primary-color, #17120b));
      font: inherit;
      font-size: 14px;
      font-weight: 600;
      line-height: 1.2;
      cursor: pointer;
      transition: filter 0.16s ease;
    }

    .fp-pop-chip:hover {
      filter: brightness(1.06);
    }

    .fp-pop-chip:focus-visible {
      outline: 2px solid var(--fp-accent);
      outline-offset: 2px;
    }

    /* ---------- 右键视图菜单：与选中浮层同一副外壳，条目高度同 HA 自己的菜单 ---------- */
    .fp-menu {
      width: max-content;
      min-width: 208px;
      max-width: min(280px, calc(100% - 24px));
      gap: 2px;
      padding: 6px;
      border-radius: 14px;
    }

    .fp-menu-item {
      appearance: none;
      display: grid;
      grid-template-columns: 20px minmax(0, 1fr);
      align-items: center;
      gap: 12px;
      min-height: 44px;
      padding: 0 12px 0 14px;
      border: 0;
      border-radius: 10px;
      background: transparent;
      color: var(--fp-text);
      font: inherit;
      font-size: 14px;
      font-weight: 500;
      text-align: left;
      cursor: pointer;
    }

    .fp-menu-item:hover,
    .fp-menu-item:focus-visible {
      background: color-mix(in srgb, var(--fp-accent) 10%, transparent);
      outline: none;
    }

    .fp-menu-item > ha-icon {
      --mdc-icon-size: 20px;
      color: var(--fp-text-muted);
    }

    @media (prefers-reduced-motion: reduce) {
      .fp-pop {
        animation: none;
      }
    }
`;
