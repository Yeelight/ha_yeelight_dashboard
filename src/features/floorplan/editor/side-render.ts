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
  doorStateLabel,
  FLOOR_MATERIALS,
  floorMaterialLabel,
  OPENING_MATERIALS,
  openingMaterialLabel,
  WALL_MATERIALS,
  wallMaterialLabel,
  WINDOW_FRAME_MATERIALS,
  type FloorMaterial,
  type FurnitureStyle,
  type OpeningMaterial,
  type RoomFloorStyle,
  type RoomWallStyle,
  type WallMaterial
} from "../../../domain/floorplan/appearance";
import { isChineseLanguage, localizeLanguage, type TranslationKey } from "../../../shared/i18n/index";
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
  aiProviderPresets,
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
  language?: string;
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

function doorStateOptions(language?: string): ReadonlyArray<ChoiceOption> {
  return DOOR_STATES.map((state) => [state, doorStateLabel(state, language)] as const);
}
function doorMaterialOptions(language?: string): ReadonlyArray<ChoiceOption> {
  return OPENING_MATERIALS.map((material) => [material, openingMaterialLabel(material, language)] as const);
}
function windowMaterialOptions(language?: string): ReadonlyArray<ChoiceOption> {
  return WINDOW_FRAME_MATERIALS.map((material) => [material, openingMaterialLabel(material, language)] as const);
}
function floorMaterialOptions(language?: string): ReadonlyArray<ChoiceOption> {
  return FLOOR_MATERIALS.map((material) => [material, floorMaterialLabel(material, language)] as const);
}
function wallMaterialOptions(language?: string): ReadonlyArray<ChoiceOption> {
  return WALL_MATERIALS.map((material) => [material, wallMaterialLabel(material, language)] as const);
}
function tr(language: string | undefined, key: TranslationKey, values?: Record<string, string | number>): string {
  return localizeLanguage(language, key, values);
}

function renderAiSetupForm(state: SideState, handlers: SideHandlers): TemplateResult {
  const presets = aiProviderPresets(state.language);
  const first = presets[0];
  const t = (key: TranslationKey, values?: Record<string, string | number>) => tr(state.language, key, values);
  return html`
    <div class="ai-setup">
      <p class="hint">${t("fp_editor.ai_setup_intro")}</p>
      <label>${t("fp_editor.ai_provider")}
        <select data-ai-provider @change=${(event: Event) => onAiProviderChange(event, state.language)}>
          ${presets.map(
            (preset) => html`<option value=${preset.id} ?selected=${preset.id === first.id}>${preset.label}</option>`
          )}
        </select>
      </label>
      <label>${t("fp_editor.ai_base_url")}
        <input type="url" data-ai-base-url .value=${first.baseUrl} placeholder="https://…" spellcheck="false" />
      </label>
      <label>API Key
        <input type="password" data-ai-api-key autocomplete="off" spellcheck="false" />
      </label>
      <label>${t("fp_editor.ai_model")}
        <input type="text" data-ai-model .value=${first.models[0]} spellcheck="false" />
      </label>
      <p class="hint" data-ai-provider-hint .textContent=${first.hint}></p>
      <button type="button" ?disabled=${state.aiSetupBusy} @click=${(event: Event) => submitAiSetup(event.currentTarget as HTMLElement, handlers)}>
        ${t("fp_editor.ai_save_btn")}
      </button>
      ${state.aiSetupBusy ? html`<p class="hint">${t("fp_editor.ai_saving")}</p>` : nothing}
      ${state.aiSetupError ? html`<p class="hint error" role="alert">${state.aiSetupError}</p>` : nothing}
    </div>
  `;
}

