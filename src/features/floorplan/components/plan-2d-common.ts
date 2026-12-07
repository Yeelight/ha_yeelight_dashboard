// 2D 平面图的共用底座：仪表盘只读卡（plan-2d.ts）与编辑器画布（editor/canvas-render.ts）
// 都画同一套「图纸语言」，这里放两边必须一致的那部分——换算、边去重、房间尺寸、SVG 线宽变量。
//
// 为什么分开两个渲染文件却要共用这里：两个文件承载的 state 完全不同（一个是只读几何层，
// 一个是带选中/手柄/虚框的编辑态），合并会让任何一侧的改动都牵动另一侧的事件绑定。
// 但「1 屏幕像素等于多少米」「同一堵墙从哪头数」「标签往哪儿挪」这些一旦两边各写一份，
// 迟早会出现编辑器里墙厚 12cm、仪表盘里墙厚 9cm 这种看不出原因的不一致。
import { nothing, svg, type TemplateResult } from "lit";

import {
  WALL_THICKNESS_M,
  edgeInwardNormal,
  layerWallThickness,
  pointInPolygon,
  r7,
  wallRect
} from "../../../domain/floorplan/geometry";
import { planPaletteFor, styledSlots, type PlanPalette } from "../../../domain/floorplan/plan-appearance";
import type { StyleSlot } from "../../../domain/floorplan/appearance";
import type {
  FloorplanFurnitureStyle,
  FloorplanGeometryLayer,
  FloorplanPoint,
  FloorplanRoomGeometry
} from "../../../domain/floorplan/types";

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
 * 仪表盘里亮灯柔光的半径（米）：从房间中心到最远的轮廓点。
 *
 * 半径盖住整间房，渐变才能一路衰减到墙边；溢出别的房间的部分由房间轮廓裁掉。
 * （roomGlowRadiusM 仍给编辑器预览用：那里没有裁剪，只能收着画。）
 */
export function roomGlowCoverRadiusM(room: FloorplanRoomGeometry): number {
  const [cx, cy] = roomCenter(room);
  let far = 0;
  for (const [x, y] of room.polygon) {
    far = Math.max(far, Math.hypot(x - cx, y - cy));
  }
  return r7(far * 1.02);
}

/**
 * 门窗洞口抹墙线的宽度（米）：正好等于墙厚（跟文档的 wallThickness 走，缺省 = 默认墙厚）。
 *
 * 早先按固定 5 屏幕像素给，墙有 16px 厚时缺口根本穿不过去，观感是「墙上贴了一张白纸」。
 * 但也不能比墙厚：墙骑在房间边线（中线）上，缺口每宽出 1cm，就有 0.5cm 抹进隔壁房间的地面。
 * 墙矩形自带的截面细描边由 planStrokeVars 另加（只多盖住描边本身），见那里的 gap。
 */
