import { LitElement, html, nothing, svg, type TemplateResult } from "lit";

import { areaNativePath, navigateToNativePath } from "../../../domain/actions";
import { brightnessOf, FLOORPLAN_TAG } from "./lights-card";
import { floorplanCardStyles } from "../styles/floorplan";
import { localize, type TranslationKey } from "../../../shared/i18n/index";
import {
  DEFAULT_PITCH_DEG,
  ISO_PRESET,
  applyViewPreset,
  loadIsoViewConfig,
  saveIsoViewConfig,
  type IsoViewPreset
} from "../../../domain/floorplan/projection";
import { type FloorplanDocument, type FloorplanGeometryLayer } from "../../../domain/floorplan/types";
import { parseFloorplanDocument } from "../../../domain/floorplan/parse";
import { buildFloorplanGeometry } from "../../../domain/floorplan/layer";
import { buildRegistryIndex, loadRegistry, type RegistryIndex } from "../../../domain/home/registry";
import { loadFloorplanDocument, resetFloorplanDocumentCache } from "../../../domain/floorplan/loader";
import { resolveBoundEntity, type BoundEntityState, type HassLike } from "../../../domain/floorplan/entities";
import { computeLayerViewBox, doorSwingPath, edgeSegmentAt } from "../../../domain/floorplan/geometry";
import { renderFloorplan2d } from "./plan-2d";
import { renderDevicePanel, renderUnboundPanel, type PanelDevice, type PanelIntent } from "./device-panel";
import { furnitureCategory } from "../../../domain/floorplan/catalog";
import type { Renderable } from "./types";
// 只引类型：three.js 的实现在 scene-3d 里，它是动态 import 的独立 chunk，
// 静态 import 会把 1.3MB 的 three 拽进首屏。
import type { Scene3dContext } from "./scene-3d";

// 兼容历史 import 路径（测试与旧调用方从本文件取）
export { computeLayerViewBox, doorSwingPath, edgeSegmentAt };
export { loadFloorplanDocument, resetFloorplanDocumentCache, FLOORPLAN_DOC_PATHS } from "../../../domain/floorplan/loader";
import type { HomeAssistant, LovelaceCardConfig } from "../../../types";

export const FLOORPLAN_GEOMETRY_TAG = "yeelight-dashboard-floorplan-geometry-card";

/** 与 loader 的文档缓存 TTL 对齐：两次拉取之间至少间隔这么久，避免每次 state_changed 都打网络。 */
const STALE_AFTER_MS = 30_000;

/** 每张卡实例一个唯一后缀，避免同页多卡复用同一个渐变 id 造成串色。 */
let glowSeq = 0;

/** "#rrggbb" → [r,g,b]，供 light.turn_on 的 rgb_color 参数使用。 */
function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  return [
    Number.parseInt(clean.slice(0, 2), 16) || 0,
    Number.parseInt(clean.slice(2, 4), 16) || 0,
    Number.parseInt(clean.slice(4, 6), 16) || 0
  ];
}

export function buildFloorplanGeometryCard(): LovelaceCardConfig {
  return {
    type: `custom:${FLOORPLAN_GEOMETRY_TAG}`,
    view_layout: { key: "floorplan.core" },
    // 平面图需要横向空间：canvas 模式下按 HA 的 grid_options 约定占满整行。
    grid_options: { columns: "full", rows: 5 }
  };
}

export class FloorplanGeometryCard extends LitElement {
  static override properties = {
    hass: { attribute: false }
  };

  static override styles = floorplanCardStyles;

  hass?: HomeAssistant;
  private layers: FloorplanGeometryLayer[] | null = null;
  /** 2D/3D 视图模式与观察角（yaw 绕 z 轴，度） */
  private viewMode: "2d" | "3d" = "2d";

