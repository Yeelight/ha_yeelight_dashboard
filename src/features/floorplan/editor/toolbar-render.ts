// 编辑器顶部工具条：工具切换、闭合房间、当前家具类型、撤销。
// 纯模板，状态与回调都由面板传入。
import { html, nothing, type TemplateResult } from "lit";

import { furnitureCategory, isLightKey, similarFurniture } from "../../../domain/floorplan/catalog";
import type { Tool } from "./types";

/** 工具快捷键和 Figma / excalidraw 一致：V 选择、R 矩形/房间、D 门、W 窗、F 家具。 */
const TOOLS: Array<{ key: Tool; label: string; hotkey: string }> = [
  { key: "select", label: "选择", hotkey: "V" },
  { key: "room", label: "画房间", hotkey: "R" },
  { key: "door", label: "门", hotkey: "D" },
  { key: "window", label: "窗", hotkey: "W" },
  { key: "furniture", label: "家具", hotkey: "F" }
];

export type ToolbarState = {
  tool: Tool;
  furnitureType: string;
  /** 当前家具类型的中文名：显示在「当前类型」胶囊上 */
  furnitureLabel: string;
  canUndo: boolean;
  canRedo: boolean;
  hasFurnitureSelection: boolean;
  /** 是否开了 3D 弹窗（按钮高亮） */
  preview3d: boolean;
};

export type ToolbarHandlers = {
  onPickTool: (tool: Tool) => void;
  onFinishRoom: () => void;
  onPickFurnitureType: (type: string) => void;
  /** 「当前类型」胶囊：点一下跳到素材库搜索框 */
  onFocusLibrary: () => void;
  onRotateFurniture: () => void;
  onUndo: () => void;
  onRedo: () => void;
  /** 打开 3D 预览弹窗 */
  onOpen3d: () => void;
};

/**
 * 同尺寸家族胶囊：当前类型同组 ±20% 尺寸的候选，一点就换。
 *
 * 只在"用户已经有一个具体类型"时才有意义：
 * 选了床却发现床具里还有榻榻米/沙发床同尺寸，点一下就换，不用回素材库里找。
 */
function renderSimilarChips(state: ToolbarState, handlers: ToolbarHandlers): TemplateResult {
  if (!furnitureCategory(state.furnitureType) || state.furnitureType === "other") return html``;
  if (isLightKey(state.furnitureType)) return html``;
  const family = similarFurniture(state.furnitureType, 6);
  if (family.length === 0) return html``;
  return html`<span class="similar-chips" title="同尺寸家族：一点就换">
    <span class="chips-label">同类尺寸</span>
    ${family.map(
      (item) => html`<button class="chip" @click=${() => handlers.onPickFurnitureType(item.key)}>${item.label}</button>`
    )}
  </span>`;
}

export function renderToolbar(state: ToolbarState, handlers: ToolbarHandlers): TemplateResult {
  return html`
    ${TOOLS.map(
      (item) => html`
        <button class=${state.tool === item.key ? "active" : ""} title=${`${item.label}（${item.hotkey}）`} @click=${() => handlers.onPickTool(item.key)}>
          ${item.label}<kbd>${item.hotkey}</kbd>
        </button>
      `
    )}
    ${state.tool === "room" ? html`<button class="primary" title="Enter" @click=${() => handlers.onFinishRoom()}>闭合房间 <kbd>⏎</kbd></button>` : nothing}
    ${state.tool === "furniture"
      ? html`
          <button class="current-type" title="当前要放置的类型：点一下去素材库搜索、换类型" @click=${() => handlers.onFocusLibrary()}>
            <ha-icon icon="mdi:shape-outline"></ha-icon>${state.furnitureLabel}
          </button>
          ${state.hasFurnitureSelection
            ? html`<button @click=${() => handlers.onRotateFurniture()}>旋转选中 +15°</button>`
            : nothing}
          ${renderSimilarChips(state, handlers)}
        `
      : nothing}
    <button class=${state.preview3d ? "active" : ""} title="打开 3D 预览（可拖拽旋转 / 滚轮缩放）" @click=${() => handlers.onOpen3d()}>
      <ha-icon icon="mdi:cube-outline"></ha-icon>3D
    </button>
    <button class="undo" title="撤销（Ctrl/Cmd+Z）" @click=${() => handlers.onUndo()} ?disabled=${!state.canUndo}>撤销</button>
    <button class="redo" title="重做（Ctrl/Cmd+Shift+Z）" @click=${() => handlers.onRedo()} ?disabled=${!state.canRedo}>重做</button>
  `;
}