function onAiProviderChange(event: Event, language?: string): void {
  const select = event.target as HTMLSelectElement;
  const preset = aiProviderPresets(language).find((item) => item.id === select.value);
  const root = select.closest(".ai-setup");
  if (!preset || !root) return;
  const baseUrl = root.querySelector("[data-ai-base-url]") as HTMLInputElement | null;
  const model = root.querySelector("[data-ai-model]") as HTMLInputElement | null;
  const hint = root.querySelector("[data-ai-provider-hint]");
  if (baseUrl) baseUrl.value = preset.baseUrl;
  if (model) model.value = preset.models[0] ?? "";
  if (hint) hint.textContent = preset.hint;
}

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
  const t = (key: TranslationKey, values?: Record<string, string | number>) => tr(state.language, key, values);
  return html`
    <div class="sheet-section">
      <div class="field-row">
        <label class="file-label grow">${t("fp_editor.upload_image")}
          <input type="file" accept="image/*" @change=${(event: Event) => handlers.onImageChosen(event)} />
        </label>
        <label class="file-label ai grow${state.analyzeReady ? "" : " dimmed"}">${t("fp_editor.empty_ai_btn")}
          <input type="file" accept="image/*" @change=${(event: Event) => handlers.onAnalyzeChosen(event)} />
        </label>
      </div>
      <p class="sheet-note">${t("fp_editor.base_sheet_note")}</p>
      <div class="field-row">
        <button class="trace-btn grow" data-autotrace ?disabled=${!state.traceAvailable || state.traceBusy}
          title=${state.traceAvailable ? "" : t("fp_editor.autotrace_need_image")} @click=${handlers.onAutotrace}>
          ${state.traceBusy ? t("fp_editor.autotrace_busy") : t("fp_editor.autotrace_btn")}
        </button>
      </div>
      ${state.traceCount > 0
        ? html`<div class="trace-result" role="status">
            <p class="hint">${state.traceNotice}</p>
            <div class="field-row">
              <button class="trace-btn grow" data-trace-accept @click=${handlers.onTraceAccept}>${t("fp_editor.trace_accept", { count: state.traceCount })}</button>
              <button class="trace-btn ghost grow" data-trace-discard @click=${handlers.onTraceDiscard}>${t("fp_editor.trace_discard")}</button>
            </div>
          </div>`
        : state.traceNotice
          ? html`<p class="hint warn" role="status" data-trace-notice>${state.traceNotice}</p>`
          : nothing}
      <details class="ai-settings">
        <summary>${t("fp_editor.ai_settings_summary")}</summary>
        <label>${t("fp_editor.ai_channel")}
          <select @change=${(event: Event) => handlers.onAnalyzeMode((event.target as HTMLSelectElement).value)}>
            <option value="ha_query_image" ?selected=${state.analyzeCfg.mode === "ha_query_image"}>${t("fp_editor.ai_channel_ha")}</option>
            ${state.hasAiTaskService
              ? html`<option value="ai_task" ?selected=${state.analyzeCfg.mode === "ai_task"}>${t("fp_editor.ai_channel_task")}</option>`
              : nothing}
            <option value="openai" ?selected=${state.analyzeCfg.mode === "openai"}>${t("fp_editor.ai_channel_openai")}</option>
            <option value="anthropic" ?selected=${state.analyzeCfg.mode === "anthropic"}>${t("fp_editor.ai_channel_anthropic")}</option>
          </select>
        </label>
        ${state.analyzeCfg.mode === "ha_query_image"
          ? html`
              ${state.haAiEntries.length > 0
                ? html`
                    <label>${t("fp_editor.ai_entry")}
                      <select @change=${(event: Event) => handlers.onAnalyzeField({ entryId: (event.target as HTMLSelectElement).value })}>
                        ${state.haAiEntries.map(
                          (entry) => html`<option value=${entry.entry_id} ?selected=${state.analyzeCfg.mode === "ha_query_image" && state.analyzeCfg.entryId === entry.entry_id}>${entry.title || entry.entry_id}${entry.loaded === false ? t("fp_editor.not_loaded") : ""}</option>`
                        )}
                      </select>
                    </label>
                    <label>${t("fp_editor.model")}
                      <input type="text" .value=${state.analyzeCfg.mode === "ha_query_image" ? state.analyzeCfg.model : ""} placeholder=${DEFAULT_QUERY_IMAGE_MODEL}
                        @input=${(event: Event) => handlers.onAnalyzeField({ model: (event.target as HTMLInputElement).value })} />
                    </label>
                    <p class="hint">${t("fp_editor.ai_ha_hint")}</p>
                    ${state.hasQueryImageService
                      ? nothing
                      : html`<p class="hint warn">${t("fp_editor.ai_ha_not_loaded_warn")}</p>`}
                  `
                : state.aiStatus?.available
                  ? html`${renderAiSetupForm(state, handlers)}`
                  : html`<p class="hint warn">${t("fp_editor.ai_ha_unavailable_warn")}</p>`}
            `
          : state.analyzeCfg.mode === "ai_task"
          ? html`
              <label>${t("fp_editor.ai_task_entity")}
                <select @change=${(event: Event) => handlers.onAnalyzeField({ entityId: (event.target as HTMLSelectElement).value })}>
                  <option value="">${t("fp_editor.ai_task_default_entity")}</option>
                  ${state.taskEntities.map(
                    (entity) => html`<option value=${entity.entityId} ?selected=${state.analyzeCfg.mode === "ai_task" && state.analyzeCfg.entityId === entity.entityId}>${entity.name || entity.entityId}</option>`
                  )}
                </select>
              </label>
              <label>${t("fp_editor.ai_task_name")}
                <input type="text" .value=${state.analyzeCfg.taskName} placeholder=${t("fp_editor.ai_task_default_name")}
                  @input=${(event: Event) => handlers.onAnalyzeField({ taskName: (event.target as HTMLInputElement).value })} />
              </label>
              <p class="hint">${t("fp_editor.ai_task_hint")}</p>
              ${state.hasAiTaskService
                ? nothing
                : html`<p class="hint warn">${t("fp_editor.ai_task_unavailable_warn")}</p>`}
            `
          : html`
              <label>${t("fp_editor.ai_base_url")}
                <input type="text" .value=${state.analyzeCfg.baseUrl}
                  @input=${(event: Event) => handlers.onAnalyzeField({ baseUrl: (event.target as HTMLInputElement).value })} />
              </label>
              <label>${t("fp_editor.model")}
                <input type="text" .value=${state.analyzeCfg.model}
                  @input=${(event: Event) => handlers.onAnalyzeField({ model: (event.target as HTMLInputElement).value })} />
              </label>
              <label>API Key
                <input type="password" .value=${state.analyzeCfg.apiKey}
                  @input=${(event: Event) => handlers.onAnalyzeField({ apiKey: (event.target as HTMLInputElement).value })} />
              </label>
              <p class="hint">${t("fp_editor.ai_direct_hint")}</p>
            `}
      </details>
      ${state.image
        ? html`
            <label>${t("fp_editor.image_opacity", { percent: Math.round(state.imageOpacity * 100) })}
              <input type="range" min="0" max="1" step="0.05" .value=${String(state.imageOpacity)}
                @input=${(event: Event) => handlers.onImageOpacity(Number((event.target as HTMLInputElement).value))} />
            </label>
            ${state.calibrationPts && state.calibrationPts.length >= 2
              ? html`<label>${t("fp_editor.calib_length")}
                  <input class="calibration-meters" type="number" min="0.1" step="0.1" value="3" />
                </label>
                <button class="primary" @click=${() => handlers.onConfirmCalibration()}>${t("fp_editor.calib_confirm")}</button>`
              : html`<button @click=${() => handlers.onStartCalibration()}>${t("fp_editor.calib_start")}</button>`}
          `
        : nothing}
    </div>
  `;
}

