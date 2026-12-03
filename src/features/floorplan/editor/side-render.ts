// 编辑器右侧面板：选中项属性为主，低频设置收进弹层。
// 纯模板；所有写操作都通过回调和文档操作函数走，不在渲染期改状态。
//
// 侧栏曾经把底图上传、AI 识别、保存导出、标注显示、楼层管理全铺成六张卡片常驻，
// 占满一整列而画布区是编辑器的主体——视觉重量完全失衡，且底图上传对单个户型图
// 只用一次。现在：常驻只有「选中项属性」+ 底部保存条，其余进右上角齿轮弹层。
import { html, nothing, type TemplateResult } from "lit";
import { renderFixtureGroup } from "./fixture-group";
import { tip } from "./tip";

import {
  type FloorplanDocDoor,
  type FloorplanDocWindow,
  type FloorplanDocument,
  type FloorplanPoint
} from "../../../domain/floorplan/types";
import { findRoomsWithoutArea, hasAnyAreaAssignment } from "../../../domain/floorplan/validate";

import type { AnalyzeConfig } from "./analyze";
import type { EntityOption } from "./fixture-group";
import type { EditorImage, Selection } from "./types";

export type SideState = {
  doc: FloorplanDocument;
  activeFloorId: string | null;
  /** 当前楼层的文档数据，用于取选中房间属性 */
  floorRooms: FloorplanDocument["floors"][number]["rooms"];
  selection: Selection;
  /** 多选项：>1 时右侧出现批量面板（复制/删除） */
  multiSelection: Array<{ kind: "room" | "door" | "window" | "furniture"; id: string }>;
  image: EditorImage;
  imageOpacity: number;
  calibrationPts: FloorplanPoint[] | null;
  areas: Array<{ id: string; name: string }>;
  analyzeCfg: AnalyzeConfig;
  /** HA 是否有可用的 ai_task 提供者（task.* 实体），决定是否显示该通道 */
  hasAiTaskService: boolean;
  /** task.* 实体列表（ai_task 通道的下拉候选） */
  taskEntities: Array<{ entityId: string; name: string }>;
  /** HA 是否装了 Extended OpenAI Conversation（提供 query_image 识图服务） */
  hasQueryImageService: boolean;
  /** Extended OpenAI Conversation 的配置条目（ha_query_image 通道的下拉候选） */
  haAiEntries: Array<{ entry_id: string; title: string }>;
  /** 识别配置是否完整，决定「AI 识别」按钮是否半透明 */
  analyzeReady: boolean;
  /** 可绑定实体候选（带区域/归属/占用信息，由 fixture-group 分层推荐） */
  entities: EntityOption[];
  /** 选中家具所在房间对应的 HA 区域 id；推荐"本房间的设备"靠它 */
  roomAreaId: string | null;
  /** 区域名映射，用于候选前缀"客厅 · " */
  areaNames: Map<string, string>;
  message: string;
  busy: string;
  /** 当前楼层已有区域关联的房间数 / 总房间数（引导进度用） */
  assignedCount: number;
  /** 分类标注倍率（房间 / 家具 / 门窗），物件级另在各自面板单独调 */
  labelScales: { room: number; furniture: number; fixture: number };
  /** 当前是否已有未保存改动（顶栏"未保存"标记 + 引导第⑤步判完成） */
  dirty: boolean;
  /** 删楼层已进入二次确认（true 时按钮换成确认/取消，避免一次误点清掉整层） */
  confirmingDeleteFloor: boolean;
  /** 当前打开的设置弹层 tab；null = 关闭 */
  sheet: SheetTab | null;
};

/**
 * 设置弹层的分栏。
 *
 * 这三类都是"建图时调一次、之后长期不动"的低频设置，早先全部常驻侧栏
 * 与选中项属性抢位置。收进弹层后侧栏只剩当前对象的属性。
 */
export type SheetTab = "base" | "labels" | "data";

