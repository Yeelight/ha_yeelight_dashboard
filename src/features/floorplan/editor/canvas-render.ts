// 编辑器画布渲染：把户型几何画成 SVG，不持有任何状态。
//
// 所有图形都用 lit 的 svg 模板生成——用 html 模板的话，嵌套表达式会被解析成
// 独立模板，脱离 <svg> 上下文后变成 HTMLUnknownElement，浏览器直接不画。
// 同理 points 只能用 attribute 绑定：SVG 元素上的 points 是只读 SVGPointList，
// 属性赋值会静默失效。
import { html, nothing, svg, type TemplateResult } from "lit";

/** 渲染结果：要么是一段模板，要么空（`nothing` 让 Lit 一个节点都不建）。 */
type Renderable = TemplateResult | typeof nothing;

import {
  doorPlanSymbol,
  formatArea,
  formatMeters,
  gridLines,
  gridStep,
  layerExtent,
  layerWallThickness,
  r7,
  roomArea,
  windowSymbol
} from "../../../domain/floorplan/geometry";
import { isElevatedFixture, planPaletteFor, type PlanPalette } from "../../../domain/floorplan/plan-appearance";
import type {
  FloorplanDoorGeometry,
  FloorplanGeometryLayer,
  FloorplanOpeningMaterial,
  FloorplanPoint,
  FloorplanRoomGeometry,
  FloorplanWindowGeometry
} from "../../../domain/floorplan/types";

import { viewBoxFromImage } from "./drawing";
import { furnitureSymbol, windowSillClass } from "../components/plan-2d";
import { floorPatternDefs, floorPatternOverlay } from "../components/plan-2d-patterns";
import { fixtureFootprint } from "../../../domain/floorplan/catalog";
import {
  edgeKey,
  furnitureStyleVars,
  planFillCss,
  planPaletteVars,
  renderOpeningGap,
  type OpeningGapStroke,
  planStrokeVars,
  planStrokeVarsCss,
  roomCenter,
  roomGlowRadiusM,
  roomShortSide,
  splitWallEdges,
  unitsFromPxPerMeter,
  wallBand
} from "../components/plan-2d-common";
import { localizeLanguage, type TranslationKey } from "../../../shared/i18n/index";
import type { CanvasView } from "./view";

export type EditorImage = { dataUrl: string; widthPx: number; heightPx: number; ppm: number } | null;

export type FixtureKind = "door" | "window" | "furniture";

/** 家具缩放/旋转手柄位置：四角等比、四边单轴、外加旋转。 */
export type FixtureHandle = "nw" | "ne" | "sw" | "se" | "n" | "e" | "s" | "w" | "rotate";

export type CanvasHandlers = {
  onSelectRoom: (roomId: string) => void;
  onVertexDown: (event: PointerEvent, roomId: string, index: number) => void;
  onFixtureDown: (event: PointerEvent, kind: FixtureKind, id: string) => void;
  /** 家具缩放/旋转手柄按下。 */
  onFixtureHandleDown: (event: PointerEvent, kind: FixtureKind, id: string, handle: FixtureHandle) => void;
  /** 唯一的 pointerdown 入口：内部先做空格/中键/双指的平移接管（见 panel.onCanvasPointerDown）。
   *  Lit 模板里同一元素不能重复绑定同名属性——两个 @pointerdown 会让 Lit 的 AttributePart 与 DOM 节点错位，
   *  之后所有子节点插值整体偏移（缩放胶囊曾因此渲染成函数源码文本）。 */
  onPointerDown: (event: PointerEvent) => void;
  onPointerMove: (event: PointerEvent) => void;
  onPointerUp: (event: PointerEvent) => void;
  /** 指针离开画布：清掉放置预览，否则虚线草图会停在上一处不动 */
  onPointerLeave: () => void;
  onWheel: (event: WheelEvent) => void;
  onZoom: (factor: number) => void;
  onFitView: () => void;
  /** 空状态三选一。 */
  onEmptyPick: (choice: "analyze" | "upload" | "draw") => void;
};

/** 标注字号的分类倍率（已按「物件 → 类别 → 文档全局 → 1」回退链算好）。 */
export type LabelScales = { room: number; furniture: number; fixture: number };

export type CanvasState = {
  /** UI 语言，缺省中文 */
  language?: string;
  layer: FloorplanGeometryLayer | null;
  image: EditorImage;
  imageOpacity: number;
  drawingPoints: FloorplanPoint[];
  calibrationPts: FloorplanPoint[] | null;
  selectedRoomId: string | null;
  /** 单选中的构件（门窗/家具）；房间单选走 selectedRoomId。 */
  selectedFixture: { kind: FixtureKind; id: string } | null;
  /** 房间名字号倍率（文档 labelScale，缺省 1）。 */
  labelScale: number;
  /** 标注内容：房名 / 房名+面积+灯数 / 不显示。 */
  labelMode: "full" | "name" | "hidden";
  /** 有灯亮着的房间（房间 id）：画地面光晕、灯数用暖色。 */
  litRooms: ReadonlySet<string>;
  /** 分类标注倍率。 */
  labelScales: LabelScales;
  /** 当前视口（null = 尚未测量容器，退回底图/默认 viewBox）。 */
  view: CanvasView | null;
  /** 相对适配视图的缩放百分比。 */
  zoomPercent: number;
  panning: boolean;
  spaceHeld: boolean;
  /** 屏幕每米像素数：吸附半径、手柄尺寸按它换算成"屏幕恒定"。 */
  pxPerMeter: number;
  /** 画房间时鼠标吸附到的点（已换算成米）。 */
  snapPoint: FloorplanPoint | null;
  /** 当前工具的一句操作提示（画布左下角）。 */
  hint: string | null;
  /** 空状态：没有底图也没有房间时画布中央的三选一。 */
  empty: boolean;
  analyzeReady: boolean;
  tool: string;
  /** 多选项（高亮）；框选矩形；对齐参考线 */
  multiSelection: Array<{ kind: FixtureKind | "room"; id: string }>;
  marquee: { a: FloorplanPoint; b: FloorplanPoint } | null;
  alignGuide: { axis: "x" | "y"; pos: number } | null;
  /** 场景包围盒（米），参考线要画满整个户型 */
  sceneBounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
  /** 放置预览：门/窗/家具跟着鼠标走的虚线草图（点下不落，抬起才落） */
  placePreview: PlacePreview | null;
  /** 程序识别出的候选房间（米）：半透明多边形（主题强调色）叠在底图上，等用户确认。 */
  tracePreview?: FloorplanPoint[][] | null;
};