/** 数据备份 / 迁移：导入导出与批量匹配，低频，收进「数据」弹层。 */
function renderDataSheet(state: SideState, handlers: SideHandlers): TemplateResult {
  const t = (key: TranslationKey, values?: Record<string, string | number>) => tr(state.language, key, values);
  const sep = isChineseLanguage(state.language) ? "、" : ", ";
  const unassigned = findRoomsWithoutArea(state.doc);
  const blocked = unassigned.length > 0 && !hasAnyAreaAssignment(state.doc);
  return html`
    <div class="sheet-section">
      <button class="primary wide" @click=${() => handlers.onAutoMatch()} title=${t("fp_editor.auto_match_title")}>
        <ha-icon icon="mdi:auto-fix"></ha-icon>${t("fp_editor.auto_match_btn")}
      </button>
      <div class="field-row">
        <button class="grow" @click=${() => handlers.onExportJson()}>
          <ha-icon icon="mdi:download"></ha-icon>${t("fp_editor.export_json")}
        </button>
        <label class="file-label grow">${t("fp_editor.import_json")}
          <input type="file" accept="application/json,.json" @change=${(event: Event) => handlers.onJsonChosen(event)} />
        </label>
      </div>
      <p class="sheet-note">${t("fp_editor.data_sheet_note")}</p>
      ${unassigned.length > 0
        ? html`<p class="warn">
            ${blocked
              ? t("fp_editor.data_no_area_warn")
              : t("fp_editor.data_partial_area_warn", { rooms: unassigned.map((room) => room.roomName).join(sep) })}
          </p>`
        : nothing}
    </div>
  `;
}

function activeFloorName(state: SideState): string {
  const floor = state.doc.floors.find((candidate) => candidate.id === state.activeFloorId);
  return floor?.name ?? floor?.id ?? tr(state.language, "fp_editor.current_floor");
}

function renderFloorRow(state: SideState, handlers: SideHandlers): TemplateResult {
  const t = (key: TranslationKey, values?: Record<string, string | number>) => tr(state.language, key, values);
  const floors = state.doc.floors;
  if (floors.length <= 1) {
    return html`
      <div class="floor-row">
        <span class="floor-pill">${activeFloorName(state)}</span>
        <button class="text-btn" @click=${() => handlers.onAddFloor()}>
          <ha-icon icon="mdi:plus"></ha-icon>${t("fp_editor.add_floor")}
        </button>
      </div>
    `;
  }
  return html`
    <div class="floor-row">
      <select
        class="floor-select"
        title=${t("fp_editor.switch_floor")}
        @change=${(event: Event) => handlers.onPickFloor((event.target as HTMLSelectElement).value)}
      >
        ${floors.map(
          (floor) =>
            html`<option value=${floor.id} ?selected=${floor.id === state.activeFloorId}>
              ${floor.name ?? floor.id}
            </option>`
        )}
      </select>
      <button class="icon-btn" title=${t("fp_editor.add_floor")} @click=${() => handlers.onAddFloor()}>
        <ha-icon icon="mdi:plus"></ha-icon>
      </button>
      ${state.confirmingDeleteFloor
        ? html`<button class="icon-btn danger" title=${t("fp_editor.confirm_delete_floor_title", { name: activeFloorName(state) })} @click=${() => handlers.onDeleteFloor()}>
              <ha-icon icon="mdi:check"></ha-icon>
            </button>
            <button class="icon-btn" title=${t("fp_editor.cancel_delete")} @click=${() => handlers.onCancelDeleteFloor()}>
              <ha-icon icon="mdi:close"></ha-icon>
            </button>`
        : html`<button class="icon-btn" title=${t("fp_editor.delete_floor_title")} @click=${() => handlers.onDeleteFloor()}>
            <ha-icon icon="mdi:trash-can-outline"></ha-icon>
          </button>`}
    </div>
  `;
}