export type SideHandlers = {
  /** 打开/关闭设置弹层（同 tab 再点一次收起） */
  onSheet: (tab: SheetTab | null) => void;
  /** 弹层里切楼层等操作后仍需回到画布时用 */
  onCloseSheet: () => void;
  onImageChosen: (event: Event) => void;
  onAnalyzeChosen: (event: Event) => void;
  onAnalyzeMode: (mode: string) => void;
  onAnalyzeField: (patch: Record<string, string>) => void;
  onImageOpacity: (value: number) => void;
  onStartCalibration: () => void;
  onConfirmCalibration: () => void;
  onJsonChosen: (event: Event) => void;
  onSave: () => void;
  onExportJson: () => void;
  /** 引导清单：点某一步切到对应工具（真正的引导交互，不只是看） */
  onGuideTool: (tool: "room" | "furniture") => void;
  /** 引导清单第①步：直接打开"上传底图"的文件选择 */
  onGuidePickBase: () => void;
  /** 引导清单第④步：选中第一个还没关联区域的房间，让房间属性面板弹出来 */
  onGuidePickRoom: () => void;
  /** 一键匹配：给当前楼层未绑定的设备建议实体并批量绑定 */
  onAutoMatch: () => void;
  onPickFloor: (floorId: string) => void;
  onAddFloor: () => void;
  onDeleteFloor: () => void;
  onCancelDeleteFloor: () => void;
  /** 批量复制选中的房间。 */
  onDuplicateSelection: () => void;
  /** 批量删除选中项。 */
  onDeleteMultiSelection: () => void;
  onRenameRoom: (roomId: string, name: string) => void;
  onAssignArea: (roomId: string, areaId: string) => void;
  onSetRoomOutdoor: (roomId: string, outdoor: boolean) => void;
  /** 调整户型图标注字号倍率（1 = 默认） */
  onLabelScale: (value: number) => void;
  /** 切换标注档位：full = 房名+面积+灯数，name = 仅房名，hidden = 隐藏 */
  onLabelMode: (mode: string) => void;
  /** 绑定实体到某件家具（空串表示解绑） */
  onBindEntity: (furnitureId: string, entityId: string) => void;
  /** 切换家具的灯具类型（空串表示"不是灯具"） */
  onPickLightKind: (furnitureId: string, lightKind: string) => void;
  onDeleteSelection: () => void;
  /** 改门窗属性（宽度/高度/窗台/类型/铰链/开向/名称/字号/绑定实体），未给的键不动 */
  onPatchFixture: (kind: "door" | "window", id: string, patch: Record<string, unknown>) => void;
  /** 一键创建 HA 区域并绑定到该房间（名字已按房间名填好） */
  onCreateArea: (roomId: string) => void;
  /** 分类标注字号（1 = 默认，写 null 清掉） */
  onCategoryLabel: (kind: "room" | "furniture" | "fixture", scale: number | null) => void;
  /** 家具改名（门窗走 onPatchFixture，家具单独一个） */
  onRenameFurniture: (id: string, name: string) => void;
  /** 单个对象（房间/门窗/家具）的标注字号倍率 */
  onObjectLabelScale: (kind: "room" | "door" | "window" | "furniture", id: string, scale: number) => void;
  /** 家具恢复目录默认尺寸 */
  onResetFurnitureSize: (id: string) => void;
};

