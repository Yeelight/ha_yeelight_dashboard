// 2D 平面图的共用底座：仪表盘只读卡（plan-2d.ts）与编辑器画布（editor/canvas-render.ts）
// 都画同一套「图纸语言」，这里放两边必须一致的那部分——换算、边去重、房间尺寸、SVG 线宽变量。
//
// 为什么分开两个渲染文件却要共用这里：两个文件承载的 state 完全不同（一个是只读几何层，
// 一个是带选中/手柄/虚框的编辑态），合并会让任何一侧的改动都牵动另一侧的事件绑定。
// 但「1 屏幕像素等于多少米」「同一堵墙从哪头数」「标签往哪儿挪」这些一旦两边各写一份，
// 迟早会出现编辑器里墙厚 12cm、仪表盘里墙厚 9cm 这种看不出原因的不一致。
import { WALL_THICKNESS_M, r7 } from "../../../domain/floorplan/geometry";
import type { FloorplanPoint, FloorplanRoomGeometry } from "../../../domain/floorplan/types";

/**
 * 把「想要的屏幕像素字号」换算成 viewBox 用户单位。
 *
 * viewBox 是米制坐标，画布越宽，1 米对应的像素越多。早先按米定字号（如 0.3 米）
 * 在 498px 窄栏里恰好合适，铺满到 1184px 后同一个 0.3 放大到 46px，房间名比墙还粗。
 * 屏幕像素才是真正的可读性单位。
 */
export function pxToUserUnits(px: number, viewBoxWidthMeters: number, renderWidthPx: number): number {
  if (!(viewBoxWidthMeters > 0) || !(renderWidthPx > 0)) return px;
  return r7((px * viewBoxWidthMeters) / renderWidthPx);
}

/**
 * 同一换算，但入参是「当前每米多少屏幕像素」。
 *
 * 编辑器是可缩放画布，拿得到 pxPerMeter 而拿不到稳定的 renderWidthPx（缩放时视口宽度在变）。
 * 两者数学上等价：px / pxPerMeter === px * viewBoxWidth / renderWidthPx。
 */
export function unitsFromPxPerMeter(px: number, pxPerMeter: number): number {
  if (!(pxPerMeter > 0)) return 0;
  return r7(px / pxPerMeter);
}

/** 端点顺序无关的边 key：同一堵墙从哪头数都是同一堵，用于室内/户外共用边去重。 */
export function edgeKey(a: FloorplanPoint, b: FloorplanPoint): string {
  const round = (v: number): number => Math.round(v * 1000) / 1000;
  const left = `${round(a[0])},${round(a[1])}`;
  const right = `${round(b[0])},${round(b[1])}`;
  return left < right ? `${left}|${right}` : `${right}|${left}`;
}

/** 房间短边（米），标签排版与光晕半径都按它收敛。 */
export function roomShortSide(room: FloorplanRoomGeometry): number {
  const w = room.bounds.maxX - room.bounds.minX;
  const h = room.bounds.maxY - room.bounds.minY;
  return Math.min(w, h);
}

/** 房间几何中心（米）。 */
export function roomCenter(room: FloorplanRoomGeometry): [number, number] {
  return [r7((room.bounds.minX + room.bounds.maxX) / 2), r7((room.bounds.minY + room.bounds.maxY) / 2)];
}

/**
 * 亮灯房间中心柔光的半径（米）。
 *
 * 收到短边 30%：0.42 时光晕能铺满大半个房间，看起来不像「灯在发光」
 * 而像「房间地面被染黄了」。
 */
export function roomGlowRadiusM(room: FloorplanRoomGeometry): number {
  return r7(roomShortSide(room) * 0.3);
}

/**
 * 门窗洞口要让墙体真的被「挖穿」的宽度（米）。
 *
 * 墙厚 12cm，缺口只需比它略宽一点。早先按固定 5 屏幕像素给，
 * 墙有 16px 厚时缺口根本穿不过去，观感是「墙上贴了一张白纸」而不是「墙被挖开一个洞」。
 */
export function wallGapWidthM(): number {
  return r7(WALL_THICKNESS_M * 1.15);
}

/** 一张平面图的线宽表（米制用户单位）；由渲染根下发成 CSS 变量，样式表只引用变量。 */
export type PlanStrokeVars = {
  /** 细线（门扇、门弧、家具描边） */
  thin: number;
  /** 中线（窗户双线、栏杆） */
  mid: number;
  /** 最细（发丝线、家具内部符号） */
  hair: number;
  /** 墙体截面描边 */
  edge: number;
  /** 洞口抹墙宽度 */
  gap: number;
  /** 文字光晕宽度 */
  labelHalo: number;
  /** 虚线节奏 "a b" */
  dash: string;
};

/**
 * 按「屏幕像素标称」算出整套线宽。
 *
 * 为什么必须下发成变量而不是各处内联 style：`vector-effect: non-scaling-stroke`
 * 在本项目的 SVG 里实测不生效（计算样式恒为 none），所以线宽只能换算回米制；
 * 而换算需要知道「当前 1 像素等于多少米」，只有渲染根知道这件事。
 */
export function planStrokeVars(unit: (px: number) => number): PlanStrokeVars {
  return {
    thin: unit(1.2),
    mid: unit(2),
    hair: unit(1),
    edge: unit(0.8),
    gap: wallGapWidthM(),
    labelHalo: unit(3.2),
    dash: `${unit(4)} ${unit(3)}`
  };
}

/** 把线宽表拼成可直接写到 <svg style=...> 上的变量串。 */
export function planStrokeVarsCss(vars: PlanStrokeVars): string {
  return [
    `--fp-w-thin:${vars.thin}`,
    `--fp-w-mid:${vars.mid}`,
    `--fp-w-hair:${vars.hair}`,
    `--fp-w-edge:${vars.edge}`,
    `--fp-w-gap:${vars.gap}`,
    `--fp-label-halo:${vars.labelHalo}`,
    `--fp-dash:${vars.dash}`
  ].join(";");
}
