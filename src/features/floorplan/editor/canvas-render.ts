// 编辑器画布渲染：把户型几何画成 SVG，不持有任何状态。
//
// 所有图形都用 lit 的 svg 模板生成——用 html 模板的话，嵌套表达式会被解析成
// 独立模板，脱离 <svg> 上下文后变成 HTMLUnknownElement，浏览器直接不画。
// 同理 points 只能用 attribute 绑定：SVG 元素上的 points 是只读 SVGPointList，
// 属性赋值会静默失效。
import { html, nothing, svg, type TemplateResult } from "lit";

import { doorSymbol, windowSymbol } from "../../../domain/floorplan/geometry";
import type {
  FloorplanDoorGeometry,
  FloorplanGeometryLayer,
  FloorplanPoint,
  FloorplanRoomGeometry,
  FloorplanWindowGeometry
} from "../../../domain/floorplan/types";

import { viewBoxFromImage } from "./drawing";
import { furnitureSymbol } from "../components/plan-2d";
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
  /** 唯一的 pointerdown 入口：内部先做空格/中键/右键/双指的平移接管（见 panel.onCanvasPointerDown）。
   *  Lit 模板里同一元素不能重复绑定同名属性——两个 @pointerdown 会让 Lit 的 AttributePart 与 DOM 节点错位，
   *  之后所有子节点插值整体偏移（缩放胶囊曾因此渲染成函数源码文本）。 */
  onPointerDown: (event: PointerEvent) => void;
  onPointerMove: (event: PointerEvent) => void;
  onPointerUp: (event: PointerEvent) => void;
  /** 指针离开画布：清掉放置预览，否则虚线草图会停在上一处不动 */
  onPointerLeave: () => void;
  onWheel: (event: WheelEvent) => void;
  onContextMenu: (event: MouseEvent) => void;
  onZoom: (factor: number) => void;
  onFitView: () => void;
  /** 空状态三选一。 */
  onEmptyPick: (choice: "analyze" | "upload" | "draw") => void;
};

/** 标注字号的分类倍率（已按「物件 → 类别 → 文档全局 → 1」回退链算好）。 */
export type LabelScales = { room: number; furniture: number; fixture: number };

