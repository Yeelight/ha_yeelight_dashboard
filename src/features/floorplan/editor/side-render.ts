// 编辑器右侧面板：底图与校准、导入导出、楼层管理、选中项属性、状态提示。
// 纯模板；所有写操作都通过回调和文档操作函数走，不在渲染期改状态。
import { html, nothing, type TemplateResult } from "lit";
import { renderFixtureGroup } from "./fixture-group";

import { FloorplanDocument, FloorplanPoint } from "../../../domain/floorplan/types";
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
          ? html`<button class="danger" @click=${() => handlers.onDeleteFloor()}>删楼层</button>`
          : nothing}
      </div>
    </div>
  `;
}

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
              <input .value=${selectedRoom.name || ""} @change=${(event: Event) =>
                handlers.onRenameRoom(selectedRoom.id, (event.target as HTMLInputElement).value)} />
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
    ${selection && selection.kind !== "room"
      ? html`<div class="group">
          <button class="danger" @click=${() => handlers.onDeleteSelection()}>删除选中项</button>
        </div>`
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
    { furniture, entities: state.entities, roomAreaId: state.roomAreaId, areaNames: state.areaNames },
    {
      onBindEntity: handlers.onBindEntity,
      onPickLightKind: handlers.onPickLightKind,
      onDelete: handlers.onDeleteSelection
    }
  );
}

/** 户型图标注（房名/面积/灯数）的字号与显示档位；随文档保存，仪表盘同步生效。 */
function renderLabelSettings(state: SideState, handlers: SideHandlers): TemplateResult {
  const scale = state.doc.labelScale ?? 1;
  const mode = state.doc.labelMode ?? "full";
  return html`
    <div class="group">
      <div class="group-title">标注显示</div>
      <label>字号 ${Math.round(scale * 100)}%
        <input type="range" min="0.4" max="2" step="0.05" .value=${String(scale)}
          @input=${(event: Event) => handlers.onLabelScale(Number((event.target as HTMLInputElement).value))} />
      </label>
      <label>标注内容
        <select @change=${(event: Event) => handlers.onLabelMode((event.target as HTMLSelectElement).value)}>
          <option value="full" ?selected=${mode === "full"}>房间名 + 面积 + 灯数</option>
          <option value="name" ?selected=${mode === "name"}>仅房间名</option>
          <option value="hidden" ?selected=${mode === "hidden"}>隐藏标注</option>
        </select>
      </label>
      <p class="hint">小房间文字挡住房间时，把字号调小或切到「仅房间名」。设置随户型文档保存，仪表盘上的户型图同步生效。</p>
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
  const current = steps.findIndex((step) => !step.done);
  return html`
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
  `;
}

export function renderSidePanel(state: SideState, handlers: SideHandlers): TemplateResult {
  return html`
    <div class="side">
      ${renderFlowGuide(state, handlers)}
      ${renderBaseMap(state, handlers)} ${renderJsonGroup(state, handlers)} ${renderFloorGroup(state, handlers)}
      ${renderLabelSettings(state, handlers)}
      ${renderRoomGroup(state, handlers)}
      ${renderSelectedFixture(state, handlers)}
      ${state.message ? html`<div class="message">${state.message}</div>` : nothing}
      ${state.busy ? html`<div class="message busy">${state.busy}</div>` : nothing}
    </div>
  `;
}
