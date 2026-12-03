// 编辑器画布渲染：把户型几何画成 SVG，不持有任何状态。
//
// 所有图形都用 lit 的 svg 模板生成——用 html 模板的话，嵌套表达式会被解析成
// 独立模板，脱离 <svg> 上下文后变成 HTMLUnknownElement，浏览器直接不画。
// 同理 points 只能用 attribute 绑定：SVG 元素上的 points 是只读 SVGPointList，
// 属性赋值会静默失效。
import { html, nothing, svg, type TemplateResult } from "lit";

import { doorSwingPath, edgeSegmentAt } from "../../../domain/floorplan/geometry";
import { FloorplanGeometryLayer, FloorplanPoint, FloorplanRoomGeometry } from "../../../domain/floorplan/types";

import { viewBoxFromImage } from "./drawing";
import { furnitureSymbol } from "../components/plan-2d";
import type { CanvasView } from "./view";

export type EditorImage = { dataUrl: string; widthPx: number; heightPx: number; ppm: number } | null;

export type FixtureKind = "door" | "window" | "furniture";

export type CanvasHandlers = {
  onSelectRoom: (roomId: string) => void;
  onVertexDown: (event: PointerEvent, roomId: string, index: number) => void;
  onFixtureDown: (event: PointerEvent, kind: FixtureKind, id: string) => void;
  /** 唯一的 pointerdown 入口：内部先做空格/中键/右键/双指的平移接管（见 panel.onCanvasPointerDown）。
   *  Lit 模板里同一元素不能重复绑定同名属性——两个 @pointerdown 会让 Lit 的 AttributePart 与 DOM 节点错位，
   *  之后所有子节点插值整体偏移（缩放胶囊曾因此渲染成函数源码文本）。 */
  onPointerDown: (event: PointerEvent) => void;
  onPointerMove: (event: PointerEvent) => void;
  onPointerUp: (event: PointerEvent) => void;
  onWheel: (event: WheelEvent) => void;
  onContextMenu: (event: MouseEvent) => void;
  onZoom: (factor: number) => void;
  onFitView: () => void;
  /** 空状态三选一。 */
  onEmptyPick: (choice: "analyze" | "upload" | "draw") => void;
};

