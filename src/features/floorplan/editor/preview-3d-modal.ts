// 3D 预览弹窗：用真实的 three.js 场景（与仪表盘户型卡同一套渲染），
// 支持左键拖拽旋转、滚轮/双指捏合缩放、Shift 或中键拖动平移，并可切换低墙剖切与显示标注。
//
// 为什么不再用原来的 SVG 等轴测：那个只有两个滑块（视角/俯仰），
// 鼠标在图上怎么拖都没反应，观感也是"灰盒子"——和仪表盘 3D 卡完全两套东西。
// 这里直接复用 scene-3d 的材质、光照、程序化家具模型，编辑器里看到的就是仪表盘效果。
//
// 相机手感与仪表盘立体视图共用 editor/view.ts 的常量与 clamp：
// zoom > 1 放大（1 = 整层刚好装进画面）、panX/panY 是占画面比例的平移、
// 拖拽方向 0.5°/px 与 0.4°/px、拖过 DRAG_SLOP_PX 才算拖动而不算点选。
// 以前这里 zoom 是"<1 拉近"、夹 0.35~3，右键拖还在改 yaw/pitch，两边对不上。
//
// 与仪表盘户型卡的差距只剩"喂什么数据"这一层（都在 draw() 里对齐）：
// 绑定实体状态 boundStates、房间照明 roomLights、以及立挺/实体签名进缓存键。
// 以前这四样都没传，同一份 scene-3d 在这里渲出来就是无灯无暖光的灰模。
import { css, html, LitElement, type PropertyValues, type TemplateResult } from "lit";

import type { BoundEntityState } from "../../../domain/floorplan/entities";
import {
  ISO_PRESET,
  loadNearWallsPref,
  matchedViewPreset,
  type IsoViewPreset,
} from "../../../domain/floorplan/projection";
import { appearanceSignature } from "../../../domain/floorplan/appearance";
import { localizeLanguage, type TranslationKey } from "../../../shared/i18n/index";
import type { FloorplanGeometryLayer } from "../../../domain/floorplan/types";
import {
  DRAG_SLOP_PX,
  clampPan3d,
  clampZoom3d,
  pinchZoomFactor,
  wheelZoomFactor
} from "./view";

/** 一个房间在 3D 里的照明参数：由 panel 按绑定灯的真实状态聚合，渲染层只管打光。 */
export type Preview3dRoomLight = { on: number; brightness: number; colorTempKelvin: number | null };

/** 相机状态：仪表盘立体视图与编辑器 3D 预览同一套语义。 */
export type Preview3dCamera = {
  yaw: number;
  pitch: number;
  /** > 1 放大；1 = 整层刚好装进画面 */
  zoom: number;
  /** 平移量（占画面宽/高的比例） */
  panX: number;
  panY: number;
};

/** 弹窗对外状态：由 panel 持有，避免每次开关都重建场景。 */
export type Preview3dModalState = {
  open: boolean;
  layer: FloorplanGeometryLayer | null;
  /** 亮灯房间（编辑器里通常没有实时状态，留空即可） */
  litRoomIds: Set<string>;
  yaw: number;
  pitch: number;
  /** 相机缩放：> 1 放大，与仪表盘户型卡同语义 */
  zoom: number;
  /** 相机平移：占画面宽/高的比例，与仪表盘 pan3d 同符号 */
  panX: number;
  panY: number;
  /** 是否切矮墙（默认开：能看见屋内） */
  cutaway: boolean;
  /** 显示房名 */
  labels: boolean;
  /**
   * 家具 id → 绑定实体实时状态。
   *
   * 仪表盘户型卡一直传它，预览弹窗以前传 null，结果同一盏灯在仪表盘里
   * 灯罩是暖亮的、在预览里始终是块灰模——用户会以为预览坏了。
   */
  boundStates: Map<string, BoundEntityState> | null;
  /** 房间 id → 照明参数；和 boundStates 一样，来自真实实体状态而不是估算。 */
  roomLights: Map<string, Preview3dRoomLight> | null;
  language?: string;
};

export type Preview3dModalHandlers = {
  onClose: () => void;
  /** 手势改了相机：把整份相机状态回写给 panel，保持两边同源 */
  onView: (camera: Preview3dCamera) => void;
  onToggleCutaway: () => void;
  onToggleLabels: () => void;
  onReset: () => void;
  /** 视角预设：与仪表盘户型卡同一套 iso / top / elevation */
  onPreset: (preset: IsoViewPreset) => void;
  /** 在 3D 里点中家具：回传给编辑器选中它 */
  onPickFurniture: (id: string) => void;
};

