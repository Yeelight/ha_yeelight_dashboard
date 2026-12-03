import { EDITOR_PANEL_TAG, LucoreFloorplanEditor } from "./features/floorplan/editor/panel";

// 户型编辑器面板入口：由 panel_custom 的 module_url 单独加载，
// 与仪表盘主入口分离，避免仪表盘首屏为用户永不打开的编辑器付代价。
if (!customElements.get(EDITOR_PANEL_TAG)) {
  customElements.define(EDITOR_PANEL_TAG, LucoreFloorplanEditor);
}

console.info(
  "%c LUCORE FLOORPLAN EDITOR %c Panel ",
  "color:white;background:#111;padding:2px 4px;border-radius:4px 0 0 4px",
  "color:white;background:#f5a623;padding:2px 4px;border-radius:0 4px 4px 0"
);
