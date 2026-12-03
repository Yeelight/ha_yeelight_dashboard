// 3D 预览弹窗：用真实的 three.js 场景（与仪表盘户型卡同一套渲染），
// 支持拖拽旋转、滚轮缩放、右键/双指平移，并可切换低墙剖切与显示标注。
//
// 为什么不再用原来的 SVG 等轴测：那个只有两个滑块（视角/俯仰），
// 鼠标在图上怎么拖都没反应，观感也是"灰盒子"——和仪表盘 3D 卡完全两套东西。
// 这里直接复用 scene-3d 的材质、光照、程序化家具模型，编辑器里看到的就是仪表盘效果。
//
// 与仪表盘户型卡的差距只剩"喂什么数据"这一层（都在 draw() 里对齐）：
// 绑定实体状态 boundStates、房间照明 roomLights、以及立挺/实体签名进缓存键。
// 以前这四样都没传，同一份 scene-3d 在这里渲出来就是无灯无暖光的灰模。
import { css, html, LitElement, type PropertyValues, type TemplateResult } from "lit";

import type { BoundEntityState } from "../../../domain/floorplan/entities";
import type { IsoViewPreset } from "../../../domain/floorplan/projection";
import type { FloorplanGeometryLayer } from "../../../domain/floorplan/types";

/** 一个房间在 3D 里的照明参数：由 panel 按绑定灯的真实状态聚合，渲染层只管打光。 */
export type Preview3dRoomLight = { on: number; brightness: number; colorTempKelvin: number | null };

/** 弹窗对外状态：由 panel 持有，避免每次开关都重建场景。 */
export type Preview3dModalState = {
  open: boolean;
  layer: FloorplanGeometryLayer | null;
  /** 亮灯房间（编辑器里通常没有实时状态，留空即可） */
  litRoomIds: Set<string>;
  yaw: number;
  pitch: number;
  /** 相机到目标的距离倍率：滚轮缩放改它 */
  zoom: number;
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
};

export type Preview3dModalHandlers = {
  onClose: () => void;
  onView: (yaw: number, pitch: number, zoom: number) => void;
  onToggleCutaway: () => void;
  onToggleLabels: () => void;
  onReset: () => void;
  /** 视角预设：与仪表盘户型卡同一套 iso / top / elevation */
  onPreset: (preset: IsoViewPreset) => void;
  /** 在 3D 里点中家具：回传给编辑器选中它 */
  onPickFurniture: (id: string) => void;
};

