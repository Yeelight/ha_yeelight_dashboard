import { LitElement, html, nothing, type TemplateResult } from "lit";
import type { PropertyValues } from "lit";

import {
  addDoor,
  addFixtureFurniture,
  addFloor,
  addWindow,
  assignRoom,
  autoLinkRooms,
  closeRoom,
  deleteFixture,
  deleteFloor,
  deleteRoom,
  moveFixture,
  moveVertex,
  nearestEdge,
  rotateFurniture,
  rotateFurnitureTo,
  type RoomPatch,
  bindFixtureEntity,
  duplicateRoom,
  duplicateSelection,
  findAlignGuide,
  renameFurniture,
  resizeFurniture,
  roomBounds,
  setCategoryLabelScale,
  setObjectLabelScale,
  slideFixtureOnWall,
  translateSelection,
  updateDoor,
  updateWindow
} from "./drawing";
import {
  DEFAULT_DOOR_WIDTH_M,
  DEFAULT_WINDOW_WIDTH_M,
  applyRoomStyleToAll,
  setFloorCeilingHeight,
  setWallThickness,
  updateFurnitureStyle,
  updateFurnitureHeight,
  updateRoomStyle,
  type FixturePatch
} from "./drawing";
import type { DoorState } from "../../../domain/floorplan/appearance";
import {
  type AnalyzeConfig,
  analyzeFloorplanImage,
  configureHaAi,
  defaultHaQueryImageConfig,
  fetchHaAiStatus,
  loadAnalyzeConfig,
  migrateLegacyAnalyze,
  missingAnalyzeFields,
  saveAnalyzeConfig,
  type HaAiSetupInput,
  DEFAULT_QUERY_IMAGE_MODEL,
  type HaAiStatus
} from "./analyze";
import { autotraceFloorplan, type TracedRegion } from "../../../domain/floorplan/autotrace";
import {
  type FloorplanDocDoor,
  type FloorplanDocWindow,
  type FloorplanDocument,
  type FloorplanPoint
} from "../../../domain/floorplan/types";
import { parseFloorplanDocument } from "../../../domain/floorplan/parse";
import { findRoomsWithoutArea, hasAnyAreaAssignment } from "../../../domain/floorplan/validate";
import { buildFloorplanGeometry, snapPointToWall, SNAP_TOLERANCE_M } from "../../../domain/floorplan/layer";
import { loadFloorplanDocument, resetFloorplanDocumentCache } from "../../../domain/floorplan/loader";
import { pointInPolygon } from "../../../domain/floorplan/geometry";
import { nameSimilarity, suggestBindings } from "../../../domain/floorplan/matching";
import { buildRegistryIndex, loadRegistry } from "../../../domain/home/registry";
import { resolveBoundEntity, type BoundEntityState, type HassLike } from "../../../domain/floorplan/entities";
import { floorplanEditorStyles } from "./panel.styles";
import { fileToDataUrl, imageNaturalSize, needsResize, rgbaImageFromDataUrl, shrinkDataUrl } from "./image-import";
import { renderEditorCanvas, type FixtureHandle, type LabelScales, type PlacePreview } from "./canvas-render";
import {
  canvasMenu,
  fixtureMenu,
  furnitureMenu,
  renderContextMenu,
  roomMenu,
  type ContextMenuItem,
  type ContextMenuState
} from "./context-menu";
import {
  ZOOM_STEP,
  fitView,
  lerpView,
  panBy,
  polygonsBounds,
  unionBounds,
  wheelZoomFactor,
  accumulateWheel,
  zoomAt,
  zoomCentered,
  zoomPercent,
  type CanvasView,
  type PixelSize
} from "./view";
import { renderPreview3dModal, type Preview3dModalState, type Preview3dRoomLight } from "./preview-3d-modal";
import { guideProgress, renderSidePanel, type SheetTab } from "./side-render";
import { collectEntityOptions, type EntityFilter } from "./fixture-group";
import { pushRecent, renderLibrary } from "./library-render";
import { renderToolbar } from "./toolbar-render";
import type { EditorImage, Selection, Tool } from "./types";
import {
  DEFAULT_PITCH_DEG,
  applyViewPreset,
  loadIsoViewConfig,
  saveIsoViewConfig,
  type IsoViewPreset
} from "../../../domain/floorplan/projection";
import { fixtureFootprint, furnitureLabel } from "../../../domain/floorplan/catalog";
import { isChineseLanguage, localizeLanguage, type TranslationKey } from "../../../shared/i18n/index";
import { FloorplanGeometryLayer } from "../../../domain/floorplan/types";
import type { HomeAssistant } from "../../../types";

export const EDITOR_PANEL_TAG = "lucore-floorplan-editor";

/** 放门窗时允许离墙的距离（米）：比几何层的吸附容差宽一点，用户不用精确贴线。 */
const SNAP_PLACE_TOLERANCE_M = 0.5;

/** 侧栏提示停留时长：够读完一句话，又不至于一直占着底部。 */
const MESSAGE_TTL_MS = 6000;

/** 素材库「最近使用」：只落本浏览器，和 analyze 的 key 一样不进户型文档。 */
const LIBRARY_RECENT_STORAGE_KEY = "lucore-floorplan-library-recent";

function readLibraryRecent(): string[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(LIBRARY_RECENT_STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    // 隐私模式读不到 / 旧数据坏了：当没有历史
    return [];
  }
}

