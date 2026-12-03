import { css } from "lit";

/**
 * 笔记内容（待办/清单/说明）：`note-*` 系列。
 * 正文、摘要、链接三段的层级与完成态勾选都在这里。
 */
export const dashboardCardNoteStyles = css`
  .note-content {
    display: grid;
    gap: 6px;
    padding: 12px;
    white-space: pre-wrap;
    background:
      linear-gradient(135deg, color-mix(in srgb, var(--yd-accent) 5%, transparent), transparent 64%),
      color-mix(in srgb, var(--yd-surface-muted) 88%, transparent);
  }

  .note-content > strong {
    min-width: 0;
    overflow-wrap: anywhere;
    font-size: 16px;
  }

  .note-kicker {
    color: var(--yd-accent);
    font-size: 12px;
    font-weight: 700;
  }

  .note-lines {
    display: grid;
    gap: 5px;
  }

  .note-content p {
    display: grid;
    grid-template-columns: 18px minmax(0, 1fr);
    align-items: start;
    gap: 5px;
    margin: 0;
    line-height: 1.45;
  }

  .note-content p ha-icon {
    width: 18px;
    height: 18px;
    color: var(--yd-accent);
  }

  .note-content p span {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .note-content p.done {
    color: var(--secondary-text-color, #727272);
  }

  .note-content p.done span {
    text-decoration: line-through;
    text-decoration-thickness: 1px;
  }

  .note-summary {
    display: inline-grid;
    grid-auto-flow: column;
    justify-content: start;
    align-items: center;
    gap: 5px;
    min-width: 0;
    margin-top: 2px;
    padding: 5px 8px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--yd-accent) 10%, transparent);
    color: var(--yd-accent);
    font-size: 12px;
    font-weight: 700;
  }

  .note-summary ha-icon {
    width: 14px;
    height: 14px;
  }

  .note-content.muted {
    color: var(--secondary-text-color, #727272);
  }

  .note-links {
    display: grid;
    gap: 8px;
  }

  @container (max-width: 430px) {
    .panel-actions-grid,
    .image-strip {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
`;