function renderMultiSelection(state: SideState, handlers: SideHandlers): TemplateResult {
  const t = (key: TranslationKey, values?: Record<string, string | number>) => tr(state.language, key, values);
  const picked = state.multiSelection;
  if (picked.length < 2) return html`${nothing}`;
  const rooms = picked.filter((item) => item.kind === "room").length;
  const fixtures = picked.length - rooms;
  const detail = [
    rooms > 0 ? t("fp_editor.count_rooms", { count: rooms }) : "",
    fixtures > 0 ? t("fp_editor.count_openings_furn", { count: fixtures }) : ""
  ]
    .filter(Boolean)
    .join(" · ");
  return html`
    <div class="group multi-group" data-multi-selection>
      <div class="group-title">
        ${t("fp_editor.multi_selected", { count: picked.length })}
        ${tip(t("fp_editor.multi_tip"))}
      </div>
      <div class="hint">${detail}</div>
      <div class="actions-row">
        <button class="subtle grow" ?disabled=${rooms === 0}
          title=${rooms === 0 ? t("fp_editor.multi_dup_disabled_title") : t("fp_editor.multi_dup_title")}
          @click=${() => handlers.onDuplicateSelection()}>
          <ha-icon icon="mdi:content-copy"></ha-icon>${t("fp_editor.duplicate_selected")}
        </button>
        <button class="danger" @click=${() => handlers.onDeleteMultiSelection()}>
          <ha-icon icon="mdi:trash-can-outline"></ha-icon>${t("fp_editor.ctx_delete")}
        </button>
      </div>
    </div>
  `;
}

