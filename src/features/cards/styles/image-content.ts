import { css } from "lit";

/**
 * 图片内容（摄像头快照、图片轮播）：`image-*` 系列。
 * 统一处理取景框、进度点与字幕，保证竖图与横图都不把卡片撑变形。
 */
export const dashboardCardImageStyles = css`

  .image-feature,
  .image-thumb {
    display: grid;
    padding: 0;
    overflow: hidden;
    color: inherit;
    text-align: left;
    text-decoration: none;
  }

  .image-feature {
    min-height: 210px;
    position: relative;
  }

  .image-frame {
    position: relative;
    display: block;
    aspect-ratio: 16 / 8;
    min-height: 160px;
    overflow: hidden;
    background: color-mix(in srgb, var(--yd-accent) 8%, var(--yd-surface-muted));
  }

  .image-counter {
    justify-self: start;
    padding: 4px 8px;
    border-radius: 999px;
    background: var(--yd-accent-soft);
    color: var(--yd-accent-ink);
    font-size: 12px;
    font-weight: 600;
  }

  .image-progress {
    position: absolute;
    left: 12px;
    right: 12px;
    bottom: 12px;
    height: 3px;
    border-radius: 999px;
    background: color-mix(in srgb, black 24%, transparent);
    overflow: hidden;
  }

  .image-progress i {
    display: block;
    width: var(--image-progress);
    height: 100%;
    border-radius: inherit;
    background: var(--yd-accent);
  }

  .image-frame img,
  .image-thumb img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .image-caption {
    padding: 12px;
  }

  .image-strip {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }

  .image-dots {
    display: flex;
    justify-content: center;
    gap: 4px;
    min-height: 8px;
  }

  .image-dots span {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--yd-text-muted) 34%, transparent);
  }

  .image-dots span.active {
    width: 18px;
    background: var(--yd-selected-color);
  }

  .image-thumb {
    grid-template-rows: 74px auto;
  }

  .image-thumb span {
    padding: 8px 12px;
    color: var(--yd-text-muted);
    font-size: 12px;
  }
`;
