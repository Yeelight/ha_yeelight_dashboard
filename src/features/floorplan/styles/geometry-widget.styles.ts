import { css } from "lit";

/**
 * 家庭看板（挂件抽屉）：天气 / 正在播放 / 监控预览 / 能源消耗 / 历史事件。
 *
 * 与房间清单（geometry-sheet）、设备浮层（geometry-device）是同一套视觉语言：
 * 同一组圆角、边框、模糊背景与阴影，都绝对定位在 .fp-viewport 内。
 * 抽屉固定贴左侧（清单与设备浮层贴右 / 贴被点设备），三者互斥不会叠在一起。
 *
 * 颜色全部走 --fp-* 变量（在 geometry-card.styles 里由主题的 --yl-* 与 HA 原生 token 兜底），
 * 这里不写死一个色值，换主题时抽屉跟着卡片一起走。
 */
export const floorplanWidgetStyles = css`
    .fp-widgets {
      position: absolute;
      z-index: 3;
      top: 12px;
      left: 12px;
      bottom: 12px;
      display: flex;
      flex-direction: column;
      box-sizing: border-box;
      width: min(320px, calc(100% - 24px));
      border-radius: 14px;
      background: color-mix(in srgb, var(--fp-surface-raised, var(--yd-surface)) 94%, transparent);
      border: 1px solid var(--yd-border);
      box-shadow: 0 12px 32px rgba(18, 24, 38, 0.2);
      backdrop-filter: blur(10px);
      overflow: hidden;
      animation: fp-widgets-in 0.18s ease-out;
    }

    /* 退场：宿主先标 closing 播完这一段再把节点摘掉，inert 期间不接交互 */
    .fp-widgets.is-closing {
      pointer-events: none;
      animation: fp-widgets-out 0.16s ease-in forwards;
    }

    @keyframes fp-widgets-in {
      from {
        opacity: 0;
        transform: translateX(-8px);
      }
      to {
        opacity: 1;
        transform: none;
      }
    }

    @keyframes fp-widgets-out {
      from {
        opacity: 1;
        transform: none;
      }
      to {
        opacity: 0;
        transform: translateX(-8px);
      }
    }

    @keyframes fp-widgets-up {
      from {
        opacity: 0;
        transform: translateY(10px);
      }
      to {
        opacity: 1;
        transform: none;
      }
    }

    @keyframes fp-widgets-down {
      from {
        opacity: 1;
        transform: none;
      }
      to {
        opacity: 0;
        transform: translateY(10px);
      }
    }

    .fp-widgets-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 8px 4px 14px;
      flex: 0 0 auto;
    }

    .fp-widgets-title {
      font-size: 14px;
      font-weight: 700;
      color: var(--fp-text, var(--primary-text-color, #212121));
    }

    .fp-widgets-tools {
      display: inline-flex;
      align-items: center;
      gap: 2px;
    }

    .fp-widgets-tools .fp-iconbtn[disabled] {
      opacity: 0.45;
      cursor: default;
    }

    /* 刷新中：图标转圈，按钮照常可点（宿主自己防并发），不用 disabled 把键盘焦点弄丢 */
    .fp-widgets-tools .fp-iconbtn.is-busy svg {
      animation: fp-widgets-spin 0.9s linear infinite;
    }

    @keyframes fp-widgets-spin {
      to {
        transform: rotate(360deg);
      }
    }

    /* ---------- 分页：分段轨 + 滑动指示条 ---------- */
    .fp-widgets-tabs {
      position: relative;
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 2px;
      margin: 4px 8px 6px;
      padding: 5px;
      border-radius: 12px;
      background: color-mix(in srgb, var(--fp-surface-soft, var(--yd-surface-muted)) 85%, transparent);
      flex: 0 0 auto;
      /* 焦点落在页签上时只给页签自己描边，不给整条轨描边 */
      outline: none;
    }

    /* 指示条：宽度 = 一个格子，位置由 --fp-tab-index 算，切页签时平移过去 */
    .fp-widgets-ink {
      position: absolute;
      top: 5px;
      left: 5px;
      width: calc((100% - 10px - 8px) / 5);
      height: calc(100% - 10px);
      border-radius: 9px;
      background: var(--fp-surface-raised, var(--yd-surface));
      box-shadow: 0 1px 3px rgba(18, 24, 38, 0.14);
      transform: translateX(calc(var(--fp-tab-index, 0) * (100% + 2px)));
      transition: transform 0.22s cubic-bezier(0.2, 0.7, 0.2, 1);
      pointer-events: none;
    }

    .fp-widgets-tab {
      position: relative;
      z-index: 1;
      appearance: none;
      display: grid;
      justify-items: center;
      gap: 3px;
      padding: 6px 2px 5px;
      border: 0;
      border-radius: 9px;
      background: transparent;
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
      font: inherit;
      font-size: 10.5px;
      line-height: 1.15;
      cursor: pointer;
      transition: background 0.15s ease, color 0.15s ease;
    }

    .fp-widgets-tab:hover {
      background: color-mix(in srgb, var(--fp-accent) 8%, transparent);
      color: var(--fp-text, var(--primary-text-color, #212121));
    }

    .fp-widgets-tab.on {
      color: var(--fp-accent);
      background: transparent;
    }

    .fp-widgets-tab:focus-visible {
      outline: 2px solid var(--fp-accent);
      outline-offset: -2px;
    }

    .fp-widgets-tab ha-icon {
      --mdc-icon-size: 18px;
      width: 18px;
      height: 18px;
    }

    .fp-widgets-tab span {
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .fp-widgets-body {
      display: flex;
      flex-direction: column;
      gap: 8px;
      flex: 1 1 auto;
      min-height: 0;
      padding: 10px 10px 12px;
      border-top: 1px solid var(--yd-border);
      overflow-y: auto;
      overscroll-behavior: contain;
      scrollbar-width: thin;
    }

    .fp-sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      margin: -1px;
      padding: 0;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
      border: 0;
    }

    /* ---------- 载入：按内容形状画的骨架屏 ---------- */
    .fp-widgets-loading {
      display: grid;
      gap: 10px;
      padding: 4px 2px 2px;
    }

    .fp-skeleton-row {
      display: grid;
      grid-template-columns: 40px minmax(0, 1fr);
      gap: 10px;
      align-items: center;
    }

    .fp-skeleton-col {
      display: grid;
      gap: 6px;
    }

    .fp-skeleton-circle,
    .fp-skeleton-line,
    .fp-skeleton-tile {
      display: block;
      background: linear-gradient(
        90deg,
        color-mix(in srgb, var(--fp-surface-soft, var(--yd-surface-muted)) 95%, transparent) 0%,
        color-mix(in srgb, var(--fp-surface-soft, var(--yd-surface-muted)) 55%, var(--fp-surface-raised, var(--yd-surface))) 50%,
        color-mix(in srgb, var(--fp-surface-soft, var(--yd-surface-muted)) 95%, transparent) 100%
      );
      background-size: 200% 100%;
      animation: fp-skeleton 1.2s linear infinite;
    }

    .fp-skeleton-circle {
      width: 40px;
      height: 40px;
      border-radius: 50%;
    }

    .fp-skeleton-circle.is-lg {
      width: 48px;
      height: 48px;
    }

    .fp-skeleton-line {
      height: 10px;
      border-radius: 6px;
    }

    .fp-skeleton-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }

    .fp-skeleton-tile {
      aspect-ratio: 16 / 10;
      border-radius: 12px;
    }

    @keyframes fp-skeleton {
      from {
        background-position: 200% 0;
      }
      to {
        background-position: -200% 0;
      }
    }

    /* ---------- 空态：图标 + 标题 + 引导，而不是一行灰字 ---------- */
    .fp-widgets-empty {
      display: grid;
      justify-items: center;
      gap: 4px;
      padding: 22px 12px 18px;
      text-align: center;
    }

    .fp-widgets-empty-icon {
      display: grid;
      place-items: center;
      width: 44px;
      height: 44px;
      margin-bottom: 4px;
      border-radius: 50%;
      background: color-mix(in srgb, var(--fp-accent) 12%, transparent);
      color: var(--fp-accent);
    }

    .fp-widgets-empty-icon ha-icon {
      --mdc-icon-size: 22px;
      width: 22px;
      height: 22px;
    }

    .fp-widgets-empty-title {
      font-size: 13px;
      font-weight: 600;
      color: var(--fp-text, var(--primary-text-color, #212121));
    }

    .fp-widgets-empty-hint {
      max-width: 24em;
      font-size: 12px;
      line-height: 1.5;
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
    }

    /* ---------- 错误条：图标 + 文本 + 可关闭 ---------- */
    .fp-widgets-error {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 6px 6px 10px;
      border-radius: 10px;
      background: color-mix(in srgb, var(--fp-danger, var(--error-color, #db4437)) 11%, transparent);
      color: var(--fp-danger, var(--error-color, #db4437));
      font-size: 12px;
      line-height: 1.4;
    }

    .fp-widgets-error ha-icon {
      --mdc-icon-size: 16px;
      width: 16px;
      height: 16px;
      flex: 0 0 auto;
    }

    .fp-widgets-error-text {
      flex: 1 1 auto;
      min-width: 0;
      overflow-wrap: anywhere;
    }

    .fp-widgets-error .fp-iconbtn {
      color: inherit;
    }

    /* ---------- 天气 ---------- */
    .fp-weather {
      display: grid;
      gap: 10px;
    }

    .fp-weather-now {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .fp-weather-icon {
      --mdc-icon-size: 44px;
      width: 44px;
      height: 44px;
      color: var(--fp-accent);
    }

    .fp-weather-main {
      display: grid;
      gap: 2px;
      min-width: 0;
    }

    /* 数字与单位分级：温度是主角，°C 缩到 16px 贴在右上角 */
    .fp-weather-temp {
      display: flex;
      align-items: flex-start;
      font-size: 34px;
      font-weight: 700;
      letter-spacing: -0.5px;
      line-height: 1;
      font-variant-numeric: tabular-nums;
      color: var(--fp-text, var(--primary-text-color, #212121));
    }

    .fp-weather-unit {
      margin: 6px 0 0 1px;
      font-size: 16px;
      font-weight: 600;
      letter-spacing: 0;
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
    }

    .fp-weather-demo {
      display: inline-block;
      margin-left: 6px;
      padding: 0 6px;
      font-size: 11px;
      line-height: 1.6;
      vertical-align: 1px;
      border: 1px solid var(--fp-border, var(--divider-color, #d9dce1));
      border-radius: 999px;
      cursor: help;
    }

    .fp-weather-cond {
      font-size: 12.5px;
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    /* 体感 / 湿度 / 风速 / 气压：数值在上、标签在下的小瓦片，一行放得下几个就放几个 */
    .fp-weather-facts {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(70px, 1fr));
      gap: 6px;
    }

    .fp-weather-fact {
      display: grid;
      gap: 2px;
      padding: 7px 10px 8px;
      border-radius: 10px;
      background: color-mix(in srgb, var(--fp-surface-soft, var(--yd-surface-muted)) 80%, transparent);
    }

    .fp-weather-fact-value {
      font-size: 13px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      color: var(--fp-text, var(--primary-text-color, #212121));
    }

    .fp-weather-fact-label {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      font-size: 10.5px;
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
      white-space: nowrap;
    }

    .fp-weather-fact ha-icon {
      --mdc-icon-size: 12px;
      width: 12px;
      height: 12px;
    }

    /* 预报：日期 · 图标 · 高温 · 低温→高温的范围条 · 低温 · 降水 */
    .fp-forecast {
      display: grid;
      gap: 1px;
      padding-top: 8px;
      border-top: 1px dashed var(--yd-border);
    }

    /* 顺序与 HA 原生天气预报卡一致：低温 → 范围条 → 高温（条左冷右暖，数值方向要跟得上）。
       温度列按内容留宽：-30.6° 这种负两位数小数塞不进 26px，会和雨伞图标粘在一起 */
    .fp-forecast-day {
      display: grid;
      grid-template-columns: 36px 18px minmax(max-content, auto) minmax(0, 1fr) minmax(max-content, auto) 34px;
      align-items: center;
      gap: 6px;
      padding: 5px 6px;
      border-radius: 8px;
      font-size: 12px;
    }

    .fp-forecast-day:hover {
      background: color-mix(in srgb, var(--fp-accent) 8%, transparent);
    }

    .fp-forecast-date {
      font-size: 11.5px;
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
    }

    .fp-forecast-icon {
      --mdc-icon-size: 18px;
      width: 18px;
      height: 18px;
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
    }

    .fp-forecast-hi,
    .fp-forecast-lo {
      font-variant-numeric: tabular-nums;
    }

    .fp-forecast-hi {
      text-align: right;
      font-weight: 600;
      color: var(--fp-text, var(--primary-text-color, #212121));
    }

    .fp-forecast-lo {
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
    }

    /* 轨道是整周的温差范围，每天的条从低温画到高温：条在轨道上的位置就是这天冷暖的相对位置 */
    .fp-forecast-track {
      position: relative;
      height: 6px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--fp-surface-soft, var(--yd-surface-muted)) 85%, transparent);
    }

    .fp-forecast-bar {
      position: absolute;
      top: 0;
      bottom: 0;
      left: var(--fp-lo, 0%);
      width: var(--fp-hi, 0%);
      border-radius: 999px;
      background: linear-gradient(
        90deg,
        color-mix(in srgb, var(--info-color, #4da3ff) 85%, var(--fp-lit, #f6a400)),
        var(--fp-lit, #f6a400)
      );
    }

    .fp-forecast-rain {
      display: inline-flex;
      align-items: center;
      justify-self: end;
      gap: 2px;
      font-size: 10.5px;
      font-variant-numeric: tabular-nums;
      color: var(--info-color, #4da3ff);
      white-space: nowrap;
    }

    .fp-forecast-rain ha-icon {
      --mdc-icon-size: 12px;
      width: 12px;
      height: 12px;
    }

    /* 没有降水的那格留空，五列才对得齐 */
    .fp-forecast-cell {
      width: 34px;
    }

    /* ---------- 正在播放 ---------- */
    .fp-media-list {
      display: grid;
      gap: 6px;
    }

    .fp-media {
      display: grid;
      grid-template-columns: 48px minmax(0, 1fr);
      gap: 10px;
      align-items: center;
      padding: 8px;
      border-radius: 12px;
      background: color-mix(in srgb, var(--fp-surface-soft, var(--yd-surface-muted)) 60%, transparent);
    }

    .fp-media.is-playing {
      background: color-mix(in srgb, var(--fp-accent) 10%, transparent);
    }

    /* 封面本身是按钮：点开原生详情（音量以外的更多控制都在那里） */
    .fp-media-art-button {
      appearance: none;
      display: block;
      width: 48px;
      height: 48px;
      padding: 0;
      border: 0;
      border-radius: 10px;
      background: none;
      cursor: pointer;
    }

    .fp-media-art-button:focus-visible {
      outline: 2px solid var(--fp-accent);
      outline-offset: 2px;
    }

    .fp-media-art {
      width: 48px;
      height: 48px;
      border-radius: 10px;
      object-fit: cover;
      background: color-mix(in srgb, var(--fp-surface-soft, var(--yd-surface-muted)) 90%, transparent);
    }

    /* 没封面：用强调色到暖光的斜向渐变当占位，和灯具点亮是同一组颜色 */
    .fp-media-art.is-blank {
      display: grid;
      place-items: center;
      background: linear-gradient(
        135deg,
        color-mix(in srgb, var(--fp-accent) 24%, var(--fp-surface-raised, var(--yd-surface))) 0%,
        color-mix(in srgb, var(--fp-lit, #f6a400) 28%, var(--fp-surface-raised, var(--yd-surface))) 100%
      );
      color: var(--fp-accent);
    }

    .fp-media-art.is-blank ha-icon {
      --mdc-icon-size: 22px;
      width: 22px;
      height: 22px;
    }

    .fp-media-text {
      display: grid;
      gap: 2px;
      min-width: 0;
    }

    .fp-media-title {
      font-size: 13px;
      font-weight: 600;
      color: var(--fp-text, var(--primary-text-color, #212121));
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .fp-media-meta {
      font-size: 11.5px;
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .fp-media-progress-row {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: center;
      gap: 8px;
      margin-top: 2px;
    }

    .fp-media-progress {
      height: 4px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--fp-surface-soft, var(--yd-surface-muted)) 85%, transparent);
      overflow: hidden;
    }

    .fp-media-progress i {
      display: block;
      height: 100%;
      width: var(--fp-media-progress, 0%);
      border-radius: inherit;
      background: var(--fp-accent);
      transition: width 0.4s linear;
    }

    .fp-media-time {
      font-size: 10.5px;
      font-variant-numeric: tabular-nums;
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
      white-space: nowrap;
    }

    .fp-media-ctl {
      display: flex;
      align-items: center;
      gap: 2px;
      margin-top: 2px;
      min-width: 0;
    }

    .fp-media-ctl .fp-iconbtn.is-primary {
      color: var(--fp-accent);
    }

    .fp-media-ctl ha-icon {
      --mdc-icon-size: 16px;
      width: 16px;
      height: 16px;
    }

    /* 音量：原生 ha-slider，松手才发 volume_set，拖动过程中不刷服务 */
    .fp-media-vol {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex: 0 1 46%;
      min-width: 72px;
      max-width: 148px;
      margin-left: auto;
      font-size: 11px;
      font-variant-numeric: tabular-nums;
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
    }

    .fp-media-vol ha-icon {
      --mdc-icon-size: 14px;
      width: 14px;
      height: 14px;
      flex: 0 0 auto;
    }

    .fp-media-vol.is-static {
      flex: 0 0 auto;
    }

    .fp-media-slider {
      flex: 1 1 auto;
      width: 100%;
      min-width: 44px;
      height: 24px;
    }

    .fp-media-vol-num {
      min-width: 27px;
      text-align: right;
      font-size: 10.5px;
    }

    /* 只有状态没有控制的播放器（browse / search / group）：明说"仅查看"，别让人找一个不存在的播放键 */
    .fp-media-readonly {
      margin-left: auto;
      padding: 2px 7px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--fp-surface-soft, var(--yd-surface-muted)) 85%, transparent);
      font-size: 10.5px;
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
      white-space: nowrap;
    }

    /* ---------- 摄像头 ---------- */
    .fp-camera-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
      gap: 8px;
    }

    .fp-camera {
      appearance: none;
      position: relative;
      display: block;
      padding: 0;
      border: 1px solid var(--yd-border);
      border-radius: 12px;
      background: color-mix(in srgb, var(--fp-surface-soft, var(--yd-surface-muted)) 80%, transparent);
      overflow: hidden;
      cursor: pointer;
      transition: border-color 0.15s ease, transform 0.15s ease;
    }

    .fp-camera:hover {
      border-color: color-mix(in srgb, var(--fp-accent) 45%, var(--yd-border));
      transform: translateY(-1px);
    }

    .fp-camera:focus-visible {
      outline: 2px solid var(--fp-accent);
      outline-offset: 2px;
    }

    .fp-camera-frame {
      position: relative;
      display: block;
      aspect-ratio: 16 / 10;
      background: color-mix(in srgb, var(--fp-surface-soft, var(--yd-surface-muted)) 90%, transparent);
    }

    .fp-camera img {
      position: absolute;
      inset: 0;
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
      transition: opacity 0.25s ease, transform 0.25s ease;
    }

    .fp-camera.is-ok:hover img {
      transform: scale(1.03);
    }

    /* 刷新中旧帧压暗留在底下，新帧到了再亮起来 */
    .fp-camera.is-loading img {
      opacity: 0.3;
      filter: saturate(0.4);
    }

    .fp-camera.is-error img {
      display: none;
    }

    .fp-camera-placeholder {
      position: absolute;
      inset: 0;
      display: grid;
      place-content: center;
      justify-items: center;
      gap: 4px;
      font-size: 10.5px;
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
      background: color-mix(in srgb, var(--fp-surface-soft, var(--yd-surface-muted)) 85%, transparent);
    }

    .fp-camera-placeholder ha-icon {
      --mdc-icon-size: 20px;
      width: 20px;
      height: 20px;
    }

    .fp-camera.is-loading .fp-camera-placeholder ha-icon {
      animation: fp-camera-pulse 1.4s ease-in-out infinite;
    }

    .fp-camera-placeholder.is-error {
      color: var(--fp-danger, var(--error-color, #db4437));
    }

    @keyframes fp-camera-pulse {
      50% {
        opacity: 0.4;
      }
    }

    .fp-camera-meta {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 6px;
      padding: 5px 8px 6px;
    }

    .fp-camera-name {
      font-size: 11.5px;
      text-align: left;
      color: var(--fp-text, var(--primary-text-color, #212121));
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .fp-camera-time {
      flex: 0 0 auto;
      font-size: 10px;
      font-variant-numeric: tabular-nums;
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
      white-space: nowrap;
    }

    /* ---------- 能源 ---------- */
    .fp-energy {
      display: grid;
      gap: 10px;
    }

    /* 今日累计 / 当前功率两张统计卡并排：一个是"用了多少"，一个是"正在用多少"，分开才不混 */
    .fp-energy-summary {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
      gap: 6px;
    }

    .fp-energy-stat {
      display: grid;
      gap: 2px;
      padding: 9px 12px 10px;
      border-radius: 12px;
      background: color-mix(in srgb, var(--fp-accent) 10%, transparent);
    }

    .fp-energy-stat-label {
      font-size: 11px;
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
    }

    .fp-energy-stat-value {
      font-size: 18px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      color: var(--fp-text, var(--primary-text-color, #212121));
    }

    .fp-energy-stat-value.is-muted {
      font-size: 13px;
      font-weight: 500;
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
    }

    .fp-energy-group {
      display: grid;
      gap: 2px;
    }

    .fp-energy-group-label {
      padding: 0 4px 2px;
      font-size: 11.5px;
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
    }

    .fp-energy-row {
      appearance: none;
      display: grid;
      grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr) auto;
      align-items: center;
      gap: 8px;
      width: 100%;
      padding: 6px 8px;
      border: 0;
      border-radius: 10px;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
      transition: background 0.15s ease;
    }

    .fp-energy-row:hover {
      background: color-mix(in srgb, var(--fp-accent) 9%, transparent);
    }

    .fp-energy-row:focus-visible {
      outline: 2px solid var(--fp-accent);
      outline-offset: -2px;
    }

    .fp-energy-row.is-offline {
      opacity: 0.55;
    }

    .fp-energy-name {
      font-size: 12.5px;
      color: var(--fp-text, var(--primary-text-color, #212121));
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .fp-energy-bar {
      height: 6px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--fp-surface-soft, var(--yd-surface-muted)) 90%, transparent);
      overflow: hidden;
    }

    .fp-energy-bar i {
      display: block;
      height: 100%;
      width: var(--fp-energy, 0%);
      border-radius: inherit;
      background: var(--fp-accent);
      transition: width 0.4s ease;
    }

    .fp-energy-val {
      font-size: 12px;
      font-variant-numeric: tabular-nums;
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
      white-space: nowrap;
    }

    /* ---------- 历史事件：左侧时间轴（圆点 + 竖线）+ 域图标 + 名称/状态两行 ---------- */
    .fp-events {
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-height: 0;
    }

    .fp-events-window {
      padding: 0 4px;
      font-size: 11.5px;
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
    }

    .fp-events-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 1px;
    }

    .fp-event {
      position: relative;
      display: grid;
    }

    /* 竖线贯穿所有条目，首尾各截一半，圆点压在线上 */
    .fp-event::before {
      content: "";
      position: absolute;
      left: 9px;
      top: 0;
      bottom: 0;
      width: 1px;
      background: var(--yd-border);
    }

    .fp-event:first-child::before {
      top: 50%;
    }

    .fp-event:last-child::before {
      bottom: 50%;
    }

    .fp-event-dot {
      position: absolute;
      left: 6px;
      top: 50%;
      z-index: 1;
      width: 7px;
      height: 7px;
      margin-top: -3.5px;
      border-radius: 50%;
      background: var(--fp-accent);
      box-shadow: 0 0 0 2px color-mix(in srgb, var(--fp-accent) 18%, transparent);
    }

    .fp-event.is-static .fp-event-dot {
      background: var(--fp-text-muted, var(--secondary-text-color, #727272));
      box-shadow: 0 0 0 2px color-mix(in srgb, var(--fp-text-muted, var(--secondary-text-color, #727272)) 18%, transparent);
    }

    .fp-event-btn,
    .fp-event.is-static {
      display: grid;
      grid-template-columns: 28px minmax(0, 1fr) auto;
      align-items: center;
      gap: 8px;
      width: 100%;
      padding: 7px 8px 7px 22px;
      border: 0;
      border-radius: 10px;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
    }

    .fp-event-btn {
      appearance: none;
      cursor: pointer;
      transition: background 0.15s ease;
    }

    .fp-event-btn:hover {
      background: color-mix(in srgb, var(--fp-accent) 9%, transparent);
    }

    .fp-event-btn:focus-visible {
      outline: 2px solid var(--fp-accent);
      outline-offset: -2px;
    }

    .fp-event-icon {
      display: grid;
      place-items: center;
      width: 28px;
      height: 28px;
      border-radius: 9px;
      background: color-mix(in srgb, var(--fp-surface-soft, var(--yd-surface-muted)) 70%, transparent);
      color: var(--fp-accent);
    }

    .fp-event.is-static .fp-event-icon {
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
    }

    .fp-event-icon ha-icon {
      --mdc-icon-size: 15px;
      width: 15px;
      height: 15px;
    }

    .fp-event-body {
      display: grid;
      gap: 1px;
      min-width: 0;
    }

    .fp-event-name {
      font-size: 12.5px;
      font-weight: 600;
      color: var(--fp-text, var(--primary-text-color, #212121));
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .fp-event-state {
      font-size: 11.5px;
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .fp-event-time {
      align-self: start;
      margin-top: 2px;
      font-size: 11px;
      font-variant-numeric: tabular-nums;
      color: var(--fp-text-muted, var(--secondary-text-color, #727272));
      white-space: nowrap;
    }

    .fp-events-foot {
      display: flex;
      justify-content: flex-end;
      padding-top: 4px;
    }

    /* ---------- 窄卡：抽屉改成底部抽屉 ---------- */
    @container (max-width: 759px) {
      .fp-widgets {
        top: auto;
        right: 10px;
        left: 10px;
        bottom: 10px;
        width: auto;
        max-height: min(64%, 400px);
        animation-name: fp-widgets-up;
      }

      .fp-widgets.is-closing {
        animation-name: fp-widgets-down;
      }

      /* 底部抽屉顶部一道拉手，告诉用户这是从底下升上来的面板 */
      .fp-widgets::before {
        content: "";
        position: absolute;
        top: 6px;
        left: 50%;
        width: 36px;
        height: 4px;
        margin-left: -18px;
        border-radius: 999px;
        background: color-mix(in srgb, var(--fp-text-muted, var(--secondary-text-color, #727272)) 35%, transparent);
      }

      .fp-widgets-head {
        padding-top: 16px;
      }
    }

    /* 触屏：页签整条 44px 高，手指按得中 */
    @media (pointer: coarse) {
      .fp-widgets-tab {
        min-height: 44px;
      }

      .fp-media-slider {
        height: 32px;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .fp-widgets,
      .fp-widgets.is-closing {
        animation: none;
      }

      .fp-widgets-ink,
      .fp-camera img,
      .fp-media-progress i,
      .fp-energy-bar i {
        transition: none;
      }

      .fp-skeleton-circle,
      .fp-skeleton-line,
      .fp-skeleton-tile,
      .fp-widgets-tools .fp-iconbtn.is-busy svg,
      .fp-camera.is-loading .fp-camera-placeholder ha-icon {
        animation: none;
      }
    }
  `;