  /** HA 的 createCardElement 要求每张 custom 卡实现 setConfig（真机验证发现缺失导致 Configuration error）。 */
  setConfig(_config: LovelaceCardConfig): void {
    // 本卡全部状态来自 HA Registry 与 /local/floorplan.json，不接受卡片配置。
  }
  private yawDeg = loadIsoViewConfig()?.yaw ?? 30;
  private pitchDeg = loadIsoViewConfig()?.pitch ?? DEFAULT_PITCH_DEG;
  /** 3D 视角控件默认收起：户型图本身要占满画布，控件按需展开 */
  private showControls = false;
  /** 本实例唯一后缀（渐变 id 用） */
  private readonly uid = `${(glowSeq += 1)}`;
  /** 3D 模式当前楼层索引 */
  private activeFloor = 0;
  private index: RegistryIndex | null = null;
  private started = false;
  /** 退订 lucore_floorplan_saved 事件（编辑器保存户型后立刻重拉，不等 30s 缓存） */
  private unsubFloorplanSaved: (() => void) | null = null;
  /** 画布实际渲染宽度（px）。viewBox 是米制，字号/线宽要靠它换算回屏幕像素。 */
  private renderWidthPx = 0;
  private resizeObserver?: ResizeObserver;
  /** WebGL 场景：只在 3D 模式下存在，切回 2D 或卸载时释放 */
  private scene3d: Scene3dContext | null = null;
  /** scene-3d 模块缓存（动态 import，首次切 3D 才下载） */
  private sceneModule: typeof import("./scene-3d") | null = null;
  /** 场景模块加载中标记，避免滑杆连拖时并发重复 import */
  private sceneLoading = false;
  /** 灯组签名：灯状态没变就不重建点光源 */
  private sceneLightsKey = "";
  private sceneGroup: { layerKey: string; group: import("three").Group; dispose: () => void } | null = null;

  override connectedCallback(): void {
    super.connectedCallback();
    if (typeof ResizeObserver === "undefined") return;
    this.resizeObserver = new ResizeObserver((entries) => {
      const width = Math.round(entries[0]?.contentRect.width ?? 0);
      // 变化不足 1px 不重渲染，避免观测→渲染→再观测的自激循环
      if (width <= 0 || Math.abs(width - this.renderWidthPx) < 1) return;
      this.renderWidthPx = width;
      this.requestUpdate();
    });
  }

