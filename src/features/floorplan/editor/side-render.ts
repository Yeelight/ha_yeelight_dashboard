// 编辑器右侧面板：选中项属性为主，低频设置收进弹层。
// 纯模板；所有写操作都通过回调和文档操作函数走，不在渲染期改状态。
//
// 侧栏曾经把底图上传、AI 识别、保存导出、标注显示、楼层管理全铺成六张卡片常驻，
// 占满一整列而画布区是编辑器的主体——视觉重量完全失衡，且底图上传对单个户型图
// 只用一次。现在：常驻只有「选中项属性」+ 底部保存条，其余进右上角齿轮弹层。
import { html, nothing, type TemplateResult } from "lit";
import {
  EMPTY_ENTITY_FILTER,
  rankEntityOptions,
  renderBoundCard,
  renderEntityPicker,
  renderFixtureGroup
} from "./fixture-group";
import { DOMAIN_BY_KIND } from "../../../domain/floorplan/entity-kinds";
import { choiceField, colorField, furnitureStyleEditor, type ChoiceOption } from "./appearance-fields";
import { tip } from "./tip";

import {
  DEFAULT_FLOOR_COLORS,
  DEFAULT_OPENING_COLORS,
  DEFAULT_WALL_COLORS,
  DOOR_STATES,
  DOOR_STATE_LABEL,
  FLOOR_MATERIALS,
  FLOOR_MATERIAL_LABEL,
  OPENING_MATERIALS,
  OPENING_MATERIAL_LABEL,
  WALL_MATERIALS,
  WALL_MATERIAL_LABEL,
  WINDOW_FRAME_MATERIALS,
  type FloorMaterial,
  type FurnitureStyle,
  type OpeningMaterial,
  type RoomFloorStyle,
  type RoomWallStyle,
  type WallMaterial
} from "../../../domain/floorplan/appearance";
import { lightCategory } from "../../../domain/floorplan/catalog";
import { WALL_THICKNESS_M } from "../../../domain/floorplan/geometry";
import {
  type FloorplanDocDoor,
  type FloorplanDocWindow,
  type FloorplanDocument,
  type FloorplanPoint
} from "../../../domain/floorplan/types";
import { findRoomsWithoutArea, hasAnyAreaAssignment } from "../../../domain/floorplan/validate";

import {
  AI_PROVIDER_PRESETS,
  DEFAULT_QUERY_IMAGE_MODEL,
  type AnalyzeConfig,
  type HaAiSetupInput,
  type HaAiStatus
} from "./analyze";
import type { EntityFilter, EntityOption } from "./fixture-group";
import type { EditorImage, Selection } from "./types";
import { DEFAULT_WINDOW_HEIGHT_M, DEFAULT_WINDOW_SILL_M, type FurnitureHeightPatch } from "./drawing";
import { heightField } from "./height-field";
import { DEFAULT_DOOR_HEIGHT_M } from "../components/opening-models";

/**
 * 实体搜索/筛选状态的 key：楼层 + 类别 + 对象 id。
 *
 * 门窗 id 是每层各自从 1 开始编的（`d-1` / `w-1`），只用 id 会让二楼的门继承
 * 一楼那樘门的搜索词；删掉再重建一个同号物件也会带着旧词。
 */
