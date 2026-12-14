import { LitElement, html, nothing, svg, type TemplateResult } from "lit";
import { createRef, ref, type Ref } from "lit/directives/ref.js";

import { areaNativePath, fireMoreInfo, navigateToNativePath } from "../../../domain/actions";
import { brightnessOf } from "./lights-card";
import { floorplanCardStyles } from "../styles/floorplan";
import { localize, relativeTime, stateText, type TranslationKey } from "../../../shared/i18n/index";
import { StrategyConfigWriter } from "../../../shared/lovelace/strategy-config";
import {
  DEFAULT_PITCH_DEG,
  ISO_PRESET,
  applyViewPreset,
  matchedViewPreset,
  loadIsoViewConfig,
  loadNearWallsPref,
  saveIsoViewConfig,
  saveNearWallsPref,
  type IsoViewPreset
} from "../../../domain/floorplan/projection";
import {
  type FloorplanDocument,
  type FloorplanDoorFixture,
  type FloorplanFurnitureFixture,
  type FloorplanGeometryLayer,
  type FloorplanRoomGeometry,
  type FloorplanWindowFixture
} from "../../../domain/floorplan/types";
import { appearanceSignature } from "../../../domain/floorplan/appearance";
import { parseFloorplanDocument } from "../../../domain/floorplan/parse";
import { buildFloorplanGeometry } from "../../../domain/floorplan/layer";
import { buildRegistryIndex, entityName, isAvailable, loadRegistry, type RegistryIndex } from "../../../domain/home/registry";
import { loadFloorplanDocument, resetFloorplanDocumentCache } from "../../../domain/floorplan/loader";
import { resolveBoundEntity, type BoundEntityState, type HassLike } from "../../../domain/floorplan/entities";
import {
  computeLayerViewBox,
  doorSwingPath,
  edgeSegmentAt,
  layerExtent,
  pointInPolygon,
  roomEntityIds as collectRoomEntityIds
} from "../../../domain/floorplan/geometry";
import { isInteractiveFixture, renderFloorplan2d, type PickTarget, type ScreenPoint } from "./plan-2d";
import { roomCenter } from "./plan-2d-common";
import { furnitureCategory } from "../../../domain/floorplan/catalog";
import { describeControls, isDirectActionDomain, type ServiceCallSpec } from "../../../domain/floorplan/controls";
import {
  applyLocalControl,
  describeFixtureControls,
  fixtureQuickAction,
  LOCAL_CONTROL_POSITION,
  localCallValue,
  localFixtureState,
  mergeLocalFixtureStates,
  mergeLocalOpeningStates,
  openingQuickAction,
  type FixtureQuickAction,
  type LocalFixtureState,
} from "../../../domain/floorplan/fixture-state";
import {
  renderDeviceSheet,
  renderFixturePopover,
  renderNoticePopover,
  renderRoomPopover,
  controlErrorText,
  runControlCall,
  type RoomPopoverRow
} from "./device-sheet";
import {
  lockPopover,
  placePopover,
  type PopoverAnchor,
  type PopoverPlacement,
  type PopoverPoint,
  type PopoverRect
} from "./popover";
import {
  EMPTY_WIDGET_DATA,
  renderWidgetDrawer,
  type CameraStatus,
  type WidgetData,
  type WidgetTab
} from "./widget-drawer";
import {
  fetchEnergyToday,
  fetchRecentEvents,
  fetchWeatherForecast,
  listCameras,
  listEnergySensors,
  listPlayingMedia,
  pickWeatherEntity,
  readWeatherNow
} from "../../../domain/floorplan/widgets";
import {
  defaultFloorplanWidgets,
  normalizeFloorplanWidgets,
  type FloorplanWidget
} from "../../../domain/floorplan/widgets-model";
import { canWriteDashboardConfig } from "../../../domain/floorplan/dashboard-access";
import { FloorplanWidgetLayer } from "./placed-widget-layer";
import {
  ENVIRONMENT_BACKDROPS,
  ENVIRONMENT_LIMITS,
  ENVIRONMENT_TIME_PRESETS,
  environmentInputFor,
  formatEnvironmentClock,
  manualEnvironmentAtTime,
  manualEnvironmentConfig,
  normalizeEnvironmentConfig,
  OUTDOOR_DEFAULT,
  OUTDOOR_SETTINGS,
  readEnvironmentInput,
  type EnvironmentBackdrop,
  type EnvironmentInput,
  type EnvironmentMode,
  type EnvironmentWeather,
  type EnvironmentTimePreset,
  type OutdoorSetting,
  type FloorplanEnvironmentConfig,
  type ManualEnvironmentValues
} from "../../../domain/floorplan/environment-config";
import { environmentDraftFromPreset, resolveEnvironment } from "./environment-light";
import { claimHandover, takeHandover } from "../../../shared/view-handover";
import type { Renderable } from "./types";
import {
  DEFAULT_VIEW,
  DRAG_SLOP_PX,
  accumulateWheel,
  clampPan3d,
  clampZoom3d,
  fitView,
  panBy,
  pinchZoomFactor,
  wheelZoomFactor,
  zoomAt,
  zoomCentered,
  zoomPercent,
  type CanvasView,
  type PixelSize,
  type WheelAccumulator
} from "../editor/view";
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

/** 户型编辑器页面（HA 侧边栏面板）。 */
const EDITOR_PATH = "/lucore-floorplan-editor";

/** 3D 徽标之间留的缝（px）。 */
const MARK_GAP = 4;
/** 缩放提示只给没用过的人看一次。 */
const ZOOM_HINT_KEY = "lucore.floorplan.zoom-hint.v1";

/** 提示条自动消失时间。 */
const TIP_TTL_MS = 8000;

/** 挂件抽屉退场动画时长（与 geometry-widget.styles 的 fp-widgets-out 对齐），定时器兜底摘节点。 */
const WIDGET_CLOSE_MS = 180;

/** 适配视图在房间外框之外再让出的边距（米）：把画在房间外的尺寸标注完整包进画面。 */
const FIT_MARGIN_M = 0.3;

/** 每张卡实例一个唯一后缀，避免同页多卡复用同一个渐变 id 造成串色。 */
let glowSeq = 0;

type Picked =
  | { kind: "furniture"; item: FloorplanFurnitureFixture }
  | { kind: "door"; item: FloorplanDoorFixture }
  | { kind: "window"; item: FloorplanWindowFixture };

/** 画布底部的提示条：一句话 + 一个可选的动作。只给"没有选中对象"的瞬时反馈（服务调用失败等）。 */
type Tip = { text: string; action: { label: string; run: () => void } | null };

/** 房间引用：从房间清单点进某台设备后，返回时还认得是哪间房。 */
type RoomRef = { areaId: string | null; roomId: string | null; name: string };

/**
 * 当前选中的对象。同一时刻只开一个浮层：
 * - device：某台设备的快捷操作（fixtureId 是它在图上的家具 / 门窗 id，图上没有的实体为 null）；
 * - fixture：没绑定实体的物件（家具 / 门 / 窗）的本地快捷浮层——操作只落在内存里，刷新即清；
 * - room：某间房的设备清单；
 * - notice：一句提示 + 一个动作（没绑定 / 没关联区域 / 实体已失效）。
 */
type Selection =
  | { kind: "device"; entityId: string; fixtureId: string | null; from: RoomRef | null }
  | { kind: "fixture"; fixtureId: string; action: FixtureQuickAction }
  | { kind: "room"; room: RoomRef }
  | { kind: "notice"; text: string; action: { label: string; run: () => void } | null };

/**
 * 浮层的锚点来源——决定视图平移 / 缩放 / 切换 2D↔3D 之后浮层贴回哪里。
 * fixture：跟着图上那件东西走；plan：跟着户型里的一个地面点走（点房间时的落点）。
 */
type AnchorSpec = { kind: "fixture"; fixtureId: string } | { kind: "plan"; mx: number; my: number };

type SheetRow = {
  entityId: string;
  name: string;
  state: string;
  unit: string;
  available: boolean;
  on: boolean;
  /** 灯的亮度（0–255）；不是灯或没有亮度为 null */
  brightness: number | null;
};

/** 行首状态圆能直接开关的域。其余域的圆只表示状态。 */
const ROW_TOGGLE_DOMAINS = new Set(["light", "switch", "fan", "input_boolean", "humidifier", "remote", "media_player"]);

/** 房间清单每行状态圆里的图标：按域给，不依赖设备在图上的家具类型。 */
function rowIcon(domain: string, on: boolean): string {
  switch (domain) {
    case "light":
      return on ? "mdi:lightbulb-on" : "mdi:lightbulb-outline";
    case "switch":
      return on ? "mdi:toggle-switch" : "mdi:toggle-switch-off";
    case "fan":
      return on ? "mdi:fan" : "mdi:fan-off";
    case "cover":
      return on ? "mdi:window-shutter-open" : "mdi:window-shutter";
    case "climate":
      return "mdi:thermostat";
    case "lock":
      return on ? "mdi:door-open" : "mdi:door-closed-lock";
    case "scene":
      return "mdi:palette-swatch-variant";
    case "script":
      return "mdi:script-text-outline";
    case "automation":
      return "mdi:robot-outline";
    case "sensor":
      return "mdi:eye-outline";
    case "binary_sensor":
      return "mdi:motion-sensor";
    case "camera":
      return "mdi:cctv";
    case "vacuum":
      return "mdi:robot-vacuum";
    case "media_player":
      return "mdi:speaker";
    default:
      return "mdi:circle-outline";
  }
}

/** 房间清单里的排序：能控制的在前，只读的传感器在后。 */
const SHEET_DOMAIN_RANK: Record<string, number> = {
  light: 0,
  switch: 1,
  fan: 1,
  cover: 1,
  climate: 1,
  lock: 1,
  scene: 2,
  script: 2,
  automation: 2,
  sensor: 3,
  binary_sensor: 3
};

const closeIcon = svg`<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
  <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"></path>
</svg>`;

/**
 * 把视口中心限制在户型范围内：拖到头就停，户型不会被整个拖出画面。
 * 缩放为 100% 时没有余量，等于拖不动——整层本来就在画面里。
 */
function keepInView(view: CanvasView, fit: CanvasView): CanvasView {
  if (view.w >= fit.w) return fit;
  const slackX = (fit.w - view.w) / 2;
  const slackY = (fit.h - view.h) / 2;
  const cx = fit.x + fit.w / 2;
  const cy = fit.y + fit.h / 2;
  const px = Math.min(Math.max(view.x + view.w / 2, cx - slackX), cx + slackX);
  const py = Math.min(Math.max(view.y + view.h / 2, cy - slackY), cy + slackY);
  return { x: px - view.w / 2, y: py - view.h / 2, w: view.w, h: view.h };
}

/** 滑杆草稿的保质期：过了这个时间还没新输入，就让位给实体上报的真实值。 */
const DRAFT_TTL_MS = 1200;

/** 「+/−」按钮一步放大的倍率：1.5 倍一步太粗（100% 直接跳到 150%），平面与立体共用。 */
const ZOOM_BUTTON_STEP = 1.25;

function zoomHintSeen(): boolean {
  try {
    return window.localStorage.getItem(ZOOM_HINT_KEY) !== null;
  } catch {
    return true;
  }
}