function renderSelectedWallFixture(state: SideState, handlers: SideHandlers): TemplateResult {
  const t = (key: TranslationKey, values?: Record<string, string | number>) => tr(state.language, key, values);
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
  const offWall = state.orphaned
    ? html`<div class="orphan-banner" role="alert">
        ${isDoor ? t("fp_editor.orphan_door_warn") : t("fp_editor.orphan_window_warn")}
      </div>`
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
  const doorMaterial = door?.material ?? ((door?.kind ?? "single") === "sliding" ? "glass" : "wood");
  const windowMaterial = win?.material ?? "paint";
  const appearance = isDoor
    ? (door?.kind ?? "single") === "opening"
      ? nothing
      : html`
          <section class="group appearance-group" data-appearance>
            <div class="group-title">
              ${t("fp_editor.appearance")}
              ${tip(t("fp_editor.door_appearance_tip"))}
            </div>
            ${choiceField(t("fp_editor.door_material"), doorMaterial, doorMaterialOptions(state.language), (value) => patch({ material: value }), undefined, state.language)}
            ${colorField(t("fp_editor.door_color"), door?.color, DEFAULT_OPENING_COLORS[doorMaterial as OpeningMaterial], (color) =>
              patch({ color }), state.language
            )}
          </section>
        `
    : (win?.kind ?? "fixed") === "opening"
      ? nothing
      : html`
          <section class="group appearance-group" data-appearance>
            <div class="group-title">
              ${t("fp_editor.appearance")}
              ${tip(t("fp_editor.window_appearance_tip"))}
            </div>
            ${choiceField(t("fp_editor.window_material"), windowMaterial, windowMaterialOptions(state.language), (value) => patch({ material: value }), undefined, state.language)}
            ${colorField(t("fp_editor.window_color"), win?.color, DEFAULT_OPENING_COLORS[windowMaterial as OpeningMaterial], (color) =>
              patch({ color }), state.language
            )}
          </section>
        `;
  const doorKinds = doorKindOptions(state.language);
  const windowKinds = windowKindOptions(state.language);
  return html`
    ${offWall}
    ${appearance}
    <div class="group">
      <div class="group-title">
        ${isDoor ? t("fp_editor.tool_door") : t("fp_editor.tool_window")}
        ${tip(t("fp_editor.opening_tip"))}
      </div>
      <label class="field-label">${t("fp_editor.name")}
        <input
          class="fixture-name"
          .value=${item.name ?? ""}
          placeholder=${isDoor ? t("fp_editor.door_name_placeholder") : t("fp_editor.window_name_placeholder")}
          @change=${(event: Event) => patch({ name: (event.target as HTMLInputElement).value })}
        />
      </label>
      ${isDoor
        ? html`
            <label class="field-label">${t("fp_editor.door_kind")}
              <select
                .value=${door?.kind ?? "single"}
                @change=${(event: Event) => patch({ kind: (event.target as HTMLSelectElement).value })}
              >
                ${doorKinds.map(
                  (option) => html`<option value=${option.value} ?selected=${(door?.kind ?? "single") === option.value}>${option.label}</option>`
                )}
              </select>
            </label>
            ${(door?.kind ?? "single") === "single"
              ? html`
                  <div class="row">
                    <label class="field-label grow">${t("fp_editor.hinge")}
                      <select
                        .value=${door?.hinge ?? "start"}
                        @change=${(event: Event) => patch({ hinge: (event.target as HTMLSelectElement).value })}
                      >
                        <option value="start" ?selected=${(door?.hinge ?? "start") === "start"}>${t("fp_editor.hinge_left")}</option>
                        <option value="end" ?selected=${door?.hinge === "end"}>${t("fp_editor.hinge_right")}</option>
                      </select>
                    </label>
                    <label class="field-label grow">${t("fp_editor.swing")}
                      <select
                        .value=${door?.swing ?? "in"}
                        @change=${(event: Event) => patch({ swing: (event.target as HTMLSelectElement).value })}
                      >
                        <option value="in" ?selected=${(door?.swing ?? "in") === "in"}>${t("fp_editor.swing_in")}</option>
                        <option value="out" ?selected=${door?.swing === "out"}>${t("fp_editor.swing_out")}</option>
                      </select>
                    </label>
                  </div>
                `
              : nothing}
            ${slider(t("fp_editor.width"), item.width ?? 0, 0.4, 3, 0.05, (next) => patch({ width: next }))}
            ${heightField({
              caption: t("fp_editor.door_height"),
              value: door?.height,
              fallback: DEFAULT_DOOR_HEIGHT_M,
              min: 1.5,
              max: 3.5,
              apply: (next) => patch({ height: next }),
              tip: t("fp_editor.door_height_tip"),
              language: state.language
            })}
            ${(door?.kind ?? "single") !== "opening"
              ? choiceField(t("fp_editor.door_state"), door?.state ?? "closed", doorStateOptions(state.language), (value) => patch({ state: value }), undefined, state.language)
              : nothing}
          `
        : html`
            <label class="field-label">${t("fp_editor.window_kind")}
              <select
                .value=${win?.kind ?? "fixed"}
                @change=${(event: Event) => patch({ kind: (event.target as HTMLSelectElement).value })}
              >
                ${windowKinds.map(
                  (option) => html`<option value=${option.value} ?selected=${(win?.kind ?? "fixed") === option.value}>${option.label}</option>`
                )}
              </select>
            </label>
            ${slider(t("fp_editor.width"), item.width ?? 0, 0.3, 6, 0.05, (next) => patch({ width: next }))}
            ${heightField({
              caption: t("fp_editor.window_height"),
              value: win?.height,
              fallback: DEFAULT_WINDOW_HEIGHT_M,
              min: 0.3,
              max: 3,
              apply: (next) => patch({ height: next }),
              tip: t("fp_editor.window_height_tip"),
              language: state.language
            })}
            ${heightField({
              caption: t("fp_editor.window_sill"),
              value: win?.sill,
              fallback: DEFAULT_WINDOW_SILL_M,
              min: 0,
              max: 2.2,
              apply: (next) => patch({ sill: next }),
              tip: t("fp_editor.window_sill_tip"),
              language: state.language
            })}
          `}
      ${slider(t("fp_editor.label_scale"), labelScale, 0.5, 2.5, 0.05, (next) => patch({ labelScale: next }), (next) => `${Math.round(next * 100)}%`)}
      <div class="actions-row">
        <span class="grow"></span>
        <button class="danger" @click=${() => handlers.onDeleteSelection()}>
          <ha-icon icon="mdi:trash-can-outline"></ha-icon>${isDoor ? t("fp_editor.delete_door") : t("fp_editor.delete_window")}
        </button>
      </div>
    </div>
    ${renderWallFixtureDevice(state, handlers, isDoor ? "door" : "window", item.entity)}
  `;
}