export function entityFilterKey(floorId: string | null, kind: string, id: string): string {
  return `${floorId ?? ""}|${kind}|${id}`;
}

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
  haAiEntries: Array<{ entry_id: string; title: string; loaded?: boolean }>;
  /** 识图通道在 HA 侧的现状；null = 读不到（老后端或非管理员） */
  aiStatus: HaAiStatus | null;
  aiSetupBusy: boolean;
  aiSetupError: string;
  /** 程序识别：有底图才能识别；busy = 正在算；count > 0 = 画布上叠着候选等确认 */
  traceAvailable: boolean;
  traceBusy: boolean;
  traceNotice: string;
  traceCount: number;
  /** 识别配置是否完整，决定「AI 识别」按钮是否半透明 */
  analyzeReady: boolean;
  /** 可绑定实体候选（带区域/归属/占用信息，由 fixture-group 分层推荐） */
  entities: EntityOption[];
  /** 选中家具所在房间对应的 区域 id；推荐"本房间的设备"靠它 */
  roomAreaId: string | null;
  /** 选中的门窗是否已经离开墙（房间被拖走 / 改形之后）：画布上只剩警示十字，面板要说明原因 */
  orphaned: boolean;
  /** 保存前的硬条件没满足时的原因（没有任何房间关联区域）；null = 可以保存。 */
  saveBlocked: string | null;
  /** 区域名映射，用于候选前缀"客厅 · " */
  areaNames: Map<string, string>;
  /**
   * 各选中对象自己的实体搜索/类型筛选状态（key = `entityFilterKey(floorId, kind, id)`）。
   *
   * 按对象分别存：刚在客厅那盏灯里搜过"灯"，切到卧室的窗帘不该带着这个词。
   * key 里带楼层与类别：门窗 id 是每层各自从 1 开始编的（d-1 / w-1），
   * 只用 id 会让二楼的门继承一楼的筛选词；删掉再重建同号物件也会带着旧词。
   */
  entityFilters: Map<string, EntityFilter>;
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
  /** 在面板里直接配置识图服务：Key 只发给 HA */
  onAiSetup: (input: HaAiSetupInput) => void;
  onAutotrace: () => void;
  onTraceAccept: () => void;
  onTraceDiscard: () => void;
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
  /** 绑定实体到门窗（门磁 / 智能锁 / 窗帘电机；空串表示解绑） */
  onBindFixtureEntity: (kind: "door" | "window", id: string, entityId: string) => void;
  /** 改某个选中对象的实体搜索词 / 类型筛选（key = entityFilterKey，按对象记，不跨对象串味） */
  onEntityFilter: (key: string, patch: Partial<EntityFilter>) => void;
  /** 切换家具的灯具类型（空串表示"不是灯具"） */
  onPickLightKind: (furnitureId: string, lightKind: string) => void;
  onDeleteSelection: () => void;
  /** 改门窗属性（宽度/高度/窗台/类型/铰链/开向/名称/字号/绑定实体），未给的键不动 */
  onPatchFixture: (kind: "door" | "window", id: string, patch: Record<string, unknown>) => void;
  /** 一键创建 区域并绑定到该房间（名字已按房间名填好） */
  onCreateArea: (roomId: string) => void;
  /** 分类标注字号（1 = 默认，写 null 清掉） */
  onCategoryLabel: (kind: "room" | "furniture" | "fixture", scale: number | null) => void;
  /** 家具改名（门窗走 onPatchFixture，家具单独一个） */
  onRenameFurniture: (id: string, name: string) => void;
  /** 单个对象（房间/门窗/家具）的标注字号倍率 */
  onObjectLabelScale: (kind: "room" | "door" | "window" | "furniture", id: string, scale: number) => void;
  /** 家具恢复目录默认尺寸 */
  onResetFurnitureSize: (id: string) => void;
  /** 改家具的离地高度 / 自身高度覆盖（null = 清掉覆盖、跟随类型默认），未给的键不动 */
  onSetFurnitureHeight: (id: string, patch: FurnitureHeightPatch) => void;
  /** 改房间地板 / 墙面样式；传 null 的那一项恢复默认，未传的不动 */
  onPatchRoomStyle: (roomId: string, patch: { floor?: RoomFloorStyle | null; wall?: RoomWallStyle | null }) => void;
  /** 把一间房的地板与墙面样式套到全部房间 */
  onApplyRoomStyleToAll: (roomId: string) => void;
  /** 整件替换家具的分部件外观；null = 恢复默认 */
  onSetFurnitureStyle: (id: string, style: FurnitureStyle | null) => void;
  /** 当前楼层的层高（米），立体视图「全高」按它画 */
  onSetCeilingHeight: (height: number) => void;
  /** 整份文档的墙厚（米）：平面墙带与立体墙体、门窗套都按它画 */
  onSetWallThickness: (value: number) => void;
};