export function wallGapWidthM(wallThickness: number = WALL_THICKNESS_M): number {
  return r7(wallThickness);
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
  /** 洞口抹墙宽度（整幅墙厚） */
  gap: number;
  /** 洞口抹墙宽度（半幅：房间一侧 / 隔壁一侧各一条，见 renderOpeningGap） */
  gapHalf: number;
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
export function planStrokeVars(unit: (px: number) => number, wallThickness: number = WALL_THICKNESS_M): PlanStrokeVars {
  const edge = unit(0.8);
  return {
    thin: unit(1.2),
    mid: unit(2),
    hair: unit(1),
    edge,
    // 墙厚 + 墙矩形的截面描边：描边骑在墙面上，不多盖这一条，洞口两脸上会各留半根墙色细线
    gap: r7(wallGapWidthM(wallThickness) + edge),
    // 半幅比「一半墙厚」多出一整条描边：两条半幅在中线上互相压住描边那么宽，接缝处不漏墙色
    gapHalf: r7(wallGapWidthM(wallThickness) / 2 + edge),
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
    `--fp-w-gap-half:${vars.gapHalf}`,
    `--fp-label-halo:${vars.labelHalo}`,
    `--fp-dash:${vars.dash}`
  ].join(";");
}

/**
 * 把派生出的锚色写成「掺进主题纸面」的 CSS 值：`color-mix(锚色 weight%, 纸面变量)`。
 * 掺入比例为 100 或没有锚色时不掺，直接给锚色 / null。主题变量由调用方按各自的样式表传入
 * （仪表盘的纸面是 --fp-room，编辑器是 --fp-ground），派生规则本身不知道这些名字。
 */
export function planFillCss(palette: PlanPalette, paperVar: string): string | null {
  if (!palette.fill) return null;
  return palette.weight >= 100 ? palette.fill : `color-mix(in srgb, ${palette.fill} ${palette.weight}%, var(${paperVar}))`;
}

/**
 * 一处外观 → 内联变量串：`--fx-<name>` 是掺过纸面的填充，`--fx-<name>-line` 是描边（withLine = false 时不给）。
 * 没有落到平面图上的改动时返回 null，调用方写 nothing。
 */
export function planPaletteVars(
  name: string,
  palette: PlanPalette | null,
  paperVar: string,
  withLine = true
): string | null {
  if (!palette) return null;
  const fill = planFillCss(palette, paperVar);
  const vars = [fill ? `--fx-${name}:${fill}` : null, withLine ? `--fx-${name}-line:${palette.stroke}` : null];
  const out = vars.filter(Boolean).join(";");
  return out || null;
}

export type FixtureStyleVars = {
  /** 内联变量串；没有会落到平面图上的颜色时为 null */
  vars: string | null;
  /** 加在家具组上的 class，形如 " has-style has-soft"；空串 = 没有自定义，保持中性线稿 */
  classes: string;
};

/**
 * 槽位 → 符号上对应的笔画（两套样式表共用同一组 class）。
 * 主体沿用既有的 has-style；metal 在线稿里没有对应的笔画，不挂 class。
 */
const SLOT_CLASS: Partial<Record<StyleSlot, string>> = {
  body: "has-style",
  soft: "has-soft",
  glass: "has-glass",
  accent: "has-accent",
  leaf: "has-leaf",
  water: "has-water"
};

/**
 * 家具各槽位的自定义颜色 → 内联变量 + class。主体沿用 --fx-body / --fx-line，其余槽位各挂 --fx-<slot>。
 * 只设了材质、没设颜色的槽位不挂——平面图是线稿，反光度与贴图没有对应笔画，
 * 家具保持中性画法（与 3D styledMaterials 只认改过颜色的槽位一致）。
 * 叶冠在符号里是描边，所以 leaf 挂的是描边色而不是填充色。
 */
export function furnitureStyleVars(style: FloorplanFurnitureStyle | null | undefined): FixtureStyleVars {
  const vars: string[] = [];
  const classes: string[] = [];
  for (const slot of styledSlots(style)) {
    const palette = planPaletteFor({ role: "slot", slot, style: style?.[slot] });
    const slotClass = SLOT_CLASS[slot];
    if (!palette?.fill || !slotClass) continue;
    if (slot === "body") vars.push(`--fx-body:${palette.fill}`, `--fx-line:${palette.stroke}`);
    else if (slot === "leaf") vars.push(`--fx-leaf:${palette.stroke}`);
    else vars.push(`--fx-${slot}:${palette.fill}`);
    classes.push(slotClass);
  }
  return {
    vars: vars.length > 0 ? vars.join(";") : null,
    classes: classes.length > 0 ? ` ${classes.join(" ")}` : ""
  };
}

/** 门窗洞口在墙中线上的那一段（米制）。 */
export type OpeningCut = { x1: number; y1: number; x2: number; y2: number };

/**
 * 洞口抹墙线各半的颜色来源：写成只含 CSS 变量 `--fx-gap` 的 style 串（null = 不写，走样式表的默认色）。
 * 不直接内联 stroke——悬停 / 选中的高亮靠 class 换 stroke，内联会把它们压掉。
 */
export type OpeningGapStroke = {
  /** 某个房间的地面色；房间没自定义地板时为 null */
  floor: (room: FloorplanRoomGeometry) => string | null;
  /** 墙外（没有隔壁房间）那一侧：画布底色 */
  outside: string;
};

/**
 * 门窗洞口的抹墙线：把这一段的墙抹掉。墙厚一分为二——房间这半露出本房间地面，另一半露出隔壁的地面，
 * 墙外那一侧用画布底色。拿不到边的朝内法向（理论上不会）时退回一条整幅通线。
 *
 * 为什么拆两半：一条通线只能一个颜色。整条用本房间地面色，每扇外窗都会往墙外探出半个墙厚的「地板茬」，
 * 通向隔壁的门也会把地板色带到别人地上；整条用纸面色，自定义了地板的房间每个门口都横着一条浅色门槛。
 * 两条半幅各比一半墙厚宽出一条描边，在中线上互相压住，接缝处不漏墙色。
 */
export function renderOpeningGap(
  layer: FloorplanGeometryLayer,
  room: FloorplanRoomGeometry,
  cut: OpeningCut,
  edgeIndex: number | null,
  cls: string,
  stroke: OpeningGapStroke
): TemplateResult {
  const line = (half: "near" | "far" | null, style: string | null, ox: number, oy: number) =>
    svg`<line
      class=${half ? `${cls} is-${half}` : cls}
      x1=${r7(cut.x1 + ox)} y1=${r7(cut.y1 + oy)} x2=${r7(cut.x2 + ox)} y2=${r7(cut.y2 + oy)}
      style=${style ?? nothing}
    ></line>`;
  const inward = edgeIndex === null ? null : edgeInwardNormal(room, edgeIndex);
  if (!inward) return line(null, stroke.floor(room), 0, 0);
  const thickness = layerWallThickness(layer);
  const quarter = thickness / 4;
  // 从洞口中点往墙外走半个墙厚，落在哪间房里哪间就是隔壁
  const probe = thickness / 2 + 0.01;
  const mx = (cut.x1 + cut.x2) / 2;
  const my = (cut.y1 + cut.y2) / 2;
  const neighbor = layer.rooms.find(
    (other) =>
      other !== room && !other.outdoor && pointInPolygon([mx - inward[0] * probe, my - inward[1] * probe], other.polygon)
  );
  return svg`
    ${line("near", stroke.floor(room), inward[0] * quarter, inward[1] * quarter)}
    ${line("far", neighbor ? stroke.floor(neighbor) : stroke.outside, -inward[0] * quarter, -inward[1] * quarter)}
  `;
}

/** 一条边上的墙带矩形（米制，未旋转时的左上角 + 尺寸）与 transform rotate 的原点。 */
export type WallBand = {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  cx: number;
  cy: number;
};

/**
 * 房间一条边上的墙带。整幅（split = false）：骑在边线上的整墙厚，与相邻房间各画一遍、互相重合。
 * 半幅（split = true）：只取落在这间房里的一侧——两侧房间墙色不同的共用墙各画自己那一半，
 * 图上就是建筑平面图里「两间房各自的墙面」，不会出现整堵墙都染成后画那间的颜色。
 */
export function wallBand(
  room: FloorplanRoomGeometry,
  a: FloorplanPoint,
  b: FloorplanPoint,
  split: boolean,
  wallThickness: number = WALL_THICKNESS_M
): WallBand | null {
  const full = wallRect(a, b, wallThickness);
  if (!full) return null;
  const cx = r7((a[0] + b[0]) / 2);
  const cy = r7((a[1] + b[1]) / 2);
  if (!split) return { ...full, cx, cy };
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  // 法向试探：从边中点沿法向往里走半个墙厚，落在这间房里就是这一侧
  let nx = -dy / len;
  let ny = dx / len;
  const probe = wallThickness / 2 + 0.01;
  if (!pointInPolygon([cx + nx * probe, cy + ny * probe], room.polygon)) {
    nx = -nx;
    ny = -ny;
  }
  const quarter = wallThickness / 4;
  return {
    x: r7(full.x + nx * quarter),
    y: r7(full.y + quarter + ny * quarter),
    width: full.width,
    height: r7(wallThickness / 2),
    rotation: full.rotation,
    cx: r7(cx + nx * quarter),
    cy: r7(cy + ny * quarter)
  };
}

/**
 * 两侧房间墙色不同的共用墙（边 key 集合），这些边上的墙带要各画半幅，见 wallBand。
 * 墙色相同（或都没设）的共用墙不在里面——照旧画整幅，中间不多一道分缝。
 *
 * 「共用」按几何算而不是只认两端点都相同的边：走道这类长房间的一整条边，对面可能压着两三间小房各半条边
 * （丁字相接）。只认端点的话这些边都算不上共用，长房间画整幅就把小房间那一侧的墙色盖掉。
 */
export function splitWallEdges(
  layer: FloorplanGeometryLayer,
  wallFillOf: (room: FloorplanRoomGeometry) => string | null
): Set<string> {
  const walls: { room: FloorplanRoomGeometry; fill: string; a: FloorplanPoint; b: FloorplanPoint }[] = [];
  for (const room of layer.rooms) {
    if (room.outdoor) continue;
    const fill = wallFillOf(room) ?? "";
    room.polygon.forEach((point, index) => {
      const next = room.polygon[(index + 1) % room.polygon.length];
      if (point && next) walls.push({ room, fill, a: point, b: next });
    });
  }
  return new Set(
    walls
      .filter((wall) => walls.some((other) => other.room !== wall.room && other.fill !== wall.fill && sharesWallFace(wall, other)))
      .map((wall) => edgeKey(wall.a, wall.b))
  );
}

type WallEdge = { a: FloorplanPoint; b: FloorplanPoint };

/** 两条边是否共线且有一段正长度的重叠（共用一堵墙）；只共一个端点的转角不算。 */
function sharesWallFace(wall: WallEdge, other: WallEdge): boolean {
  const dx = wall.b[0] - wall.a[0];
  const dy = wall.b[1] - wall.a[1];
  const len = Math.hypot(dx, dy);
  if (len <= 0) return false;
  for (const point of [other.a, other.b]) {
    // 叉积 = 这条边到该点的距离 × 边长；坐标是米制小数，留 1e-5 的容差
    if (Math.abs(dx * (point[1] - wall.a[1]) - dy * (point[0] - wall.a[0])) > 1e-5) return false;
  }
  const t0 = ((other.a[0] - wall.a[0]) * dx + (other.a[1] - wall.a[1]) * dy) / len;
  const t1 = ((other.b[0] - wall.a[0]) * dx + (other.b[1] - wall.a[1]) * dy) / len;
  return Math.min(Math.max(t0, t1), len) - Math.max(Math.min(t0, t1), 0) > 1e-6;
}