function renderWallFixtureDevice(
  state: SideState,
  handlers: SideHandlers,
  kind: "door" | "window",
  currentEntity: string | undefined
): TemplateResult {
  const t = (key: TranslationKey) => tr(state.language, key);
  const selection = state.selection;
  if (!selection) return html`${nothing}`;
  const filter = state.entityFilters.get(entityFilterKey(selection.floorId, kind, selection.id)) ?? EMPTY_ENTITY_FILTER;
  const domains = kind === "door" ? DOMAIN_BY_KIND.door : DOMAIN_BY_KIND.window;
  const ranked = rankEntityOptions(state.entities, {
    domains,
    roomAreaId: state.roomAreaId,
    current: currentEntity,
    filter,
    areaNames: state.areaNames
  });
  const current = state.entities.find((option) => option.entityId === currentEntity);
  return html`
    <section class="group fixture-group">
      <div class="group-title">
        ${t("fp_editor.device")}
        ${tip(kind === "door" ? t("fp_editor.door_device_tip") : t("fp_editor.window_device_tip"))}
      </div>
      ${currentEntity
        ? renderBoundCard(currentEntity, current, state.areaNames, () => handlers.onBindFixtureEntity(kind, selection.id, ""), state.language)
        : nothing}
      ${renderEntityPicker(
        { current: currentEntity, ranked, entities: state.entities, filter, areaNames: state.areaNames, language: state.language },
        {
          onBind: (entityId) => handlers.onBindFixtureEntity(kind, selection.id, entityId),
          onFilter: (patch) => handlers.onEntityFilter(entityFilterKey(selection.floorId, kind, selection.id), patch)
        }
      )}
    </section>
  `;
}

function doorKindOptions(language?: string): Array<{ value: string; label: string }> {
  return [
    { value: "single", label: tr(language, "fp_editor.door_single") },
    { value: "double", label: tr(language, "fp_editor.door_double") },
    { value: "sliding", label: tr(language, "fp_editor.door_sliding") },
    { value: "opening", label: tr(language, "fp_editor.door_opening") }
  ];
}

function windowKindOptions(language?: string): Array<{ value: string; label: string }> {
  return [
    { value: "fixed", label: tr(language, "fp_editor.win_fixed") },
    { value: "sliding", label: tr(language, "fp_editor.win_sliding") },
    { value: "casement", label: tr(language, "fp_editor.win_casement") },
    { value: "opening", label: tr(language, "fp_editor.win_opening") }
  ];
}

function renderRoomGroup(state: SideState, handlers: SideHandlers): TemplateResult {
  const t = (key: TranslationKey, values?: Record<string, string | number>) => tr(state.language, key, values);
  const selection = state.selection;
  const selectedRoom =
    selection?.kind === "room" ? state.floorRooms.find((room) => room.id === selection.id) : null;
  if (!selectedRoom) return html`${nothing}`;
  const roomName = selectedRoom.name || t("fp_editor.this_room");
  return html`
    <div class="group">
      <div class="group-title">
        ${t("fp_editor.ctx_room")}
        ${tip(selectedRoom.outdoor ? t("fp_editor.room_outdoor_tip") : t("fp_editor.room_area_tip"))}
      </div>
      <label class="field-label">${t("fp_editor.name")}
        <input
          class="room-name"
          .value=${selectedRoom.name || ""}
          placeholder=${t("fp_editor.room_name_placeholder")}
          @change=${(event: Event) =>
            handlers.onRenameRoom(selectedRoom.id, (event.target as HTMLInputElement).value)}
        />
      </label>
      <label class="field-label">${t("fp_editor.area")}
        <select @change=${(event: Event) =>
          handlers.onAssignArea(selectedRoom.id, (event.target as HTMLSelectElement).value)}>
          <option value="">${t("fp_editor.no_area_option")}</option>
          ${state.areas.map(
            (area) => html`<option value=${area.id} ?selected=${selectedRoom.area === area.id}>${area.name}</option>`
          )}
        </select>
      </label>
      ${selectedRoom.area
        ? nothing
        : html`<button class="wide subtle" @click=${() => handlers.onCreateArea(selectedRoom.id)}>
            <ha-icon icon="mdi:plus-box-outline"></ha-icon>${t("fp_editor.create_and_link_area", { name: roomName })}
          </button>`}
      <label class="checkbox"
        ><input
          type="checkbox"
          .checked=${selectedRoom.outdoor === true}
          @change=${(event: Event) =>
            handlers.onSetRoomOutdoor(selectedRoom.id, (event.target as HTMLInputElement).checked)}
        />${t("fp_editor.outdoor_checkbox")}</label
      >
      <div class="actions-row">
        <span class="grow"></span>
        <button class="danger" @click=${() => handlers.onDeleteSelection()}>
          <ha-icon icon="mdi:trash-can-outline"></ha-icon>${t("fp_editor.ctx_delete_room")}
        </button>
      </div>
    </div>
  `;
}

function renderRoomAppearance(state: SideState, handlers: SideHandlers): TemplateResult {
  const t = (key: TranslationKey) => tr(state.language, key);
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
        ${t("fp_editor.floor_wall")}
        ${tip(t("fp_editor.floor_wall_tip"))}
      </div>
      ${choiceField(t("fp_editor.floor_material"), floorMaterial, floorMaterialOptions(state.language), (value) => setFloor({ material: value }), undefined, state.language)}
      ${colorField(t("fp_editor.floor_color"), floor.color, DEFAULT_FLOOR_COLORS[floorMaterial], (color) => setFloor({ color }), state.language)}
      ${room.outdoor
        ? nothing
        : html`
            ${choiceField(t("fp_editor.wall_material"), wallMaterial, wallMaterialOptions(state.language), (value) => setWall({ material: value }), undefined, state.language)}
            ${colorField(t("fp_editor.wall_color"), wall.color, DEFAULT_WALL_COLORS[wallMaterial], (color) => setWall({ color }), state.language)}
          `}
      ${customized
        ? html`<button class="subtle wide" @click=${() => handlers.onApplyRoomStyleToAll(room.id)}>
            <ha-icon icon="mdi:check-all"></ha-icon>${t("fp_editor.apply_all_rooms")}
          </button>`
        : nothing}
    </section>
  `;
}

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
        filter,
        language: state.language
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
      (style) => handlers.onSetFurnitureStyle(selection.id, style),
      state.language
    )}
  `;
}