const DOOR_STATE_OPTIONS: ReadonlyArray<ChoiceOption> = DOOR_STATES.map(
  (state) => [state, DOOR_STATE_LABEL[state]] as const
);
const DOOR_MATERIAL_OPTIONS: ReadonlyArray<ChoiceOption> = OPENING_MATERIALS.map(
  (material) => [material, OPENING_MATERIAL_LABEL[material]] as const
);
const WINDOW_MATERIAL_OPTIONS: ReadonlyArray<ChoiceOption> = WINDOW_FRAME_MATERIALS.map(
  (material) => [material, OPENING_MATERIAL_LABEL[material]] as const
);
const FLOOR_MATERIAL_OPTIONS: ReadonlyArray<ChoiceOption> = FLOOR_MATERIALS.map(
  (material) => [material, FLOOR_MATERIAL_LABEL[material]] as const
);
const WALL_MATERIAL_OPTIONS: ReadonlyArray<ChoiceOption> = WALL_MATERIALS.map(
  (material) => [material, WALL_MATERIAL_LABEL[material]] as const
);

/** 在面板里配置识图服务：选服务商 → 填 Key → 保存到 HA。Key 只发给 HA 的配置条目，浏览器不保存。 */
function renderAiSetupForm(state: SideState, handlers: SideHandlers): TemplateResult {
  const first = AI_PROVIDER_PRESETS[0];
  return html`
    <div class="ai-setup">
      <p class="hint">还没有配置识图服务。选一家服务商、填上它的 API Key，点「保存到 Home Assistant」即可；Key 只保存在这台 Home Assistant 里，浏览器不保存。</p>
      <label>服务商
        <select data-ai-provider @change=${onAiProviderChange}>
          ${AI_PROVIDER_PRESETS.map(
            (preset) => html`<option value=${preset.id} ?selected=${preset.id === first.id}>${preset.label}</option>`
          )}
        </select>
      </label>
      <label>接口地址
        <input type="url" data-ai-base-url .value=${first.baseUrl} placeholder="https://…" spellcheck="false" />
      </label>
      <label>API Key
        <input type="password" data-ai-api-key autocomplete="off" spellcheck="false" />
      </label>
      <label>识图模型
        <input type="text" data-ai-model .value=${first.models[0]} spellcheck="false" />
      </label>
      <!-- 说明文字用属性绑定而不是子节点：换服务商时这里会被直接改写，子节点会落在 Lit 的管辖里 -->
      <p class="hint" data-ai-provider-hint .textContent=${first.hint}></p>
      <button type="button" ?disabled=${state.aiSetupBusy} @click=${(event: Event) => submitAiSetup(event.currentTarget as HTMLElement, handlers)}>
        保存到 Home Assistant
      </button>
      ${state.aiSetupBusy ? html`<p class="hint">正在连接接口并保存…</p>` : nothing}
      ${state.aiSetupError ? html`<p class="hint error" role="alert">${state.aiSetupError}</p>` : nothing}
    </div>
  `;
}

/** 换服务商时把接口地址、示例模型和说明一起换掉（直接改输入框，不触发整块重渲染）。 */
function onAiProviderChange(event: Event): void {
  const select = event.target as HTMLSelectElement;
  const preset = AI_PROVIDER_PRESETS.find((item) => item.id === select.value);
  const root = select.closest(".ai-setup");
  if (!preset || !root) return;
  const baseUrl = root.querySelector("[data-ai-base-url]") as HTMLInputElement | null;
  const model = root.querySelector("[data-ai-model]") as HTMLInputElement | null;
  const hint = root.querySelector("[data-ai-provider-hint]");
  if (baseUrl) baseUrl.value = preset.baseUrl;
  if (model) model.value = preset.models[0] ?? "";
  if (hint) hint.textContent = preset.hint;
}