/** 放置预览的几何：门窗给宽度，家具给尺寸与旋转。 */
export type PlacePreview = {
  kind: "door" | "window" | "furniture";
  at: FloorplanPoint;
  width: number;
  size: [number, number];
  rotation: number;
  /** 预览落在墙上（门窗）时为 true，否则画成不可放置的红色虚线 */
  onWall: boolean;
};

/** 画布 viewBox：有底图就跟底图像素尺寸一致，否则用默认图幅。 */
export function canvasViewBox(image: EditorImage): string {
  const box = viewBoxFromImage(image);
  return box ? `0 0 ${box.width} ${box.height}` : "0 0 12 9";
}

/**
 * 房间名字号（米制）：按房间短边自适应，再乘用户设置的倍率。
 * 固定 0.35px 在小房间里会撑满整间、把墙面和家具全挡住。
 */
export function roomLabelSizeM(room: FloorplanRoomGeometry, labelScale = 1): number {
  const w = room.bounds.maxX - room.bounds.minX;
  const h = room.bounds.maxY - room.bounds.minY;
  const short = Math.min(w, h);
  return Math.round(Math.max(0.14, Math.min(0.36, short * 0.12)) * labelScale * 1000) / 1000;
}

/** 构件标注字号（米）：门窗家具在平面上比房间小得多，固定一档 0.15m 再乘倍率。 */
export function fixtureLabelSizeM(labelScale = 1): number {
  return Math.round(0.15 * labelScale * 1000) / 1000;
}

/** 顶点手柄半径（米）：屏幕恒定约 7px，夹在 0.06~0.5m 之间，缩放两端都能抓到。 */
export function handleRadiusM(pxPerMeter: number): number {
  if (!(pxPerMeter > 0)) return 0.18;
  return Math.max(0.06, Math.min(0.5, 7 / pxPerMeter));
}

/**
 * 画布上的外观只挂 CSS 变量，颜色由 panel.styles.ts 决定——
 * 悬停 / 选中的高亮靠 class 换色，内联 fill / stroke 会把它们压掉。
 *
 * 派生规则与仪表盘平面图是同一个纯函数（domain/floorplan/plan-appearance.ts），掺进纸面的比例也一致：
 * 编辑器里看到的地板色就是保存后仪表盘上的颜色，用户才不会在编辑器里挑好颜色、保存后又觉得"变了色"。
 * 房名靠描边光晕保持可读。
 * 地板只输出 --fx-floor：地板色只属于房间自己。门窗洞口的抹墙线例外——它抹掉的是墙，露出来的就该是两侧的地面，
 * 所以拆成两半、各自挂上所在房间的地面色（见 plan-2d-common 的 renderOpeningGap）。
 */
const ROOM_PAPER_VAR = "--fp-ground";
const WALL_PAPER_VAR = "--fp-wall-2d";
/** 画布里地面图案的 id 前缀（一页只有一个编辑画布）。 */
const FLOOR_PATTERN_PREFIX = "room-plan";

/** 房间地面；户外区域单独一个 class，不吃室内地板外观。 */
function floorPalette(room: FloorplanRoomGeometry): PlanPalette | null {
  return room.outdoor ? null : planPaletteFor({ role: "floor", style: room.floor });
}

function floorVars(palette: PlanPalette | null): string | null {
  return planPaletteVars("floor", palette, ROOM_PAPER_VAR);
}

/** 房间墙面；没碰过墙面设置时为 null，墙体走主题墙色。 */
function wallVars(room: FloorplanRoomGeometry): string | null {
  return planPaletteVars("wall", planPaletteFor({ role: "wall", style: room.wall }), WALL_PAPER_VAR, false);
}

/** 门扇 / 窗框：自定义色直接用，木色 / 烤漆掺墙面色，没碰过材质与颜色的保持主题默认。 */
function partVars(kind: "door" | "window", material: FloorplanOpeningMaterial, color: string | null): string | null {
  return planPaletteVars("part", planPaletteFor({ role: "opening", kind, material, color }), WALL_PAPER_VAR, false);
}

/** 洞口抹墙线用的地面色（挂成 --fx-gap，由 panel.styles.ts 取用）；房间没自定义地板时为 null，走画布地面色。 */
function floorGapVars(room: FloorplanRoomGeometry): string | null {
  const palette = floorPalette(room);
  const fill = palette ? planFillCss(palette, ROOM_PAPER_VAR) : null;
  return fill ? `--fx-gap:${fill}` : null;
}

const gapStroke: OpeningGapStroke = { floor: floorGapVars, outside: "--fx-gap: var(--fp-surface)" };

/**
 * 房间地面（含选中描边与顶点手柄）。
 *
 * 只画地面，不画光晕与标注：三者要分别落在不同图层——
 * 地面 → 地面网格 → 光晕 → 标注，挤在同一个函数里就没法插入中间那一层。
 */
