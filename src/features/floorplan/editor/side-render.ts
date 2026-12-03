// 编辑器右侧面板：底图与校准、导入导出、楼层管理、选中项属性、状态提示。
// 纯模板；所有写操作都通过回调和文档操作函数走，不在渲染期改状态。
import { html, nothing, type TemplateResult } from "lit";
import { renderFixtureGroup } from "./fixture-group";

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
};

export type SideHandlers = {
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

function renderBaseMap(state: SideState, handlers: SideHandlers): TemplateResult {
  return html`
    <div class="group">
      <div class="group-title">底图</div>
      <label class="file-label">上传户型图图片
        <input type="file" accept="image/*" @change=${(event: Event) => handlers.onImageChosen(event)} />
      </label>
      <label class="file-label ai${state.analyzeReady ? "" : " dimmed"}">AI 识别
        <input type="file" accept="image/*" @change=${(event: Event) => handlers.onAnalyzeChosen(event)} />
      </label>
      <details class="ai-settings">
        <summary>AI 识别设置</summary>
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

function renderJsonGroup(state: SideState, handlers: SideHandlers): TemplateResult {
  const unassigned = findRoomsWithoutArea(state.doc);
  const blocked = unassigned.length > 0 && !hasAnyAreaAssignment(state.doc);
  return html`
    <div class="group">
      <div class="group-title">保存 / 导出</div>
      <div class="row">
        <button class="primary" @click=${() => handlers.onSave()} title="写入 HA 的 www/floorplan.json，仪表盘户型图立即生效">保存到仪表盘</button>
        <button @click=${() => handlers.onExportJson()} title="下载 floorplan.json 文件备份">导出 JSON</button>
      </div>
      <button class="primary wide" @click=${() => handlers.onAutoMatch()} title="按房间与名称给未绑定的设备自动建议实体">一键匹配设备</button>
      <details class="import-json">
        <summary>从 JSON 文件导入</summary>
        <label class="file-label">选择 floorplan.json
          <input type="file" accept="application/json,.json" @change=${(event: Event) => handlers.onJsonChosen(event)} />
        </label>
      </details>
      ${unassigned.length > 0
        ? html`<p class="warn">
            ${blocked
              ? "还没有房间关联区域，导出会得到一张全零的户型图。"
              : `${unassigned.map((room) => room.roomName).join("、")} 没关联区域，这些房间的灯光统计会是 0。`}
          </p>`
        : nothing}
      <p class="save-hint">「保存到仪表盘」直接写入 HA 的 www/floorplan.json，户型图立即生效；
        「导出 JSON」只用于备份或迁移到别的设备。</p>
    </div>
  `;
}

function activeFloorName(state: SideState): string {
  const floor = state.doc.floors.find((candidate) => candidate.id === state.activeFloorId);
  return floor?.name ?? floor?.id ?? "当前楼层";
}

function renderFloorGroup(state: SideState, handlers: SideHandlers): TemplateResult {
  return html`
    <div class="group">
      <div class="group-title">楼层</div>
      <div class="floor-tabs">
        ${state.doc.floors.map(
          (floor) => html`<button
            class=${floor.id === state.activeFloorId ? "active" : ""}
            @click=${() => handlers.onPickFloor(floor.id)}
            title=${floor.id}
          >
            ${floor.name ?? floor.id}
          </button>`
        )}
        <button @click=${() => handlers.onAddFloor()}>+ 楼层</button>
        ${state.doc.floors.length > 0
          ? state.confirmingDeleteFloor
            ? html`<button
                  class="danger"
                  @click=${() => handlers.onDeleteFloor()}
                  title="删除当前楼层及其所有房间、门窗与家具（可用 Ctrl/Cmd+Z 撤销）"
                >
                  确认删除「${activeFloorName(state)}」
                </button>
                <button @click=${() => handlers.onCancelDeleteFloor()}>取消</button>`
            : html`<button
                class="danger"
                @click=${() => handlers.onDeleteFloor()}
                title="删除当前楼层（需要二次确认，可用 Ctrl/Cmd+Z 撤销）"
              >
                删楼层
              </button>`
          : nothing}
      </div>
    </div>
  `;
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
  const detail = [rooms > 0 ? `${rooms} 个房间` : "", fixtures > 0 ? `${fixtures} 个门窗/家具` : ""]
    .filter(Boolean)
    .join(" + ");
  return html`
    <div class="group">
      <div class="group-title">已选中 ${picked.length} 项</div>
      <div class="hint">${detail}。拖动任意一项会一起移动，对齐参考线按第一间房算。</div>
      <button
        class="wide"
        ?disabled=${rooms === 0}
        title=${rooms === 0 ? "复制只对房间生效：门窗和家具请单独复制" : "每间房复制一份并错开半米"}
        @click=${() => handlers.onDuplicateSelection()}
      >
        复制所选房间
      </button>
      <button class="danger wide" @click=${() => handlers.onDeleteMultiSelection()}>删除这 ${picked.length} 项</button>
      <div class="hint">按 Esc 取消选择。</div>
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
  return html`
    <div class="group">
      <div class="group-title">${isDoor ? "门" : "窗"}属性</div>
      <label>名称
        <input
          .value=${item.name ?? ""}
          placeholder=${isDoor ? "例如：入户门" : "例如：客厅落地窗"}
          @change=${(event: Event) => patch({ name: (event.target as HTMLInputElement).value })}
        />
      </label>
      <div class="row">
        <label>宽度 ${(item.width ?? 0).toFixed(2)} m
          <input type="range" min=${isDoor ? 0.4 : 0.3} max=${isDoor ? 3 : 6} step="0.05"
            .value=${String(item.width)}
            @input=${(event: Event) => patch({ width: Number((event.target as HTMLInputElement).value) })} />
        </label>
      </div>
      ${isDoor
        ? html`
            <label>门型
              <select
                .value=${door?.kind ?? "single"}
                @change=${(event: Event) => patch({ kind: (event.target as HTMLSelectElement).value })}
              >
                ${DOOR_KIND_OPTIONS.map(
                  (option) => html`<option value=${option.value} ?selected=${(door?.kind ?? "single") === option.value}>${option.label}</option>`
                )}
              </select>
            </label>
            <label>铰链位置
              <select
                .value=${door?.hinge ?? "start"}
                @change=${(event: Event) => patch({ hinge: (event.target as HTMLSelectElement).value })}
              >
                <option value="start" ?selected=${(door?.hinge ?? "start") === "start"}>左侧（沿墙起点）</option>
                <option value="end" ?selected=${door?.hinge === "end"}>右侧（沿墙终点）</option>
              </select>
            </label>
            <label>开启方向
              <select
                .value=${door?.swing ?? "in"}
                @change=${(event: Event) => patch({ swing: (event.target as HTMLSelectElement).value })}
              >
                <option value="in" ?selected=${(door?.swing ?? "in") === "in"}>向内开</option>
                <option value="out" ?selected=${door?.swing === "out"}>向外开</option>
              </select>
            </label>
            <label>门高 ${(door?.height ?? 2.1).toFixed(2)} m
              <input type="range" min="1.6" max="3" step="0.05" .value=${String(door?.height ?? 2.1)}
                @input=${(event: Event) => patch({ height: Number((event.target as HTMLInputElement).value) })} />
            </label>
          `
        : html`
            <label>窗型
              <select
                .value=${win?.kind ?? "fixed"}
                @change=${(event: Event) => patch({ kind: (event.target as HTMLSelectElement).value })}
              >
                ${WINDOW_KIND_OPTIONS.map(
                  (option) => html`<option value=${option.value} ?selected=${(win?.kind ?? "fixed") === option.value}>${option.label}</option>`
                )}
              </select>
            </label>
            <label>窗高 ${(win?.height ?? 1.4).toFixed(2)} m
              <input type="range" min="0.3" max="3" step="0.05" .value=${String(win?.height ?? 1.4)}
                @input=${(event: Event) => patch({ height: Number((event.target as HTMLInputElement).value) })} />
            </label>
            <label>窗台高 ${(win?.sill ?? 0.9).toFixed(2)} m
              <input type="range" min="0" max="2.2" step="0.05" .value=${String(win?.sill ?? 0.9)}
                @input=${(event: Event) => patch({ sill: Number((event.target as HTMLInputElement).value) })} />
            </label>
          `}
      <label>标注字号 ${Math.round(labelScale * 100)}%
        <input type="range" min="0.5" max="2.5" step="0.05" .value=${String(labelScale)}
          @input=${(event: Event) => patch({ labelScale: Number((event.target as HTMLInputElement).value) })} />
      </label>
      <button class="danger" @click=${() => handlers.onDeleteSelection()}>删除${isDoor ? "门" : "窗"}</button>
      <p class="hint">门窗贴在墙上：拖动会沿墙滑动，拖离墙超过半米保持原位。</p>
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
  return html`
    ${selectedRoom
      ? html`
          <div class="group">
            <div class="group-title">房间属性</div>
            <label>名称
              <input
                class="room-name"
                .value=${selectedRoom.name || ""}
                placeholder="例如：客厅"
                @change=${(event: Event) =>
                  handlers.onRenameRoom(selectedRoom.id, (event.target as HTMLInputElement).value)}
              />
            </label>
            <label>关联区域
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
              : html`<button class="wide" @click=${() => handlers.onCreateArea(selectedRoom.id)}>
                  在 HA 里创建「${selectedRoom.name || "这个房间"}」区域并关联
                </button>`}
            <label class="checkbox"
              ><input
                type="checkbox"
                .checked=${selectedRoom.outdoor === true}
                @change=${(event: Event) =>
                  handlers.onSetRoomOutdoor(selectedRoom.id, (event.target as HTMLInputElement).checked)}
              />户外区域（阳台 / 露台 / 花园 / 车库）</label
            >
            <p class="hint">
              ${selectedRoom.outdoor
                ? "户外区域在立体图里画成栏杆，不强制关联 HA 区域。"
                : "关联区域后，仪表盘户型图才会统计该房间的灯具状态。"}
            </p>
            <button class="danger" @click=${() => handlers.onDeleteSelection()}>删除房间</button>
          </div>
        `
      : nothing}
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

/** 户型图标注（房名/面积/灯数）的字号与显示档位；随文档保存，仪表盘同步生效。 */
function renderLabelSettings(state: SideState, handlers: SideHandlers): TemplateResult {
  const mode = state.doc.labelMode ?? "full";
  const category = (kind: "room" | "furniture" | "fixture", label: string) => {
    const value = state.labelScales[kind];
    return html`<label>${label} ${Math.round(value * 100)}%
      <input type="range" min="0.4" max="3" step="0.05" .value=${String(value)}
        @input=${(event: Event) => handlers.onCategoryLabel(kind, Number((event.target as HTMLInputElement).value))} />
    </label>`;
  };
  return html`
    <div class="group">
      <div class="group-title">标注显示</div>
      ${category("room", "房间名")} ${category("fixture", "门窗")} ${category("furniture", "家具")}
      <p class="hint">这三档是"这类东西默认多大"；选中单个房间/门窗/家具时，右侧面板里还能单独再调它的字号（单件优先于分类）。</p>
      <label>标注内容
        <select @change=${(event: Event) => handlers.onLabelMode((event.target as HTMLSelectElement).value)}>
          <option value="full" ?selected=${mode === "full"}>房间名 + 面积 + 灯数</option>
          <option value="name" ?selected=${mode === "name"}>仅房间名</option>
          <option value="hidden" ?selected=${mode === "hidden"}>隐藏标注</option>
        </select>
      </label>
      <p class="hint">房间名挡住房间时把字号调小或切到「仅房间名」。设置随户型文档保存，仪表盘上的户型图同步生效。</p>
    </div>
  `;
}

/**
 * 新手引导：五步清单，每一步都能点——点哪步就切到对应工具/选中对应对象，
 * done 的画勾划线。放在侧栏最上面，用户一眼知道"现在在第几步、下一步点哪"。
 */
function renderFlowGuide(state: SideState, handlers: SideHandlers): TemplateResult {
  const hasRooms = state.floorRooms.length > 0;
  const hasFurniture = (state.doc.floors.find((floor) => floor.id === state.activeFloorId)?.furniture ?? []).length > 0;
  const hasArea = hasAnyAreaAssignment(state.doc);
  // 第④步的目标：第一个还没关联区域的房间
  const unassigned = findRoomsWithoutArea(state.doc);
  const steps: Array<{ key: string; label: string; done: boolean; onClick: () => void; hint: string }> = [
    {
      key: "base",
      label: state.analyzeReady ? "AI 识别户型图" : "上传底图",
      done: state.image !== null || hasRooms,
      onClick: () => handlers.onGuidePickBase(),
      hint: state.analyzeReady ? "点这里选一张户型图，AI 直接识别出房间" : "点这里上传底图做参考"
    },
    {
      key: "rooms",
      label: "画房间",
      done: hasRooms,
      onClick: () => handlers.onGuideTool("room"),
      hint: "沿底图逐点点边，点回起点闭合"
    },
    {
      key: "fixtures",
      label: "放门窗与家具",
      done: hasFurniture,
      onClick: () => handlers.onGuideTool("furniture"),
      hint: "顶栏切到「门」「窗」「家具」后在图上点位置"
    },
    {
      key: "areas",
      label: "房间关联 HA 区域",
      done: hasArea,
      onClick: () => handlers.onGuidePickRoom(),
      hint: unassigned.length > 0 ? `${unassigned.length} 个房间还没关联` : "已全部关联"
    },
    {
      key: "save",
      label: "保存到仪表盘",
      done: false,
      onClick: () => handlers.onSave(),
      hint: hasArea ? "一键写入，仪表盘户型图立即生效" : "先完成第 ④ 步，否则保存会被拦下"
    }
  ];
  const doneCount = steps.filter((step) => step.done).length;
  const current = steps.findIndex((step) => !step.done);
  if (current < 0) return html`${nothing}`;
  // 折叠在侧栏底部，而不是常驻头部：右侧是操作区，向导只在没走完时提示，
  // 顶栏有进度条（见 panel 的 guideProgress），这里默认收起，需要时展开。
  return html`
    <details class="flow-guide-box">
      <summary>
        <span class="guide-progress-text">引导 · 第 ${current + 1} / ${steps.length} 步</span>
        <span class="guide-bar"><span style=${`width:${Math.round((doneCount / steps.length) * 100)}%`}></span></span>
        <span class="guide-now">${steps[current].label}</span>
      </summary>
      <ol class="flow-guide">
        ${steps.map((step, index) =>
          html`<li class=${`${step.done ? "done" : ""}${index === current ? " current" : ""}`}>
            <button class="guide-step" @click=${step.onClick}>
              <span class="guide-index">${index + 1}</span>
              <span class="guide-text">
                <span class="guide-label">${step.label}</span>
                ${index === current ? html`<span class="guide-hint">${step.hint}</span>` : nothing}
              </span>
              ${step.done ? html`<span class="guide-check">✓</span>` : nothing}
            </button>
          </li>`
        )}
      </ol>
    </details>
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

export function renderSidePanel(state: SideState, handlers: SideHandlers): TemplateResult {
  return html`
    <div class="side">
      ${renderBaseMap(state, handlers)} ${renderJsonGroup(state, handlers)} ${renderFloorGroup(state, handlers)}
      ${renderMultiSelection(state, handlers)}
      ${renderRoomGroup(state, handlers)}
      ${renderSelectedWallFixture(state, handlers)}
      ${renderSelectedFixture(state, handlers)}
      ${renderLabelSettings(state, handlers)}
      ${renderFlowGuide(state, handlers)}
      ${state.message ? html`<div class="message">${state.message}</div>` : nothing}
      ${state.busy ? html`<div class="message busy">${state.busy}</div>` : nothing}
    </div>
  `;
}