export type CanvasState = {
  layer: FloorplanGeometryLayer | null;
  image: EditorImage;
  imageOpacity: number;
  drawingPoints: FloorplanPoint[];
  calibrationPts: FloorplanPoint[] | null;
  selectedRoomId: string | null;
  /** 房间名字号倍率（文档 labelScale，缺省 1）。 */
  labelScale: number;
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
  multiSelection: Array<{ kind: "room" | "door" | "window" | "furniture"; id: string }>;
  marquee: { a: FloorplanPoint; b: FloorplanPoint } | null;
  alignGuide: { axis: "x" | "y"; pos: number } | null;
  /** 场景包围盒（米），参考线要画满整个户型 */
  sceneBounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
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

/** 顶点手柄半径（米）：屏幕恒定约 7px，夹在 0.06~0.5m 之间，缩放两端都能抓到。 */
export function handleRadiusM(pxPerMeter: number): number {
  if (!(pxPerMeter > 0)) return 0.18;
  return Math.max(0.06, Math.min(0.5, 7 / pxPerMeter));
}

function renderRoom(
  room: FloorplanRoomGeometry,
  selectedRoomId: string | null,
  labelScale: number,
  handleRadius: number,
  handlers: CanvasHandlers,
  multiIds: ReadonlySet<string>
): TemplateResult {
  const selected = room.roomId === selectedRoomId;
  const multi = multiIds.has(room.roomId);
  const points = room.polygon.map((point) => `${point[0]},${point[1]}`).join(" ");
  const cx = (room.bounds.minX + room.bounds.maxX) / 2;
  const cy = (room.bounds.minY + room.bounds.maxY) / 2;
  return svg`
    <polygon
      class=${["room-poly", selected ? "selected" : "", multi ? "multi-selected" : "", room.outdoor ? "outdoor" : ""].filter(Boolean).join(" ")}
      points=${points}
      @click=${() => handlers.onSelectRoom(room.roomId)}
    ></polygon>
    ${selected
      ? room.polygon.map(
          (point, index) => svg`
            <circle
              class="room-vertex"
              cx=${point[0]}
              cy=${point[1]}
              r=${handleRadius}px
              @pointerdown=${(event: PointerEvent) => handlers.onVertexDown(event, room.roomId, index)}
            ></circle>
          `
        )
      : nothing}
    ${room.name
      ? svg`<text class="room-label" x=${cx} y=${cy} style=${`font-size:${roomLabelSizeM(room, labelScale)}px`}>${room.name}</text>`
      : nothing}
  `;
}

/** 吸附失败的构件（离墙太远）：渲染卡会直接丢弃，编辑器必须亮出来让用户修。 */
function renderOrphan(at: FloorplanPoint, kind: FixtureKind, id: string, handlers: CanvasHandlers): TemplateResult {
  return svg`
    <g class="fixture orphan" @pointerdown=${(event: PointerEvent) => handlers.onFixtureDown(event, kind, id)}>
      <circle cx=${at[0]} cy=${at[1]} r="0.14"></circle>
      <line class="orphan-cross" x1=${at[0] - 0.22} y1=${at[1]} x2=${at[0] + 0.22} y2=${at[1]}></line>
      <line class="orphan-cross" x1=${at[0]} y1=${at[1] - 0.22} x2=${at[0]} y2=${at[1] + 0.22}></line>
    </g>
  `;
}

function renderFixtures(
  layer: FloorplanGeometryLayer,
  handlers: CanvasHandlers,
  multiKeys: ReadonlySet<string>
): TemplateResult {
  const out: TemplateResult[] = [];
  const cls = (kind: FixtureKind, id: string) => (multiKeys.has(`${kind}:${id}`) ? "fixture multi-selected" : "fixture");

  for (const door of layer.doors) {
    const room = layer.rooms.find((candidate) => candidate.roomId === door.roomId);
    if (!room || door.edgeIndex === null || door.offsetRatio === null) {
      out.push(renderOrphan(door.at, "door", door.id, handlers));
      continue;
    }
    const seg = edgeSegmentAt(room, door.edgeIndex, door.offsetRatio, door.width);
    const swing = doorSwingPath(room, door);
    out.push(svg`
      <g class=${cls("door", door.id)} @pointerdown=${(event: PointerEvent) => handlers.onFixtureDown(event, "door", door.id)}>
        <line class="door-hit" x1=${seg.x1} y1=${seg.y1} x2=${seg.x2} y2=${seg.y2}></line>
        <line class="door-cut" x1=${seg.x1} y1=${seg.y1} x2=${seg.x2} y2=${seg.y2}></line>
        ${swing
          ? svg`<line class="door-leaf" x1=${swing.leaf[0]} y1=${swing.leaf[1]} x2=${swing.leaf[2]} y2=${swing.leaf[3]}></line>
                <path class="door-arc" d=${swing.arc}></path>`
          : nothing}
      </g>
    `);
  }

  for (const win of layer.windows) {
    const room = layer.rooms.find((candidate) => candidate.roomId === win.roomId);
    if (!room || win.edgeIndex === null || win.offsetRatio === null) {
      out.push(renderOrphan(win.at, "window", win.id, handlers));
      continue;
    }
    const seg = edgeSegmentAt(room, win.edgeIndex, win.offsetRatio, win.width);
    out.push(svg`
      <g class=${cls("window", win.id)} @pointerdown=${(event: PointerEvent) => handlers.onFixtureDown(event, "window", win.id)}>
        <line class="win-line" x1=${seg.x1} y1=${seg.y1} x2=${seg.x2} y2=${seg.y2}></line>
      </g>
    `);
  }

  for (const item of layer.furniture) {
    const size = item.size || [0.8, 0.8];
    out.push(svg`
      <g
        class=${cls("furniture", item.id)}
        transform="rotate(${item.rotation} ${item.at[0]} ${item.at[1]})"
        @pointerdown=${(event: PointerEvent) => handlers.onFixtureDown(event, "furniture", item.id)}
      >
        ${furnitureSymbol(item.type, item.at[0], item.at[1], size[0], size[1], 0.012)}
      </g>
    `);
  }

  return svg`${out}`;
}

function r3(n: number): string {
  return String(Math.round(n * 1000) / 1000);
}

/**
 * 画房间过程中的临时折线与节点：每条边标米数（NeonPlan / Sweet Home 3D 都这么做），
 * 起点放大提示"点回起点闭合"，鼠标附近显示吸附点。
 */
function renderDrawing(points: FloorplanPoint[], snapPoint: FloorplanPoint | null, pxPerMeter: number): TemplateResult {
  const ppm = pxPerMeter > 0 ? pxPerMeter : 60;
  const dot = Math.max(0.06, Math.min(0.4, 5 / ppm));
  const start = points[0];
  return svg`
    <polyline class="drawing-line" points=${points.map((point) => point.join(",")).join(" ")}></polyline>
    ${points.map((point, index) => svg`<circle class="drawing-dot" cx=${point[0]} cy=${point[1]} r=${dot}px></circle>
      ${index > 0 ? svg`<text class="edge-length" x=${(point[0] + points[index - 1][0]) / 2} y=${(point[1] + points[index - 1][1]) / 2 - 6 / ppm}>${r3(Math.hypot(point[0] - points[index - 1][0], point[1] - points[index - 1][1]))} m</text>` : nothing}`)}
    ${start ? svg`<circle class="drawing-start" cx=${start[0]} cy=${start[1]} r=${dot * 2}px></circle>` : nothing}
    ${snapPoint && points.length > 0
      ? svg`<line class="snap-line" x1=${points[points.length - 1][0]} y1=${points[points.length - 1][1]} x2=${snapPoint[0]} y2=${snapPoint[1]}></line>
          <circle class="snap-dot" cx=${snapPoint[0]} cy=${snapPoint[1]} r=${dot * 0.8}px></circle>`
      : nothing}
  `;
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
  const { layer, image, imageOpacity, drawingPoints, calibrationPts, selectedRoomId } = state;
  const labelScale = state.labelScale || 1;
  const box = viewBoxFromImage(image);
  const viewBox = state.view
    ? `${state.view.x} ${state.view.y} ${state.view.w} ${state.view.h}`
    : canvasViewBox(image);
  const handleRadius = handleRadiusM(state.pxPerMeter);
  const multiRooms = new Set(state.multiSelection.filter((item) => item.kind === "room").map((item) => item.id));
  const multiKeys = new Set(state.multiSelection.map((item) => `${item.kind}:${item.id}`));
  return html`
    <div
      class="canvas-wrap${state.panning ? " is-panning" : ""}${state.spaceHeld ? " is-space" : ""}${state.tool === "room" ? " is-drawing" : ""}"
    >
      <svg
        class="floorplan-canvas"
        viewBox=${viewBox}
        preserveAspectRatio="xMidYMid meet"
        @pointerdown=${(event: PointerEvent) => handlers.onPointerDown(event)}
        @pointermove=${(event: PointerEvent) => handlers.onPointerMove(event)}
        @pointerup=${(event: PointerEvent) => handlers.onPointerUp(event)}
        @pointercancel=${(event: PointerEvent) => handlers.onPointerUp(event)}
        @wheel=${(event: WheelEvent) => handlers.onWheel(event)}
        @contextmenu=${(event: MouseEvent) => handlers.onContextMenu(event)}
      >
        ${image && box
          ? svg`<image href=${image.dataUrl} x="0" y="0" width=${box.width} height=${box.height} opacity=${imageOpacity}></image>`
          : nothing}
        ${layer
          ? svg`${layer.rooms.map((room) => renderRoom(room, selectedRoomId, labelScale, handleRadius, handlers, multiRooms))}${renderFixtures(layer, handlers, multiKeys)}`
          : nothing}
        ${drawingPoints.length > 0 ? renderDrawing(drawingPoints, state.snapPoint, state.pxPerMeter) : nothing}
        ${renderOverlays(state)}
        ${calibrationPts && calibrationPts.length > 0 ? renderCalibration(calibrationPts) : nothing}
      </svg>
      ${state.empty
        ? html`<div class="canvas-empty">
            <h2>从一张户型图开始</h2>
            <p>上传图片让 AI 认出房间，或直接用鼠标画</p>
            <div class="actions">
              ${state.analyzeReady
                ? html`<button class="primary" @click=${() => handlers.onEmptyPick("analyze")}>AI 识别户型图</button>`
                : nothing}
              <button @click=${() => handlers.onEmptyPick("upload")}>上传底图</button>
              <button @click=${() => handlers.onEmptyPick("draw")}>自己画</button>
            </div>
            <span class="foot">随时 Ctrl+Z 撤销，画坏了不怕</span>
          </div>`
        : nothing}
      <div class="zoom-pill">
        <button title="缩小（-）" @click=${() => handlers.onZoom(1 / 1.5)}>−</button>
        <button class="zoom-value" title="点击回到适配视图（0）" @click=${() => handlers.onFitView()}>${state.zoomPercent}%</button>
        <button title="放大（+）" @click=${() => handlers.onZoom(1.5)}>+</button>
        <button title="适配视图（0）" @click=${() => handlers.onFitView()}>适配</button>
      </div>
      ${state.hint ? html`<div class="canvas-hint">${state.hint}</div>` : nothing}
    </div>
  `;
}