function renderRoomBody(
  room: FloorplanRoomGeometry,
  state: CanvasState,
  handleRadius: number,
  handlers: CanvasHandlers,
  multiIds: ReadonlySet<string>
): TemplateResult {
  const t = (key: TranslationKey, values?: Record<string, string | number>) => localizeLanguage(state.language, key, values);
  const selected = room.roomId === state.selectedRoomId;
  const multi = multiIds.has(room.roomId);
  const lit = state.litRooms.has(room.roomId);
  const points = room.polygon.map((point) => `${point[0]},${point[1]}`).join(" ");
  const palette = floorPalette(room);
  return svg`
    <polygon
      class=${["room-poly", selected ? "selected" : "", multi ? "multi-selected" : "", room.outdoor ? "outdoor" : "", lit ? "lit" : ""].filter(Boolean).join(" ")}
      points=${points}
      style=${floorVars(palette) ?? nothing}
      data-room-id=${room.roomId}
      @click=${() => handlers.onSelectRoom(room.roomId)}
    ></polygon>
    ${floorPatternOverlay(FLOOR_PATTERN_PREFIX, room, palette?.pattern ?? "none")}
    ${selected
      ? room.polygon.map(
          (point, index) => svg`
            <circle
              class="room-vertex"
              cx=${point[0]}
              cy=${point[1]}
              r=${handleRadius}px
              data-room-id=${room.roomId}
              data-vertex=${index}
              @pointerdown=${(event: PointerEvent) => handlers.onVertexDown(event, room.roomId, index)}
            ></circle>
          `
        )
      : nothing}
  `;
}

function renderRoomLabelFor(room: FloorplanRoomGeometry, state: CanvasState): Renderable {
  // 物件级倍率优先，其次类别，最后文档全局；不相乘，避免用户在两处都设了值后心算
  const scale = room.labelScale ?? state.labelScales.room;
  const [cx, cy] = roomCenter(room);
  return renderRoomLabel(room, state, scale, cx, cy);
}

/**
 * 房间标注：房名 + 面积（+ 亮灯提示），两行排版。
 *
 * 参考建筑平面图习惯——房名最大最沉、面积次之偏灰、运行态信息最小放最后。
 * 编辑器只需要"我画的是哪间、有多大"，所以灯数只在与 HA 区域关联后才出现，
 * 且只写"亮着"（没绑实体时写总数会让人以为灯被删了）。
 * labelMode 为 name 时只留房名，hidden 时全不画（用户可能要用底图自己的标注）。
 */
function renderRoomLabel(
  room: FloorplanRoomGeometry,
  state: CanvasState,
  scale: number,
  cx: number,
  cy: number
): Renderable {
  if (state.labelMode === "hidden") return nothing;
  if (!room.name && state.labelMode === "name") return nothing;
  const nameSize = roomLabelSizeM(room, scale);
  const metaSize = Math.round(nameSize * 0.52 * 1000) / 1000;
  const name = room.name ?? localizeLanguage(state.language, "fp_editor.unnamed");
  // 标签整体上移，把房间中心让给吸顶灯与用户摆的家具。
  //
  // 吸顶灯永远在房间几何中心附近，标签压在上面就互相打架；
  // 上移到短边 22% 处，中心留给灯，标签落在靠墙一侧的空白区（与仪表盘 2D 同法）。
  const labelShift = -roomShortSide(room) * 0.22;
  if (state.labelMode === "name") {
    return svg`<text class="room-label" x=${cx} y=${r7(cy + labelShift + nameSize * 0.34)} style=${`font-size:${nameSize}px`}>${name}</text>`;
  }
  // 两行整体垂直居中：房名在上，面积/灯数在下
  const nameY = r7(cy + labelShift - metaSize * 0.35);
  const metaY = r7(nameY + nameSize * 0.62 + metaSize * 0.5);
  const area = roomArea(room);
  const meta = room.outdoor
    ? localizeLanguage(state.language, "fp_editor.outdoor_area", { area: formatArea(area) })
    : state.litRooms.has(room.roomId)
      ? localizeLanguage(state.language, "fp_editor.area_lit", { area: formatArea(area) })
      : formatArea(area);
  return svg`<g class="room-label-group" pointer-events="none">
    <text class="room-label" x=${cx} y=${nameY} style=${`font-size:${nameSize}px`}>${name}</text>
    <text class=${state.litRooms.has(room.roomId) ? "room-meta lit" : "room-meta"} x=${cx} y=${metaY} style=${`font-size:${metaSize}px`}>${meta}</text>
  </g>`;
}

/**
 * 屏幕像素 → 米制用户单位。
 *
 * viewBox 是米制坐标：放大后 1 米对应更多像素，任何按米写死的线宽/字号都会
 * 跟着缩放变粗变糊。标称像素再折回米制，缩放时观感恒定。
 * 换算本身与仪表盘共用（plan-2d-common），此处只固定「每米多少像素」这个入参。
 */
function screenUnits(px: number, pxPerMeter: number): number {
  return unitsFromPxPerMeter(px, pxPerMeter);
}

/**
 * 米制网格：给画房间一个尺度参照。
 *
 * 没有网格时用户无法判断自己点的两个墙角是 2 米还是 3 米，只能先画完再看边长。
 * 网格步长按当前视口跨度反算（约 8~12 格），缩放时不会密成一片或稀到没有。
 *
 * 线宽走 svg 根下发的 --fp-w-hair / --fp-w-thin，不在每条线上内联：
 * 编辑器一次可能铺上百条线，逐条算并写 style 会在缩放时产生整屏重排。
 */
