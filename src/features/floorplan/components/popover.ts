/**
 * 选中浮层的摆放：点中谁，快捷操作就贴在谁旁边。
 *
 * 这里只做几何，不碰 DOM：传入被选中对象在视口里的位置和浮层的实际尺寸，
 * 得出浮层左上角与箭头位置。纯函数便于单测覆盖各种贴边情形。
 *
 * 以前浮层只锚横向、纵向一律贴视口上沿或下沿——点到画面中部的设备，
 * 浮层却出现在 300px 外的边缘；房间清单更是一块 292px 的右侧抽屉，把户型挤窄。
 */

export type PopoverRect = { x: number; y: number; w: number; h: number };
export type PopoverPoint = { x: number; y: number };

export type PopoverAnchor = {
  /** 被选中对象在视口内的包围盒（px）。量不到时为 null。 */
  rect: PopoverRect | null;
  /** 指针落点（视口内 px）：箭头指向它；没有包围盒时浮层贴着它。 */
  point: PopoverPoint | null;
  /** 大目标（房间地面）：浮层贴着点击处，而不是绕开整个包围盒。 */
  spacious: boolean;
};

export type PopoverSide = "right" | "left" | "bottom" | "top";
export type PopoverPlacement = {
  left: number;
  top: number;
  side: PopoverSide | "none";
  /** 箭头沿浮层边缘的位置（px，自上沿 / 自左沿） */
  tip: number;
  /** 这一侧给浮层留的最大高度（px）：超出的内容在浮层内部滚动 */
  maxH: number;
}

/** 浮层与选中对象之间的缝。 */
export const POPOVER_GAP = 12;
/** 浮层离视口边缘至少这么远。 */
export const POPOVER_MARGIN = 12;
/** 箭头离浮层边角至少这么远，避免顶到圆角上。 */
const TIP_INSET = 18;
/** 点目标周围让开的半径（px）。 */
const POINT_CLEARANCE = 14;
/** 上下两侧空间再紧也给浮层留这么多高度，否则连标题都放不下。 */
const MIN_POPOVER_HEIGHT = 140;
/** 贴着点目标时，标题行相对落点的高度：让"标题"正对指针。 */
const POINT_TITLE_OFFSET = 30;
/** 任一边超过这个尺寸的目标按"大目标"处理（不绕开整个包围盒）。 */
export const SPACIOUS_PX = 280;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * 算浮层该摆哪。
 *
 * 候选顺序固定为 右 → 左 → 下 → 上（阅读方向），取第一个完整落在视口内的；
 * 都放不下时取可见面积最大的那个，再夹进视口。
 */