/** 底图 / 校准 / AI 识别通道：建图时用一次，之后长期不动，收进「底图」弹层。 */
function renderBaseSheet(state: SideState, handlers: SideHandlers): TemplateResult {
  return html`
    <div class="sheet-section">
      <div class="field-row">
        <label class="file-label grow">上传户型图图片
          <input type="file" accept="image/*" @change=${(event: Event) => handlers.onImageChosen(event)} />
        </label>
        <label class="file-label ai grow${state.analyzeReady ? "" : " dimmed"}">AI 识别户型图
          <input type="file" accept="image/*" @change=${(event: Event) => handlers.onAnalyzeChosen(event)} />
        </label>
      </div>
      <p class="sheet-note">上传一张户型图作底图，或让 AI 直接识别出房间与门窗。识别质量取决于图像清晰度。</p>
      <details class="ai-settings">
        <summary>AI 识别通道设置</summary>
        <label>通道
          <select @change=${(event: Event) => handlers.onAnalyzeMode((event.target as HTMLSelectElement).value)}>
            <option value="ha_query_image" ?selected=${state.analyzeCfg.mode === "ha_query_image"}>HA 集成识图（推荐）</option>
            ${state.hasAiTaskService
              ? html`<option value="ai_task" ?selected=${state.analyzeCfg.mode === "ai_task"}>HA AI 任务（ai_task）</option>`
              : nothing}
            <option value="openai" ?selected=${state.analyzeCfg.mode === "openai"}>浏览器直调 OpenAI 兼容 API（网关需允许跨域）</option>
            <option value="anthropic" ?selected=${state.analyzeCfg.mode === "anthropic"}>浏览器直调 Anthropic 兼容 API（网关需允许跨域）</option>
          </select>
        </label>
        ${state.analyzeCfg.mode === "ha_query_image"
          ? html`
              <label>集成条目
                <select @change=${(event: Event) => handlers.onAnalyzeField({ entryId: (event.target as HTMLSelectElement).value })}>
                  ${state.haAiEntries.length === 0
                    ? html`<option value="">未安装 Extended OpenAI Conversation</option>`
                    : state.haAiEntries.map(
                        (entry) => html`<option value=${entry.entry_id} ?selected=${state.analyzeCfg.mode === "ha_query_image" && state.analyzeCfg.entryId === entry.entry_id}>${entry.title || entry.entry_id}</option>`
                      )}
                </select>
              </label>
              <label>模型
                <input type="text" .value=${state.analyzeCfg.mode === "ha_query_image" ? state.analyzeCfg.model : ""} placeholder="gpt-5.6-luna"
                  @input=${(event: Event) => handlers.onAnalyzeField({ model: (event.target as HTMLInputElement).value })} />
              </label>
              <p class="hint">识别走你在 HA 里配置的模型与 Key（Extended OpenAI Conversation 集成）。图片先自动上传到 HA 本地媒体（/media）再调服务，本页不保存任何 Key。</p>
              ${state.hasQueryImageService
                ? nothing
                : html`<p class="hint warn">当前 HA 没有可用的识图服务：请先安装并配置 Extended OpenAI Conversation 集成（HACS）。</p>`}
            `
          : state.analyzeCfg.mode === "ai_task"
          ? html`
              <label>AI 任务实体
                <select @change=${(event: Event) => handlers.onAnalyzeField({ entityId: (event.target as HTMLSelectElement).value })}>
                  <option value="">（HA 首选实体）</option>
                  ${state.taskEntities.map(
                    (entity) => html`<option value=${entity.entityId} ?selected=${state.analyzeCfg.mode === "ai_task" && state.analyzeCfg.entityId === entity.entityId}>${entity.name || entity.entityId}</option>`
                  )}
                </select>
              </label>
              <label>任务名
                <input type="text" .value=${state.analyzeCfg.taskName} placeholder="户型图识别"
                  @input=${(event: Event) => handlers.onAnalyzeField({ taskName: (event.target as HTMLInputElement).value })} />
              </label>
              <p class="hint">走 HA 原生 AI 任务服务（OpenAI 对话 / Google / Ollama / Anthropic 等集成都可）。图片自动上传到 HA 媒体库；模型与 Key 由 HA 管理，本面板不保存。</p>
              ${state.hasAiTaskService
                ? nothing
                : html`<p class="hint warn">当前 HA 没有可用的 AI 任务提供者：请先在 HA 里配置任一 AI 任务集成（OpenAI 对话 / Google / Ollama / Anthropic）。Extended OpenAI Conversation 只提供识图通道，不提供 AI 任务实体。</p>`}
            `
          : html`
              <label>API 地址
                <input type="text" .value=${state.analyzeCfg.baseUrl}
                  @input=${(event: Event) => handlers.onAnalyzeField({ baseUrl: (event.target as HTMLInputElement).value })} />
              </label>
              <label>模型
                <input type="text" .value=${state.analyzeCfg.model}
                  @input=${(event: Event) => handlers.onAnalyzeField({ model: (event.target as HTMLInputElement).value })} />
              </label>
              <label>API Key
                <input type="password" .value=${state.analyzeCfg.apiKey}
                  @input=${(event: Event) => handlers.onAnalyzeField({ apiKey: (event.target as HTMLInputElement).value })} />
              </label>
              <p class="hint">浏览器直接请求模型服务，不经过 HA。Key 仅保存在本浏览器（localStorage）。大多数中转站不允许浏览器跨域调用（会报 CORS），这种情况请改用「HA 集成识图」。</p>
            `}
      </details>
      ${state.image
        ? html`
            <label>透明度 ${Math.round(state.imageOpacity * 100)}%
              <input type="range" min="0" max="1" step="0.05" .value=${String(state.imageOpacity)}
                @input=${(event: Event) => handlers.onImageOpacity(Number((event.target as HTMLInputElement).value))} />
            </label>
            ${state.calibrationPts && state.calibrationPts.length >= 2
              ? html`<label>线段真实长度（米）
                  <input class="calibration-meters" type="number" min="0.1" step="0.1" value="3" />
                </label>
                <button class="primary" @click=${() => handlers.onConfirmCalibration()}>完成校准</button>`
              : html`<button @click=${() => handlers.onStartCalibration()}>校准比例</button>`}
          `
        : nothing}
    </div>
  `;
}

