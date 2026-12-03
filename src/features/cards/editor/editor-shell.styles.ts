import { css } from "lit";

import { cardEditorDisplayPresetStyles } from "./display-presets.styles";
import { cardEditorImageSourceStyles } from "./image-source.styles";
import { cardEditorModeGuideStyles } from "./mode-guide.styles";
import { cardEditorNoteContentStyles } from "./note-content.styles";
import { cardEditorPanelActionsContentStyles } from "./panel-actions-content.styles";

/** 编辑器外壳与基础排版：宿主、栅格容器、提示文字、字段集。 */
export const cardEditorShellStyles = css`
  :host {
    display: block;
    color: var(--primary-text-color, #212121);
  }

  .editor {
    display: grid;
    gap: 14px;
  }

  fieldset,
  label {
    display: grid;
    gap: 6px;
    min-width: 0;
  }

  fieldset {
    margin: 0;
    padding: 12px;
    border: 1px solid var(--divider-color, rgba(0, 0, 0, 0.12));
    border-radius: 8px;
  }

  legend,
  span,
  .hint,
  .entity-count {
    color: var(--secondary-text-color, #727272);
    font-size: 13px;
  }

`;
