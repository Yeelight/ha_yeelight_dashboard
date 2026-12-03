// 编辑器顶部工具条：工具切换、闭合房间、家具类型、撤销。
// 纯模板，状态与回调都由面板传入。
import { html, nothing, type TemplateResult } from "lit";

import { furnitureByGroup, LIGHT_CATALOG, roomFurnitureHint, furnitureCategory, similarFurniture } from "../../../domain/floorplan/catalog";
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
  /** 主选中房间名：家具下拉置顶"适合这个房间"的分组；null 不置顶 */
  roomName: string | null;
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
  /** 打开 3D 预览弹窗 */
  onOpen3d: () => void;
};

/** 置顶「适合：卧室」：按房间名把常用的几个分组提到最前，认不出的房间不置顶。 */
function renderRoomGroups(state: ToolbarState): TemplateResult {
  const hint = roomFurnitureHint(state.roomName);
  if (!hint) return html``;
  return html`${hint.groups.map((group) => {
    const items = furnitureByGroup().find((candidate) => candidate.group === group)?.items ?? [];
    return html`<optgroup label=${`适合：${hint.label} · ${items.length ? (furnitureByGroup().find((c) => c.group === group)?.label ?? "") : ""}`}>
      ${items.map(
        (item) => html`<option value=${item.key} ?selected=${state.furnitureType === item.key}>${item.label}</option>`
      )}
    </optgroup>`;
  })}`;
}

/** 同尺寸家族胶囊：当前类型同组 ±20% 尺寸的候选，一点就换。 */
function renderSimilarChips(state: ToolbarState, handlers: ToolbarHandlers): TemplateResult {
  if (!furnitureCategory(state.furnitureType) || state.furnitureType === "other") return html``;
  const family = similarFurniture(state.furnitureType, 8);
  if (family.length === 0) return html``;
  return html`<span class="similar-chips" title="同尺寸家族：一点就换">
    ${family.map(
      (item) => html`<button class="chip" ?disabled=${false} @click=${() => handlers.onPickFurnitureType(item.key)}>${item.label}</button>`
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
          <select
            .value=${state.furnitureType}
            title="选择要放置的家具类型"
            @change=${(event: Event) => handlers.onPickFurnitureType((event.target as HTMLSelectElement).value)}
          >
            ${renderRoomGroups(state)}
            ${furnitureByGroup().map(
              (group) => html`<optgroup label=${group.label}>
                ${group.items.map(
                  (item) => html`<option value=${item.key} ?selected=${state.furnitureType === item.key}>
                    ${item.label}
                  </option>`
                )}
              </optgroup>`
            )}
            <optgroup label="灯具">
              ${LIGHT_CATALOG.map(
                (item) => html`<option value=${item.key} ?selected=${state.furnitureType === item.key}>
                  ${item.label}
                </option>`
              )}
            </optgroup>
          </select>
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
