// 编辑器顶部工具条：工具切换、闭合房间、家具类型、撤销。
// 纯模板，状态与回调都由面板传入。
import { html, nothing, type TemplateResult } from "lit";

import {
  furnitureCategory,
  furnitureLibrary,
  isLightKey,
  LIGHT_CATALOG,
  similarFurniture
} from "../../../domain/floorplan/catalog";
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
  canUndo: boolean;
  canRedo: boolean;
  hasFurnitureSelection: boolean;
  /** 主选中房间名：家具下拉按它推荐分组；null 不推荐 */
  roomName: string | null;
  /** 只显示推荐分组（按房间类型过滤）；房间认不出时恒为 false */
  onlyRecommended: boolean;
  /** 是否开了 3D 弹窗（按钮高亮） */
  preview3d: boolean;
};

export type ToolbarHandlers = {
  onPickTool: (tool: Tool) => void;
  onFinishRoom: () => void;
  onPickFurnitureType: (type: string) => void;
  onRotateFurniture: () => void;
  onUndo: () => void;
  onRedo: () => void;
  /** 切换「只看适合这间房的」 */
  onToggleOnlyRecommended: () => void;
  /** 打开 3D 预览弹窗 */
  onOpen3d: () => void;
};

/**
 * 家具下拉的主体。
 *
 * 三档形态，按"能帮到多少"递进：
 * 1. 认得出房间 + 只看推荐：只剩 4~7 组（约 40~90 项），这是"按房间过滤"的完整形态；
 * 2. 认得出房间 + 看全部：推荐组在前（每组建 optgroup 带「适合」前缀），其余按装修动线在后，
 *    每组只出现一次——早先是推荐组和全量组各渲染一遍，同一套床具在 300 项里出现两次；
 * 3. 认不出房间：纯全量，和以前一样，不假装知道这间房是干什么的。
 */
function renderFurnitureOptions(state: ToolbarState): TemplateResult {
  const { hint, sections } = furnitureLibrary(state.roomName, { onlyRecommended: state.onlyRecommended });
  const pick = (key: string) => state.furnitureType === key;
  return html`
    ${sections.map(
      (section) => html`<optgroup label=${section.recommended ? `适合 · ${section.label}` : section.label}>
        ${section.items.map(
          (item) => html`<option value=${item.key} ?selected=${pick(item.key)}>${item.label}</option>`
        )}
      </optgroup>`
    )}
    ${hint && state.onlyRecommended
      ? nothing
      : html`<optgroup label="灯具">
          ${LIGHT_CATALOG.map(
            (item) => html`<option value=${item.key} ?selected=${pick(item.key)}>${item.label}</option>`
          )}
        </optgroup>`}
  `;
}

/**
 * 同尺寸家族胶囊：当前类型同组 ±20% 尺寸的候选，一点就换。
 *
 * 只在"用户已经有一个具体类型"时才有意义：
 * 选了床却发现床具里还有榻榻米/沙发床同尺寸，点一下就换，不用回下拉里翻。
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

/** 「只看适合」开关：房间认不出时不渲染，避免一个按不动的按钮。 */
function renderRoomFilter(state: ToolbarState, handlers: ToolbarHandlers): TemplateResult {
  const { hint, sections } = furnitureLibrary(state.roomName, { onlyRecommended: state.onlyRecommended });
  if (!hint) return html``;
  const total = sections.reduce((sum, section) => sum + section.items.length, 0);
  return html`<button
    class=${state.onlyRecommended ? "active" : ""}
    title=${state.onlyRecommended
      ? `正在只看「${hint.label}」常用的 ${total} 项，点一下看全部品类`
      : `只看「${hint.label}」常用的品类（房间已识别为${hint.label}）`}
    @click=${() => handlers.onToggleOnlyRecommended()}
  >
    <ha-icon icon=${state.onlyRecommended ? "mdi:filter-variant" : "mdi:filter-variant-minus"}></ha-icon>
    只看适合<span class="filter-room">${hint.label}</span>
  </button>`;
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
          <select
            .value=${state.furnitureType}
            title="选择要放置的家具类型"
            @change=${(event: Event) => handlers.onPickFurnitureType((event.target as HTMLSelectElement).value)}
          >
            ${renderFurnitureOptions(state)}
          </select>
          ${renderRoomFilter(state, handlers)}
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