export function placePopover(
  anchor: PopoverAnchor | null,
  pop: { w: number; h: number },
  viewport: { w: number; h: number }
): PopoverPlacement {
  const vw = Math.max(0, viewport.w);
  const vh = Math.max(0, viewport.h);
  const marginX = Math.min(POPOVER_MARGIN, vw / 2);
  const marginY = Math.min(POPOVER_MARGIN, vh / 2);
  const fullHeight = Math.max(0, vh - marginY * 2);
  if (!anchor || (!anchor.rect && !anchor.point)) {
    return { left: marginX, top: marginY, side: "none", tip: 0, maxH: fullHeight };
  }

  const rect = anchor.rect;
  const center = rect ? { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 } : null;
  const point = anchor.point ?? center ?? null;
  if (!point) return { left: marginX, top: marginY, side: "none", tip: 0, maxH: fullHeight };

  const spacious = anchor.spacious || !rect || rect.w > SPACIOUS_PX || rect.h > SPACIOUS_PX;
  const box: PopoverRect =
    rect && !spacious
      ? rect
      : {
          x: point.x - POINT_CLEARANCE,
          y: point.y - POINT_CLEARANCE,
          w: POINT_CLEARANCE * 2,
          h: POINT_CLEARANCE * 2
        };
  // 箭头指向落点，但落点必须在被让开的范围边上（点在大件边缘时箭头不该飘到外面）
  const aim = { x: clamp(point.x, box.x, box.x + box.w), y: clamp(point.y, box.y, box.y + box.h) };
  const boxCx = box.x + box.w / 2;
  const boxCy = box.y + box.h / 2;

  const candidates: Array<{ side: PopoverSide; left: number; top: number }> = spacious
    ? [
        { side: "right", left: box.x + box.w + POPOVER_GAP, top: aim.y - POINT_TITLE_OFFSET },
        { side: "left", left: box.x - POPOVER_GAP - pop.w, top: aim.y - POINT_TITLE_OFFSET },
        { side: "bottom", left: aim.x - POINT_TITLE_OFFSET, top: box.y + box.h + POPOVER_GAP },
        { side: "top", left: aim.x - POINT_TITLE_OFFSET, top: box.y - POPOVER_GAP - pop.h }
      ]
    : [
        { side: "right", left: box.x + box.w + POPOVER_GAP, top: boxCy - pop.h / 2 },
        { side: "left", left: box.x - POPOVER_GAP - pop.w, top: boxCy - pop.h / 2 },
        { side: "bottom", left: boxCx - pop.w / 2, top: box.y + box.h + POPOVER_GAP },
        { side: "top", left: boxCx - pop.w / 2, top: box.y - POPOVER_GAP - pop.h }
      ];

  const fits = (candidate: { left: number; top: number }): boolean =>
    candidate.left >= marginX &&
    candidate.top >= marginY &&
    candidate.left + pop.w <= vw - marginX &&
    candidate.top + pop.h <= vh - marginY;
  const visibleArea = (candidate: { left: number; top: number }): number => {
    const w = Math.max(0, Math.min(candidate.left + pop.w, vw - marginX) - Math.max(candidate.left, marginX));
    const h = Math.max(0, Math.min(candidate.top + pop.h, vh - marginY) - Math.max(candidate.top, marginY));
    return w * h;
  };
  const chosen = candidates.find(fits) ?? candidates.reduce((best, candidate) => (visibleArea(candidate) > visibleArea(best) ? candidate : best));

  const left = clamp(chosen.left, marginX, Math.max(marginX, vw - marginX - pop.w));
  const top = clamp(chosen.top, marginY, Math.max(marginY, vh - marginY - pop.h));
  const horizontal = chosen.side === "right" || chosen.side === "left";
  const tip = horizontal
    ? clamp(aim.y - top, TIP_INSET, Math.max(TIP_INSET, pop.h - TIP_INSET))
    : clamp(aim.x - left, TIP_INSET, Math.max(TIP_INSET, pop.w - TIP_INSET));
  // 放在上下两侧时，这一侧从物件边缘到视口边只有这么多空间；左右两侧可以用整个高度
  const maxH =
    chosen.side === "bottom"
      ? Math.max(MIN_POPOVER_HEIGHT, vh - marginY - (box.y + box.h + POPOVER_GAP))
      : chosen.side === "top"
        ? Math.max(MIN_POPOVER_HEIGHT, box.y - POPOVER_GAP - marginY)
        : fullHeight;
  return { left, top, side: chosen.side, tip, maxH };
}

/** 把浮层钉在某个位置（逐级进入时内容原地替换），只做视口夹紧。 */
export function lockPopover(
  at: { left: number; top: number },
  pop: { w: number; h: number },
  viewport: { w: number; h: number }
): PopoverPlacement {
  const vw = Math.max(0, viewport.w);
  const vh = Math.max(0, viewport.h);
  const marginX = Math.min(POPOVER_MARGIN, vw / 2);
  const marginY = Math.min(POPOVER_MARGIN, vh / 2);
  return {
    left: clamp(at.left, marginX, Math.max(marginX, vw - marginX - pop.w)),
    top: clamp(at.top, marginY, Math.max(marginY, vh - marginY - pop.h)),
    side: "none",
    tip: 0,
    maxH: Math.max(0, vh - marginY * 2)
  };
}