/** 读取表单交给宿主；缺字段的提示由 HA 那边返回（接口地址、模型名的校验在后端）。 */
function submitAiSetup(button: HTMLElement, handlers: SideHandlers): void {
  const root = button.closest(".ai-setup");
  if (!root) return;
  const read = (selector: string): string =>
    (root.querySelector(selector) as HTMLInputElement | null)?.value.trim() ?? "";
  handlers.onAiSetup({
    baseUrl: read("[data-ai-base-url]"),
    apiKey: read("[data-ai-api-key]"),
    model: read("[data-ai-model]")
  });
}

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
      <p class="sheet-note">上传一张户型图作底图，让程序或 AI 自动识别出房间与门窗。识别质量取决于图像清晰度。</p>
      <div class="field-row">
        <button class="trace-btn grow" data-autotrace ?disabled=${!state.traceAvailable || state.traceBusy}
          title=${state.traceAvailable ? "" : "先上传一张户型图作底图"} @click=${handlers.onAutotrace}>
          ${state.traceBusy ? "正在识别…" : "自动识别房间（不用 AI）"}
        </button>
      </div>
      ${state.traceCount > 0
        ? html`<div class="trace-result" role="status">
            <p class="hint">${state.traceNotice}</p>
            <div class="field-row">
              <button class="trace-btn grow" data-trace-accept @click=${handlers.onTraceAccept}>采用这 ${state.traceCount} 个房间</button>
              <button class="trace-btn ghost grow" data-trace-discard @click=${handlers.onTraceDiscard}>放弃</button>
            </div>
          </div>`
        : state.traceNotice
          ? html`<p class="hint warn" role="status" data-trace-notice>${state.traceNotice}</p>`
          : nothing}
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
              ${state.haAiEntries.length > 0
                ? html`
                    <label>识图条目
                      <select @change=${(event: Event) => handlers.onAnalyzeField({ entryId: (event.target as HTMLSelectElement).value })}>
                        ${state.haAiEntries.map(
                          (entry) => html`<option value=${entry.entry_id} ?selected=${state.analyzeCfg.mode === "ha_query_image" && state.analyzeCfg.entryId === entry.entry_id}>${entry.title || entry.entry_id}${entry.loaded === false ? "（未加载）" : ""}</option>`
                        )}
                      </select>
                    </label>
                    <label>模型
                      <input type="text" .value=${state.analyzeCfg.mode === "ha_query_image" ? state.analyzeCfg.model : ""} placeholder=${DEFAULT_QUERY_IMAGE_MODEL}
                        @input=${(event: Event) => handlers.onAnalyzeField({ model: (event.target as HTMLInputElement).value })} />
                    </label>
                    <p class="hint">识别走你在 HA 里配置的模型与 Key（Extended OpenAI Conversation 集成）。图片先自动上传到 HA 本地媒体（/media）再调服务，本页不保存任何 Key。</p>
                    ${state.hasQueryImageService
                      ? nothing
                      : html`<p class="hint warn">识图条目还没加载成功：多半是接口地址或 API Key 不对，可在 HA 的「设置 → 设备与服务」里检查这个条目。</p>`}
                  `
                : state.aiStatus?.available
                  ? html`${renderAiSetupForm(state, handlers)}`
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
  // 离墙的门窗：画布上只有一个橙色十字，仪表盘上干脆不画——在这里说清楚为什么、怎么办
  const offWall = state.orphaned
    ? html`<p class="warn" role="status">
        这${isDoor ? "扇门" : "扇窗"}不在任何墙上，仪表盘上不会显示。把它拖到墙边会自动吸附回去；不需要了就删除。
      </p>`
    : nothing;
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
  // 外观：门扇 / 窗框的材质与颜色。门洞不装扇，窗洞不装框，都没有外观可配
  const doorMaterial = door?.material ?? ((door?.kind ?? "single") === "sliding" ? "glass" : "wood");
  const windowMaterial = win?.material ?? "paint";
  const appearance = isDoor
    ? (door?.kind ?? "single") === "opening"
      ? nothing
      : html`
          <section class="group appearance-group" data-appearance>
            <div class="group-title">
              外观
              ${tip("颜色在平面图和立体图里都生效。材质决定立体图里门扇的样子：玻璃门带框透光，推拉门默认是玻璃。")}
            </div>
            ${choiceField("门扇材质", doorMaterial, DOOR_MATERIAL_OPTIONS, (value) => patch({ material: value }))}
            ${colorField("门的颜色", door?.color, DEFAULT_OPENING_COLORS[doorMaterial as OpeningMaterial], (color) =>
              patch({ color })
            )}
          </section>
        `
    : (win?.kind ?? "fixed") === "opening"
      ? nothing
      : html`
          <section class="group appearance-group" data-appearance>
            <div class="group-title">
              外观
              ${tip("窗框的材质与颜色，在平面图和立体图里都生效；玻璃的颜色随主题，不用单独配。")}
            </div>
            ${choiceField("窗框材质", windowMaterial, WINDOW_MATERIAL_OPTIONS, (value) => patch({ material: value }))}
            ${colorField("窗框颜色", win?.color, DEFAULT_OPENING_COLORS[windowMaterial as OpeningMaterial], (color) =>
              patch({ color })
            )}
          </section>
        `;
  return html`
    ${offWall}
    ${appearance}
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
            ${heightField({
              caption: "门高",
              value: door?.height,
              fallback: DEFAULT_DOOR_HEIGHT_M,
              min: 1.6,
              max: 3,
              apply: (next) => patch({ height: next }),
              tip: "门洞的高度：立体图按它画门扇与门头，平面图不表达。"
            })}
            ${(door?.kind ?? "single") !== "opening"
              ? choiceField("开启状态", door?.state ?? "closed", DOOR_STATE_OPTIONS, (value) => patch({ state: value }))
              : nothing}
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
            ${heightField({
              caption: "窗高",
              value: win?.height,
              fallback: DEFAULT_WINDOW_HEIGHT_M,
              min: 0.3,
              max: 3,
              apply: (next) => patch({ height: next }),
              tip: "立体图按它画玻璃的高度；平面图上窗台高决定线型（高窗虚线、落地窗加粗）。"
            })}
            ${heightField({
              caption: "窗台高",
              value: win?.sill,
              fallback: DEFAULT_WINDOW_SILL_M,
              min: 0,
              max: 2.2,
              apply: (next) => patch({ sill: next }),
              tip: "窗底离地多高：≥ 1.5 米的窗在平面图上画虚线，≤ 0.1 米（落地窗）加粗。"
            })}
          `}
      ${slider("标注字号", labelScale, 0.5, 2.5, 0.05, (next) => patch({ labelScale: next }), (next) => `${Math.round(next * 100)}%`)}
      <div class="actions-row">
        <span class="grow"></span>
        <button class="danger" @click=${() => handlers.onDeleteSelection()}>
          <ha-icon icon="mdi:trash-can-outline"></ha-icon>删除${isDoor ? "门" : "窗"}
        </button>
      </div>
    </div>
    ${renderOpeningDeviceGroup(state, handlers, selection.kind as "door" | "window", item.entity)}
  `;
}

/**
 * 门窗的「设备」面板：门磁、智能锁、车库门电机、窗帘电机都挂在这里。
 *
 * 早先门窗面板只有尺寸与外观，用户想给入户门绑一把智能锁只能干瞪眼——
 * 文档类型、几何层、仪表盘的徽标与点击早就支持 `entity` 了，唯独编辑器没有入口。
 */
function renderOpeningDeviceGroup(
  state: SideState,
  handlers: SideHandlers,
  kind: "door" | "window",
  currentEntity: string | undefined
): TemplateResult {
  const selection = state.selection;
  if (!selection) return html`${nothing}`;
  const filter = state.entityFilters.get(entityFilterKey(selection.floorId, selection.kind, selection.id)) ?? EMPTY_ENTITY_FILTER;
  const ranked = rankEntityOptions(state.entities, {
    domains: DOMAIN_BY_KIND[kind] ?? [],
    roomAreaId: state.roomAreaId,
    current: currentEntity,
    filter,
    areaNames: state.areaNames
  });
  const current = state.entities.find((option) => option.entityId === currentEntity);
  return html`
    <section class="group fixture-group">
      <div class="group-title">
        设备
        ${tip(kind === "door"
          ? "给这樘门绑上智能锁、门磁或车库门电机：绑定后在户型图上点这樘门就能直接控制，徽标会显示门锁状态。"
          : "给这扇窗绑上窗帘电机或窗磁：绑定后在户型图上点这扇窗就能直接控制。")}
      </div>
      ${currentEntity
        ? renderBoundCard(currentEntity, current, state.areaNames, () => handlers.onBindFixtureEntity(kind, selection.id, ""))
        : nothing}
      ${renderEntityPicker(
        { current: currentEntity, ranked, entities: state.entities, filter, areaNames: state.areaNames },
        {
          onBind: (entityId) => handlers.onBindFixtureEntity(kind, selection.id, entityId),
          onFilter: (patch) => handlers.onEntityFilter(entityFilterKey(selection.floorId, kind, selection.id), patch)
        }
      )}
    </section>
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
          ? "户外区域在立体图里画成栏杆，不强制关联 区域。"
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
      <label class="field-label">区域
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