export type CanvasState = {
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

function renderRoom(
  room: FloorplanRoomGeometry,
  selectedRoomId: string | null,
  scales: LabelScales,
  handleRadius: number,
  handlers: CanvasHandlers,
  multiIds: ReadonlySet<string>
): TemplateResult {
  const selected = room.roomId === selectedRoomId;
  const multi = multiIds.has(room.roomId);
  const points = room.polygon.map((point) => `${point[0]},${point[1]}`).join(" ");
  const cx = (room.bounds.minX + room.bounds.maxX) / 2;
  const cy = (room.bounds.minY + room.bounds.maxY) / 2;
  // 物件级倍率优先，其次类别，最后文档全局；不相乘，避免用户在两处都设了值后心算
  const scale = room.labelScale ?? scales.room;
  return svg`
    <polygon
      class=${["room-poly", selected ? "selected" : "", multi ? "multi-selected" : "", room.outdoor ? "outdoor" : ""].filter(Boolean).join(" ")}
      points=${points}
      data-room-id=${room.roomId}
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
              data-room-id=${room.roomId}
              data-vertex=${index}
              @pointerdown=${(event: PointerEvent) => handlers.onVertexDown(event, room.roomId, index)}
            ></circle>
          `
        )
      : nothing}
    ${room.name
      ? svg`<text class="room-label" x=${cx} y=${cy} style=${`font-size:${roomLabelSizeM(room, scale)}px`}>${room.name}</text>`
      : nothing}
  `;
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
  door: FloorplanDoorGeometry,
  room: FloorplanRoomGeometry | undefined,
  handlers: CanvasHandlers,
  classes: string,
  sizeM: number
): TemplateResult {
  if (!room || door.edgeIndex === null || door.offsetRatio === null) {
    return renderOrphan(door.at, "door", door.id, handlers);
  }
  const symbol = doorSymbol(room, door);
  if (!symbol) return renderOrphan(door.at, "door", door.id, handlers);
  const center: FloorplanPoint = [
    (symbol.cut.x1 + symbol.cut.x2) / 2,
    (symbol.cut.y1 + symbol.cut.y2) / 2
  ];
  return svg`
    <g class=${classes} data-kind="door" data-id=${door.id}
       @pointerdown=${(event: PointerEvent) => handlers.onFixtureDown(event, "door", door.id)}>
      <line class="door-hit" x1=${symbol.cut.x1} y1=${symbol.cut.y1} x2=${symbol.cut.x2} y2=${symbol.cut.y2}></line>
      <line class="door-cut" x1=${symbol.cut.x1} y1=${symbol.cut.y1} x2=${symbol.cut.x2} y2=${symbol.cut.y2}></line>
      ${symbol.leaves.map(
        ([x1, y1, x2, y2]) => svg`<line class="door-leaf" x1=${x1} y1=${y1} x2=${x2} y2=${y2}></line>`
      )}
      ${symbol.arcs.map((d) => svg`<path class="door-arc" d=${d}></path>`)}
      ${classes.includes("selected") ? renderFixtureLabel(door.name, center, sizeM * 1.6, sizeM) : nothing}
    </g>
  `;
}

/** 窗：洞口抹墙 + 按 kind 画框线/开启弧。 */
function renderWindow(
  win: FloorplanWindowGeometry,
  room: FloorplanRoomGeometry | undefined,
  handlers: CanvasHandlers,
  classes: string,
  sizeM: number
): TemplateResult {
  if (!room || win.edgeIndex === null || win.offsetRatio === null) {
    return renderOrphan(win.at, "window", win.id, handlers);
  }
  const symbol = windowSymbol(room, win);
  if (!symbol) return renderOrphan(win.at, "window", win.id, handlers);
  const center: FloorplanPoint = [(symbol.cut.x1 + symbol.cut.x2) / 2, (symbol.cut.y1 + symbol.cut.y2) / 2];
  return svg`
    <g class=${classes} data-kind="window" data-id=${win.id}
       @pointerdown=${(event: PointerEvent) => handlers.onFixtureDown(event, "window", win.id)}>
      <line class="win-hit" x1=${symbol.cut.x1} y1=${symbol.cut.y1} x2=${symbol.cut.x2} y2=${symbol.cut.y2}></line>
      <line class="win-cut" x1=${symbol.cut.x1} y1=${symbol.cut.y1} x2=${symbol.cut.x2} y2=${symbol.cut.y2}></line>
      ${symbol.frames.map(([x1, y1, x2, y2]) => svg`<line class="win-frame" x1=${x1} y1=${y1} x2=${x2} y2=${y2}></line>`)}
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
  item: { id: string; at: FloorplanPoint; rotation: number; size: [number, number] | null },
  handleRadius: number,
  handlers: CanvasHandlers
): TemplateResult | typeof nothing {
  const [w, d] = item.size ?? [0.8, 0.8];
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
  scales: LabelScales
): TemplateResult {
  const out: TemplateResult[] = [];
  const cls = (kind: FixtureKind, id: string): string => {
    const multi = multiKeys.has(`${kind}:${id}`);
    const selected = selectedFixture?.kind === kind && selectedFixture.id === id;
    return ["fixture", selected ? "selected" : "", multi ? "multi-selected" : ""].filter(Boolean).join(" ");
  };
  for (const door of layer.doors) {
    const room = layer.rooms.find((candidate) => candidate.roomId === door.roomId);
    out.push(renderDoor(door, room, handlers, cls("door", door.id), fixtureLabelSizeM(door.labelScale ?? scales.fixture)));
  }

  for (const win of layer.windows) {
    const room = layer.rooms.find((candidate) => candidate.roomId === win.roomId);
    out.push(renderWindow(win, room, handlers, cls("window", win.id), fixtureLabelSizeM(win.labelScale ?? scales.fixture)));
  }

  for (const item of layer.furniture) {
    const size = item.size || [0.8, 0.8];
    const selected = selectedFixture?.kind === "furniture" && selectedFixture.id === item.id;
    out.push(svg`
      <g
        class=${cls("furniture", item.id)}
        data-kind="furniture"
        data-id=${item.id}
        transform="rotate(${item.rotation} ${item.at[0]} ${item.at[1]})"
        @pointerdown=${(event: PointerEvent) => handlers.onFixtureDown(event, "furniture", item.id)}
      >
        ${furnitureSymbol(item.type, item.at[0], item.at[1], size[0], size[1], 0.012)}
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
  const { layer, image, imageOpacity, drawingPoints, calibrationPts, selectedRoomId } = state;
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
        @pointerleave=${() => handlers.onPointerLeave()}
        @wheel=${(event: WheelEvent) => handlers.onWheel(event)}
        @contextmenu=${(event: MouseEvent) => handlers.onContextMenu(event)}
      >
        ${image && box
          ? svg`<image href=${image.dataUrl} x="0" y="0" width=${box.width} height=${box.height} opacity=${imageOpacity}></image>`
          : nothing}
        ${layer
          ? svg`${layer.rooms.map((room) => renderRoom(room, selectedRoomId, state.labelScales, handleRadius, handlers, multiRooms))}${renderFixtures(layer, handlers, multiKeys, state.selectedFixture, handleRadius, state.labelScales)}`
          : nothing}
        ${state.placePreview ? renderPlacePreview(state.placePreview) : nothing}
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