/** 数据备份 / 迁移：导入导出与批量匹配，低频，收进「数据」弹层。 */
function renderDataSheet(state: SideState, handlers: SideHandlers): TemplateResult {
  const unassigned = findRoomsWithoutArea(state.doc);
  const blocked = unassigned.length > 0 && !hasAnyAreaAssignment(state.doc);
  return html`
    <div class="sheet-section">
      <button class="primary wide" @click=${() => handlers.onAutoMatch()} title="按房间与名称给未绑定的设备自动建议实体">
        <ha-icon icon="mdi:auto-fix"></ha-icon>一键匹配设备
      </button>
      <div class="field-row">
        <button class="grow" @click=${() => handlers.onExportJson()}>
          <ha-icon icon="mdi:download"></ha-icon>导出 JSON
        </button>
        <label class="file-label grow">导入 JSON
          <input type="file" accept="application/json,.json" @change=${(event: Event) => handlers.onJsonChosen(event)} />
        </label>
      </div>
      <p class="sheet-note">导出用于备份或迁移到别的设备；导入会整体替换当前户型。</p>
      ${unassigned.length > 0
        ? html`<p class="warn">
            ${blocked
              ? "还没有房间关联区域，导出会得到一张全零的户型图。"
              : `${unassigned.map((room) => room.roomName).join("、")} 没关联区域，这些房间的灯光统计会是 0。`}
          </p>`
        : nothing}
    </div>
  `;
}


function activeFloorName(state: SideState): string {
  const floor = state.doc.floors.find((candidate) => candidate.id === state.activeFloorId);
  return floor?.name ?? floor?.id ?? "当前楼层";
}

/**
 * 楼层切换：压成一行。
 *
 * 早先是「每个楼层一颗按钮 + 新建 + 删除」两到三行胶囊，一层户型就占掉 70px。
 * 楼层数一般 1~3，用下拉 + 两个图标按钮足够，删除的二次确认挪到下拉旁边就地展开。
 */
function renderFloorRow(state: SideState, handlers: SideHandlers): TemplateResult {
  if (state.doc.floors.length === 0) {
    return html`<div class="floor-row">
      <button class="ghost grow" @click=${() => handlers.onAddFloor()}>
        <ha-icon icon="mdi:plus"></ha-icon>新建楼层
      </button>
    </div>`;
  }
  return html`<div class="floor-row">
    <ha-icon class="floor-icon" icon="mdi:layers-outline"></ha-icon>
    <select
      .value=${state.activeFloorId ?? ""}
      title="切换楼层"
      @change=${(event: Event) => handlers.onPickFloor((event.target as HTMLSelectElement).value)}
    >
      ${state.doc.floors.map(
        (floor) => html`<option value=${floor.id} ?selected=${floor.id === state.activeFloorId}>
          ${floor.name ?? floor.id}
        </option>`
      )}
    </select>
    <button class="icon-btn" title="新建楼层" @click=${() => handlers.onAddFloor()}>
      <ha-icon icon="mdi:plus"></ha-icon>
    </button>
    ${state.confirmingDeleteFloor
      ? html`<button class="icon-btn danger" title="确认删除「${activeFloorName(state)}」及其中全部房间、门窗、家具" @click=${() => handlers.onDeleteFloor()}>
          <ha-icon icon="mdi:check"></ha-icon>
        </button>
        <button class="icon-btn" title="取消删除" @click=${() => handlers.onCancelDeleteFloor()}>
          <ha-icon icon="mdi:close"></ha-icon>
        </button>`
      : html`<button class="icon-btn" title="删除当前楼层（需再点一次确认，可 Ctrl/Cmd+Z 撤销）" @click=${() => handlers.onDeleteFloor()}>
          <ha-icon icon="mdi:trash-can-outline"></ha-icon>
        </button>`}
  </div>`;
}

/** 门窗属性面板：以前选中门窗只有一个"删除"，改开向/换窗型/调宽窄都得重新放一个。 */
/**
 * 多选面板。
 *
 * 框选或 Shift 点选到两项以上时出现。以前多选只有"拖动一起移、Delete 全删"两种
 * 手势，既看不见也发现不了；这里把可做的动作显式摆出来。
 */
function renderMultiSelection(state: SideState, handlers: SideHandlers): TemplateResult {
  const picked = state.multiSelection;
  if (picked.length < 2) return html`${nothing}`;
  const rooms = picked.filter((item) => item.kind === "room").length;
  const fixtures = picked.length - rooms;
  const detail = [rooms > 0 ? `${rooms} 间房` : "", fixtures > 0 ? `${fixtures} 个门窗/家具` : ""]
    .filter(Boolean)
    .join(" + ");
  return html`
    <div class="group">
      <div class="group-title">
        已选中 ${picked.length} 项
        ${tip("拖动任意一项会整组一起移动，对齐参考线按第一间房算；按 Esc 取消选择。")}
      </div>
      <div class="hint">${detail}</div>
      <div class="actions-row">
        <button class="subtle grow" ?disabled=${rooms === 0}
          title=${rooms === 0 ? "复制只对房间生效：门窗和家具请单独复制" : "每间房复制一份并错开半米"}
          @click=${() => handlers.onDuplicateSelection()}>
          <ha-icon icon="mdi:content-copy"></ha-icon>复制所选
        </button>
        <button class="danger" @click=${() => handlers.onDeleteMultiSelection()}>
          <ha-icon icon="mdi:trash-can-outline"></ha-icon>删除
        </button>
      </div>
    </div>
  `;
}