/**
 * 房间的地板与墙面：材质 + 颜色，各管各的。
 * 户外区域没有墙面（立体里是栏杆），只给地板；墙面的自定义只在立体图里生效。
 */
function renderRoomAppearance(state: SideState, handlers: SideHandlers): TemplateResult {
  const selection = state.selection;
  const room = selection?.kind === "room" ? state.floorRooms.find((candidate) => candidate.id === selection.id) : null;
  if (!room) return html`${nothing}`;
  const floor = room.floor ?? {};
  const floorMaterial: FloorMaterial = floor.material ?? "wood";
  const setFloor = (changes: { material?: string; color?: string | null }): void => {
    const next: RoomFloorStyle = { ...floor };
    if (changes.material !== undefined) next.material = changes.material as FloorMaterial;
    if (changes.color !== undefined) {
      if (changes.color) next.color = changes.color;
      else delete next.color;
    }
    handlers.onPatchRoomStyle(room.id, { floor: next.material || next.color ? next : null });
  };
  const wall = room.wall ?? {};
  const wallMaterial: WallMaterial = wall.material ?? "paint";
  const setWall = (changes: { material?: string; color?: string | null }): void => {
    const next: RoomWallStyle = { ...wall };
    if (changes.material !== undefined) next.material = changes.material as WallMaterial;
    if (changes.color !== undefined) {
      if (changes.color) next.color = changes.color;
      else delete next.color;
    }
    handlers.onPatchRoomStyle(room.id, { wall: next.material || next.color ? next : null });
  };
  const customized = Boolean(floor.material || floor.color || wall.material || wall.color);
  return html`
    <section class="group appearance-group" data-appearance>
      <div class="group-title">
        地板与墙面
        ${tip("地板颜色在平面图和立体图里都生效；材质是立体图里的质感。墙面只在立体图里生效——平面图上的墙带保持中性，房间才分得清。")}
      </div>
      ${choiceField("地板材质", floorMaterial, FLOOR_MATERIAL_OPTIONS, (value) => setFloor({ material: value }))}
      ${colorField("地板颜色", floor.color, DEFAULT_FLOOR_COLORS[floorMaterial], (color) => setFloor({ color }))}
      ${room.outdoor
        ? nothing
        : html`
            ${choiceField("墙面材质", wallMaterial, WALL_MATERIAL_OPTIONS, (value) => setWall({ material: value }))}
            ${colorField("墙面颜色", wall.color, DEFAULT_WALL_COLORS[wallMaterial], (color) => setWall({ color }))}
          `}
      ${customized
        ? html`<button class="subtle wide" @click=${() => handlers.onApplyRoomStyleToAll(room.id)}>
            <ha-icon icon="mdi:check-all"></ha-icon>把地板与墙面应用到全部房间
          </button>`
        : nothing}
    </section>
  `;
}

