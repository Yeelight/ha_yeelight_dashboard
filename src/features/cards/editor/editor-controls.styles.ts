import { css } from "lit";

import { cardEditorDisplayPresetStyles } from "./display-presets.styles";
import { cardEditorImageSourceStyles } from "./image-source.styles";
import { cardEditorModeGuideStyles } from "./mode-guide.styles";
import { cardEditorNoteContentStyles } from "./note-content.styles";
import { cardEditorPanelActionsContentStyles } from "./panel-actions-content.styles";

/** 编辑器里的表单控件：input / select / textarea / 勾选框。 */
export const cardEditorControlStyles = css`
  .hint.warning {
    color: var(--warning-color, #8a5a00);
  }

  input,
  select,
  textarea {
    min-width: 0;
    min-height: 36px;
    border: 1px solid var(--divider-color, rgba(0, 0, 0, 0.12));
    border-radius: 8px;
    padding: 0 10px;
    background: var(--card-background-color, #fff);
    color: var(--primary-text-color, #212121);
    font: inherit;
  }

  textarea {
    min-height: 92px;
    padding-block: 8px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12px;
    resize: vertical;
  }

  .checkbox {
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 8px;
  }

  .checkbox input {
    inline-size: 18px;
    min-height: 18px;
    padding: 0;
  }
`;