  override disconnectedCallback(): void {
    this.unsubFloorplanSaved?.();
    this.unsubFloorplanSaved = null;
    this.subscribing = false;
    if (this.onVisible) {
      document.removeEventListener("visibilitychange", this.onVisible);
      this.onVisible = null;
    }
    if (this.staleTimer) {
      window.clearInterval(this.staleTimer);
      this.staleTimer = null;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = undefined;
    this.disposeScene();
    super.disconnectedCallback();
  }

  protected override updated(): void {
    const viewport = this.renderRoot.querySelector(".fp-viewport");
    if (this.viewMode === "3d") {
      // canvas 刚挂上时 clientWidth 还是 0，等一帧再画，否则 setSize(0,0) 会清空画布
      requestAnimationFrame(() => this.draw3d());
    }
    if (!viewport || !this.resizeObserver) return;
    // 每轮渲染后重新挂观测：viewport 随 2D/3D 切换重建，旧引用会失效
    this.resizeObserver.disconnect();
    this.resizeObserver.observe(viewport);
    const width = Math.round(viewport.getBoundingClientRect().width);
    if (width > 0 && Math.abs(width - this.renderWidthPx) >= 1) {
      this.renderWidthPx = width;
      this.requestUpdate();
    }
  }

  protected override willUpdate(changed: Map<string, unknown>): void {
    if (!this.started && this.hass) {
      this.started = true;
      void this.refresh();
    } else if (this.started && changed.has("hass")) {
      // 户型文档不是 hass 状态的一部分，state_changed 不会让它重算；外部改了文件（文件面板上传、
      // 另一台设备保存）卡片又只会在首帧拉一次，就会一直停在旧户型直到整页刷新。
      // 这里按 TTL 节流：缓存过期后借任何一次 hass 更新在后台重拉，拉失败就保留当前文档。
      void this.refreshIfStale();
    }
    if (this.started && this.hass && !this.unsubFloorplanSaved && !this.subscribing) {
      // 编辑器刚保存了户型（lucore_floorplan.save_floorplan 发 lucore_floorplan_saved 事件）：
      // 清掉 30s 文档缓存立刻重拉，用户切回仪表盘不用等、也不用强刷页面
      // subscribeEvents 返回的是 Promise<unsubscribe>：得等它兑现再持有；若兑现时卡片已断开（快速切页），
      // 立刻退订，否则每挂一次就多一个永不退订的监听。
      const pending = this.hass.connection?.subscribeEvents?.(() => {
        resetFloorplanDocumentCache();
        void this.refresh();
      }, "lucore_floorplan_saved");
      if (pending) {
        this.subscribing = true;
        void pending.then((unsub) => {
          this.subscribing = false;
          if (!this.isConnected) unsub();
          else this.unsubFloorplanSaved = unsub;
        });
      }
      // 切回这个标签页 / 从后台回到前台：用户很可能刚在别处改了户型，顺手按 TTL 重拉一次
      this.onVisible = () => {
        if (document.visibilityState === "visible") void this.refreshIfStale();
      };
      document.addEventListener("visibilitychange", this.onVisible);
      // hass 更新稀疏的页面（户型图页只有一张卡、没有常变的实体）可能几分钟都不来一次 willUpdate，
      // 光靠"借 hass 更新重拉"会让过期文档一直挂着；按 TTL 自己查一遍，页面不可见时不查。
      this.staleTimer = window.setInterval(() => {
        if (document.visibilityState === "visible") void this.refreshIfStale();
      }, STALE_AFTER_MS);
    }
  }

  private async refresh(): Promise<void> {
    const registry = await loadRegistry(this.hass);
    const raw = await loadFloorplanDocument();
    this.index = buildRegistryIndex(this.hass, registry);
    const parsed = parseFloorplanDocument(raw);
    this.doc = parsed.doc;
    this.layers = parsed.doc ? buildFloorplanGeometry(parsed.doc, registry.areas, registry.floors) : [];
    this.lastLoadedAt = Date.now();
    this.requestUpdate();
  }

  /** 文档缓存过期（与 loader 的 TTL 对齐）才重拉；refreshing 守卫防止 hass 高频更新时并发重拉。 */
  private async refreshIfStale(): Promise<void> {
    if (Date.now() - this.lastLoadedAt < STALE_AFTER_MS || this.refreshing) return;
    this.refreshing = true;
    try {
      await this.refresh();
    } finally {
      this.refreshing = false;
    }
  }

  /** 解析后的户型文档：标注字号/档位从这里读（随文档保存，编辑器改了仪表盘同步生效）。 */
  private doc: FloorplanDocument | null = null;
  private lastLoadedAt = 0;
  private refreshing = false;
  private onVisible: (() => void) | null = null;
  private staleTimer: number | null = null;
  /** 事件订阅还在握手：断开时要记住"兑现即退订"。 */
  private subscribing = false;

  private roomStats(areaId: string | null): {
    total: number;
    on: number;
    brightness: number;
    colorTempKelvin: number | null;
  } {
    if (!areaId || !this.index) return { total: 0, on: 0, brightness: 0, colorTempKelvin: null };
    const states = this.hass?.states ?? {};
    const entityIds = (this.index.entitiesByArea.get(areaId) || []).filter(
      (entityId) => entityId.startsWith("light.") && states[entityId] !== undefined
    );
    const onIds = entityIds.filter((entityId) => states[entityId]?.state === "on");
    const brightness =
      entityIds.length > 0 ? entityIds.reduce((sum, id) => sum + brightnessOf(id, states), 0) / entityIds.length : 0;
    // 色温取照亮着的灯的中位数：混色温房间里单取第一盏会很偏
    const kelvins = onIds
      .map((id) => states[id]?.attributes?.color_temp_kelvin)
      .filter((value): value is number => typeof value === "number" && Number.isFinite(value))
      .sort((left, right) => left - right);
    const colorTempKelvin = kelvins.length > 0 ? kelvins[Math.floor(kelvins.length / 2)] : null;
    return { total: entityIds.length, on: onIds.length, brightness, colorTempKelvin };
  }

  // ---------------- 视图渲染（2D/3D 各自独立模块） ----------------

  /**
   * 收集当前楼层所有绑定实体的实时状态。
   *
   * 只收集"有绑定"的家具：没绑实体的家具是纯装饰，不该进 Map 占位。
   */
  private boundStates(layer: FloorplanGeometryLayer): Map<string, BoundEntityState> {
    const result = new Map<string, BoundEntityState>();
    for (const item of layer.furniture) {
      if (!item.entityId) continue;
      const state = resolveBoundEntity(this.hass as unknown as HassLike | undefined, item.entityId);
      if (state) result.set(item.id, state);
    }
    return result;
  }

  /**
   * 处理面板上的操作，调 HA 服务。
   *
   * 亮度/色温/颜色都走 `light.turn_on` 带参数：关灯状态下拖亮度
   * 用户预期是"开灯并到该亮度"，先调 turn_on 会导致灯闪一下再变，不值得。
   */
  private async handleIntent(intent: PanelIntent): Promise<void> {
    if (intent.kind === "close") {
      this.panelFixture = null;
      this.requestUpdate();
      return;
    }

    // 情景走 scene.turn_on：它没有别的服务可用，也不需要参数
    if (intent.kind === "activateScene") {
      const domain = intent.entityId.split(".")[0];
      try {
        await this.hass?.callService?.(domain, "turn_on", { entity_id: intent.entityId });
      } catch (error) {
        console.warn("[floorplan] 情景执行失败", error);
      }
      this.requestUpdate();
      return;
    }

    const service = intent.kind === "toggle" ? (intent.on ? "turn_on" : "turn_off") : "turn_on";
    const data: Record<string, unknown> = {};
    if (intent.kind === "brightness") {
      data.brightness = intent.value;
    } else if (intent.kind === "colorTemp") {
      // 用 kelvin 而不是 mired：HA 2022.11 起推荐 kelvin，新集成只认这个
      data.color_temp_kelvin = intent.kelvin;
    } else if (intent.kind === "color") {
      data.rgb_color = hexToRgb(intent.hex);
    }

    const domain = intent.entityId.split(".")[0];
    // hass.callService 第四参是 target 映射；实体控制按 HA 惯例放 data.entity_id，
    // 需要服务返回值（如 ai_task/query_image）时必须走带 return_response 的 callWS。
    data.entity_id = intent.entityId;
    try {
      await this.hass?.callService?.(domain, service, data);
    } catch (error) {
      console.warn("[floorplan] 设备控制失败", error);
    }
    // 状态回来后会经由 hass 变化触发重渲染，这里不主动改本地状态，
    // 避免乐观更新与真实状态打架（HA 有时会被灯具拒绝）
    this.requestUpdate();
  }

  /**
   * 控制面板浮层。
   *
   * 挂在视口内部而不是卡片外面：它要贴着画布、跟着卡片尺寸走，
   * 放到卡片容器下会在窄屏被挤出可视区。
   */
  private renderPanel(layer: FloorplanGeometryLayer): Renderable {
    if (!this.panelFixture) return nothing;
    const item = layer.furniture.find((candidate) => candidate.id === this.panelFixture);
    if (!item) return nothing;
    // 未绑定实体：不要静默无反应（用户会以为点击坏了），
    // 给出"这台设备还没绑定"的明确反馈，并指出绑定在哪里做。
    if (!item.entityId) {
      return renderUnboundPanel(furnitureCategory(item.type).label, () => {
        this.panelFixture = null;
        this.requestUpdate();
      });
    }
    const state = resolveBoundEntity(this.hass as unknown as HassLike | undefined, item.entityId);
    if (!state) return nothing;
    const devices: PanelDevice[] = [{ fixtureId: item.id, state }];
    return renderDevicePanel(devices, (intent) => {
      void this.handleIntent(intent);
    });
  }

  private openArea(areaId: string): void {
    navigateToNativePath(areaNativePath(areaId));
  }

  private render2d(layer: FloorplanGeometryLayer, glowId: string): Renderable {
    return renderFloorplan2d({
      layer,
      glowId,
      hass: this.hass,
      renderWidthPx: this.renderWidthPx,
      stats: (areaId) => this.roomStats(areaId),
      labelScale: this.doc?.labelScale,
      labelMode: this.doc?.labelMode,
      onOpenArea: (areaId) => this.openArea(areaId),
      boundStates: this.boundStates(layer),
      onPickFixture: (fixtureId) => {
        this.panelFixture = this.panelFixture === fixtureId ? null : fixtureId;
        this.requestUpdate();
      }
    });
  }

  /**
   * 3D 视图现在由 three.js 画在 <canvas> 上，模板里只出画布；
   * 真正的场景构建、相机摆位、渲染都在 updated() 里跑。
   *
   * 为什么不在 render 里直接建场景：render 可能被调用任意多次，
   * 每次建 WebGL 上下文会立刻耗尽浏览器配额（通常 16 个），表现为画布全黑。
   */
  private render3d(): Renderable {
    return html`<canvas
      class="fp-canvas3d"
      @pointerdown=${(event: PointerEvent) => this.beginOrbit(event)}
      @pointermove=${(event: PointerEvent) => this.moveOrbit(event)}
      @pointerup=${(event: PointerEvent) => this.endOrbit(event)}
      @pointercancel=${(event: PointerEvent) => this.endOrbit(event)}
      @click=${(event: MouseEvent) => this.pickIn3d(event)}
    ></canvas>`;
  }

  /** 拖动旋转：水平拉改 yaw，竖直拉改 pitch，与滑杆共用持久化。 */
  private orbit: { x: number; y: number; yaw: number; pitch: number } | null = null;

  /** 本次拖拽累计位移（px），用于区分"转视角"和"点设备" */
  private orbitMoved = 0;

  /** 当前在控制面板里编辑的家具 id；null = 面板关闭 */
  private panelFixture: string | null = null;

  private beginOrbit(event: PointerEvent): void {
    this.orbit = { x: event.clientX, y: event.clientY, yaw: this.yawDeg, pitch: this.pitchDeg };
    // 记下按下位置：拖完鼠标松开也会触发 click，
    // 不判定位移的话"转完视角"会被当成"点了某个设备"
    this.orbitMoved = 0;
    (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
  }

  private moveOrbit(event: PointerEvent): void {
    if (!this.orbit) return;
    this.orbitMoved += Math.abs(event.clientX - this.orbit.x) + Math.abs(event.clientY - this.orbit.y);
    const dx = event.clientX - this.orbit.x;
    const dy = event.clientY - this.orbit.y;
    // 0.5°/px：整屏横拉约转四分之一圈，手感与社区插件接近
    const yaw = (this.orbit.yaw - dx * 0.5 + 360) % 360;
    const pitch = Math.min(
      ISO_PRESET.maxPitch,
      Math.max(ISO_PRESET.minPitch, this.orbit.pitch + dy * 0.4)
    );
    this.yawDeg = Math.round(yaw);
    this.pitchDeg = Math.round(pitch);
    this.draw3d();
  }

  private endOrbit(event: PointerEvent): void {
    if (!this.orbit) return;
    (event.target as HTMLElement).releasePointerCapture?.(event.pointerId);
    this.orbit = null;
    saveIsoViewConfig({ yaw: this.yawDeg, pitch: this.pitchDeg });
    // 滑杆数值要跟着更新
    this.requestUpdate();
  }

  /**
   * 建/复用 WebGL 上下文，按当前楼层与视角重画一帧。
   *
   * three.js 走动态 import：首次切到 3D 时才下载那个 chunk，
   * 2D 用户（绝大多数）一个字节都不付。
   */
  private draw3d(): void {
    void this.draw3dAsync();
  }

  private async draw3dAsync(): Promise<void> {
    const layers = (this.layers ?? []).filter((layer) => layer.rooms.length > 0);
    if (this.viewMode !== "3d" || layers.length === 0) return;
    if (!this.sceneModule) {
      if (this.sceneLoading) return;
      this.sceneLoading = true;
      try {
        this.sceneModule = await import("./scene-3d");
      } catch (error) {
        console.warn("[floorplan] 3D 模块加载失败", error);
        return;
      } finally {
        this.sceneLoading = false;
      }
      // 下载期间用户可能已切回 2D
      if (this.viewMode !== "3d") return;
    }
    const mod = this.sceneModule;
    const canvas = this.renderRoot.querySelector<HTMLCanvasElement>(".fp-canvas3d");
    const viewport = this.renderRoot.querySelector<HTMLElement>(".fp-viewport");
    if (!canvas || !viewport) return;

    const index = Math.min(this.activeFloor, layers.length - 1);
    const layer = layers[index];
    const palette = mod.readPalette(viewport);
    if (!this.scene3d) {
      try {
        this.scene3d = mod.createScene3d(canvas, palette);
      } catch (error) {
        // WebGL 不可用（老设备/禁用了硬件加速）：不要整卡崩掉，退回提示
        console.warn("[floorplan] WebGL 初始化失败，3D 视图不可用", error);
        return;
      }
    }

    // 楼层/亮灯状态变了才重建几何，纯改视角只重摆相机
    const litRoomIds = new Set(
      layer.rooms.filter((room) => this.roomStats(room.areaId).on > 0).map((room) => room.roomId)
    );
    // yaw 也要进 key：近墙（半透明剖切）是按视角判定的，转视角必须重建
    const boundStates = this.boundStates(layer);
    // 绑定实体的状态也要进 key：灯从关到开，3D 里灯罩要变亮、要长出一盏点光源，
    // 不重建几何就只能看见房间地面变色、灯具纹丝不动。
    const entitySig = [...boundStates.values()]
      .map((state) => `${state.entityId}:${state.on ? 1 : 0}:${state.brightness ?? -1}:${state.hex}`)
      .sort()
      .join(",");
    // 立挺只在低角度画（<55°），跨过阈值时 group 必须重建，否则拖俯仰时门窗包边不出现
    const jambMode = this.pitchDeg < 55 ? "jamb" : "flat";
    const layerKey = `${layer.docFloorId}|${layer.rooms.length}|${[...litRoomIds].sort().join(",")}|${this.yawDeg}|${jambMode}|${entitySig}`;
    if (!this.sceneGroup || this.sceneGroup.layerKey !== layerKey) {
      // 只移除上一层的 group 并释放它的几何/材质，灯光与相机保持不动
      if (this.sceneGroup) {
        this.scene3d.scene.remove(this.sceneGroup.group);
        this.sceneGroup.dispose();
      }
      // 房名传给 3D：地面上的 2D 文字搬到 WebGL 里必须走 Sprite，否则看不见房名
      const labels = new Map(
        layer.rooms.map((room) => [room.roomId, room.name || localize(this.hass, "floorplan.unassigned_room" as TranslationKey)])
      );
      const group = mod.buildFloorGroup(layer, palette, litRoomIds, labels, this.yawDeg, boundStates, this.pitchDeg);
      this.scene3d.scene.add(group);
      this.sceneGroup = {
        layerKey,
        group,
        dispose: () => mod.disposeObject3D(group)
      };
    }

    // 灯具点光源：按房间亮灯状态重建，切楼层/开关灯都要跟着变
    const lightKey = `${layerKey}|${layer.rooms
      .map((room) => {
        const stats = this.roomStats(room.areaId);
        return `${room.roomId}:${stats.on}:${Math.round(stats.brightness)}:${stats.colorTempKelvin ?? 0}`;
      })
      .join(",")}`;
    if (this.sceneLightsKey !== lightKey) {
      this.scene3d.lights.clear();
      const info = new Map(
        layer.rooms.map((room) => {
          const stats = this.roomStats(room.areaId);
          return [room.roomId, { on: stats.on, brightness: stats.brightness, colorTempKelvin: stats.colorTempKelvin }];
        })
      );
      this.scene3d.lights.add(mod.buildRoomLights(layer, info));
      this.sceneLightsKey = lightKey;
    }

    const rect = viewport.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    this.scene3d.renderer.setSize(width, height, false);
    mod.positionCamera(this.scene3d.camera, layer, this.yawDeg, this.pitchDeg, width / height);
    this.scene3d.renderer.render(this.scene3d.scene, this.scene3d.camera);
  }

  /**
   * 3D 里点击设备：射线拾取到哪件家具就打开它的控制面板。
   *
   * 拖拽位移超过 4px 视为转视角，不弹面板——否则用户每转一次视角
   * 都会误触出一堆控制面板。
   */
  private pickIn3d(event: MouseEvent): void {
    if (this.orbitMoved > 4) {
      this.orbitMoved = 0;
      return;
    }
    this.orbitMoved = 0;
    if (!this.scene3d || !this.sceneGroup || !this.sceneModule) return;
    const canvas = this.renderRoot.querySelector<HTMLCanvasElement>(".fp-canvas3d");
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const fixtureId = this.sceneModule.pickFixtureAt(
      this.scene3d,
      this.sceneGroup.group,
      event.clientX,
      event.clientY,
      rect
    );
    if (!fixtureId) {
      // 点空白处关闭面板：这是用户预期的"退出编辑"手势
      if (this.panelFixture) {
        this.panelFixture = null;
        this.requestUpdate();
      }
      return;
    }
    this.panelFixture = this.panelFixture === fixtureId ? null : fixtureId;
    this.requestUpdate();
  }

  private disposeScene(): void {
    this.sceneGroup?.dispose();
    this.sceneGroup = null;
    this.scene3d?.lights.clear();
    this.sceneLightsKey = "";
    this.scene3d?.dispose();
    this.scene3d = null;
  }

  // ---------------- 交互 ----------------

  // 交互字段不走 Lit 响应式装饰器（本卡与其它卡一致，全部手动 requestUpdate），
  // 因此每个 setter 都必须显式触发重渲染，否则改了字段界面不动。
  private setViewMode(mode: "2d" | "3d"): void {
    if (mode !== "3d") this.disposeScene();
    this.viewMode = mode;
    if (this.activeFloor >= (this.layers?.length ?? 0)) this.activeFloor = 0;
    this.requestUpdate();
  }

  private setYaw(event: Event): void {
    this.yawDeg = Number((event.target as HTMLInputElement).value);
    saveIsoViewConfig({ yaw: this.yawDeg, pitch: this.pitchDeg });
    if (this.viewMode === "3d") this.draw3d();
    this.requestUpdate();
  }

  private setPitch(event: Event): void {
    this.pitchDeg = Number((event.target as HTMLInputElement).value);
    saveIsoViewConfig({ yaw: this.yawDeg, pitch: this.pitchDeg });
    if (this.viewMode === "3d") this.draw3d();
    this.requestUpdate();
  }

  private applyPreset(preset: IsoViewPreset): void {
    const next = applyViewPreset(preset, this.yawDeg, this.pitchDeg);
    this.yawDeg = next.yaw;
    this.pitchDeg = next.pitch;
    saveIsoViewConfig(next);
    if (this.viewMode === "3d") this.draw3d();
    this.requestUpdate();
  }

  private setFloor(index: number): void {
    this.activeFloor = index;
    if (this.viewMode === "3d") this.disposeScene();
    this.requestUpdate();
  }

  private toggleControls(): void {
    this.showControls = !this.showControls;
    this.requestUpdate();
  }

  // ---------------- 卡壳 ----------------

  private renderLegend(): TemplateResult {
    return html`<div class="fp-legend">
      <span><i class="on"></i>${localize(this.hass, "floorplan.legend_on" as TranslationKey)}</span>
      <span><i></i>${localize(this.hass, "floorplan.legend_off" as TranslationKey)}</span>
    </div>`;
  }

  /** 楼层切换：2D/3D 共用，单层时不出现在工具条上。 */
  private renderFloorChips(layers: FloorplanGeometryLayer[]): Renderable {
    if (layers.length <= 1) return nothing;
    const index = Math.min(this.activeFloor, layers.length - 1);
    return html`<div class="fp-floors" role="tablist" aria-label=${localize(this.hass, "floorplan.floor_label" as TranslationKey)}>
      ${layers.map(
        (layer, i) => html`<button
          class="fp-chip ${i === index ? "on" : ""}"
          role="tab"
          aria-selected=${i === index ? "true" : "false"}
          @click=${() => this.setFloor(i)}
        >${layer.haFloorName || layer.docFloorId}</button>`
      )}
    </div>`;
  }

  private renderToolbar(layers: FloorplanGeometryLayer[]): TemplateResult {
    return html`<div class="fp-toolbar">
      <div class="fp-seg" role="group" aria-label=${localize(this.hass, "floorplan.title" as TranslationKey)}>
        <button
          class=${this.viewMode === "2d" ? "on" : ""}
          aria-pressed=${this.viewMode === "2d" ? "true" : "false"}
          @click=${() => this.setViewMode("2d")}
        >${localize(this.hass, "floorplan.view_2d" as TranslationKey)}</button>
        <button
          class=${this.viewMode === "3d" ? "on" : ""}
          aria-pressed=${this.viewMode === "3d" ? "true" : "false"}
          @click=${() => this.setViewMode("3d")}
        >${localize(this.hass, "floorplan.view_3d" as TranslationKey)}</button>
      </div>
      ${this.renderFloorChips(layers)}
      <div class="fp-spacer"></div>
      ${this.viewMode === "3d"
        ? html`<button
            class="fp-toggle"
            aria-expanded=${this.showControls ? "true" : "false"}
            @click=${() => this.toggleControls()}
          >${localize(this.hass, "floorplan.view_control" as TranslationKey)}</button>`
        : nothing}
    </div>`;
  }

  private renderViewbar(): Renderable {
    if (this.viewMode !== "3d" || !this.showControls) return nothing;
    return html`<div class="fp-viewbar">
      <label class="fp-slider">
        <span>${localize(this.hass, "floorplan.iso_view" as TranslationKey)}</span>
        <input
          type="range"
          min="0"
          max="359"
          step="1"
          .value=${String(this.yawDeg)}
          aria-label=${localize(this.hass, "floorplan.iso_view" as TranslationKey)}
          @input=${(event: Event) => this.setYaw(event)}
        />
        <output>${Math.round(this.yawDeg)}°</output>
      </label>
      <label class="fp-slider">
        <span>${localize(this.hass, "floorplan.iso_pitch" as TranslationKey)}</span>
        <input
          type="range"
          min="${ISO_PRESET.minPitch}"
          max="${ISO_PRESET.maxPitch}"
          step="1"
          .value=${String(this.pitchDeg)}
          aria-label=${localize(this.hass, "floorplan.iso_pitch" as TranslationKey)}
          @input=${(event: Event) => this.setPitch(event)}
        />
        <output>${Math.round(this.pitchDeg)}°</output>
      </label>
      <div class="fp-presets">
        <button class="fp-chip" @click=${() => this.applyPreset("iso")}
          >${localize(this.hass, "floorplan.preset_iso" as TranslationKey)}</button>
        <button class="fp-chip" @click=${() => this.applyPreset("top")}
          >${localize(this.hass, "floorplan.preset_top" as TranslationKey)}</button>
        <button class="fp-chip" @click=${() => this.applyPreset("elevation")}
          >${localize(this.hass, "floorplan.preset_elevation" as TranslationKey)}</button>
      </div>
    </div>`;
  }

  private renderFoot(layer: FloorplanGeometryLayer): TemplateResult {
    // 户外区域（阳台/露台）不计入"房间"，单独报数：两室一厅的"2 个房间"不该把阳台算进去
    const outdoor = layer.rooms.filter((room) => room.outdoor).length;
    const rooms = layer.rooms.length - outdoor;
    const lights = layer.rooms.reduce(
      (sum, room) => {
        const stats = this.roomStats(room.areaId);
        return { on: sum.on + stats.on, total: sum.total + stats.total };
      },
      { on: 0, total: 0 }
    );
    return html`<div class="fp-foot">
      <span
        >${rooms > 0 ? localize(this.hass, "floorplan.rooms_count" as TranslationKey, { count: rooms }) : ""}${
          outdoor > 0
            ? `${rooms > 0 ? " · " : ""}${localize(this.hass, "floorplan.outdoor_count" as TranslationKey, { count: outdoor })}`
            : ""
        }${
          lights.total > 0
            ? ` · ${localize(this.hass, "floorplan.lights_on_summary" as TranslationKey, {
                on: lights.on,
                total: lights.total
              })}`
            : ""
        }</span
      >
      <span>${layer.haFloorName || layer.docFloorId}</span>
    </div>`;
  }

  override render(): Renderable {
    const layers = this.layers?.filter((layer) => layer.rooms.length > 0) ?? [];
    // 无户型文档时降级为 L1 灯光平面卡（按区域分组的清单），避免整块视图空白
    if (layers.length === 0) {
      return html`<yeelight-dashboard-floorplan-card .hass=${this.hass}></yeelight-dashboard-floorplan-card>`;
    }
    const index = Math.min(this.activeFloor, layers.length - 1);
    const layer = layers[index];
    const glowId = `fp-glow-${this.uid}`;
    return html`<ha-card>
      <div class="card floorplan-geometry">
        <div class="fp-head">
          <div class="fp-titles">
            <div class="fp-title">${localize(this.hass, "floorplan.title" as TranslationKey)}</div>
            <div class="fp-subtitle">${localize(this.hass, "floorplan.hint" as TranslationKey)}</div>
          </div>
          ${this.renderLegend()}
        </div>
        ${this.renderToolbar(layers)}
        ${this.renderViewbar()}
        <div class="fp-viewport ${this.viewMode === "3d" ? "is-3d" : ""}">
          ${this.viewMode === "3d" ? this.render3d() : this.render2d(layer, glowId)}
          ${this.renderPanel(layer)}
        </div>
        ${this.renderFoot(layer)}
      </div>
    </ha-card>`;
  }
}

customElements.define(FLOORPLAN_GEOMETRY_TAG, FloorplanGeometryCard);
declare global {
  interface HTMLElementTagNameMap {
    [FLOORPLAN_GEOMETRY_TAG]: FloorplanGeometryCard;
  }
}