/** 选中家具时的设备面板：复用 fixture-group 的渲染，宿主只做数据装配。 */
function renderSelectedFixture(state: SideState, handlers: SideHandlers): TemplateResult {
  const selection = state.selection;
  if (!selection || selection.kind !== "furniture") return html`${nothing}`;
  const floor = state.doc.floors.find((candidate) => candidate.id === selection.floorId);
  const furniture = (floor?.furniture ?? []).find((candidate) => candidate.id === selection.id);
  if (!furniture) return html`${nothing}`;
  const light = lightCategory(furniture.light ?? (furniture.type.startsWith("light") ? furniture.type : null));
  const filterKey = entityFilterKey(selection.floorId, "furniture", selection.id);
  const filter = state.entityFilters.get(filterKey) ?? EMPTY_ENTITY_FILTER;
  return html`
    ${renderFixtureGroup(
      {
        furniture,
        entities: state.entities,
        roomAreaId: state.roomAreaId,
        areaNames: state.areaNames,
        labelScale: furniture.labelScale ?? state.labelScales.furniture,
        filter
      },
      {
        onBindEntity: handlers.onBindEntity,
        onPickLightKind: handlers.onPickLightKind,
        onDelete: handlers.onDeleteSelection,
        onRename: (name) => handlers.onRenameFurniture(selection.id, name),
        onLabelScale: (scale) => handlers.onObjectLabelScale("furniture", selection.id, scale),
        onResetSize: () => handlers.onResetFurnitureSize(selection.id),
        onFilter: (patch) => handlers.onEntityFilter(filterKey, patch),
        onSetHeight: (patch) => handlers.onSetFurnitureHeight(selection.id, patch)
      }
    )}
    <!-- 外观放在设备面板下面：先解决"这是什么、绑哪台设备"，再轮到配色 -->
    ${furnitureStyleEditor(
      furniture.type,
      furniture.style,
      light !== null || Boolean(furniture.light),
      (style) => handlers.onSetFurnitureStyle(selection.id, style)
    )}
  `;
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
      <label class="select-row ceiling-row">
        <span>本层层高</span>
        <input
          class="ceiling-height"
          type="number"
          min="2.2"
          max="4.5"
          step="0.05"
          .value=${String(
            state.doc.floors.find((floor) => floor.id === state.activeFloorId)?.ceilingHeight ??
              2.7
          )}
          @change=${(event: Event) => handlers.onSetCeilingHeight(Number((event.target as HTMLInputElement).value))}
        />
        <span class="unit">米</span>
      </label>
      <p class="sheet-note">立体图切到全高时按这个高度立墙；默认 2.7 米，常规住宅 2.2–4.5 米。</p>
      <label class="select-row ceiling-row">
        <span>墙厚</span>
        <input
          class="ceiling-height wall-thickness"
          type="number"
          min="0.05"
          max="0.4"
          step="0.01"
          .value=${String(state.doc.wallThickness ?? WALL_THICKNESS_M)}
          @change=${(event: Event) => handlers.onSetWallThickness(Number((event.target as HTMLInputElement).value))}
        />
        <span class="unit">米</span>
      </label>
      <p class="sheet-note">平面图的墙带与门窗洞口、立体图的墙体与门窗套都按它画，整份户型共用；默认 0.12 米，可填 0.05–0.4。</p>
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
      label: "把房间关联到 区域",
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
              ${renderRoomAppearance(state, handlers)}
              ${renderSelectedWallFixture(state, handlers)}
              ${renderSelectedFixture(state, handlers)}
              ${nothingSelected ? html`${renderEmptyState(state)}${renderNextStep(state, handlers)}` : nothing}
            `}
      </div>

      ${state.message ? html`<div class="message">${state.message}</div>` : nothing}
      ${state.busy ? html`<div class="message busy">${state.busy}</div>` : nothing}
      <!-- 保存被拦的原因要一直摆着：原来只在点了保存之后才说，右下角那个按钮看上去一直是能点的 -->
      ${state.saveBlocked
        ? html`<div class="message warn" role="status">${state.saveBlocked}</div>`
        : nothing}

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
