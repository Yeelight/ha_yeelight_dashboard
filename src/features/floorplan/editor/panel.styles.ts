import { css } from "lit";

/** 编辑器面板样式：画布 SVG 用户单位必须带 px，否则整条声明在浏览器里失效。 */
export const floorplanEditorStyles = css`
:host { display: block; height: 100vh; background: var(--primary-background-color, #f5f5f5); color: var(--primary-text-color, #212121); }
.editor-shell { position: relative; display: flex; flex-direction: column; height: 100%; }
.topbar { display: flex; align-items: center; gap: 12px; padding: 8px 16px; border-bottom: 1px solid var(--divider-color, #e0e0e0); flex-wrap: wrap; }
.title { font-weight: 600; display: inline-flex; align-items: center; gap: 8px; }
.dirty { font-size: 11px; font-weight: 500; color: var(--accent-color, #ff9800); }
.topbar button, .side button { min-height: 32px; padding: 6px 14px; border: 1px solid var(--divider-color, #e0e0e0); border-radius: 6px; background: var(--card-background-color, #fff); color: inherit; cursor: pointer; font-size: 13px; }
/* 选中态只描边 + 2px 底条：填充色留给唯一的 CTA（AI 识别 / 一键匹配），不然页面上全是实心按钮分不清主次 */
.topbar button.active { border-color: var(--primary-color, #03a9f4); color: var(--primary-color, #03a9f4); box-shadow: inset 0 -2px 0 var(--primary-color, #03a9f4); background: color-mix(in srgb, var(--primary-color, #03a9f4) 8%, var(--card-background-color, #fff)); font-weight: 600; }
.topbar button kbd { margin-left: 6px; padding: 0 5px; border: 1px solid var(--divider-color, #e0e0e0); border-radius: 4px; font-size: 10px; line-height: 16px; color: var(--secondary-text-color, #5f6368); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.topbar button.primary, .side button.primary { border-color: var(--primary-color, #03a9f4); color: var(--primary-color, #03a9f4); }
.side button.danger { color: var(--error-color, #db4437); }
.topbar select { padding: 4px 8px; border: 1px solid var(--divider-color, #e0e0e0); border-radius: 4px; max-width: 220px; }
.similar-chips { display: inline-flex; gap: 4px; flex-wrap: wrap; align-items: center; }
/* 胶囊组的引导词：没有它，一排药丸看不出是"同尺寸家族"还是别的筛选 */
.similar-chips .chips-label { font-size: 11px; color: var(--secondary-text-color, #5f6368); margin-right: 2px; }
.similar-chips .chip { padding: 2px 8px; border-radius: 999px; font-size: 12px; border: 1px solid var(--divider-color, #e0e0e0); background: color-mix(in srgb, var(--primary-color, #03a9f4) 8%, var(--card-background-color, #fff)); color: inherit; cursor: pointer; }
.similar-chips .chip:hover { border-color: var(--primary-color, #03a9f4); color: var(--primary-color, #03a9f4); }
/* 「只看适合<房间>」：房间名单独一档字号，按钮再长也不会盖过主按钮的视觉重量 */
.topbar button .filter-room { margin-left: 4px; padding: 0 6px; border-radius: 999px; background: color-mix(in srgb, var(--primary-color, #03a9f4) 16%, transparent); font-size: 11px; }
.topbar button.active .filter-room { background: color-mix(in srgb, var(--primary-color, #03a9f4) 24%, transparent); }
.topbar button ha-icon { --mdc-icon-size: 16px; margin-right: 4px; vertical-align: -3px; }
.workspace { display: flex; flex: 1; min-height: 0; }
.canvas-wrap { position: relative; flex: 1 1 auto; display: flex; min-width: 0; min-height: 0; background: var(--fp-canvas, #111318); }
.floorplan-canvas { flex: 1 1 auto; min-width: 0; min-height: 0; touch-action: none; user-select: none; display: block; }
.canvas-wrap.is-space .floorplan-canvas { cursor: grab; }
.canvas-wrap.is-panning .floorplan-canvas { cursor: grabbing; }
.canvas-wrap.is-drawing .floorplan-canvas { cursor: crosshair; }
/* 画布左下缩放胶囊：和 Figma / excalidraw 一个位置，手不用离开画布 */
.zoom-pill { position: absolute; left: 12px; bottom: 12px; display: flex; align-items: center; gap: 2px; padding: 3px; border: 1px solid var(--divider-color, #e0e0e0); border-radius: 999px; background: var(--card-background-color, #fff); box-shadow: 0 2px 10px rgb(0 0 0 / 0.08); font-size: 12px; }
.zoom-pill button { min-width: 32px; height: 28px; padding: 0 9px; border: none; border-radius: 999px; background: transparent; color: var(--primary-text-color, #212121); cursor: pointer; font-size: 12px; font-variant-numeric: tabular-nums; }
.zoom-pill button:hover { background: var(--secondary-background-color, #f2f3f4); }
.zoom-pill .zoom-value { min-width: 48px; font-weight: 600; }
/* 画布左上：当前工具的一句话提示 */
/* 浮层用「卡片底 + 边框」而不是「文字色半透明」：暗色主题下文字色是浅色，
   半透明后变成浅底白字（对比度约 1.1:1），根本看不清。 */
.canvas-hint { position: absolute; left: 12px; top: 12px; padding: 6px 12px; border-radius: 999px; background: color-mix(in srgb, var(--fp-surface, #1b1e25) 92%, transparent); border: 1px solid var(--fp-line, #2f333b); color: var(--fp-on-surface, #e8eaed); font-size: 12px; pointer-events: none; max-width: 70%; line-height: 1.4; box-shadow: 0 2px 8px rgb(0 0 0 / 0.18); backdrop-filter: blur(6px); }
/* 空状态：没底图没房间时画布中央三选一，别给小白一片空白 */
.canvas-empty { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; background: var(--card-background-color, #fff); text-align: center; padding: 24px; }
.canvas-empty h2 { margin: 0; font-size: 20px; font-weight: 600; }
.canvas-empty p { margin: 0; font-size: 13px; color: var(--secondary-text-color, #5f6368); }
.canvas-empty .actions { display: flex; gap: 10px; margin-top: 8px; flex-wrap: wrap; justify-content: center; }
.canvas-empty .actions button { padding: 10px 18px; border-radius: 999px; font-size: 14px; cursor: pointer; border: 1px solid var(--divider-color, #e0e0e0); background: var(--card-background-color, #fff); color: inherit; }
.canvas-empty .actions button.primary { background: var(--primary-color, #03a9f4); border-color: transparent; color: var(--text-primary-color, #fff); font-weight: 600; }
.canvas-empty .foot { font-size: 12px; color: var(--secondary-text-color, #5f6368); }
/* 房间地面：比画布底亮一档、用中性色而不是强调色。
   用琥珀 5% 时地面几乎透明，12cm 墙带看着像悬空的黑条——
   平面图要先有"地"才有"墙"，这个层次不能省。 */
/* 地面带一层极淡的下投影：画布被压深之后，光靠墙线还是会让地面像贴在纸上，
   投影把主体托起来（与仪表盘 2D 同法）。 */
/* 注意：CSS filter 的长度在 SVG 用户空间里就是米——drop-shadow(0 1px 3px) 会变成
   3 米的糊边。仪表盘是浅色底、阴影几乎看不见所以没暴露；编辑器深色底上会直接糊。
   这里改用与米制无关的极淡内描边来托底，效果等价且不会有量纲陷阱。 */
.room-poly { fill: var(--fp-ground, #1d2129); fill-opacity: 1; stroke: var(--fp-muted, #9aa0a6); stroke-width: 1px; stroke-opacity: 0.35; vector-effect: non-scaling-stroke; cursor: pointer; transition: fill 120ms ease; }
.room-poly:hover { fill: var(--fp-ground-hover, #242935); stroke: var(--fp-select, #4da3ff); stroke-opacity: 0.85; }
.room-poly.selected { stroke: var(--fp-cta, #ffc56d); stroke-width: 2.5px; stroke-opacity: 1; fill: var(--fp-ground-selected, #2b3038); }
.room-poly.multi-selected { stroke: var(--fp-select, #4da3ff); stroke-width: 2px; stroke-opacity: 0.9; fill: var(--fp-ground-selected, #2b3038); stroke-dasharray: 6px 4px; }
.marquee { fill: var(--primary-color, #03a9f4); fill-opacity: 0.08; stroke: var(--primary-color, #03a9f4); stroke-width: 0.02px; stroke-dasharray: 0.1 0.06; pointer-events: none; }
.align-guide { stroke: var(--fp-guide, #f44336); stroke-width: 1.5px; stroke-dasharray: 6px 4px; vector-effect: non-scaling-stroke; pointer-events: none; }
/* 户外区域：绿灰底 + 虚线轮廓，和仪表盘 2D 一致 */
.room-poly.outdoor { fill: #2a3229; stroke-dasharray: 6px 4px; }
.room-vertex { fill: var(--accent-color, #ff9800); cursor: move; }
/* 房名与面积/灯数：文字自带一圈与地面同色的描边当光晕。
   吸顶灯几乎总装在房间正中，正好压在房名上；用 paint-order: stroke 给文字描边，
   比估算一个底衬矩形可靠（文字宽度/行高估算必然偏，实测会飘到文字下面）。 */
.room-label { text-anchor: middle; fill: var(--fp-on-surface, #e8eaed); pointer-events: none; paint-order: stroke; stroke: var(--fp-ground, #1d2129); stroke-width: var(--fp-label-halo, 0.03); stroke-linejoin: round; }
/* 面积/灯数：比房名小一号、压一档亮度，读者先看房名再看数字 */
.room-meta { text-anchor: middle; fill: var(--fp-muted, #9aa0a6); pointer-events: none; paint-order: stroke; stroke: var(--fp-ground, #1d2129); stroke-width: var(--fp-label-halo, 0.03); stroke-linejoin: round; font-variant-numeric: tabular-nums; }
.room-meta.lit { fill: var(--fp-lit, #f6a400); }
/* 亮灯房间：地面一层极淡暖色，光晕由 radialGradient 叠加，不做满屋渐变 */
.room-poly.lit { fill: var(--fp-ground-lit, #2e2a22); }
.room-glow { pointer-events: none; }
/* 米制网格：垫在最底层，不能抢房间轮廓的注意力。
   线宽由 svg 根下发的 --fp-w-* 决定，不在这里写死。 */
.canvas-grid .grid-line { stroke: var(--fp-line, #2f333b); stroke-width: var(--fp-w-hair, 0.008); stroke-opacity: 0.5; }
.canvas-grid .grid-line.major { stroke-width: var(--fp-w-thin, 0.012); stroke-opacity: 0.85; }
/* 地面上那层网格：地面不透明，不补这一层就只剩房间外面一圈网格，
   平面图失去"图纸"的连续感。压到一半浓度，够看出格距又不干扰家具与文字。 */
.fp-grid-on-floor { opacity: 0.5; }
/* 墙体带：12cm 真实墙厚填色，转角自然实心。
   深色壳里不能用 3D 那档浅米白——它不透明铺在近黑画布上就是一圈发光边框。
   这里用 --fp-wall-2d（比地面亮两档的石材灰）+ 更亮一档的截面描边，
   既读得出"墙比地高"，又不会把房间里的家具和文字压掉。 */
.wall-band { fill: var(--fp-wall-2d, #4b515b); stroke: var(--fp-wall-edge, #757d88); stroke-width: var(--fp-w-edge, 0.008); stroke-linejoin: round; }
.wall-band.is-outdoor { fill: var(--fp-muted, #9aa0a6); }
.wall-rail { stroke: var(--fp-muted, #9aa0a6); stroke-width: var(--fp-w-mid, 0.015); stroke-opacity: 0.7; stroke-linecap: round; }
/* 外框尺寸标注：建筑图那种细线 + 小字，弱于房间轮廓 */
.canvas-dims .dim-line { stroke: var(--fp-muted, #9aa0a6); stroke-opacity: 0.75; stroke-width: var(--fp-w-hair, 0.008); }
.canvas-dims .dim-text { text-anchor: middle; fill: var(--fp-muted, #9aa0a6); font-variant-numeric: tabular-nums; }
.drawing-line { stroke: var(--primary-color, #03a9f4); stroke-dasharray: 0.2px 0.15px; fill: none; vector-effect: non-scaling-stroke; stroke-width: 2px; }
.edge-length { text-anchor: middle; fill: var(--primary-color, #03a9f4); font-weight: 600; paint-order: stroke; stroke: var(--card-background-color, #fff); stroke-width: 3px; pointer-events: none; }
.drawing-start { fill: none; stroke: var(--accent-color, #ff9800); stroke-width: 2px; vector-effect: non-scaling-stroke; }
.snap-line { stroke: var(--accent-color, #ff9800); stroke-dasharray: 4px 4px; stroke-width: 1.5px; vector-effect: non-scaling-stroke; }
.snap-dot { fill: var(--accent-color, #ff9800); }
.drawing-dot, .calibration-dot { fill: var(--accent-color, #ff9800); }
.calibration-line { stroke: var(--accent-color, #ff9800); stroke-width: 0.04px; }
/* 构件四态：hover / 单选 / 多选 / 多选主选。
   用 vector-effect: non-scaling-stroke 让描边"屏幕恒定"——SVG 里 stroke-width 走用户单位，
   0.03px 在 12m 宽的 viewBox 缩到 300px 宽时只剩 0.75 屏幕像素，选中等于看不见。
   颜色统一走 Yeelight 主题 token：--fp-cta 主色（琥珀）、--fp-select 强调色、--fp-guide 错误色。 */
:host {
  --fp-cta: var(--primary-color, #ffc56d);
  --fp-select: var(--accent-color, #4da3ff);
  --fp-guide: var(--error-color, #f44336);
  --fp-surface: var(--card-background-color, #1b1e25);
  --fp-on-surface: var(--primary-text-color, #e8eaed);
  --fp-muted: var(--secondary-text-color, #9aa0a6);
  --fp-line: var(--divider-color, #2f333b);
  /* 3D 调色板：scene-3d 的 readPalette() 只认这几个变量，读不到就落灰白兜底。
     仪表盘户型卡是在自己的 .card 里按浅色主题派生的；编辑器是深色壳，
     缺这几个变量时 3D 弹窗就是一屋子灰盒子——和仪表盘上的立体效果完全两回事。
     这里给一组显式值：米白墙、暖木地板、深色舞台背景，暗色壳里也读得出材质。 */
  --fp-room: #e6dfd2;
  --fp-wall-solid: #dbd5c9;
  /* 2D 墙带专用色：不能直接用 --fp-wall-solid。
     那一档是给 3D 光照准备的浅米白（亮度 0.85），不透明铺在深色画布（亮度 0.07）上
     会变成一圈发光的边框，把房间轮廓和家具全压住。
     深色图纸里墙要比地面亮两档、但停在"石材灰"上：够读出墙厚于地面，又不抢文字。 */
  --fp-wall-2d: #5c6470;
  /* 墙体截面描边：比墙带**暗**一档，勾出边界。
     方向必须和填充相反——亮填充 + 暗描边读作"一块实体石头"；
     反过来（暗填充 + 亮描边）在深色底上就是一圈发光框，墙会飘起来。
     仪表盘 2D 的 .fp-wall 正是这个关系（fill 取 wall-solid，stroke 混深色）。 */
  --fp-wall-edge: #363c46;
  --fp-fill: #a49b8e;
  --fp-canvas: #111318;
  --fp-stage: #262a32;
  /* 地面层次：画布底最暗 → 房间地面 → 悬停/选中更亮，墙带再压在最上面。
     三档必须拉开：原先地面 #1d2129 与画布 #111318 差不到一档明度，
     截图上房间和画布外的空白分不出来，整张图只剩一圈墙框、没有"地"。
     现在的差值与仪表盘 2D 的 room/canvas 关系一致（约 8% 明度差）。 */
  --fp-ground: #242932;
  --fp-ground-hover: #2c323c;
  --fp-ground-selected: #333a45;
  --fp-ground-lit: #322b21;
  --fp-window: #9fc4d8;
  --fp-lit: var(--yl-warm, #f6a400);
}
.fixture { cursor: move; }
.fixture:hover .door-cut, .fixture:hover .win-cut { stroke: var(--fp-select); stroke-opacity: 0.55; }
.fixture:hover .door-leaf, .fixture:hover .door-arc { stroke: var(--fp-select); }
.fixture:hover .win-frame, .fixture:hover .win-leaf, .fixture:hover .win-arc { stroke: var(--fp-select); }
.fixture.selected .door-leaf, .fixture.selected .door-arc { stroke: var(--fp-select); stroke-width: 2.5px; vector-effect: non-scaling-stroke; }
.fixture.selected .win-frame, .fixture.selected .win-leaf, .fixture.selected .win-arc { stroke: var(--fp-select); stroke-width: 2.5px; vector-effect: non-scaling-stroke; }
.fixture.selected .fp-furniture-line { stroke: var(--fp-select); stroke-opacity: 1; stroke-width: 2px; vector-effect: non-scaling-stroke; }
/* 选中态的"外框"用 halo：SVG 里 filter 的模糊半径走用户单位（2px = 2m），不可用。 */
.fixture.selected .door-hit, .fixture.selected .win-hit { stroke: var(--fp-select); stroke-opacity: 0.18; stroke-width: 10px; vector-effect: non-scaling-stroke; }
.fixture.multi-selected .door-leaf, .fixture.multi-selected .door-arc,
.fixture.multi-selected .win-frame, .fixture.multi-selected .win-leaf,
.fixture.multi-selected .fp-furniture-line { stroke: var(--fp-select); stroke-opacity: 0.85; }
.door-hit, .win-hit { stroke: transparent; stroke-width: 14px; vector-effect: non-scaling-stroke; }
/* 门洞/窗洞是把墙体抹掉，抹掉的区域露出的是房间地面，不是卡片底色。
   用 --fp-surface 会在墙上留下一条比地面暗的缺口，看着像墙被抠掉一块。 */
.door-cut, .win-cut { stroke: var(--fp-ground); stroke-width: 0.1px; stroke-linecap: butt; }
.door-leaf { stroke: var(--fp-on-surface); stroke-opacity: 0.72; stroke-width: 0.035px; }
.door-arc { fill: none; stroke: var(--fp-on-surface); stroke-opacity: 0.45; stroke-width: 0.02px; stroke-dasharray: 0.06 0.05; }
/* 窗不用饱和蓝——那是 UI 强调色，画在平面图上像贴了一条蓝色胶带。
   改成与墙同色系的细线，靠"墙体被挖开"的留白表达窗（与仪表盘 2D 一致）。 */
.win-frame { stroke: var(--fp-window, #9fc4d8); stroke-width: 0.05px; stroke-linecap: round; stroke-opacity: 0.92; }
.win-leaf { stroke: var(--fp-window, #9fc4d8); stroke-width: 0.03px; stroke-opacity: 0.7; }
.win-arc { fill: none; stroke: var(--fp-window, #9fc4d8); stroke-opacity: 0.4; stroke-width: 0.02px; stroke-dasharray: 0.05 0.05; }
.fixture-label { text-anchor: middle; fill: var(--fp-on-surface); fill-opacity: 0.8; paint-order: stroke; stroke: var(--fp-surface); stroke-width: 2px; stroke-opacity: 0.85; pointer-events: none; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
/* 家具缩放手柄：四角等比、四边单轴、正上方旋转。屏幕恒定半径，任何缩放下都好抓。 */
.furniture-handle { fill: var(--fp-surface); stroke: var(--fp-select); stroke-width: 2px; vector-effect: non-scaling-stroke; cursor: pointer; }
.furniture-handle:hover { fill: var(--fp-select); }
.furniture-handle.rotate { fill: var(--fp-cta); stroke: var(--fp-surface); cursor: grab; }
/* 放置预览：落地是主色虚线，落在墙上才能放（否则红虚线提示"这里放不了"） */
.place-preview { fill: none; stroke-width: 2px; stroke-dasharray: 6px 4px; vector-effect: non-scaling-stroke; pointer-events: none; }
.place-preview.ok { stroke: var(--fp-cta); }
.place-preview.blocked { stroke: var(--fp-guide); }

.fixture rect { fill: var(--divider-color, #e0e0e0); fill-opacity: 0.55; }
/* 家具/设备符号与仪表盘 2D 同一套（plan-2d），编辑器里所见即所得 */
.fixture .fp-furniture-line { fill: none; stroke: var(--primary-text-color, #212121); stroke-opacity: 0.42; }
.fixture .fp-furniture-dot { fill: var(--primary-text-color, #212121); fill-opacity: 0.55; }
.fixture .fp-device { fill: color-mix(in srgb, var(--primary-color, #03a9f4) 18%, transparent); fill-opacity: 1; stroke: var(--primary-color, #03a9f4); stroke-width: 0.012px; }
.fixture .fp-device-key, .fixture .fp-device-dot { fill: var(--primary-color, #03a9f4); fill-opacity: 1; }
.fixture .fp-device-screen { fill: #1f2733; fill-opacity: 1; }
.fixture .fp-device-wave, .fixture .fp-device-line { fill: none; stroke: var(--primary-color, #03a9f4); stroke-width: 0.012px; }
.save-hint { margin: 0; font-size: 12px; color: var(--secondary-text-color, #727272); line-height: 1.6; }
.warn { margin: 0; padding-left: 8px; border-left: 3px solid var(--warning-color, #f39c12); font-size: 12px; color: var(--primary-text-color, #212121); line-height: 1.6; }
.fixture.orphan circle { fill: var(--warning-color, #f39c12); fill-opacity: 0.85; stroke: none; }
.fixture.orphan .orphan-cross { stroke: var(--warning-color, #f39c12); stroke-width: 0.03px; }
/* 顶部引导进度：2px 细条 + 一句话，占位只有一个按钮高度。 */
.topbar-progress { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; color: var(--fp-muted, #9aa0a6); }
.topbar-progress-track { display: inline-block; width: 90px; height: 3px; border-radius: 999px; background: color-mix(in srgb, var(--fp-muted, #9aa0a6) 30%, transparent); overflow: hidden; }
.topbar-progress-track > span { display: block; height: 100%; border-radius: 999px; background: var(--fp-cta, #ffc56d); transition: width 240ms cubic-bezier(0.2, 0, 0, 1); }
.topbar-progress-text { white-space: nowrap; }
.ai-settings { font-size: 13px; }
.ai-settings summary { cursor: pointer; padding: 4px 0; color: var(--primary-color, #03a9f4); }
.ai-settings label { display: block; margin: 8px 0 2px; font-size: 12px; }
.ai-settings input, .ai-settings select { width: 100%; box-sizing: border-box; padding: 4px 6px; border: 1px solid var(--divider-color, #e0e0e0); border-radius: 6px; background: var(--card-background-color, #fff); color: inherit; font-size: 13px; }
.ai-settings .hint { margin: 6px 0 0; font-size: 12px; color: var(--secondary-text-color, #727272); line-height: 1.5; }
.ai-settings .hint.warn { color: var(--warning-color, #f39c12); }
/* 侧栏分三段：头部（楼层 + 工具）固定、中部属性区滚动、底部保存条固定。
   以前整列共用一个 overflow-y，滚到最底下才发现保存按钮，改一点东西还要再滚回去。 */
.side { position: relative; width: 296px; border-left: 1px solid var(--fp-line, #2f333b); display: flex; flex-direction: column; min-height: 0; background: var(--fp-surface, #1b1e25); }
.side-head { flex: 0 0 auto; display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--fp-line, #2f333b); }
.side-tools { display: flex; gap: 4px; }
.side-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 10px 12px; display: flex; flex-direction: column; gap: 10px; }
.side-foot { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-top: 1px solid var(--fp-line, #2f333b); background: var(--fp-surface, #1b1e25); }
/* 楼层：一行搞定。原先是「每层一颗胶囊 + 新建 + 删除」两行，一层户型就占掉 70px 高度 */
.floor-row { display: flex; align-items: center; gap: 6px; }
.floor-icon { --mdc-icon-size: 18px; color: var(--fp-muted, #9aa0a6); flex: 0 0 auto; }
.floor-row select { flex: 1 1 auto; min-width: 0; }
.side .icon-btn { display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; width: 32px; min-height: 32px; padding: 0; border: 1px solid var(--fp-line, #2f333b); border-radius: 8px; background: transparent; color: var(--fp-on-surface, #e8eaed); cursor: pointer; }
.side .icon-btn ha-icon { --mdc-icon-size: 18px; }
.side .icon-btn:hover { background: color-mix(in srgb, var(--fp-on-surface, #e8eaed) 8%, transparent); }
.side .icon-btn.active { border-color: var(--fp-cta, #ffc56d); color: var(--fp-cta, #ffc56d); background: color-mix(in srgb, var(--fp-cta, #ffc56d) 12%, transparent); }
.side .icon-btn.danger { border-color: color-mix(in srgb, var(--fp-guide, #f44336) 55%, transparent); color: var(--fp-guide, #f44336); }
.side button.ghost { border-color: var(--fp-line, #2f333b); background: transparent; }
.side .grow { flex: 1 1 auto; }
.side .dirty-dot { flex: 0 0 auto; font-size: 11px; color: var(--fp-cta, #ffc56d); white-space: nowrap; }
.side .dirty-dot::before { content: ""; display: inline-block; width: 6px; height: 6px; margin-right: 5px; border-radius: 50%; background: currentColor; vertical-align: 1px; }

/* 属性行：标签在上、控件在下，行距比裸 label 紧一点，一屏能多看一项 */
.field-label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--fp-muted, #9aa0a6); }
.field-label > input, .field-label > select { color: var(--fp-on-surface, #e8eaed); }
.side button.subtle { border-style: dashed; color: var(--fp-muted, #9aa0a6); font-size: 12px; }
.side button.subtle:hover { color: var(--fp-on-surface, #e8eaed); border-color: var(--fp-on-surface, #e8eaed); }
.group-title .tip { margin-left: 6px; }

/* 空态：没有选中项时不是留白，而是告诉用户"这里能改什么" */
.empty-state { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 28px 8px; text-align: center; color: var(--fp-muted, #9aa0a6); }
.empty-state ha-icon { --mdc-icon-size: 26px; opacity: 0.55; }
.empty-title { margin: 4px 0 0; font-size: 13px; font-weight: 600; color: var(--fp-on-surface, #e8eaed); }
.empty-hint { margin: 0; font-size: 12px; line-height: 1.7; max-width: 232px; }
.empty-stats { display: flex; gap: 10px; margin-top: 6px; font-size: 11px; }
.empty-stats span { padding: 2px 8px; border-radius: 999px; background: color-mix(in srgb, var(--fp-on-surface, #e8eaed) 7%, transparent); }

/* 下一步：空态里唯一带 CTA 的整块按钮，一次只提示一件事 */
.next-step { display: flex; align-items: center; gap: 10px; width: 100%; padding: 10px 12px; border: 1px solid color-mix(in srgb, var(--fp-cta, #ffc56d) 42%, transparent); border-radius: 10px; background: color-mix(in srgb, var(--fp-cta, #ffc56d) 10%, transparent); color: var(--fp-on-surface, #e8eaed); text-align: left; cursor: pointer; }
.next-step:hover { background: color-mix(in srgb, var(--fp-cta, #ffc56d) 17%, transparent); }
.next-step-tag { flex: 0 0 auto; padding: 1px 7px; border-radius: 999px; background: var(--fp-cta, #ffc56d); color: #241a05; font-size: 10px; font-weight: 700; letter-spacing: 0.03em; }
.next-step-text { flex: 1 1 auto; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.next-step-label { font-size: 13px; font-weight: 600; }
.next-step-hint { font-size: 11px; color: var(--fp-muted, #9aa0a6); line-height: 1.5; }
.next-step ha-icon { --mdc-icon-size: 16px; color: var(--fp-cta, #ffc56d); flex: 0 0 auto; }

/* 问号提示：长句说明收进悬浮气泡，侧栏只留参数本身 */
.tip { display: inline-flex; align-items: center; margin-left: 4px; color: var(--fp-muted, #9aa0a6); cursor: help; vertical-align: -1px; }
.tip ha-icon { --mdc-icon-size: 14px; }
.tip:hover { color: var(--fp-cta, #ffc56d); }

/* 设置弹层：盖住属性区，顶部分栏切换，关掉回到属性面板 */
.sheet { position: absolute; inset: 0; display: flex; flex-direction: column; background: var(--fp-surface, #1b1e25); z-index: 5; }
.sheet-head { flex: 0 0 auto; display: flex; align-items: center; gap: 6px; padding: 8px 10px; border-bottom: 1px solid var(--fp-line, #2f333b); }
.sheet-tabs { flex: 1 1 auto; display: flex; gap: 2px; }
.side button.sheet-tab { display: inline-flex; align-items: center; gap: 5px; flex: 1 1 auto; justify-content: center; min-height: 30px; padding: 4px 8px; border: 1px solid transparent; border-radius: 7px; background: transparent; color: var(--fp-muted, #9aa0a6); font-size: 12px; cursor: pointer; }
.side button.sheet-tab ha-icon { --mdc-icon-size: 15px; }
.side button.sheet-tab:hover { background: color-mix(in srgb, var(--fp-on-surface, #e8eaed) 7%, transparent); }
.side button.sheet-tab.active { border-color: var(--fp-line, #2f333b); background: color-mix(in srgb, var(--fp-cta, #ffc56d) 12%, transparent); color: var(--fp-cta, #ffc56d); font-weight: 600; }
.sheet-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
.sheet-section { display: flex; flex-direction: column; gap: 8px; }
.sheet-note { margin: 2px 0 0; font-size: 11px; line-height: 1.65; color: var(--fp-muted, #9aa0a6); }
.slider-label-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.slider-label-row > input[type="range"] { flex: 1 1 auto; min-width: 0; }
.field-row { display: flex; gap: 6px; }
.field-row > * { flex: 1 1 0; min-width: 0; }
.side .field-row .file-label { display: flex; align-items: center; justify-content: center; gap: 6px; min-height: 32px; padding: 0 8px; font-size: 13px; }
.side .field-row button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
.side .field-row ha-icon { --mdc-icon-size: 16px; }
.side button.primary.wide, .side button.wide { display: inline-flex; align-items: center; justify-content: center; gap: 6px; width: 100%; }
.side button ha-icon { --mdc-icon-size: 16px; }
/* .side label 是「标签在上、控件在下」的竖排；横排行必须提高一级特异性压回横排 */
.side .select-row { display: flex; flex-direction: row; align-items: center; gap: 8px; font-size: 12px; }
.select-row > span { flex: 0 0 auto; color: var(--fp-muted, #9aa0a6); }
.select-row select { flex: 1 1 auto; min-width: 0; }
/* 滑杆三段式：左标签、中间滑轨、右数值。数值定宽，拖动时不会把标签挤得跳来跳去 */
.side .slider-row { display: grid; grid-template-columns: 52px 1fr 48px; align-items: center; gap: 8px; font-size: 12px; }
.slider-label { color: var(--fp-muted, #9aa0a6); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.slider-value { text-align: right; font-variant-numeric: tabular-nums; color: var(--fp-on-surface, #e8eaed); }
.actions-row { display: flex; gap: 6px; }
.group { display: flex; flex-direction: column; gap: 8px; padding: 10px; border: 1px solid var(--fp-line, #2f333b); border-radius: 10px; background: color-mix(in srgb, var(--fp-on-surface, #e8eaed) 3%, transparent); }
.group-title { font-weight: 600; font-size: 12px; letter-spacing: 0.04em; text-transform: uppercase; color: var(--fp-muted, #9aa0a6); }
.side button:focus-visible, .topbar button:focus-visible { outline: 2px solid var(--fp-select, #4da3ff); outline-offset: 2px; }
.side button:disabled, .topbar button:disabled { opacity: 0.45; cursor: default; }
.side input:focus-visible, .side select:focus-visible { outline: 2px solid var(--fp-select, #4da3ff); outline-offset: 1px; }
.side input[type="range"] { accent-color: var(--fp-cta, #ffc56d); }
.side input[type="checkbox"] { accent-color: var(--fp-cta, #ffc56d); }
.topbar select, .side select { background: var(--fp-surface, #1b1e25); color: var(--fp-on-surface, #e8eaed); border-color: var(--fp-line, #2f333b); }
.side input:not([type="range"]):not([type="checkbox"]) { background: var(--fp-surface, #1b1e25); color: var(--fp-on-surface, #e8eaed); border-color: var(--fp-line, #2f333b); }
.side label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
.side label.checkbox { flex-direction: row; align-items: center; gap: 8px; margin: 8px 0 2px; cursor: pointer; }
.side label.checkbox input { margin: 0; }
.side input, .side select { min-height: 32px; padding: 6px 9px; border: 1px solid var(--divider-color, #e0e0e0); border-radius: 6px; font-size: 13px; }
.side input[type="range"] { min-height: 0; padding: 0; border: none; }
.file-label { position: relative; overflow: hidden; border: 1px dashed var(--divider-color, #e0e0e0); border-radius: 6px; padding: 8px; text-align: center; cursor: pointer; }
.file-label input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.file-label.ai.dimmed { opacity: 0.55; }
.floor-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
.floor-tabs button { padding: 4px 10px; }
.floor-tabs button.active { border-color: var(--primary-color, #03a9f4); color: var(--primary-color, #03a9f4); font-weight: 600; background: color-mix(in srgb, var(--primary-color, #03a9f4) 8%, var(--card-background-color, #fff)); }
/* 新手引导清单：每步是按钮（点了切工具/选中对象），done 项划线弱化，让用户一眼看到"现在第几步、下一步点哪"。 */
.flow-guide-box { margin-top: auto; border: 1px solid var(--fp-line, #2f333b); border-radius: 10px; background: var(--fp-surface, #1b1e25); }
.flow-guide-box > summary { display: flex; flex-direction: column; gap: 6px; padding: 8px 10px; cursor: pointer; list-style: none; font-size: 12px; }
.flow-guide-box > summary::-webkit-details-marker { display: none; }
.guide-progress-text { font-weight: 600; }
.guide-now { color: var(--fp-muted, #9aa0a6); }
.guide-bar { height: 3px; border-radius: 999px; background: color-mix(in srgb, var(--fp-muted, #9aa0a6) 28%, transparent); overflow: hidden; }
.guide-bar > span { display: block; height: 100%; background: var(--fp-cta, #ffc56d); transition: width 240ms cubic-bezier(0.2, 0, 0, 1); }
.flow-guide { margin: 0; padding: 6px; list-style: none; border: 1px solid var(--divider-color, #e0e0e0); border-radius: 8px; background: var(--card-background-color, #fff); display: flex; flex-direction: column; gap: 2px; }
.side button.guide-step { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px; border: none; border-radius: 6px; background: transparent; color: var(--primary-text-color, #212121); text-align: left; font-size: 12px; cursor: pointer; line-height: 1.4; }
.guide-step:hover { background: var(--secondary-background-color, #f2f3f4); }
.guide-index { flex: 0 0 18px; height: 18px; border-radius: 50%; background: var(--fp-cta, #ffc56d); color: #241a05; font-size: 11px; line-height: 18px; text-align: center; }
.guide-text { flex: 1 1 auto; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.guide-label { line-height: 1.4; }
.guide-hint { font-size: 11px; color: var(--secondary-text-color, #5f6368); line-height: 1.4; }
.flow-guide li.current .guide-step { min-height: 44px; background: color-mix(in srgb, var(--primary-color, #03a9f4) 10%, var(--card-background-color, #fff)); }
.flow-guide li.current .guide-index { box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary-color, #03a9f4) 25%, transparent); }
.flow-guide li.current .guide-label { font-weight: 600; }
.guide-check { color: var(--success-color, #4caf50); font-weight: 700; flex: 0 0 auto; }
.flow-guide li.done .guide-step { color: var(--secondary-text-color, #727272); }
.flow-guide li.done .guide-label { text-decoration: line-through; text-decoration-color: var(--success-color, #4caf50); }
.flow-guide li.done .guide-index { background: var(--success-color, #4caf50); }
.side .message { flex: 0 0 auto; margin: 0 12px 10px; padding: 8px 10px; border-radius: 6px; background: color-mix(in srgb, var(--accent-color, #ff9800) 12%, var(--card-background-color, #fff)); border-left: 3px solid var(--accent-color, #ff9800); font-size: 12px; color: var(--primary-text-color, #212121); white-space: pre-wrap; line-height: 1.5; }
.side .message.busy { border-left-color: var(--primary-color, #03a9f4); background: color-mix(in srgb, var(--primary-color, #03a9f4) 10%, var(--card-background-color, #fff)); }
.hint { font-size: 11px; color: var(--fp-muted, #9aa0a6); line-height: 1.6; }
/* 右键菜单：三段式（对象操作 / 属性与关联 / 编辑器级），最多 5 项一段，扫一眼就能选。 */
.context-menu {
  position: absolute;
  z-index: 40;
  min-width: 220px;
  padding: 6px;
  border-radius: 10px;
  border: 1px solid var(--fp-line, #2f333b);
  /* 实心底：菜单里有快捷键提示这种小字，96% 半透明会让 HA 背景的装饰图案透上来，
     读起来像字被划了一道。浮层不追求通透，清楚比好看重要。 */
  background: var(--fp-surface, #1b1e25);
  box-shadow: 0 12px 32px rgb(0 0 0 / 0.45);
  font-size: 13px;
}
.context-menu .context-sep { height: 1px; margin: 4px 0; background: var(--fp-line, #2f333b); }
.context-menu .context-title { padding: 6px 10px 2px; font-size: 11px; letter-spacing: 0.04em; text-transform: uppercase; color: var(--fp-muted, #9aa0a6); }
.context-menu button { display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 10px; border: none; border-radius: 6px; background: transparent; color: var(--fp-on-surface, #e8eaed); font-size: 13px; text-align: left; cursor: pointer; }
.context-menu button:hover { background: color-mix(in srgb, var(--fp-select, #4da3ff) 16%, transparent); }
.context-menu button.danger { color: var(--fp-guide, #f44336); }
.context-menu button:disabled { opacity: 0.4; cursor: default; }
.context-menu ha-icon { --mdc-icon-size: 18px; color: var(--fp-muted, #9aa0a6); }
.context-menu button.danger ha-icon { color: inherit; }
.context-menu .context-item { align-items: center; }
.context-menu .context-icon { display: inline-flex; width: 18px; justify-content: center; flex: 0 0 18px; }
.context-menu .context-label { flex: 1 1 auto; }
.context-menu .context-hint { margin-left: auto; font-size: 11px; color: var(--fp-muted, #9aa0a6); }

/* 设备绑定面板：推荐胶囊 + 已绑定卡片。目标是一眼看出"这台该绑谁"，而不是在一个长下拉里翻。 */
.row { display: flex; gap: 6px; flex-wrap: wrap; }
.row button { flex: 1 1 auto; }
.side button.wide { width: 100%; margin: 6px 0; }
.import-json summary { font-size: 12px; color: var(--secondary-text-color, #5f6368); cursor: pointer; padding: 4px 0; }
.import-json .file-label { margin-top: 6px; }
.side button.primary { background: var(--primary-color, #03a9f4); color: var(--text-primary-color, #fff); border-color: transparent; }
.recommend-label { font-size: 11px; color: var(--fp-muted, #9aa0a6); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chips .chip {
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--primary-color, #03a9f4) 40%, transparent);
  background: color-mix(in srgb, var(--primary-color, #03a9f4) 10%, transparent);
  color: var(--primary-text-color, #212121);
  font-size: 12px;
  cursor: pointer;
}
.chips .chip:hover { background: color-mix(in srgb, var(--primary-color, #03a9f4) 20%, transparent); }
.bound-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--state-good-color, #26a269) 45%, transparent);
  background: color-mix(in srgb, var(--state-good-color, #26a269) 8%, transparent);
}
.bound-card .bound-name { font-size: 13px; font-weight: 600; }
.bound-card .bound-meta { font-size: 11px; color: var(--fp-muted, #9aa0a6); }
.bound-card button { align-self: flex-start; margin-top: 2px; background: none; border: none; padding: 0; cursor: pointer; font-size: 12px; }
`;
