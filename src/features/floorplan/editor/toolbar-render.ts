// 编辑器顶部工具条：工具切换、闭合房间、当前家具类型、撤销。
// 纯模板，状态与回调都由面板传入。
import { html, nothing, type TemplateResult } from "lit";

import { furnitureCategory, furnitureLabel, isLightKey, similarFurniture } from "../../../domain/floorplan/catalog";
import { localizeLanguage, type TranslationKey } from "../../../shared/i18n/index";
import type { Tool } from "./types";

/** 工具快捷键和 Figma / excalidraw 一致：V 选择、R 矩形/房间、D 门、W 窗、F 家具。 */
const TOOLS: Array<{ key: Tool; labelKey: TranslationKey; hotkey: string }> = [
  { key: "select", labelKey: "fp_editor.tool_select", hotkey: "V" },
  { key: "room", labelKey: "fp_editor.tool_room", hotkey: "R" },
  { key: "door", labelKey: "fp_editor.tool_door", hotkey: "D" },
  { key: "window", labelKey: "fp_editor.tool_window", hotkey: "W" },
  { key: "furniture", labelKey: "fp_editor.tool_furniture", hotkey: "F" }
];

export type ToolbarState = {
  tool: Tool;
  furnitureType: string;
  /** 当前家具类型的本地化名：显示在「当前类型」胶囊上 */
  furnitureLabel: string;
  canUndo: boolean;
  canRedo: boolean;
  hasFurnitureSelection: boolean;
  /** 是否开了 3D 弹窗（按钮高亮） */
  preview3d: boolean;
  language?: string;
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
  const t = (key: TranslationKey) => localizeLanguage(state.language, key);
  return html`<span class="similar-chips" title=${t("fp_editor.similar_title")}>
    <span class="chips-label">${t("fp_editor.similar_label")}</span>
    ${family.map(
      (item) => html`<button class="chip" @click=${() => handlers.onPickFurnitureType(item.key)}>${furnitureLabel(item, state.language)}</button>`
    )}
  </span>`;
}

export function renderToolbar(state: ToolbarState, handlers: ToolbarHandlers): TemplateResult {
  const t = (key: TranslationKey) => localizeLanguage(state.language, key);
  return html`
    ${TOOLS.map((item) => {
      const label = t(item.labelKey);
      return html`
        <button class=${state.tool === item.key ? "active" : ""} title=${`${label} (${item.hotkey})`} @click=${() => handlers.onPickTool(item.key)}>
          ${label}<kbd>${item.hotkey}</kbd>
        </button>
      `;
    })}
    ${state.tool === "room" ? html`<button class="primary" title="Enter" @click=${() => handlers.onFinishRoom()}>${t("fp_editor.finish_room")} <kbd>⏎</kbd></button>` : nothing}
    ${state.tool === "furniture"
      ? html`
          <button class="current-type" title=${t("fp_editor.current_type_title")} @click=${() => handlers.onFocusLibrary()}>
            <ha-icon icon="mdi:shape-outline"></ha-icon>${state.furnitureLabel}
          </button>
          ${state.hasFurnitureSelection
            ? html`<button @click=${() => handlers.onRotateFurniture()}>${t("fp_editor.rotate_15")}</button>`
            : nothing}
          ${renderSimilarChips(state, handlers)}
        `
      : nothing}
    <button class=${state.preview3d ? "active" : ""} title=${t("fp_editor.preview_3d_title")} @click=${() => handlers.onOpen3d()}>
      <ha-icon icon="mdi:cube-outline"></ha-icon>3D
    </button>
    <button class="undo" title=${t("fp_editor.undo_title")} @click=${() => handlers.onUndo()} ?disabled=${!state.canUndo}>${t("fp_editor.undo")}</button>
    <button class="redo" title=${t("fp_editor.redo_title")} @click=${() => handlers.onRedo()} ?disabled=${!state.canRedo}>${t("fp_editor.redo")}</button>
  `;
}