function renderSelectedWallFixture(state: SideState, handlers: SideHandlers): TemplateResult {
  const selection = state.selection;
  if (!selection || (selection.kind !== "door" && selection.kind !== "window")) return html`${nothing}`;
  const floor = state.doc.floors.find((candidate) => candidate.id === selection.floorId);
  const isDoor = selection.kind === "door";
  const item = isDoor
    ? (floor?.doors ?? []).find((candidate) => candidate.id === selection.id)
    : (floor?.windows ?? []).find((candidate) => candidate.id === selection.id);
  if (!item) return html`${nothing}`;
  const door = isDoor ? (item as FloorplanDocDoor) : null;
  const win = !isDoor ? (item as FloorplanDocWindow) : null;
  const patch = (values: Record<string, unknown>) => handlers.onPatchFixture(selection.kind as "door" | "window", selection.id, values);
  const labelScale = item.labelScale ?? state.labelScales.fixture;
  const slider = (
    caption: string,
    value: number,
    min: number,
    max: number,
    step: number,
    apply: (next: number) => void,
    show = (value: number) => `${value.toFixed(2)}m`
  ) => html`
    <div class="slider-row">
      <span class="slider-label">${caption}</span>
      <input type="range" min=${min} max=${max} step=${step} .value=${String(value)}
        @input=${(event: Event) => apply(Number((event.target as HTMLInputElement).value))} />
      <span class="slider-value">${show(value)}</span>
    </div>
  `;
  return html`
    <div class="group">
      <div class="group-title">
        ${isDoor ? "门" : "窗"}
        ${tip("门窗贴在墙上：拖动会沿墙滑动；拖离墙超过半米时保持原位不动。")}
      </div>
      <label class="field-label">名称
        <input
          .value=${item.name ?? ""}
          placeholder=${isDoor ? "例如：入户门" : "例如：客厅落地窗"}
          @change=${(event: Event) => patch({ name: (event.target as HTMLInputElement).value })}
        />
      </label>
      ${isDoor
        ? html`
            <label class="field-label">门型
              <select
                .value=${door?.kind ?? "single"}
                @change=${(event: Event) => patch({ kind: (event.target as HTMLSelectElement).value })}
              >
                ${DOOR_KIND_OPTIONS.map(
                  (option) => html`<option value=${option.value} ?selected=${(door?.kind ?? "single") === option.value}>${option.label}</option>`
                )}
              </select>
            </label>
            <div class="field-row">
              <label class="field-label grow">铰链
                <select
                  .value=${door?.hinge ?? "start"}
                  @change=${(event: Event) => patch({ hinge: (event.target as HTMLSelectElement).value })}
                >
                  <option value="start" ?selected=${(door?.hinge ?? "start") === "start"}>左侧</option>
                  <option value="end" ?selected=${door?.hinge === "end"}>右侧</option>
                </select>
              </label>
              <label class="field-label grow">开向
                <select
                  .value=${door?.swing ?? "in"}
                  @change=${(event: Event) => patch({ swing: (event.target as HTMLSelectElement).value })}
                >
                  <option value="in" ?selected=${(door?.swing ?? "in") === "in"}>向内</option>
                  <option value="out" ?selected=${door?.swing === "out"}>向外</option>
                </select>
              </label>
            </div>
            ${slider("宽度", item.width ?? 0, 0.4, 3, 0.05, (next) => patch({ width: next }))}
            ${slider("门高", door?.height ?? 2.1, 1.6, 3, 0.05, (next) => patch({ height: next }))}
          `
        : html`
            <label class="field-label">窗型
              <select
                .value=${win?.kind ?? "fixed"}
                @change=${(event: Event) => patch({ kind: (event.target as HTMLSelectElement).value })}
              >
                ${WINDOW_KIND_OPTIONS.map(
                  (option) => html`<option value=${option.value} ?selected=${(win?.kind ?? "fixed") === option.value}>${option.label}</option>`
                )}
              </select>
            </label>
            ${slider("宽度", item.width ?? 0, 0.3, 6, 0.05, (next) => patch({ width: next }))}
            ${slider("窗高", win?.height ?? 1.4, 0.3, 3, 0.05, (next) => patch({ height: next }))}
            ${slider("窗台高", win?.sill ?? 0.9, 0, 2.2, 0.05, (next) => patch({ sill: next }))}
          `}
      ${slider("标注字号", labelScale, 0.5, 2.5, 0.05, (next) => patch({ labelScale: next }), (next) => `${Math.round(next * 100)}%`)}
      <div class="actions-row">
        <span class="grow"></span>
        <button class="danger" @click=${() => handlers.onDeleteSelection()}>
          <ha-icon icon="mdi:trash-can-outline"></ha-icon>删除${isDoor ? "门" : "窗"}
        </button>
      </div>
    </div>
  `;
}