function renderGrid(state: CanvasState, onFloor = false): Renderable {
  const { layer, pxPerMeter } = state;
  if (!layer || layer.rooms.length === 0) return nothing;
  const extent = layerExtent(layer);
  if (!extent) return nothing;
  const pad = Math.max(1, (extent.maxX - extent.minX) * 0.08);
  const view = state.view;
  const minX = view ? view.x : extent.minX - pad;
  const minY = view ? view.y : extent.minY - pad;
  const maxX = view ? view.x + view.w : extent.maxX + pad;
  const maxY = view ? view.y + view.h : extent.maxY + pad;
  const step = gridStep(Math.max(maxX - minX, maxY - minY), 10);
  if (!(step > 0)) return nothing;
  const xs = gridLines(minX, maxX, step);
  const ys = gridLines(minY, maxY, step);
  // 直接用 value/step 判断主次：之前的 isMajor 也做了同一件事，
  // 但多套了一层浮点比较；gridLines 生成的必然是 step 的整数倍。
  const isMajor = (value: number): boolean => Math.round(value / step) % 5 === 0;
  const cls = onFloor ? "canvas-grid fp-grid-on-floor" : "canvas-grid";
  return svg`<g class=${cls} pointer-events="none">
    ${xs.map(
      (x) => svg`<line class=${isMajor(x) ? "grid-line major" : "grid-line"} x1=${x} y1=${minY} x2=${x} y2=${maxY}></line>`
    )}
    ${ys.map(
      (y) => svg`<line class=${isMajor(y) ? "grid-line major" : "grid-line"} x1=${minX} y1=${y} x2=${maxX} y2=${y}></line>`
    )}
  </g>`;
}

/**
 * 墙体：按文档的墙厚（默认 12cm）画成矩形带。
 *
 * 原来房间只有一圈 1.5px 描边，放大后是一条线而不是一堵墙——
 * 门窗从墙上"长出来"就显得没有依托。填色矩形在转角处是实心的，
 * 也让门窗洞口（构件自己用画布底色抹一段）有了被切开的效果。
 * 户外房间只在与室内共用边之外画细栏杆，与 12cm 实墙在图上明确区分。
 */
function renderWalls(state: CanvasState): Renderable {
  const { layer } = state;
  if (!layer || layer.rooms.length === 0) return nothing;
  const indoorEdges = new Set<string>();
  for (const room of layer.rooms) {
    if (room.outdoor) continue;
    room.polygon.forEach((point, index) => {
      const next = room.polygon[(index + 1) % room.polygon.length];
      if (next) indoorEdges.add(edgeKey(point, next));
    });
  }
  const rects: TemplateResult[] = [];
  const rails: TemplateResult[] = [];
  const drawnRails = new Set<string>();
  // 两侧房间墙色不同的共用墙各画半幅，各自的墙面各自的颜色（与仪表盘平面图同一套算法）
  const split = splitWallEdges(layer, (room) => planPaletteFor({ role: "wall", style: room.wall })?.fill ?? null);
  for (const room of layer.rooms) {
    const wall = wallVars(room);
    room.polygon.forEach((point, index) => {
      const next = room.polygon[(index + 1) % room.polygon.length];
      if (!next) return;
      const key = edgeKey(point, next);
      const shared = indoorEdges.has(key);
      if (room.outdoor) {
        // 户外与室内共用的边由室内那侧画墙；其余外边是栏杆，且相邻户外房间只画一次
        if (shared || drawnRails.has(key)) return;
        drawnRails.add(key);
        rails.push(
          svg`<line class="wall-rail" x1=${point[0]} y1=${point[1]} x2=${next[0]} y2=${next[1]}></line>`
        );
        return;
      }
      const band = wallBand(room, point, next, split.has(key), layerWallThickness(layer));
      if (!band) return;
      rects.push(
        svg`<rect class="wall-band" x=${band.x} y=${band.y} width=${band.width} height=${band.height} transform=${`rotate(${band.rotation} ${band.cx} ${band.cy})`} style=${wall ?? nothing}></rect>`
      );
    });
  }
  return svg`<g class="canvas-walls" pointer-events="none">${rects}${rails}</g>`;
}

/**
 * 外框尺寸标注：总宽贴在上边、总高贴在左边。
 *
 * 只有能读到"这间房 3.2 × 4.1 m"这种数字，画户型才不是摸黑作业。
 * 单位与字号都按屏幕恒定给，缩放到 40% 仍能读。
 */
function renderDimensions(state: CanvasState): Renderable {
  const { layer, pxPerMeter } = state;
  if (!layer || layer.rooms.length === 0) return nothing;
  const extent = layerExtent(layer);
  if (!extent) return nothing;
  const width = extent.maxX - extent.minX;
  const height = extent.maxY - extent.minY;
  if (!(width > 0) || !(height > 0)) return nothing;
  const gap = Math.max(screenUnits(20, pxPerMeter), height * 0.04);
  const tick = Math.max(screenUnits(5, pxPerMeter), 0.03);
  const fontSize = Math.max(screenUnits(11, pxPerMeter), 0.06);
  const midX = r7((extent.minX + extent.maxX) / 2);
  const midY = r7((extent.minY + extent.maxY) / 2);
  const topY = r7(extent.minY - gap);
  const leftX = r7(extent.minX - gap);
  const leftLabel = formatMeters(height);
  return svg`<g class="canvas-dims" pointer-events="none">
    <line class="dim-line" x1=${r7(extent.minX)} y1=${topY} x2=${r7(extent.maxX)} y2=${topY}></line>
    <line class="dim-line" x1=${r7(extent.minX)} y1=${r7(topY - tick)} x2=${r7(extent.minX)} y2=${r7(topY + tick)}></line>
    <line class="dim-line" x1=${r7(extent.maxX)} y1=${r7(topY - tick)} x2=${r7(extent.maxX)} y2=${r7(topY + tick)}></line>
    <text class="dim-text" x=${midX} y=${r7(topY - tick * 1.6)} style=${`font-size:${fontSize}px`}>${formatMeters(width)}</text>
    <line class="dim-line" x1=${leftX} y1=${r7(extent.minY)} x2=${leftX} y2=${r7(extent.maxY)}></line>
    <line class="dim-line" x1=${r7(leftX - tick)} y1=${r7(extent.minY)} x2=${r7(leftX + tick)} y2=${r7(extent.minY)}></line>
    <line class="dim-line" x1=${r7(leftX - tick)} y1=${r7(extent.maxY)} x2=${r7(leftX + tick)} y2=${r7(extent.maxY)}></line>
    <text class="dim-text" x=${leftX} y=${midY} transform=${`rotate(-90 ${leftX} ${midY})`} style=${`font-size:${fontSize}px`}>${leftLabel}</text>
  </g>`;
}