export function buildFloorplanGeometryCard(
  widgets?: FloorplanWidget[],
  environment?: FloorplanEnvironmentConfig
): LovelaceCardConfig {
  const environmentConfig = normalizeEnvironmentConfig(environment);
  return {
    type: `custom:${FLOORPLAN_GEOMETRY_TAG}`,
    view_layout: { key: "floorplan.core" },
    ...(widgets ? { widgets } : {}),
    // 跟随 HA 且户外环境是默认值时不带 environment：卡配置里没有这一项就等于跟随 HA + 草坪庭院
    ...(environmentConfig.mode === "manual" || environmentConfig.outdoor ? { environment: environmentConfig } : {}),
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

  /** 配方从 dashboard strategy 配置转交的挂件：undefined = 用户没配置过，按默认集渲染。 */
  private configWidgets: FloorplanWidget[] | undefined;

  /** 已落盘的自然光设置（strategy.floorplan_environment → 卡配置 environment）；默认跟随 HA。 */
  private configEnvironment: FloorplanEnvironmentConfig = { mode: "ha" };
  /**
   * 「环境」面板里的草稿：拖滑杆只改它并实时预览，点「保存」或收起面板时才落盘
   * （落盘会触发 lovelace_updated 重建整张卡，拖一下存一下面板会被踢掉）。
   */
  private draftEnvironment: FloorplanEnvironmentConfig = { mode: "ha" };
  /** 环境面板展开态：与视角控制一样默认收起 */
  private showEnvironment = false;
  /** 非 Lucore 标准 HA 未注册 /lucore-floorplan-editor 面板时，弹出配置引导而非跳转 404 */
  private editorGuideOpen = false;
  private editorGuideCopied = false;

  private hasEditorPanel(): boolean {
    const panels = this.hass?.panels;
    // 未提供 panels（如旧版环境或单测）默认保持原跳转行为
    if (!panels) return true;
    return Boolean(panels["lucore-floorplan-editor"]);
  }

  private openEditor(): void {
    if (this.hasEditorPanel()) {
      navigateToNativePath(EDITOR_PATH);
      return;
    }
    this.editorGuideOpen = true;
    this.editorGuideCopied = false;
    this.requestUpdate();
  }

  private editorPanelYaml(): string {
    return [
      "panel_custom:",
      "  - name: lucore-floorplan-editor",
      `    sidebar_title: ${localize(this.hass, "floorplan.editor_entry")}`,
      "    sidebar_icon: mdi:floor-plan",
      "    url_path: lucore-floorplan-editor",
      "    module_url: /hacsfiles/ha_yeelight_dashboard/ha_yeelight_floorplan_editor.js",
      "    require_admin: true",
    ].join("\n");
  }

  private async copyEditorPanelYaml(): Promise<void> {
    try {
      await navigator.clipboard?.writeText(this.editorPanelYaml());
      this.editorGuideCopied = true;
      this.requestUpdate();
    } catch {
      this.editorGuideCopied = false;
    }
  }

  private renderEditorGuide(): Renderable {
    if (!this.editorGuideOpen) return nothing;
    const yaml = this.editorPanelYaml();
    return html`<div
      class="fp-pop"
      data-side="none"
      role="dialog"
      aria-label=${localize(this.hass, "floorplan.editor_guide_aria")}
      style="position:absolute;inset:auto 16px 16px auto;max-width:440px;z-index:30;padding:16px;border-radius:14px;background:var(--card-background-color,#1e1e1e);border:1px solid var(--divider-color,rgba(255,255,255,.12));box-shadow:0 12px 32px rgba(0,0,0,.35);"
    >
      <div style="font-weight:600;font-size:15px;margin-bottom:8px;">${localize(this.hass, "floorplan.editor_guide_title")}</div>
      <div style="font-size:13px;opacity:.85;line-height:1.5;margin-bottom:10px;">
        ${localize(this.hass, "floorplan.editor_guide_body")}
      </div>
      <pre style="margin:0 0 12px;padding:10px;border-radius:8px;background:rgba(0,0,0,.28);font-size:12px;overflow:auto;user-select:all;">${yaml}</pre>
      <div style="display:flex;gap:8px;justify-content:flex-end;">
        <button type="button" class="fp-btn" @click=${() => void this.copyEditorPanelYaml()}>
          ${localize(this.hass, this.editorGuideCopied ? "floorplan.editor_guide_copied" : "floorplan.editor_guide_copy")}
        </button>
        <button
          type="button"
          class="fp-btn"
          @click=${() => {
            this.editorGuideOpen = false;
            this.requestUpdate();
          }}
        >
          ${localize(this.hass, "floorplan.close")}
        </button>
      </div>
    </div>`;
  }
  /** 配置落盘串行队列：看板挂件与环境设置同时保存时，后一次要读到前一次写完的配置 */
  private strategyWriter = new StrategyConfigWriter(() => this.hass, () => this.touchView?.());
  /** 视图交接（见 view-handover.ts）：是否已登记为在屏卡片；续期函数，未登记时为 null */
  private viewClaimed = false;
  private touchView: (() => void) | null = null;

  /** HA 的 createCardElement 要求每张 custom 卡实现 setConfig（真机验证发现缺失导致 Configuration error）。 */
  setConfig(config: LovelaceCardConfig): void {
    // 状态全部来自 HA Registry 与 /local/floorplan.json；卡片配置只带看板挂件与自然光设置。
    this.configWidgets = normalizeFloorplanWidgets(config.widgets);
    this.configEnvironment = normalizeEnvironmentConfig(config.environment);
    this.draftEnvironment = this.configEnvironment;
  }

  /** 用户拖动 / 增删之后的挂件集；null = 还没动过，用配方带来的或默认集。 */
  private boardWidgets: FloorplanWidget[] | null = null;

  private widgets(): FloorplanWidget[] {
    return this.boardWidgets ?? this.configWidgets ?? defaultFloorplanWidgets();
  }

  /** 挂件层的挂载点与实例：模板里只出一个容器，挂件层元素在这里命令式创建并喂属性。 */
  private boardRef = createRef<HTMLDivElement>();
  private boardEl: FloorplanWidgetLayer | null = null;
  /** 看板编辑态：由挂件层派发 board-edit 切换，宿主只保管这个布尔值。 */
  private boardEdit = false;
  /** 挂件数据上次拉取时间：超过 10 分钟借任意一次 hass 更新在后台重拉。 */
  private boardLoadedAt = 0;
  /** 编辑态里改过挂件、还没落盘。 */
  private boardDirty = false;
  private yawDeg = loadIsoViewConfig()?.yaw ?? 30;
  private pitchDeg = loadIsoViewConfig()?.pitch ?? DEFAULT_PITCH_DEG;
  /** 3D 视角控件默认收起：户型图本身要占满画布，控件按需展开 */
  private showControls = false;
  /** 「面向我的墙变矮」：默认关；开着时正对相机的墙降成矮墙（见 applyWallView） */
  private lowerNearWalls = loadNearWallsPref();
  /** 本实例唯一后缀（渐变 id 用） */
  private readonly uid = `${(glowSeq += 1)}`;
  /** 3D 模式当前楼层索引 */
  private activeFloor = 0;
  private index: RegistryIndex | null = null;
  private started = false;
  /** 退订 lucore_floorplan_saved 事件（编辑器保存户型后立刻重拉，不等 30s 缓存） */
  private unsubFloorplanSaved: (() => void) | null = null;
  /** 画布实际尺寸（px）。viewBox 是米制，字号/线宽/手势换算都要靠它。 */
  private renderSize: PixelSize = { w: 0, h: 0 };
  private resizeObserver?: ResizeObserver;
  /** 已写进卡壳的高度上限（px），没写过为 0。 */
  private cardMaxHeight = 0;
  /** 宽卡是否把高度钉在封顶值上（见 syncCardMaxHeight） */
  private cardFillHeight = false;
  /** WebGL 场景：只在 3D 模式下存在，切回 2D 或卸载时释放 */
  private scene3d: Scene3dContext | null = null;
  /** scene-3d 模块缓存（动态 import，首次切 3D 才下载） */
  private sceneModule: typeof import("./scene-3d") | null = null;
  /** 场景模块加载中标记，避免滑杆连拖时并发重复 import */
  private sceneLoading = false;
  /** 灯组签名：灯状态没变就不重建点光源 */
  private sceneLightsKey = "";
  /** 自然光上次生效的指纹（太阳 / 天气 / 小时）：变了才重新布光。 */
  private sceneEnvKey = "";
  private sceneGroup: { layerKey: string; group: import("three").Group; dispose: () => void } | null = null;

  // ---------------- 2D 视口（与编辑器同一套 viewBox 语义） ----------------
  /** null = 适配视图。缩放/平移只改这个数，重绘即可。 */
  private view2d: CanvasView | null = null;
  private wheelPending: WheelAccumulator = null;
  private wheelFrame = 0;
  private renderFrame = 0;
  private pointers = new Map<number, { x: number; y: number }>();
  private pan2d: { x: number; y: number; view: CanvasView } | null = null;
  private panning2d = false;
  private pinch2d: { dist: number; cx: number; cy: number; view: CanvasView } | null = null;
  /** 拖动/捏合之后紧跟的那次点击不算点选（px 位移已经超了，浏览器仍会派发 click） */
  private suppressClickUntil = 0;

  // ---------------- 3D 视口 ----------------
  /** 1 = 整层刚好装进画面 */
  private zoom3d = 1;
  /** 内容被拖动的距离，占画面宽/高的比例 */
  private pan3d = { x: 0, y: 0 };
  private pointers3d = new Map<number, { x: number; y: number }>();
  /** 左键拖动：旋转 */
  private orbit: { x: number; y: number; yaw: number; pitch: number } | null = null;
  /** 中键 / Shift + 拖动 / 空格 + 拖动：平移（右键只开菜单） */
  private pan3dDrag: { x: number; y: number } | null = null;
  private pinch3d: { dist: number; zoom: number } | null = null;
  /** 本次拖拽累计位移（px），用于区分"转视角"和"点设备" */
  private orbitMoved = 0;
  /** 3D 里每件可拾取对象的世界坐标锚点，几何重建时刷新；徽标靠它贴在模型正上方。 */
  private sceneAnchors: Map<string, import("three").Vector3> | null = null;
  /** 3D 状态徽标在画布内的命中框（px）：点击先查它，再走射线。 */
  private markHits: Array<{ fixtureId: string; x: number; y: number; w: number; h: number }> = [];
  /** 滚轮缩放按帧合并：触控板一秒能来上百个事件，逐个重画 WebGL 会卡 */
  private wheel3d = { factor: 1, x: 0, y: 0, frame: 0 };
  /** 悬停 / 选中高亮框（scene-3d 的 createFixtureHighlight）：场景级的两个对象，不随楼层组重建，销毁场景时释放 */
  private highlightHover: import("three").Group | null = null;
  private highlightSelected: import("three").Group | null = null;
  /** 鼠标正悬着的设备 id；null = 没悬在设备上。不走响应式：徽标的 is-hover 由 setHover3d 直接切 class */
  private hoverFixtureId: string | null = null;
  /** 悬停拾取按帧合并：pointermove 一秒上百个事件，射线求交每帧只做一次 */
  private hoverPick: { x: number; y: number; frame: number } | null = null;

  // ---------------- 选中浮层 ----------------
  private selection: Selection | null = null;
  private popRef: Ref<HTMLElement> = createRef();
  /** 打开浮层前的焦点，关闭时还回去（键盘用户不该被丢回页面顶部） */
  private sheetReturnFocus: HTMLElement | null = null;
  /** 浮层刚打开、还没把焦点移进去的那一帧（只认这一帧，之后不抢焦点） */
  private popFocusPending = false;
  /** 右键菜单开着的落点（视口内 px）；null = 没开。 */
  private menuAt: PopoverPoint | null = null;
  private menuRef: Ref<HTMLElement> = createRef();
  private menuFocusPending = false;
  private menuReturnFocus: HTMLElement | null = null;
  /** 按住空格：立体视图里拖动 = 平移。右键留给菜单之后，键盘上要留一个平移的入口。 */
  private spaceHeld = false;
  /** 锚点来源：视图平移 / 缩放 / 切换后浮层贴回哪里 */
  private anchorSpec: AnchorSpec | null = null;
  /** 首次摆放时的指针落点（视口内 px）：箭头指向它。之后重新贴靠改用物件中心。 */
  private anchorPoint: PopoverPoint | null = null;
  /** 非 null = 浮层钉在这个位置（房间清单 → 设备控制逐级进入时内容原地替换，不跳位） */
  private popLock: { left: number; top: number } | null = null;
  /** 上一次摆好的左上角（px）：逐级进入时拿它当锁 */
  private popPlaced: { left: number; top: number } | null = null;
  /** 拖动中的滑杆草稿：controlId → 数值。松手才发请求，拖动时界面先跟上。 */
  private deviceDrafts: Record<string, number> = {};
  private readonly draftTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** 上一次服务调用的失败原因；成功即清空 */
  private deviceError: string | null = null;
  /**
   * 未绑定物件的本地快捷状态（物件 id → 开合 / 开关 / 亮度）。
   * 只在内存里：刷新页面即恢复默认，不写回户型文档；切 2D↔3D 保留。
   * 渲染时不另起分支——并进 furnitureStates / boundStates 那张表，2D / 3D 照常读。
   */
  private localFixtureStates: Record<string, LocalFixtureState> = {};
  /** 场景连续动画（扇叶 / 天气）的 rAF 句柄与限帧定时器；null / 0 = 没在跑 */
  private spinFrame: number | null = null;
  private spinTimer = 0;
  /** 3D 画布在不在视口里：滚出去就停掉天气动画 */
  private sceneOnscreen = true;
  private sceneObserver: IntersectionObserver | null = null;
  /** 系统要求减少动效（prefers-reduced-motion）：天气粒子静止但仍然画 */
  private reduceMotion = false;
  private motionQuery: MediaQueryList | null = null;
  private onMotionChange: (() => void) | null = null;
  // ---------------- 家庭看板（挂件抽屉） ----------------
  /** 抽屉是否打开；打开时默认停在天气页 */
  private widgetOpen = false;
  private widgetTab: WidgetTab = "weather";
  private widgetData: WidgetData = EMPTY_WIDGET_DATA;
  private widgetLoading = false;
  private widgetError: string | null = null;
  /** 摄像头快照的破缓存戳：点「刷新」时换一个，否则浏览器给的是旧画面 */
  private widgetCameraStamp = 0;
  /** 抽屉刚打开、还没把焦点移进去的那一帧 */
  private widgetFocusPending = false;
  private widgetRef: Ref<HTMLElement> = createRef();
  /** 并发保护：连点刷新 / 切页时只认最后一次请求的结果 */
  private widgetRequest = 0;
  /** 每路摄像头快照的加载状态；换破缓存戳时清空，由抽屉里的 img load / error 回报 */
  private widgetCameraStatus: Record<string, CameraStatus> = {};
  /** 抽屉退场：先标 closing 播完动画再把节点摘掉，定时器兜底（reduced-motion 下 animationend 不会来） */
  private widgetClosing = false;
  private widgetCloseTimer = 0;
  /** 页签 / 面板的 id 前缀：一页多张户型图卡时 aria-controls 不能指向别家的面板 */
  private readonly widgetDomId = `fp-widgets-${(FloorplanGeometryCard.instances += 1)}`;

  // ---------------- 2D ↔ 3D 映射 ----------------
  /** 上一次淡入的舞台（视图:楼层）；变了就给舞台补一层过渡 */
  private drawnStageKey: string | null = null;

  private static instances = 0;

  private tip: Tip | null = null;
  private tipTimer = 0;
  private showZoomHint = !zoomHintSeen();
  private coarsePointer: boolean | null = null;

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("resize", this.onWindowResize);
    window.addEventListener("keydown", this.onSpaceDown);
    window.addEventListener("keyup", this.onSpaceUp);
    window.addEventListener("blur", this.onSpaceRelease);
    if (typeof window.matchMedia === "function") {
      this.motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
      this.reduceMotion = this.motionQuery.matches;
      this.onMotionChange = () => {
        this.reduceMotion = this.motionQuery?.matches ?? false;
        this.scene3d?.setMotionEnabled?.(!this.reduceMotion);
        this.syncSceneAnimation();
      };
      this.motionQuery.addEventListener("change", this.onMotionChange);
    }
    if (typeof ResizeObserver === "undefined") return;
    this.resizeObserver = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (!box) return;
      // 变化不足 1px 不重渲染，避免观测→渲染→再观测的自激循环
      if (this.applyMeasuredSize(box.width, box.height)) this.requestUpdate();
    });
  }

  override disconnectedCallback(): void {
    this.unsubFloorplanSaved?.();
    this.unsubFloorplanSaved = null;
    this.subscribing = false;
    this.listening = false;
    window.removeEventListener("resize", this.onWindowResize);
    window.removeEventListener("keydown", this.onSpaceDown);
    window.removeEventListener("keyup", this.onSpaceUp);
    window.removeEventListener("blur", this.onSpaceRelease);
    this.spaceHeld = false;
    if (this.onVisible) {
      document.removeEventListener("visibilitychange", this.onVisible);
      this.onVisible = null;
    }
    if (this.motionQuery && this.onMotionChange) this.motionQuery.removeEventListener("change", this.onMotionChange);
    this.motionQuery = null;
    this.onMotionChange = null;
    if (this.staleTimer) {
      window.clearInterval(this.staleTimer);
      this.staleTimer = null;
    }
    if (this.tipTimer) {
      window.clearTimeout(this.tipTimer);
      this.tipTimer = 0;
    }
    if (this.widgetCloseTimer) {
      window.clearTimeout(this.widgetCloseTimer);
      this.widgetCloseTimer = 0;
    }
    if (this.spinTimer !== 0) {
      window.clearTimeout(this.spinTimer);
      this.spinTimer = 0;
    }
    for (const timer of this.draftTimers.values()) clearTimeout(timer);
    this.draftTimers.clear();
    if (this.wheelFrame) cancelAnimationFrame(this.wheelFrame);
    if (this.wheel3d.frame) cancelAnimationFrame(this.wheel3d.frame);
    if (this.renderFrame) cancelAnimationFrame(this.renderFrame);
    this.wheelFrame = 0;
    this.wheel3d.frame = 0;
    this.renderFrame = 0;
    this.resizeObserver?.disconnect();
    this.resizeObserver = undefined;
    this.disposeScene();
    super.disconnectedCallback();
  }

  /** 记下画布尺寸；变化不足 1px 视为没变（返回 false）。 */
  private applyMeasuredSize(width: number, height: number): boolean {
    const w = Math.round(width);
    const h = Math.max(0, Math.round(height));
    // 高度允许为 0：首帧的空舞台只有宽度，svg 出来之后才有高度可量
    if (w <= 0) return false;
    if (Math.abs(w - this.renderSize.w) < 1 && Math.abs(h - this.renderSize.h) < 1) return false;
    this.renderSize = { w, h };
    return true;
  }

  private readonly onWindowResize = (): void => {
    this.syncCardMaxHeight();
  };

  /**
   * 给卡壳一个"刚好一屏"的高度上限。
   *
   * 上游（hui-view-container 等）整条链都是内容撑高，没有任何一层给定高度，
   * SVG 又按 viewBox 的固有比例撑开，结果桌面端卡片高到 1100px、页脚被顶出屏幕。
   * 这里按卡壳在页面上的实际起点算"到窗口底部还剩多少"，写进 --fp-card-max-h。
   * 用页面坐标而不是视口坐标：后者随滚动变化，会在滚动时反复改高度、页面发抖。
   */
  private syncCardMaxHeight(): void {
    const card = this.renderRoot.querySelector<HTMLElement>(".card");
    if (!card) return;
    const pageTop = card.getBoundingClientRect().top + window.scrollY;
    // 卡壳起点在首屏之外（上面还有别的卡）时，按 HA 顶栏高度留白即可
    const offset = pageTop < window.innerHeight ? pageTop : 64;
    const maxH = Math.round(Math.max(240, window.innerHeight - offset - 8));
    // 宽卡直接吃满可用高度：图纸按 meet 缩放，开合房间清单时卡片高度不变，页面不跳。
    // 窄卡按内容高度，否则 390px 宽的手机上图纸只占中间一条，上下全是空的。
    const fill = card.getBoundingClientRect().width >= 760;
    if (maxH === this.cardMaxHeight && fill === this.cardFillHeight) return;
    this.cardMaxHeight = maxH;
    this.cardFillHeight = fill;
    card.style.setProperty("--fp-card-max-h", `${maxH}px`);
    card.style.height = fill ? `${maxH}px` : "";
  }

  /** 每次重渲染都给视图交接记录续期，在屏期间它一直在时限内。 */
  override requestUpdate(name?: PropertyKey, oldValue?: unknown): void {
    super.requestUpdate(name, oldValue);
    this.touchView?.();
  }

  /** 接上一张卡（保存配置后被 HA 重建前的那张）的视图状态，并登记自己，等下一次重建时交给后一张。 */
  private claimViewHandover(): void {
    this.viewClaimed = true;
    // 与 saveStrategyFields 里的 url_path 同一口径：没有 panelUrl 的宿主按 yeelight 仪表盘算
    const key = this.hass?.panelUrl || "yeelight";
    const previous = takeHandover(key);
    this.touchView = claimHandover(key, () => ({
      viewMode: this.viewMode,
      activeFloor: this.activeFloor,
      showControls: this.showControls,
      showEnvironment: this.showEnvironment,
      view2d: this.view2d ? { ...this.view2d } : null,
      zoom3d: this.zoom3d,
      pan3d: { ...this.pan3d }
    }));
    if (!previous) return;
    this.viewMode = previous.viewMode;
    this.activeFloor = previous.activeFloor;
    this.showControls = previous.showControls;
    this.showEnvironment = previous.showEnvironment;
    this.view2d = previous.view2d ? { ...previous.view2d } : null;
    this.zoom3d = previous.zoom3d;
    this.pan3d = { ...previous.pan3d };
  }

  protected override updated(): void {
    if (this.viewMode === "3d") {
      // canvas 刚挂上时 clientWidth 还是 0，等一帧再画，否则 setSize(0,0) 会清空画布
      requestAnimationFrame(() => this.draw3d());
    }
    this.syncCardMaxHeight();

    const stage = this.renderRoot.querySelector<HTMLElement>(this.viewMode === "3d" ? ".fp-canvas3d" : ".fp-stage");
    if (stage) {
      if (this.resizeObserver) {
        // 每轮渲染后重新挂观测：画布随 2D/3D 切换、清单开合重建，旧引用会失效
        this.resizeObserver.disconnect();
        this.resizeObserver.observe(stage);
      }
      const rect = stage.getBoundingClientRect();
      if (this.applyMeasuredSize(rect.width, rect.height)) this.requestUpdate();
    }

    // 切层 / 切视图：同一块舞台淡入一下，别硬切
    this.animateStageChange(stage);

    // 选中浮层跟着物件走：平面视图每帧渲染完按物件的新位置重摆（平移 / 缩放时不掉队）；
    // 立体视图要等场景画完才有投影，由 layout3dMarks 在那一帧重摆
    if (this.selection && this.viewMode === "2d") this.placePopoverNow();
    // 看板挂件层：先保证实例和属性是最新的，再与选中浮层同一帧归位（平移 / 缩放后 plan 锚点的挂件要跟着户型走）
    this.ensureBoardData();
    this.syncBoard();
    this.layoutBoard();

    // 浮层刚打开时把焦点移进去：Esc 关闭、Tab 在控件间走、读屏会念出标题。
    //
    // 只在"刚打开"这一帧移，不是每次 updated 都移：hass 状态刷新（灯亮度变化、别的设备上线）
    // 会让卡片重渲染，若每次都抢焦点，用户正在拖的滑杆和正在用的取色器会被打断。
    // 判断焦点是否在浮层内必须用 renderRoot.activeElement：Shadow DOM 下
    // document.activeElement 拿到的是卡片宿主，永远"不在浮层里"。
    const pop = this.popRef.value;
    if (this.popFocusPending && this.selection && pop) {
      this.popFocusPending = false;
      pop.focus({ preventScroll: true });
    }

    // 右键菜单：画出来才知道多大，量完再定位置（落在指针处，贴边就往回收）
    const menu = this.menuRef.value;
    if (this.menuAt && menu) {
      if (!menu.dataset.placed) {
        const bounds = this.popoverBounds();
        if (bounds) {
          const margin = 12;
          const left = Math.min(Math.max(this.menuAt.x, margin), Math.max(margin, bounds.w - menu.offsetWidth - margin));
          const top = Math.min(Math.max(this.menuAt.y, margin), Math.max(margin, bounds.h - menu.offsetHeight - margin));
          menu.style.setProperty("--fp-left", `${Math.round(left)}px`);
          menu.style.setProperty("--fp-top", `${Math.round(top)}px`);
          menu.dataset.placed = "1";
        }
      }
      if (this.menuFocusPending) {
        this.menuFocusPending = false;
        menu.querySelector<HTMLElement>(".fp-menu-item")?.focus({ preventScroll: true });
      }
    }

    // 挂件抽屉同理。三个浮层共用同一个"关掉后把焦点还回去"的记录
    const drawer = this.widgetRef.value;
    if (this.widgetFocusPending && this.widgetOpen && drawer) {
      this.widgetFocusPending = false;
      this.sheetReturnFocus = this.focusReturnTarget();
      drawer.focus({ preventScroll: true });
    }
  }

  /** 记录"关掉浮层后焦点该还到哪"：优先取 shadow 内的元素，取不到再用宿主。 */
  private focusReturnTarget(): HTMLElement | null {
    const inner = this.shadowRoot?.activeElement;
    if (inner instanceof HTMLElement) return inner;
    const outer = document.activeElement;
    return outer instanceof HTMLElement && outer !== document.body ? outer : null;
  }

  protected override willUpdate(changed: Map<string, unknown>): void {
    // hass 第一次到位才知道仪表盘路径；赶在首帧渲染前把上一张卡留下的视图状态接上，避免先闪一下平面图
    if (changed.has("hass") && !this.viewClaimed) this.claimViewHandover();
    if (!this.started && this.hass) {
      this.started = true;
      void this.refresh();
    } else if (this.started && changed.has("hass")) {
      // 户型文档不是 hass 状态的一部分，state_changed 不会让它重算；外部改了文件（文件面板上传、
      // 另一台设备保存）卡片又只会在首帧拉一次，就会一直停在旧户型直到整页刷新。
      // 这里按 TTL 节流：缓存过期后借任何一次 hass 更新在后台重拉，拉失败就保留当前文档。
      void this.refreshIfStale();
      this.refreshBoardData();
    }
    if (this.started && this.hass && !this.listening) {
      this.listening = true;
      // 只有管理员订得起：HA 的 subscribe_events 只放行管理员订阅自定义事件，普通成员一发就被拒，
      // 日志里每刷一次页面记一条 "Refusing to allow … to subscribe to event lucore_floorplan_saved"。
      // 成员本来也改不了户型，靠下面的 TTL 重拉就够。
      if (this.hass.user?.is_admin !== false) {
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
          void pending
            .then((unsub) => {
              this.subscribing = false;
              if (!this.isConnected) unsub();
              else this.unsubFloorplanSaved = unsub;
            })
            .catch(() => {
              // 连接被拒或中途断开：订阅没建成，留给 TTL 重拉兜底
              this.subscribing = false;
            });
        }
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
    try {
      const registry = await loadRegistry(this.hass);
      const raw = await loadFloorplanDocument(this.hass);
      this.index = buildRegistryIndex(this.hass, registry);
      const parsed = parseFloorplanDocument(raw);
      this.doc = parsed.doc;
      this.layers = parsed.doc ? buildFloorplanGeometry(parsed.doc, registry.areas, registry.floors) : [];
    } catch (error) {
      // 拉不到户型（网络断、文件损坏）：退回"还没有户型图"的清单卡，而不是永远停在"载入中"
      console.warn("[floorplan] 户型文档加载失败", error);
      this.layers = [];
    }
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
  /** 可见性监听与 TTL 定时器只装一次；断开时清掉，重连后再装。 */
  private listening = false;

  /** 当前显示的楼层（跳过没有房间的空层）。 */
  private activeLayer(): FloorplanGeometryLayer | null {
    const layers = this.layers?.filter((layer) => layer.rooms.length > 0) ?? [];
    return layers[Math.min(this.activeFloor, layers.length - 1)] ?? null;
  }

  /** 房间里的设备：HA 区域里的实体，加上按位置落在这间房里、HA 还没分区域的已绑定设备。 */
  private roomEntityIds(areaId: string): string[] {
    const layer = this.activeLayer();
    if (!layer) return [...(this.index?.entitiesByArea.get(areaId) ?? [])];
    return collectRoomEntityIds(
      areaId,
      this.index?.entitiesByArea.get(areaId) ?? [],
      layer,
      (entityId) => this.hass?.entities?.[entityId]?.area_id
    );
  }

  private roomStats(areaId: string | null): {
    total: number;
    on: number;
    brightness: number;
    colorTempKelvin: number | null;
  } {
    if (!areaId || !this.index) return { total: 0, on: 0, brightness: 0, colorTempKelvin: null };
    const states = this.hass?.states ?? {};
    const entityIds = this.roomEntityIds(areaId).filter(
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

  // ---------------- 绑定状态 ----------------

  /**
   * 收集当前楼层所有绑定实体的实时状态。
   *
   * 只收集"有绑定"的物件：没绑实体的家具是纯装饰，不该进 Map 占位。
   */
  private boundStates(layer: FloorplanGeometryLayer): Map<string, BoundEntityState> {
    const result = new Map<string, BoundEntityState>();
    for (const item of layer.furniture) {
      if (!item.entityId) continue;
      const state = this.boundState(item.entityId);
      if (state) result.set(item.id, state);
    }
    return result;
  }

  private boundOpeningStates(
    openings: ReadonlyArray<{ id: string; entityId: string | null }>
  ): Map<string, BoundEntityState> {
    const result = new Map<string, BoundEntityState>();
    for (const opening of openings) {
      if (!opening.entityId) continue;
      const state = this.boundState(opening.entityId);
      if (state) result.set(opening.id, state);
    }
    return result;
  }

  private boundState(entityId: string): BoundEntityState | null {
    return resolveBoundEntity(this.hass as unknown as HassLike | undefined, entityId);
  }

  /**
   * 渲染用的状态表 = 绑定实体的实时状态 + 未绑定物件的本地快捷状态。
   * 2D / 3D / 徽标都读这一张，不为"本地的"另起渲染分支。
   * `withDrafts` = 把浮层里拖动中的滑杆草稿也折进去：平面图拖动时实时跟，立体图只在松手后重建（建整层太重）。
   */
  private furnitureStates(layer: FloorplanGeometryLayer, withDrafts: boolean): Map<string, BoundEntityState> {
    const bound = this.boundStates(layer);
    if (!Object.keys(this.localFixtureStates).length) return bound;
    return mergeLocalFixtureStates(
      bound,
      layer.furniture,
      withDrafts ? this.localsWithDrafts() : this.localFixtureStates
    );
  }

  private openingStates(
    openings: ReadonlyArray<{ id: string; entityId: string | null; kind: string }>,
    withDrafts: boolean
  ): Map<string, BoundEntityState> {
    const bound = this.boundOpeningStates(openings);
    if (!Object.keys(this.localFixtureStates).length) return bound;
    return mergeLocalOpeningStates(bound, openings, withDrafts ? this.localsWithDrafts() : this.localFixtureStates);
  }

  /** 把正在开的浮层里的本地滑杆草稿盖到那一件的本地状态上（只影响这一件）。 */
  private localsWithDrafts(): Record<string, LocalFixtureState> {
    const selection = this.selection;
    if (!selection) return this.localFixtureStates;
    const target = this.localTarget(selection);
    if (!target) return this.localFixtureStates;
    const drafts = Object.entries(this.deviceDrafts);
    if (!drafts.length) return this.localFixtureStates;
    let local = this.localFixtureStates[target.fixtureId];
    for (const [controlId, value] of drafts) {
      if (!target.controlIds.has(controlId)) continue;
      local = applyLocalControl(target.action, local, controlId, value) ?? local;
    }
    return { ...this.localFixtureStates, [target.fixtureId]: local };
  }

  /**
   * 这次选中里哪些控件是"本地预览"（不发给 HA）：
   * 未绑定物件的浮层里全部控件都是；绑了门锁 / 传感器的门窗，设备浮层里只有「开合度」那一根是。
   */
  private localTarget(selection: Selection): { fixtureId: string; action: FixtureQuickAction; controlIds: Set<string> } | null {
    if (selection.kind === "fixture") {
      return { fixtureId: selection.fixtureId, action: selection.action, controlIds: new Set(["power", "brightness", LOCAL_CONTROL_POSITION]) };
    }
    if (selection.kind === "device" && selection.fixtureId) {
      return { fixtureId: selection.fixtureId, action: "opening", controlIds: new Set([LOCAL_CONTROL_POSITION]) };
    }
    return null;
  }

  /** 一次本地快捷操作落回内存（不发 HA 服务），2D / 3D 随状态表一起更新。 */
  private applyLocal(controlId: string, value: number | undefined): void {
    const selection = this.selection;
    const target = selection ? this.localTarget(selection) : null;
    if (!target || !target.controlIds.has(controlId)) return;
    const next = applyLocalControl(target.action, this.localFixtureStates[target.fixtureId], controlId, value);
    if (!next) return;
    this.localFixtureStates = { ...this.localFixtureStates, [target.fixtureId]: next };
    this.requestUpdate();
  }

  /** 物件浮层的状态行：开 / 关 / 开合 N%。 */
  private fixtureStatus(action: FixtureQuickAction, local: LocalFixtureState | undefined): string {
    const state = localFixtureState(action, local);
    if (action === "opening") {
      const open = state.position ?? 0;
      return open > 0 && open < 100
        ? `${localize(this.hass, "state.open" as TranslationKey)} ${open}%`
        : stateText(this.hass, open > 0 ? "open" : "closed");
    }
    return stateText(this.hass, state.on ? "on" : "off");
  }

  // ---------------- 点击路由 ----------------

  private findFixture(layer: FloorplanGeometryLayer, fixtureId: string): Picked | null {
    const item = layer.furniture.find((candidate) => candidate.id === fixtureId);
    if (item) return { kind: "furniture", item };
    const door = layer.doors.find((candidate) => candidate.id === fixtureId);
    if (door) return { kind: "door", item: door };
    const win = layer.windows.find((candidate) => candidate.id === fixtureId);
    return win ? { kind: "window", item: win } : null;
  }

  /** 拖完之后紧跟的那次点击要丢掉。 */
  private clickSuppressed(): boolean {
    return performance.now() < this.suppressClickUntil;
  }

  /**
   * 这件东西点开后有没有意义：绑了实体，或是未绑定但有本地快捷操作的物件
   * （灯具 / 帘轨 / 电器；有扇的门窗）。平面热区、立体拾取、pickFixture 共用这一条。
   */
  private isPickableFixture(found: NonNullable<Picked>): boolean {
    if (found.item.entityId) return true;
    if (found.kind === "furniture") return isInteractiveFixture(found.item, false);
    return openingQuickAction(found.item.kind ?? "") !== "none";
  }

  /**
   * 点到图上的物件：统一走这里。
   *
   * 绑了实体 → 开**就地快捷操作浮层**（开关 / 亮度 / 色温 / 开合度 / 模式…），贴着被点的那件东西；
   * 浮层里再给一个「更多设置」跳 HA 原生详情：原生详情能调的东西最全，
   * 但每张卡的样式都跟户型图不搭，而且灯要拖两个滑杆还得先点开。
   * 情景 / 脚本 / 自动化没有"设置"，点了直接执行——点一下开一个面板再点一下
   * 「执行」是纯粹的仪式感。
   * 没绑 → 有快捷语义的物件（门 / 窗 / 帘轨 / 灯具 / 电器）开**本地快捷浮层**：
   * 操作只落在内存里、2D / 3D 照样有视觉反馈，刷新即清；纯陈设则就地告诉用户"还没绑定、去哪绑"。
   */
  private pickFixture(fixtureId: string, target: PickTarget): void {
    if (this.clickSuppressed()) return;
    const layer = this.activeLayer();
    if (!layer) return;
    const found = this.findFixture(layer, fixtureId);
    if (!found) return;
    const item = found.item;
    // 未绑定时家具看有没有快捷操作（灯具 / 帘轨 / 电器），门窗看有没有扇（纯门洞 / 窗洞没有开合）
    const quick =
      found.kind === "furniture"
        ? fixtureQuickAction(found.item)
        : openingQuickAction(found.item.kind ?? "");
    // 门/窗/灯具类家具只要绑了实体就能点；其余家具看它是不是"该响应点击的设备"
    const interactive = this.isPickableFixture(found);
    if (!interactive) {
      // 没绑定的家具、门窗不响应点击：把这次点击交还给脚下的房间，别让用户点了没反应
      //（厨房这种小房间，门窗的热区与灯具的大热区加起来占掉大半，点哪儿都像"选不中"）
      const room = this.roomAtViewport(target.point ? this.toViewport(target.point) : null);
      if (room) this.openRoom(room, target, null);
      return;
    }

    const spec: AnchorSpec = { kind: "fixture", fixtureId };
    const point = target.point ? this.toViewport(target.point) : null;
    const fallbackName =
      found.kind === "furniture" ? furnitureCategory(found.item.type).label : (item.name ?? "");
    const name = item.name || this.boundState(item.entityId ?? "")?.name || fallbackName;
    const edit = {
      label: localize(this.hass, "floorplan.bind_now" as TranslationKey),
      run: () => this.openEditor()
    };

    if (item.entityId) {
      const state = this.boundState(item.entityId);
      // 绑定的实体已经不在 HA 里（被删除 / 改了 id）：打开原生详情只会看到一个空壳
      if (state && !state.available && !state.state) {
        this.select(
          {
            kind: "notice",
            text: `${name}：${localize(this.hass, "floorplan.missing_entity" as TranslationKey)}`,
            action: edit
          },
          spec,
          point
        );
        return;
      }
      if (isDirectActionDomain(item.entityId)) {
        this.closeSelection(false);
        // 情景 / 脚本点了直接执行：没有浮层可写错误，失败时用提示条告诉用户
        void this.callControl(item.entityId, {
          domain: item.entityId.split(".")[0] ?? "",
          service: item.entityId.startsWith("automation.") ? "trigger" : "turn_on"
        }).then((error) => {
          if (error) this.showTip({ text: `${name}：${error}`, action: null });
        });
        return;
      }
      this.select({ kind: "device", entityId: item.entityId, fixtureId, from: null }, spec, point);
      return;
    }

    if (quick === "none") {
      // 纯陈设：没有可操作的语义，就地说明这是装饰物件、去哪绑
      if (found.kind === "furniture") {
        this.select(
          {
            kind: "notice",
            text: `${name}：${localize(this.hass, "floorplan.fixture_decorative" as TranslationKey)}`,
            action: edit
          },
          spec,
          point
        );
      }
      return;
    }
    this.select({ kind: "fixture", fixtureId, action: quick }, spec, point);
  }

  // ---------------- 选中浮层 ----------------

  /** 屏幕坐标（clientX / clientY）→ 视口内坐标。 */
  private toViewport(point: ScreenPoint): PopoverPoint | null {
    const viewport = this.renderRoot.querySelector<HTMLElement>(".fp-viewport");
    if (!viewport) return null;
    const rect = viewport.getBoundingClientRect();
    return { x: point.x - rect.left, y: point.y - rect.top };
  }

  /**
   * 选中一个对象并打开它的浮层。同一时刻只有一个：换选等于先关掉上一个。
   * lock = true 时浮层留在原位（房间清单 → 设备控制逐级进入），否则贴着锚点重新摆。
   */
  private select(next: Selection, spec: AnchorSpec | null, point: PopoverPoint | null, lock = false): void {
    this.closeWidgets(false, true);
    this.menuAt = null;
    this.clearTip();
    this.selection = next;
    this.anchorSpec = spec;
    this.anchorPoint = point;
    this.popLock = lock ? this.popPlaced : null;
    this.clearDrafts();
    this.deviceError = null;
    // 逐级进入时焦点本来就在浮层里："关掉后还回去"的位置仍是当初点中的那件东西
    if (!lock) this.sheetReturnFocus = this.focusReturnTarget();
    this.popFocusPending = true;
    this.requestUpdate();
  }

  private closeSelection(restoreFocus = true): void {
    if (!this.selection) return;
    this.selection = null;
    this.anchorSpec = null;
    this.anchorPoint = null;
    this.popLock = null;
    this.popPlaced = null;
    this.clearDrafts();
    this.deviceError = null;
    const target = this.sheetReturnFocus;
    this.sheetReturnFocus = null;
    if (restoreFocus && target && target.isConnected) target.focus({ preventScroll: true });
    this.requestUpdate();
  }

  /** 被设备 / 物件浮层指着的那件东西（家具 / 门窗 id）：平面画选中环、立体给徽标选中环。 */
  private selectedFixtureId(): string | null {
    const selection = this.selection;
    if (!selection) return null;
    return selection.kind === "device" ? selection.fixtureId : selection.kind === "fixture" ? selection.fixtureId : null;
  }

  /** 这台实体绑在当前楼层的哪件东西上；图上没有（只挂在区域里）返回 null。 */
  private fixtureIdBoundTo(entityId: string): string | null {
    const layer = this.activeLayer();
    if (!layer) return null;
    for (const group of [layer.furniture, layer.doors, layer.windows]) {
      const hit = group.find((candidate) => candidate.entityId === entityId);
      if (hit) return hit.id;
    }
    return null;
  }

  /**
   * 平面视图里的米制点 → 视口内像素。
   * svg 是 xMidYMid meet：按较小的缩放比居中，米制坐标换算到像素时要把居中的留边
   * 和舞台相对视口的偏移一起加回去。量不到尺寸（首帧）返回 null。
   */
  private planPointToViewport2d(mx: number, my: number): PopoverPoint | null {
    const mapped = this.planToViewport2d();
    if (!mapped) return null;
    const { rect, stageRect, view, scale } = mapped;
    return {
      x: stageRect.left - rect.left + (mx - view.x) * scale + (this.renderSize.w - view.w * scale) / 2,
      y: stageRect.top - rect.top + (my - view.y) * scale + (this.renderSize.h - view.h * scale) / 2
    };
  }

  /** 上面的逆运算：视口内像素 → 米制点。点房间时把落点记成户型坐标，视图怎么动都能贴回去。 */
  /** 视口内的一个点落在哪个房间里（平面视图）；没落在房间里返回 null。 */
  private roomAtViewport(point: PopoverPoint | null): FloorplanRoomGeometry | null {
    if (!point || this.viewMode !== "2d") return null;
    const plan = this.viewportToPlan2d(point.x, point.y);
    const layer = this.activeLayer();
    if (!plan || !layer) return null;
    return layer.rooms.find((room) => pointInPolygon([plan.mx, plan.my], room.polygon)) ?? null;
  }

  private viewportToPlan2d(x: number, y: number): { mx: number; my: number } | null {
    const mapped = this.planToViewport2d();
    if (!mapped || !(mapped.scale > 0)) return null;
    const { rect, stageRect, view, scale } = mapped;
    const sx = x - (stageRect.left - rect.left) - (this.renderSize.w - view.w * scale) / 2;
    const sy = y - (stageRect.top - rect.top) - (this.renderSize.h - view.h * scale) / 2;
    return { mx: view.x + sx / scale, my: view.y + sy / scale };
  }

  private planToViewport2d(): {
    rect: DOMRect;
    stageRect: DOMRect;
    view: CanvasView;
    scale: number;
  } | null {
    const view = this.currentView2d() ?? this.fit2d();
    const viewport = this.renderRoot.querySelector<HTMLElement>(".fp-viewport");
    const stage = this.renderRoot.querySelector<HTMLElement>(".fp-stage");
    if (!viewport || !stage || !(this.renderSize.w > 0) || !(this.renderSize.h > 0) || !(view.w > 0) || !(view.h > 0)) {
      return null;
    }
    return {
      rect: viewport.getBoundingClientRect(),
      stageRect: stage.getBoundingClientRect(),
      view,
      scale: Math.min(this.renderSize.w / view.w, this.renderSize.h / view.h)
    };
  }

  /** 世界坐标 → 视口内像素；锚点在相机背后时投影是镜像的，返回 null。 */
  private projectToViewport3d(world: { x: number; y: number; z: number }): PopoverPoint | null {
    const mod = this.sceneModule;
    const scene = this.scene3d;
    const canvas = this.renderRoot.querySelector<HTMLCanvasElement>(".fp-canvas3d");
    if (!mod || !scene || !canvas) return null;
    const ndc = mod.projectToNdc(scene, new mod.Vector3(world.x, world.y, world.z));
    if (ndc.z < -1 || ndc.z > 1) return null;
    return {
      x: ((ndc.x + 1) / 2) * canvas.clientWidth + canvas.offsetLeft,
      y: ((1 - ndc.y) / 2) * canvas.clientHeight + canvas.offsetTop
    };
  }

  /** 户型里的地面点（米制）→ 立体视图里的像素：模型以楼层中心为原点，先减回去再投影。 */
  private projectPlanToViewport3d(mx: number, my: number): PopoverPoint | null {
    const layer = this.activeLayer();
    const mod = this.sceneModule;
    if (!layer || !mod) return null;
    const [cx, cy] = mod.layerCenter(layer);
    return this.projectToViewport3d({ x: mx - cx, y: 0, z: my - cy });
  }

  /**
   * 算出此刻浮层该贴的那块位置（视口内 px）。
   * 设备：平面取图上那件东西的元素包围盒（含热区，最准）；立体取徽标命中框，没有徽标就取模型顶部锚点的投影。
   * 房间：跟着当初点下的那个地面点走。
   */
  private resolveAnchor(): PopoverAnchor | null {
    const spec = this.anchorSpec;
    const viewport = this.renderRoot.querySelector<HTMLElement>(".fp-viewport");
    if (!spec || !viewport) return null;
    const first = this.anchorPoint;
    if (spec.kind === "plan") {
      const point =
        this.viewMode === "3d"
          ? this.projectPlanToViewport3d(spec.mx, spec.my)
          : this.planPointToViewport2d(spec.mx, spec.my);
      return point ? { rect: null, point, spacious: true } : null;
    }

    if (this.viewMode === "2d") {
      const id = cssEscape(spec.fixtureId);
      const element = this.renderRoot.querySelector<SVGElement>(
        `.fp-fixture[data-fixture-id="${id}"], .fp-opening[data-fixture-id="${id}"]`
      );
      if (element) {
        const rect = element.getBoundingClientRect();
        const base = viewport.getBoundingClientRect();
        return {
          rect: { x: rect.left - base.left, y: rect.top - base.top, w: rect.width, h: rect.height },
          point: first,
          spacious: false
        };
      }
    }

    const canvas = this.renderRoot.querySelector<HTMLCanvasElement>(".fp-canvas3d");
    const hit = this.markHits.find((entry) => entry.fixtureId === spec.fixtureId);
    if (canvas && hit) {
      return {
        rect: { x: hit.x + canvas.offsetLeft, y: hit.y + canvas.offsetTop, w: hit.w, h: hit.h },
        point: first,
        spacious: false
      };
    }
    const anchor = this.sceneAnchors?.get(spec.fixtureId);
    const top = anchor ? this.projectToViewport3d({ x: anchor.x, y: anchor.y, z: anchor.z }) : null;
    if (top) return { rect: { x: top.x - 14, y: top.y - 14, w: 28, h: 28 }, point: first, spacious: false };
    return first ? { rect: null, point: first, spacious: true } : null;
  }

  /**
   * 把浮层摆到锚点旁边。尺寸要等浮层画出来才量得到，所以放在 updated() 里做；
   * 位置写在 CSS 变量上（模板不绑 style，Lit 重渲染不会把它冲掉），
   * 摆好之前浮层是 visibility:hidden，不会先在 (0,0) 闪一下。
   */
  /** 选中浮层的活动范围：视口的内容尺寸（不含边框），拿不到返回 null。 */
  private popoverBounds(): { w: number; h: number } | null {
    const viewport = this.renderRoot.querySelector<HTMLElement>(".fp-viewport");
    if (!viewport) return null;
    return { w: viewport.clientWidth, h: viewport.clientHeight };
  }

  private placePopoverNow(): void {
    const pop = this.popRef.value;
    const viewport = this.renderRoot.querySelector<HTMLElement>(".fp-viewport");
    if (!pop || !viewport || !this.selection) return;
    const bounds = { w: viewport.clientWidth, h: viewport.clientHeight };
    // 每帧现量：平移 / 缩放户型后挂件换了位置，浮层要让开的格子也跟着变
    const obstacles = this.popoverObstacles(viewport);
    const heightBefore = pop.offsetHeight;
    const placed = this.computePlacement(pop, bounds, obstacles);
    this.applyPlacement(pop, placed);
    // 限高之后内容可能被压矮（出现内部滚动）：按真实高度再摆一次，纵向居中才准
    if (pop.offsetHeight !== heightBefore) this.applyPlacement(pop, this.computePlacement(pop, bounds, obstacles));
  }

  /**
   * 选中浮层要让开的挂件占位（视口坐标）。挂件叠在画布上时占着两角，点角落里的设备，
   * 浮层不躲就会正好盖住天气、灯光这些挂件；挂件排在画布下方（窄屏）时没有占位。
   */
  private popoverObstacles(viewport: HTMLElement): PopoverRect[] {
    const layer = this.boardEl;
    if (!layer) return [];
    const view = viewport.getBoundingClientRect();
    return layer.placedWidgetBoxes().map((box) => ({
      x: box.x - view.left,
      y: box.y - view.top,
      w: box.w,
      h: box.h
    }));
  }

  private computePlacement(
    pop: HTMLElement,
    bounds: { w: number; h: number },
    obstacles: PopoverRect[]
  ): PopoverPlacement {
    const size = { w: pop.offsetWidth, h: pop.offsetHeight };
    if (this.popLock) return lockPopover(this.popLock, size, bounds);
    const anchor = this.resolveAnchor();
    // 物件暂时投影不出来（转到相机背后）：留在上一帧的位置，别跳回左上角
    if (!anchor && this.popPlaced) {
      return { left: this.popPlaced.left, top: this.popPlaced.top, side: "none", tip: 0, maxH: bounds.h };
    }
    return placePopover(anchor, size, bounds, obstacles);
  }

  private applyPlacement(pop: HTMLElement, placed: PopoverPlacement): void {
    this.popPlaced = { left: placed.left, top: placed.top };
    // 箭头只在第一次（点下去的那一下）指向落点；之后跟随物件时指向物件中心
    this.anchorPoint = null;
    pop.style.setProperty("--fp-left", `${Math.round(placed.left)}px`);
    pop.style.setProperty("--fp-top", `${Math.round(placed.top)}px`);
    pop.style.setProperty("--fp-tip", `${Math.round(placed.tip)}px`);
    pop.style.setProperty("--fp-max-h", `${Math.round(placed.maxH)}px`);
    pop.dataset.side = placed.side;
    pop.dataset.placed = "1";
  }

  /** 切层 / 切视图：同一块舞台淡入一下（WAAPI，不重建 DOM）；首帧与 reduced-motion 下不做。 */
  private animateStageChange(stage: HTMLElement | null): void {
    const layer = this.activeLayer();
    const key = layer ? `${this.viewMode}:${this.activeFloor}:${layer.docFloorId}` : null;
    const first = this.drawnStageKey === null;
    const changed = this.drawnStageKey !== key;
    this.drawnStageKey = key;
    if (!stage || first || !changed) return;
    if (typeof stage.animate !== "function") return;
    if (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    stage.animate(
      [
        { opacity: 0.25, transform: "scale(0.985)" },
        { opacity: 1, transform: "none" }
      ],
      { duration: 220, easing: "ease-out" }
    );
  }

  /**
   * 发一次服务调用：成功清错，失败把原因留在浮层里（HA 的报错原文比"操作失败"有用）。
   *
   * 浮层已经关了（情景 / 脚本点了直接执行、或者用户手快先关了）时错误无处可放，
   * 所以把结果返回给调用方，由它决定用提示条还是浮层展示——不能静默吞掉。
   */
  private async callControl(entityId: string, spec: ServiceCallSpec): Promise<string | null> {
    const error = await runControlCall(this.hass, entityId, spec);
    if (this.selection?.kind === "device" && this.selection.entityId === entityId) {
      this.deviceError = error;
      this.requestUpdate();
    }
    return error;
  }

  private draftControl(controlId: string, value: number): void {
    this.deviceDrafts = { ...this.deviceDrafts, [controlId]: value };
    // 草稿只负责「拖动期间不回跳」：停手一小会儿后让位给真实状态，否则面板会一直停在旧值
    const pending = this.draftTimers.get(controlId);
    if (pending) clearTimeout(pending);
    this.draftTimers.set(
      controlId,
      setTimeout(() => {
        this.draftTimers.delete(controlId);
        if (!(controlId in this.deviceDrafts)) return;
        const next = { ...this.deviceDrafts };
        delete next[controlId];
        this.deviceDrafts = next;
        this.requestUpdate();
      }, DRAFT_TTL_MS)
    );
    this.requestUpdate();
  }

  /** 当前选中对象对应的那个浮层（设备控制 / 房间清单 / 一句提示）。 */
  private renderSelection(layer: FloorplanGeometryLayer): Renderable {
    const selection = this.selection;
    if (!selection) return nothing;
    if (selection.kind === "notice") {
      return renderNoticePopover(
        this.hass,
        { text: selection.text, action: selection.action, sheetRef: this.popRef },
        { onClose: () => this.closeSelection() }
      );
    }
    if (selection.kind === "room") return this.renderRoomPopover(selection.room);
    if (selection.kind === "fixture") return this.renderFixturePopover(layer, selection);
    return this.renderDevicePopover(layer, selection);
  }

  /** 未绑定物件的本地快捷浮层：控件按类型给，操作只落内存；底部固定「去绑定」。 */
  private renderFixturePopover(layer: FloorplanGeometryLayer, selection: Extract<Selection, { kind: "fixture" }>): Renderable {
    const found = this.findFixture(layer, selection.fixtureId);
    // 标题不能是空的（门窗、帘轨常常没起名字，浮层第一行就成了「关闭」）：
    // 门窗写「所在房间 · 门」，家具用类型名（「双人床」）
    const typeName =
      found?.kind === "furniture"
        ? furnitureCategory(found.item.type).label
        : found?.kind === "door"
          ? localize(this.hass, "floorplan.fixture_door" as TranslationKey)
          : found?.kind === "window"
            ? localize(this.hass, "floorplan.fixture_window" as TranslationKey)
            : "";
    const roomName =
      found && found.kind !== "furniture"
        ? (layer.rooms.find((room) => room.roomId === found.item.roomId)?.name ?? "")
        : "";
    const name = found?.item.name || (roomName ? `${roomName} · ${typeName}` : typeName);
    const local = this.localFixtureStates[selection.fixtureId];
    return renderFixturePopover(
      this.hass,
      {
        name,
        status: this.fixtureStatus(selection.action, local),
        controls: describeFixtureControls(selection.action, local),
        note: localize(this.hass, "floorplan.fixture_decorative" as TranslationKey),
        drafts: this.deviceDrafts,
        sheetRef: this.popRef
      },
      {
        onClose: () => this.closeSelection(),
        onRelink: () => {
          this.closeSelection(false);
          this.openEditor();
        },
        onLocal: (controlId, value) => this.applyLocal(controlId, value),
        onDraft: (controlId, value) => this.draftControl(controlId, value)
      }
    );
  }

  private renderDevicePopover(
    layer: FloorplanGeometryLayer,
    selection: Extract<Selection, { kind: "device" }>
  ): Renderable {
    const entityId = selection.entityId;
    const found = selection.fixtureId ? this.findFixture(layer, selection.fixtureId) : null;
    const state = this.boundState(entityId);
    const raw = this.hass?.states?.[entityId];
    const unit = raw?.attributes?.unit_of_measurement;
    const status = state
      ? `${stateText(this.hass, state.state)}${typeof unit === "string" && unit ? ` ${unit}` : ""}`
      : "";
    const name =
      found?.item.name ||
      state?.name ||
      (found?.kind === "furniture" ? furnitureCategory(found.item.type).label : entityId);
    const from = selection.from;
    // 绑的是门锁 / 传感器这类没有"开合位置"的实体：实体的控件（上锁 / 解锁）照常给，
    // 再补一根本地的开合度滑杆——否则有门锁的门反而比没绑定的门少一个开合，图上的门也不会动。
    // 绑了窗帘电机（cover）的窗不补：开合以设备上报为准。
    const openingPreview =
      found && (found.kind === "door" || found.kind === "window") && (found.item.entityId ?? entityId).split(".")[0] !== "cover"
        ? describeFixtureControls("opening", this.localFixtureStates[found.item.id])
        : [];
    return renderDeviceSheet(
      this.hass,
      {
        entityId,
        name,
        status,
        controls: [...describeControls(this.hass, entityId), ...openingPreview],
        ...(openingPreview.length ? { note: localize(this.hass, "floorplan.opening_preview_hint" as TranslationKey) } : {}),
        drafts: this.deviceDrafts,
        error: this.deviceError,
        back: from ? { label: localize(this.hass, "floorplan.back_to_room" as TranslationKey, { name: from.name }) } : null,
        sheetRef: this.popRef
      },
      {
        onClose: () => this.closeSelection(),
        onBack: from ? () => this.openRoomList(from, true) : undefined,
        onMoreInfo: () => {
          this.closeSelection();
          fireMoreInfo(this, entityId);
        },
        onRelink: () => {
          this.closeSelection();
          this.openEditor();
        },
        onCall: (spec) => {
          // 开合度是图上的预览：不发 HA 服务，落回本地状态
          if (openingPreview.length && spec.domain === LOCAL_CONTROL_POSITION) {
            this.applyLocal(spec.domain, localCallValue(spec));
            return;
          }
          void this.callControl(entityId, spec);
        },
        onDraft: (controlId, value) => this.draftControl(controlId, value)
      }
    );
  }

  /** 房间在清单 / 返回按钮里的名字：房间名 → HA 区域名 → 「未关联区域」。 */
  private roomRefOf(room: Pick<FloorplanRoomGeometry, "roomId" | "areaId" | "name">): RoomRef {
    const areaName = room.areaId ? this.index?.areas.find((entry) => entry.area_id === room.areaId)?.name : undefined;
    const name =
      room.name ||
      (typeof areaName === "string" && areaName) ||
      localize(this.hass, "floorplan.unassigned_room" as TranslationKey);
    return { areaId: room.areaId, roomId: room.roomId, name };
  }

  /**
   * 点房间：浮层贴在点下去的地方，列出这个区域的设备。
   * 没关联 HA 区域的房间同样就地提示"去关联"，不再是一条离房间很远的底部提示条。
   * worldPoint：立体视图里射线打到的地面点（世界坐标），平面视图由落点反算。
   */
  private openRoom(room: FloorplanRoomGeometry | null, target: PickTarget, worldPoint?: { x: number; z: number } | null): void {
    if (this.clickSuppressed()) return;
    const point = target.point ? this.toViewport(target.point) : null;
    let spec: AnchorSpec | null = null;
    if (room) {
      if (worldPoint) {
        const layer = this.activeLayer();
        const mod = this.sceneModule;
        if (layer && mod) {
          const [cx, cy] = mod.layerCenter(layer);
          spec = { kind: "plan", mx: worldPoint.x + cx, my: worldPoint.z + cy };
        }
      } else if (point) {
        const plan = this.viewportToPlan2d(point.x, point.y);
        if (plan) spec = { kind: "plan", mx: plan.mx, my: plan.my };
      }
      // 键盘触发没有落点：贴到房间中心
      if (!spec) {
        const [mx, my] = roomCenter(room);
        spec = { kind: "plan", mx, my };
      }
    }
    if (room?.areaId) {
      this.openRoomList(this.roomRefOf(room), false, spec, point);
      return;
    }
    const name = room ? this.roomRefOf(room).name : localize(this.hass, "floorplan.unassigned_room" as TranslationKey);
    this.select(
      {
        kind: "notice",
        text: localize(this.hass, "floorplan.room_unlinked_tip" as TranslationKey, { name }),
        action: { label: localize(this.hass, "floorplan.bind_now" as TranslationKey), run: () => this.openEditor() }
      },
      spec,
      point
    );
  }

  private openRoomList(room: RoomRef, keepPosition: boolean, spec: AnchorSpec | null = null, point: PopoverPoint | null = null): void {
    this.select({ kind: "room", room }, spec ?? this.anchorSpec, point, keepPosition);
  }

  private renderRoomPopover(room: RoomRef): Renderable {
    const rows = room.areaId ? this.roomRows(room.areaId) : [];
    const lights = rows.filter((row) => row.entityId.startsWith("light."));
    const lightsOn = lights.filter((row) => row.on).length;
    const summary = [
      localize(this.hass, "floorplan.area_devices" as TranslationKey, { count: rows.length }),
      lights.length > 0
        ? lightsOn > 0
          ? localize(this.hass, "floorplan.room_lights_on" as TranslationKey, { count: lightsOn })
          : localize(this.hass, "floorplan.room_lights_off" as TranslationKey)
        : null
    ]
      .filter((part): part is string => part !== null)
      .join(" · ");
    return renderRoomPopover(
      this.hass,
      { name: room.name, summary, rows, canTurnOffLights: lightsOn > 0, sheetRef: this.popRef },
      {
        onClose: () => this.closeSelection(),
        onRow: (entityId) => this.openDeviceFromRoom(entityId, room),
        onToggle: (entityId) => void this.toggleRoomRow(entityId),
        onAllOff: () => void this.turnOffRoomLights(rows.filter((row) => row.entityId.startsWith("light.") && row.on).map((row) => row.entityId)),
        onOpenArea: () => {
          if (room.areaId) navigateToNativePath(areaNativePath(room.areaId));
        }
      }
    );
  }

  /** 区域清单（所有域，能控制的在前）→ 浮层行：带上开关能力、图标与写好的状态文本。 */
  private roomRows(areaId: string): RoomPopoverRow[] {
    const states = this.hass?.states ?? {};
    return this.sheetRows(areaId).map((row) => {
      const domain = row.entityId.split(".")[0] ?? "";
      // 场景的 state 是上次激活的时间（ISO 串）：写成「上次激活 x 分钟前」，别把原始串甩给用户
      const lastActivated = domain === "scene" ? relativeTime(this.hass, row.state) : "";
      const status = !row.available
        ? ""
        : domain === "scene"
          ? lastActivated
            ? localize(this.hass, "label.last_activated" as TranslationKey, { time: lastActivated })
            : ""
          : `${stateText(this.hass, row.state)}${row.unit ? ` ${row.unit}` : ""}`;
      const parts = [status];
      if (row.on && row.brightness !== null && row.brightness > 0) parts.push(`${Math.round(row.brightness * 100)}%`);
      return {
        entityId: row.entityId,
        name: row.name,
        status: parts.filter((part) => part !== "").join(" · "),
        available: row.available,
        on: row.on,
        toggleable: ROW_TOGGLE_DOMAINS.has(domain),
        icon: rowIcon(domain, row.on),
        domain
      };
    });
  }

  /** 从房间清单点进一台设备：浮层原地换成它的控件，头部可以返回这间房。 */
  private openDeviceFromRoom(entityId: string, room: RoomRef): void {
    this.select(
      { kind: "device", entityId, fixtureId: this.fixtureIdBoundTo(entityId), from: room },
      this.anchorSpec,
      null,
      true
    );
  }

  /** 行首的状态圆：直接开关，不进详情。 */
  private async toggleRoomRow(entityId: string): Promise<void> {
    const entity = this.hass?.states?.[entityId];
    if (!entity) return;
    const domain = entityId.split(".")[0] ?? "";
    const error = await runControlCall(this.hass, entityId, { domain, service: entity.state === "off" ? "turn_on" : "turn_off" });
    if (error) this.showTip({ text: `${entityName(entity)}：${error}`, action: null });
  }

  private async turnOffRoomLights(entityIds: string[]): Promise<void> {
    if (!this.hass?.callService || entityIds.length === 0) return;
    try {
      await this.hass.callService("light", "turn_off", { entity_id: entityIds });
    } catch (error) {
      this.showTip({ text: controlErrorText(this.hass, error), action: null });
    }
  }

  // ---------------- 家庭看板（可摆放挂件） ----------------

  private layoutBoard(): void {
    this.boardEl?.layout();
  }

  /**
   * 挂件层不用模板标签写：这个 Lit 版本不认 `<${tag}>` 动态标签（会生成一个名字叫占位符的空元素），
   * 所以模板里只留一个容器，每帧在这里保证实例存在、属性是最新的。
   */
  private syncBoard(): void {
    const host = this.boardRef.value;
    if (!host) {
      this.boardEl = null;
      return;
    }
    if (!this.boardEl || this.boardEl.parentElement !== host) {
      const el = new FloorplanWidgetLayer();
      el.addEventListener("board-change", (event) => this.onBoardChange(event as CustomEvent<{ widgets: FloorplanWidget[] }>));
      el.addEventListener("board-edit", (event) => this.onBoardEdit(event as CustomEvent<{ edit: boolean }>));
      el.addEventListener("board-reset", () => this.onBoardReset());
      el.addEventListener("board-cancel", () => this.onBoardCancel());
      el.addEventListener("board-detail", (event) => this.onBoardDetail(event as CustomEvent<{ tab: WidgetTab }>));
      el.addEventListener("board-error", (event) => this.onBoardError(event as CustomEvent<{ text: string }>));
      el.addEventListener("board-camera-status", (event) =>
        this.onBoardCameraStatus(event as CustomEvent<{ entityId: string; status: CameraStatus }>)
      );
      host.replaceChildren(el);
      this.boardEl = el;
    }
    const el = this.boardEl;
    el.hass = this.hass;
    el.widgets = this.widgets();
    el.data = this.widgetData;
    el.loading = this.widgetLoading;
    el.cameraStamp = this.widgetCameraStamp;
    el.cameraStatus = this.widgetCameraStatus;
    el.edit = this.boardEdit;
    el.dirty = this.boardDirty;
    el.viewMode = this.viewMode;
    el.projectPlan = this.projectPlanAnchor;
    el.toPlan = this.boardPointToPlan;
    el.roomNames = this.floorplanRoomNames();
  }

  /** 区域 id → 户型图房间名：优先当前楼层房间，再补其余楼层，保证灯光挂件房名与户型图一致。 */
  private floorplanRoomNames(): Record<string, string> {
    const names: Record<string, string> = {};
    const layers = this.layers ?? [];
    const active = this.activeLayer();
    for (const layer of layers) {
      if (layer === active) continue;
      for (const room of layer.rooms) {
        if (room.areaId && room.name) names[room.areaId] = room.name;
      }
    }
    if (active) {
      for (const room of active.rooms) {
        if (room.areaId && room.name) names[room.areaId] = room.name;
      }
    }
    return names;
  }

  /** plan 锚点 → 挂件层内坐标：平面按米制换算，立体按相机投影；不在当前楼层或转出画面返回 null。 */
  private projectPlanAnchor = (floorId: string, x: number, y: number): PopoverPoint | null => {
    const layer = this.activeLayer();
    if (!layer || layer.docFloorId !== floorId) return null;
    return this.viewMode === "3d" ? this.projectPlanToViewport3d(x, y) : this.planPointToViewport2d(x, y);
  };

  /**
   * 挂件层内坐标 → 户型米制坐标（「钉在户型上」的反算）：平面直接换算；
   * 立体取该点下方的地面交点（视线不与地面相交、或不属于当前楼层时返回 null）。
   */
  private boardPointToPlan = (x: number, y: number): { floorId: string; mx: number; my: number } | null => {
    const layer = this.activeLayer();
    if (!layer) return null;
    if (this.viewMode !== "3d") {
      const plan = this.viewportToPlan2d(x, y);
      return plan ? { floorId: layer.docFloorId, mx: plan.mx, my: plan.my } : null;
    }
    const mod = this.sceneModule;
    const scene = this.scene3d;
    const canvas = this.renderRoot.querySelector<HTMLCanvasElement>(".fp-canvas3d");
    const viewport = this.renderRoot.querySelector<HTMLElement>(".fp-viewport");
    if (!mod || !scene || !canvas || !viewport) return null;
    const base = viewport.getBoundingClientRect();
    const world = mod.groundPointAt(scene, base.left + x, base.top + y, canvas.getBoundingClientRect());
    if (!world) return null;
    const [cx, cy] = mod.layerCenter(layer);
    return { floorId: layer.docFloorId, mx: world.x + cx, my: world.z + cy };
  };

  /**
   * 挂件的数据不必等用户打开抽屉：有户型图就常驻在背后。天气 / 能耗 / 日志要发 WS，
   * 每 10 分钟借一次 hass 更新在后台重拉；正在播放列表只是遍历 states，每次都跟着重算。
   */
  private refreshBoardData(): void {
    if (this.widgetLoading || !this.hass) return;
    if (Date.now() - this.boardLoadedAt > 10 * 60_000) {
      this.boardLoadedAt = Date.now();
      void this.loadWidgets();
      return;
    }
    this.widgetData = { ...this.widgetData, media: listPlayingMedia(this.hass) };
  }

  /**
   * 挂件数据的首次拉取不能等 hass 更新：空闲的系统里 hass 可能很久都不变，
   * 挂在 willUpdate 上就会一直显示「暂无内容」。等挂件层挂上（首帧渲染完）就拉一次。
   */
  private ensureBoardData(): void {
    if (this.boardLoadedAt !== 0 || this.widgetLoading || !this.hass || !this.boardRef.value) return;
    this.boardLoadedAt = Date.now();
    void this.loadWidgets();
  }

  private renderBoard(): Renderable {
    return html`<div class="fp-board" ${ref(this.boardRef)}></div>`;
  }

  private onBoardChange(event: CustomEvent<{ widgets: FloorplanWidget[] }>): void {
    this.boardWidgets = event.detail.widgets;
    this.boardDirty = true;
    // 这里只改内存：存盘会触发 lovelace_updated，HA 会把整张卡重建，编辑态 / 相机 / 缩放全丢
    this.requestUpdate();
  }

  private onBoardEdit(event: CustomEvent<{ edit: boolean }>): void {
    this.boardEdit = event.detail.edit;
    if (event.detail.edit) this.closeSelection(false);
    this.requestUpdate();
    // 退出编辑态才落盘：这一刻卡片被重建一次是可以接受的，拖动过程中不行
    if (!event.detail.edit && this.boardDirty) {
      this.boardDirty = false;
      void this.saveBoard();
    }
  }

  private clearDrafts(): void {
    for (const timer of this.draftTimers.values()) clearTimeout(timer);
    this.draftTimers.clear();
    this.deviceDrafts = {};
  }

  /** 「取消」：改过的摆位全部作废，回到上一次存盘的样子，不落盘。 */
  private onBoardCancel(): void {
    this.boardWidgets = null;
    this.boardDirty = false;
    this.boardEdit = false;
    this.requestUpdate();
  }

  private onBoardReset(): void {
    this.boardWidgets = defaultFloorplanWidgets();
    this.boardDirty = true;
    this.requestUpdate();
  }

  private onBoardDetail(event: CustomEvent<{ tab: WidgetTab }>): void {
    this.openWidgets(event.detail.tab);
  }

  private onBoardError(event: CustomEvent<{ text: string }>): void {
    const text = event.detail.text?.trim();
    this.showTip({ text: text || localize(this.hass, "floorplan.board_save_failed" as TranslationKey), action: null });
  }

  private onBoardCameraStatus(event: CustomEvent<{ entityId: string; status: CameraStatus }>): void {
    this.setCameraStatus(event.detail.entityId, event.detail.status);
  }

  /**
   * 把挂件集写回仪表盘配置：读出当前 lovelace 配置，只改 strategy.floorplan_widgets 一个字段再存回。
   *
   * 只在退出编辑态时调用：lovelace/config/save 会广播 lovelace_updated，HA 收到后把整个仪表盘
   * 按新配置重建，这张卡会回到初始状态——拖一下就存一下的话，每拖一下编辑态都会被踢出来。
   *
   * 只认 {"strategy": {...}} 这种包裹形式。这张卡若是手工加在普通仪表盘里，没有 strategy 可写——
   * 这时宁可提示保存失败，也不能拿一份 strategy 配置把人家整个仪表盘覆盖掉。
   */
  private async saveBoard(): Promise<void> {
    const hass = this.hass;
    const widgets = this.boardWidgets;
    if (!hass?.callWS || !widgets) return;
    try {
      await this.saveStrategyFields({ floorplan_widgets: widgets });
      this.configWidgets = widgets;
    } catch (error) {
      this.showSaveError("floorplan.board_save_failed", error);
    }
  }

  /** 把若干字段写回仪表盘配置的 strategy：看板挂件（floorplan_widgets）与自然光设置（floorplan_environment）共用。 */
  private saveStrategyFields(fields: Record<string, unknown>): Promise<void> {
    return this.strategyWriter.save(fields);
  }

  private showSaveError(key: TranslationKey, error: unknown): void {
    const hass = this.hass;
    if (!hass) return;
    const reason = error instanceof Error && error.message ? ` (${error.message})` : "";
    this.showTip({ text: `${localize(hass, key)}${reason}`, action: null });
  }

  // ---------------- 自然光 / 天气（3D「环境」面板） ----------------

  private environmentDirty(): boolean {
    return JSON.stringify(this.draftEnvironment) !== JSON.stringify(this.configEnvironment);
  }

  /** 写的是仪表盘配置：管理员才存得进去，其他人只能预览（见 canWriteDashboardConfig）。 */
  private canWriteDashboard(): boolean {
    return canWriteDashboardConfig(this.hass?.user);
  }

  private toggleEnvironment(): void {
    if (this.showEnvironment) {
      this.closeEnvironment();
      return;
    }
    this.showEnvironment = true;
    this.requestUpdate();
  }

  /** 收起面板：有没保存的改动就落盘一次（管理员）。只在收起时存，拖滑杆的过程中不存。 */
  private closeEnvironment(): void {
    if (!this.showEnvironment) return;
    this.showEnvironment = false;
    this.requestUpdate();
    if (this.environmentDirty()) void this.saveEnvironment();
  }

  private setEnvironmentMode(mode: EnvironmentMode): void {
    if (mode === this.draftEnvironment.mode) return;
    // 切到手动：拿当前看到的这组光当起点，切换瞬间画面不变
    this.draftEnvironment =
      mode === "manual" ? environmentDraftFromPreset(this.scene3d?.environment, readEnvironmentInput(this.hass)) : followHaEnvironment(this.draftEnvironment.outdoor);
    this.redrawEnvironment();
  }

  private setEnvironmentValue(key: "localHour" | "sunAzimuthDeg" | "sunElevationDeg" | "intensityScale", event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    if (!Number.isFinite(value)) return;
    // 时间是主控件：拖时间，太阳高度与方位按日出—正午—日落的轨迹跟着走（高度 / 方位滑杆是在这之上的微调）
    this.draftEnvironment =
      key === "localHour"
        ? manualEnvironmentAtTime(this.draftEnvironment, value)
        : manualEnvironmentConfig({ ...this.draftEnvironment, [key]: value });
    this.redrawEnvironment();
  }

  /** 时段快捷键：等同把时间滑杆拨到那一档，太阳高度 / 方位跟着回到该时刻的轨迹。 */
  private setEnvironmentTimePreset(preset: EnvironmentTimePreset): void {
    this.draftEnvironment = manualEnvironmentAtTime(this.draftEnvironment, preset.localHour);
    this.redrawEnvironment();
  }

  private setEnvironmentChoice(key: "weather" | "backdrop", value: EnvironmentWeather | EnvironmentBackdrop): void {
    this.draftEnvironment = manualEnvironmentConfig({ ...this.draftEnvironment, [key]: value });
    this.redrawEnvironment();
  }

  /** 户外环境与来源无关：跟随 HA 时也能换，换过的值照常随环境设置一起保存。 */
  private setOutdoor(value: OutdoorSetting): void {
    if ((this.draftEnvironment.outdoor ?? OUTDOOR_DEFAULT) === value) return;
    this.draftEnvironment =
      this.draftEnvironment.mode === "manual"
        ? manualEnvironmentConfig({ ...this.draftEnvironment, outdoor: value })
        : followHaEnvironment(value);
    this.redrawEnvironment();
  }

  /** 「恢复跟随 HA」：预览立刻回到 HA 推导的光；原来存的是手动就顺手落盘。 */
  private resetEnvironment(): void {
    // 户外环境不属于「光从哪来」，恢复之后保持不变
    this.draftEnvironment = followHaEnvironment(this.draftEnvironment.outdoor);
    this.redrawEnvironment();
    if (this.environmentDirty()) void this.saveEnvironment();
  }

  private async saveEnvironment(): Promise<void> {
    const hass = this.hass;
    // 写的是仪表盘配置（只有管理员能写）：成员的环境面板只做预览，收起、恢复都不落盘
    if (!hass?.callWS || !this.canWriteDashboard()) return;
    const config = this.draftEnvironment;
    try {
      await this.saveStrategyFields({ floorplan_environment: config });
      this.configEnvironment = config;
      this.requestUpdate();
    } catch (error) {
      this.showSaveError("floorplan.environment_save_failed", error);
    }
  }

  /** 改了环境草稿：立刻重摆灯光（场景与楼层几何都不重建），并刷新面板上的读数。 */
  private redrawEnvironment(): void {
    if (this.viewMode === "3d") this.draw3d();
    this.requestUpdate();
  }

  /** 面板上「夜间只影响天光」的提示按当前草稿算，场景还没建出来也能算。 */
  private environmentNight(): boolean {
    if (this.scene3d?.environment) return this.scene3d.environment.night;
    return resolveEnvironment(environmentInputFor(this.draftEnvironment, this.hass)).night;
  }

  // ---------------- 家庭看板（挂件抽屉） ----------------

  /** 打开抽屉并拉数据。三个浮层互斥：抽屉开着时点设备 / 点房间，先把抽屉收掉。 */
  private openWidgets(tab?: WidgetTab): void {
    if (tab) this.widgetTab = tab;
    this.closeSelection(false);
    this.clearTip();
    // 退场到一半又打开：直接复位，别让定时器把刚开的抽屉摘掉
    if (this.widgetCloseTimer) {
      window.clearTimeout(this.widgetCloseTimer);
      this.widgetCloseTimer = 0;
    }
    this.widgetClosing = false;
    this.widgetOpen = true;
    this.widgetFocusPending = true;
    this.requestUpdate();
    void this.loadWidgets();
  }

  /**
   * 关抽屉。默认播一段退场动画再摘节点；`immediate`（别的浮层要顶上来）立刻摘，
   * 不然两张面板会叠在同一个视口里。
   */
  private closeWidgets(restoreFocus = true, immediate = false): void {
    if (!this.widgetOpen) return;
    const target = this.sheetReturnFocus;
    this.sheetReturnFocus = null;
    if (restoreFocus && target && target.isConnected) target.focus({ preventScroll: true });
    if (immediate || this.widgetClosing) {
      this.removeWidgets();
      return;
    }
    this.widgetClosing = true;
    this.requestUpdate();
    this.widgetCloseTimer = window.setTimeout(() => this.removeWidgets(), WIDGET_CLOSE_MS);
  }

  private removeWidgets(): void {
    if (this.widgetCloseTimer) {
      window.clearTimeout(this.widgetCloseTimer);
      this.widgetCloseTimer = 0;
    }
    if (!this.widgetOpen) return;
    this.widgetOpen = false;
    this.widgetClosing = false;
    this.widgetError = null;
    this.requestUpdate();
  }

  /** 抽屉里的摄像头快照加载状态回报：img 的 load / error 回来时记一笔，占位才换得掉。 */
  private setCameraStatus(entityId: string, status: CameraStatus): void {
    if (this.widgetCameraStatus[entityId] === status) return;
    this.widgetCameraStatus = { ...this.widgetCameraStatus, [entityId]: status };
    this.requestUpdate();
  }

  private setWidgetTab(tab: WidgetTab): void {
    if (this.widgetTab === tab) return;
    this.widgetTab = tab;
    // 上一页的报错不该挂在下一页头上：「媒体不支持暂停」跟摄像头预览没关系
    this.widgetError = null;
    this.requestUpdate();
    // 切页不需要重新拉：数据都在内存里，摄像头快照按当前戳直接换图
  }

  /**
   * 拉挂件数据。
   *
   * 纯本地部分（天气实况、正在播放、摄像头、能源传感器）直接读 hass.states，零延迟；
   * 三个网络请求（预报 / 今日能耗 / 日志）各自吞错，任何一个失败都不影响其余。
   * 用自增的请求号防并发：用户连点刷新时，旧请求回来晚也不会盖掉新的。
   */
  private async loadWidgets(): Promise<void> {
    const request = (this.widgetRequest += 1);
    this.widgetLoading = true;
    this.widgetError = null;
    this.widgetCameraStamp = Date.now();
    // 新戳 = 新图：旧图的加载状态作废，占位重新出现直到新帧到手
    this.widgetCameraStatus = {};
    this.requestUpdate();

    const hass = this.hass;
    const weatherId = pickWeatherEntity(hass);
    const energy = listEnergySensors(hass);
    const energyItems = energy.filter((item) => item.kind === "energy");
    const [forecast, energyToday, events] = await Promise.all([
      weatherId ? fetchWeatherForecast(hass, weatherId) : Promise.resolve([]),
      // 单位一起给：kWh 与 Wh 的传感器混在一起时，今日合计要折成同一单位再加
      fetchEnergyToday(
        hass,
        energyItems.map((item) => item.entityId),
        Object.fromEntries(energyItems.map((item) => [item.entityId, item.unit]))
      ),
      fetchRecentEvents(hass)
    ]);
    if (request !== this.widgetRequest) return;

    this.widgetData = {
      weather: weatherId ? readWeatherNow(hass, weatherId) : null,
      forecast,
      media: listPlayingMedia(hass),
      cameras: listCameras(hass, this.widgetCameraStamp),
      energy,
      energyToday,
      events
    };
    this.widgetLoading = false;
    this.requestUpdate();
  }

  /** 抽屉里的媒体控制：走与设备浮层同一套服务调用，失败把原因写在抽屉里。 */
  private async callWidgetControl(entityId: string, spec: ServiceCallSpec): Promise<void> {
    const error = await runControlCall(this.hass, entityId, spec);
    if (!this.widgetOpen) return;
    this.widgetError = error;
    this.requestUpdate();
  }

  private renderWidgetDrawer(): Renderable {
    if (!this.widgetOpen) return nothing;
    return renderWidgetDrawer(
      this.hass,
      {
        tab: this.widgetTab,
        data: this.widgetData,
        loading: this.widgetLoading,
        cameraStamp: this.widgetCameraStamp,
        error: this.widgetError,
        drawerRef: this.widgetRef,
        cameraStatus: this.widgetCameraStatus,
        closing: this.widgetClosing,
        domId: this.widgetDomId
      },
      {
        onClose: () => this.closeWidgets(),
        onTab: (tab) => this.setWidgetTab(tab),
        onRefresh: () => void this.loadWidgets(),
        onCall: (entityId, spec) => void this.callWidgetControl(entityId, spec),
        // 原生详情是对话框，关掉就回到抽屉原地；先把抽屉收掉等于把用户赶出上下文
        onMoreInfo: (entityId) => fireMoreInfo(this, entityId),
        onOpenHistory: () => navigateToNativePath("/history"),
        onDismissError: () => {
          this.widgetError = null;
          this.requestUpdate();
        },
        onCameraStatus: (entityId, status) => this.setCameraStatus(entityId, status)
      }
    );
  }

  private showTip(tip: Tip): void {
    if (this.tipTimer) window.clearTimeout(this.tipTimer);
    this.tip = tip;
    this.tipTimer = window.setTimeout(() => this.clearTip(), TIP_TTL_MS);
    this.requestUpdate();
  }

  private clearTip(): void {
    if (this.tipTimer) window.clearTimeout(this.tipTimer);
    this.tipTimer = 0;
    if (!this.tip) return;
    this.tip = null;
    this.requestUpdate();
  }

  private dismissZoomHint(): void {
    if (!this.showZoomHint) return;
    this.showZoomHint = false;
    try {
      window.localStorage.setItem(ZOOM_HINT_KEY, "1");
    } catch {
      // 隐私模式下写不进去：这次会话里不再提示即可
    }
    this.requestUpdate();
  }

  // ---------------- 2D 视口：缩放 / 平移 ----------------

  /** 适配视图：整层刚好装进画布。它定义"100%"。 */
  /**
   * 适配视图：房间外框 + 留白。
   * fitView 自带 0.5m 留白，但顶上的尺寸标注（"19.1 m"）画在房间外 0.2m 处、文字再往上，
   * 刚好贴着视口上沿被裁掉半截——这里再让出一点，把标注完整包进来。
   */
  private fit2d(): CanvasView {
    const layer = this.activeLayer();
    const extent = layer ? layerExtent(layer) : null;
    const bounds = extent
      ? {
          minX: extent.minX - FIT_MARGIN_M,
          minY: extent.minY - FIT_MARGIN_M,
          maxX: extent.maxX + FIT_MARGIN_M,
          maxY: extent.maxY + FIT_MARGIN_M
        }
      : null;
    return fitView(bounds, this.renderSize);
  }

  private setView2d(next: CanvasView): void {
    this.view2d = keepInView(next, this.fit2d());
    this.dismissZoomHint();
    this.schedule2d();
  }

  /** 指针移动一秒上百次：合到动画帧里重绘，Lit 再快也不该跟着事件频率跑。 */
  private schedule2d(): void {
    if (this.renderFrame) return;
    this.renderFrame = requestAnimationFrame(() => {
      this.renderFrame = 0;
      this.requestUpdate();
    });
  }

  private currentView2d(): CanvasView | null {
    if (!(this.renderSize.w > 0)) return null;
    return this.view2d ?? this.fit2d();
  }

  private zoomPercent2d(): number {
    return zoomPercent(this.view2d ?? this.currentView2d() ?? DEFAULT_VIEW, this.fit2d());
  }

  private zoomBy2d(factor: number): void {
    const current = this.currentView2d();
    if (!current) return;
    this.setView2d(zoomCentered(current, factor, this.renderSize, this.fit2d()));
  }

  private stagePointerDown(event: PointerEvent): void {
    // 鼠标只有一根指针：按下时清掉可能残留的旧记录（上一次在窗口外松开）
    if (event.pointerType === "mouse") {
      if (event.button !== 0) return;
      this.pointers.clear();
    }
    this.closeMenu(false);
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const view = this.currentView2d();
    if (!view) return;
    if (this.pointers.size === 1) {
      this.pan2d = { x: event.clientX, y: event.clientY, view };
      this.panning2d = false;
      this.pinch2d = null;
      return;
    }
    // 第二根手指落下：进入捏合，以当前画面为基准
    const [a, b] = [...this.pointers.values()];
    this.pinch2d = {
      dist: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
      cx: (a.x + b.x) / 2,
      cy: (a.y + b.y) / 2,
      view
    };
    this.pan2d = null;
    this.panning2d = true;
  }

  private stagePointerMove(event: PointerEvent): void {
    const previous = this.pointers.get(event.pointerId);
    if (!previous) return;

    if (this.pinch2d && this.pointers.size >= 2) {
      this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const [a, b] = [...this.pointers.values()];
      const dist = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
      // 捏合 = 绕双指中点缩放；双指一起挪动的部分再按平移补上
      const zoomed = zoomAt(
        this.pinch2d.view,
        dist / this.pinch2d.dist,
        cx - rect.left,
        cy - rect.top,
        this.renderSize,
        this.fit2d()
      );
      this.view2d = keepInView(panBy(zoomed, cx - this.pinch2d.cx, cy - this.pinch2d.cy, this.renderSize), this.fit2d());
      this.afterGesture();
      return;
    }

    if (!this.pan2d) return;
    const dx = event.clientX - this.pan2d.x;
    const dy = event.clientY - this.pan2d.y;
    if (!this.panning2d) {
      if (Math.hypot(dx, dy) < DRAG_SLOP_PX) return;
      this.panning2d = true;
      // 真正开始拖了才接管指针：一按下就 capture 的话，click 的目标会变成舞台本身，设备就点不中了
      if (event.pointerType === "mouse") {
        (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
      }
    }
    this.view2d = keepInView(panBy(this.pan2d.view, dx, dy, this.renderSize), this.fit2d());
    this.afterGesture();
  }

  /**
   * 右键 = 视图菜单（复位视角 / 切换平面立体 / 家庭看板 / 编辑户型图）。
   *
   * 以前右键是"拖动平移"：右键在几乎所有应用里都是菜单，拿它平移既反直觉，
   * 又让"随手右键找功能"这条路走不通。平移交给 Shift + 拖动、中键、空格 + 拖动。
   */
  private openContextMenu(event: MouseEvent): void {
    event.preventDefault();
    const viewport = this.renderRoot.querySelector<HTMLElement>(".fp-viewport");
    if (!viewport) return;
    // 刚拖完视角的那一下右键不是在要菜单
    if (this.orbitMoved > DRAG_SLOP_PX) return;
    const rect = viewport.getBoundingClientRect();
    this.closeSelection(false);
    this.closeWidgets(false, true);
    this.clearTip();
    this.menuReturnFocus = this.focusReturnTarget();
    this.menuAt = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    this.menuFocusPending = true;
    this.requestUpdate();
  }

  private closeMenu(restoreFocus = true): void {
    if (!this.menuAt) return;
    this.menuAt = null;
    const target = this.menuReturnFocus;
    this.menuReturnFocus = null;
    if (restoreFocus && target && target.isConnected) target.focus({ preventScroll: true });
    this.requestUpdate();
  }

  /** 菜单里的键盘走位：上下键在条目间循环，Esc / Tab 收起。 */
  private menuKeydown(event: KeyboardEvent): void {
    const menu = this.menuRef.value;
    if (!menu) return;
    const items = [...menu.querySelectorAll<HTMLElement>(".fp-menu-item")];
    if (items.length === 0) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      this.closeMenu();
      return;
    }
    if (event.key === "Tab") {
      this.closeMenu(false);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement as HTMLElement);
    const step = event.key === "ArrowDown" ? 1 : -1;
    items[(current + step + items.length) % items.length].focus();
  }

  private renderContextMenu(): Renderable {
    if (!this.menuAt) return nothing;
    const is3d = this.viewMode === "3d";
    const items: Array<{ label: string; icon: string; run: () => void }> = [
      {
        label: localize(this.hass, "floorplan.menu_reset" as TranslationKey),
        icon: "mdi:fit-to-page-outline",
        run: () => this.resetView()
      },
      is3d
        ? {
            label: localize(this.hass, "floorplan.menu_to_2d" as TranslationKey),
            icon: "mdi:map-outline",
            run: () => this.setViewMode("2d")
          }
        : {
            label: localize(this.hass, "floorplan.menu_to_3d" as TranslationKey),
            icon: "mdi:cube-scan",
            run: () => this.setViewMode("3d")
          },
      {
        label: localize(this.hass, "widget.title" as TranslationKey),
        icon: "mdi:view-dashboard-outline",
        run: () => this.openWidgets()
      },
      {
        label: localize(this.hass, "floorplan.editor_entry" as TranslationKey),
        icon: "mdi:pencil-ruler",
        run: () => this.openEditor()
      }
    ];
    return html`<div
      class="fp-pop fp-menu"
      data-side="none"
      role="menu"
      aria-label=${localize(this.hass, "floorplan.menu" as TranslationKey)}
      ${ref(this.menuRef)}
      tabindex="-1"
      @keydown=${(event: KeyboardEvent) => this.menuKeydown(event)}
      @contextmenu=${(event: Event) => event.preventDefault()}
    >
      ${items.map(
        (item) => html`<button
          class="fp-menu-item"
          role="menuitem"
          @click=${() => {
            const run = item.run;
            this.closeMenu(false);
            run();
          }}
        >
          <ha-icon icon=${item.icon}></ha-icon>
          <span>${item.label}</span>
        </button>`
      )}
    </div>`;
  }

  private onSpaceDown = (event: KeyboardEvent): void => {
    if (event.code !== "Space" || this.spaceHeld) return;
    // 焦点在按钮 / 输入框上时空格归它们自己（点按钮、打空格）
    const target = event.target as HTMLElement | null;
    if (target?.closest?.("input, textarea, select, button, [contenteditable]:not([contenteditable='false'])")) return;
    this.spaceHeld = true;
    event.preventDefault();
  };

  private onSpaceUp = (event: KeyboardEvent): void => {
    if (event.code === "Space") this.spaceHeld = false;
  };

  private onSpaceRelease = (): void => {
    this.spaceHeld = false;
  };

  private afterGesture(): void {
    this.suppressClickUntil = performance.now() + 400;
    this.closeMenu(false);
    this.dismissZoomHint();
    this.schedule2d();
  }

  private stagePointerUp(event: PointerEvent): void {
    this.pointers.delete(event.pointerId);
    if (this.pointers.size === 0) {
      this.pan2d = null;
      this.pinch2d = null;
      this.panning2d = false;
      return;
    }
    // 双指抬起一根：剩下的那根接着当平移
    if (this.pointers.size === 1 && this.pinch2d) {
      const [rest] = [...this.pointers.values()];
      const view = this.view2d;
      this.pinch2d = null;
      this.pan2d = view ? { x: rest.x, y: rest.y, view } : null;
    }
  }

  /** 点在图的空白处 = 收起清单。点到房间/设备由它们自己的处理器接管。 */
  private stageClick(event: MouseEvent): void {
    if (this.clickSuppressed()) return;
    const target = event.target as Element | null;
    if (target?.closest?.(".fp-hit, .fp-fixture, .fp-opening, .fp-mark")) return;
    this.closeMenu(false);
    this.closeSelection();
    this.closeWidgets();
  }

  private stageWheel(event: WheelEvent): void {
    // 不阻止默认行为的话，页面会跟着滚——用户想放大户型，结果整页往上跑了
    event.preventDefault();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const { pending, applyNow } = accumulateWheel(
      this.wheelPending,
      wheelZoomFactor(event.deltaY, event.deltaMode),
      event.clientX - rect.left,
      event.clientY - rect.top
    );
    this.wheelPending = pending;
    if (!applyNow) return;
    this.wheelFrame = requestAnimationFrame(() => {
      this.wheelFrame = 0;
      this.applyWheel2d();
    });
  }

  private applyWheel2d(): void {
    const pending = this.wheelPending;
    this.wheelPending = null;
    const current = this.currentView2d();
    if (!pending || !current) return;
    // 触控板捏合同样走 wheel（带 ctrlKey）：这次滚轮没改变缩放就什么都不做
    if (Math.abs(Math.log(pending.factor)) < 1e-4) return;
    this.setView2d(zoomAt(current, pending.factor, pending.x, pending.y, this.renderSize, this.fit2d()));
  }

  private stageKeydown(event: KeyboardEvent): void {
    // 只响应画布自己拿到焦点时的按键；房间、设备上的 Enter/空格归它们自己
    if (event.target !== event.currentTarget) return;
    const key = event.key;
    if (key === "+" || key === "=") {
      event.preventDefault();
      this.zoomBy2d(ZOOM_BUTTON_STEP);
    } else if (key === "-" || key === "_") {
      event.preventDefault();
      this.zoomBy2d(1 / ZOOM_BUTTON_STEP);
    } else if (key === "0") {
      event.preventDefault();
      this.resetView();
    } else if (key.startsWith("Arrow")) {
      event.preventDefault();
      const current = this.currentView2d();
      if (!current) return;
      const step = 48;
      this.setView2d(
        panBy(
          current,
          key === "ArrowLeft" ? step : key === "ArrowRight" ? -step : 0,
          key === "ArrowUp" ? step : key === "ArrowDown" ? -step : 0,
          this.renderSize
        )
      );
    }
  }

  // ---------------- 3D 视口：旋转 / 缩放 / 平移 ----------------

  /**
   * 3D 视图由 three.js 画在 <canvas> 上，模板里只出画布；
   * 场景构建、相机摆位、渲染都在 updated() 里跑（render 可能被调用任意多次，
   * 在里面建 WebGL 上下文会立刻耗尽浏览器配额，表现为画布全黑）。
   */
  private render3d(layer: FloorplanGeometryLayer): Renderable {
    return html`<canvas
      class="fp-canvas3d"
      tabindex="0"
      aria-label=${localize(this.hass, "floorplan.title" as TranslationKey)}
      @pointerdown=${(event: PointerEvent) => this.canvasPointerDown(event)}
      @pointermove=${(event: PointerEvent) => this.canvasPointerMove(event)}
      @pointerup=${(event: PointerEvent) => this.canvasPointerUp(event)}
      @pointercancel=${(event: PointerEvent) => this.canvasPointerUp(event)}
      @lostpointercapture=${(event: PointerEvent) => this.pointers3d.delete(event.pointerId)}
      @pointerleave=${() => this.clearHover3d()}
      @wheel=${(event: WheelEvent) => this.canvasWheel(event)}
      @dblclick=${() => this.resetView()}
      @contextmenu=${(event: MouseEvent) => this.openContextMenu(event)}
      @click=${(event: MouseEvent) => this.pickIn3d(event)}
    ></canvas>${this.render3dMarks(layer)}`;
  }

  /**
   * 3D 状态徽标层：已绑定的设备、门窗各一枚，贴在模型正上方。
   *
   * 纯展示、不接指针事件（手势都留给画布），点击由 pickIn3d 按命中框代为转发。
   * 开着的灯不挂徽标：灯罩亮着就是状态。关着的灯罩和没绑灯的陈设长得一模一样，
   * 挂一枚空心点——"这里有盏灯、它是关的"，点一下就能开。
   */
  private render3dMarks(layer: FloorplanGeometryLayer): Renderable {
    const marks: Array<{ fixtureId: string; cls: string; text: string }> = [];
    // 设备浮层开着的那个在平面里有选中环，立体里同一 id 也给一枚：两视图指的是同一台设备
    const selected = this.selectedFixtureId();
    // 绑定实体与未绑定物件的本地状态在同一张表里：本地的灯亮了、门开了，徽标口径一致
    for (const [fixtureId, state] of this.furnitureStates(layer, false)) {
      const tail = `${fixtureId === selected ? " is-selected" : ""}${fixtureId === this.hoverFixtureId ? " is-hover" : ""}`;
      // 灯具失联（实体已被删）仍要亮出红「!」，所以只跳过正常在用的灯
      if (state.domain === "light" && state.available) {
        // 开着的灯不挂徽标（灯罩亮着就是状态），但被选中的那盏要有一圈选中环
        if (state.on) {
          if (fixtureId === selected) marks.push({ fixtureId, cls: `is-selected${fixtureId === this.hoverFixtureId ? " is-hover" : ""}`, text: "" });
          continue;
        }
        marks.push({ fixtureId, cls: `is-off${tail}`, text: "" });
        continue;
      }
      marks.push({ fixtureId, cls: `${markClassOf(state)}${tail}`, text: markTextOf(state) });
    }
    for (const [fixtureId, state] of this.openingStates([...layer.doors, ...layer.windows], false)) {
      marks.push({
        fixtureId,
        cls: `${markClassOf(state)}${fixtureId === selected ? " is-selected" : ""}${fixtureId === this.hoverFixtureId ? " is-hover" : ""}`,
        text: markTextOf(state)
      });
    }
    return html`<div class="fp-3d-marks" aria-hidden="true">
      ${marks.map((mark) =>
        mark.text
          ? html`<span class="fp-mark3d ${mark.cls}" data-fixture-id=${mark.fixtureId}>${mark.text}</span>`
          : html`<i class="fp-mark3d ${mark.cls}" data-fixture-id=${mark.fixtureId}></i>`
      )}
    </div>`;
  }

  /** 把徽标挪到各自锚点的屏幕投影上；在相机摆好之后调用，视角一变就得重排。 */
  private layout3dMarks(): void {
    const mod = this.sceneModule;
    const scene = this.scene3d;
    if (!mod || !scene) return;
    const canvas = this.renderRoot.querySelector<HTMLCanvasElement>(".fp-canvas3d");
    const anchors = this.sceneAnchors;
    if (!canvas || !anchors) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    this.markHits = [];
    // 房名牌先到先得（declutterLabels 已排好谁留谁让）：徽标绕开留在屏幕上的名牌，不再盖住房名
    const group = this.sceneGroup?.group;
    const obstacles: Array<{ fixtureId: string; x: number; y: number; w: number; h: number }> = group
      ? mod
          .labelRectsOf(group)
          .map((rect) => ({ fixtureId: "", x: rect.left, y: rect.top, w: rect.right - rect.left, h: rect.bottom - rect.top }))
      : [];
    // 徽标的占位矩形：锚点在上边中点（translate(-50%, -100%)），所以顶 = y − 高、左 = x − 半宽
    const clashAt = (x: number, y: number, w: number, h: number): boolean =>
      obstacles.some(
        (hit) =>
          x - w / 2 < hit.x + hit.w + MARK_GAP &&
          x + w / 2 > hit.x - MARK_GAP &&
          y - h < hit.y + hit.h + MARK_GAP &&
          y > hit.y - MARK_GAP
      );
    for (const el of this.renderRoot.querySelectorAll<HTMLElement>(".fp-mark3d")) {
      const anchor = anchors.get(el.dataset.fixtureId ?? "");
      // 场景还没建好、或锚点在相机背后：先藏起来，别留在上一帧的位置上
      if (!anchor || width < 1 || height < 1) {
        el.style.opacity = "0";
        continue;
      }
      const ndc = mod.projectToNdc(scene, anchor);
      const visible = ndc.z > -1 && ndc.z <= 1;
      el.style.opacity = visible ? "1" : "0";
      if (!visible) continue;
      const x = (ndc.x + 1) / 2 * width;
      let y = (1 - ndc.y) / 2 * height;
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      // 挨得近的设备徽标会叠成一团、还会压住房名：先贴锚点，不行就一格一格往上让（最多六格），
      // 上面让不开再往下让；都让不开就随它叠着——徽标宁可挤也不能不见了
      const stride = h + MARK_GAP;
      if (clashAt(x, y, w, h)) {
        let placed = false;
        for (let step = 1; step <= 6 && !placed; step += 1) {
          for (const offset of [-step * stride, step * stride]) {
            if (clashAt(x, y + offset, w, h)) continue;
            y += offset;
            placed = true;
            break;
          }
        }
      }
      el.style.transform = `translate(-50%, -100%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      const hit = { fixtureId: el.dataset.fixtureId ?? "", x: x - w / 2, y: y - h, w, h };
      this.markHits.push(hit);
      obstacles.push(hit);
    }
    // 选中浮层跟着物件走：相机一变就按新的投影重摆（立体视图的浮层每帧都在这里归位）
    if (this.selection) this.placePopoverNow();
    this.syncBoard();
    this.layoutBoard();
  }

  private hitMark3d(clientX: number, clientY: number, rect: DOMRect): string | null {
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const pad = 4;
    for (const hit of this.markHits) {
      if (x >= hit.x - pad && x <= hit.x + hit.w + pad && y >= hit.y - pad && y <= hit.y + hit.h + pad) {
        return hit.fixtureId;
      }
    }
    return null;
  }

  private canvasPointerDown(event: PointerEvent): void {
    if (event.pointerType === "mouse") {
      // 右键只开菜单（见 openContextMenu），不参与任何手势
      if (event.button === 2) return;
      if (event.button !== 0 && event.button !== 1) return;
      this.pointers3d.clear();
    }
    this.closeMenu(false);
    // 按下就是在做手势：悬停框和手形光标让位，松手后下一次移动再重新拾取
    this.clearHover3d();
    this.pointers3d.set(event.pointerId, { x: event.clientX, y: event.clientY });
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    this.orbitMoved = 0;
    if (this.pointers3d.size >= 2) {
      const [a, b] = [...this.pointers3d.values()];
      this.pinch3d = { dist: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)), zoom: this.zoom3d };
      this.orbit = null;
      this.pan3dDrag = null;
      return;
    }
    const wantsPan = event.shiftKey || event.button === 1 || this.spaceHeld;
    if (wantsPan) {
      this.pan3dDrag = { x: event.clientX, y: event.clientY };
      this.orbit = null;
      return;
    }
    this.orbit = { x: event.clientX, y: event.clientY, yaw: this.yawDeg, pitch: this.pitchDeg };
    this.pan3dDrag = null;
  }

  private canvasPointerMove(event: PointerEvent): void {
    const previous = this.pointers3d.get(event.pointerId);
    if (!previous) {
      // 没按下的鼠标移动 = 悬停：按帧合并做一次拾取（触控没有"悬停"，不做）
      if (event.pointerType === "mouse") this.scheduleHover3d(event);
      return;
    }

    if (this.pinch3d && this.pointers3d.size >= 2) {
      this.pointers3d.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const [a, b] = [...this.pointers3d.values()];
      const dist = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
      this.orbitMoved += Math.abs(dist - this.pinch3d.dist);
      const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
      this.zoom3dAt(
        pinchZoomFactor(this.pinch3d.zoom, this.zoom3d, this.pinch3d.dist, dist),
        (a.x + b.x) / 2 - rect.left,
        (a.y + b.y) / 2 - rect.top
      );
      return;
    }

    this.pointers3d.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const dx = event.clientX - previous.x;
    const dy = event.clientY - previous.y;
    this.orbitMoved += Math.abs(dx) + Math.abs(dy);

    if (this.pan3dDrag) {
      if (this.orbitMoved < DRAG_SLOP_PX) return;
      const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
      this.pan3d.x = clampPan3d(this.pan3d.x + dx / Math.max(1, rect.width), this.zoom3d);
      this.pan3d.y = clampPan3d(this.pan3d.y + dy / Math.max(1, rect.height), this.zoom3d);
      this.placeCamera3d();
      this.dismissZoomHint();
      return;
    }

    if (!this.orbit) return;
    // 0.5°/px：整屏横拉约转四分之一圈，手感与社区插件接近
    const yaw = (this.orbit.yaw - (event.clientX - this.orbit.x) * 0.5 + 360) % 360;
    const pitch = Math.min(
      ISO_PRESET.maxPitch,
      Math.max(ISO_PRESET.minPitch, this.orbit.pitch + (event.clientY - this.orbit.y) * 0.4)
    );
    this.yawDeg = Math.round(yaw);
    this.pitchDeg = Math.round(pitch);
    this.draw3d();
  }

  private canvasPointerUp(event: PointerEvent): void {
    const wasOrbiting = this.orbit !== null;
    this.pointers3d.delete(event.pointerId);
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
    if (this.pointers3d.size === 0) {
      this.orbit = null;
      this.pan3dDrag = null;
      this.pinch3d = null;
      // 滑杆数值要跟着更新
      if (wasOrbiting) {
        saveIsoViewConfig({ yaw: this.yawDeg, pitch: this.pitchDeg });
        this.requestUpdate();
      }
      return;
    }
    if (this.pointers3d.size === 1 && this.pinch3d) {
      const [rest] = [...this.pointers3d.values()];
      this.pinch3d = null;
      this.orbitMoved = DRAG_SLOP_PX * 2;
      this.orbit = { x: rest.x, y: rest.y, yaw: this.yawDeg, pitch: this.pitchDeg };
    }
  }

  private canvasWheel(event: WheelEvent): void {
    event.preventDefault();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.wheel3d.factor *= wheelZoomFactor(event.deltaY, event.deltaMode);
    this.wheel3d.x = event.clientX - rect.left;
    this.wheel3d.y = event.clientY - rect.top;
    if (!this.wheel3d.frame) {
      this.wheel3d.frame = requestAnimationFrame(() => {
        this.wheel3d.frame = 0;
        this.applyWheel3d();
      });
    }
  }

  private applyWheel3d(): void {
    const { factor, x, y } = this.wheel3d;
    this.wheel3d.factor = 1;
    this.zoom3dAt(factor, x, y);
  }

  /**
   * 以 (x, y)（相对画布）为锚点缩放。
   *
   * 锚点 = 光标下的地面点：缩放后把它挪回光标处，指针下面的内容就不会跑。
   * 纯推拉会把一切挤向画面中心，放大房间东南角时目标总往中间滑。
   */
  private zoom3dAt(factor: number, x: number, y: number): void {
    const mod = this.sceneModule;
    const scene = this.scene3d;
    const canvas = this.renderRoot.querySelector<HTMLCanvasElement>(".fp-canvas3d");
    if (!mod || !scene || !canvas || !(factor > 0)) return;
    const nextZoom = clampZoom3d(this.zoom3d * factor);
    if (nextZoom === this.zoom3d) return;
    this.dismissZoomHint();
    const rect = canvas.getBoundingClientRect();
    const anchor = mod.groundPointAt(scene, rect.left + x, rect.top + y, rect);
    const before = anchor ? mod.projectToNdc(scene, anchor) : null;
    this.zoom3d = nextZoom;
    // 平移上限随缩放收窄：缩小时超出的那部分平移被拉回来，缩到整层入画必然完整、居中
    this.pan3d = { x: clampPan3d(this.pan3d.x, this.zoom3d), y: clampPan3d(this.pan3d.y, this.zoom3d) };
    if (anchor && before) {
      // 平移对投影近似线性（锚点与注视点深度略有出入）：两轮就足够把偏差压到亚像素
      for (let pass = 0; pass < 2; pass += 1) {
        this.placeCamera3d(false);
        const after = mod.projectToNdc(scene, anchor);
        this.pan3d.x = clampPan3d(this.pan3d.x + (before.x - after.x) / 2, this.zoom3d);
        this.pan3d.y = clampPan3d(this.pan3d.y + (after.y - before.y) / 2, this.zoom3d);
      }
    }
    this.placeCamera3d();
    // 工具条上的百分比要跟着变
    this.requestUpdate();
  }

  private isCoarsePointer(): boolean {
    if (this.coarsePointer === null) {
      this.coarsePointer = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    }
    return this.coarsePointer;
  }

  /** 复位：2D 回到适配视图，3D 回到整层取景并撤销平移。 */
  private resetView(): void {
    if (this.viewMode === "3d") {
      this.zoom3d = 1;
      this.pan3d = { x: 0, y: 0 };
      this.draw3d();
    } else {
      this.view2d = null;
    }
    this.dismissZoomHint();
    this.requestUpdate();
  }

  private zoomBy(factor: number): void {
    if (this.viewMode !== "3d") {
      this.zoomBy2d(factor);
      return;
    }
    const canvas = this.renderRoot.querySelector<HTMLCanvasElement>(".fp-canvas3d");
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    this.zoom3dAt(factor, rect.width / 2, rect.height / 2);
  }

  /**
   * 3D 里点击：射线先拾设备（灯具、绑了实体的门窗），再拾房间地面。
   *
   * 拖拽位移超过阈值视为转视角/平移，不当点击——否则用户每转一次视角都会误开详情。
   */
  private pickIn3d(event: MouseEvent): void {
    if (this.orbitMoved > DRAG_SLOP_PX) return;
    const mod = this.sceneModule;
    const scene = this.scene3d;
    const layer = this.activeLayer();
    if (!mod || !scene || !this.sceneGroup || !layer) return;
    const canvas = this.renderRoot.querySelector<HTMLCanvasElement>(".fp-canvas3d");
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    // 徽标是设备在屏幕上最大、最好点的目标：先查徽标，再对模型做射线拾取
    const target: PickTarget = { point: { x: event.clientX, y: event.clientY }, rect: null };
    const markId = this.hitMark3d(event.clientX, event.clientY, rect);
    if (markId) {
      this.pickFixture(markId, target);
      return;
    }
    const fixtureId = mod.pickFixtureAt(scene, this.sceneGroup.group, event.clientX, event.clientY, rect);
    if (fixtureId) {
      const found = this.findFixture(layer, fixtureId);
      // 能不能点按与平面图同一条规则：绑了实体、或是灯具 / 电器 / 帘轨 / 有扇的门窗；
      // 不能点的（纯陈设、纯门洞）不在这里吞掉点击——落到下面的房间拾取
      if (found && this.isPickableFixture(found)) {
        this.pickFixture(fixtureId, target);
        return;
      }
    }
    const roomId = mod.pickRoomAt(scene, this.sceneGroup.group, event.clientX, event.clientY, rect);
    if (roomId) {
      const room = layer.rooms.find((candidate) => candidate.roomId === roomId);
      const world = room ? mod.groundPointAt(scene, event.clientX, event.clientY, rect) : null;
      this.openRoom(room ?? null, target, world ? { x: world.x, z: world.z } : null);
      return;
    }
    this.closeSelection();
    this.closeWidgets();
  }

  /**
   * 悬停拾取按帧合并：一帧之内只取最后一次 pointermove 的位置。
   * 每个事件都做射线求交会拖慢鼠标移动，而人眼只关心这一帧结束时指针下面是什么。
   */
  private scheduleHover3d(event: PointerEvent): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    this.hoverPick = { x: event.clientX - rect.left, y: event.clientY - rect.top, frame: 0 };
    if (this.viewMode !== "3d") return;
    this.hoverPick.frame = requestAnimationFrame(() => this.hover3d());
  }

  /** 悬停的那一件：徽标命中框优先，再对场景做射线求交；能不能点与点击同一条规则（不可点的不算悬停）。 */
  private hover3d(): void {
    const pick = this.hoverPick;
    this.hoverPick = null;
    const mod = this.sceneModule;
    const scene = this.scene3d;
    const group = this.sceneGroup?.group;
    const canvas = this.renderRoot.querySelector<HTMLCanvasElement>(".fp-canvas3d");
    const layer = this.activeLayer();
    if (!pick || !mod || !scene || !group || !canvas || !layer) return;
    const rect = canvas.getBoundingClientRect();
    const clientX = rect.left + pick.x;
    const clientY = rect.top + pick.y;
    let hovered: string | null = this.hitMark3d(clientX, clientY, rect);
    if (!hovered) {
      const hit = mod.pickFixtureAt(scene, group, clientX, clientY, rect);
      if (hit) {
        const found = this.findFixture(layer, hit);
        if (found && this.isPickableFixture(found)) hovered = hit;
      }
    }
    if (this.setHover3d(hovered)) this.placeCamera3d();
  }

  /** 清掉悬停（指针离开画布 / 按下做手势 / 场景销毁）：还没来得及做的这一帧拾取一并作废，不然离开后高亮框又会套回来。 */
  private clearHover3d(): void {
    if (this.hoverPick?.frame) cancelAnimationFrame(this.hoverPick.frame);
    this.hoverPick = null;
    if (this.hoverFixtureId !== null && this.scene3d) this.draw3d();
    this.setHover3d(null);
  }

  /**
   * 切换悬停对象：光标变手型、徽标亮起、高亮框套上去。
   * 直接改 DOM class 而不走 Lit 重渲染——悬停一秒能变几十次，整卡重绘会卡。
   * 返回有没有变化，变了才需要重画一帧 WebGL。
   */
  private setHover3d(fixtureId: string | null): boolean {
    if (this.viewMode !== "3d") fixtureId = null;
    if (fixtureId === this.hoverFixtureId) return false;
    this.hoverFixtureId = fixtureId;
    this.renderRoot
      .querySelector<HTMLCanvasElement>(".fp-canvas3d")
      ?.classList.toggle("is-hovering", fixtureId !== null);
    for (const el of this.renderRoot.querySelectorAll<HTMLElement>(".fp-mark3d")) {
      el.classList.toggle("is-hover", el.dataset.fixtureId === fixtureId);
    }
    return true;
  }

  /** 高亮框跟着悬停 / 选中走：选中框实、悬停框淡；同一件既悬停又选中时只留选中框。在 render 之前调。 */
  private syncHighlight3d(): void {
    const mod = this.sceneModule;
    const group = this.sceneGroup?.group;
    if (!mod || !group || !this.highlightHover || !this.highlightSelected) return;
    const boxes = mod.fixtureBoundsOf(group);
    const selected = this.selectedFixtureId();
    mod.fitFixtureHighlight(this.highlightSelected, selected ? (boxes.get(selected) ?? null) : null);
    const hover = this.hoverFixtureId !== null && this.hoverFixtureId !== selected ? this.hoverFixtureId : null;
    mod.fitFixtureHighlight(this.highlightHover, hover ? (boxes.get(hover) ?? null) : null);
  }

  // ---------------- 3D 场景 ----------------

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
        // 自然光：按 sun.sun 与天气实体布光；两者都没有时场景层自己退回「晴天正午」；
        // 「环境」面板切到手动时换成配置合成的输入
        this.scene3d = mod.createScene3d(canvas, palette, environmentInputFor(this.draftEnvironment, this.hass), { outdoor: true });
        // 天气动画只在画布位于视口内、系统没要求减少动效时跑
        this.watchSceneVisibility(canvas);
        this.scene3d.setMotionEnabled?.(!this.reduceMotion);
        // 悬停 / 选中高亮框：强调色取亮灯色，与 2D 选中环同一个色
        this.highlightHover = mod.createFixtureHighlight(palette.floorLit, "hover");
        this.highlightSelected = mod.createFixtureHighlight(palette.floorLit, "selected");
        this.scene3d.scene.add(this.highlightHover, this.highlightSelected);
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
    // 视角（yaw / pitch）不进 key：近墙降矮、立挺显隐由 applyWallView 在摆放相机时切换，转视角不重建
    // 绑定实体的状态 + 未绑定物件的本地快捷状态（拖动中的滑杆草稿不算：松手才重建）
    const states = new Map([
      ...this.furnitureStates(layer, false),
      ...this.openingStates([...layer.doors, ...layer.windows], false)
    ]);
    // 实体状态也要进 key：灯从关到开，3D 里灯罩要变亮、要长出一盏点光源，
    // 不重建几何就只能看见房间地面变色、灯具纹丝不动。
    // 本地状态没有 entityId，所以把物件 id 也带上，否则两件同为"开"的本地物件会撞 key。
    const entitySig = [...states.entries()]
      .map(([fixtureId, state]) => `${fixtureId}|${state.entityId}:${state.on ? 1 : 0}:${state.brightness ?? -1}:${state.hex}:${state.position ?? ""}`)
      .sort()
      .join(",");
    // 外观与几何的指纹也要进 key：以前只数「几间房」，改门的开启状态、换地板材质都不重建
    const layerKey = `${layer.docFloorId}|${[...litRoomIds].sort().join(",")}|${entitySig}|${appearanceSignature(layer)}`;
    if (!this.sceneGroup || this.sceneGroup.layerKey !== layerKey) {
      // 只移除上一层的 group 并释放它的几何/材质，灯光与相机保持不动
      // 旧组的近墙状态交给新组继承：灯亮了、门开了都会重建几何，不继承的话每重建一次墙面就跳一下
      const previousWallView = this.sceneGroup?.group.userData.wallView;
      if (this.sceneGroup) {
        this.scene3d.scene.remove(this.sceneGroup.group);
        this.sceneGroup.dispose();
      }
      // 房名传给 3D：地面上的 2D 文字搬到 WebGL 里必须走 Sprite，否则看不见房名
      const labels = new Map(
        layer.rooms.map((room) => [room.roomId, room.name || localize(this.hass, "floorplan.unassigned_room" as TranslationKey)])
      );
      const group = mod.buildFloorGroup(
        layer,
        palette,
        litRoomIds,
        labels,
        this.yawDeg,
        states,
        this.pitchDeg,
        undefined,
        previousWallView
      );
      // 建组时按当前是白天还是夜里定房名字色（之后由 setEnvironment 那一段跟着切）
      mod.applyLabelNight(group, this.scene3d.environment?.night === true);
      this.scene3d.scene.add(group);
      this.sceneAnchors = mod.collectFixtureAnchors(group);
      this.sceneGroup = {
        layerKey,
        group,
        dispose: () => mod.disposeObject3D(group)
      };
      // 户外（铺装围边、种植土、楼板阴影、地面平顶）按楼板尺寸摆（与楼板同一份包围盒）
      const extent = mod.layerExtent(layer);
      this.scene3d.setPlanSize?.(extent.maxX - extent.minX, extent.maxY - extent.minY);
    }

    // 自然光跟着 sun.sun / 天气 / 时段走（手动时跟着面板草稿走）。太阳高度取整到度、时间取整到小时：
    // 日常使用里几分钟才变一次，不会每帧重算，又足以让早晚的光照真的不一样。
    const env = environmentInputFor(this.draftEnvironment, this.hass);
    const envKey = environmentInputKey(env);
    if (envKey !== this.sceneEnvKey) {
      const preset = this.scene3d.setEnvironment?.(env);
      this.sceneEnvKey = envKey;
      // 太阳落山 / 升起：没开灯房间的房名换成浅字 / 换回深字
      if (this.sceneGroup && preset) mod.applyLabelNight(this.sceneGroup.group, preset.night);
    }

    // 灯具点光源：按房间亮灯状态重建，切楼层/开关灯都要跟着变。
    // 自然光预设里"室内灯该多暖"也进 key：太阳落山后重建一遍，灯色跟着变暖
    const warmth = Math.round((this.scene3d.indoorWarmth ?? 0) * 20);
    const lightKey = `${layerKey}|w${warmth}|${layer.rooms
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
      this.scene3d.lights.add(mod.buildRoomLights(layer, info, undefined, warmth / 20));
      this.sceneLightsKey = lightKey;
    }

    this.placeCamera3d();
    this.syncSceneAnimation();
  }

  /**
   * 摆相机并渲染：先按整层取景（= 100%），再叠加用户的缩放与平移。
   * 取景每次重算而不是缓存——视角、画布宽高比、楼层任一变了，"刚好装下"的视距都跟着变。
   */
  private placeCamera3d(render = true): void {
    const mod = this.sceneModule;
    const scene = this.scene3d;
    const viewport = this.renderRoot.querySelector<HTMLElement>(".fp-viewport");
    const layer = this.activeLayer();
    if (!mod || !scene || !viewport || !layer) return;
    const rect = viewport.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    scene.renderer.setSize(width, height, false);
    const fit = mod.positionCamera(scene.camera, layer, this.yawDeg, this.pitchDeg, width / height);
    mod.applyCameraView(scene.camera, fit, this.yawDeg, this.pitchDeg, this.zoom3d, this.pan3d.x, this.pan3d.y);
    // 近墙降矮（可在视角控制条关掉）、立挺显隐跟着当前视角走（只切显隐，见 applyWallView）
    if (this.sceneGroup) mod.applyWallView(this.sceneGroup.group, this.yawDeg, this.pitchDeg, undefined, this.lowerNearWalls);
    // 房名名牌按屏幕位置让位：低角度时后排名牌不再压到前排上
    if (this.sceneGroup) mod.declutterLabels(scene.camera, this.sceneGroup.group, { width, height });
    this.syncHighlight3d();
    if (render) this.renderScene3d();
    this.layout3dMarks();
  }

  /** 出一帧静止画面（交互 / 重建之后）。场景带户外环境时顺带按相机更新天空、雾与云的朝向。 */
  private renderScene3d(): void {
    const scene = this.scene3d;
    if (!scene) return;
    if (scene.render) scene.render(0);
    else scene.renderer.render(scene.scene, scene.camera);
  }

  /** 观测 3D 画布在不在视口里：滚出去就停掉天气动画，滚回来接着画。 */
  private watchSceneVisibility(canvas: HTMLCanvasElement): void {
    if (this.sceneObserver || typeof IntersectionObserver === "undefined") return;
    this.sceneObserver = new IntersectionObserver((entries) => {
      const onscreen = entries.some((entry) => entry.isIntersecting);
      if (onscreen === this.sceneOnscreen) return;
      this.sceneOnscreen = onscreen;
      if (onscreen) this.syncSceneAnimation();
      else this.stopSceneAnimation();
    });
    this.sceneObserver.observe(canvas);
  }

  /** 当前环境要不要连续动画：天气带云 / 雨 / 雪，且系统没有要求减少动效。 */
  private weatherAnimating(): boolean {
    return this.scene3d?.animated === true && !this.reduceMotion;
  }

  /**
   * 场景需要连续动画时才跑帧：扇叶在转，或天气带云 / 雨 / 雪——
   * 平时 3D 是静止的（只在交互时重画），不该为一件关着的风扇或晴天常驻渲染。
   * 卡片滚出视口时停帧。天气动画按内容限帧（雨雪约 30fps、只有云约 12fps）且不重画阴影贴图，
   * 软件渲染下也跟得上；扇叶照旧每帧。
   */
  private syncSceneAnimation(): void {
    const scene = this.scene3d;
    const mod = this.sceneModule;
    const group = this.sceneGroup?.group;
    const active = !!scene && !!mod && !!group && this.viewMode === "3d" && this.sceneOnscreen;
    if (!active || !(mod.hasSpinning(group) || this.weatherAnimating())) {
      this.stopSceneAnimation();
      return;
    }
    if (this.spinFrame !== null || this.spinTimer !== 0) return;
    let spinning = mod.hasSpinning(group);
    let last = performance.now();
    const tick = (now: number): void => {
      this.spinFrame = null;
      // 期间切回 2D / 销毁了场景 / 滚出视口：这一帧不再画
      const current = this.sceneGroup?.group;
      if (!current || this.scene3d !== scene || this.viewMode !== "3d" || !this.sceneOnscreen) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      // 风扇可能在天气动画跑着的时候才开：每帧都看一眼当前组里有没有在转的扇叶
      spinning = spinning ? mod.advanceSpinners(current, dt) : mod.hasSpinning(current);
      const weather = this.weatherAnimating();
      if (!(spinning || weather)) return;
      if (scene.render) scene.render(dt, spinning);
      else scene.renderer.render(scene.scene, scene.camera);
      // 帧间隔 = 目标间隔 − 这一帧已经花掉的时间（提交耗时）；扇叶每帧，不等
      const target = spinning ? 0 : scene.precipitating ? 33 : 80;
      const wait = target - (performance.now() - now);
      if (wait <= 4) {
        this.spinFrame = requestAnimationFrame(tick);
        return;
      }
      this.spinTimer = window.setTimeout(() => {
        this.spinTimer = 0;
        this.spinFrame = requestAnimationFrame(tick);
      }, wait);
    };
    this.spinFrame = requestAnimationFrame(tick);
  }

  private stopSceneAnimation(): void {
    if (this.spinFrame !== null) cancelAnimationFrame(this.spinFrame);
    if (this.spinTimer !== 0) clearTimeout(this.spinTimer);
    this.spinFrame = null;
    this.spinTimer = 0;
  }

  private disposeScene(): void {
    this.stopSceneAnimation();
    this.sceneObserver?.disconnect();
    this.sceneObserver = null;
    this.sceneOnscreen = true;
    this.sceneGroup?.dispose();
    this.sceneGroup = null;
    this.sceneAnchors = null;
    this.markHits = [];
    for (const highlight of [this.highlightHover, this.highlightSelected]) {
      if (!highlight) continue;
      this.scene3d?.scene.remove(highlight);
      this.sceneModule?.disposeObject3D(highlight);
    }
    this.highlightHover = null;
    this.highlightSelected = null;
    if (this.hoverPick?.frame) cancelAnimationFrame(this.hoverPick.frame);
    this.hoverPick = null;
    this.setHover3d(null);
    this.scene3d?.lights.clear();
    this.sceneLightsKey = "";
    this.sceneEnvKey = "";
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
    // 环境面板只在立体视图里有入口：切回平面前先收起（有没保存的改动顺带落盘一次）
    if (mode !== "3d") this.closeEnvironment();
    // 选中浮层跨视图保留：同一件东西在平面 / 立体里是同一个 id，新视图画好后浮层重新贴回去——
    // 用户切到立体看一眼位置，再切回来还在操作它。锚点按视图重新解析，不需要额外标记。
    this.closeWidgets(false, true);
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

  /** 「面向我的墙变矮」开关：偏好存浏览器本地（同一台设备上的习惯，不写仪表盘配置），开着时面向相机的墙降成矮墙。 */
  private toggleNearWalls(): void {
    this.lowerNearWalls = !this.lowerNearWalls;
    saveNearWallsPref(this.lowerNearWalls);
    const mod = this.sceneModule;
    if (this.viewMode === "3d" && mod && this.sceneGroup) {
      mod.applyWallView(this.sceneGroup.group, this.yawDeg, this.pitchDeg, undefined, this.lowerNearWalls);
      this.draw3d();
    }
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
    // 上一层的缩放/平移对新楼层没有意义
    this.view2d = null;
    this.zoom3d = 1;
    this.pan3d = { x: 0, y: 0 };
    // 选中的东西属于上一层：换层后它不在图上，浮层跟着收掉
    this.closeSelection(false);
    this.closeWidgets(false, true);
    this.requestUpdate();
  }

  private toggleControls(): void {
    this.showControls = !this.showControls;
    this.requestUpdate();
  }

  // ---------------- 卡壳 ----------------

  private visibleLayers(): FloorplanGeometryLayer[] {
    return this.layers?.filter((layer) => layer.rooms.length > 0) ?? [];
  }

  private hintKey(): TranslationKey {
    const touch = this.isCoarsePointer();
    if (this.viewMode === "3d") return (touch ? "floorplan.hint_touch_3d" : "floorplan.hint_3d") as TranslationKey;
    return (touch ? "floorplan.hint_touch_2d" : "floorplan.hint") as TranslationKey;
  }

  private renderLegend(): TemplateResult {
    return html`<div class="fp-legend">
      <span><i class="on"></i>${localize(this.hass, "floorplan.legend_on" as TranslationKey)}</span>
      <span><i></i>${localize(this.hass, "floorplan.legend_off" as TranslationKey)}</span>
    </div>`;
  }

  /** 楼层切换：2D/3D 共用，单层时不出现在工具条上。每枚 chip 带这一层的缩略轮廓（多层预览）。 */
  private renderFloorChips(layers: FloorplanGeometryLayer[]): Renderable {
    if (layers.length <= 1) return nothing;
    const index = Math.min(this.activeFloor, layers.length - 1);
    return html`<div class="fp-floors" role="tablist" aria-label=${localize(this.hass, "floorplan.floor_label" as TranslationKey)}>
      ${layers.map((layer, i) => {
        const mini = floorMiniPath(layer);
        const label = this.floorLabel(layer);
        return html`<button
          class="fp-chip fp-floor${i === index ? " on" : ""}"
          role="tab"
          aria-selected=${i === index ? "true" : "false"}
          data-floor-index=${i}
          title=${label}
          @click=${() => this.setFloor(i)}
        >
          ${mini
            ? html`<svg class="fp-floor-mini" viewBox="0 0 28 20" aria-hidden="true"><path d=${mini}></path></svg>`
            : nothing}
          <span>${label}</span>
        </button>`;
      })}
    </div>`;
  }

  /** 缩放控件：2D/3D 共用；中间的百分比点一下回到适配视图。 */
  private renderZoomControl(): TemplateResult {
    const percent = this.viewMode === "3d" ? Math.round(this.zoom3d * 100) : this.zoomPercent2d();
    const zoomOut = localize(this.hass, "floorplan.zoom_out" as TranslationKey);
    const zoomIn = localize(this.hass, "floorplan.zoom_in" as TranslationKey);
    const reset = localize(this.hass, "floorplan.reset_view" as TranslationKey, { zoom: percent });
    return html`<div class="fp-zoomctl" role="group" aria-label=${localize(this.hass, "floorplan.group_zoom" as TranslationKey)}>
      <button
        class="fp-zbtn"
        aria-label=${zoomOut}
        title=${zoomOut}
        ?disabled=${percent <= 100}
        @click=${() => this.zoomBy(1 / ZOOM_BUTTON_STEP)}
      >
        −
      </button>
      <button class="fp-zpct" aria-label=${reset} title=${reset} @click=${() => this.resetView()}>${percent}%</button>
      <button class="fp-zbtn" aria-label=${zoomIn} title=${zoomIn} @click=${() => this.zoomBy(ZOOM_BUTTON_STEP)}>+</button>
    </div>`;
  }

  /**
   * 工具条按"在做什么"分三组：视图（平面 / 立体 + 楼层）、工具（看板 + 视角控制 + 环境）、缩放。
   * 组内紧挨、组间一道细分隔线；窄卡换行时按组整体换，不会把楼层从视图开关旁边拆走。
   */
  private renderToolbar(layers: FloorplanGeometryLayer[]): TemplateResult {
    return html`<div class="fp-toolbar" part="toolbar">
      <div class="fp-tool-group" role="group" aria-label=${localize(this.hass, "floorplan.group_view" as TranslationKey)}>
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
      </div>
      <div class="fp-spacer"></div>
      <div class="fp-tool-group" role="group" aria-label=${localize(this.hass, "floorplan.group_tools" as TranslationKey)}>
        ${this.renderBoardButton()}
        ${this.renderWidgetButton()}
        ${this.viewMode === "3d"
          ? html`<button
              class="fp-toggle"
              aria-expanded=${this.showControls ? "true" : "false"}
              title=${localize(this.hass, "floorplan.view_control" as TranslationKey)}
              @click=${() => this.toggleControls()}
            >
              <ha-icon icon="mdi:rotate-3d"></ha-icon>
              <span>${localize(this.hass, "floorplan.view_control" as TranslationKey)}</span>
            </button>
               <button
                 class="fp-toggle"
                 data-environment-toggle
                 aria-expanded=${this.showEnvironment ? "true" : "false"}
                 title=${localize(this.hass, "floorplan.environment" as TranslationKey)}
                 @click=${() => this.toggleEnvironment()}
               >
                 <ha-icon icon="mdi:weather-sunny"></ha-icon>
                 <span>${localize(this.hass, "floorplan.environment" as TranslationKey)}</span>
               </button>`
          : nothing}
      </div>
      <span class="fp-tool-divider" aria-hidden="true"></span>
      ${this.renderZoomControl()}
    </div>`;
  }

  /** 「自定义看板」开关：进入后每个挂件可拖、可改大小 / 视图、可删，左侧出添加面板。 */
  private renderBoardButton(): TemplateResult | typeof nothing {
    // 改摆位要写仪表盘配置：Home Assistant 同样不给普通用户编辑看板的入口，这里保持一致
    if (!this.canWriteDashboard()) return nothing;
    const on = this.boardEdit;
    const label = localize(this.hass, (on ? "floorplan.board_done" : "floorplan.board_edit") as TranslationKey);
    return html`<button
      class="fp-toggle"
      data-board-toggle
      aria-label=${label}
      aria-expanded=${on ? "true" : "false"}
      title=${label}
      @click=${() => this.onBoardEdit(new CustomEvent("board-edit", { detail: { edit: !on } }))}
    >
      <ha-icon icon=${on ? "mdi:check" : "mdi:widgets-outline"}></ha-icon>
      <span>${label}</span>
    </button>`;
  }

  /** 家庭看板入口：与「视角控制」同一种胶囊按钮，打开后与房间清单 / 设备浮层互斥。 */
  private renderWidgetButton(): TemplateResult {
    const label = localize(this.hass, "widget.title" as TranslationKey);
    return html`<button
      class="fp-toggle"
      data-widget-toggle
      aria-label=${label}
      aria-expanded=${this.widgetOpen ? "true" : "false"}
      title=${label}
      @click=${() => (this.widgetOpen ? this.closeWidgets() : this.openWidgets())}
    >
      <ha-icon icon="mdi:view-dashboard-outline"></ha-icon>
      <span>${label}</span>
    </button>`;
  }

  private renderViewbar(): Renderable {
    if (this.viewMode !== "3d" || !this.showControls) return nothing;
    const active = matchedViewPreset(this.yawDeg, this.pitchDeg);
    const chip = (preset: IsoViewPreset, key: TranslationKey) => html`
      <button class=${`fp-chip ${active === preset ? "on" : ""}`} aria-pressed=${active === preset ? "true" : "false"} @click=${() => this.applyPreset(preset)}>
        ${localize(this.hass, key)}
      </button>
    `;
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
        ${chip("iso", "floorplan.preset_iso")}
        ${chip("top", "floorplan.preset_top")}
        ${chip("elevation", "floorplan.preset_elevation")}
      </div>
      <button
        class=${"fp-chip fp-near-walls" + (this.lowerNearWalls ? " on" : "")}
        data-near-walls
        aria-pressed=${this.lowerNearWalls ? "true" : "false"}
        title=${localize(this.hass, "floorplan.near_walls_hint")}
        @click=${() => this.toggleNearWalls()}
      >
        ${localize(this.hass, "floorplan.near_walls_toggle")}
      </button>
    </div>`;
  }

  /**
   * 「环境」面板（仅 3D 展开）：来源、时间 / 太阳高度与方位 / 强度滑杆、天气与天空、保存。
   * 拖动只改内存里的草稿并实时预览；点「保存」或收起面板才写进 dashboard 配置。
   */
  private renderEnvironmentBar(): Renderable {
    if (this.viewMode !== "3d" || !this.showEnvironment) return nothing;
    const t = (key: TranslationKey) => localize(this.hass, key);
    const manual = this.draftEnvironment.mode === "manual";
    const dirty = this.environmentDirty();
    return html`<div class="fp-envbar" part="environment">
      <div class="fp-envbar-row">
        <span class="fp-envbar-label">${t("floorplan.environment_source")}</span>
        <div class="fp-seg" role="group" aria-label=${t("floorplan.environment_source")}>
          <button class=${manual ? "" : "on"} aria-pressed=${manual ? "false" : "true"} @click=${() => this.setEnvironmentMode("ha")}>
            ${t("floorplan.environment_follow_ha")}
          </button>
          <button class=${manual ? "on" : ""} aria-pressed=${manual ? "true" : "false"} @click=${() => this.setEnvironmentMode("manual")}>
            ${t("floorplan.environment_manual")}
          </button>
        </div>
      </div>
      ${this.renderOutdoorRow()}
      ${manual ? this.renderManualEnvironment(this.draftEnvironment) : nothing}
      <div class="fp-envbar-actions">
        ${manual
          ? html`<button class="fp-chip" @click=${() => this.resetEnvironment()}>${t("floorplan.environment_reset")}</button>`
          : nothing}
        ${!this.canWriteDashboard()
          ? html`<span class="fp-envbar-hint">${t("floorplan.environment_preview_only")}</span>`
          : dirty || manual
            ? html`<button class="fp-chip fp-envbar-save" ?disabled=${!dirty} @click=${() => void this.saveEnvironment()}>
                ${t("floorplan.environment_save")}
              </button>`
            : nothing}
      </div>
    </div>`;
  }

  /** 户外环境一行：与来源无关，两种模式都显示。 */
  private renderOutdoorRow(): TemplateResult {
    const t = (key: TranslationKey) => localize(this.hass, key);
    const current = this.draftEnvironment.outdoor ?? OUTDOOR_DEFAULT;
    return html`<div class="fp-envbar-row">
      <span class="fp-envbar-label">${t("floorplan.environment_outdoor")}</span>
      <div class="fp-presets" role="group" aria-label=${t("floorplan.environment_outdoor")}>
        ${OUTDOOR_SETTINGS.map((value) => {
          const on = value === current;
          return html`<button
            class="fp-chip${on ? " on" : ""}"
            aria-pressed=${on ? "true" : "false"}
            data-outdoor=${value}
            @click=${() => this.setOutdoor(value)}
          >
            ${t(ENVIRONMENT_OUTDOOR_LABELS[value])}
          </button>`;
        })}
      </div>
    </div>`;
  }

  /** 手动模式的滑杆与 chips；滑杆的范围 / 步进与清洗用的是同一组常量。 */
  private renderManualEnvironment(draft: ManualEnvironmentValues): TemplateResult {
    const t = (key: TranslationKey) => localize(this.hass, key);
    const limits = ENVIRONMENT_LIMITS;
    // 夜里太阳在地平线下：高度 / 方位拖了也不会变亮，索性关掉，提示里告诉用户先把时间拖到白天
    const night = this.environmentNight();
    const slider = (
      key: "localHour" | "sunElevationDeg" | "sunAzimuthDeg" | "intensityScale",
      label: TranslationKey,
      output: string,
      disabled = false
    ) => html`
      <label class="fp-slider">
        <span>${t(label)}</span>
        <input
          type="range"
          min="${limits[key].min}"
          max="${limits[key].max}"
          step="${limits[key].step}"
          .value=${String(draft[key] ?? limits[key].min)}
          aria-label=${t(label)}
          ?disabled=${disabled}
          @input=${(event: Event) => this.setEnvironmentValue(key, event)}
        />
        <output>${output}</output>
      </label>
    `;
    const chips = <T extends EnvironmentWeather | EnvironmentBackdrop>(
      key: "weather" | "backdrop",
      label: TranslationKey,
      values: readonly T[],
      labels: Record<T, TranslationKey>
    ) => html`
      <div class="fp-envbar-row">
        <span class="fp-envbar-label">${t(label)}</span>
        <div class="fp-presets" role="group" aria-label=${t(label)}>
          ${values.map((value) => {
            const current = (key === "weather" ? draft.weather : draft.backdrop) === value;
            return html`<button
              class="fp-chip${current ? " on" : ""}"
              aria-pressed=${current ? "true" : "false"}
              @click=${() => this.setEnvironmentChoice(key, value)}
            >
              ${t(labels[value])}
            </button>`;
          })}
        </div>
      </div>
    `;
    // 时段高亮按半点对齐（滑杆步进 0.5h），用户再微调过时间就不高亮任何一档
    const presetHour = Math.round((draft.localHour ?? 0) * 2) / 2;
    return html`
      ${slider("localHour", "floorplan.environment_time", formatEnvironmentClock(draft.localHour ?? 0))}
      <div class="fp-envbar-row">
        <span class="fp-envbar-label">${t("floorplan.environment_time_presets")}</span>
        <div class="fp-presets" role="group" aria-label=${t("floorplan.environment_time_presets")}>
          ${ENVIRONMENT_TIME_PRESETS.map((preset) => {
            const current = preset.localHour === presetHour;
            return html`<button
              class="fp-chip${current ? " on" : ""}"
              aria-pressed=${current ? "true" : "false"}
              title=${formatEnvironmentClock(preset.localHour)}
              @click=${() => this.setEnvironmentTimePreset(preset)}
            >
              ${t(ENVIRONMENT_TIME_LABELS[preset.id])}
            </button>`;
          })}
        </div>
      </div>
      ${slider("sunElevationDeg", "floorplan.environment_sun_elevation", `${Math.round(draft.sunElevationDeg ?? 0)}°`, night)}
      ${slider("sunAzimuthDeg", "floorplan.environment_sun_azimuth", `${Math.round(draft.sunAzimuthDeg ?? 0)}°`, night)}
      ${slider("intensityScale", "floorplan.environment_intensity", `${Math.round((draft.intensityScale ?? 1) * 100)}%`)}
      ${chips("weather", "floorplan.environment_weather", ENVIRONMENT_WEATHER_CHIPS, ENVIRONMENT_WEATHER_LABELS)}
      ${chips("backdrop", "floorplan.environment_backdrop", ENVIRONMENT_BACKDROPS, ENVIRONMENT_BACKDROP_LABELS)}
      ${night ? html`<p class="fp-envbar-hint">${t("floorplan.environment_night_weather_hint")}</p>` : nothing}
    `;
  }

  /** 楼层显示名：关联了 HA 楼层用它的名字；否则把文档里的 f1/f2 说成「1 层」，不把内部 id 摆给用户看。 */
  private floorLabel(layer: FloorplanGeometryLayer): string {
    if (layer.haFloorName) return layer.haFloorName;
    const indexed = /^f(\d+)$/.exec(layer.docFloorId);
    if (indexed?.[1]) {
      return localize(this.hass, "floorplan.floor_indexed" as TranslationKey, { index: Number(indexed[1]) });
    }
    return layer.docFloorId;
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
      <span>${this.floorLabel(layer)}</span>
    </div>`;
  }

  private render2d(layer: FloorplanGeometryLayer, glowId: string): Renderable {
    // 首帧还没量到画布宽度：先出空舞台，updated() 量完会立刻重绘
    if (!(this.renderSize.w > 0)) return html`<div class="fp-stage"></div>`;
    const fit = this.fit2d();
    const view = this.currentView2d() ?? fit;
    return html`<div
      class="fp-stage"
      tabindex="0"
      role="group"
      aria-label=${localize(this.hass, "floorplan.title" as TranslationKey)}
      @pointerdown=${(event: PointerEvent) => this.stagePointerDown(event)}
      @pointermove=${(event: PointerEvent) => this.stagePointerMove(event)}
      @pointerup=${(event: PointerEvent) => this.stagePointerUp(event)}
      @pointercancel=${(event: PointerEvent) => this.stagePointerUp(event)}
      @wheel=${(event: WheelEvent) => this.stageWheel(event)}
      @dblclick=${() => this.resetView()}
      @contextmenu=${(event: MouseEvent) => this.openContextMenu(event)}
      @keydown=${(event: KeyboardEvent) => this.stageKeydown(event)}
      @click=${(event: MouseEvent) => this.stageClick(event)}
    >${renderFloorplan2d({
      layer,
      glowId,
      hass: this.hass,
      renderWidthPx: this.renderSize.w,
      view,
      fitWidthMeters: fit.w,
      stats: (areaId: string | null) => this.roomStats(areaId),
      labelScale: this.doc?.labelScale,
      labelMode: this.doc?.labelMode,
      onOpenRoom: (room, target) => this.openRoom(room, target),
      // 平面图把拖动中的滑杆草稿也折进去：拖门 / 窗 / 帘的滑杆时扇与比例条实时跟
      furnitureStates: this.furnitureStates(layer, true),
      doorStates: this.openingStates(layer.doors, true),
      windowStates: this.openingStates(layer.windows, true),
      selectedId: this.selectedFixtureId(),
      selectedRoomId: this.selection?.kind === "room" ? this.selection.room.roomId : null,
      onPickFixture: (fixtureId: string, target: PickTarget) => this.pickFixture(fixtureId, target)
    })}</div>`;
  }

  /** 区域里的全部实体（所有域，不限灯光）：能控制的排前面，其余按名称。 */
  private sheetRows(areaId: string): SheetRow[] {
    const states = this.hass?.states ?? {};
    const rows: SheetRow[] = [];
    for (const entityId of this.roomEntityIds(areaId)) {
      const entity = states[entityId];
      if (!entity) continue;
      const state = typeof entity.state === "string" ? entity.state : "";
      const attributes = entity.attributes ?? {};
      const unit = attributes.unit_of_measurement;
      const brightness = entityId.startsWith("light.") ? brightnessOf(entityId, states) : null;
      // 清单里"亮着/开着"只对能控制的域有意义：传感器显示成"关"会误导
      const controllable = entityId.split(".")[0] in SHEET_DOMAIN_RANK && SHEET_DOMAIN_RANK[entityId.split(".")[0]] < 3;
      rows.push({
        entityId,
        name: entityName(entity),
        state,
        unit: typeof unit === "string" ? unit : "",
        available: isAvailable(entity),
        on: controllable && !(state === "off" || state === "closed" || state === "unlocked" || state === "not_home"),
        brightness
      });
    }
    const rank = (row: SheetRow): number => SHEET_DOMAIN_RANK[row.entityId.split(".")[0]] ?? 2;
    return rows.sort((left, right) => rank(left) - rank(right) || left.name.localeCompare(right.name, "zh-Hans-CN"));
  }

  private renderTip(): Renderable {
    const tip = this.tip;
    if (!tip) return nothing;
    const closeLabel = localize(this.hass, "floorplan.close" as TranslationKey);
    const action = tip.action;
    return html`<div class="fp-tip" role="status">
      <span>${tip.text}</span>
      ${action
        ? html`<button
            class="fp-tip-action"
            @click=${() => {
              this.clearTip();
              action.run();
            }}
          >
            ${action.label}
          </button>`
        : nothing}
      <button class="fp-iconbtn" aria-label=${closeLabel} title=${closeLabel} @click=${() => this.clearTip()}>
        ${closeIcon}
      </button>
    </div>`;
  }

  override render(): Renderable {
    // 首次加载还没回来：先出同样的壳子（标题 + 载入中），避免"还没有户型图"闪一下再跳成户型图
    if (this.layers !== null && !this.activeLayer()) {
      // 无户型文档时降级为 L1 灯光平面卡（按区域分组的清单），避免整块视图空白
      return html`<yeelight-dashboard-floorplan-card .hass=${this.hass}></yeelight-dashboard-floorplan-card>`;
    }
    const layer = this.activeLayer();
    const layers = this.visibleLayers();
    const glowId = `fp-glow-${this.uid}`;
    const is3d = this.viewMode === "3d";
    const loading = !layer;
    // 整层刚好入画时没有可平移的余量：这时别提「拖动平移」
    const atFit = !is3d && (this.currentView2d()?.w ?? Infinity) >= (this.fit2d()?.w ?? 0) - 1e-6;
    const zoomHintKeyAtFit = atFit && !this.isCoarsePointer() ? ("floorplan.zoom_hint_fit" as TranslationKey) : zoomHintKey(is3d, this.isCoarsePointer());
    const zoomHint = localize(this.hass, zoomHintKeyAtFit);
    return html`<ha-card>
      <div
        class="card floorplan-geometry${is3d && this.showControls ? " has-viewbar" : ""}${is3d && this.showEnvironment ? " has-envbar" : ""}"
      >
        <div class="fp-head">
          <div class="fp-titles">
            <div class="fp-title">${localize(this.hass, "floorplan.title" as TranslationKey)}</div>
            <div class="fp-subtitle">${localize(this.hass, this.hintKey())}</div>
          </div>
          ${this.renderLegend()}
        </div>
        ${loading ? nothing : this.renderToolbar(layers)}
        ${loading ? nothing : this.renderViewbar()}
        ${loading ? nothing : this.renderEnvironmentBar()}
        <div class="fp-viewport ${is3d ? "is-3d" : ""} ${loading ? "is-loading" : ""}">
          ${loading
            ? html`<div class="fp-empty">${localize(this.hass, "floorplan.loading" as TranslationKey)}</div>`
            : is3d
              ? this.render3d(layer)
              : this.render2d(layer, glowId)}
          ${layer ? this.renderWidgetDrawer() : nothing}
          ${layer ? this.renderSelection(layer) : nothing}
          ${this.renderTip()}
          ${this.renderContextMenu()}
          ${this.renderEditorGuide()}
          ${this.showZoomHint && layer ? html`<div class="fp-zoom-pill">${zoomHint}</div>` : nothing}
        </div>
        ${layer ? this.renderBoard() : nothing}
        ${layer
          ? this.renderFoot(layer)
          : html`<div class="fp-foot"><span> </span><span> </span></div>`}
      </div>
    </ha-card>`;
  }
}

/**
 * 面板上的天气档：与 HA 天气实体状态一一对应（clear-night 只在历史配置里出现，按晴处理，不单列）。
 * 旧的 rainy 继续可用，对应「雨」这一档。
 */
const ENVIRONMENT_WEATHER_CHIPS = ["sunny", "cloudy", "overcast", "drizzle", "rainy", "heavy-rain", "snowy", "fog"] as const;

const ENVIRONMENT_WEATHER_LABELS: Record<EnvironmentWeather, TranslationKey> = {
  sunny: "floorplan.weather_sunny",
  cloudy: "floorplan.weather_cloudy",
  overcast: "floorplan.weather_overcast",
  drizzle: "floorplan.weather_drizzle",
  rainy: "floorplan.weather_rainy",
  "heavy-rain": "floorplan.weather_heavy_rain",
  snowy: "floorplan.weather_snowy",
  fog: "floorplan.weather_fog",
  "clear-night": "floorplan.weather_sunny"
};

const ENVIRONMENT_TIME_LABELS: Record<EnvironmentTimePreset["id"], TranslationKey> = {
  dawn: "floorplan.time_dawn",
  morning: "floorplan.time_morning",
  noon: "floorplan.time_noon",
  afternoon: "floorplan.time_afternoon",
  dusk: "floorplan.time_dusk",
  evening: "floorplan.time_evening",
  late_night: "floorplan.time_late_night"
};

const ENVIRONMENT_BACKDROP_LABELS: Record<EnvironmentBackdrop, TranslationKey> = {
  auto: "floorplan.backdrop_auto",
  day: "floorplan.backdrop_day",
  dusk: "floorplan.backdrop_dusk",
  night: "floorplan.backdrop_night"
};

const ENVIRONMENT_OUTDOOR_LABELS: Record<OutdoorSetting, TranslationKey> = {
  garden: "floorplan.outdoor_garden",
  residential: "floorplan.outdoor_residential",
  city: "floorplan.outdoor_city",
  village: "floorplan.outdoor_village",
  forest: "floorplan.outdoor_forest",
  waterside: "floorplan.outdoor_waterside"
};

/** 「跟随 HA」的配置：只带户外环境（默认值不带）。切回跟随、恢复跟随时户外环境保持不变。 */
function followHaEnvironment(outdoor?: OutdoorSetting): FloorplanEnvironmentConfig {
  return outdoor && outdoor !== OUTDOOR_DEFAULT ? { mode: "ha", outdoor } : { mode: "ha" };
}

/**
 * 自然光输入的指纹：太阳高度取整到度、跟随 HA 时时间取整到浏览器小时；手动时改用草稿里的时刻，
 * 再带上强度倍率与底图（拖滑杆要立刻看到变化）。
 */
function environmentInputKey(env: EnvironmentInput | null): string {
  if (!env) return "";
  const hour = env.manual ? env.localHour ?? "" : new Date().getHours();
  const manual = env.manual ? `|${env.manual.backdrop}|${Math.round(env.manual.intensityScale * 100)}` : "";
  return `${env.sunState ?? ""}|${Math.round(env.sunElevationDeg ?? NaN)}|${Math.round(env.sunAzimuthDeg ?? NaN)}|${env.weatherState ?? ""}|${hour}${manual}|${env.outdoor ?? ""}`;
}

/** data-fixture-id 进选择器前的转义（id 来自文档，别让引号把选择器弄坏）。 */
function cssEscape(value: string): string {
  return typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(value) : value.replace(/["\\]/g, "\\$&");
}

function zoomHintKey(is3d: boolean, coarse: boolean): TranslationKey {
  if (coarse) return (is3d ? "floorplan.zoom_hint_touch_3d" : "floorplan.zoom_hint_touch") as TranslationKey;
  return (is3d ? "floorplan.zoom_hint_3d" : "floorplan.zoom_hint") as TranslationKey;
}

/** 3D 徽标与 2D 徽标同一套分类：失联 / 情景 / 读数 / 开关点。 */
function markClassOf(state: BoundEntityState): string {
  if (!state.available && !state.state) return "is-missing";
  if (state.isScene) return "is-scene";
  if (state.valueText) return "is-value";
  return state.on ? "is-on" : "is-off";
}

function markTextOf(state: BoundEntityState): string {
  const cls = markClassOf(state);
  if (cls === "is-value") return state.valueText ?? "";
  if (cls === "is-missing") return "!";
  return "";
}

/**
 * 楼层缩略轮廓：把整层房间外轮廓归一到 28×20 的 viewBox，给楼层切换当"多层预览"。
 * 每个房间一条子路径（非零环绕填充，相邻房间拼起来就是整层剪影）；没有房间的层返回 null。
 */
export function floorMiniPath(
  layer: FloorplanGeometryLayer,
  width = 28,
  height = 20,
  pad = 1.5
): string | null {
  const box = computeLayerViewBox(layer);
  if (!box || !(box.width > 0) || !(box.height > 0)) return null;
  const scale = Math.min((width - pad * 2) / box.width, (height - pad * 2) / box.height);
  const offsetX = (width - box.width * scale) / 2;
  const offsetY = (height - box.height * scale) / 2;
  const parts: string[] = [];
  for (const room of layer.rooms) {
    if (room.polygon.length < 3) continue;
    parts.push(
      `${room.polygon
        .map(
          ([x, y], i) =>
            `${i === 0 ? "M" : "L"}${(offsetX + (x - box.minX) * scale).toFixed(1)} ${(offsetY + (y - box.minY) * scale).toFixed(1)}`
        )
        .join("")}Z`
    );
  }
  return parts.length > 0 ? parts.join("") : null;
}
