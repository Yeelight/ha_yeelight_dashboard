import { css } from "lit";

import { cardEditorDisplayPresetStyles } from "./display-presets.styles";
import { cardEditorImageSourceStyles } from "./image-source.styles";
import { cardEditorModeGuideStyles } from "./mode-guide.styles";
import { cardEditorNoteContentStyles } from "./note-content.styles";
import { cardEditorPanelActionsContentStyles } from "./panel-actions-content.styles";

/** 布局面板：栅格预览、预设条、域筛选胶囊。 */
export const cardEditorLayoutPanelStyles = css`
  .grid,
  .entity-tools {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    gap: 10px;
  }

  .preset-bar {
    display: grid;
    gap: 8px;
    margin-bottom: 10px;
  }

  .grid-preview {
    display: grid;
    gap: 8px;
    margin-bottom: 10px;
    border: 1px solid color-mix(in srgb, var(--divider-color, rgba(0, 0, 0, 0.12)) 72%, transparent);
    border-radius: 8px;
    padding: 10px;
    background: color-mix(in srgb, var(--secondary-background-color, #f5f5f5) 68%, transparent);
  }

  .grid-preview-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .grid-preview-head strong {
    color: var(--primary-text-color, #212121);
    font-size: 13px;
  }

  .grid-preview-track {
    min-height: 46px;
    border-radius: 7px;
    padding: 4px;
    background-image: repeating-linear-gradient(
      to right,
      color-mix(in srgb, var(--divider-color, rgba(0, 0, 0, 0.12)) 62%, transparent) 0 1px,
      transparent 1px calc(100% / 12)
    );
    background-color: var(--card-background-color, #fff);
    overflow: hidden;
  }

  .grid-preview-track span {
    display: block;
    inline-size: calc((100% / 12) * var(--preview-columns));
    block-size: clamp(18px, calc(var(--preview-rows) * 5px), 60px);
    border-radius: 6px;
    background: linear-gradient(135deg, var(--primary-color, #03a9f4), color-mix(in srgb, var(--primary-color, #03a9f4) 44%, #fff));
    box-shadow: 0 6px 16px color-mix(in srgb, var(--primary-color, #03a9f4) 22%, transparent);
  }

  .preset-actions,
  .domain-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .domain-chips {
    align-items: center;
    margin-top: 2px;
    padding-bottom: 2px;
  }

  .domain-chips span {
    flex-basis: 100%;
  }

  .preset-actions button,
  .domain-chips button {
    min-height: 32px;
    padding-inline: 10px;
  }

  .preset-actions button.active,
  .domain-chips button.active {
    border-color: var(--primary-color, #03a9f4);
    background: color-mix(in srgb, var(--primary-color, #03a9f4) 12%, var(--card-background-color, #fff));
    color: var(--primary-color, #03a9f4);
    font-weight: 650;
  }
`;
