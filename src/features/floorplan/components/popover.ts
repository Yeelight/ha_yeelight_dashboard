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

function overlapArea(a: PopoverRect, b: PopoverRect): number {
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return w * h;
}

/** 推出挂件后与挂件之间留的缝。 */
const OBSTACLE_GAP = 8;

/**
 * 把浮层从 blockers 里推出来：每一步沿压进去最浅的方向推到刚好不压（多留 OBSTACLE_GAP），
 * 直到不压任何一块；中途出了 limit 就放弃（返回 null）。
 */
function pushOut(
  start: PopoverRect,
  blockers: readonly PopoverRect[],
  limit: { minX: number; minY: number; maxX: number; maxY: number }
): PopoverRect | null {
  const box = { ...start };
  for (let step = 0; step < blockers.length * 2 + 1; step += 1) {
    const hit = blockers.find((other) => overlapArea(box, other) > 0);
    if (!hit) return box;
    const pushLeft = box.x + box.w - hit.x + OBSTACLE_GAP;
    const pushRight = hit.x + hit.w - box.x + OBSTACLE_GAP;
    const pushUp = box.y + box.h - hit.y + OBSTACLE_GAP;
    const pushDown = hit.y + hit.h - box.y + OBSTACLE_GAP;
    const least = Math.min(pushLeft, pushRight, pushUp, pushDown);
    if (least === pushLeft) box.x -= pushLeft;
    else if (least === pushRight) box.x += pushRight;
    else if (least === pushUp) box.y -= pushUp;
    else box.y += pushDown;
    if (box.x < limit.minX || box.y < limit.minY || box.x > limit.maxX || box.y > limit.maxY) return null;
  }
  return null;
}

/**
 * 算浮层该摆哪。
 *
 * 候选顺序固定为 右 → 左 → 下 → 上（阅读方向），取第一个完整落在视口内、且不压 obstacles 的；
 * obstacles 是不许被盖住的东西（画布两角的看板挂件）。都放不下时，把落在视口内的候选沿「压进去最浅的
 * 方向」推出挂件和被点的物件（推出视口的不算），取挪动距离最短的；还推不开才取
 * 「可见面积 − 两倍压住 obstacles 的面积」最大的那个，再夹进视口。没有 obstacles 时与从前完全一样。
 */
export function placePopover(
  anchor: PopoverAnchor | null,
  pop: { w: number; h: number },
  viewport: { w: number; h: number },
  obstacles: readonly PopoverRect[] = []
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

  type Candidate = { left: number; top: number };
  const visibleArea = (candidate: Candidate): number => {
    const w = Math.max(0, Math.min(candidate.left + pop.w, vw - marginX) - Math.max(candidate.left, marginX));
    const h = Math.max(0, Math.min(candidate.top + pop.h, vh - marginY) - Math.max(candidate.top, marginY));
    return w * h;
  };
  // 浮层压在 obstacles 上的总面积
  const coveredArea = (candidate: Candidate): number => {
    let total = 0;
    for (const obstacle of obstacles) {
      const w = Math.max(0, Math.min(candidate.left + pop.w, obstacle.x + obstacle.w) - Math.max(candidate.left, obstacle.x));
      const h = Math.max(0, Math.min(candidate.top + pop.h, obstacle.y + obstacle.h) - Math.max(candidate.top, obstacle.y));
      total += w * h;
    }
    return total;
  };
  const fits = (candidate: Candidate): boolean =>
    candidate.left >= marginX &&
    candidate.top >= marginY &&
    candidate.left + pop.w <= vw - marginX &&
    candidate.top + pop.h <= vh - marginY &&
    coveredArea(candidate) === 0;
  const score = (candidate: Candidate): number => visibleArea(candidate) - coveredArea(candidate) * 2;
  // 落在视口内、但压着挂件的候选：推出去再比。被点的物件也算一块不许被盖住的东西。
  // 平板宽度下挂件把画布下沿占满，点下半部分的设备时四个候选必压挂件，靠这一步才有干净的位置。
  const settle = (): (Candidate & { side: PopoverSide }) | null => {
    const limit = {
      minX: marginX,
      minY: marginY,
      maxX: Math.max(marginX, vw - marginX - pop.w),
      maxY: Math.max(marginY, vh - marginY - pop.h)
    };
    const blockers = box ? [...obstacles, box] : [...obstacles];
    let best: (Candidate & { side: PopoverSide; moved: number }) | null = null;
    for (const candidate of candidates) {
      if (candidate.left < limit.minX || candidate.top < limit.minY) continue;
      if (candidate.left > limit.maxX || candidate.top > limit.maxY) continue;
      const settled = pushOut({ x: candidate.left, y: candidate.top, w: pop.w, h: pop.h }, blockers, limit);
      if (!settled) continue;
      const moved = Math.abs(settled.x - candidate.left) + Math.abs(settled.y - candidate.top);
      if (!best || moved < best.moved) {
        best = { left: settled.x, top: settled.y, side: candidate.side, moved };
      }
    }
    return best;
  };
  const chosen =
    candidates.find(fits) ??
    settle() ??
    candidates.reduce((best, candidate) => (score(candidate) > score(best) ? candidate : best));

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