/** 标注字号与显示档位：全局视觉调参，收进「显示」弹层。随文档保存，仪表盘同步生效。 */
function renderLabelSheet(state: SideState, handlers: SideHandlers): TemplateResult {
  const t = (key: TranslationKey) => tr(state.language, key);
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
        <span>${t("fp_editor.label_content")}</span>
        <select @change=${(event: Event) => handlers.onLabelMode((event.target as HTMLSelectElement).value)}>
          <option value="full" ?selected=${mode === "full"}>${t("fp_editor.label_mode_full")}</option>
          <option value="name" ?selected=${mode === "name"}>${t("fp_editor.label_mode_name")}</option>
          <option value="hidden" ?selected=${mode === "hidden"}>${t("fp_editor.label_mode_hidden")}</option>
        </select>
      </label>
      ${category("room", t("fp_editor.label_cat_room"))}
      ${category("fixture", t("fp_editor.label_cat_fixture"))}
      ${category("furniture", t("fp_editor.label_cat_furniture"))}
      <p class="sheet-note">
        ${t("fp_editor.label_note_1")}
        ${t("fp_editor.label_note_2")}
      </p>
      <label class="select-row ceiling-row">
        <span>${t("fp_editor.ceiling_height")}</span>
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
        <span class="unit">${t("fp_editor.unit_m")}</span>
      </label>
      <p class="sheet-note">${t("fp_editor.ceiling_note")}</p>
      <label class="select-row ceiling-row">
        <span>${t("fp_editor.wall_thickness")}</span>
        <input
          class="ceiling-height wall-thickness"
          type="number"
          min="0.05"
          max="0.4"
          step="0.01"
          .value=${String(state.doc.wallThickness ?? WALL_THICKNESS_M)}
          @change=${(event: Event) => handlers.onSetWallThickness(Number((event.target as HTMLInputElement).value))}
        />
        <span class="unit">${t("fp_editor.unit_m")}</span>
      </label>
      <p class="sheet-note">${t("fp_editor.wall_thickness_note")}</p>
    </div>
  `;
}

/** 引导进度（顶栏细条用）：返回当前步骤序号与完成数。 */
export function guideProgress(state: SideState): { current: number; done: number; total: number; label: string } {
  const t = (key: TranslationKey) => tr(state.language, key);
  const hasRooms = state.floorRooms.length > 0;
  const hasFurniture = (state.doc.floors.find((floor) => floor.id === state.activeFloorId)?.furniture ?? []).length > 0;
  const hasArea = hasAnyAreaAssignment(state.doc);
  const steps: Array<{ label: string; done: boolean }> = [
    { label: t("fp_editor.step_upload"), done: state.image !== null || hasRooms },
    { label: t("fp_editor.step_draw"), done: hasRooms },
    { label: t("fp_editor.step_furnish"), done: hasFurniture },
    { label: t("fp_editor.step_area"), done: hasArea },
    { label: t("fp_editor.step_save"), done: !state.dirty && hasArea }
  ];
  const done = steps.filter((step) => step.done).length;
  const current = Math.min(steps.findIndex((step) => !step.done), steps.length - 1);
  return { current: current < 0 ? steps.length - 1 : current, done, total: steps.length, label: steps[current < 0 ? steps.length - 1 : current].label };
}

function renderNextStep(state: SideState, handlers: SideHandlers): TemplateResult {
  const t = (key: TranslationKey) => tr(state.language, key);
  const hasRooms = state.floorRooms.length > 0;
  const hasFixtures = state.doc.floors.some(
    (floor) => (floor.doors?.length ?? 0) + (floor.windows?.length ?? 0) + (floor.furniture?.length ?? 0) > 0
  );
  const hasArea = hasAnyAreaAssignment(state.doc);
  const steps = [
    {
      done: hasRooms,
      label: t("fp_editor.next_draw_label"),
      hint: t("fp_editor.next_draw_hint"),
      onClick: () => handlers.onGuideTool("room")
    },
    {
      done: hasFixtures,
      label: t("fp_editor.next_furnish_label"),
      hint: t("fp_editor.next_furnish_hint"),
      onClick: () => handlers.onGuideTool("furniture")
    },
    {
      done: hasArea,
      label: t("fp_editor.next_area_label"),
      hint: t("fp_editor.next_area_hint"),
      onClick: () => handlers.onGuidePickRoom()
    },
    {
      done: !state.dirty && hasArea,
      label: t("fp_editor.next_save_label"),
      hint: t("fp_editor.next_save_hint"),
      onClick: () => handlers.onSave()
    }
  ];
  const next = steps.find((step) => !step.done);
  if (!next) return html`${nothing}`;
  return html`
    <button class="next-step" @click=${next.onClick}>
      <span class="next-step-tag">${t("fp_editor.next_step_tag")}</span>
      <strong>${next.label}</strong>
      <span class="next-step-hint">${next.hint}</span>
    </button>
  `;
}

function renderEmptyState(state: SideState): TemplateResult {
  const t = (key: TranslationKey, values?: Record<string, string | number>) => tr(state.language, key, values);
  const floor = state.doc.floors.find((candidate) => candidate.id === state.activeFloorId);
  const counts = {
    rooms: floor?.rooms.length ?? 0,
    fixtures: (floor?.doors?.length ?? 0) + (floor?.windows?.length ?? 0),
    furniture: floor?.furniture?.length ?? 0
  };
  return html`
    <div class="side-empty">
      <ha-icon icon="mdi:cursor-default-click-outline"></ha-icon>
      <p class="empty-title">${counts.rooms === 0 ? t("fp_editor.empty_no_rooms") : t("fp_editor.empty_pick_title")}</p>
      <p class="empty-desc">
        ${counts.rooms === 0 ? t("fp_editor.empty_no_rooms_desc") : t("fp_editor.empty_pick_desc")}
      </p>
      ${counts.rooms > 0
        ? html`<div class="empty-stats">
            <span>${t("fp_editor.stat_rooms", { count: counts.rooms })}</span>
            <span>${t("fp_editor.stat_fixtures", { count: counts.fixtures })}</span>
            <span>${t("fp_editor.stat_furniture", { count: counts.furniture })}</span>
          </div>`
        : nothing}
    </div>
  `;
}

function renderSheet(state: SideState, handlers: SideHandlers): TemplateResult {
  if (!state.sheet) return html`${nothing}`;
  const t = (key: TranslationKey) => tr(state.language, key);
  const tabs: Array<{ key: SheetTab; label: string; icon: string }> = [
    { key: "base", label: t("fp_editor.sheet_base"), icon: "mdi:image-outline" },
    { key: "labels", label: t("fp_editor.sheet_labels"), icon: "mdi:format-size" },
    { key: "data", label: t("fp_editor.sheet_data"), icon: "mdi:database-outline" }
  ];
  return html`
    <div class="sheet" role="dialog" aria-label=${t("fp_editor.sheet_dialog_aria")}>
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
        <button class="icon-btn" title=${t("fp_editor.close_esc")} @click=${() => handlers.onCloseSheet()}>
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
  const t = (key: TranslationKey) => tr(state.language, key);
  const selection = state.selection;
  const multiSelected = state.multiSelection.length >= 2;
  const nothingSelected = !multiSelected && !selection;
  return html`
    <div class="side">
      <div class="side-head">
        ${renderFloorRow(state, handlers)}
        <div class="side-tools">
          <button class=${`icon-btn ${state.sheet === "base" ? "active" : ""}`} title=${t("fp_editor.sheet_base_title")}
            @click=${() => handlers.onSheet(state.sheet === "base" ? null : "base")}>
            <ha-icon icon="mdi:image-outline"></ha-icon>
          </button>
          <button class=${`icon-btn ${state.sheet === "labels" ? "active" : ""}`} title=${t("fp_editor.sheet_labels_title")}
            @click=${() => handlers.onSheet(state.sheet === "labels" ? null : "labels")}>
            <ha-icon icon="mdi:format-size"></ha-icon>
          </button>
          <button class=${`icon-btn ${state.sheet === "data" ? "active" : ""}`} title=${t("fp_editor.sheet_data_title")}
            @click=${() => handlers.onSheet(state.sheet === "data" ? null : "data")}>
            <ha-icon icon="mdi:database-outline"></ha-icon>
          </button>
        </div>
      </div>

      <div class="side-body">
        ${multiSelected
          ? renderMultiSelection(state, handlers)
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
      ${state.saveBlocked
        ? html`<div class="message warn" role="status">${state.saveBlocked}</div>`
        : nothing}

      <div class="side-foot">
        ${state.dirty ? html`<span class="dirty-dot" title=${t("fp_editor.dirty_title")}>${t("fp_editor.dirty_dot")}</span>` : nothing}
        <button class="primary grow" title=${t("fp_editor.save_btn_title")}
          @click=${() => handlers.onSave()}>
          <ha-icon icon="mdi:content-save-outline"></ha-icon>${t("fp_editor.save_btn")}
        </button>
      </div>

      ${renderSheet(state, handlers)}
    </div>
  `;
}