const DOOR_KIND_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "single", label: "单开" },
  { value: "double", label: "双开" },
  { value: "sliding", label: "推拉" },
  { value: "opening", label: "门洞" }
];

const WINDOW_KIND_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "fixed", label: "固定窗" },
  { value: "sliding", label: "推拉窗" },
  { value: "casement", label: "平开窗" },
  { value: "opening", label: "窗洞" }
];

function renderRoomGroup(state: SideState, handlers: SideHandlers): TemplateResult {
  const selection = state.selection;
  const selectedRoom =
    selection?.kind === "room" ? state.floorRooms.find((room) => room.id === selection.id) : null;
  if (!selectedRoom) return html`${nothing}`;
  const roomName = selectedRoom.name || "这个房间";
  return html`
    <div class="group">
      <div class="group-title">
        房间
        ${tip(selectedRoom.outdoor
          ? "户外区域在立体图里画成栏杆，不强制关联 HA 区域。"
          : "关联区域后，仪表盘户型图才会统计该房间的灯具状态；房间名与区域名同名时，改名会自动关联。")}
      </div>
      <label class="field-label">名称
        <input
          class="room-name"
          .value=${selectedRoom.name || ""}
          placeholder="例如：客厅"
          @change=${(event: Event) =>
            handlers.onRenameRoom(selectedRoom.id, (event.target as HTMLInputElement).value)}
        />
      </label>
      <label class="field-label">HA 区域
        <select @change=${(event: Event) =>
          handlers.onAssignArea(selectedRoom.id, (event.target as HTMLSelectElement).value)}>
          <option value="">（不关联）</option>
          ${state.areas.map(
            (area) => html`<option value=${area.id} ?selected=${selectedRoom.area === area.id}>${area.name}</option>`
          )}
        </select>
      </label>
      ${selectedRoom.area
        ? nothing
        : html`<button class="wide subtle" @click=${() => handlers.onCreateArea(selectedRoom.id)}>
            <ha-icon icon="mdi:plus-box-outline"></ha-icon>新建「${roomName}」区域并关联
          </button>`}
      <label class="checkbox"
        ><input
          type="checkbox"
          .checked=${selectedRoom.outdoor === true}
          @change=${(event: Event) =>
            handlers.onSetRoomOutdoor(selectedRoom.id, (event.target as HTMLInputElement).checked)}
        />户外区域（阳台 / 露台 / 花园 / 车库）</label
      >
      <div class="actions-row">
        <span class="grow"></span>
        <button class="danger" @click=${() => handlers.onDeleteSelection()}>
          <ha-icon icon="mdi:trash-can-outline"></ha-icon>删除房间
        </button>
      </div>
    </div>
  `;
}

/** 选中家具时的设备面板：复用 fixture-group 的渲染，宿主只做数据装配。 */
function renderSelectedFixture(state: SideState, handlers: SideHandlers): TemplateResult {
  const selection = state.selection;
  if (!selection || selection.kind !== "furniture") return html`${nothing}`;
  const floor = state.doc.floors.find((candidate) => candidate.id === selection.floorId);
  const furniture = (floor?.furniture ?? []).find((candidate) => candidate.id === selection.id);
  if (!furniture) return html`${nothing}`;
  return renderFixtureGroup(
    {
      furniture,
      entities: state.entities,
      roomAreaId: state.roomAreaId,
      areaNames: state.areaNames,
      labelScale: furniture.labelScale ?? state.labelScales.furniture
    },
    {
      onBindEntity: handlers.onBindEntity,
      onPickLightKind: handlers.onPickLightKind,
      onDelete: handlers.onDeleteSelection,
      onRename: (name) => handlers.onRenameFurniture(selection.id, name),
      onLabelScale: (scale) => handlers.onObjectLabelScale("furniture", selection.id, scale),
      onResetSize: () => handlers.onResetFurnitureSize(selection.id)
    }
  );
}