/** 亮灯房间中心的一团柔光：半径收到短边 30%，看起来是"灯在发光"而不是"地面被染黄"。 */
function renderRoomGlow(room: FloorplanRoomGeometry, lit: boolean): Renderable {
  if (!lit) return nothing;
  const radius = roomGlowRadiusM(room);
  if (!(radius > 0)) return nothing;
  const [cx, cy] = roomCenter(room);
  return svg`<circle class="room-glow lit" cx=${cx} cy=${cy} r=${radius} fill="url(#room-glow-gradient)"></circle>`;
}

/** 吸附失败的构件（离墙太远）：渲染卡会直接丢弃，编辑器必须亮出来让用户修。 */
function renderOrphan(at: FloorplanPoint, kind: FixtureKind, id: string, handlers: CanvasHandlers): TemplateResult {
  return svg`
    <g class="fixture orphan" data-kind=${kind} data-id=${id} @pointerdown=${(event: PointerEvent) => handlers.onFixtureDown(event, kind, id)}>
      <circle cx=${at[0]} cy=${at[1]} r="0.14"></circle>
      <line class="orphan-cross" x1=${at[0] - 0.22} y1=${at[1]} x2=${at[0] + 0.22} y2=${at[1]}></line>
      <line class="orphan-cross" x1=${at[0]} y1=${at[1] - 0.22} x2=${at[0]} y2=${at[1] + 0.22}></line>
    </g>
  `;
}

/** 构件名（门窗）与家具名：只在选中或悬停时才需要，避免画布被文字淹没。 */
function renderFixtureLabel(
  text: string | null,
  at: FloorplanPoint,
  offsetY: number,
  sizeM: number
): TemplateResult {
  if (!text) return svg``;
  return svg`<text class="fixture-label" x=${at[0]} y=${at[1] + offsetY} style=${`font-size:${sizeM}px`}>${text}</text>`;
}

/**
 * 门：洞口抹墙 + 按 kind/hinge/swing 画扇与弧。
 *
 * 选中态用独立 class（`.fixture.selected`）而不是只靠 drop-shadow：
 * SVG 里 `filter` 的模糊半径按用户单位算，2px 在 10m 宽的 viewBox 里就是 2 米，
 * 实际渲染成一片看不到的淡雾，选中等于没反馈。
 */
function renderDoor(
  layer: FloorplanGeometryLayer,
  door: FloorplanDoorGeometry,
  room: FloorplanRoomGeometry | undefined,
  handlers: CanvasHandlers,
  classes: string,
  sizeM: number
): TemplateResult {
  if (!room || door.edgeIndex === null || door.offsetRatio === null) {
    return renderOrphan(door.at, "door", door.id, handlers);
  }
  // 门扇按开启状态画：关闭 = 扇落在洞口线里，半开 = 转出 55°，全开 = 与墙垂直（与仪表盘 2D、3D 同一套取值）
  const symbol = doorPlanSymbol(room, door);
  if (!symbol) return renderOrphan(door.at, "door", door.id, handlers);
  const center: FloorplanPoint = [
    (symbol.cut.x1 + symbol.cut.x2) / 2,
    (symbol.cut.y1 + symbol.cut.y2) / 2
  ];
  const part = partVars("door", door.material, door.color) ?? nothing;
  return svg`
    <g class=${classes} data-kind="door" data-id=${door.id}
       @pointerdown=${(event: PointerEvent) => handlers.onFixtureDown(event, "door", door.id)}>
      <line class="door-hit" x1=${symbol.cut.x1} y1=${symbol.cut.y1} x2=${symbol.cut.x2} y2=${symbol.cut.y2}></line>
      ${renderOpeningGap(layer, room, symbol.cut, door.edgeIndex, "door-cut", gapStroke)}
      ${symbol.leaves.map(
        ([x1, y1, x2, y2]) =>
          svg`<line class="door-leaf" x1=${x1} y1=${y1} x2=${x2} y2=${y2} style=${part}></line>`
      )}
      ${symbol.arcs.map((d) => svg`<path class="door-arc" d=${d}></path>`)}
      ${classes.includes("selected") ? renderFixtureLabel(door.name, center, sizeM * 1.6, sizeM) : nothing}
    </g>
  `;
}

/**
 * 窗：洞口抹墙 + 按 kind 画框线/开启弧。
 * 窗台高决定线型（见 plan-2d 的 windowSillClass）：高窗在剖切面之上，画虚线；落地窗加粗。
 */
function renderWindow(
  layer: FloorplanGeometryLayer,
  win: FloorplanWindowGeometry,
  room: FloorplanRoomGeometry | undefined,
  handlers: CanvasHandlers,
  classes: string,
  sizeM: number
): TemplateResult {
  if (!room || win.edgeIndex === null || win.offsetRatio === null) {
    return renderOrphan(win.at, "window", win.id, handlers);
  }
  const symbol = windowSymbol(room, win, null, layerWallThickness(layer));
  if (!symbol) return renderOrphan(win.at, "window", win.id, handlers);
  const center: FloorplanPoint = [(symbol.cut.x1 + symbol.cut.x2) / 2, (symbol.cut.y1 + symbol.cut.y2) / 2];
  const part = partVars("window", win.material, win.color) ?? nothing;
  const frame = "win-frame";
  return svg`
    <g class="${classes} ${windowSillClass(win)}" data-kind="window" data-id=${win.id}
       @pointerdown=${(event: PointerEvent) => handlers.onFixtureDown(event, "window", win.id)}>
      <line class="win-hit" x1=${symbol.cut.x1} y1=${symbol.cut.y1} x2=${symbol.cut.x2} y2=${symbol.cut.y2}></line>
      ${renderOpeningGap(layer, room, symbol.cut, win.edgeIndex, "win-cut", gapStroke)}
      ${symbol.frames.map(
        ([x1, y1, x2, y2]) => svg`<line class=${frame} x1=${x1} y1=${y1} x2=${x2} y2=${y2} style=${part}></line>`
      )}
      ${symbol.leaves.map(([x1, y1, x2, y2]) => svg`<line class="win-leaf" x1=${x1} y1=${y1} x2=${x2} y2=${y2}></line>`)}
      ${symbol.arcs.map((d) => svg`<path class="win-arc" d=${d}></path>`)}
      ${classes.includes("selected") ? renderFixtureLabel(win.name, center, -sizeM * 1.2, sizeM) : nothing}
    </g>
  `;
}