const PREVIEW_3D_TAG = "lucore-floorplan-preview3d";

const cameraSig = (camera: Preview3dCamera): string =>
  `${camera.yaw}|${camera.pitch}|${camera.zoom}|${camera.panX}|${camera.panY}`;

type Gesture =
  | { kind: "orbit"; x: number; y: number; yaw: number; pitch: number; moved: boolean }
  | { kind: "pan"; x: number; y: number; moved: boolean }
  | { kind: "pinch"; dist: number; zoom: number; moved: boolean };

/**
 * 3D 预览弹窗。
 *
 * 用原生 `<dialog>` + `showModal()`：焦点陷阱、Esc 关闭、top layer 都由浏览器负责，
 * 不用自己写遮罩层级和键盘隔离。ESC 的 keydown 仍会冒泡到 window，
 * 所以 panel 的 onKeyDown 里要判 `previewOpen` 直接返回（见 panel.onKeyDown）。
 */
export class LucoreFloorplanPreview3d extends LitElement {
  static styles = css`
    :host { display: contents; }
    dialog {
      padding: 0;
      border: none;
      border-radius: 14px;
      width: min(1040px, calc(100vw - 48px));
      height: min(720px, calc(100vh - 48px));
      background: var(--card-background-color, #1b1e25);
      color: var(--primary-text-color, #e8eaed);
      box-shadow: 0 24px 64px rgb(0 0 0 / 0.45);
      overflow: hidden;
    }
    dialog::backdrop { background: rgb(0 0 0 / 0.5); backdrop-filter: blur(4px); }
    .shell { display: flex; flex-direction: column; height: 100%; }
    header {
      display: flex;
      align-items: center;
      gap: 12px;
      height: 52px;
      padding: 0 14px;
      border-bottom: 1px solid var(--divider-color, #2f333b);
      flex: 0 0 auto;
    }
    header h2 { margin: 0; font-size: 15px; font-weight: 600; }
    header .spacer { flex: 1 1 auto; }
    header button {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 32px;
      padding: 0 12px;
      border-radius: 8px;
      border: 1px solid var(--divider-color, #2f333b);
      background: transparent;
      color: inherit;
      font-size: 13px;
      cursor: pointer;
    }
    header button:hover { border-color: var(--primary-color, #ffc56d); color: var(--primary-color, #ffc56d); }
    header button.on { border-color: var(--primary-color, #ffc56d); color: var(--primary-color, #ffc56d); background: color-mix(in srgb, var(--primary-color, #ffc56d) 12%, transparent); }
    header button:focus-visible { outline: 2px solid var(--accent-color, #4da3ff); outline-offset: 2px; }
    /* 视角预设并成一组：三个按钮描边相接，读作"一个控件的三个档"而不是三个独立开关 */
    .presets { display: flex; }
    .presets button { border-radius: 0; margin-left: -1px; padding: 0 10px; }
    .presets button:first-child { border-radius: 8px 0 0 8px; margin-left: 0; }
    .presets button:last-child { border-radius: 0 8px 8px 0; }
    .body { position: relative; flex: 1 1 auto; min-height: 0; display: flex; }
    canvas { flex: 1 1 auto; width: 100%; height: 100%; display: block; cursor: grab; touch-action: none; }
    canvas.dragging { cursor: grabbing; }
    .overlay {
      position: absolute;
      left: 12px;
      bottom: 12px;
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 10px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--card-background-color, #1b1e25) 88%, transparent);
      border: 1px solid var(--divider-color, #2f333b);
      font-size: 12px;
      color: var(--secondary-text-color, #9aa0a6);
      pointer-events: none;
    }
    .empty { flex: 1; display: flex; align-items: center; justify-content: center; color: var(--secondary-text-color, #9aa0a6); font-size: 13px; }
  `;

  static properties = {
    state: { attribute: false }
  };

  state: Preview3dModalState | null = null;
  handlers: Preview3dModalHandlers | null = null;