const PREVIEW_3D_TAG = "lucore-floorplan-preview3d";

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
  private drag: { x: number; y: number; yaw: number; pitch: number; moved: boolean } | null = null;
  private panning = false;

  override render(): TemplateResult {
    const state = this.state;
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
            <h2>3D 预览</h2>
            <span class="spacer"></span>
            <div class="presets">
              <button @click=${() => this.handlers?.onPreset("iso")}>立体</button>
              <button @click=${() => this.handlers?.onPreset("top")}>俯视</button>
              <button @click=${() => this.handlers?.onPreset("elevation")}>平视</button>
            </div>
            <button class=${state?.cutaway ? "on" : ""} @click=${() => this.handlers?.onToggleCutaway()}>
              <ha-icon icon="mdi:wall"></ha-icon>矮墙
            </button>
            <button class=${state?.labels ? "on" : ""} @click=${() => this.handlers?.onToggleLabels()}>
              <ha-icon icon="mdi:label-outline"></ha-icon>房名
            </button>
            <button @click=${() => this.handlers?.onReset()}>
              <ha-icon icon="mdi:image-filter-center-focus"></ha-icon>复位
            </button>
            <button @click=${() => this.handlers?.onClose()}>
              <ha-icon icon="mdi:close"></ha-icon>关闭
            </button>
          </header>
          <div class="body">
            ${state?.layer && state.layer.rooms.length > 0
              ? html`<canvas
                  class=${this.panning ? "dragging" : ""}
                  @pointerdown=${(event: PointerEvent) => this.onPointerDown(event)}
                  @pointermove=${(event: PointerEvent) => this.onPointerMove(event)}
                  @pointerup=${(event: PointerEvent) => this.onPointerUp(event)}
                  @pointercancel=${() => this.endDrag()}
                  @wheel=${(event: WheelEvent) => this.onWheel(event)}
                  @contextmenu=${(event: Event) => event.preventDefault()}
                ></canvas>
                <div class="overlay">
                  <ha-icon icon="mdi:gesture-swipe"></ha-icon>拖拽旋转 · 滚轮缩放 · 右键/双指平移 · 点击家具选中
                </div>`
              : html`<div class="empty">这一层还没有房间，先在 2D 画布上画出房间再看 3D。</div>`}
          </div>
        </div>
      </dialog>
    `;
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed);
    const dialog = this.renderRoot.querySelector("dialog");
    if (!dialog) return;
    if (dialog !== this.dialogEl) {
      this.dialogEl = dialog;
    }
    if (this.state?.open && !dialog.open) dialog.showModal();
    if (!this.state?.open && dialog.open) dialog.close();
    if (!this.state?.open) return;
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
    // 矮墙 / 全高是"墙建多高"的差别，不是"把建好的墙拉高"。
    // 以前用 mesh.scale.y 整体拉伸，墙变高的同时家具门窗灯具一起被拉长，
    // 椅子变凳子、门变竖条；改成把高度传进 buildFloorGroup 参与建几何。
    const wallHeight = state.cutaway ? mod.CUT_WALL_HEIGHT_M : mod.FULL_WALL_HEIGHT_M;
    // 立挺只在低角度画（<55°），跨过阈值时 group 必须重建，否则拖俯仰时门窗包边不出现
    const jambMode = state.pitch < 55 ? "jamb" : "flat";
    // 绑定实体的状态进 key：灯从关到开，灯罩要变亮，不重建就只剩地面变色
    const boundStates = state.boundStates;
    const entitySig = boundStates
      ? [...boundStates.values()]
          .map((entry) => `${entry.entityId}:${entry.on ? 1 : 0}:${entry.brightness ?? -1}:${entry.hex}`)
          .sort()
          .join(",")
      : "";
    const key = [
      layer.docFloorId,
      layer.rooms.length,
      layer.doors.length,
      layer.windows.length,
      layer.furniture.length,
      Math.round(state.yaw),
      Math.round(state.pitch),
      state.cutaway ? 1 : 0,
      state.labels ? 1 : 0,
      jambMode,
      entitySig,
      [...state.litRoomIds].sort().join(",")
    ].join("|");
    if (!this.group || this.group.key !== key) {
      if (this.group) {
        context.scene.remove(this.group.group);
        this.group.dispose();
      }
      const labels = state.labels
        ? new Map(layer.rooms.map((room) => [room.roomId, room.name || "未命名"]))
        : new Map<string, string>();
      const group = mod.buildFloorGroup(
        layer,
        palette,
        state.litRoomIds,
        labels,
        state.yaw,
        boundStates,
        state.pitch,
        wallHeight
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

    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const heightPx = Math.max(1, Math.round(rect.height));
    context.renderer.setSize(width, heightPx, false);
    mod.positionCamera(context.camera, layer, state.yaw, state.pitch, width / heightPx, wallHeight);
    // 滚轮缩放：把相机沿视线推到目标点的远近，不改朝向。
    // 目标高度跟着墙高走，否则全高模式下镜头对着墙根推拉，画面会飘出画外。
    if (state.zoom !== 1) {
      const camera = context.camera;
      const target = { x: 0, y: wallHeight * 0.35, z: 0 };
      camera.position.set(
        target.x + (camera.position.x - target.x) * state.zoom,
        target.y + (camera.position.y - target.y) * state.zoom,
        target.z + (camera.position.z - target.z) * state.zoom
      );
      camera.lookAt(target.x, target.y, target.z);
      camera.updateProjectionMatrix();
    }
    context.renderer.render(context.scene, context.camera);
  }

  private onPointerDown(event: PointerEvent): void {
    if (event.button === 2 || event.shiftKey) {
      this.panning = true;
      this.drag = { x: event.clientX, y: event.clientY, yaw: this.state?.yaw ?? 30, pitch: this.state?.pitch ?? 45, moved: true };
      (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
      event.preventDefault();
      return;
    }
    if (event.button !== 0) return;
    this.drag = {
      x: event.clientX,
      y: event.clientY,
      yaw: this.state?.yaw ?? 30,
      pitch: this.state?.pitch ?? 45,
      moved: false
    };
    (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
  }

  private onPointerMove(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || !this.state) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) {
      if ("moved" in drag) drag.moved = true;
      this.handlers?.onView(drag.yaw + dx * 0.4, Math.min(90, Math.max(4, drag.pitch - dy * 0.3)), this.state.zoom);
      this.scheduleDraw();
    }
  }

  private onPointerUp(event: PointerEvent): void {
    const drag = this.drag;
    const moved = drag && "moved" in drag ? drag.moved : false;
    this.endDrag();
    // 没拖动 = 点击：射线拾取家具，回传给编辑器选中
    if (moved || !this.context || !this.group || !this.module) return;
    const layer = this.state?.layer;
    if (!layer) return;
    const rect = (event.target as HTMLElement).getBoundingClientRect();
    const fixtureId = this.module.pickFixtureAt(this.context, this.group.group, event.clientX, event.clientY, rect);
    if (fixtureId) this.handlers?.onPickFurniture(fixtureId);
  }

  private endDrag(): void {
    this.drag = null;
    this.panning = false;
  }

  private onWheel(event: WheelEvent): void {
    if (!this.state) return;
    event.preventDefault();
    const factor = Math.exp(event.deltaY * 0.0012);
    const zoom = Math.min(3, Math.max(0.35, this.state.zoom * factor));
    this.handlers?.onView(this.state.yaw, this.state.pitch, zoom);
    this.scheduleDraw();
  }
}

customElements.define(PREVIEW_3D_TAG, LucoreFloorplanPreview3d);

export function renderPreview3dModal(
  state: Preview3dModalState,
  handlers: Preview3dModalHandlers
): TemplateResult {
  return html`<lucore-floorplan-preview3d .state=${state} .handlers=${handlers}></lucore-floorplan-preview3d>`;
}