function writeLibraryRecent(value: string[]): void {
  try {
    window.localStorage.setItem(LIBRARY_RECENT_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // 存不下不影响功能
  }
}

// 面板工具第一版面向板端管理员，中文直接内嵌；国际化需要时再抽 key。
export /**
 * 文档里已被物件绑定的实体 → 绑定它的物件 id。
 * 推荐候选时用它把"已被占用的实体"排除掉：同一盏灯绑到两件家具上，
 * 3D 里会同时点亮两处，这是真实数据错误而不是显示问题。
 * 门窗同样计入：门锁绑到门、窗帘电机绑到窗，之后就不该再出现在别的物件候选里。
 */
function boundEntityMap(doc: FloorplanDocument): Map<string, string> {
  const bound = new Map<string, string>();
  // 占用标记只用来判断"这个实体是不是已经被绑走了"，owner 具体是谁没人读：
  // 所以缺 id（解析层会补，但文档可能从别处直接赋进来）时也照样记一笔，
  // 否则同一个实体会被两个物件重复绑定，3D 里同时点亮两处。
  const owner = (id: string | undefined, fallback: string): string => id ?? fallback;
  for (const floor of doc.floors) {
    (floor.furniture ?? []).forEach((item, index) => {
      if (item.entity) bound.set(item.entity, owner(item.id, `${floor.id}:furniture:${index}`));
    });
    (floor.doors ?? []).forEach((item, index) => {
      if (item.entity) bound.set(item.entity, owner(item.id, `${floor.id}:door:${index}`));
    });
    (floor.windows ?? []).forEach((item, index) => {
      if (item.entity) bound.set(item.entity, owner(item.id, `${floor.id}:window:${index}`));
    });
  }
  return bound;
}

export class LucoreFloorplanEditor extends LitElement {
  static properties = {
    hass: { state: true },
    doc: { state: true },
    image: { state: true },
    imageOpacity: { state: true },
    activeFloorId: { state: true },
    tool: { state: true },
    drawingPoints: { state: true },
    selection: { state: true },
    furnitureType: { state: true },
    libraryCategory: { state: true },
    libraryQuery: { state: true },
    libraryRecent: { state: true },
    libraryDragging: { state: true },
    message: { state: true },
    busy: { state: true },
    areas: { state: true },
    haFloors: { state: true },
    calibrationPts: { state: true },
    canUndo: { state: true },
    canRedo: { state: true },
    sheet: { state: true },
    analyzeCfg: { state: true },
    preview3d: { state: true },
    previewYaw: { state: true },
    previewPitch: { state: true },
    previewZoom: { state: true },
    previewPanX: { state: true },
    previewPanY: { state: true },
    previewCutaway: { state: true },
    previewLabels: { state: true },
    view: { state: true },
    zoomPercent: { state: true },
    panning: { state: true },
    spaceHeld: { state: true },
    pxPerMeter: { state: true },
    snapPoint: { state: true },
    /** 框选中的多项（房间/门窗/家具）；selection 仍是主选中（属性面板用） */
    multiSelection: { state: true },
    /** 正在拉出的框选矩形（米制，两个对角） */
    marquee: { state: true },
    /** 拖动时命中的对齐参考线 */
    alignGuide: { state: true },
    /** 右键上下文菜单（null = 未打开） */
    contextMenu: { state: true },
    /** 删楼层二次确认态：第一次点只置位，再点才真删 */
    confirmingDeleteFloor: { state: true },
    /** 放置工具（门/窗/家具）与画房间时的鼠标落点预览：点下即放置会误触，改成"预览 → 抬起才落" */
    hoverPoint: { state: true },
    /** 窄屏侧栏抽屉是否展开（宽屏侧栏常驻，用不到它） */
    sideOpen: { state: true },
    /** 应用内改名对话框的状态：null = 关着 */
    renameDialog: { state: true },
    /** 各选中对象的实体搜索词 / 类型筛选（key = 对象 id） */
    entityFilters: { state: true }
  };

  static styles = floorplanEditorStyles;

  hass?: HomeAssistant;
  analyzeCfg: AnalyzeConfig = loadAnalyzeConfig() ?? defaultHaQueryImageConfig(null);
  /** 边画边看：3D 预览开关与观察角（视角持久化与渲染卡同 key 共享） */
  preview3d = false;
  sideOpen = false;
  renameDialog: { kind: "room" | "furniture"; id: string; value: string } | null = null;
  /**
   * 每个物件自己的实体搜索词 / 类型筛选。
   *
   * 按物件 id 存：切到另一个对象时不该带着上一个对象的搜索词，
   * 否则用户会以为"这扇窗没有可绑的设备"。
   */
  entityFilters = new Map<string, EntityFilter>();
  /** 3D 弹窗的相机状态：与仪表盘立体视图同一套语义（zoom>1 放大、pan 占画面比例） */
  previewZoom = 1;
  previewPanX = 0;
  previewPanY = 0;
  /** 矮墙剖切：开了能看见屋内 */
  previewCutaway = true;
  /** 3D 里显示房名 */
  previewLabels = true;
  previewYaw = loadIsoViewConfig()?.yaw ?? 30;
  previewPitch = loadIsoViewConfig()?.pitch ?? DEFAULT_PITCH_DEG;
  doc: FloorplanDocument = { version: 1, unit: "m", floors: [] };
  image: EditorImage = null;
  imageOpacity = 0.35;
  activeFloorId: string | null = null;
  tool: Tool = "select";
  drawingPoints: FloorplanPoint[] = [];
  selection: Selection = null;
  furnitureType = "bed";
  /** 素材库：当前分类（"" = 自动选）、搜索词、最近使用、正被拖出素材库的类型 */
  libraryCategory = "";
  libraryQuery = "";
  libraryRecent: string[] = readLibraryRecent();
  libraryDragging: string | null = null;
  message = "";
  busy = "";
  /** Extended OpenAI Conversation 配置条目（HA 集成识图通道的候选） */
  haAiEntries: Array<{ entry_id: string; title: string; loaded?: boolean }> = [];
  /** 识图通道在 HA 侧的现状；null = 读不到（老后端或非管理员） */
  aiStatus: HaAiStatus | null = null;
  aiSetupBusy = false;
  aiSetupError = "";
  /** 程序识别（不走 AI）的候选房间：底图像素坐标，叠在画布上等用户确认后再写进楼层 */
  tracePreview: TracedRegion[] | null = null;
  traceBusy = false;
  traceNotice = "";
  /** task.* 实体（ai_task 通道的候选）；每次渲染从 hass.states 现算，用户可能刚装完集成 */
  areas: Array<{ id: string; name: string }> = [];
  haFloors: Array<Record<string, unknown>> = [];
  calibrationPts: FloorplanPoint[] | null = null;
  canUndo = false;
  canRedo = false;
  // ---------- 画布视口（缩放 / 平移），公式与 excalidraw / tldraw 同源 ----------
  /** 当前视口（米制 viewBox）；null = 还没量到容器尺寸，渲染层退回底图/默认范围 */
  view: CanvasView | null = null;
  zoomPercent = 100;
  panning = false;
  spaceHeld = false;
  /** 屏幕每米像素数：吸附半径、手柄尺寸按它换算成"屏幕恒定" */
  pxPerMeter = 0;
  /** 画房间时鼠标吸附到的点（米） */
  snapPoint: FloorplanPoint | null = null;
  /** 多选（框选 / Shift+点）；空数组表示没有多选 */
  multiSelection: Array<{ kind: "room" | "door" | "window" | "furniture"; id: string }> = [];
  /** 删楼层二次确认：第一次点按钮只进入确认态，避免一次误点清掉整层 */
  confirmingDeleteFloor = false;
  /** 右侧设置弹层当前分栏；null = 关闭，侧栏显示选中项属性 */
  sheet: SheetTab | null = null;
  marquee: { a: FloorplanPoint; b: FloorplanPoint } | null = null;
  alignGuide: { axis: "x" | "y"; pos: number } | null = null;
  /** 右键上下文菜单；坐标是视口像素，target 决定菜单内容 */
  contextMenu: ContextMenuState | null = null;
  /** 鼠标在画布上的米坐标（门/窗/家具的放置预览用） */
  hoverPoint: FloorplanPoint | null = null;
  /** 放置工具的按下点：pointerdown 只记坐标，pointerup 且位移小于阈值才真正落件 */
  private placeDown: { at: FloorplanPoint; clientX: number; clientY: number } | null = null;
  /**
   * 暂停放置预览。
   *
   * 两种场景必须压住虚框，否则它会"跟错对象"：
   * 1. 刚放下的一件还在鼠标底下，虚框继续贴着它，看起来像又落了一件；
   * 2. 正在拖动已有物件（拖家具/拖门窗），此时画的是选中框和参考线，
   *    再叠一个跟着走的虚线框，用户分不清自己在拖哪件。
   * 由下一次真实位移（≥6px）或 pointerup 解除，指针没动就一直不显示。
   */
  private previewPaused = false;
  /** 上次解除暂停时的指针位置，用来判断"是否真的动了" */
  private previewPauseAt: { x: number; y: number } | null = null;
  /**
   * 正在拖动已有门窗 / 家具。
   *
   * 拖动期间画的是选中框与对齐参考线，鼠标一动就会让「暂停」失效；
   * 光靠暂停挡不住，必须在拖动全程硬性闸掉放置虚框，否则拖一件东西时
   * 屏幕上同时有选中框、缩放手柄和一个跟着走的虚线框，分不清在拖哪件。
   */
  private draggingFixture = false;
  /** 进行中的拖动：起点米坐标 + 起始文档（批量平移按起点差值算，避免累计误差） */
  private dragCtx: {
    start: FloorplanPoint;
    base: FloorplanDocument;
    targets: Array<{ kind: "room" | "door" | "window" | "furniture"; id: string }>;
    mode: "move" | "copy" | "marquee" | "resize" | "rotate";
    copyOf: string | null;
    moved: boolean;
    /** resize/rotate 的目标与手柄 */
    handleId?: string;
    handle?: FixtureHandle;
  } | null = null;
  /** 家具缩放/旋转的起点：原尺寸、原角度、按下时的米坐标 */
  private fixtureDrag: {
    baseSize: [number, number];
    baseRotation: number;
    origin: FloorplanPoint;
    at: FloorplanPoint;
  } | null = null;

  private fit: CanvasView | null = null;
  private canvasSize: PixelSize = { w: 0, h: 0 };
  private resizeObs: ResizeObserver | null = null;
  private viewAnim = 0;
  /** 指针跟踪：单指平移 / 双指捏合 */
  private pointers = new Map<number, { x: number; y: number }>();
  private pan: { x: number; y: number; view: CanvasView } | null = null;
  private pinch: { dist: number; view: CanvasView } | null = null;
  /** 滚轮缩放按帧合并，连续滚动才顺滑 */
  private wheelPending: { factor: number; x: number; y: number } | null = null;

  private undoStack: FloorplanDocument[] = [];
  private redoStack: FloorplanDocument[] = [];
  private furnitureTypePending = "bed";
  private loadedContext = false;

  protected override willUpdate(changed: Map<string, unknown>): void {
    if (!this.loadedContext && this.hass) {
      this.loadedContext = true;
      void this.loadContext();
    }
    // 画完 / 识别完 / 换楼层后，"适配视图"的范围要跟着内容走；用户没动过视口就自动跟着适配。
    if (changed.has("doc") || changed.has("image") || changed.has("activeFloorId")) {
      const wasFit = this.view && this.fit ? Math.abs(this.view.w - this.fit.w) < 1e-6 : true;
      const fit = this.computeFit();
      if (fit) this.fit = fit;
      if (!this.view || wasFit) this.view = fit;
    }
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // 键盘走捕获阶段：HA 在 document 上监听 d / e / a 这些字母（全局「快速搜索栏」），
    // 只有先于它接到按键，编辑器才能决定哪些键不往下传（见 onKeyDown 里的 stopPropagation）。
    window.addEventListener("keydown", this.onKeyDown, true);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.releaseSpace);
    window.addEventListener("pointerdown", this.closeContextMenuOnOutside, true);
    if (this.dirty) window.addEventListener("beforeunload", this.onBeforeUnload);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("keydown", this.onKeyDown, true);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.releaseSpace);
    window.removeEventListener("pointerdown", this.closeContextMenuOnOutside, true);
    window.removeEventListener("beforeunload", this.onBeforeUnload);
    window.removeEventListener("pointermove", this.onLibraryDragMove);
    window.removeEventListener("pointerup", this.onLibraryDragEnd);
    window.removeEventListener("pointercancel", this.onLibraryDragEnd);
    if (this.messageTimer !== null) {
      window.clearTimeout(this.messageTimer);
      this.messageTimer = null;
    }
    if (this.aiPersistTimer !== null) {
      window.clearTimeout(this.aiPersistTimer);
      this.aiPersistTimer = null;
    }
    this.resizeObs?.disconnect();
    this.resizeObs = null;
    cancelAnimationFrame(this.viewAnim);
  }

  /** HA registry（区域/设备/实体），实体推荐要知道"哪个实体在哪个房间、是不是易来的"。 */
  private registry: ReturnType<typeof buildRegistryIndex> | null = null;

  private async loadContext(): Promise<void> {
    const registry = await loadRegistry(this.hass);
    const index = buildRegistryIndex(this.hass, registry);
    this.registry = index;
    this.areas = registry.areas.map((area) => ({
      id: String((area as Record<string, unknown>).area_id || ""),
      name: String((area as Record<string, unknown>).name || (area as Record<string, unknown>).area_id || "")
    }));
    this.haFloors = registry.floors;
    // 仪表盘上已经保存过户型：打开编辑器直接载入，而不是给用户一张白纸让他重画。
    // 载入不算"改动"：直接赋值，不进撤销栈、不置"未保存"。
    // 竞态守卫：await 期间用户可能已经点了「放一间 3×3 米房间」，回来后再查一次，别把人家刚画的覆盖掉。
    let saved: FloorplanDocument | null = null;
    try {
      saved = parseFloorplanDocument(await loadFloorplanDocument(this.hass)).doc;
    } catch (_error) {
      // 读不到（没保存过 / 网络抖动）就当新用户走空状态
    }
    if (this.doc.floors.length === 0 && saved) {
      this.doc = saved;
      this.activeFloorId = saved.floors[0]?.id ?? null;
      this.say(this.t("fp_editor.msg_loaded_saved"));
    }
    // HA 里已经配好楼层、而文档还是空的：直接按 HA 楼层建好，用户不用再一个个"+楼层"
    if (this.doc.floors.length === 0 && registry.floors.length > 0) {
      let doc = this.doc;
      for (const floor of registry.floors) {
        const record = floor as Record<string, unknown>;
        const id = String(record.floor_id ?? record.id ?? `f${doc.floors.length + 1}`);
        const name = String(record.name ?? record.floor_id ?? id);
        doc = addFloor(doc, { id, level: Number(record.level ?? doc.floors.length), name })[0];
      }
      this.doc = doc;
      this.activeFloorId = doc.floors[0]?.id ?? null;
    }
    // 既没保存过户型、HA 里也没有楼层：直接给一个默认楼层，别让新用户对着空画布先去找「+ 楼层」。
    // 它只是起点：直接赋值，不进撤销栈、不置「未保存」；空画布上的三选一（识图 / 上传 / 放房间）照常显示。
    if (this.doc.floors.length === 0) {
      this.doc = addFloor(this.doc, { id: this.nextFloorId() })[0];
      this.activeFloorId = this.doc.floors[0]?.id ?? null;
    }
    await this.loadHaAi();
    const hasTaskEntity = Object.keys(this.hass?.states ?? {}).some((entityId) => entityId.startsWith("task."));
    // 旧配置是浏览器直调（CORS 必挂）；HA 里有识图集成就静默迁过去，别让用户踩一遍坑才发现。
    const hasQueryImage = Boolean(this.hass?.services?.extended_openai_conversation?.query_image);
    const migrated = migrateLegacyAnalyze(
      this.analyzeCfg,
      hasQueryImage,
      this.haAiEntries[0]?.entry_id ?? null,
      this.defaultAiModel()
    );
    if (migrated) {
      this.analyzeCfg = migrated;
      saveAnalyzeConfig(migrated);
    }
    const savedCfg = loadAnalyzeConfig();
    const defaults = defaultHaQueryImageConfig(this.aiStatus, this.defaultAiModel());
    if (!savedCfg) {
      // 首次使用自动挑通道。定制版随镜像带识图集成，所以默认就是「HA 集成识图」——
      // 没配好时在设置里直接填接口与 Key；集成不在时才退到 ai_task（要有 task.* 实体才算有提供者）。
      if (this.aiStatus?.available || hasQueryImage) {
        this.analyzeCfg = defaults;
        saveAnalyzeConfig(this.analyzeCfg);
      } else if (hasTaskEntity) {
        this.analyzeCfg = { mode: "ai_task", taskName: this.t("fp_editor.ai_task_default_name") };
        saveAnalyzeConfig(this.analyzeCfg);
      }
    } else if (savedCfg.mode === "ha_query_image") {
      // 存过「HA 集成识图」：条目已被删掉或模型留空时，用 HA 侧的默认补齐。
      const entryId = this.haAiEntries.some((entry) => entry.entry_id === savedCfg.entryId) ? savedCfg.entryId : defaults.entryId;
      const model = savedCfg.model.trim() ? savedCfg.model : defaults.model;
      if (entryId !== savedCfg.entryId || model !== savedCfg.model) {
        this.analyzeCfg = { mode: "ha_query_image", entryId, model };
        saveAnalyzeConfig(this.analyzeCfg);
      }
    }
  }

  /** 识图通道在 HA 侧的现状：集成在不在、有哪些条目、默认用哪个条目与模型。读不到时退回只读条目列表。 */
  private async loadHaAi(): Promise<void> {
    this.aiStatus = this.hass ? await fetchHaAiStatus(this.hass) : null;
    if (this.aiStatus) {
      this.haAiEntries = this.aiStatus.entries.map((entry) => ({ ...entry }));
      return;
    }
    try {
      const entries = await this.hass?.callWS?.<Array<Record<string, unknown>>>({ type: "config_entries/get" });
      this.haAiEntries = (entries ?? [])
        .filter((entry) => entry.domain === "extended_openai_conversation")
        .map((entry) => ({ entry_id: String(entry.entry_id ?? ""), title: String(entry.title ?? "") }));
    } catch {
      this.haAiEntries = [];
    }
  }

  private defaultAiModel(): string {
    return this.aiStatus?.default?.model ?? DEFAULT_QUERY_IMAGE_MODEL;
  }

  /** 在面板里配置识图服务：建好条目后直接切成「HA 集成识图」；HA 给的原因原样显示。 */
  /** 候选房间换算成米：底图固定画在文档原点，像素除以比例就是米。 */
  private tracePreviewMeters(): FloorplanPoint[][] | null {
    const ppm = this.image?.ppm ?? 0;
    if (!this.tracePreview || ppm <= 0) return null;
    return this.tracePreview.map((region) =>
      region.points.map(([x, y]) => [x / ppm, y / ppm] as FloorplanPoint)
    );
  }

  /** 程序识别（不走 AI）：从底图里找墙线围出的封闭区域，先叠在画布上给用户确认。 */
  private async runAutotrace(): Promise<void> {
    const image = this.image;
    if (!image || this.traceBusy) return;
    this.traceBusy = true;
    this.traceNotice = "";
    this.requestUpdate();
    try {
      const result = autotraceFloorplan(await rgbaImageFromDataUrl(image.dataUrl), { language: this.language });
      if (!result.ok || result.regions.length === 0) {
        this.tracePreview = null;
        this.traceNotice =
          result.reason ?? this.t("fp_editor.msg_trace_none");
      } else {
        this.tracePreview = result.regions;
        this.traceNotice = this.t("fp_editor.msg_trace_found", { count: result.regions.length });
      }
    } catch {
      this.tracePreview = null;
      this.traceNotice = this.t("fp_editor.msg_trace_unreadable");
    } finally {
      this.traceBusy = false;
      this.requestUpdate();
    }
  }

  /** 把叠在画布上的候选房间写进当前楼层（一步撤销）。 */
  private acceptTrace(): void {
    const floorId = this.activeFloorId;
    const preview = this.tracePreviewMeters();
    if (!floorId || !preview?.length) return;
    let next = this.doc;
    let added = 0;
    for (const points of preview) {
      const [doc, error] = closeRoom(next, floorId, points);
      if (error) continue;
      next = doc;
      added += 1;
    }
    this.commit(next);
    this.tracePreview = null;
    this.traceNotice = "";
    this.say(
      added > 0
        ? this.t("fp_editor.msg_trace_added", { count: added })
        : this.t("fp_editor.msg_trace_empty")
    );
    this.fitToContent();
  }

  private discardTrace(): void {
    this.tracePreview = null;
    this.traceNotice = "";
    this.requestUpdate();
  }

  private async setupHaAi(input: HaAiSetupInput): Promise<void> {
    if (!this.hass || this.aiSetupBusy) return;
    this.aiSetupBusy = true;
    this.aiSetupError = "";
    this.requestUpdate();
    try {
      const status = await configureHaAi(this.hass, input);
      this.aiStatus = status;
      this.haAiEntries = status.entries.map((entry) => ({ ...entry }));
      const entryId = status.default?.entry_id ?? status.configured_entry_id ?? "";
      const model = status.default?.model ?? input.model.trim() ?? "";
      this.analyzeCfg = { mode: "ha_query_image", entryId, model };
      saveAnalyzeConfig(this.analyzeCfg);
      this.say(this.t("fp_editor.msg_ai_saved"));
    } catch (error) {
      // callWS 抛出来的是 { code, message } 这样的普通对象，不是 Error 实例
      const message = (error as { message?: unknown } | null)?.message;
      this.aiSetupError = typeof message === "string" && message ? message : JSON.stringify(error);
    } finally {
      this.aiSetupBusy = false;
      this.requestUpdate();
    }
  }

  // ---------- 变更管理 ----------

  private dirty = false;

  // 有未保存改动时拦一下关页/刷新：HA 的 Service Worker 在版本更新后会自动 reload 一次页面，
  // 长编辑页如果正好撞上，画到一半的户型就没了（浏览器只在页面有过交互时才弹确认）。
  private readonly onBeforeUnload = (event: BeforeUnloadEvent): void => {
    if (!this.dirty) return;
    event.preventDefault();
    event.returnValue = "";
  };

  private setDirty(next: boolean): void {
    if (this.dirty === next) return;
    this.dirty = next;
    if (next) window.addEventListener("beforeunload", this.onBeforeUnload);
    else window.removeEventListener("beforeunload", this.onBeforeUnload);
  }

  private commit(next: FloorplanDocument): void {
    this.setDirty(true);
    this.undoStack.push(this.doc);
    if (this.undoStack.length > 50) this.undoStack.shift();
    this.doc = next;
    this.canUndo = true;
    // 新的改动会让旧的重做历史失效：不清会让 Ctrl+Y 跳到一个已不相关的状态
    this.redoStack = [];
    this.canRedo = false;
  }

  private undo(): void {
    const prev = this.undoStack.pop();
    if (!prev) {
      this.say(this.t("fp_editor.msg_no_undo"));
      return;
    }
    this.redoStack.push(this.doc);
    this.doc = prev;
    this.selection = null;
    this.multiSelection = [];
    this.canUndo = this.undoStack.length > 0;
    this.canRedo = true;
    this.setDirty(true);
  }

  /** 生成一个没被占用的楼层 id。 */
  private nextFloorId(): string {
    const taken = new Set(this.doc.floors.map((floor) => floor.id));
    for (let index = this.doc.floors.length + 1; index < this.doc.floors.length + 100; index += 1) {
      const id = `f${index}`;
      if (!taken.has(id)) return id;
    }
    return `f${Date.now()}`;
  }

  /**
   * 切到另一层。
   *
   * 选中、多选、框选、拖动上下文全部属于"上一层"，不清空的话会作用到新楼层
   * 里同名的 id 上（楼层 id 前缀不同，但房间 id 是 r1/r2 这种，很容易撞）。
   */
  private switchFloor(id: string): void {
    this.activeFloorId = id;
    this.selection = null;
    this.multiSelection = [];
    this.marquee = null;
    this.alignGuide = null;
    this.dragCtx = null;
    this.drawingPoints = [];
    this.confirmingDeleteFloor = false;
  }

  /**
   * 切换工具。
   *
   * 三处入口（快捷键 / 工具栏 / 引导卡）以前各写一遍，行为还不一致：键盘会清
   * 校准点、工具栏不会，于是"画到一半换工具"能留下半截折线或校准点。统一到这里。
   */
  private pickTool(tool: Tool): void {
    this.tool = tool;
    this.drawingPoints = [];
    this.calibrationPts = null;
    this.hoverPoint = null;
    this.snapPoint = null;
    // 上一次落件后压住的虚框要放开，否则换了工具再换回来虚框一直不出现
    this.previewPaused = false;
    this.previewPauseAt = null;
  }

  private redo(): void {
    const next = this.redoStack.pop();
    if (!next) {
      this.say(this.t("fp_editor.msg_no_redo"));
      return;
    }
    this.undoStack.push(this.doc);
    this.doc = next;
    this.selection = null;
    this.multiSelection = [];
    this.canUndo = true;
    this.canRedo = this.redoStack.length > 0;
    this.setDirty(true);
  }

  /** 侧栏提示：几秒后自动收起，避免一直占着底部。 */
  private get language(): string | undefined {
    return this.hass?.locale?.language ?? this.hass?.language;
  }

  private t(key: TranslationKey, values?: Record<string, string | number>): string {
    return localizeLanguage(this.language, key, values);
  }

  private say(message: string): void {
    this.message = message;
    if (this.messageTimer !== null) window.clearTimeout(this.messageTimer);
    this.messageTimer = message
      ? window.setTimeout(() => {
          this.message = "";
          this.messageTimer = null;
        }, MESSAGE_TTL_MS)
      : null;
  }

  private messageTimer: number | null = null;
  private aiPersistTimer: number | null = null;

  protected override updated(changed: PropertyValues): void {
    super.updated(changed);
    if (this.renameDialog) {
      const dialog = this.renderRoot?.querySelector("dialog.rename-dialog") as HTMLDialogElement | null;
      if (dialog && !dialog.open) {
        dialog.showModal();
        const input = dialog.querySelector<HTMLInputElement>("input");
        input?.focus();
        input?.select();
      }
    }
    // 分类栏比一屏长：当前分类要自己滚到可见范围里（换了房间、从最近使用回落时都会变）
    this.renderRoot
      ?.querySelector(".lib-cat.active")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    const canvas = this.renderRoot?.querySelector("svg.floorplan-canvas") as SVGSVGElement | null;
    if (canvas && !this.resizeObs) {
      this.resizeObs = new ResizeObserver(() => this.measureCanvas(canvas));
      this.resizeObs.observe(canvas);
      this.measureCanvas(canvas);
    }
  }

  private measureCanvas(canvas: SVGSVGElement): void {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    const size = { w: rect.width, h: rect.height };
    const changedSize = Math.abs(size.w - this.canvasSize.w) > 0.5 || Math.abs(size.h - this.canvasSize.h) > 0.5;
    if (!changedSize) return;
    const wasFit = this.view && this.fit ? Math.abs(this.view.w - this.fit.w) < 1e-6 : true;
    this.canvasSize = size;
    const fit = this.computeFit();
    if (fit) this.fit = fit;
    if (!this.view || wasFit) this.view = fit;
  }

  /** 适配范围 = 房间 ∪ 底图 + 留白，按容器宽高比居中。 */
  private computeFit(): CanvasView | null {
    if (this.canvasSize.w < 1) return null;
    const rooms = this.floorDoc?.rooms ?? [];
    const image = this.image;
    const imageBounds =
      image && image.widthPx > 0 && image.ppm > 0
        ? { minX: 0, minY: 0, maxX: image.widthPx / image.ppm, maxY: image.heightPx / image.ppm }
        : null;
    const bounds = unionBounds(polygonsBounds(rooms.map((room) => room.points)), imageBounds);
    // 楼层切换/提交的中间帧 rooms 可能瞬间为空：这时不要把视口"弹回"默认世界，沿用上一帧的适配范围
    if (!bounds && this.fit) return this.fit;
    return fitView(bounds, this.canvasSize);
  }

  private updatePxPerMeter(): void {
    if (this.view && this.canvasSize.w > 0) this.pxPerMeter = this.canvasSize.w / this.view.w;
  }

  private applyView(next: CanvasView | null): void {
    if (!next || !this.fit) return;
    this.view = next;
    this.zoomPercent = zoomPercent(next, this.fit);
    this.updatePxPerMeter();
  }

  /** 适配视图（带 180ms 补间，和 excalidraw 的 zoomToFit 一样有"飞回去"的感觉）。 */
  private fitToContent(animate = true): void {
    const fit = this.computeFit();
    if (!fit) return;
    this.fit = fit;
    if (!animate || !this.view) {
      this.applyView(fit);
      return;
    }
    const from = this.view;
    cancelAnimationFrame(this.viewAnim);
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 180);
      const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      this.applyView(lerpView(from, fit, eased));
      if (t < 1) this.viewAnim = requestAnimationFrame(tick);
    };
    this.viewAnim = requestAnimationFrame(tick);
  }

  private zoomBy(factor: number, px?: number, py?: number): void {
    if (!this.view || !this.fit) return;
    const x = px ?? this.canvasSize.w / 2;
    const y = py ?? this.canvasSize.h / 2;
    this.applyView(zoomAt(this.view, factor, x, y, this.canvasSize, this.fit));
  }

  // ---------- 画布事件 ----------

  private canvasLocal(event: { clientX: number; clientY: number }): { x: number; y: number } | null {
    const svg = this.renderRoot.querySelector("svg.floorplan-canvas") as SVGSVGElement | null;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  /** 指针按下的第一道关：空格 / 中键 / 双指 在这里接管平移。返回 true 表示已接管；
   *  调用方随后靠 this.pan / this.pinch 状态让绘制逻辑直接返回。 */
  private onCanvasPointerDownCapture(event: PointerEvent): boolean {
    const svg = (event.currentTarget ?? this.renderRoot.querySelector("svg.floorplan-canvas")) as SVGSVGElement | null;
    if (!svg) return false;
    this.swallowRoomClick = false;
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (this.pointers.size === 2) {
      // 双指：第一指可能已经落了一个画房间的点，撤回它再开始捏合
      if (this.drawingPoints.length > 0 && this.tool === "room") this.drawingPoints = this.drawingPoints.slice(0, -1);
      const [a, b] = [...this.pointers.values()];
      this.pinch = { dist: Math.hypot(b.x - a.x, b.y - a.y), view: this.view! };
      this.pan = null;
      this.panning = true;
      this.capturePointer(svg, event);
      event.preventDefault();
      return true;
    }
    if (this.spaceHeld || event.button === 1) {
      this.pan = { x: event.clientX, y: event.clientY, view: this.view! };
      this.panning = true;
      this.capturePointer(svg, event);
      event.preventDefault();
      return true;
    }
    // 右键不参与任何手势：它只开上下文菜单（由 contextmenu 事件统一开，见 onShellContextMenu）。
    // 以前右键"拖过 4px = 平移、没拖 = 菜单"：右键在几乎所有画布工具里都是菜单，
    // 拿它平移既反直觉，又让一次手抖把菜单变成拖动。平移用空格 / 中键 / 双指。
    return false;
  }

  /** 合成事件 / 指针已释放时 setPointerCapture 会抛；捕获失败不影响元素级监听，吞掉即可。 */
  private capturePointer(el: Element, event: PointerEvent): void {
    try {
      el.setPointerCapture(event.pointerId);
    } catch (_error) {
      /* 非真实指针 */
    }
  }

  private onCanvasPointerMove(event: PointerEvent): void {
    if (this.pointers.has(event.pointerId)) this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (this.pinch && this.view && this.pointers.size >= 2 && this.fit) {
      const [a, b] = [...this.pointers.values()];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      if (this.pinch.dist > 0 && dist > 0) {
        const local = this.canvasLocal({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
        this.applyView(zoomAt(this.pinch.view, dist / this.pinch.dist, local?.x ?? 0, local?.y ?? 0, this.canvasSize, this.fit));
      }
      return;
    }
    if (this.pan && this.view) {
      this.applyView(panBy(this.pan.view, event.clientX - this.pan.x, event.clientY - this.pan.y, this.canvasSize));
      return;
    }
    // 放置工具里按住拖动 = 平移画布（落件只认「按下和抬起几乎在同一处」的那一击）。
    // 以前这段拖动什么都不做：放几件想挪一下画布，得先切回选择工具。
    if (this.placeDown && this.view && Math.hypot(event.clientX - this.placeDown.clientX, event.clientY - this.placeDown.clientY) > 4) {
      this.placeDown = null;
      this.pan = { x: event.clientX, y: event.clientY, view: this.view };
      this.panning = true;
      this.capturePointer(event.currentTarget as Element, event);
      return;
    }
    if (this.dragCtx) {
      this.updateDrag(event);
      return;
    }
    if (this.tool === "door" || this.tool === "window" || this.tool === "furniture") {
      const pt = this.pointerToMeter(event);
      if (pt) {
        // 落下或拖完之后虚框先压住；指针真的挪开（≥6px）才让它重新出现，
        // 否则停在原地会一直贴着刚放下的那件，看起来像连放了两个。
        const at = this.previewPauseAt;
        if (at && Math.hypot(event.clientX - at.x, event.clientY - at.y) >= 6) {
          this.previewPaused = false;
          this.previewPauseAt = null;
        }
        this.hoverPoint = pt;
      }
    }
    if (this.tool === "room") this.updateSnap(event);
  }

  /** 拖动中：框选更新矩形；移动/复制按起点差值平移，并对齐参考线吸附。 */
  private updateDrag(event: PointerEvent): void {
    const ctx = this.dragCtx;
    const pt = this.pointerToMeter(event);
    if (!ctx || !pt) return;
    if (ctx.mode === "marquee") {
      this.marquee = { a: ctx.start, b: pt };
      return;
    }
    let offset: FloorplanPoint = [pt[0] - ctx.start[0], pt[1] - ctx.start[1]];
    if (!ctx.moved && Math.hypot(offset[0], offset[1]) < 0.02) return;
    // Shift 复制：第一次真正移动时才生成副本，之后拖的是副本
    if (ctx.mode === "copy" && ctx.copyOf) {
      const [next, copyId] = duplicateRoom(this.doc, this.floorId, ctx.copyOf, [0, 0], this.language);
      if (!copyId) return;
      this.doc = next;
      ctx.targets = [{ kind: "room", id: copyId }];
      ctx.base = this.doc;
      ctx.copyOf = null;
    }
    // 对齐参考线：拿被拖房间（第一个）的包围盒去撞其它房间
    const movingRoom = ctx.base.floors
      .find((floor) => floor.id === this.floorId)
      ?.rooms.find((room) => room.id === ctx.targets[0]?.id);
    this.alignGuide = null;
    if (movingRoom && ctx.targets[0]?.kind === "room") {
      const shifted = roomBounds(movingRoom);
      const moving = { minX: shifted.minX + offset[0], minY: shifted.minY + offset[1], maxX: shifted.maxX + offset[0], maxY: shifted.maxY + offset[1] };
      const others = (this.doc.floors.find((floor) => floor.id === this.floorId)?.rooms ?? [])
        .filter((room) => !ctx.targets.some((target) => target.kind === "room" && target.id === room.id))
        .map((room) => roomBounds(room));
      const guide = findAlignGuide(moving, others, 10 / (this.pxPerMeter || 60));
      if (guide) {
        offset = guide.axis === "x" ? [offset[0] + guide.offset, offset[1]] : [offset[0], offset[1] + guide.offset];
        this.alignGuide = { axis: guide.axis, pos: guide.pos };
      }
    }
    this.doc = translateSelection(ctx.base, this.floorId, ctx.targets, offset);
    ctx.moved = true;
    this.setDirty(true);
  }

  private onCanvasPointerUp(event: PointerEvent): void {
    this.pointers.delete(event.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    const wasPanning = this.panning;
    if (this.pointers.size === 0) {
      this.pan = null;
      this.panning = false;
      this.snapPoint = null;
    }
    if (wasPanning && this.tool !== "select" && this.tool !== "room") {
      // 放置工具里拖完画布，虚框别在旧位置闪出来
      this.pausePlacePreview(event);
    }
    // 放置工具：抬起且位移很小才算"点了这一下"，才真正落件
    if (this.placeDown) {
      const down = this.placeDown;
      this.placeDown = null;
      if (Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) <= 4) {
        this.placeAt(down.at);
        // 落件后立刻压住虚框：松手这一下鼠标还压在新物件上，
        // 不压住它就会继续跟着指针走，看着像"刚放的这个又要再放一个"。
        this.pausePlacePreview(event);
      }
      return;
    }
    if (!this.dragCtx) return;
    const ctx = this.dragCtx;
    this.dragCtx = null;
    if (ctx.mode === "marquee") {
      this.finishMarquee();
      return;
    }
    this.alignGuide = null;
    if (!ctx.moved) {
      // 没动过：只是一次点击，撤销栈里那一笔不该留
      this.undoStack.pop();
      this.canUndo = this.undoStack.length > 0;
      // Shift+点是"加入 / 移出多选"，由随后的 click 处理；这里要是先把选择重置成单选，
      // click 再往空列表里加一项，长度还是 1，多选永远加不起来（只剩一句提示）。
      if (!event.shiftKey) this.commitMulti(ctx.targets);
    } else if (ctx.targets[0]?.kind === "room") {
      this.selection = { kind: "room", floorId: this.floorId, id: ctx.targets[0].id };
      // 单项拖完就是普通单选，不留一项的"多选"（会让 Delete 走批量分支、Esc 多按一次）
      this.multiSelection = ctx.targets.length > 1 ? ctx.targets : [];
      if (ctx.targets.length > 1) this.say(this.t("fp_editor.msg_moved_multi", { count: ctx.targets.length }));
    }
  }

  /** 框选结束：房间按包围盒中心在框内、构件按锚点在框内。 */
  private finishMarquee(): void {
    const box = this.marquee;
    this.marquee = null;
    if (!box) return;
    const minX = Math.min(box.a[0], box.b[0]);
    const maxX = Math.max(box.a[0], box.b[0]);
    const minY = Math.min(box.a[1], box.b[1]);
    const maxY = Math.max(box.a[1], box.b[1]);
    if (maxX - minX < 0.05 && maxY - minY < 0.05) {
      // 空白处单击：清空选择
      this.multiSelection = [];
      this.selection = null;
      return;
    }
    const inside = (x: number, y: number) => x >= minX && x <= maxX && y >= minY && y <= maxY;
    const floor = this.floorDoc;
    if (!floor) return;
    const picked: Array<{ kind: "room" | "door" | "window" | "furniture"; id: string }> = [];
    for (const room of floor.rooms) {
      const b = roomBounds(room);
      if (inside((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2)) picked.push({ kind: "room", id: room.id });
    }
    for (const door of floor.doors ?? []) if (door.id && inside(door.at[0], door.at[1])) picked.push({ kind: "door", id: door.id });
    for (const win of floor.windows ?? []) if (win.id && inside(win.at[0], win.at[1])) picked.push({ kind: "window", id: win.id });
    for (const item of floor.furniture ?? []) if (item.id && inside(item.at[0], item.at[1])) picked.push({ kind: "furniture", id: item.id });
    this.commitMulti(picked);
    if (picked.length > 1) this.say(this.t("fp_editor.msg_selected_multi", { count: picked.length }));
  }

  /** 多选落地：写 multiSelection，主选中优先取房间（属性面板才有东西可显示）。 */
  private commitMulti(picked: Array<{ kind: "room" | "door" | "window" | "furniture"; id: string }>): void {
    this.multiSelection = picked.length > 1 ? picked : [];
    const primary = picked.find((item) => item.kind === "room") ?? picked[0];
    this.selection = primary ? { kind: primary.kind, floorId: this.floorId, id: primary.id } : null;
  }

  private onCanvasWheel(event: WheelEvent): void {
    event.preventDefault();
    if (!this.view || !this.fit) return;
    if (event.shiftKey && !event.ctrlKey) {
      // Shift+滚轮 = 横向平移（触控板用户习惯）；Ctrl+滚轮是触控板的捏合手势，走缩放。
      // 平移不走 rAF 队列，必须在累乘之前返回：否则 pending 被写入却永远不应用，
      // 之后每一次普通滚轮都命中「已有 pending」分支，缩放就此卡死（真机探针实证）。
      // panBy 收的是屏幕像素、自己换算成米；这里以前先乘了一次 view.w / 画布宽，
      // 等于换算了两遍，滚 240px 只挪了 0.06 米，横向平移几乎看不出在动。
      const lines = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
      this.applyView(panBy(this.view, event.deltaY * lines, 0, this.canvasSize));
      return;
    }
    const local = this.canvasLocal(event);
    const factor = wheelZoomFactor(event.deltaY, event.deltaMode);
    const { pending, applyNow } = accumulateWheel(
      this.wheelPending,
      factor,
      local?.x ?? this.canvasSize.w / 2,
      local?.y ?? this.canvasSize.h / 2
    );
    this.wheelPending = pending;
    if (!applyNow) return;
    requestAnimationFrame(() => {
      const next = this.wheelPending;
      this.wheelPending = null;
      if (next) this.zoomBy(next.factor, next.x, next.y);
    });
  }

  /**
   * 整个编辑器外壳接管 contextmenu：右键菜单只在这里开一次。
   *
   * 以前菜单是在画布的右键 pointerup 里弹的，而浏览器在 macOS / Windows 上是
   * 松开之后才派发 contextmenu——那一刻自绘菜单正好出现在指针下面，事件打在菜单上
   * 而不是画布上，拦不住，系统菜单跟着一起弹。改成监听 contextmenu 本身：
   * 各平台时机一致（Linux 在按下时），顺带支持触控长按、键盘菜单键和触控板 Ctrl+点击。
   *
   * 文本框放行系统菜单（要用「粘贴」）；画布与右键菜单之外的区域只拦不开。
   */
  private onShellContextMenu = (event: MouseEvent): void => {
    const inner = event.composedPath()[0] as HTMLElement | undefined;
    if (inner?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable='false'])")) return;
    event.preventDefault();
    if (!inner?.closest?.(".canvas-wrap, .context-menu")) return;
    this.openContextMenu(event);
  };

  /** 吸附容差：屏幕 10px 换算成米（每米像素数还没量出来时按 60 算）。 */
  private snapTolerance(): number {
    return 10 / (this.pxPerMeter || 60);
  }

  /** 画房间时吸附到已有顶点 / 边（屏幕 10px 内），和 NextFloor / SH3D 一样省得对齐半天。 */
  private updateSnap(event: PointerEvent): void {
    const pt = this.pointerToMeter(event);
    if (!pt || !this.view) return;
    const tol = this.snapTolerance();
    const layer = this.geometryLayer();
    let best: FloorplanPoint | null = null;
    let bestDist = tol;
    for (const room of layer?.rooms ?? []) {
      for (const vertex of room.polygon) {
        const d = Math.hypot(vertex[0] - pt[0], vertex[1] - pt[1]);
        if (d < bestDist) {
          bestDist = d;
          best = [vertex[0], vertex[1]];
        }
      }
      if (this.drawingPoints.length > 0) {
        const edge = nearestEdge(room.polygon, pt, bestDist);
        if (edge) {
          const a = room.polygon[edge.edgeIndex];
          const b = room.polygon[(edge.edgeIndex + 1) % room.polygon.length];
          best = [a[0] + (b[0] - a[0]) * edge.t, a[1] + (b[1] - a[1]) * edge.t];
          bestDist = edge.dist;
        }
      }
    }
    // 正在画的折线自身：首点放大提示闭合，相邻边也吸附
    const start = this.drawingPoints[0];
    if (start) {
      const d = Math.hypot(start[0] - pt[0], start[1] - pt[1]);
      if (d < bestDist) {
        best = [start[0], start[1]];
        bestDist = d;
      }
    }
    this.snapPoint = best;
  }

  /** 应用吸附：返回落点（吸附到就返回吸附点，否则原样，四舍五入到厘米）。 */
  private snapped(pt: FloorplanPoint): FloorplanPoint {
    if (this.snapPoint && this.tool === "room") return this.snapPoint;
    return [Math.round(pt[0] * 100) / 100, Math.round(pt[1] * 100) / 100];
  }

  // ---------- 快捷键 ----------

  private editingText(event: KeyboardEvent): boolean {
    // window 上的监听穿过 shadow DOM 后 target 恒为本面板宿主，必须取 composedPath 的最内层
    const el = event.composedPath()[0] as HTMLElement | null;
    if (!el?.tagName) return false;
    const tag = el.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
  }

  /** 最近一次指针按下是否按着 Shift（click 回调拿不到事件，只能这样带过去）。 */
  private lastClickShift = false;

  /** 任意左键按下都先关菜单（菜单项自己的点击在冒泡前已 stopPropagation）。 */
  private closeContextMenuOnOutside = (event: Event): void => {
    if (!this.contextMenu) return;
    const path = event.composedPath?.() ?? [];
    const insideMenu = path.some((node) => node instanceof HTMLElement && node.classList?.contains("context-menu"));
    if (!insideMenu) this.contextMenu = null;
  };

  private onKeyDown = (event: KeyboardEvent): void => {
    // 3D 弹窗是独立 <dialog>：开着时画布快捷键一律不响应，否则在弹窗里按 d/w/f
    // 会偷偷把工具栏换掉，回到画布才发现工具变了。Esc 留给 dialog 自己关。
    if (this.preview3d || this.renameDialog) return;
    // 浮层上的 Esc 不受下面「正在输入文字」的屏蔽：侧栏面板的关闭按钮就写着「关闭（Esc）」，
    // 而刚改完面板里的数字时焦点正好在输入框里。菜单开着时只关菜单，不顺手把面板一起关掉。
    if (event.key === "Escape" && (this.contextMenu || this.sheet)) {
      if (this.contextMenu) this.contextMenu = null;
      else this.sheet = null;
      return;
    }
    if (this.editingText(event)) return;
    const key = event.key.toLowerCase();
    const mod = event.metaKey || event.ctrlKey;
    if (mod && key === "z") {
      event.preventDefault();
      if (event.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if (mod && key === "y") {
      event.preventDefault();
      this.redo();
      return;
    }
    // Ctrl/Cmd+S 直接保存：编辑器里最常做的动作应该能在键盘上完成
    if (mod && key === "s") {
      event.preventDefault();
      void this.saveToDashboard();
      return;
    }
    if (mod || event.altKey) return;
    if (event.code === "Space") {
      if (!this.spaceHeld) {
        this.spaceHeld = true;
        this.snapPoint = null;
      }
      event.preventDefault();
      return;
    }
    const pick = (tool: Tool) => {
      // 字母快捷键不往 HA 传：HA 把 d 留给了全局「快速搜索栏」——按 D 切到门工具的同时搜索栏会弹出
      // 并抢走焦点，接着按的 W / F / V 全进了搜索框，工具栏上标的快捷键等于废了。
      // 焦点在输入框里时上面已经放过（editingText），不会走到这里。
      event.stopPropagation();
      this.pickTool(tool);
    };
    switch (key) {
      case "v":
        pick("select");
        break;
      case "r":
        pick("room");
        break;
      case "d":
        pick("door");
        break;
      case "w":
        pick("window");
        break;
      case "f":
        pick("furniture");
        break;
      case "enter":
        // 画到一半按 Enter 不足 3 个点也要给一句提示（与「闭合房间」按钮同一出口），不能毫无反应
        if (this.drawingPoints.length > 0) this.finishDrawing();
        else if (this.calibrationPts) this.confirmCalibration();
        break;
      case "escape":
        // 菜单 / 侧栏面板已在 onKeyDown 开头关掉；确认态优先撤回：Esc 的语义是"退出当前这一步"，不是删掉一层楼。
        if (this.confirmingDeleteFloor) {
          this.confirmingDeleteFloor = false;
          this.say(this.t("fp_editor.msg_cancel_del_floor"));
        } else if (this.drawingPoints.length > 0 || this.calibrationPts) {
          this.drawingPoints = [];
          this.calibrationPts = null;
          this.say(this.t("fp_editor.msg_cancelled"));
        } else if (this.tool !== "select") {
          // 画到一半的折线上面已经处理；走到这里的是「放门窗 / 放家具」这类放置工具：Esc 先退回选择工具
          this.pickTool("select");
          this.say(this.t("fp_editor.msg_exit_place"));
        } else if (this.multiSelection.length > 0 || this.marquee) {
          this.multiSelection = [];
          this.marquee = null;
          this.selection = null;
        } else this.selection = null;
        break;
      case "delete":
      case "backspace":
        if (this.selection) {
          event.preventDefault();
          this.deleteSelection();
        }
        break;
      case "+":
      case "=":
        this.zoomBy(ZOOM_STEP);
        break;
      case "-":
      case "_":
        this.zoomBy(1 / ZOOM_STEP);
        break;
      case "0":
        this.fitToContent();
        break;
      default:
        break;
    }
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === "Space") this.releaseSpace();
  };

  private releaseSpace = (): void => {
    this.spaceHeld = false;
    this.pan = null;
    this.panning = false;
  };

  private get floorId(): string {
    if (this.activeFloorId && this.doc.floors.some((floor) => floor.id === this.activeFloorId)) {
      return this.activeFloorId;
    }
    const first = this.doc.floors[0];
    this.activeFloorId = first ? first.id : null;
    return this.activeFloorId || "";
  }

  private get floorDoc() {
    return this.doc.floors.find((floor) => floor.id === this.floorId) || null;
  }

  // ---------- 画布坐标 ----------

  /** 屏幕坐标 → 画布米坐标（SVG getScreenCTM 标准逆变换）。 */
  private pointerToMeter(event: PointerEvent): FloorplanPoint | null {
    const svg = this.renderRoot.querySelector("svg.floorplan-canvas") as SVGSVGElement | null;
    if (!svg) return null;
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const local = point.matrixTransform(ctm.inverse());
    return [local.x, local.y];
  }

  // ---------- 底图 ----------

  /**
   * 引导清单第①步：优先打开「AI 识别」的文件选择——一张图直接出房间，是小白最省力的路径；
   * 没有识图服务时退回「上传底图」。
   */
  private openBaseImagePicker(prefer?: "analyze" | "upload"): void {
    const inputs = this.renderRoot?.querySelectorAll<HTMLInputElement>(".file-label input[type=file]");
    const analyzeInput = inputs?.[1];
    const baseInput = inputs?.[0];
    const ready = missingAnalyzeFields(this.analyzeCfg) === null;
    const wantAnalyze = prefer === "analyze" || (prefer !== "upload" && ready);
    (wantAnalyze && analyzeInput ? analyzeInput : baseInput)?.click();
  }

  private async onImageChosen(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const original = await fileToDataUrl(file);
      const size = await imageNaturalSize(original);
      const shrunk =
        needsResize(size.width, size.height)
          ? await shrinkDataUrl(original, size)
          : original;
      const finalSize = shrunk === original ? size : await imageNaturalSize(shrunk);
      if (shrunk !== original) {
        this.say(
          this.t("fp_editor.msg_image_shrunk", { w1: size.width, h1: size.height, w2: finalSize.width, h2: finalSize.height })
        );
      }
      // 初始比例假设图宽 15 米（常见户型图打印宽度），由「校准」修正。
      this.image = { dataUrl: shrunk, widthPx: finalSize.width, heightPx: finalSize.height, ppm: finalSize.width / 15 };
      this.calibrationPts = null;
      if (shrunk === original) {
        this.say(this.t("fp_editor.msg_image_loaded"));
      }
    } catch (_error) {
      this.say(this.t("fp_editor.msg_image_failed"));
    }
    input.value = "";
  }

  private onCanvasPointerDown(event: PointerEvent): void {
    this.lastClickShift = event.shiftKey;
    // 先给平移接管机会（空格 / 中键 / 右键 / 第二指）。接管后 this.pan / this.pinch 已置好，
    // 下面那行守卫会让绘制逻辑直接返回——同一元素上 stopPropagation 拦不住自己，只能靠状态。
    this.onCanvasPointerDownCapture(event);
    if (this.pan || this.pinch || this.spaceHeld || event.button !== 0) return;
    const raw = this.pointerToMeter(event);
    if (!raw) return;
    const pt = this.snapped(raw);
    if (this.calibrationPts) {
      this.calibrationPts = [...this.calibrationPts, pt];
      this.say(
        this.calibrationPts.length === 1
          ? this.t("fp_editor.msg_calib_pt1")
          : this.t("fp_editor.msg_calib_pt2")
      );
      return;
    }
    if (this.tool === "room") {
      // 点回起点就是闭合（画布提示也这么写）。以前只是再追加一个与首点重合的点，
      // 房间不会闭合，用户得再按一次 Enter；不足 3 个点时照常追加。
      const start = this.drawingPoints[0];
      if (start && this.drawingPoints.length >= 3 && Math.hypot(raw[0] - start[0], raw[1] - start[1]) <= this.snapTolerance()) {
        this.finishDrawing();
        return;
      }
      this.drawingPoints = [...this.drawingPoints, pt];
      return;
    }
    if (this.tool === "door" || this.tool === "window" || this.tool === "furniture") {
      // 点下只记坐标、抬起才落件：否则"按下想调方向"会直接多放一个物件。
      // 预览跟着指针走（见 placePreview），用户看得见落点再确认。
      this.placeDown = { at: pt, clientX: event.clientX, clientY: event.clientY };
      return;
    }
    // select 工具：按在房间上 = 拖动（Shift 拖 = 复制一份）；按在空白处 = 框选
    const target = event.target as SVGElement;
    const roomId = target.classList?.contains("room-poly") ? this.roomIdFromElement(target) : null;
    if (roomId) {
      const inMulti = this.multiSelection.some((item) => item.kind === "room" && item.id === roomId);
      const targets = inMulti ? this.multiSelection : [{ kind: "room" as const, id: roomId }];
      this.dragCtx = {
        start: pt,
        base: this.doc,
        targets,
        mode: event.shiftKey ? "copy" : "move",
        copyOf: event.shiftKey ? roomId : null,
        moved: false
      };
      this.undoStack.push(this.doc);
      this.canUndo = true;
      return;
    }
    if (target.closest?.("svg")) {
      this.dragCtx = { start: pt, base: this.doc, targets: [], mode: "marquee", copyOf: null, moved: false };
      this.marquee = { a: pt, b: pt };
    }
  }

  /**
   * 从事件目标反查房间 id。
   *
   * 优先读 `data-room-id`（多边形与顶点圆点都带），退化到向父节点上找：
   * 顶点圆点没有 id 时靠这条路找到它所属的房。以前按 points 字符串比对，
   * 浮点序列化差异会让匹配偶发失败，命中率不稳。
   */
  private roomIdFromElement(el: SVGElement): string | null {
    const withId = el.closest?.("[data-room-id]") as SVGElement | null;
    const direct = withId?.getAttribute("data-room-id");
    if (direct) return direct;
    const layer = this.geometryLayer();
    if (!layer) return null;
    const points = (el.getAttribute("points") || "").trim();
    if (!points) return null;
    const room = layer.rooms.find((candidate) => candidate.polygon.map((point) => `${point[0]},${point[1]}`).join(" ") === points);
    return room ? room.roomId : null;
  }

  private confirmCalibration(): void {
    const input = this.renderRoot.querySelector<HTMLInputElement>(".calibration-meters");
    const meters = Number(input?.value || 0);
    if (!this.image || !this.calibrationPts || this.calibrationPts.length < 2 || meters <= 0) {
      this.calibrationPts = null;
      this.say(this.t("fp_editor.msg_calib_cancelled"));
      return;
    }
    const [a, b] = this.calibrationPts;
    const pxPerMeter = Math.hypot(b[0] - a[0], b[1] - a[1]) / meters;
    this.image = { ...this.image, ppm: pxPerMeter > 0 ? pxPerMeter : this.image.ppm };
    this.calibrationPts = null;
    this.say(this.t("fp_editor.msg_calib_done", { px: pxPerMeter.toFixed(1) }));
  }

  // ---------- AI 识别 ----------

  private async onAnalyzeChosen(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const missing = missingAnalyzeFields(this.analyzeCfg, this.language);
    if (missing) {
      this.say(this.t("fp_editor.msg_ai_incomplete", { missing }));
      input.value = "";
      return;
    }
    this.busy = this.analyzeCfg.mode === "ha_query_image" || this.analyzeCfg.mode === "ai_task" ? this.t("fp_editor.busy_uploading") : this.t("fp_editor.busy_analyzing");
    try {
      const draft = await analyzeFloorplanImage(this.hass as HomeAssistant, file, this.analyzeCfg);
      const [linked, report] = autoLinkRooms(draft, this.areas, (name) => this.matchAreaByName(name));
      this.commit(linked);
      this.busy = "";
      // 识别完直接把视口飞到户型上，并选中第一间房：下一步（检查/关联）不用用户再找
      this.activeFloorId = linked.floors[0]?.id ?? null;
      this.selection = linked.floors[0]?.rooms[0] ? { kind: "room", floorId: linked.floors[0].id, id: linked.floors[0].rooms[0].id } : null;
      this.tool = "select";
      this.fitToContent();
      const sep = isChineseLanguage(this.language) ? "，" : ", ";
      const parts = [this.t("fp_editor.msg_ai_rooms", { count: linked.floors.reduce((n, floor) => n + floor.rooms.length, 0) })];
      if (report.areaMatches > 0) parts.push(this.t("fp_editor.msg_ai_matched_areas", { count: report.areaMatches }));
      if (report.outdoorMarks > 0) parts.push(this.t("fp_editor.msg_ai_outdoor", { count: report.outdoorMarks }));
      this.say(`${parts.join(sep)}${this.t("fp_editor.msg_ai_done_suffix")}`);
    } catch (error) {
      this.busy = "";
      this.say(error instanceof Error ? error.message : this.t("fp_editor.msg_ai_failed"));
    }
    input.value = "";
  }

  /** 更新识别配置的一个字段并落 localStorage；HA 集成识图同时回写 lucore_floorplan.ai_configure 持久化。 */
  private patchAnalyze(patch: Record<string, string>): void {
    this.analyzeCfg = { ...this.analyzeCfg, ...patch } as AnalyzeConfig;
    saveAnalyzeConfig(this.analyzeCfg);
    if (this.analyzeCfg.mode === "ha_query_image" && this.aiStatus?.available && this.hass) {
      const entryId = this.analyzeCfg.entryId.trim();
      const model = this.analyzeCfg.model.trim();
      if (entryId && model) {
        if (this.aiPersistTimer !== null) {
          window.clearTimeout(this.aiPersistTimer);
          this.aiPersistTimer = null;
        }
        const delay = "entryId" in patch ? 0 : 600;
        const persist = () => {
          this.aiPersistTimer = null;
          if (!this.hass) return;
          void configureHaAi(this.hass, { entryId, model }).catch(() => {});
        };
        if (delay === 0) persist();
        else this.aiPersistTimer = window.setTimeout(persist, delay);
      }
    }
  }

  /** 切换通道时给一份干净的默认值，避免残留其他通道的字段。 */
  private switchAnalyzeMode(mode: string): void {
    const base: Record<string, Record<string, string>> = {
      ha_query_image: { ...defaultHaQueryImageConfig(this.aiStatus, this.defaultAiModel()) },
      ai_task: { mode: "ai_task", taskName: this.t("fp_editor.ai_task_default_name") }
    };
    this.analyzeCfg = { ...(base[mode] ?? base.ha_query_image) } as AnalyzeConfig;
    saveAnalyzeConfig(this.analyzeCfg);
  }

  // ---------- 导入导出 ----------

  private async onJsonChosen(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const raw: unknown = JSON.parse(await file.text());
      const parsed = parseFloorplanDocument(raw);
      if (!parsed.doc) {
        this.say(this.t("fp_editor.msg_import_failed", { reason: parsed.warnings[0] || this.t("fp_editor.msg_invalid_doc") }));
        return;
      }
      const [linked, report] = autoLinkRooms(parsed.doc, this.areas, (name) => this.matchAreaByName(name));
      this.commit(linked);
      this.floorId;
      this.fitToContent();
      const note = report.areaMatches > 0 ? this.t("fp_editor.msg_import_matched", { count: report.areaMatches }) : "";
      this.say(
        parsed.warnings.length > 0
          ? this.t("fp_editor.msg_import_warn", { count: parsed.warnings.length, first: parsed.warnings[0] })
          : this.t("fp_editor.msg_import_ok", { note })
      );
    } catch (_error) {
      this.say(this.t("fp_editor.msg_invalid_json"));
    }
    input.value = "";
  }

  /** 保存前检查：一个区域都没关联就拦下，否则仪表盘上的户型图全是 0，等于白画。 */
  private blockedReason(): string | null {
    const unassigned = findRoomsWithoutArea(this.doc);
    if (unassigned.length > 0 && !hasAnyAreaAssignment(this.doc)) {
      const sep = isChineseLanguage(this.language) ? "、" : ", ";
      return this.t("fp_editor.msg_blocked_no_area", { rooms: unassigned.map((room) => room.roomName).join(sep) });
    }
    return null;
  }

  /** 提取 HA callWS 抛出的普通对象 { code, message } 或标准 Error 文本。 */
  private extractWsError(error: unknown): { code: string; message: string } {
    if (error instanceof Error) return { code: "", message: error.message };
    if (error && typeof error === "object") {
      const record = error as { code?: unknown; message?: unknown };
      const code = typeof record.code === "string" ? record.code : "";
      const message = typeof record.message === "string" ? record.message : "";
      if (message || code) return { code, message: message || code };
      try {
        return { code: "", message: JSON.stringify(error) };
      } catch {
        return { code: "", message: "" };
      }
    }
    return { code: "", message: typeof error === "string" ? error : "" };
  }

  /** 保存到仪表盘：走 lucore_floorplan.save_floorplan 服务写 www/floorplan.json，不下载文件。 */
  private async saveToDashboard(): Promise<void> {
    const blocked = this.blockedReason();
    if (blocked) {
      this.say(this.t("fp_editor.msg_save_cancelled", { reason: blocked }));
      return;
    }
    if (!this.hass) return;
    if (!this.hass.callWS) {
      this.exportJson({ silent: true });
      this.say(
        this.t("fp_editor.msg_save_no_service")
      );
      return;
    }
    // 连点会并发两次写入：第二次可能覆盖或报错，先挡住。
    if (this.busy) return;
    this.busy = this.t("fp_editor.busy_saving");
    try {
      const result = await this.hass.callWS<{ path?: string; response?: { path?: string } }>({
        type: "call_service",
        domain: "lucore_floorplan",
        service: "save_floorplan",
        service_data: { document: JSON.parse(JSON.stringify(this.doc)) },
        return_response: true
      });
      this.busy = "";
      // 同一个 SPA 里 loader 的 30s 文档缓存是模块级共享的：不清掉，切回仪表盘还是旧户型
      resetFloorplanDocumentCache();
      this.setDirty(false);
      // HA 2026.10 带响应服务返回 { context, response: { path } }，旧版本或测试直返 { path }
      const savedPath = result?.response?.path ?? result?.path;
      const pathSuffix = savedPath ? (isChineseLanguage(this.language) ? `（${savedPath}）` : ` (${savedPath})`) : "";
      this.say(this.t("fp_editor.msg_saved_ok", { path: pathSuffix }));
    } catch (error) {
      this.busy = "";
      const { code, message } = this.extractWsError(error);
      const isMissingService =
        code === "service_not_found" ||
        /service_not_found|unable to find service|service\s+\S+\s+not found|action\s+\S+\s+not found/i.test(message);
      if (isMissingService) {
        this.exportJson({ silent: true });
        this.say(
          this.t("fp_editor.msg_save_no_service")
        );
      } else {
        this.say(this.t("fp_editor.msg_save_failed", { reason: message || this.t("fp_editor.unknown_error") }));
      }
    }
  }

  private exportJson(options?: { silent?: boolean }): void {
    const blocked = this.blockedReason();
    if (blocked) {
      if (!options?.silent) this.say(this.t("fp_editor.msg_export_cancelled", { reason: blocked }));
      return;
    }
    const unassigned = findRoomsWithoutArea(this.doc);
    const blob = new Blob([JSON.stringify(this.doc, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "floorplan.json";
    link.click();
    URL.revokeObjectURL(url);
    if (options?.silent) return;
    const sep = isChineseLanguage(this.language) ? "、" : ", ";
    this.say(
      unassigned.length > 0
        ? this.t("fp_editor.msg_exported_partial", { rooms: unassigned.map((room) => room.roomName).join(sep) })
        : this.t("fp_editor.msg_exported_ok")
    );
  }

  // ---------- 顶点 / 家具拖拽 ----------

  private onVertexDown(event: PointerEvent, roomId: string, index: number): void {
    // 只有「选择」工具下才拖角点。画房间时按在角点上是要在画布上落一个点，事件得留给画布。
    if (this.tool !== "select") return;
    if (this.pan || this.pinch || this.spaceHeld || event.button !== 0) return;
    event.stopPropagation();
    const vertex = event.target as SVGElement;
    // 合成事件 / 指针已释放时 setPointerCapture 会抛，不能让后续的拖动监听挂不上
    try {
      vertex.setPointerCapture(event.pointerId);
    } catch (_error) {
      /* 非真实指针：靠元素自己的 move/up 监听也能完成拖动 */
    }
    const base = this.doc;
    this.undoStack.push(base);
    this.canUndo = true;
    // 没真挪动就别留撤销点：单击顶点只是选中房间，不该污染撤销栈
    let moved = false;
    const move = (moveEvent: PointerEvent) => {
      const pt = this.pointerToMeter(moveEvent);
      if (!pt) return;
      const next = moveVertex(this.doc, this.floorId, roomId, index, pt)[0];
      const room = next.floors.find((floor) => floor.id === this.floorId)?.rooms.find((item) => item.id === roomId);
      const before = base.floors.find((floor) => floor.id === this.floorId)?.rooms.find((item) => item.id === roomId);
      if (!moved && room && before) {
        const a = room.points[index];
        const b = before.points[index];
        if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.02) return;
        moved = true;
      }
      if (!moved) return;
      this.doc = next;
      this.setDirty(true);
    };
    const up = () => {
      vertex.removeEventListener("pointermove", move);
      vertex.removeEventListener("pointerup", up);
      if (!moved) {
        this.undoStack.pop();
        this.canUndo = this.undoStack.length > 0;
      }
    };
    vertex.addEventListener("pointermove", move);
    vertex.addEventListener("pointerup", up);
  }

  private onFixtureDown(event: PointerEvent, kind: "door" | "window" | "furniture", id: string): void {
    // 只有「选择」工具下才拖 / 选已有物件。画房间或在放门窗家具时按到已有物件，
    // 不能在这里 stopPropagation 把事件吞掉——否则画布收不到，角点丢失、新件也放不下去。
    if (this.tool !== "select") return;
    if (this.pan || this.pinch || this.spaceHeld || event.button !== 0) return;
    event.stopPropagation();
    // 拖的是已有物件：这一步画选中框与对齐参考线，放置虚框必须让位
    this.draggingFixture = true;
    this.pausePlacePreview(event);
    const el = event.target as SVGElement;
    try {
      el.setPointerCapture(event.pointerId);
    } catch (_error) {
      /* 同上：捕获失败不影响元素级监听 */
    }
    this.undoStack.push(this.doc);
    this.canUndo = true;
    const floorId = this.floorId;
    const base = this.doc;
    const inMulti = this.multiSelection.some((item) => item.kind === kind && item.id === id);
    const targets = inMulti ? this.multiSelection : [{ kind, id }];
    const start = this.pointerToMeter(event);
    this.alignGuide = null;
    const move = (moveEvent: PointerEvent) => {
      const pt = this.pointerToMeter(moveEvent);
      if (!pt) return;
      if (kind === "door" || kind === "window") {
        // 门窗贴着墙滑：投影到最近的墙边；鼠标离墙太远就保持原位，不会拖出"悬空"的孤件
        const onWall = slideFixtureOnWall(this.doc, floorId, kind, id, pt);
        if (onWall) {
          this.doc = moveFixture(this.doc, floorId, kind, id, onWall)[0];
          this.setDirty(true);
        }
        return;
      }
      if (!start) return;
      let offset: FloorplanPoint = [pt[0] - start[0], pt[1] - start[1]];
      if (targets.length === 1) {
        const item = base.floors.find((floor) => floor.id === floorId)?.furniture?.find((candidate) => candidate.id === id);
        if (item) {
          const size = fixtureFootprint(item);
          const half = size[0] / 2;
          const moving = { minX: item.at[0] - half + offset[0], maxX: item.at[0] + half + offset[0], minY: item.at[1] - size[1] / 2 + offset[1], maxY: item.at[1] + size[1] / 2 + offset[1] };
          const others = (base.floors.find((floor) => floor.id === floorId)?.furniture ?? [])
            .filter((candidate) => candidate.id !== id)
            .map((candidate) => {
              const s = fixtureFootprint(candidate);
              return { minX: candidate.at[0] - s[0] / 2, maxX: candidate.at[0] + s[0] / 2, minY: candidate.at[1] - s[1] / 2, maxY: candidate.at[1] + s[1] / 2 };
            });
          const guide = findAlignGuide(moving, others, 10 / (this.pxPerMeter || 60));
          if (guide) {
            offset = guide.axis === "x" ? [offset[0] + guide.offset, offset[1]] : [offset[0], offset[1] + guide.offset];
            this.alignGuide = { axis: guide.axis, pos: guide.pos };
          } else this.alignGuide = null;
        }
      }
      this.doc = translateSelection(base, floorId, targets, offset);
      this.setDirty(true);
    };
    const up = (upEvent: PointerEvent) => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      this.alignGuide = null;
      this.draggingFixture = false;
      // 只点了一下没拖动：撤销栈里这一笔不该留，否则 Ctrl+Z 要按两次才有可见变化
      if (this.doc === base) {
        this.undoStack.pop();
        this.canUndo = this.undoStack.length > 0;
      }
      // 松手时指针还压在被拖的物件上：重新压住虚框，等指针真的移开才让位，
      // 否则刚拖完的那一件立刻又被一个虚线框框住。
      this.pausePlacePreview(upEvent);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    this.selection = { kind, floorId, id };
    if (inMulti) this.multiSelection = targets;
  }

  // ---------- 右键菜单 ----------

  /** 右键菜单：按命中对象给三段式菜单；空白处给视图级菜单。 */
  private openContextMenu(event: MouseEvent): void {
    const shell = this.renderRoot.querySelector(".editor-shell") as HTMLElement | null;
    const rect = shell?.getBoundingClientRect() ?? { left: 0, top: 0, width: 0, height: 0 };
    // 指针被捕获或事件来自外壳时，event.target 未必是指针下的那个元素：按坐标重新命中
    const root = this.renderRoot as ShadowRoot | null;
    const target = ((root as ShadowRoot | undefined)?.elementFromPoint?.(event.clientX, event.clientY) ?? event.target) as SVGElement | null;
    const fixtureEl = target?.closest?.("[data-kind]") as SVGElement | null;
    const roomEl = target?.closest?.("[data-room-id]") as SVGElement | null;
    const kind = fixtureEl?.getAttribute("data-kind");
    const fixtureId = fixtureEl?.getAttribute("data-id");
    const roomId = roomEl?.getAttribute("data-room-id");
    // 右键点到的对象优先成为新选中：菜单里的动作都作用于它。
    // 点在空白处则弹画布菜单（适配视图 / 撤销 / 全选…），上一轮的选中原样保留。
    // 以前这里在没命中时沿用旧选中，结果只要选着东西就永远弹不出画布菜单。
    const hit: Selection | null =
      kind && fixtureId
        ? { kind: kind as "door" | "window" | "furniture", floorId: this.floorId, id: fixtureId }
        : roomId
          ? { kind: "room", floorId: this.floorId, id: roomId }
          : null;
    if (hit) {
      this.selection = hit;
      this.multiSelection = [];
    }
    let sections;
    if (hit?.kind === "room") {
      const room = (this.floorDoc?.rooms ?? []).find((item) => item.id === hit.id);
      sections = roomMenu({
        areaNames: this.sortedAreasForRoom(room?.name ?? ""),
        currentArea: room?.area ?? null,
        hasCopy: Boolean(room)
      }, this.language);
    } else if (hit?.kind === "door" || hit?.kind === "window") {
      const floor = this.floorDoc;
      const fixture =
        hit.kind === "door"
          ? (floor?.doors ?? []).find((item) => item.id === hit.id)
          : (floor?.windows ?? []).find((item) => item.id === hit.id);
      // 门洞 / 窗洞没有扇和框：菜单据此收起「开启状态」「颜色与材质」
      const openingKind =
        hit.kind === "door"
          ? ((fixture as FloorplanDocDoor | undefined)?.kind ?? "single")
          : ((fixture as FloorplanDocWindow | undefined)?.kind ?? "fixed");
      sections = fixtureMenu(hit.kind, {
        hasEntity: Boolean(fixture?.entity),
        doorState: (fixture as FloorplanDocDoor | undefined)?.state ?? "closed",
        openingKind
      }, this.language);
    } else if (hit?.kind === "furniture") {
      const item = (this.floorDoc?.furniture ?? []).find((candidate) => candidate.id === hit.id);
      sections = furnitureMenu({ hasEntity: Boolean(item?.entity), hasCustomSize: Boolean(item?.size) }, this.language);
    } else {
      sections = canvasMenu({
        canUndo: this.canUndo,
        canRedo: this.canRedo,
        hasSelection: Boolean(this.selection) || this.multiSelection.length > 0,
        hasRooms: (this.floorDoc?.rooms ?? []).length > 0
      }, this.language);
    }
    // 视口坐标 → 容器相对坐标。夹边按"容器"而不是窗口算：容器已经比窗口窄
    // （左侧还有 HA 侧栏），按窗口夹会把菜单放到容器外面去。
    const width = 240;
    const itemHeight = 32;
    const sectionGap = 9;
    const titleHeight = 24;
    const estimated = sections.reduce(
      (sum, section) => sum + section.items.length * itemHeight + (section.title ? titleHeight : 0) + sectionGap,
      14
    );
    const containerW = rect.width || window.innerWidth;
    const containerH = rect.height || window.innerHeight;
    const localX = event.clientX - rect.left;
    const localY = event.clientY - rect.top;
    this.contextMenu = {
      x: Math.max(8, Math.min(localX, containerW - width - 8)),
      y: Math.max(8, Math.min(localY, containerH - estimated - 8)),
      target: hit ? { kind: hit.kind, id: hit.id } : null,
      sections
    };
  }

  /** 区域候选按与房间名的相似度降序，最像的排最前（右键关联区域时一线可点）。 */
  private sortedAreasForRoom(roomName: string): Array<{ id: string; name: string }> {
    if (!roomName) return this.areas;
    return [...this.areas].sort((a, b) => nameSimilarity(roomName, b.name) - nameSimilarity(roomName, a.name));
  }

  /** 执行菜单动作。集中一处分发，菜单只负责"有哪些动作"。 */
  private handleMenuAction(item: ContextMenuItem): void {
    const floorId = this.floorId;
    const selection = this.selection;
    this.contextMenu = null;
    if (!floorId) return;
    const delta = item.action === "width-plus" ? 0.1 : item.action === "width-minus" ? -0.1 : 0;
    const fixtureFloor = this.floorDoc;
    const door = selection?.kind === "door" ? (fixtureFloor?.doors ?? []).find((d) => d.id === selection.id) : null;
    const win = selection?.kind === "window" ? (fixtureFloor?.windows ?? []).find((w) => w.id === selection.id) : null;
    const furn = selection?.kind === "furniture" ? (fixtureFloor?.furniture ?? []).find((f) => f.id === selection.id) : null;
    switch (item.action) {
      case "delete":
        this.deleteSelection();
        return;
      case "undo":
        this.undo();
        return;
      case "redo":
        this.redo();
        return;
      case "fit-view":
        this.fitToContent();
        return;
      case "zoom-in":
        this.zoomBy(ZOOM_STEP);
        return;
      case "zoom-out":
        this.zoomBy(1 / ZOOM_STEP);
        return;
      case "clear-selection":
        this.selection = null;
        this.multiSelection = [];
        return;
      case "select-all": {
        const floor = this.floorDoc;
        if (!floor) return;
        const all: Array<{ kind: "room" | "door" | "window" | "furniture"; id: string }> = floor.rooms.map((room) => ({ kind: "room" as const, id: room.id }));
        for (const d of floor.doors ?? []) if (d.id) all.push({ kind: "door", id: d.id });
        for (const w of floor.windows ?? []) if (w.id) all.push({ kind: "window", id: w.id });
        for (const f of floor.furniture ?? []) if (f.id) all.push({ kind: "furniture", id: f.id });
        this.commitMulti(all);
        this.say(this.t("fp_editor.msg_selected_all", { count: all.length }));
        return;
      }
      case "duplicate-room": {
        if (selection?.kind !== "room") return;
        const [next, copyId] = duplicateRoom(this.doc, floorId, selection.id, [0.6, 0.6], this.language);
        if (!copyId) return;
        this.commit(next);
        this.selection = { kind: "room", floorId, id: copyId };
        this.say(this.t("fp_editor.msg_duplicated_one"));
        return;
      }
      case "rename-room": {
        // 应用内对话框，不再借浏览器的 window.prompt
        if (selection?.kind !== "room") return;
        const current = (this.floorDoc?.rooms ?? []).find((room) => room.id === selection.id);
        this.renameDialog = { kind: "room", id: selection.id, value: current?.name ?? "" };
        return;
      }
      case "rename-furniture": {
        if (selection?.kind !== "furniture") return;
        this.renameDialog = { kind: "furniture", id: selection.id, value: furn?.name ?? "" };
        return;
      }
      case "assign-area":
        if (selection?.kind === "room" && item.value) this.commit(assignRoom(this.doc, floorId, selection.id, { area: item.value })[0]);
        return;
      case "flip-hinge":
        if (door) this.commit(updateDoor(this.doc, floorId, door.id!, { hinge: door.hinge === "end" ? "start" : "end" })[0]);
        return;
      case "flip-swing":
        if (door) this.commit(updateDoor(this.doc, floorId, door.id!, { swing: door.swing === "out" ? "in" : "out" })[0]);
        return;
      case "cycle-kind": {
        if (door) {
          const order = ["single", "double", "sliding", "opening"] as const;
          const nextKind = order[(order.indexOf((door.kind ?? "single") as (typeof order)[number]) + 1) % order.length];
          this.commit(updateDoor(this.doc, floorId, door.id!, { kind: nextKind })[0]);
          return;
        }
        if (!win) return;
        const order = ["fixed", "sliding", "casement", "opening"] as const;
        const nextKind = order[(order.indexOf((win.kind ?? "fixed") as (typeof order)[number]) + 1) % order.length];
        this.commit(updateWindow(this.doc, floorId, win.id!, { kind: nextKind })[0]);
        return;
      }
      case "set-door-state":
        if (door && item.value) this.commit(updateDoor(this.doc, floorId, door.id!, { state: item.value as DoorState })[0]);
        return;
      case "style-fixture":
      case "style-room": {
        // 外观分组在侧栏里，右键已经把对象选上了；等侧栏把它画出来再滚过去
        window.requestAnimationFrame(() => {
          const group = this.renderRoot.querySelector(".side [data-appearance]") as HTMLElement | null;
          group?.scrollIntoView({ block: "start", behavior: "smooth" });
        });
        return;
      }
      case "width-plus":
      case "width-minus": {
        if (door) this.commit(updateDoor(this.doc, floorId, door.id!, { width: door.width + delta })[0]);
        else if (win) this.commit(updateWindow(this.doc, floorId, win.id!, { width: win.width + delta })[0]);
        return;
      }
      case "bind-entity": {
        // 交给侧栏的实体选择器：它在同一处渲染候选与"本房间推荐"，比在菜单里塞几十项更好用
        window.requestAnimationFrame(() => {
          const picker = this.renderRoot.querySelector(".side .entity-picker, .side select[data-entity-picker]") as HTMLElement | null;
          picker?.scrollIntoView({ block: "center", behavior: "smooth" });
        });
        this.say(this.t("fp_editor.msg_pick_entity_right"));
        return;
      }
      case "rotate-90":
      case "rotate-15":
        if (furn) this.commit(rotateFurniture(this.doc, floorId, furn.id!, item.action === "rotate-90" ? 90 : 15)[0]);
        return;
      case "flip-180":
        if (furn) this.commit(rotateFurniture(this.doc, floorId, furn.id!, 180)[0]);
        return;
      case "size-reset":
        if (furn) this.commit(resizeFurniture(this.doc, floorId, furn.id!, null)[0]);
        return;
      case "label-bigger":
      case "label-smaller": {
        if (!selection) return;
        const step = item.action === "label-bigger" ? 0.1 : -0.1;
        this.bumpLabelScale(selection.kind, selection.id, step);
        return;
      }
      case "label-reset":
        if (selection) this.commit(setObjectLabelScale(this.doc, floorId, { kind: selection.kind, id: selection.id }, null)[0]);
        return;
      default:
        return;
    }
  }

  /** 对象标注字号微调：以"当前生效值"为基准增减，连点有累积效果。 */
  private bumpLabelScale(kind: "room" | "door" | "window" | "furniture", id: string, step: number): void {
    const floorId = this.floorId;
    if (!floorId) return;
    const floor = this.floorDoc;
    const scales = this.labelScales();
    const objectScale =
      kind === "room"
        ? (floor?.rooms ?? []).find((room) => room.id === id)?.labelScale
        : kind === "furniture"
          ? (floor?.furniture ?? []).find((item) => item.id === id)?.labelScale
          : kind === "door"
            ? (floor?.doors ?? []).find((item) => item.id === id)?.labelScale
            : (floor?.windows ?? []).find((item) => item.id === id)?.labelScale;
    const base = objectScale ?? (kind === "room" ? scales.room : kind === "furniture" ? scales.furniture : scales.fixture);
    this.commit(setObjectLabelScale(this.doc, floorId, { kind, id }, base + step)[0]);
  }

  /** 改名对话框的「确定」：空串照常提交（房间清空名字，家具回到类型默认名）。 */
  private submitRename(value: string): void {
    const state = this.renameDialog;
    this.closeRenameDialog();
    if (!state) return;
    if (state.kind === "room") {
      this.applyRoomRename(state.id, value);
      return;
    }
    const floorId = this.floorId;
    if (floorId) this.commit(renameFurniture(this.doc, floorId, state.id, value)[0]);
  }

  private closeRenameDialog(): void {
    const dialog = this.renderRoot?.querySelector("dialog.rename-dialog") as HTMLDialogElement | null;
    if (dialog?.open) dialog.close();
    this.renameDialog = null;
  }

  /** 改名对话框：原生 <dialog>，焦点陷阱、Esc、置顶层都交给浏览器。 */
  private renderRenameDialog(): TemplateResult | typeof nothing {
    const state = this.renameDialog;
    if (!state) return nothing;
    const isRoom = state.kind === "room";
    const label = isRoom ? this.t("fp_editor.rename_room_label") : this.t("fp_editor.rename_furn_label");
    return html`
      <dialog
        class="rename-dialog"
        aria-label=${label}
        @cancel=${(event: Event) => {
          event.preventDefault();
          this.closeRenameDialog();
        }}
      >
        <form
          @submit=${(event: SubmitEvent) => {
            event.preventDefault();
            const input = (event.currentTarget as HTMLFormElement).querySelector<HTMLInputElement>("input");
            this.submitRename(input?.value ?? "");
          }}
        >
          <h3 class="rename-title">${isRoom ? this.t("fp_editor.rename_room_title") : this.t("fp_editor.rename_furn_title")}</h3>
          <label>${label}<input type="text" maxlength="40" .value=${state.value} autocomplete="off" spellcheck="false" /></label>
          <div class="rename-actions">
            <button type="button" @click=${() => this.closeRenameDialog()}>${this.t("fp_editor.cancel")}</button>
            <button type="submit" class="primary">${this.t("fp_editor.confirm")}</button>
          </div>
        </form>
      </dialog>
    `;
  }

  /** 房间改名（菜单与侧栏共用）：名字对上区域就顺手关联，命中户外词就标户外。 */
  private applyRoomRename(roomId: string, rawName: string): void {
    const floorId = this.floorId;
    if (!floorId) return;
    const name = rawName.trim();
    const current = (this.floorDoc?.rooms ?? []).find((room) => room.id === roomId);
    const area = this.suggestAreaForName(name, current?.area ?? null);
    const patch: RoomPatch = { name };
    if (area) patch.area = area;
    if (!current?.outdoor && /阳台|露台|天台|庭院|花园|院子|车库|门廊|檐廊|balcony|terrace|patio|garden|yard|garage|porch|deck/i.test(name)) {
      patch.outdoor = true;
    }
    this.commit(assignRoom(this.doc, floorId, roomId, patch)[0]);
    if (area) this.say(this.t("fp_editor.msg_area_linked", { name: this.areas.find((candidate) => candidate.id === area)?.name ?? "" }));
  }

  // ---------- 放置预览 ----------

  /**
   * 压住放置虚框，直到指针真的移动过。
   *
   * 只记当前位置，不主动改 hoverPoint：改动 hoverPoint 会让虚框在别处闪一下，
   * 而这里要的效果是"什么都不显示"。
   */
  private pausePlacePreview(event: { clientX: number; clientY: number }): void {
    this.previewPaused = true;
    this.previewPauseAt = { x: event.clientX, y: event.clientY };
  }

  /** 放置预览几何：门窗吸附到最近墙面，家具按目录默认尺寸。 */
  private placePreview(): PlacePreview | null {
    if (this.tool !== "door" && this.tool !== "window" && this.tool !== "furniture") return null;
    if (this.previewPaused || this.panning || this.draggingFixture) return null;
    const at = this.hoverPoint;
    if (!at) return null;
    if (this.tool === "furniture") {
      const size = fixtureFootprint({ type: this.furnitureType, lightKind: this.furnitureType });
      return { kind: "furniture", at, width: size[0], size, rotation: 0, onWall: true };
    }
    const layer = this.geometryLayer();
    const snap = layer ? snapPointToWall(at, layer.rooms, SNAP_PLACE_TOLERANCE_M) : null;
    const width = this.tool === "door" ? DEFAULT_DOOR_WIDTH_M : DEFAULT_WINDOW_WIDTH_M;
    return {
      kind: this.tool,
      at: snap ? snap.point : at,
      width,
      size: [width, width],
      rotation: 0,
      onWall: Boolean(snap)
    };
  }

  /** 放置落件（pointerup 且没拖动时调用）。 */
  private placeAt(at: FloorplanPoint): void {
    const floorId = this.floorId;
    if (!floorId) {
      this.say(this.t("fp_editor.msg_add_floor_first"));
      return;
    }
    if (this.tool === "door" || this.tool === "window") {
      const layer = this.geometryLayer();
      const snap = layer ? snapPointToWall(at, layer.rooms, SNAP_PLACE_TOLERANCE_M) : null;
      if (!snap) {
        this.say(this.t("fp_editor.msg_opening_need_wall"));
        return;
      }
      const kind = this.tool;
      this.commit(
        kind === "door"
          ? addDoor(this.doc, floorId, snap.point, DEFAULT_DOOR_WIDTH_M)
          : addWindow(this.doc, floorId, snap.point, DEFAULT_WINDOW_WIDTH_M)
      );
      // 放下就选中：侧栏直接出现这樘门窗的宽度、开启状态与材质
      const floor = this.doc.floors.find((candidate) => candidate.id === floorId);
      const newest = (kind === "door" ? floor?.doors : floor?.windows)?.at(-1);
      if (newest?.id) this.selectPlaced({ kind, floorId, id: newest.id });
      return;
    }
    // 点击落件与拖拽落件走同一条路：放下就选中，侧栏直接出现新件的属性面板
    this.swallowRoomClick = true;
    this.placeFurnitureFromLibrary(this.furnitureType, at);
  }

  /**
   * 选中刚放下的物件，并吞掉紧跟着的那次 click。
   *
   * 落件是在 pointerup 里提交的；浏览器随后派发的 click 命中的还是指针底下
   * 原有的东西（多半是房间多边形），房间一接到就把选择改成它自己——
   * 用户刚放下一张床，侧栏却跳成了房间面板。
   */
  private selectPlaced(selection: { kind: "door" | "window" | "furniture"; floorId: string; id: string }): void {
    this.selection = selection;
    this.multiSelection = [];
    this.swallowRoomClick = true;
  }

  private swallowRoomClick = false;

  /**
   * 家具缩放 / 旋转手柄按下。
   *
   * 角手柄等比缩放（保持家具比例，Figma/Keynote 的 shift 行为），
   * 边手柄单轴缩放，旋转柄按"鼠标绕家具中心的夹角"改 rotation 并吸附到 15° 网格。
   * 拖拽过程不 push 撤销栈——一次拖动只算一步，撤销一次回到拖动前。
   */
  private onFixtureHandleDown(event: PointerEvent, kind: string, id: string, handle: FixtureHandle): void {
    if (this.tool !== "select") return;
    if (this.pan || this.pinch || this.spaceHeld || event.button !== 0) return;
    event.stopPropagation();
    if (kind !== "furniture") return;
    const floorId = this.floorId;
    const floor = this.floorDoc;
    if (!floorId || !floor) return;
    const item = (floor.furniture ?? []).find((candidate) => candidate.id === id);
    if (!item) return;
    const origin = this.pointerToMeter(event);
    if (!origin) return;
    this.selection = { kind: "furniture", floorId, id };
    this.multiSelection = [];
    this.undoStack.push(this.doc);
    this.canUndo = true;
    this.fixtureDrag = {
      baseSize: fixtureFootprint(item),
      baseRotation: item.rotation ?? 0,
      origin,
      at: item.at as FloorplanPoint
    };
    const el = event.target as SVGElement;
    this.capturePointer(el, event);
    const before = this.doc;
    const move = (moveEvent: PointerEvent) => this.updateFixtureDrag(moveEvent, id, handle);
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      this.fixtureDrag = null;
      // 只是点了一下手柄：没有实际改尺寸/角度就撤回这次撤销点，别让撤销栈白占一格
      if (this.doc === before) {
        this.undoStack.pop();
        this.canUndo = this.undoStack.length > 0;
        return;
      }
      this.setDirty(true);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  }

  /** 手柄拖动：按手柄方位改 size 或 rotation。 */
  private updateFixtureDrag(event: PointerEvent, id: string, handle: FixtureHandle): void {
    const drag = this.fixtureDrag;
    const floorId = this.floorId;
    if (!drag || !floorId) return;
    const pt = this.pointerToMeter(event);
    if (!pt) return;
    if (handle === "rotate") {
      const dx = pt[0] - drag.at[0];
      const dy = pt[1] - drag.at[1];
      // 屏幕上方是 -90°：atan2 的基准挪到"正上方=0°"，再吸到 15° 网格
      const deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
      this.doc = rotateFurnitureTo(this.doc, floorId, id, Math.round(deg / 15) * 15)[0];
      return;
    }
    // 用「鼠标相对按下点的位移」而不是「到中心的距离」：后者假定手柄正好在角上，
    // 一旦手柄画在框外或用户在把手附近按偏，尺寸就会跳变（实测能缩到 0.2m 下限）。
    const dx = pt[0] - drag.origin[0];
    const dy = pt[1] - drag.origin[1];
    // 位移转回家具未旋转的局部坐标系；旋转过 90° 的家具拖右边手柄也应该是改宽而不是改深
    const rad = (-drag.baseRotation * Math.PI) / 180;
    const localX = dx * Math.cos(rad) - dy * Math.sin(rad);
    const localY = dx * Math.sin(rad) + dy * Math.cos(rad);
    const signX = handle === "w" || handle === "nw" || handle === "sw" ? -1 : handle === "n" || handle === "s" ? 0 : 1;
    const signY = handle === "n" || handle === "nw" || handle === "ne" ? -1 : handle === "e" || handle === "w" ? 0 : 1;
    // 中心不动，只把一条边推出去：位移多少，尺寸就变多少（乘 2 会让手柄跑得比指针快一倍）
    let width = drag.baseSize[0] + signX * localX;
    let depth = drag.baseSize[1] + signY * localY;
    const corner = signX !== 0 && signY !== 0;
    if (corner) {
      // 角手柄等比（Figma / Keynote 的默认行为）：取变化更大的那一维，
      // 另一维按原比例跟随，避免拖出"人形的床"
      const ratioW = width / (drag.baseSize[0] || 1);
      const ratioD = depth / (drag.baseSize[1] || 1);
      const ratio = Math.abs(ratioW - 1) >= Math.abs(ratioD - 1) ? ratioW : ratioD;
      width = drag.baseSize[0] * ratio;
      depth = drag.baseSize[1] * ratio;
    }
    this.doc = resizeFurniture(this.doc, floorId, id, [width, depth])[0];
  }

  /** 侧栏属性面板改门窗字段：走 updateDoor / updateWindow，一次改动一次撤销。 */
  private patchFixture(kind: "door" | "window", id: string, patch: Record<string, unknown>): void {
    const floorId = this.floorId;
    if (!floorId) return;
    const typed = patch as FixturePatch;
    const [next] =
      kind === "door" ? updateDoor(this.doc, floorId, id, typed) : updateWindow(this.doc, floorId, id, typed);
    if (next === this.doc) return;
    this.commit(next);
  }

  /**
   * 在 HA 里现场创建一个区域并立刻关联到当前房间。
   *
   * 为什么不让用户去"设置 → 区域"手动建：户型图里房间名已经写好了，
   * 让他复制粘贴一遍纯属折腾。重名时自动加序号，避免 area_registry 里出现两个同名区域。
   */
  private async createAreaForRoom(roomId: string): Promise<void> {
    const room = this.floorDoc?.rooms.find((candidate) => candidate.id === roomId);
    const base = (room?.name ?? "").trim();
    if (!base) {
      this.say(this.t("fp_editor.msg_name_room_first"));
      return;
    }
    const callWS = this.hass?.callWS;
    if (!callWS) {
      this.say(this.t("fp_editor.msg_ha_not_ready"));
      return;
    }
    const taken = new Set(this.areas.map((area) => area.name.trim()));
    let name = base;
    for (let index = 2; taken.has(name) && index < 50; index += 1) name = `${base} ${index}`;
    this.busy = this.t("fp_editor.busy_creating_area");
    try {
      const created = await callWS.call(this.hass, {
        type: "config/area_registry/create",
        name
      });
      const areaId = (created as { area_id?: string } | undefined)?.area_id ?? null;
      if (!areaId) throw new Error(this.t("fp_editor.err_area_no_id"));
      this.areas = [...this.areas, { id: areaId, name }];
      const floorId = this.floorId;
      if (floorId) this.commit(assignRoom(this.doc, floorId, roomId, { name, area: areaId })[0]);
      this.say(this.t("fp_editor.msg_area_created", { name }));
    } catch (error) {
      this.say(this.t("fp_editor.msg_area_create_failed", { reason: error instanceof Error ? error.message : String(error) }));
    } finally {
      this.busy = "";
    }
  }

  /** 批量复制选中的房间（多选面板按钮）：一次 commit，副本错开半米。 */
  private duplicateSelection(): void {
    const rooms = this.multiSelection.filter((item) => item.kind === "room").map((item) => item.id);
    if (rooms.length === 0) return;
    const [next, created] = duplicateSelection(this.doc, this.floorId, rooms, this.language);
    if (created.length === 0) return;
    this.commit(next);
    this.multiSelection = created.map((id) => ({ kind: "room" as const, id }));
    this.selection = { kind: "room", floorId: this.floorId, id: created[0] };
    this.say(this.t("fp_editor.msg_duplicated_multi", { count: created.length }));
  }

  private deleteSelection(): void {
    if (!this.selection) return;
    const floorId = this.selection.floorId;
    if (this.multiSelection.length > 1) {
      // 先删构件再删房间：房间删掉后其墙上的门窗本来就不再吸附，顺序无所谓，但一次 commit 一次撤销
      let next = this.doc;
      for (const item of this.multiSelection) {
        if (item.kind === "room") next = deleteRoom(next, floorId, item.id)[0];
        else next = deleteFixture(next, floorId, item.kind, item.id)[0];
      }
      this.commit(next);
      this.multiSelection = [];
      this.selection = null;
      return;
    }
    const { kind, id } = this.selection;
    this.commit(kind === "room" ? deleteRoom(this.doc, floorId, id)[0] : deleteFixture(this.doc, floorId, kind, id)[0]);
    this.selection = null;
  }

  // ---------- 渲染 ----------

  private geometryLayer(): FloorplanGeometryLayer | null {
    if (!this.floorDoc) return null;
    const areas = this.areas.map((area) => ({ area_id: area.id, name: area.name }));
    const layers = buildFloorplanGeometry(this.doc, areas, this.haFloors);
    return layers.find((layer) => layer.docFloorId === this.floorId) || null;
  }

  private applyPreviewPreset(preset: IsoViewPreset): void {
    const next = applyViewPreset(preset, this.previewYaw, this.previewPitch);
    this.previewYaw = next.yaw;
    this.previewPitch = next.pitch;
    saveIsoViewConfig(next);
  }

  /** 3D 预览弹窗：真实 WebGL 场景，左键旋转 / 滚轮·捏合缩放 / 右键·Shift 平移 / 点击拾取选中家具。 */
  private renderPreview3dModal(): TemplateResult {
    const layer = this.geometryLayer() ?? null;
    const state: Preview3dModalState = {
      language: this.language,
      open: this.preview3d,
      layer,
      litRoomIds: this.litRoomIds(),
      boundStates: layer ? this.boundStatesFor(layer) : null,
      roomLights: layer ? this.roomLightsFor(layer) : null,
      yaw: this.previewYaw,
      pitch: this.previewPitch,
      zoom: this.previewZoom,
      panX: this.previewPanX,
      panY: this.previewPanY,
      cutaway: this.previewCutaway,
      labels: this.previewLabels
    };
    return renderPreview3dModal(state, {
      onClose: () => {
        this.preview3d = false;
        // 手势里只回写内存字段，关弹窗时才把视角落到 localStorage，
        // 与仪表盘立体视图"松手才存"一致，免得每帧写一次。
        saveIsoViewConfig({ yaw: this.previewYaw, pitch: this.previewPitch });
      },
      onView: (camera) => {
        this.previewYaw = camera.yaw;
        this.previewPitch = camera.pitch;
        this.previewZoom = camera.zoom;
        this.previewPanX = camera.panX;
        this.previewPanY = camera.panY;
      },
      onToggleCutaway: () => {
        this.previewCutaway = !this.previewCutaway;
      },
      onToggleLabels: () => {
        this.previewLabels = !this.previewLabels;
      },
      onReset: () => {
        this.previewZoom = 1;
        this.previewPanX = 0;
        this.previewPanY = 0;
        this.previewCutaway = true;
        this.previewLabels = true;
        this.applyPreviewPreset("iso");
      },
      onPreset: (preset) => {
        // 预设只改朝向：缩放与平移是用户自己调出来的，切个视角不该顺手把它清掉
        this.applyPreviewPreset(preset);
      },
      onPickFurniture: (id) => {
        const floorId = this.floorId;
        if (!floorId) return;
        this.selection = { kind: "furniture", floorId, id };
        this.multiSelection = [];
        this.pickTool("select");
        this.say(this.t("fp_editor.msg_3d_selected"));
      }
    });
  }

  /** 编辑器里没有实时灯态，只有绑定实体且当前开启的房间算"亮灯"。 */
  private litRoomIds(): Set<string> {
    const lit = new Set<string>();
    const layer = this.geometryLayer();
    if (!layer) return lit;
    for (const room of layer.rooms) {
      if (this.roomLightsOf(layer, room).on > 0) lit.add(room.roomId);
    }
    return lit;
  }

  /**
   * 房间里的灯：按"家具位置落在房间多边形内"归属。
   *
   * 这里原先的判断是 `selectedRoomAreaIdOf(room.roomId) === room.areaId`，
   * 两个值来自同一个房间对象，恒等 —— 等于没过滤，任何一盏灯开着就会
   * 把所有关联了区域房间都点成"亮灯"。改成按几何归属。
   */
  private roomLightsOf(
    layer: FloorplanGeometryLayer,
    room: FloorplanGeometryLayer["rooms"][number]
  ): Preview3dRoomLight {
    const hass = this.hass as unknown as HassLike | undefined;
    const states: BoundEntityState[] = [];
    for (const item of layer.furniture) {
      if (!item.entityId || !pointInPolygon(item.at, room.polygon)) continue;
      const state = resolveBoundEntity(hass, item.entityId);
      if (state && state.domain === "light" && state.available) states.push(state);
    }
    if (states.length === 0) return { on: 0, brightness: 0, colorTempKelvin: null };
    const onStates = states.filter((state) => state.on);
    const brightness =
      onStates.length === 0
        ? 0
        : onStates.reduce((sum, state) => sum + (state.brightness ?? 255), 0) / onStates.length;
    // 色温取亮着的灯的中位数：混色温房间里单取第一盏会很偏
    const kelvins = onStates
      .map((state) => state.colorTempKelvin)
      .filter((value): value is number => typeof value === "number" && Number.isFinite(value))
      .sort((left, right) => left - right);
    return {
      on: onStates.length,
      brightness,
      colorTempKelvin: kelvins.length > 0 ? kelvins[Math.floor(kelvins.length / 2)] : null
    };
  }

  /** 家具 id → 绑定实体实时状态；与仪表盘户型卡同口径（只收有绑定的家具）。 */
  private boundStatesFor(layer: FloorplanGeometryLayer): Map<string, BoundEntityState> {
    const result = new Map<string, BoundEntityState>();
    const hass = this.hass as unknown as HassLike | undefined;
    for (const item of layer.furniture) {
      if (!item.entityId) continue;
      const state = resolveBoundEntity(hass, item.entityId);
      if (state) result.set(item.id, state);
    }
    return result;
  }

  /** 房间 id → 照明参数，供 3D 弹窗打点光源。 */
  private roomLightsFor(layer: FloorplanGeometryLayer): Map<string, Preview3dRoomLight> {
    const result = new Map<string, Preview3dRoomLight>();
    for (const room of layer.rooms) result.set(room.roomId, this.roomLightsOf(layer, room));
    return result;
  }

  private canvasHint(): string | null {
    if (this.calibrationPts) return this.calibrationPts.length === 1 ? this.t("fp_editor.hud_calib_1") : this.t("fp_editor.hud_calib_0");
    if (this.spaceHeld || this.panning) return this.t("fp_editor.hud_panning");
    switch (this.tool) {
      case "room":
        if (this.drawingPoints.length === 0) return this.t("fp_editor.hud_room_start");
        return this.drawingPoints.length >= 3 ? this.t("fp_editor.hud_room_close") : this.t("fp_editor.hud_room_more");
      case "door":
        return this.t("fp_editor.hud_door");
      case "window":
        return this.t("fp_editor.hud_window");
      case "furniture":
        return this.t("fp_editor.hud_furniture", { name: furnitureLabel(this.furnitureType, this.language) });
      default:
        return this.selection ? this.t("fp_editor.hud_select_active") : this.t("fp_editor.hud_select_idle");
    }
  }

  private renderCanvas(): TemplateResult {
    this.updatePxPerMeter();
    const floorRooms = this.floorDoc?.rooms ?? [];
    const empty = !this.image && floorRooms.length === 0;
    return renderEditorCanvas(
      {
        language: this.language,
        layer: this.geometryLayer(),
        image: this.image,
        imageOpacity: this.imageOpacity,
        drawingPoints: this.drawingPoints,
        calibrationPts: this.calibrationPts,
        selectedRoomId: this.selection?.kind === "room" ? this.selection.id : null,
        selectedFixture:
          this.selection && this.selection.kind !== "room"
            ? { kind: this.selection.kind, id: this.selection.id }
            : null,
        labelScale: this.doc.labelScale ?? 1,
        labelScales: this.labelScales(),
        labelMode: this.doc.labelMode ?? "full",
        litRooms: this.litRoomIds(),
        view: this.view,
        zoomPercent: this.zoomPercent,
        panning: this.panning,
        spaceHeld: this.spaceHeld,
        pxPerMeter: this.pxPerMeter,
        snapPoint: this.snapPoint,
        hint: this.canvasHint(),
        empty,
        analyzeReady: missingAnalyzeFields(this.analyzeCfg) === null,
        tool: this.tool,
        multiSelection: this.multiSelection,
        marquee: this.marquee,
        tracePreview: this.tracePreviewMeters(),
        alignGuide: this.alignGuide,
        sceneBounds: this.sceneBounds(),
        placePreview: this.placePreview()
      },
      {
        onSelectRoom: (roomId) => {
          // 画房间 / 放置工具下，落在房间里的那一下是给当前工具的，不改选中
          if (this.tool !== "select") return;
          if (this.dragCtx?.moved) return; // 拖完房间冒出来的 click 不再改选择
          if (this.swallowRoomClick) {
            // 刚落件的那次点击：新件是选中项，不改成选它底下的房间
            this.swallowRoomClick = false;
            return;
          }
          // Shift+点是逐个累加：多选里只剩一项时 multiSelection 会被清空，但那一项还在 selection 里，
          // 所以累加的起点要把它算上，否则第二次 Shift+点永远只凑出一项、多选加不起来。
          const base = this.multiSelection.length > 0
            ? this.multiSelection
            : this.selection
              ? [{ kind: this.selection.kind, id: this.selection.id }]
              : [];
          const exists = base.some((item) => item.kind === "room" && item.id === roomId);
          if (this.lastClickShift && !exists) {
            this.commitMulti([...base, { kind: "room", id: roomId }]);
            this.say(this.t("fp_editor.msg_multi_added"));
          } else if (this.lastClickShift && exists) {
            this.commitMulti(base.filter((item) => !(item.kind === "room" && item.id === roomId)));
          } else if (this.multiSelection.length <= 1) {
            this.selection = { kind: "room", floorId: this.floorId, id: roomId };
            this.multiSelection = [];
          }
        },
        onVertexDown: (event, roomId, index) => this.onVertexDown(event, roomId, index),
        onFixtureDown: (event, kind, id) => this.onFixtureDown(event, kind, id),
        onFixtureHandleDown: (event, kind, id, handle) => this.onFixtureHandleDown(event, kind, id, handle),
        onPointerDown: (event) => this.onCanvasPointerDown(event),
        onPointerMove: (event) => this.onCanvasPointerMove(event),
        onPointerUp: (event) => this.onCanvasPointerUp(event),
      onPointerLeave: () => {
        // 指针离开画布：放置预览该消失，否则虚线停在最后一处，像是已经落好了一件
        if (this.hoverPoint) this.hoverPoint = null;
      },
        onWheel: (event) => this.onCanvasWheel(event),
        onZoom: (factor) => this.zoomBy(factor),
        onFitView: () => this.fitToContent(),
        onEmptyPick: (choice) => this.onEmptyPick(choice)
      }
    );
  }

  /** 主选中房间（或选中家具所在房间）的名字，给家具下拉置顶"适合这个房间"。 */
  private selectedRoomName(): string | null {
    if (this.selection?.kind === "room") {
      return this.floorDoc?.rooms.find((room) => room.id === this.selection!.id)?.name ?? null;
    }
    const areaId = this.selectedRoomAreaId();
    if (areaId) return this.areas.find((area) => area.id === areaId)?.name ?? null;
    return null;
  }

  /** 当前楼层所有房间的包围盒并集（参考线画满整个户型用）。 */
  private sceneBounds(): { minX: number; minY: number; maxX: number; maxY: number } | null {
    const rooms = this.floorDoc?.rooms ?? [];
    if (rooms.length === 0) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const room of rooms) {
      const b = roomBounds(room);
      minX = Math.min(minX, b.minX);
      minY = Math.min(minY, b.minY);
      maxX = Math.max(maxX, b.maxX);
      maxY = Math.max(maxY, b.maxY);
    }
    return { minX, minY, maxX, maxY };
  }

  /** 空画布三选一：识图 / 上传底图 / 放一间 3×3 米房间（按钮名要说实话：点下去不是进入手绘，而是直接得到一间可拖角点的默认房间）。 */
  private onEmptyPick(choice: "analyze" | "upload" | "draw"): void {
    if (choice === "analyze" || choice === "upload") {
      this.openBaseImagePicker(choice);
      return;
    }
    if (!this.floorId) {
      const level = this.doc.floors.length;
      const id = this.nextFloorId();
      this.commit(addFloor(this.doc, { id, level })[0]);
      this.switchFloor(id);
    }
    const floorId = this.floorId;
    const [next, error] = closeRoom(this.doc, floorId, [
      [1, 1],
      [4, 1],
      [4, 4],
      [1, 4]
    ]);
    if (error) return;
    this.commit(next);
    const roomId = next.floors.find((floor) => floor.id === floorId)?.rooms.slice(-1)[0]?.id;
    if (roomId) this.selection = { kind: "room", floorId, id: roomId };
    this.pickTool("select");
    this.say(this.t("fp_editor.msg_starter_placed"));
  }

  /**
   * 顶栏进度：2px 细条 + 一句话。以前五步向导常驻侧栏最上面（≈210px 高），
   * 右侧是操作区，被占着很难受；进度是"看一眼"的信息，缩成顶栏一条。
   */
  private renderProgress(): TemplateResult {
    const progress = guideProgress({
      language: this.language,
      doc: this.doc,
      activeFloorId: this.activeFloorId,
      floorRooms: this.floorDoc?.rooms ?? [],
      orphaned: false,
      saveBlocked: null,
      selection: this.selection,
      multiSelection: this.multiSelection,
      image: this.image,
      imageOpacity: this.imageOpacity,
      calibrationPts: this.calibrationPts,
      areas: this.areas,
      analyzeCfg: this.analyzeCfg,
      hasAiTaskService: false,
      taskEntities: [],
      hasQueryImageService: false,
      haAiEntries: this.haAiEntries,
      aiStatus: this.aiStatus,
      aiSetupBusy: false,
      aiSetupError: "",
      traceAvailable: false,
      traceBusy: false,
      traceNotice: "",
      traceCount: 0,
      analyzeReady: false,
      entities: [],
      roomAreaId: null,
      areaNames: new Map(),
      entityFilters: new Map(),
      message: "",
      busy: "",
      assignedCount: (this.floorDoc?.rooms ?? []).filter((room) => room.area).length,
      labelScales: this.labelScales(),
      dirty: this.dirty,
      confirmingDeleteFloor: false,
      sheet: null
    });
    if (progress.done >= progress.total) return html`${nothing}`;
    return html`<span class="topbar-progress" title=${`${this.t("fp_editor.guide_prefix")}${progress.label}`}>
      <span class="topbar-progress-track"><span style=${`width:${Math.round((progress.done / progress.total) * 100)}%`}></span></span>
      <span class="topbar-progress-text">${progress.done}/${progress.total} ${progress.label}</span>
    </span>`;
  }

  private renderToolbar(): TemplateResult {
    return renderToolbar(
      {
        language: this.language,
        tool: this.tool,
        furnitureType: this.furnitureType,
        canUndo: this.canUndo,
        canRedo: this.canRedo,
        hasFurnitureSelection: this.selection?.kind === "furniture",
        furnitureLabel: furnitureLabel(this.furnitureType, this.language),
        preview3d: this.preview3d
      },
      {
        onPickTool: (tool) => this.pickTool(tool),
        onFinishRoom: () => this.finishDrawing(),
        onPickFurnitureType: (type) => this.pickFurnitureType(type),
        onFocusLibrary: () => this.focusLibrarySearch(),
        onRotateFurniture: () => {
          if (this.selection?.kind === "furniture") {
            this.commit(rotateFurniture(this.doc, this.selection.floorId, this.selection.id, 15)[0]);
          }
        },
        onUndo: () => this.undo(),
        onRedo: () => this.redo(),
        onOpen3d: () => {
          this.preview3d = true;
        }
      }
    );
  }

  // ---------- 素材库 ----------

  private renderLibrary(): TemplateResult {
    return renderLibrary(
      {
        language: this.language,
        furnitureType: this.furnitureType,
        roomName: this.selectedRoomName(),
        category: this.libraryCategory,
        query: this.libraryQuery,
        recent: this.libraryRecent,
        dragging: this.libraryDragging
      },
      {
        onPick: (type) => this.pickFurnitureType(type),
        onCategory: (id) => {
          // 手选分类就退出搜索态，否则网格还停在搜索结果上
          this.libraryQuery = "";
          this.libraryCategory = id;
        },
        onSearch: (query) => {
          this.libraryQuery = query;
        },
        onClose: () => this.pickTool("select"),
        onTilePointerDown: (type, event) => this.onLibraryTilePointerDown(type, event)
      }
    );
  }

  /** 选中一种家具：进入放置工具并记进「最近使用」。 */
  private pickFurnitureType(type: string): void {
    // 从素材库拖出去落件的那一下松手，浏览器还会给磁贴补一个 click：那一下不算「选中」
    if (performance.now() - this.libraryDroppedAt < 400) return;
    this.furnitureType = type;
    this.pickTool("furniture");
    this.libraryRecent = pushRecent(this.libraryRecent, type);
    writeLibraryRecent(this.libraryRecent);
  }

  private focusLibrarySearch(): void {
    this.pickTool("furniture");
    const input = this.renderRoot?.querySelector<HTMLInputElement>(".library-search input");
    if (input) {
      input.focus();
      input.select();
    } else {
      // 素材库随工具出现，要等一轮渲染
      this.updateComplete.then(() => this.renderRoot?.querySelector<HTMLInputElement>(".library-search input")?.focus());
    }
  }

  private libraryDrag: { type: string; x: number; y: number; active: boolean } | null = null;
  private libraryDroppedAt = 0;

  /** 磁贴上按下：拖出素材库就是拖拽放置，原地松手就是普通点击（走 onPick）。 */
  private onLibraryTilePointerDown(type: string, event: PointerEvent): void {
    if (event.button !== 0) return;
    this.libraryDrag = { type, x: event.clientX, y: event.clientY, active: false };
    window.addEventListener("pointermove", this.onLibraryDragMove);
    window.addEventListener("pointerup", this.onLibraryDragEnd);
    window.addEventListener("pointercancel", this.onLibraryDragEnd);
  }

  private onLibraryDragMove = (event: PointerEvent): void => {
    const drag = this.libraryDrag;
    if (!drag) return;
    if (!drag.active) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
      drag.active = true;
      this.libraryDragging = drag.type;
    }
    this.positionLibraryGhost(event.clientX, event.clientY);
  };

  private onLibraryDragEnd = (event: PointerEvent): void => {
    const drag = this.libraryDrag;
    this.libraryDrag = null;
    window.removeEventListener("pointermove", this.onLibraryDragMove);
    window.removeEventListener("pointerup", this.onLibraryDragEnd);
    window.removeEventListener("pointercancel", this.onLibraryDragEnd);
    if (!drag?.active) return;
    this.libraryDragging = null;
    this.libraryDroppedAt = performance.now();
    // 松手点必须在画布上：落在侧栏、素材库上时逆变换照样算得出米坐标，会把家具放到户型外面
    const wrap = this.renderRoot?.querySelector(".canvas-wrap")?.getBoundingClientRect();
    const onCanvas =
      Boolean(wrap) &&
      event.clientX >= (wrap?.left ?? 0) &&
      event.clientX <= (wrap?.right ?? 0) &&
      event.clientY >= (wrap?.top ?? 0) &&
      event.clientY <= (wrap?.bottom ?? 0);
    const placed = onCanvas ? this.placeFurnitureFromLibrary(drag.type, this.pointerToMeter(event)) : false;
    if (placed) {
      // 落件后压住虚框：指针正停在新物件上（原因同 onCanvasPointerUp 里的落件）
      this.pausePlacePreview(event);
    } else {
      this.say(this.t("fp_editor.msg_drop_on_canvas"));
    }
  };

  private positionLibraryGhost(x: number, y: number): void {
    const ghost = this.renderRoot?.querySelector<HTMLElement>(".library-ghost");
    if (ghost) ghost.style.transform = `translate(${x}px, ${y}px)`;
  }

  /** 拖拽落件：放下就选中它，侧栏直接出现「绑定设备」。返回是否放成。 */
  private placeFurnitureFromLibrary(type: string, at: FloorplanPoint | null): boolean {
    const floorId = this.floorId;
    if (!at || !floorId) return false;
    this.furnitureType = type;
    this.pickTool("furniture");
    this.libraryRecent = pushRecent(this.libraryRecent, type);
    writeLibraryRecent(this.libraryRecent);
    this.commit(addFixtureFurniture(this.doc, floorId, type, at));
    // addFixtureFurniture 把新件追加在数组末尾并一定带 id（类型上 id 可选，是给手写文档留的余地）
    const newest = (this.doc.floors.find((floor) => floor.id === floorId)?.furniture ?? []).at(-1);
    if (newest?.id) this.selection = { kind: "furniture", floorId, id: newest.id };
    return true;
  }

  private finishDrawing(): void {
    const floorId = this.floorId;
    if (!floorId) {
      this.say(this.t("fp_editor.msg_add_floor_first"));
      return;
    }
    const [next, error] = closeRoom(this.doc, floorId, this.drawingPoints);
    if (error) {
      this.say(error.code === "too_few_points" ? this.t("fp_editor.msg_too_few_points", { count: this.drawingPoints.length }) : this.t("fp_editor.msg_floor_missing"));
      return;
    }
    this.drawingPoints = [];
    const roomId = next.floors.find((floor) => floor.id === floorId)?.rooms.slice(-1)[0]?.id;
    if (!roomId) return;
    this.commit(next);
    this.selection = { kind: "room", floorId, id: roomId };
    // 新房间还没有名字，闭合就把光标放进右侧名字框：之前注释写着"已聚焦"但实际
    // 没有任何 focus() 调用，用户得自己挪到侧栏。渲染完成后再找输入框。
    void this.updateComplete.then(() => {
      const input = this.renderRoot.querySelector<HTMLInputElement>(".side input.room-name");
      input?.focus();
      input?.select();
    });
    this.say(this.t("fp_editor.msg_room_closed"));
  }

  /**
   * 标注字号的分类倍率：物件级由渲染层逐项覆盖，这里只给"类别"值。
   * 回退链 物件 → 类别 → 文档全局 → 1，不做相乘（用户在三处看到同一个数字就是同一档大小）。
   */
  private labelScales(): LabelScales {
    const global = this.doc.labelScale ?? 1;
    const labels = this.doc.labels ?? {};
    return {
      room: labels.room ?? global,
      furniture: labels.furniture ?? global,
      fixture: labels.fixture ?? global
    };
  }

  /**
   * 按名字给房间推荐一个 区域：相似度最高的那个。
   *
   * 只在相似度足够高时才返回，避免"主卧"被错配到"主卫"。
   * `nameSimilarity` 来自 domain/matching：去品类词后比较，
   * 「客厅」与「客厅区」这类同义写法能命中，「卧室」与「次卧」不会。
   */
  private suggestAreaForName(roomName: string, excludeAreaId: string | null): string | null {
    const name = roomName.trim();
    if (!name) return null;
    let best: { id: string; score: number } | null = null;
    for (const area of this.areas) {
      if (area.id === excludeAreaId) continue;
      const score = nameSimilarity(name, area.name);
      if (!best || score > best.score) best = { id: area.id, score };
    }
    return best && best.score >= 0.99 ? best.id : null;
  }

  /**
   * 按房间名匹配 区域（去空白、忽略大小写）。
   * 返回匹配到的 area_id；没有房间名或对不上返回 null。
   * 只做精确匹配：模糊匹配"主卧"↔"卧室"这类判断在真实家庭里经常出错，
   * 错绑区域会让灯具统计与推荐全部跑偏，宁可让用户手选。
   */
  private matchAreaByName(roomName: string, excludeAreaId?: string): string | null {
    const key = roomName.trim().toLowerCase();
    if (!key) return null;
    const hit = this.areas.find((area) => area.name.trim().toLowerCase() === key && area.id !== excludeAreaId);
    return hit ? hit.id : null;
  }

  /**
   * 给家具绑定/解绑 HA 实体。
   *
   * 走不可变文档操作（commit）：绑定关系要进撤销栈，
   * 用户选错了能 Ctrl+Z 退回去，而不是被逼重新放一遍家具。
   */
  private bindEntity(furnitureId: string, entityId: string): void {
    const floorId = this.floorId;
    if (!floorId) return;
    const floor = this.doc.floors.find((candidate) => candidate.id === floorId);
    if (!floor) return;
    const next = {
      ...this.doc,
      floors: this.doc.floors.map((candidate) =>
        candidate.id !== floorId
          ? candidate
          : {
              ...candidate,
              furniture: (candidate.furniture ?? []).map((item) => {
                if (item.id !== furnitureId) return item;
                // entityId 为空 = 解绑：删掉字段而不是写空串，保持文档干净
                const { entity: _drop, ...rest } = item;
                return entityId ? { ...rest, entity: entityId } : rest;
              })
            }
      )
    };
    this.commit(next);
    this.say(entityId ? this.t("fp_editor.msg_entity_bound", { entityId }) : this.t("fp_editor.msg_entity_unbound"));
  }

  /**
   * 记下某个物件的实体搜索词 / 类型筛选。
   *
   * `key` 是 `entityFilterKey(floorId, kind, id)`：门窗 id 每层各自从 1 开始编，
   * 只用 id 会让二楼的门继承一楼的搜索词。空串 key 直接忽略（没有选中对象）。
   *
   * 复制一份 Map 再写：Lit 的 state 变化靠引用比较，原地 mutate 不会触发重渲染，
   * 表现为"输入了搜索词但列表不动"。
   */
  private patchEntityFilter(key: string, patch: Partial<EntityFilter>): void {
    if (!key) return;
    const next = new Map(this.entityFilters);
    const current = next.get(key) ?? { query: "", domain: "" };
    next.set(key, { ...current, ...patch });
    this.entityFilters = next;
  }

  /**
   * 设置家具的灯具类型。
   *
   * 空值表示"不是灯具"：这时候同时清掉 light 与 mountHeight，
   * 否则残留的 light 会让它在 3D 里继续发光。
   */
  private pickLightKind(furnitureId: string, lightKind: string): void {
    const floorId = this.floorId;
    if (!floorId) return;
    const next = {
      ...this.doc,
      floors: this.doc.floors.map((candidate) =>
        candidate.id !== floorId
          ? candidate
          : {
              ...candidate,
              furniture: (candidate.furniture ?? []).map((item) => {
                if (item.id !== furnitureId) return item;
                const { light: _dropLight, mountHeight: _dropMount, ...rest } = item;
                return lightKind ? { ...rest, light: lightKind } : rest;
              })
            }
      )
    };
    this.commit(next);
  }

  /**
   * 当前选中物件所在房间对应的 区域 id。
   *
   * 家具按 at 点做多边形包含判定；门窗贴在墙上、at 点可能正好落在房间外，
   * 所以改用"最近的墙属于哪间房"（与几何层同一套吸附逻辑）。
   */
  /**
   * 选中的门窗是否已经离开墙（房间被拖走、改形或缩小之后）：画布上只剩一个警示十字，
   * 仪表盘上不画。判定与几何层同一套吸附容差，面板据此把原因和补救办法说清楚。
   */
  private selectedFixtureOffWall(): boolean {
    const selection = this.selection;
    if (!selection || (selection.kind !== "door" && selection.kind !== "window")) return false;
    const floor = this.doc.floors.find((candidate) => candidate.id === selection.floorId) ?? this.floorDoc;
    const list = selection.kind === "door" ? floor?.doors : floor?.windows;
    const item = (list ?? []).find((candidate) => candidate.id === selection.id);
    if (!item) return false;
    const layer = this.geometryLayer();
    return layer ? snapPointToWall(item.at, layer.rooms, SNAP_TOLERANCE_M) === null : false;
  }

  private selectedRoomAreaId(): string | null {
    const selection = this.selection;
    if (!selection) return null;
    const floor = this.doc.floors.find((candidate) => candidate.id === selection.floorId) ?? this.floorDoc;
    if (!floor) return null;
    let roomId: string | undefined;
    if (selection.kind === "furniture") {
      const furniture = (floor.furniture ?? []).find((item) => item.id === selection.id);
      if (!furniture) return null;
      roomId = (floor.rooms ?? []).find((candidate) => pointInPolygon(furniture.at, candidate.points))?.id;
    } else if (selection.kind === "door" || selection.kind === "window") {
      const list = selection.kind === "door" ? floor.doors : floor.windows;
      const item = (list ?? []).find((candidate) => candidate.id === selection.id);
      if (!item) return null;
      const layer = this.geometryLayer();
      const snap = layer ? snapPointToWall(item.at, layer.rooms, SNAP_TOLERANCE_M) : null;
      roomId = snap?.roomId;
    } else {
      return null;
    }
    if (!roomId) return null;
    const area = (floor.rooms ?? []).find((candidate) => candidate.id === roomId)?.area;
    if (!area) return null;
    return this.areas.some((candidate) => candidate.id === area) ? area : null;
  }

  /**
   * 一键匹配：给当前楼层所有未绑定的设备/灯具建议实体。
   *
   * 匹配规则在 domain/floorplan/matching.ts，偏严：同一房间有两盏同品类灯、
   * 又没有名称线索时不猜。能自动绑的绑上，拿不准的留给用户手选。
   */
  private autoMatch(): void {
    const floorId = this.activeFloorId;
    const floor = this.floorDoc;
    if (!floorId || !floor) return;
    const entities = collectEntityOptions(
      this.hass as unknown as { states?: Record<string, { attributes?: Record<string, unknown> }> } | undefined,
      this.registry ?? undefined,
      boundEntityMap(this.doc)
    );
    const taken = new Set(boundEntityMap(this.doc).keys());
    const suggestions = suggestBindings(
      floor.furniture ?? [],
      (item) => {
        const room = floor.rooms.find((candidate) => pointInPolygon(item.at, candidate.points));
        return room?.area && this.areas.some((area) => area.id === room.area) ? room.area : null;
      },
      entities.map((entity) => ({ entityId: entity.entityId, name: entity.name, domain: entity.domain, areaId: entity.areaId })),
      taken
    );
    if (suggestions.length === 0) {
      // 把"为什么没匹配上"说清楚，否则用户会以为按钮坏了
      const unbound = (floor.furniture ?? []).filter((item) => !item.entity && item.id);
      const roomsWithoutArea = floor.rooms.filter((room) => !room.area || !this.areas.some((area) => area.id === room.area));
      const parts: string[] = [];
      const sep = isChineseLanguage(this.language) ? "；" : "; ";
      if (unbound.length === 0) parts.push(this.t("fp_editor.msg_match_all_bound"));
      else {
        if (roomsWithoutArea.length > 0) parts.push(this.t("fp_editor.msg_match_unlinked_rooms", { count: roomsWithoutArea.length }));
        const withArea = entities.filter((entity) => entity.areaId).length;
        if (withArea === 0) parts.push(this.t("fp_editor.msg_match_no_area_entities"));
        else parts.push(this.t("fp_editor.msg_match_ambiguous", { count: unbound.length }));
      }
      this.say(this.t("fp_editor.msg_match_none", { details: parts.join(sep) }));
      return;
    }
    // 一次性写入所有建议，进一次撤销栈（用户不满意可以一键全部撤回）
    let doc = this.doc;
    for (const suggestion of suggestions) {
      doc = {
        ...doc,
        floors: doc.floors.map((candidate) =>
          candidate.id !== floorId
            ? candidate
            : {
                ...candidate,
                furniture: (candidate.furniture ?? []).map((item) =>
                  item.id === suggestion.furnitureId ? { ...item, entity: suggestion.entityId } : item
                )
              }
        )
      };
    }
    this.commit(doc);
    this.say(this.t("fp_editor.msg_match_done", { count: suggestions.length }));
  }

  private renderSide(): TemplateResult {
    const floorId = this.floorId;
    const floor = this.floorDoc;
    return renderSidePanel(
      {
        language: this.language,
        doc: this.doc,
        activeFloorId: this.activeFloorId,
        floorRooms: floor?.rooms ?? [],
        selection: this.selection,
        multiSelection: this.multiSelection,
        image: this.image,
        imageOpacity: this.imageOpacity,
        calibrationPts: this.calibrationPts,
        areas: this.areas,
        analyzeCfg: this.analyzeCfg,
        // ai_task.generate_data 是核心 helper 集成注册的服务，装没装提供者它都在；
        // 真正能不能用看有没有 task.* 实体（Extended OpenAI Conversation / llama_cpp 只注册 conversation 实体）。
        ...(() => {
          const states = this.hass?.states ?? {};
          const taskEntities = Object.keys(states)
            .filter((entityId) => entityId.startsWith("task."))
            .map((entityId) => ({
              entityId,
              name: String((states[entityId]?.attributes as Record<string, unknown> | undefined)?.friendly_name || entityId)
            }));
          return { hasAiTaskService: taskEntities.length > 0, taskEntities };
        })(),
        hasQueryImageService: Boolean(this.hass?.services?.extended_openai_conversation?.query_image),
        haAiEntries: this.haAiEntries,
        aiStatus: this.aiStatus,
        aiSetupBusy: this.aiSetupBusy,
        aiSetupError: this.aiSetupError,
        traceAvailable: Boolean(this.image),
        traceBusy: this.traceBusy,
        traceNotice: this.traceNotice,
        traceCount: this.tracePreview?.length ?? 0,
        analyzeReady: missingAnalyzeFields(this.analyzeCfg) === null,
        // 每次渲染重算实体列表：用户可能刚在别处建了实体，
        // 一次性缓存住会让编辑器停在上次的状态。
        // 带上 registry 与"已被别的家具绑走的实体"，推荐才能按房间分层、才能防止一灯多绑。
        entities: collectEntityOptions(
          this.hass as unknown as { states?: Record<string, { attributes?: Record<string, unknown> }> } | undefined,
          this.registry ?? undefined,
          boundEntityMap(this.doc)
        ),
        // 选中家具所在房间对应的 区域：推荐"本房间的设备"靠它
        roomAreaId: this.selectedRoomAreaId(),
        orphaned: this.selectedFixtureOffWall(),
        saveBlocked: this.blockedReason(),
        areaNames: new Map(this.areas.map((area) => [area.id, area.name])),
        entityFilters: this.entityFilters,
        message: this.message,
        busy: this.busy,
        assignedCount: (floor?.rooms ?? []).filter((room) => room.area).length,
        labelScales: this.labelScales(),
        dirty: this.dirty,
        confirmingDeleteFloor: this.confirmingDeleteFloor,
        sheet: this.sheet
      },
      {
        onSheet: (tab) => {
          this.sheet = tab;
        },
        onCloseSheet: () => {
          this.sheet = null;
        },
        onBindEntity: (furnitureId, entityId) => this.bindEntity(furnitureId, entityId),
        onBindFixtureEntity: (kind, id, entityId) => {
          this.commit(bindFixtureEntity(this.doc, this.floorId, kind, id, entityId)[0]);
          this.say(entityId ? this.t("fp_editor.msg_entity_bound", { entityId }) : this.t("fp_editor.msg_entity_unbound"));
        },
        onEntityFilter: (key, patch) => this.patchEntityFilter(key, patch),
        onPickLightKind: (furnitureId, lightKind) => this.pickLightKind(furnitureId, lightKind),
        onImageChosen: (event) => void this.onImageChosen(event),
        onAnalyzeChosen: (event) => void this.onAnalyzeChosen(event),
        onAnalyzeMode: (mode) => this.switchAnalyzeMode(mode),
        onAnalyzeField: (patch) => this.patchAnalyze(patch),
        onAiSetup: (input) => void this.setupHaAi(input),
        onAutotrace: () => void this.runAutotrace(),
        onTraceAccept: () => this.acceptTrace(),
        onTraceDiscard: () => this.discardTrace(),
        onImageOpacity: (value) => {
          this.imageOpacity = value;
        },
        onStartCalibration: () => {
          this.calibrationPts = [];
          this.say(this.t("fp_editor.msg_calib_start"));
        },
        onConfirmCalibration: () => this.confirmCalibration(),
        onJsonChosen: (event) => void this.onJsonChosen(event),
        onSave: () => void this.saveToDashboard(),
        onExportJson: () => this.exportJson(),
        onGuideTool: (tool) => this.pickTool(tool),
        onGuidePickBase: () => this.openBaseImagePicker(),
        onGuidePickRoom: () => {
          // 优先选第一个没关联区域的房间；都关联了就选第一个房间
          const floor = this.floorDoc;
          const target =
            floor?.rooms.find((room) => !room.area) ?? floor?.rooms[0] ?? null;
          if (target) {
            this.selection = { kind: "room", floorId: this.floorId, id: target.id };
            this.tool = "select";
          }
        },
        onAutoMatch: () => this.autoMatch(),
        onPickFloor: (id) => this.switchFloor(id),
        onAddFloor: () => {
          const id = this.nextFloorId();
          this.commit(addFloor(this.doc, { id })[0]);
          this.switchFloor(id);
        },
        // 删楼层会一次清掉整层的房间/门窗/家具：先进入确认态，再点一次才真删。
        // 撤销栈仍可用（commit 前已 push），所以确认后也留了回退余地。
        onDeleteFloor: () => {
          if (!this.activeFloorId) return;
          if (!this.confirmingDeleteFloor) {
            this.confirmingDeleteFloor = true;
            this.say(this.t("fp_editor.msg_del_floor_confirm"));
            return;
          }
          const floorName = this.doc.floors.find((floor) => floor.id === this.activeFloorId)?.name ?? this.t("fp_editor.current_floor");
          const removedId = this.activeFloorId;
          this.confirmingDeleteFloor = false;
          this.selection = null;
          this.multiSelection = [];
          const [next] = deleteFloor(this.doc, removedId);
          this.commit(next);
          // 删掉的正是当前层：必须把活动层挪到剩下的一层，否则 floorId 会指向不存在的层
          this.activeFloorId = next.floors[0]?.id ?? null;
          this.say(this.t("fp_editor.msg_floor_deleted", { name: floorName }));
        },
        onDuplicateSelection: () => this.duplicateSelection(),
        onDeleteMultiSelection: () => this.deleteSelection(),
        onCancelDeleteFloor: () => {
          this.confirmingDeleteFloor = false;
        },
        onRenameRoom: (roomId, name) => {
          // 改名时顺手按名字对一下区域：对上了就自动关联，省掉"改完名再去下拉里选一次"
          const matched = this.matchAreaByName(name);
          const current = (this.floorDoc?.rooms ?? []).find((room) => room.id === roomId);
          const alreadyBound = Boolean(current?.area) && this.areas.some((area) => area.id === current?.area);
          const patch: RoomPatch = matched && !alreadyBound ? { name, area: matched } : { name };
          // 名字本身就是"阳台/露台/花园"的，顺手标成户外：立体图直接画栏杆。
          // 只在名字命中时置 true、不反向清除——用户手动勾过的标记不能被改名抹掉。
          const markedOutdoor = !current?.outdoor && /阳台|露台|天台|庭院|花园|院子|车库|门廊|檐廊|balcony|terrace|patio|garden|yard|garage|porch|deck/i.test(name.trim());
          if (markedOutdoor) patch.outdoor = true;
          this.commit(assignRoom(this.doc, floorId, roomId, patch)[0]);
          if (matched && !alreadyBound) this.say(this.t("fp_editor.msg_area_auto_linked", { name: this.areas.find((area) => area.id === matched)?.name ?? "" }));
          if (markedOutdoor) this.say(this.t("fp_editor.msg_marked_outdoor", { name: name.trim() }));
        },
        onAssignArea: (roomId, area) => {
          this.commit(assignRoom(this.doc, floorId, roomId, { area })[0]);
        },
        onLabelScale: (value) => {
          // 1 是默认值：不落键，导出的 JSON 保持干净。
          this.commit(value === 1 ? { ...this.doc, labelScale: undefined } : { ...this.doc, labelScale: value });
        },
        onLabelMode: (mode) => {
          this.commit(
            mode === "full"
              ? { ...this.doc, labelMode: undefined }
              : { ...this.doc, labelMode: mode === "name" ? "name" : "hidden" }
          );
        },
        onSetRoomOutdoor: (roomId, outdoor) => {
          this.commit(assignRoom(this.doc, floorId, roomId, { outdoor })[0]);
        },
        onDeleteSelection: () => this.deleteSelection(),
        onPatchFixture: (kind, id, patch) => this.patchFixture(kind, id, patch),
        onCreateArea: (roomId) => void this.createAreaForRoom(roomId),
        onCategoryLabel: (kind, scale) => this.commit(setCategoryLabelScale(this.doc, kind, scale)[0]),
        onRenameFurniture: (id, name) => this.commit(renameFurniture(this.doc, this.floorId, id, name)[0]),
        onObjectLabelScale: (kind, id, scale) =>
          this.commit(setObjectLabelScale(this.doc, this.floorId, { kind, id }, Number.isFinite(scale) ? scale : null)[0]),
        onResetFurnitureSize: (id) => this.commit(resizeFurniture(this.doc, this.floorId, id, null)[0]),
        // 离地高度 / 自身高度：只改文档里的覆盖值，2D 画布与 3D 预览随文档重画
        onSetFurnitureHeight: (id, patch) => {
          const [next] = updateFurnitureHeight(this.doc, this.floorId, id, patch);
          if (next !== this.doc) this.commit(next);
        },
        onPatchRoomStyle: (roomId, patch) => {
          const [next] = updateRoomStyle(this.doc, roomId, patch);
          if (next !== this.doc) this.commit(next);
        },
        onApplyRoomStyleToAll: (roomId) => {
          const [next, changed] = applyRoomStyleToAll(this.doc, roomId);
          if (next !== this.doc) this.commit(next);
          this.say(changed > 0 ? this.t("fp_editor.msg_applied_rooms", { count: changed }) : this.t("fp_editor.msg_applied_same"));
        },
        onSetFurnitureStyle: (id, style) => {
          const [next] = updateFurnitureStyle(this.doc, floorId, id, style);
          if (next !== this.doc) this.commit(next);
        },
        onSetCeilingHeight: (height) => {
          const [next] = setFloorCeilingHeight(this.doc, floorId, height);
          if (next !== this.doc) this.commit(next);
        },
        onSetWallThickness: (value) => {
          const [next] = setWallThickness(this.doc, value);
          if (next !== this.doc) this.commit(next);
        }
      }
    );
  }

  override render(): TemplateResult {
    return html`
      <div class="editor-shell" @contextmenu=${this.onShellContextMenu}>
        <div class="topbar">
          <span class="title">${this.t("fp_editor.title")}${this.dirty ? html`<span class="dirty" title=${this.t("fp_editor.dirty_title")}>${this.t("fp_editor.dirty_badge")}</span>` : nothing}</span>
          ${this.renderProgress()} ${this.renderToolbar()}
        </div>
        <div class="workspace ${this.sideOpen ? "side-open" : ""} ${this.tool === "furniture" ? "with-library" : ""}">
          ${this.tool === "furniture" ? this.renderLibrary() : nothing}
          ${this.renderCanvas()}
          <button
            class="side-toggle"
            type="button"
            title=${this.t("fp_editor.side_toggle_title")}
            aria-label=${this.t("fp_editor.side_toggle_title")}
            aria-expanded=${this.sideOpen}
            @click=${() => {
              this.sideOpen = !this.sideOpen;
            }}
          >
            <ha-icon icon=${this.sideOpen ? "mdi:chevron-right" : "mdi:tune"}></ha-icon>
          </button>
          ${this.renderSide()}
        </div>
        ${this.renderPreview3dModal()} ${this.renderRenameDialog()}
        ${this.contextMenu
          ? renderContextMenu(this.contextMenu, (item) => this.handleMenuAction(item))
          : nothing}
      </div>
    `;
  }

}

/** 底图最长边上限：超过则压缩（AI 识别 dataURL 与存储体积都受益）。 */
customElements.define(EDITOR_PANEL_TAG, LucoreFloorplanEditor);