/** 标注字号与显示档位：全局视觉调参，收进「显示」弹层。随文档保存，仪表盘同步生效。 */
function renderLabelSheet(state: SideState, handlers: SideHandlers): TemplateResult {
  const mode = state.doc.labelMode ?? "full";
  const category = (kind: "room" | "furniture" | "fixture", label: string) => {
    const value = state.labelScales[kind];
    return html`<label class="slider-row">
      <span class="slider-label">${label}</span>
      <input type="range" min="0.4" max="3" step="0.05" .value=${String(value)}
        @input=${(event: Event) => handlers.onCategoryLabel(kind, Number((event.target as HTMLInputElement).value))} />
      <span class="slider-value">${Math.round(value * 100)}%</span>
    </label>`;
  };
  return html`
    <div class="sheet-section">
      <label class="select-row">
        <span>标注内容</span>
        <select @change=${(event: Event) => handlers.onLabelMode((event.target as HTMLSelectElement).value)}>
          <option value="full" ?selected=${mode === "full"}>房间名 + 面积 + 灯数</option>
          <option value="name" ?selected=${mode === "name"}>仅房间名</option>
          <option value="hidden" ?selected=${mode === "hidden"}>隐藏标注</option>
        </select>
      </label>
      ${category("room", "房间名")}
      ${category("fixture", "门窗")}
      ${category("furniture", "家具")}
      <p class="sheet-note">
        这三档是「这类东西默认多大」。选中单个房间 / 门窗 / 家具时，侧栏里还能单独再调它的字号，单件优先于分类。
        设置随户型文档保存，仪表盘上的户型图同步生效。
      </p>
    </div>
  `;
}

/** 引导进度（顶栏细条用）：返回当前步骤序号与完成数。 */
export function guideProgress(state: SideState): { current: number; done: number; total: number; label: string } {
  const hasRooms = state.floorRooms.length > 0;
  const hasFurniture = (state.doc.floors.find((floor) => floor.id === state.activeFloorId)?.furniture ?? []).length > 0;
  const hasArea = hasAnyAreaAssignment(state.doc);
  const steps: Array<{ label: string; done: boolean }> = [
    { label: "上传底图", done: state.image !== null || hasRooms },
    { label: "画房间", done: hasRooms },
    { label: "放门窗与家具", done: hasFurniture },
    { label: "关联区域", done: hasArea },
    { label: "保存", done: !state.dirty && hasArea }
  ];
  const done = steps.filter((step) => step.done).length;
  const current = Math.min(steps.findIndex((step) => !step.done), steps.length - 1);
  return { current: current < 0 ? steps.length - 1 : current, done, total: steps.length, label: steps[current < 0 ? steps.length - 1 : current].label };
}

/**
 * 新手引导的当前一步，只渲染一条。
 *
 * 原先这里是五步清单，折叠在侧栏底部仍占一整块。既然顶栏已经有进度细条，
 * 侧栏只需要回答「我现在该点哪里」——把当前那一步做成按钮就够了。
 * 只在空态出现：一旦选中了对象，用户显然已经知道该干什么。
 */
function renderNextStep(state: SideState, handlers: SideHandlers): TemplateResult {
  const hasRooms = state.floorRooms.length > 0;
  const hasArea = hasAnyAreaAssignment(state.doc);
  const steps = [
    {
      done: state.image !== null || hasRooms,
      label: "沿底图画出第一个房间",
      hint: "按 R 开始，点出墙面拐点，点回起点闭合",
      onClick: () => handlers.onGuideTool("room")
    },
    {
      done: hasRooms,
      label: "放门窗与家具",
      hint: "顶栏切到「门」「窗」「家具」后在图上点位置",
      onClick: () => handlers.onGuideTool("furniture")
    },
    {
      done: hasArea,
      label: "把房间关联到 HA 区域",
      hint: "关联后仪表盘才统计得了这间房的灯",
      onClick: () => handlers.onGuidePickRoom()
    },
    {
      done: !state.dirty && hasArea,
      label: "保存到仪表盘",
      hint: "写入 www/floorplan.json，户型图立即生效",
      onClick: () => handlers.onSave()
    }
  ];
  const current = steps.find((step) => !step.done);
  if (!current) return html`${nothing}`;
  return html`<button class="next-step" @click=${current.onClick}>
    <span class="next-step-tag">下一步</span>
    <span class="next-step-text">
      <span class="next-step-label">${current.label}</span>
      <span class="next-step-hint">${current.hint}</span>
    </span>
    <ha-icon icon="mdi:arrow-right"></ha-icon>
  </button>`;
}

/** 无选中项时的空态：告诉用户"在这里能改什么"，而不是一列空白卡片。 */
function renderEmptyState(state: SideState): TemplateResult {
  const floor = state.doc.floors.find((candidate) => candidate.id === state.activeFloorId);
  const counts = {
    rooms: floor?.rooms.length ?? 0,
    furniture: floor?.furniture?.length ?? 0,
    fixtures: (floor?.doors?.length ?? 0) + (floor?.windows?.length ?? 0)
  };
  return html`
    <div class="empty-state">
      <ha-icon icon="mdi:cursor-default-click-outline"></ha-icon>
      <p class="empty-title">${counts.rooms === 0 ? "还没画房间" : "点选画布上的对象"}</p>
      <p class="empty-hint">
        ${counts.rooms === 0
          ? "按 R 沿底图点出房间边线，点回起点闭合；或先在「底图」里上传户型图让 AI 识别。"
          : "房间、门窗、家具都可以点选后在这里改属性；也可以直接右键对象打开快捷菜单。"}
      </p>
      ${counts.rooms > 0
        ? html`<div class="empty-stats">
            <span>${counts.rooms} 间房</span>
            <span>${counts.fixtures} 个门窗</span>
            <span>${counts.furniture} 件家具</span>
          </div>`
        : nothing}
    </div>
  `;
}