  private dialogEl: HTMLDialogElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private context: import("../components/scene-3d").Scene3dContext | null = null;
  private group: { key: string; group: import("three").Group; dispose: () => void } | null = null;
  private lightsKey = "";
  private module: typeof import("../components/scene-3d") | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private frame = 0;

  /** 手势期间的权威相机状态：panel 只在 onView 里被动同步，避免每次 pointermove 都重渲染整张编辑器。 */
  private cam: Preview3dCamera = { yaw: 30, pitch: ISO_PRESET.pitch, zoom: 1, panX: 0, panY: 0 };
  /** 上一次 push/adopt 的相机签名：state 被外部改了（预设/复位）才采纳，否则别把手势中间态冲掉。 */
  private lastSynced = "";
  private pointers = new Map<number, { x: number; y: number }>();
  private gesture: Gesture | null = null;
  private orbitMoved = 0;
  private wheel = { factor: 1, x: 0, y: 0, frame: 0 };

  override render(): TemplateResult {
    const state = this.state;
    // 当前视角正好落在某个预设上时，把那个按钮点亮；手动拖过之后三个都不亮
    const active = state ? matchedViewPreset(state.yaw, state.pitch) : null;
    const presetButton = (preset: IsoViewPreset, text: string) => html`
      <button class=${active === preset ? "on" : ""} aria-pressed=${active === preset ? "true" : "false"} @click=${() => this.handlers?.onPreset(preset)}>
        ${text}
      </button>
    `;
    return html`
      <dialog
        @close=${() => this.handlers?.onClose()}
        @cancel=${(event: Event) => {
          event.preventDefault();
          this.handlers?.onClose();
        }}
      >
        <div class="shell">
          <header>
            <h2>${localizeLanguage(state?.language, "fp_editor.preview_3d_heading")}</h2>
            <span class="spacer"></span>
            <div class="presets">
              ${presetButton("iso", localizeLanguage(state?.language, "fp_editor.preset_iso"))} ${presetButton("top", localizeLanguage(state?.language, "fp_editor.preset_top"))} ${presetButton("elevation", localizeLanguage(state?.language, "fp_editor.preset_elevation"))}
            </div>
            <button class=${state?.cutaway ? "on" : ""} @click=${() => this.handlers?.onToggleCutaway()}>
              <ha-icon icon="mdi:wall"></ha-icon>${localizeLanguage(state?.language, "fp_editor.preview_cutaway")}
            </button>
            <button class=${state?.labels ? "on" : ""} @click=${() => this.handlers?.onToggleLabels()}>
              <ha-icon icon="mdi:label-outline"></ha-icon>${localizeLanguage(state?.language, "fp_editor.preview_labels")}
            </button>
            <button @click=${() => this.handlers?.onReset()}>
              <ha-icon icon="mdi:image-filter-center-focus"></ha-icon>${localizeLanguage(state?.language, "fp_editor.preview_reset")}
            </button>
            <button @click=${() => this.handlers?.onClose()}>
              <ha-icon icon="mdi:close"></ha-icon>${localizeLanguage(state?.language, "fp_editor.close")}
            </button>
          </header>
          <div class="body">
            ${state?.layer && state.layer.rooms.length > 0
              ? html`<canvas
                  @pointerdown=${(event: PointerEvent) => this.onPointerDown(event)}
                  @pointermove=${(event: PointerEvent) => this.onPointerMove(event)}
                  @pointerup=${(event: PointerEvent) => this.onPointerUp(event)}
                  @pointercancel=${() => this.endDrag()}
                  @lostpointercapture=${(event: PointerEvent) => this.pointers.delete(event.pointerId)}
                  @wheel=${(event: WheelEvent) => this.onWheel(event)}
                  @contextmenu=${(event: Event) => event.preventDefault()}
                ></canvas>
                <div class="overlay">
                  <ha-icon icon="mdi:gesture-swipe"></ha-icon>${localizeLanguage(state?.language, "fp_editor.preview_hint")}
                </div>`
              : html`<div class="empty">${localizeLanguage(state?.language, "fp_editor.preview_empty")}</div>`}
          </div>
        </div>
      </dialog>
    `;
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed);
    const dialog = this.renderRoot.querySelector("dialog");
    if (!dialog) return;
    this.dialogEl = dialog;
    if (this.state?.open && !dialog.open) dialog.showModal();
    if (!this.state?.open && dialog.open) dialog.close();
    if (!this.state?.open) return;