/**
 * 家具的缩放/旋转手柄：四角等比、四边单轴，旋转柄在正上方。
 *
 * 手柄尺寸走 `r` 属性的 px 单位（屏幕恒定），位置按家具旋转后的四角计算，
 * 这样 15°/45° 摆放的家具也能对准。
 */
function renderFurnitureHandles(
  item: { id: string; type: string; at: FloorplanPoint; rotation: number; size: [number, number] | null },
  handleRadius: number,
  handlers: CanvasHandlers
): TemplateResult | typeof nothing {
  const [w, d] = fixtureFootprint(item);
  const rad = (item.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const place = (lx: number, ly: number): [number, number] => [
    item.at[0] + lx * cos - ly * sin,
    item.at[1] + lx * sin + ly * cos
  ];
  const hw = w / 2;
  const hd = d / 2;
  const handles: Array<{ key: FixtureHandle; x: number; y: number; cursor: string }> = [
    { key: "nw", ...toXY(place(-hw, -hd)), cursor: "nwse-resize" },
    { key: "ne", ...toXY(place(hw, -hd)), cursor: "nesw-resize" },
    { key: "sw", ...toXY(place(-hw, hd)), cursor: "nesw-resize" },
    { key: "se", ...toXY(place(hw, hd)), cursor: "nwse-resize" },
    { key: "n", ...toXY(place(0, -hd)), cursor: "ns-resize" },
    { key: "s", ...toXY(place(0, hd)), cursor: "ns-resize" },
    { key: "w", ...toXY(place(-hw, 0)), cursor: "ew-resize" },
    { key: "e", ...toXY(place(hw, 0)), cursor: "ew-resize" },
    { key: "rotate", ...toXY(place(0, -hd - handleRadius * 3)), cursor: "grab" }
  ];
  return svg`
    ${handles.map(
      (handle) => svg`<circle
        class=${`furniture-handle${handle.key === "rotate" ? " rotate" : ""}`}
        data-handle=${handle.key}
        cx=${handle.x}
        cy=${handle.y}
        r=${handle.key === "rotate" ? handleRadius * 1.1 : handleRadius}
        style=${`cursor:${handle.cursor};stroke-width:1.5px`}
        @pointerdown=${(event: PointerEvent) =>
          handlers.onFixtureHandleDown(event, "furniture", item.id, handle.key)}
      ></circle>`
    )}
  `;
}

function toXY(point: [number, number]): { x: number; y: number } {
  return { x: point[0], y: point[1] };
}

function renderFixtures(
  layer: FloorplanGeometryLayer,
  handlers: CanvasHandlers,
  multiKeys: ReadonlySet<string>,
  selectedFixture: { kind: FixtureKind; id: string } | null,
  handleRadius: number,
  scales: LabelScales,
  // 1 个屏幕像素折成的米：家具符号的细部线宽随缩放保持 1px
  hair: number
): TemplateResult {
  const out: TemplateResult[] = [];
  const cls = (kind: FixtureKind, id: string): string => {
    const multi = multiKeys.has(`${kind}:${id}`);
    const selected = selectedFixture?.kind === kind && selectedFixture.id === id;
    return ["fixture", selected ? "selected" : "", multi ? "multi-selected" : ""].filter(Boolean).join(" ");
  };
  for (const door of layer.doors) {
    const room = layer.rooms.find((candidate) => candidate.roomId === door.roomId);
    out.push(renderDoor(layer, door, room, handlers, cls("door", door.id), fixtureLabelSizeM(door.labelScale ?? scales.fixture)));
  }

  for (const win of layer.windows) {
    const room = layer.rooms.find((candidate) => candidate.roomId === win.roomId);
    out.push(renderWindow(layer, win, room, handlers, cls("window", win.id), fixtureLabelSizeM(win.labelScale ?? scales.fixture)));
  }

  for (const item of layer.furniture) {
    const size = fixtureFootprint(item);
    const selected = selectedFixture?.kind === "furniture" && selectedFixture.id === item.id;
    // 各槽位的自定义颜色：每个槽位一个 class（主体是 has-style，其余是 has-<slot>），与仪表盘平面图同一组；
    // 吊装灯具的虚线标记与仪表盘平面图是同一个判定
    const style = furnitureStyleVars(item.style);
    out.push(svg`
      <g
        class=${`${cls("furniture", item.id)}${style.classes}`}
        data-kind="furniture"
        data-id=${item.id}
        transform="rotate(${item.rotation} ${item.at[0]} ${item.at[1]})"
        style=${style.vars ?? nothing}
        @pointerdown=${(event: PointerEvent) => handlers.onFixtureDown(event, "furniture", item.id)}
      >
        ${furnitureSymbol(item.type, item.at[0], item.at[1], size[0], size[1], hair, item.lightKind, isElevatedFixture(item))}
      </g>
    `);
    // 手柄/名字画在旋转组外：手柄本身不该跟着家具一起转，否则拖拽方向会拧
    if (selected) {
      out.push(renderFurnitureHandles(item, handleRadius, handlers) as TemplateResult);
      const label = item.name ?? null;
      if (label) {
        const labelSize = fixtureLabelSizeM(item.labelScale ?? scales.furniture);
        out.push(
          renderFixtureLabel(
            label,
            [item.at[0], item.at[1] + size[1] / 2 + labelSize * 1.4],
            0,
            labelSize
          ) as TemplateResult
        );
      }
    }
  }

  return svg`${out}`;
}

function r3(n: number): string {
  return String(Math.round(n * 1000) / 1000);
}

/**
 * 画房间过程中的临时折线与节点：每条边标米数（NeonPlan / Sweet Home 3D 都这么做），
 * 起点放大提示"点回起点闭合"，鼠标附近显示吸附点。
 *
 * 边长文字必须按 pxPerMeter 换算成屏幕恒定字号：SVG 里 CSS 不写 font-size 时
 * 继承的是 16px，在米制用户单位下就是 16 米——直接糊满整个画布。
 */
function renderDrawing(points: FloorplanPoint[], snapPoint: FloorplanPoint | null, pxPerMeter: number): TemplateResult {
  const ppm = pxPerMeter > 0 ? pxPerMeter : 60;
  const dot = Math.max(0.06, Math.min(0.4, 5 / ppm));
  const fontSize = Math.max(0.1, 11 / ppm);
  const start = points[0];
  return svg`
    <polyline class="drawing-line" points=${points.map((point) => point.join(",")).join(" ")}></polyline>
    ${points.map((point, index) => svg`<circle class="drawing-dot" cx=${point[0]} cy=${point[1]} r=${dot}px></circle>
      ${index > 0
        ? svg`<text class="edge-length" x=${(point[0] + points[index - 1][0]) / 2} y=${(point[1] + points[index - 1][1]) / 2 - fontSize * 0.9}
              style=${`font-size:${fontSize}px`}>${r3(Math.hypot(point[0] - points[index - 1][0], point[1] - points[index - 1][1]))} m</text>`
        : nothing}`)}
    ${start ? svg`<circle class="drawing-start" cx=${start[0]} cy=${start[1]} r=${dot * 2}px></circle>` : nothing}
    ${snapPoint && points.length > 0
      ? svg`<line class="snap-line" x1=${points[points.length - 1][0]} y1=${points[points.length - 1][1]} x2=${snapPoint[0]} y2=${snapPoint[1]}></line>
          <circle class="snap-dot" cx=${snapPoint[0]} cy=${snapPoint[1]} r=${dot * 0.8}px></circle>`
      : nothing}
  `;
}

/**
 * 放置预览：门/窗/家具跟着鼠标的虚线草图。
 *
 * 以前是 pointerdown 就落件，用户点一下想调方向结果直接多放了一个。
 * 现在改成"按下只记坐标、抬起才落"，预览跟着指针走，看得见落点再确认。
 */
function renderPlacePreview(preview: PlacePreview): TemplateResult {
  const { kind, at, width, size, rotation, onWall } = preview;
  const tone = onWall ? "ok" : "blocked";
  if (kind === "furniture") {
    return svg`<rect
      class=${`place-preview ${tone}`}
      x=${at[0] - size[0] / 2}
      y=${at[1] - size[1] / 2}
      width=${size[0]}
      height=${size[1]}
      transform="rotate(${rotation} ${at[0]} ${at[1]})"
    ></rect>`;
  }
  return svg`<line class=${`place-preview ${tone}`} x1=${at[0] - width / 2} y1=${at[1]} x2=${at[0] + width / 2} y2=${at[1]}></line>`;
}

/** 框选矩形与对齐参考线（Figma 式：红色细线，拖动时才出现）。 */
function renderOverlays(state: CanvasState): TemplateResult {
  const { marquee, alignGuide, sceneBounds } = state;
  const b = sceneBounds ?? { minX: 0, minY: 0, maxX: 12, maxY: 9 };
  return svg`
    ${marquee
      ? svg`<rect class="marquee" x=${Math.min(marquee.a[0], marquee.b[0])} y=${Math.min(marquee.a[1], marquee.b[1])}
            width=${Math.abs(marquee.b[0] - marquee.a[0])} height=${Math.abs(marquee.b[1] - marquee.a[1])}></rect>`
      : nothing}
    ${alignGuide
      ? alignGuide.axis === "x"
        ? svg`<line class="align-guide" x1=${alignGuide.pos} y1=${b.minY - 1} x2=${alignGuide.pos} y2=${b.maxY + 1}></line>`
        : svg`<line class="align-guide" x1=${b.minX - 1} y1=${alignGuide.pos} x2=${b.maxX + 1} y2=${alignGuide.pos}></line>`
      : nothing}
  `;
}

/** 校准比例时点下的两个端点。 */
function renderCalibration(points: FloorplanPoint[]): TemplateResult {
  const [first, second] = points;
  return svg`
    ${first ? svg`<circle class="calibration-dot" cx=${first[0]} cy=${first[1]} r="0.15"></circle>` : nothing}
    ${first && second
      ? svg`<line class="calibration-line" x1=${first[0]} y1=${first[1]} x2=${second[0]} y2=${second[1]}></line>`
      : nothing}
  `;
}

/**
 * 渲染整个编辑画布（含 svg 根）。
 * 状态与事件都由调用方传入，这里只管把几何画出来。
 */
export function renderEditorCanvas(state: CanvasState, handlers: CanvasHandlers): TemplateResult {
  const t = (key: TranslationKey, values?: Record<string, string | number>) => localizeLanguage(state.language, key, values);
  const { layer, image, imageOpacity, drawingPoints, calibrationPts } = state;
  const box = viewBoxFromImage(image);
  const viewBox = state.view
    ? `${state.view.x} ${state.view.y} ${state.view.w} ${state.view.h}`
    : canvasViewBox(image);
  const handleRadius = handleRadiusM(state.pxPerMeter);
  const multiRooms = new Set(state.multiSelection.filter((item) => item.kind === "room").map((item) => item.id));
  const multiKeys = new Set(state.multiSelection.map((item) => `${item.kind}:${item.id}`));
  // 线宽按「屏幕像素标称」换算成米制后下发到 svg 根，样式表只引用变量。
  // 与仪表盘 plan-2d 共用同一套换算与变量名，两处观感才可能一致。
  const strokeVars = planStrokeVarsCss(
    planStrokeVars((px) => screenUnits(px, state.pxPerMeter), layerWallThickness(state.layer))
  );
  return html`
    <div
      class="canvas-wrap${state.panning ? " is-panning" : ""}${state.spaceHeld ? " is-space" : ""}${state.tool === "room" ? " is-drawing" : ""}"
    >
      <svg
        class="floorplan-canvas"
        viewBox=${viewBox}
        preserveAspectRatio="xMidYMid meet"
        style=${strokeVars}
        @pointerdown=${(event: PointerEvent) => handlers.onPointerDown(event)}
        @pointermove=${(event: PointerEvent) => handlers.onPointerMove(event)}
        @pointerup=${(event: PointerEvent) => handlers.onPointerUp(event)}
        @pointercancel=${(event: PointerEvent) => handlers.onPointerUp(event)}
        @pointerleave=${() => handlers.onPointerLeave()}
        @wheel=${(event: WheelEvent) => handlers.onWheel(event)}
      >
        <defs>
          <!-- stop-color 必须走 style：作为 SVG 展示属性时 var() 不参与渲染，
               会退化成默认黑色，在半透明下就成了压在房间上的暗斑。 -->
          <radialGradient id="room-glow-gradient" cx="50%" cy="50%" r="50%">
            <stop offset="0%" style="stop-color:var(--fp-lit);stop-opacity:0.30"></stop>
            <stop offset="55%" style="stop-color:var(--fp-lit);stop-opacity:0.055"></stop>
            <stop offset="100%" style="stop-color:var(--fp-lit);stop-opacity:0"></stop>
          </radialGradient>
          ${layer
            ? layer.rooms.map((room) => {
                // 地面材质的图案定义（木纹 / 方格 / 点阵）；墨色与线宽和画布的其它细线一致
                const palette = floorPalette(room);
                return palette
                  ? floorPatternDefs(FLOOR_PATTERN_PREFIX, room, palette.pattern, palette.stroke, screenUnits(1, state.pxPerMeter))
                  : nothing;
              })
            : nothing}
        </defs>
        ${image && box
          ? svg`<image href=${image.dataUrl} x="0" y="0" width=${box.width} height=${box.height} opacity=${imageOpacity}></image>`
          : nothing}
        ${layer ? renderGrid(state) : nothing}
        ${layer
          ? svg`${layer.rooms.map((room) => renderRoomBody(room, state, handleRadius, handlers, multiRooms))}
            <!-- 房间地面上再压一层同样的网格：地面是不透明填充，会把底层网格整个盖掉，
                 只留下房间外面那一圈，平面图就失去了「图纸」的连续感。 -->
            <g class="fp-grid-on-floor" pointer-events="none">${renderGrid(state, true)}</g>
            ${layer.rooms.map((room) => renderRoomGlow(room, state.litRooms.has(room.roomId)))}
            ${state.tracePreview?.length
              ? svg`<g class="fp-trace-preview" pointer-events="none">${state.tracePreview.map(
                  (points) =>
                    svg`<polygon points=${points
                      .map((point) => `${point[0].toFixed(3)},${point[1].toFixed(3)}`)
                      .join(" ")} />`
                )}</g>`
              : nothing}
            ${renderWalls(state)}
            ${renderFixtures(layer, handlers, multiKeys, state.selectedFixture, handleRadius, state.labelScales, screenUnits(1, state.pxPerMeter))}
            ${renderDimensions(state)}
            ${layer.rooms.map((room) => renderRoomLabelFor(room, state))}`
          : nothing}
        ${state.placePreview ? renderPlacePreview(state.placePreview) : nothing}
        ${drawingPoints.length > 0 ? renderDrawing(drawingPoints, state.snapPoint, state.pxPerMeter) : nothing}
        ${renderOverlays(state)}
        ${calibrationPts && calibrationPts.length > 0 ? renderCalibration(calibrationPts) : nothing}
      </svg>
      ${state.empty
        ? html`<div class="canvas-empty">
            <h2>${t("fp_editor.empty_heading")}</h2>
            <p>${t("fp_editor.empty_desc")}</p>
            <div class="actions">
              ${state.analyzeReady
                ? html`<button class="primary" @click=${() => handlers.onEmptyPick("analyze")}>${t("fp_editor.empty_ai_btn")}</button>`
                : nothing}
              <button @click=${() => handlers.onEmptyPick("upload")}>${t("fp_editor.empty_upload_btn")}</button>
              <button title=${t("fp_editor.empty_starter_title")} @click=${() => handlers.onEmptyPick("draw")}>
                ${t("fp_editor.empty_starter_btn")}
              </button>
            </div>
            <span class="foot">${t("fp_editor.empty_foot")}</span>
          </div>`
        : nothing}
      <div class="zoom-pill">
        <button title=${t("fp_editor.zoom_out_title")} @click=${() => handlers.onZoom(1 / 1.5)}>−</button>
        <button class="zoom-value" title=${t("fp_editor.zoom_fit_click_title")} @click=${() => handlers.onFitView()}>${state.zoomPercent}%</button>
        <button title=${t("fp_editor.zoom_in_title")} @click=${() => handlers.onZoom(1.5)}>+</button>
        <button title=${t("fp_editor.zoom_fit_title")} @click=${() => handlers.onFitView()}>${t("fp_editor.zoom_fit")}</button>
      </div>
      ${state.hint ? html`<div class="canvas-hint">${state.hint}</div>` : nothing}
    </div>
  `;
}