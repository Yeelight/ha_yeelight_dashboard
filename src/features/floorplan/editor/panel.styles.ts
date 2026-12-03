import { css } from "lit";

/** 编辑器面板样式：画布 SVG 用户单位必须带 px，否则整条声明在浏览器里失效。 */
export const floorplanEditorStyles = css`
:host { display: block; height: 100vh; background: var(--primary-background-color, #f5f5f5); color: var(--primary-text-color, #212121); }
.editor-shell { display: flex; flex-direction: column; height: 100%; }
.topbar { display: flex; align-items: center; gap: 12px; padding: 8px 16px; border-bottom: 1px solid var(--divider-color, #e0e0e0); flex-wrap: wrap; }
.title { font-weight: 600; display: inline-flex; align-items: center; gap: 8px; }
.dirty { font-size: 11px; font-weight: 500; color: var(--accent-color, #ff9800); }
.topbar button, .side button { padding: 4px 12px; border: 1px solid var(--divider-color, #e0e0e0); border-radius: 6px; background: var(--card-background-color, #fff); color: inherit; cursor: pointer; font-size: 13px; }
/* 选中态只描边 + 2px 底条：填充色留给唯一的 CTA（AI 识别 / 一键匹配），不然页面上全是实心按钮分不清主次 */
.topbar button.active { border-color: var(--primary-color, #03a9f4); color: var(--primary-color, #03a9f4); box-shadow: inset 0 -2px 0 var(--primary-color, #03a9f4); background: color-mix(in srgb, var(--primary-color, #03a9f4) 8%, var(--card-background-color, #fff)); font-weight: 600; }
.topbar button kbd { margin-left: 6px; padding: 0 5px; border: 1px solid var(--divider-color, #e0e0e0); border-radius: 4px; font-size: 10px; line-height: 16px; color: var(--secondary-text-color, #5f6368); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.topbar button.primary, .side button.primary { border-color: var(--primary-color, #03a9f4); color: var(--primary-color, #03a9f4); }
.side button.danger { color: var(--error-color, #db4437); }
.topbar select { padding: 4px 8px; border: 1px solid var(--divider-color, #e0e0e0); border-radius: 4px; max-width: 220px; }
.similar-chips { display: inline-flex; gap: 4px; flex-wrap: wrap; align-items: center; }
.similar-chips .chip { padding: 2px 8px; border-radius: 999px; font-size: 12px; border: 1px solid var(--divider-color, #e0e0e0); background: color-mix(in srgb, var(--primary-color, #03a9f4) 8%, var(--card-background-color, #fff)); color: inherit; cursor: pointer; }
.similar-chips .chip:hover { border-color: var(--primary-color, #03a9f4); color: var(--primary-color, #03a9f4); }
.workspace { display: flex; flex: 1; min-height: 0; }
.canvas-wrap { position: relative; flex: 1 1 auto; display: flex; min-width: 0; min-height: 0; background: var(--card-background-color, #fff); }
.floorplan-canvas { flex: 1 1 auto; min-width: 0; min-height: 0; touch-action: none; user-select: none; display: block; }
.canvas-wrap.is-space .floorplan-canvas { cursor: grab; }
.canvas-wrap.is-panning .floorplan-canvas { cursor: grabbing; }
.canvas-wrap.is-drawing .floorplan-canvas { cursor: crosshair; }
/* 画布左下缩放胶囊：和 Figma / excalidraw 一个位置，手不用离开画布 */
.zoom-pill { position: absolute; left: 12px; bottom: 12px; display: flex; align-items: center; gap: 2px; padding: 3px; border: 1px solid var(--divider-color, #e0e0e0); border-radius: 999px; background: var(--card-background-color, #fff); box-shadow: 0 2px 10px rgb(0 0 0 / 0.08); font-size: 12px; }
.zoom-pill button { min-width: 26px; height: 24px; padding: 0 8px; border: none; border-radius: 999px; background: transparent; color: var(--primary-text-color, #212121); cursor: pointer; font-size: 12px; font-variant-numeric: tabular-nums; }
.zoom-pill button:hover { background: var(--secondary-background-color, #f2f3f4); }
.zoom-pill .zoom-value { min-width: 48px; font-weight: 600; }
/* 画布左上：当前工具的一句话提示 */
.canvas-hint { position: absolute; left: 12px; top: 12px; padding: 6px 12px; border-radius: 999px; background: color-mix(in srgb, var(--primary-text-color, #212121) 72%, transparent); color: #fff; font-size: 12px; pointer-events: none; max-width: 70%; line-height: 1.4; }
/* 空状态：没底图没房间时画布中央三选一，别给小白一片空白 */
.canvas-empty { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; background: var(--card-background-color, #fff); text-align: center; padding: 24px; }
.canvas-empty h2 { margin: 0; font-size: 20px; font-weight: 600; }
.canvas-empty p { margin: 0; font-size: 13px; color: var(--secondary-text-color, #5f6368); }
.canvas-empty .actions { display: flex; gap: 10px; margin-top: 8px; flex-wrap: wrap; justify-content: center; }
.canvas-empty .actions button { padding: 10px 18px; border-radius: 999px; font-size: 14px; cursor: pointer; border: 1px solid var(--divider-color, #e0e0e0); background: var(--card-background-color, #fff); color: inherit; }
.canvas-empty .actions button.primary { background: var(--primary-color, #03a9f4); border-color: transparent; color: var(--text-primary-color, #fff); font-weight: 600; }
.canvas-empty .foot { font-size: 12px; color: var(--secondary-text-color, #5f6368); }
.room-poly { fill: var(--primary-color, #03a9f4); fill-opacity: 0.06; stroke: var(--secondary-text-color, #5f6368); stroke-width: 0.06px; cursor: pointer; }
.room-poly.selected { stroke: var(--primary-color, #03a9f4); stroke-width: 0.09px; fill-opacity: 0.14; }
.room-poly.multi-selected { stroke: var(--primary-color, #03a9f4); stroke-width: 0.07px; fill-opacity: 0.1; stroke-dasharray: 0.12 0.06; }
.fixture.multi-selected { filter: drop-shadow(0 0 2px var(--primary-color, #03a9f4)); }
.marquee { fill: var(--primary-color, #03a9f4); fill-opacity: 0.08; stroke: var(--primary-color, #03a9f4); stroke-width: 0.02px; stroke-dasharray: 0.1 0.06; pointer-events: none; }
.align-guide { stroke: #f44336; stroke-width: 0.025px; stroke-dasharray: 0.14 0.08; pointer-events: none; }
/* 户外区域：绿灰底 + 虚线轮廓，和仪表盘 2D 一致 */
.room-poly.outdoor { fill: #8fa58a; fill-opacity: 0.16; stroke-dasharray: 0.2px 0.12px; }
.room-vertex { fill: var(--accent-color, #ff9800); cursor: move; }
.room-label { text-anchor: middle; fill: var(--primary-text-color, #212121); pointer-events: none; }
.drawing-line { stroke: var(--primary-color, #03a9f4); stroke-dasharray: 0.2px 0.15px; fill: none; vector-effect: non-scaling-stroke; stroke-width: 2px; }
.edge-length { text-anchor: middle; fill: var(--primary-color, #03a9f4); font-weight: 600; paint-order: stroke; stroke: var(--card-background-color, #fff); stroke-width: 3px; pointer-events: none; }
.drawing-start { fill: none; stroke: var(--accent-color, #ff9800); stroke-width: 2px; vector-effect: non-scaling-stroke; }
.snap-line { stroke: var(--accent-color, #ff9800); stroke-dasharray: 4px 4px; stroke-width: 1.5px; vector-effect: non-scaling-stroke; }
.snap-dot { fill: var(--accent-color, #ff9800); }
.drawing-dot, .calibration-dot { fill: var(--accent-color, #ff9800); }
.calibration-line { stroke: var(--accent-color, #ff9800); stroke-width: 0.04px; }
.fixture { cursor: move; }
.door-hit { stroke: transparent; stroke-width: 0.25px; }
.door-cut { stroke: var(--card-background-color, #fff); stroke-width: 0.1px; }
.door-leaf { stroke: var(--secondary-text-color, #5f6368); stroke-width: 0.03px; }
.door-arc { fill: none; stroke: var(--secondary-text-color, #5f6368); stroke-width: 0.02px; }
.win-line { stroke: var(--info-color, #03a9f4); stroke-width: 0.07px; }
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
.preview3d { flex: 0 0 300px; display: flex; flex-direction: column; border-left: 1px solid var(--divider-color, #e0e0e0); padding: 10px 12px; overflow: auto; background: var(--card-background-color, #fff); }
.preview3d > svg { flex: 1 1 auto; min-height: 200px; }
.pv3d-head { display: flex; flex-direction: column; align-items: stretch; gap: 8px; }
.pv3d-toggle { display: flex; align-items: center; gap: 6px; font-size: 13px; }
.pv3d-slider { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--secondary-text-color, #727272); }
.preview3d > svg { width: 100%; max-height: none; }
/* 同渲染卡：SVG 用户单位在 CSS 中必须带单位，否则整条声明失效。 */
.pv3d-face.ground { fill: var(--card-background-color, #ffffff); stroke: var(--secondary-text-color, #9e9e9e); stroke-width: 0.02px; }
.pv3d-face.wall { fill: var(--divider-color, #e0e0e0); stroke: var(--secondary-text-color, #9e9e9e); stroke-width: 0.015px; }
.pv3d-face.top { fill: var(--divider-color, #e0e0e0); stroke: var(--secondary-text-color, #9e9e9e); stroke-width: 0.02px; }
.pv3d-face.side { fill: var(--secondary-background-color, #f5f5f5); stroke: var(--secondary-text-color, #9e9e9e); stroke-width: 0.015px; }
.pv3d-door { stroke: var(--primary-text-color, #212121); stroke-width: 0.03px; }
.pv3d-window { stroke: var(--info-color, #039be5); stroke-width: 0.05px; }
.pv3d-label { fill: var(--primary-text-color, #212121); font-size: 0.3px; text-anchor: middle; dominant-baseline: middle; pointer-events: none; }
.pv3d-presets { display: flex; gap: 6px; }
.pv3d-presets button {
  border: 1px solid var(--divider-color, #e0e0e0);
  background: transparent;
  color: var(--primary-text-color, #212121);
  border-radius: 10px;
  padding: 2px 10px;
  font-size: 12px;
  cursor: pointer;
}
.pv3d-empty { margin: 6px 0 0; font-size: 12px; color: var(--secondary-text-color, #727272); }
.ai-settings { font-size: 13px; }
.ai-settings summary { cursor: pointer; padding: 4px 0; color: var(--primary-color, #03a9f4); }
.ai-settings label { display: block; margin: 8px 0 2px; font-size: 12px; }
.ai-settings input, .ai-settings select { width: 100%; box-sizing: border-box; padding: 4px 6px; border: 1px solid var(--divider-color, #e0e0e0); border-radius: 6px; background: var(--card-background-color, #fff); color: inherit; font-size: 13px; }
.ai-settings .hint { margin: 6px 0 0; font-size: 12px; color: var(--secondary-text-color, #727272); line-height: 1.5; }
.ai-settings .hint.warn { color: var(--warning-color, #f39c12); }
.side { width: 280px; border-left: 1px solid var(--divider-color, #e0e0e0); padding: 12px; overflow-y: auto; display: flex; flex-direction: column; gap: 14px; }
.group { display: flex; flex-direction: column; gap: 8px; }
.group-title { font-weight: 600; font-size: 13px; }
.side label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
.side label.checkbox { flex-direction: row; align-items: center; gap: 8px; margin: 8px 0 2px; cursor: pointer; }
.side label.checkbox input { margin: 0; }
.side input, .side select { padding: 4px 8px; border: 1px solid var(--divider-color, #e0e0e0); border-radius: 4px; }
.file-label { position: relative; overflow: hidden; border: 1px dashed var(--divider-color, #e0e0e0); border-radius: 6px; padding: 8px; text-align: center; cursor: pointer; }
.file-label input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.file-label.ai.dimmed { opacity: 0.55; }
.floor-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
.floor-tabs button { padding: 4px 10px; }
.floor-tabs button.active { border-color: var(--primary-color, #03a9f4); color: var(--primary-color, #03a9f4); font-weight: 600; background: color-mix(in srgb, var(--primary-color, #03a9f4) 8%, var(--card-background-color, #fff)); }
/* 新手引导清单：每步是按钮（点了切工具/选中对象），done 项划线弱化，让用户一眼看到"现在第几步、下一步点哪"。 */
.flow-guide { margin: 0; padding: 6px; list-style: none; border: 1px solid var(--divider-color, #e0e0e0); border-radius: 8px; background: var(--card-background-color, #fff); display: flex; flex-direction: column; gap: 2px; }
.side button.guide-step { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px; border: none; border-radius: 6px; background: transparent; color: var(--primary-text-color, #212121); text-align: left; font-size: 12px; cursor: pointer; line-height: 1.4; }
.guide-step:hover { background: var(--secondary-background-color, #f2f3f4); }
.guide-index { flex: 0 0 18px; height: 18px; border-radius: 50%; background: var(--primary-color, #03a9f4); color: #fff; font-size: 11px; line-height: 18px; text-align: center; }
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
.side .message { position: sticky; bottom: 0; margin-top: auto; padding: 8px 10px; border-radius: 6px; background: color-mix(in srgb, var(--accent-color, #ff9800) 12%, var(--card-background-color, #fff)); border-left: 3px solid var(--accent-color, #ff9800); font-size: 12px; color: var(--primary-text-color, #212121); white-space: pre-wrap; line-height: 1.5; }
.side .message.busy { border-left-color: var(--primary-color, #03a9f4); background: color-mix(in srgb, var(--primary-color, #03a9f4) 10%, var(--card-background-color, #fff)); }
.hint { font-size: 11px; color: var(--secondary-text-color, #5f6368); line-height: 1.6; }

/* 设备绑定面板：推荐胶囊 + 已绑定卡片。目标是一眼看出"这台该绑谁"，而不是在一个长下拉里翻。 */
.row { display: flex; gap: 6px; flex-wrap: wrap; }
.row button { flex: 1 1 auto; }
.side button.wide { width: 100%; margin: 6px 0; }
.import-json summary { font-size: 12px; color: var(--secondary-text-color, #5f6368); cursor: pointer; padding: 4px 0; }
.import-json .file-label { margin-top: 6px; }
.side button.primary { background: var(--primary-color, #03a9f4); color: var(--text-primary-color, #fff); border-color: transparent; }
.fixture-group h3 { margin: 0; font-size: 13px; font-weight: 600; }
.recommend-label { font-size: 11px; color: var(--secondary-text-color, #5f6368); }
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
.bound-card .bound-meta { font-size: 11px; color: var(--secondary-text-color, #5f6368); }
.bound-card button { align-self: flex-start; margin-top: 2px; background: none; border: none; padding: 0; cursor: pointer; font-size: 12px; }
`;