    // panel 的预设/复位会重建 state 对象；签名变了才采纳，手势自己 push 的值不回灌。
    const state = this.state;
    const sig = cameraSig({
      yaw: state.yaw,
      pitch: state.pitch,
      zoom: state.zoom,
      panX: state.panX,
      panY: state.panY
    });
    if (sig !== this.lastSynced) {
      this.cam = { yaw: state.yaw, pitch: state.pitch, zoom: state.zoom, panX: state.panX, panY: state.panY };
      this.lastSynced = sig;
    }

    const canvas = this.renderRoot.querySelector("canvas");
    if (canvas !== this.canvas) {
      this.canvas = canvas;
      this.resizeObserver?.disconnect();
      if (canvas) {
        this.resizeObserver = new ResizeObserver(() => this.scheduleDraw());
        this.resizeObserver.observe(canvas);
      }
    }
    this.scheduleDraw();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    cancelAnimationFrame(this.frame);
    cancelAnimationFrame(this.wheel.frame);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.group?.dispose();
    this.group = null;
    this.context?.dispose();
    this.context = null;
  }

  /** 一帧只画一次：拖拽时 pointermove 比 60fps 还密，直接画会把主线程打满。 */
  private scheduleDraw(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      void this.draw();
    });
  }

  /** 相机摆位：和仪表盘 placeCamera3d 同一个公式，预览额外把墙高传给取景。 */
  private placeCamera(render = true): void {
    const mod = this.module;
    const context = this.context;
    const state = this.state;
    const canvas = this.canvas;
    if (!mod || !context || !state?.layer || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    context.renderer.setSize(width, height, false);
    const wallHeight = state.cutaway ? mod.CUT_WALL_HEIGHT_M : state.layer.ceilingHeight;
    const fit = mod.positionCamera(context.camera, state.layer, this.cam.yaw, this.cam.pitch, width / height, wallHeight);
    mod.applyCameraView(context.camera, fit, this.cam.yaw, this.cam.pitch, this.cam.zoom, this.cam.panX, this.cam.panY);
    // 近墙降矮（跟随用户在户型图卡片里定的开关）、立挺显隐跟着当前视角走（只切显隐，见 applyWallView）
    if (this.group) mod.applyWallView(this.group.group, this.cam.yaw, this.cam.pitch, undefined, loadNearWallsPref());
    // 房名名牌按屏幕位置让位：低角度时后排名牌不再压到前排上
    if (this.group) mod.declutterLabels(context.camera, this.group.group, { width, height });
    if (render) context.renderer.render(context.scene, context.camera);
  }

  private async draw(): Promise<void> {
    const state = this.state;
    const canvas = this.canvas;
    if (!state?.open || !state.layer || !canvas) return;
    const layer = state.layer;
    if (!this.module) {
      try {
        this.module = await import("../components/scene-3d");
      } catch (error) {
        console.warn("[floorplan] 3D 模块加载失败", error);
        return;
      }
    }
    const mod = this.module;
    const palette = mod.readPalette(this);
    if (!this.context) {
      try {
        this.context = mod.createScene3d(canvas, palette);
      } catch (error) {
        console.warn("[floorplan] WebGL 不可用，3D 预览已跳过", error);
        return;
      }
    }
    const context = this.context;
    // 全高按本层层高立墙（文档里可配，默认 2.7 米）。
    // 矮墙 / 全高是"墙建多高"的差别，不是"把建好的墙拉高"。
    // 以前用 mesh.scale.y 整体拉伸，墙变高的同时家具门窗灯具一起被拉长，
    // 椅子变凳子、门变竖条；改成把高度传进 buildFloorGroup 参与建几何。
    const wallHeight = state.cutaway ? mod.CUT_WALL_HEIGHT_M : state.layer.ceilingHeight;
    // 绑定实体的状态进 key：灯从关到开，灯罩要变亮，不重建就只剩地面变色
    const boundStates = state.boundStates;
    const entitySig = boundStates
      ? [...boundStates.values()]
          .map((entry) => `${entry.entityId}:${entry.on ? 1 : 0}:${entry.brightness ?? -1}:${entry.hex}`)
          .sort()
          .join(",")
      : "";
    // 外观与几何的指纹进 key：以前只数「几间房、几樘门」，改门的开启状态、换地板材质都不重建
    const key = [
      appearanceSignature(layer),
      layer.docFloorId,
      state.cutaway ? 1 : 0,
      state.labels ? 1 : 0,
      entitySig,
      [...state.litRoomIds].sort().join(",")
    ].join("|");
    if (!this.group || this.group.key !== key) {
      // 重建前记下每面墙"是不是矮墙"：迟滞状态存在组上，灯一开关就重建会把它清零
      const previousWallView = this.group?.group.userData.wallView;
      if (this.group) {
        context.scene.remove(this.group.group);
        this.group.dispose();
      }
      const unnamed = localizeLanguage(state.language, "fp_editor.unnamed");
      const labels = state.labels
        ? new Map(layer.rooms.map((room) => [room.roomId, room.name || unnamed]))
        : new Map<string, string>();
      const group = mod.buildFloorGroup(
        layer,
        palette,
        state.litRoomIds,
        labels,
        this.cam.yaw,
        boundStates,
        this.cam.pitch,
        wallHeight,
        previousWallView
      );
      context.scene.add(group);
      this.group = { key, group, dispose: () => mod.disposeObject3D(group) };
    }

    // 房间点光源：和仪表盘户型卡一样按真实灯态打光。
    // lightKey 带上 group 的 key（视距/墙高变了光源高度也得跟着变）。
    const lightInfo = state.roomLights;
    const lightKey = `${key}|${wallHeight}`;
    if (this.lightsKey !== lightKey) {
      context.lights.clear();
      if (lightInfo) context.lights.add(mod.buildRoomLights(layer, lightInfo, wallHeight));
      this.lightsKey = lightKey;
    }

    this.placeCamera();
  }

  /** 把整份相机状态回写给 panel；先记签名，免得随后的 updated() 又把它当成外部改动。 */
  private pushCamera(): void {
    this.lastSynced = cameraSig(this.cam);
    this.handlers?.onView({ ...this.cam });
  }

  /**
   * 以 (x, y)（相对画布）为锚点缩放：与仪表盘 zoom3dAt 同一套两轮迭代。
   * 锚点 = 光标下的地面点，缩放后把它挪回光标处，指针下面的内容不会跑。
   */
  private zoomAt(factor: number, x: number, y: number): void {
    const mod = this.module;
    const context = this.context;
    const canvas = this.canvas;
    if (!mod || !context || !canvas || !this.state?.layer || !(factor > 0)) return;
    const nextZoom = clampZoom3d(this.cam.zoom * factor);
    if (nextZoom === this.cam.zoom) return;
    const rect = canvas.getBoundingClientRect();
    const anchor = mod.groundPointAt(context, rect.left + x, rect.top + y, rect);
    const before = anchor ? mod.projectToNdc(context, anchor) : null;
    this.cam.zoom = nextZoom;
    if (anchor && before) {
      for (let pass = 0; pass < 2; pass += 1) {
        this.placeCamera(false);
        const after = mod.projectToNdc(context, anchor);
        this.cam.panX = clampPan3d(this.cam.panX + (before.x - after.x) / 2);
        this.cam.panY = clampPan3d(this.cam.panY + (after.y - before.y) / 2);
      }
    }
    this.pushCamera();
    this.scheduleDraw();
  }

  private setDragging(on: boolean): void {
    this.canvas?.classList.toggle("dragging", on);
  }

  private onPointerDown(event: PointerEvent): void {
    if (event.pointerType === "mouse") {
      if (event.button !== 0 && event.button !== 1 && event.button !== 2) return;
      this.pointers.clear();
    }
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    this.orbitMoved = 0;
    if (this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      this.gesture = {
        kind: "pinch",
        dist: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
        zoom: this.cam.zoom,
        moved: false
      };
      this.setDragging(true);
      return;
    }
    // 右键只拦系统菜单（见模板里的 @contextmenu），不平移：右键在画布类工具里是菜单
    const wantsPan = event.shiftKey || event.button === 1;
    if (wantsPan) {
      this.gesture = { kind: "pan", x: event.clientX, y: event.clientY, moved: false };
      this.setDragging(true);
      event.preventDefault();
      return;
    }
    if (event.button !== 0) return;
    this.gesture = {
      kind: "orbit",
      x: event.clientX,
      y: event.clientY,
      yaw: this.cam.yaw,
      pitch: this.cam.pitch,
      moved: false
    };
    this.setDragging(true);
  }

  private onPointerMove(event: PointerEvent): void {
    const previous = this.pointers.get(event.pointerId);
    const gesture = this.gesture;
    if (!previous || !gesture) return;

    if (gesture.kind === "pinch" && this.pointers.size >= 2) {
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const [a, b] = [...this.pointers.values()];
      const dist = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
      this.orbitMoved += Math.abs(dist - gesture.dist);
      gesture.moved = true;
      const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
      this.zoomAt(
        pinchZoomFactor(gesture.zoom, this.cam.zoom, gesture.dist, dist),
        (a.x + b.x) / 2 - rect.left,
        (a.y + b.y) / 2 - rect.top
      );
      return;
    }

    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const dx = event.clientX - previous.x;
    const dy = event.clientY - previous.y;
    this.orbitMoved += Math.abs(dx) + Math.abs(dy);

    if (gesture.kind === "pan") {
      if (this.orbitMoved < DRAG_SLOP_PX) return;
      gesture.moved = true;
      const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
      this.cam.panX = clampPan3d(this.cam.panX + dx / Math.max(1, rect.width));
      this.cam.panY = clampPan3d(this.cam.panY + dy / Math.max(1, rect.height));
      this.pushCamera();
      this.scheduleDraw();
      return;
    }

    if (gesture.kind === "orbit") {
      // 方向与灵敏度跟仪表盘立体视图保持一致（右拉 yaw 减小、下拉 pitch 增大，各 0.5°/px 与 0.4°/px）
      const yaw = (gesture.yaw - (event.clientX - gesture.x) * 0.5 + 360) % 360;
      const pitch = Math.min(
        ISO_PRESET.maxPitch,
        Math.max(ISO_PRESET.minPitch, gesture.pitch + (event.clientY - gesture.y) * 0.4)
      );
      if (dx !== 0 || dy !== 0) gesture.moved = true;
      this.cam.yaw = yaw;
      this.cam.pitch = pitch;
      this.pushCamera();
      this.scheduleDraw();
    }
  }

  private onPointerUp(event: PointerEvent): void {
    this.pointers.delete(event.pointerId);
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
    const gesture = this.gesture;
    if (this.pointers.size === 0) {
      const wasClick = !gesture?.moved && this.orbitMoved <= DRAG_SLOP_PX;
      this.endDrag();
      // 没拖动 = 点击：射线拾取家具，回传给编辑器选中
      if (wasClick && this.context && this.group && this.module && this.state?.layer) {
        const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
        const fixtureId = this.module.pickFixtureAt(this.context, this.group.group, event.clientX, event.clientY, rect);
        if (fixtureId) this.handlers?.onPickFurniture(fixtureId);
      }
      return;
    }
    // 捏合松掉一根手指：切回单指旋转，并把位移标记为"拖过"，防止误触发点选
    if (this.pointers.size === 1 && gesture?.kind === "pinch") {
      const [rest] = [...this.pointers.values()];
      this.orbitMoved = DRAG_SLOP_PX * 2;
      this.gesture = {
        kind: "orbit",
        x: rest.x,
        y: rest.y,
        yaw: this.cam.yaw,
        pitch: this.cam.pitch,
        moved: true
      };
    }
  }

  private endDrag(): void {
    this.gesture = null;
    this.pointers.clear();
    this.orbitMoved = 0;
    this.setDragging(false);
  }

  private onWheel(event: WheelEvent): void {
    event.preventDefault();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.wheel.factor *= wheelZoomFactor(event.deltaY, event.deltaMode);
    this.wheel.x = event.clientX - rect.left;
    this.wheel.y = event.clientY - rect.top;
    if (!this.wheel.frame) {
      this.wheel.frame = requestAnimationFrame(() => {
        this.wheel.frame = 0;
        const { factor, x, y } = this.wheel;
        this.wheel.factor = 1;
        this.zoomAt(factor, x, y);
      });
    }
  }
}

customElements.define(PREVIEW_3D_TAG, LucoreFloorplanPreview3d);

export function renderPreview3dModal(
  state: Preview3dModalState,
  handlers: Preview3dModalHandlers
): TemplateResult {
  return html`<lucore-floorplan-preview3d .state=${state} .handlers=${handlers}></lucore-floorplan-preview3d>`;
}
