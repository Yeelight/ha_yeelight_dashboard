import { css } from "lit";

import { cardEditorDisplayPresetStyles } from "./display-presets.styles";
import { cardEditorImageSourceStyles } from "./image-source.styles";
import { cardEditorModeGuideStyles } from "./mode-guide.styles";
import { cardEditorNoteContentStyles } from "./note-content.styles";
import { cardEditorPanelActionsContentStyles } from "./panel-actions-content.styles";

/** 实体选择器：列表、拖拽行、增删按钮、窄屏折叠。 */
export const cardEditorEntityStyles = css`
  .entity-picker {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    gap: 8px;
    align-items: end;
  }

  .entity-list {
    display: grid;
    gap: 6px;
  }

  .entity-list-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
  }

  .entity-list-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: end;
    gap: 6px;
  }

  .entity-row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    gap: 8px;
    align-items: center;
    min-width: 0;
    border: 1px solid color-mix(in srgb, var(--divider-color, rgba(0, 0, 0, 0.12)) 72%, transparent);
    border-radius: 8px;
    padding: 8px 10px;
    background: color-mix(in srgb, var(--secondary-background-color, #f5f5f5) 72%, transparent);
  }

  .entity-row.dragging {
    border-color: var(--primary-color, #03a9f4);
    background: color-mix(in srgb, var(--primary-color, #03a9f4) 10%, var(--secondary-background-color, #f5f5f5));
  }

  .entity-row.missing {
    border-color: color-mix(in srgb, var(--warning-color, #8a5a00) 46%, var(--divider-color, rgba(0, 0, 0, 0.12)));
    background: color-mix(in srgb, var(--warning-color, #8a5a00) 8%, var(--secondary-background-color, #f5f5f5));
  }

  .entity-row strong,
  .entity-row small {
    display: block;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .entity-row small {
    color: var(--secondary-text-color, #727272);
  }

  .entity-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: end;
    gap: 6px;
  }

  .entity-expand {
    justify-self: start;
    min-height: 32px;
  }

  .drag-button {
    inline-size: 36px;
    padding: 0;
    touch-action: none;
  }

  .drag-button ha-icon {
    display: block;
    inline-size: 20px;
    block-size: 20px;
    margin: auto;
    color: var(--secondary-text-color, #727272);
    pointer-events: none;
  }

  button {
    min-height: 36px;
    border: 1px solid var(--divider-color, rgba(0, 0, 0, 0.12));
    border-radius: 8px;
    padding: 0 12px;
    background: var(--secondary-background-color, #f5f5f5);
    color: var(--primary-text-color, #212121);
    cursor: pointer;
    font: inherit;
  }

  button:disabled {
    cursor: not-allowed;
    opacity: 0.54;
  }

  .remove-button {
    color: var(--error-color, #ba1a1a);
    background: color-mix(in srgb, var(--error-color, #ba1a1a) 8%, transparent);
  }

  input:focus-visible,
  select:focus-visible,
  textarea:focus-visible,
  button:focus-visible {
    outline: 2px solid var(--primary-color, #03a9f4);
    outline-offset: 2px;
  }

  @media (max-width: 520px) {
    .entity-picker,
    .entity-row {
      grid-template-columns: 1fr;
    }

    .entity-actions {
      justify-content: start;
    }

    .entity-list-header {
      align-items: stretch;
      flex-direction: column;
    }

    .entity-list-actions {
      justify-content: start;
    }
  }
`;