/** 设置弹层：三个低频分栏，覆盖侧栏显示，关掉就回到属性面板。 */
function renderSheet(state: SideState, handlers: SideHandlers): TemplateResult {
  if (!state.sheet) return html`${nothing}`;
  const tabs: Array<{ key: SheetTab; label: string; icon: string }> = [
    { key: "base", label: "底图", icon: "mdi:image-outline" },
    { key: "labels", label: "显示", icon: "mdi:format-size" },
    { key: "data", label: "数据", icon: "mdi:database-outline" }
  ];
  return html`
    <div class="sheet" role="dialog" aria-label="设置">
      <div class="sheet-head">
        <div class="sheet-tabs">
          ${tabs.map(
            (tab) => html`<button
              class=${`sheet-tab ${state.sheet === tab.key ? "active" : ""}`}
              title=${tab.label}
              @click=${() => handlers.onSheet(tab.key)}
            >
              <ha-icon icon=${tab.icon}></ha-icon>${tab.label}
            </button>`
          )}
        </div>
        <button class="icon-btn" title="关闭（Esc）" @click=${() => handlers.onCloseSheet()}>
          <ha-icon icon="mdi:close"></ha-icon>
        </button>
      </div>
      <div class="sheet-body">
        ${state.sheet === "base" ? renderBaseSheet(state, handlers) : nothing}
        ${state.sheet === "labels" ? renderLabelSheet(state, handlers) : nothing}
        ${state.sheet === "data" ? renderDataSheet(state, handlers) : nothing}
      </div>
    </div>
  `;
}

export function renderSidePanel(state: SideState, handlers: SideHandlers): TemplateResult {
  const selection = state.selection;
  const multiSelected = state.multiSelection.length >= 2;
  const nothingSelected = !multiSelected && !selection;
  return html`
    <div class="side">
      <div class="side-head">
        ${renderFloorRow(state, handlers)}
        <div class="side-tools">
          <button class=${`icon-btn ${state.sheet === "base" ? "active" : ""}`} title="底图 · 上传 / AI 识别 / 校准比例"
            @click=${() => handlers.onSheet(state.sheet === "base" ? null : "base")}>
            <ha-icon icon="mdi:image-outline"></ha-icon>
          </button>
          <button class=${`icon-btn ${state.sheet === "labels" ? "active" : ""}`} title="显示 · 标注字号与内容"
            @click=${() => handlers.onSheet(state.sheet === "labels" ? null : "labels")}>
            <ha-icon icon="mdi:format-size"></ha-icon>
          </button>
          <button class=${`icon-btn ${state.sheet === "data" ? "active" : ""}`} title="数据 · 导入导出 / 一键匹配设备"
            @click=${() => handlers.onSheet(state.sheet === "data" ? null : "data")}>
            <ha-icon icon="mdi:database-outline"></ha-icon>
          </button>
        </div>
      </div>

      <div class="side-body">
        ${multiSelected
          ? // 多选时只给批量动作：此时再铺一张单选属性面板，
            // 用户会以为改的是"那一个"，而实际作用对象是整组
            renderMultiSelection(state, handlers)
          : html`
              ${renderRoomGroup(state, handlers)}
              ${renderSelectedWallFixture(state, handlers)}
              ${renderSelectedFixture(state, handlers)}
              ${nothingSelected ? html`${renderEmptyState(state)}${renderNextStep(state, handlers)}` : nothing}
            `}
      </div>

      ${state.message ? html`<div class="message">${state.message}</div>` : nothing}
      ${state.busy ? html`<div class="message busy">${state.busy}</div>` : nothing}

      <div class="side-foot">
        ${state.dirty ? html`<span class="dirty-dot" title="有改动还没保存到仪表盘">未保存</span>` : nothing}
        <button class="primary grow" title="写入 HA 的 www/floorplan.json，仪表盘户型图立即生效"
          @click=${() => handlers.onSave()}>
          <ha-icon icon="mdi:content-save-outline"></ha-icon>保存到仪表盘
        </button>
      </div>

      ${renderSheet(state, handlers)}
    </div>
  `;
}
