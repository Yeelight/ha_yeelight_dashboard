import { css } from "lit";

import { cardEditorDisplayPresetStyles } from "./display-presets.styles";
import { cardEditorImageSourceStyles } from "./image-source.styles";
import { cardEditorModeGuideStyles } from "./mode-guide.styles";
import { cardEditorNoteContentStyles } from "./note-content.styles";
import { cardEditorPanelActionsContentStyles } from "./panel-actions-content.styles";
import { cardEditorCardTypeStyles } from "./editor-card-type.styles";
import { cardEditorControlStyles } from "./editor-controls.styles";
import { cardEditorEntityStyles } from "./editor-entities.styles";
import { cardEditorLayoutPanelStyles } from "./editor-layout-panel.styles";
import { cardEditorShellStyles } from "./editor-shell.styles";

/**
 * 卡片编辑器样式总装。拆成五个片段的原因：单个 395 行的 css 串里
 * 找一条规则要先滚屏定位，改一处很难确认影响面；拆开后按面板归属查找。
 */
export const cardEditorStyles = [
  cardEditorShellStyles,
  cardEditorControlStyles,
  cardEditorCardTypeStyles,
  cardEditorLayoutPanelStyles,
  cardEditorEntityStyles,
  cardEditorImageSourceStyles,
  cardEditorNoteContentStyles,
  cardEditorPanelActionsContentStyles,
  cardEditorModeGuideStyles,
  cardEditorDisplayPresetStyles
];
