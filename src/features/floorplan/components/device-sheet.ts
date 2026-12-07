/**
 * 选中浮层：点户型图上的设备 / 房间就地弹出，贴着被点的那个物件。
 *
 * 三种内容共用同一个外壳（.fp-pop）：设备快捷操作（开关 / 调光 / 调温 / 调窗帘）、
 * 房间设备清单、一句提示（去绑定 / 去关联）。摆在哪里由宿主按 placePopover 算好写在 CSS 变量上，
 * 这里不关心位置。
 *
 * 渲染只负责"把描述画出来"，不发请求、不存状态：
 * 拖动中的数值草稿与报错都放在宿主卡（geometry-card）里，这里通过 handlers 往回传。
 * 这样浮层自己不需要成为 LitElement，也就不会多出 hass 属性同步、生命周期这一摊事。
 */
import { html, nothing, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { ref, type Ref } from "lit/directives/ref.js";

import { callEntityService } from "../../../domain/actions";
import type { ControlAction, ControlDescriptor, ServiceCallSpec } from "../../../domain/floorplan/controls";
import { localCallValue } from "../../../domain/floorplan/fixture-state";
import { localize, stateText, type TranslationKey } from "../../../shared/i18n/index";
import type { HomeAssistant } from "../../../types";

export type DeviceSheetHandlers = {
  /** 关掉浮层 */
  onClose: () => void;
  /** 从房间清单点进来时：返回那间房的清单 */
  onBack?: () => void;
  /** 打开 HA 原生详情（浮层里没有的设置都在那儿） */
  onMoreInfo: () => void;
  /** 实体已失效时给一个"去绑定"入口 */
  onRelink: () => void;
  /** 发一次服务调用；失败由宿主写进 error */
  onCall: (spec: ServiceCallSpec) => void;
  /** 拖动滑杆时的草稿值（松手才真的发请求） */
  onDraft: (controlId: string, value: number) => void;
};

export type DeviceSheetState = {
  entityId: string;
  name: string;
  /** 状态行：已本地化的状态文本 + 单位 */
  status: string;
  controls: ControlDescriptor[];
  /** 拖动中的草稿：controlId → 数值 */
  drafts: Record<string, number>;
  error: string | null;
  /** 非空 = 这台设备是从某间房的清单点进来的：标题前给一个返回按钮 */
  back: { label: string } | null;
  /** 控件下面的一句说明（比如门窗的开合度只是图上的预览，不发给设备） */
  note?: string;
  /** 宿主把焦点移进浮层用（Esc 关闭、读屏念标题都靠它） */
  sheetRef?: Ref<HTMLElement>;
};

export type RoomPopoverRow = {
  entityId: string;
  name: string;
  /** 已本地化的状态文本（带单位 / 亮度），不可用时为空 */
  status: string;
  available: boolean;
  on: boolean;
  /** 能一键开关的域（灯 / 开关 / 风扇…）：状态圆本身就是开关 */
  toggleable: boolean;
  icon: string;
  /** 实体域：状态圆的亮色取主题里对应域的状态色 */
  domain: string;
};

export type RoomPopoverState = {
  name: string;
  /** 标题下的一行摘要：「3 个设备 · 2 盏灯亮着」 */
  summary: string;
  rows: RoomPopoverRow[];
  /** 有亮着的灯才给「全部关闭」 */
  canTurnOffLights: boolean;
  sheetRef?: Ref<HTMLElement>;
};

export type RoomPopoverHandlers = {
  onClose: () => void;
  /** 点某一行：进入这台设备的快捷操作 */
  onRow: (entityId: string) => void;
  /** 点行首的状态圆：直接开关 */
  onToggle: (entityId: string) => void;
  onAllOff: () => void;
  onOpenArea: () => void;
};

export type NoticePopoverState = {
  text: string;
  action: { label: string; run: () => void } | null;
  sheetRef?: Ref<HTMLElement>;
};

export type NoticePopoverHandlers = { onClose: () => void };

const controlKey = (id: string): TranslationKey => `control.${id}` as TranslationKey;

function labelOf(hass: HomeAssistant | undefined, id: string): string {
  return localize(hass, controlKey(id));
}

const closeIcon = html`<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
  <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"></path>
</svg>`;

/**
 * 三个浮层共用的外壳：对话框语义、Esc 关闭、焦点移交、手势不漏给底下的画布。
 * 摆放位置由宿主写在 CSS 变量上（--fp-left / --fp-top），这里不出 style。
 * Lit 的模板只能嵌套完整的模板结果（"只返回开标签"拼不出一个带子节点的元素），
 * 所以内容交进来、由这里包出整个元素。
 */
function popoverShell(
  extraClass: string,
  label: string,
  sheetRef: Ref<HTMLElement> | undefined,
  onClose: () => void,
  content: TemplateResult
): TemplateResult {
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") return;
    // 不再冒泡：HA 自己也监听 Esc（关侧栏），关个浮层不该把侧栏一起收起
    event.stopPropagation();
    onClose();
  };
  // 浮层里的按下与滚轮不该变成"拖户型 / 缩放户型"
  const swallow = (event: Event): void => event.stopPropagation();
  return html`<div
    class="fp-pop ${extraClass}"
    role="dialog"
    aria-label=${label}
    tabindex="-1"
    ${sheetRef ? ref(sheetRef) : nothing}
    @keydown=${onKeyDown}
    @pointerdown=${swallow}
    @wheel=${swallow}
  >
    ${content}
  </div>`;
}

const chevronIcon = html`<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
  <path d="M6 3.5l4.5 4.5L6 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none"></path>
</svg>`;

const backIcon = html`<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
  <path d="M10 3.5L5.5 8l4.5 4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none"></path>
</svg>`;

export function renderDeviceSheet(
  hass: HomeAssistant | undefined,
  state: DeviceSheetState,
  handlers: DeviceSheetHandlers
): TemplateResult {
  const closeLabel = localize(hass, "floorplan.close" as TranslationKey);
  return popoverShell("fp-pop-device", state.name, state.sheetRef, handlers.onClose, html`
    <div class="fp-pop-head">
      ${state.back
        ? html`<button
            class="fp-iconbtn fp-pop-back"
            aria-label=${state.back.label}
            title=${state.back.label}
            @click=${() => handlers.onBack?.()}
          >
            ${backIcon}
          </button>`
        : nothing}
      <div class="fp-pop-titles">
        <div class="fp-pop-title" title=${state.name}>${state.name}</div>
        <div class="fp-pop-state">${state.status}</div>
      </div>
      <button class="fp-iconbtn" aria-label=${closeLabel} title=${closeLabel} @click=${() => handlers.onClose()}>
        ${closeIcon}
      </button>
    </div>

    <div class="fp-pop-body">
      ${state.controls.length === 0
        ? html`<div class="fp-pop-note">
            <ha-icon icon="mdi:link-off"></ha-icon>
            <span>${localize(hass, "control.unavailable" as TranslationKey)}</span>
          </div>`
        : state.controls.map((control) => renderControl(hass, control, state, handlers))}

      ${state.note
        ? html`<div class="fp-pop-note fp-pop-hint">
            <ha-icon icon="mdi:eye-outline"></ha-icon>
            <span>${state.note}</span>
          </div>`
        : nothing}

      ${state.error
        ? html`<div class="fp-pop-error" role="alert">
            <ha-icon icon="mdi:alert-circle-outline"></ha-icon>
            <span>${state.error}</span>
          </div>`
        : nothing}
    </div>

    <div class="fp-pop-foot">
      <button class="fp-pop-more" @click=${() => (state.controls.length === 0 ? handlers.onRelink() : handlers.onMoreInfo())}>
        ${state.controls.length === 0
          ? localize(hass, "floorplan.bind_now" as TranslationKey)
          : localize(hass, "control.more_info" as TranslationKey)}
      </button>
    </div>`);
}

function renderControl(
  hass: HomeAssistant | undefined,
  control: ControlDescriptor,
  state: DeviceSheetState,
  handlers: DeviceSheetHandlers
): TemplateResult | typeof nothing {
  switch (control.kind) {
    case "toggle":
      return renderToggle(hass, control, handlers);
    case "actions":
      return html`<div class="fp-pop-actions" data-control=${control.id} role="group" aria-label=${labelOf(hass, control.label)}>
        ${control.actions.map((action) => renderAction(hass, action, handlers))}
      </div>`;
    case "slider":
      return renderSlider(hass, control, state, handlers);
    case "choice":
      return renderChoice(hass, control, handlers);
    case "color":
      return renderColor(hass, control, handlers);
    case "camera":
      return html`<div class="fp-pop-camera" data-control=${control.id}>
        <img src=${control.src} alt=${labelOf(hass, control.label)} loading="lazy" />
      </div>`;
    case "note": {
      // 天气这类带 HA 状态原文的 note：状况走 stateText，数值原样拼在后面
      const parts = [control.state ? stateText(hass, control.state) : "", control.text].filter((part) => part !== "");
      return html`<div class="fp-pop-note" data-control=${control.id}>
        <ha-icon icon=${control.icon}></ha-icon>
        <span>${parts.join(" · ")}</span>
      </div>`;
    }
    default:
      return nothing;
  }
}

function renderToggle(
  hass: HomeAssistant | undefined,
  control: Extract<ControlDescriptor, { kind: "toggle" }>,
  handlers: DeviceSheetHandlers
): TemplateResult {
  const onText = localize(hass, "state.on" as TranslationKey);
  const offText = localize(hass, "state.off" as TranslationKey);
  // 门锁的"开/关"是"已锁/未锁"，不能套用开/关的文案
  const isLock = control.id === "lock";
  const status = isLock
    ? stateText(hass, control.on ? "locked" : "unlocked")
    : control.on
      ? onText
      : offText;
  const label = isLock ? localize(hass, "control.lock" as TranslationKey) : labelOf(hass, control.label);
  // 整行就是一个开关（与 HA 详情页同一种读法：状态圆 + 名称 + 拨杆），点哪儿都是切换
  return html`<button
    class="fp-pop-power ${control.on ? "is-on" : ""}"
    data-control=${control.id}
    role="switch"
    aria-checked=${control.on ? "true" : "false"}
    aria-label=${label}
    @click=${() => handlers.onCall(control.call)}
  >
    <span
      class="fp-power-icon"
      style=${control.tint ? `color:${control.tint};background:color-mix(in srgb,${control.tint} 24%,transparent)` : ""}
    >
      <ha-icon icon=${control.icon}></ha-icon>
    </span>
    <span class="fp-power-text">
      <strong>${label}</strong>
      <small>${status}</small>
    </span>
    <span class="fp-switch" aria-hidden="true"><span class="fp-switch-thumb"></span></span>
  </button>`;
}

function renderAction(hass: HomeAssistant | undefined, action: ControlAction, handlers: DeviceSheetHandlers): TemplateResult {
  return html`<button
    class="fp-pop-action ${action.active ? "is-active" : ""}"
    data-control=${action.id}
    title=${labelOf(hass, action.label)}
    @click=${() => handlers.onCall(action.call)}
  >
    <ha-icon icon=${action.icon}></ha-icon>
    <span>${labelOf(hass, action.label)}</span>
  </button>`;
}

function renderSlider(
  hass: HomeAssistant | undefined,
  control: Extract<ControlDescriptor, { kind: "slider" }>,
  state: DeviceSheetState,
  handlers: DeviceSheetHandlers
): TemplateResult {
  const draft = state.drafts[control.id];
  const value = draft ?? control.value;
  const fill = control.inactive ? 0 : ((value - control.min) / Math.max(1e-6, control.max - control.min)) * 100;
  return html`<div class="fp-pop-row" data-control=${control.id}>
    <div class="fp-pop-row-head">
      <ha-icon icon=${control.icon}></ha-icon>
      <span>${labelOf(hass, control.label)}</span>
      <b>${control.inactive && draft === undefined ? "—" : control.format(value)}</b>
    </div>
    <input
      class="fp-pop-slider ${control.id === "color_temp" ? "is-kelvin" : ""}"
      type="range"
      min=${control.min}
      max=${control.max}
      step=${control.step}
      .value=${String(value)}
      style=${`--fp-fill:${Math.max(0, Math.min(100, fill)).toFixed(1)}%`}
      aria-label=${labelOf(hass, control.label)}
      @input=${(event: Event) => handlers.onDraft(control.id, Number((event.target as HTMLInputElement).value))}
      @change=${(event: Event) => {
        const next = Number((event.target as HTMLInputElement).value);
        handlers.onDraft(control.id, next);
        handlers.onCall(control.call(next));
      }}
    />
  </div>`;
}

function renderChoice(
  hass: HomeAssistant | undefined,
  control: Extract<ControlDescriptor, { kind: "choice" }>,
  handlers: DeviceSheetHandlers
): TemplateResult {
  return html`<div class="fp-pop-row" data-control=${control.id}>
    <div class="fp-pop-row-head">
      <ha-icon icon=${control.icon}></ha-icon>
      <span>${labelOf(hass, control.label)}</span>
    </div>
    <div class="fp-pop-modes" role="group" aria-label=${labelOf(hass, control.label)}>
      ${control.options.map(
        (option) => html`<button
          class="fp-pop-mode ${option.value === control.value ? "is-active" : ""}"
          aria-pressed=${option.value === control.value ? "true" : "false"}
          @click=${() => handlers.onCall(control.call(option.value))}
        >
          ${stateText(hass, option.value)}
        </button>`
      )}
    </div>
  </div>`;
}

function renderColor(
  hass: HomeAssistant | undefined,
  control: Extract<ControlDescriptor, { kind: "color" }>,
  handlers: DeviceSheetHandlers
): TemplateResult {
  return html`<div class="fp-pop-row" data-control=${control.id}>
    <div class="fp-pop-row-head">
      <ha-icon icon=${control.icon}></ha-icon>
      <span>${labelOf(hass, control.label)}</span>
    </div>
    <div class="fp-pop-swatches">
      ${control.presets.map(
        (hex) => html`<button
          class="fp-pop-swatch ${hex.toLowerCase() === control.value.toLowerCase() ? "is-active" : ""}"
          style=${`background:${hex}`}
          title=${hex}
          aria-label=${hex}
          @click=${() => handlers.onCall(control.call(hex))}
        ></button>`
      )}
      <label class="fp-pop-picker" title=${labelOf(hass, control.label)}>
        <span class="fp-pop-picker-ring" style=${`--fp-current:${control.value}`}></span>
        <input
          class="fp-pop-picker-input"
          type="color"
          .value=${live(control.value)}
          aria-label=${labelOf(hass, control.label)}
          @change=${(event: Event) => handlers.onCall(control.call((event.target as HTMLInputElement).value))}
        />
      </label>
    </div>
  </div>`;
}

/** 浮层里"发一次服务"的统一入口：成功清错、失败把原因写给用户看。 */
export async function runControlCall(
  hass: HomeAssistant | undefined,
  entityId: string,
  spec: ServiceCallSpec
): Promise<string | null> {
  try {
    await callEntityService(hass, entityId, spec);
    return null;
  } catch (error) {
    return controlErrorText(hass, error);
  }
}

/**
 * 把一次失败的服务调用翻译成能直接给用户看的一句话。
 *
 * HA 抛的不是 Error 而是普通对象（`{ code, message, translation_key, … }`），
 * `error instanceof Error` 永远是 false——所以过去这里只能回退到通用文案，
 * 用户看到「操作没有成功」却不知道是哪个实体不支持哪个动作。
 * 这里先认 message 字段（HA 的原文里已经带了实体与服务名），再退通用文案。
 */
export function controlErrorText(hass: HomeAssistant | undefined, error: unknown): string {
  const message =
    error instanceof Error
      ? error.message
      : error && typeof error === "object" && typeof (error as { message?: unknown }).message === "string"
        ? ((error as { message: string }).message ?? "")
        : "";
  return message.trim() !== "" ? message : localize(hass, "control.call_failed" as TranslationKey);
}

/**
 * 房间设备清单：点房间就地弹出。
 *
 * 图上只放得下绑了实体的那几件，清单里才是这个区域的全部设备。
 * 行首的状态圆就是开关（灯 / 开关点一下直接切换），点行身进入这台设备的快捷操作，
 * 浮层原地换成那台设备的控件，左上角返回这间房——不用关掉再去找。
 */
export function renderRoomPopover(
  hass: HomeAssistant | undefined,
  state: RoomPopoverState,
  handlers: RoomPopoverHandlers
): TemplateResult {
  const closeLabel = localize(hass, "floorplan.close" as TranslationKey);
  const emptyText = localize(hass, "floorplan.no_devices" as TranslationKey);
  const toggleLabel = localize(hass, "floorplan.row_toggle" as TranslationKey);
  return popoverShell("fp-pop-room", state.name, state.sheetRef, handlers.onClose, html`
    <div class="fp-pop-head">
      <div class="fp-pop-titles">
        <div class="fp-pop-title" title=${state.name}>${state.name}</div>
        <div class="fp-pop-state">${state.summary}</div>
      </div>
      <button class="fp-iconbtn" aria-label=${closeLabel} title=${closeLabel} @click=${() => handlers.onClose()}>
        ${closeIcon}
      </button>
    </div>
    <div class="fp-pop-rows">
      ${state.rows.length === 0
        ? html`<div class="fp-pop-empty">${emptyText}</div>`
        : state.rows.map(
            (row) => html`<div class="fp-pop-rowline" data-entity-id=${row.entityId}>
              ${row.toggleable && row.available
                ? html`<button
                    class="fp-pop-dot ${row.on ? "is-on" : ""}"
                    data-row-toggle=${row.entityId}
                    style=${row.on ? `--fp-dot:var(--state-${row.domain}-active-color, var(--fp-lit))` : nothing}
                    aria-pressed=${row.on ? "true" : "false"}
                    aria-label=${`${toggleLabel} ${row.name}`}
                    @click=${(event: Event) => {
                      event.stopPropagation();
                      handlers.onToggle(row.entityId);
                    }}
                  >
                    <ha-icon icon=${row.icon}></ha-icon>
                  </button>`
                : html`<span
                    class="fp-pop-dot is-static ${row.available ? "" : "is-missing"}"
                    style=${row.on ? `--fp-dot:var(--state-${row.domain}-active-color, var(--fp-lit))` : nothing}
                  >
                    <ha-icon icon=${row.icon}></ha-icon>
                  </span>`}
              <button class="fp-pop-line" @click=${() => handlers.onRow(row.entityId)}>
                <span class="fp-pop-name" title=${row.name}>${row.name}</span>
                <span class="fp-pop-val">${row.status}</span>
                <span class="fp-pop-chevron">${chevronIcon}</span>
              </button>
            </div>`
          )}
    </div>
    <div class="fp-pop-foot">
      ${state.canTurnOffLights
        ? html`<button class="fp-pop-chip" @click=${() => handlers.onAllOff()}>
            ${localize(hass, "action.turn_off_all" as TranslationKey)}
          </button>`
        : nothing}
      <button class="fp-pop-more" @click=${() => handlers.onOpenArea()}>
        ${localize(hass, "floorplan.open_area" as TranslationKey)}
      </button>
    </div>`);
}

/** 一句提示 + 一个动作：贴着被点的那件东西（没绑定 / 没关联区域 / 实体已失效）。 */
export function renderNoticePopover(
  hass: HomeAssistant | undefined,
  state: NoticePopoverState,
  handlers: NoticePopoverHandlers
): TemplateResult {
  const closeLabel = localize(hass, "floorplan.close" as TranslationKey);
  return popoverShell("fp-pop-notice", state.text, state.sheetRef, handlers.onClose, html`
    <div class="fp-pop-head">
      <span class="fp-notice-icon" aria-hidden="true"><ha-icon icon="mdi:link-variant-off"></ha-icon></span>
      <div class="fp-pop-titles">
        <div class="fp-pop-title fp-pop-notice-text">${state.text}</div>
      </div>
      <button class="fp-iconbtn" aria-label=${closeLabel} title=${closeLabel} @click=${() => handlers.onClose()}>
        ${closeIcon}
      </button>
    </div>
    ${state.action
      ? html`<div class="fp-pop-foot">
          <button
            class="fp-pop-chip"
            @click=${() => {
              handlers.onClose();
              state.action?.run();
            }}
          >
            ${state.action.label}
          </button>
        </div>`
      : nothing}
  `);
}

/** 未绑定物件的本地快捷浮层要画的内容；控件由 domain 的 describeFixtureControls 给。 */
export type FixtureSheetState = {
  name: string;
  /** 状态行：开 / 关 / 开合 40%（已本地化） */
  status: string;
  controls: ControlDescriptor[];
  /** 没有快捷操作（纯陈设）时的一句说明，替代控件区 */
  note?: string;
  /** 拖动中的滑杆草稿（与设备浮层同一机制：松手才落盘） */
  drafts: Record<string, number>;
  sheetRef?: Ref<HTMLElement>;
};

export type FixtureSheetHandlers = {
  onClose: () => void;
  /** 去户型编辑器绑定设备 */
  onRelink: () => void;
  /** 一次本地操作：controlId 见 LOCAL_CONTROL_*，value 是滑杆新值（开关没有） */
  onLocal: (controlId: string, value: number | undefined) => void;
  onDraft: (controlId: string, value: number) => void;
};

/**
 * 未绑定物件的快捷浮层：与设备浮层同一副面孔（外壳、开关、滑杆都是同一套渲染），
 * 区别只在——操作不发给 HA，落回宿主内存里的本地状态；底部固定一个「去绑定」。
 * 纯陈设（沙发、绿植）没有控件，只给一句说明，让用户知道它为什么点得开却没有开关。
 */
export function renderFixturePopover(
  hass: HomeAssistant | undefined,
  state: FixtureSheetState,
  handlers: FixtureSheetHandlers
): TemplateResult {
  const closeLabel = localize(hass, "floorplan.close" as TranslationKey);
  const bindLabel = localize(hass, "floorplan.bind_now" as TranslationKey);
  // 控件渲染只认设备浮层的状态 / 处理器形状，这里把本地的那套折进去
  const deviceState: DeviceSheetState = {
    entityId: "",
    name: state.name,
    status: state.status,
    controls: state.controls,
    drafts: state.drafts,
    error: null,
    back: null,
    sheetRef: state.sheetRef
  };
  const deviceHandlers: DeviceSheetHandlers = {
    onClose: handlers.onClose,
    onMoreInfo: handlers.onRelink,
    onRelink: handlers.onRelink,
    // 控件 id 借 ServiceCallSpec.domain 带回来（见 domain 的 localCall）
    onCall: (spec) => handlers.onLocal(spec.domain, localCallValue(spec)),
    onDraft: handlers.onDraft
  };
  return popoverShell("fp-pop-device fp-pop-fixture", state.name, state.sheetRef, handlers.onClose, html`
    <div class="fp-pop-head">
      <div class="fp-pop-titles">
        <div class="fp-pop-title" title=${state.name}>${state.name}</div>
        <div class="fp-pop-state">${state.status}</div>
      </div>
      <button class="fp-iconbtn" aria-label=${closeLabel} title=${closeLabel} @click=${() => handlers.onClose()}>
        ${closeIcon}
      </button>
    </div>

    <div class="fp-pop-body">
      ${state.controls.length === 0
        ? html`<div class="fp-pop-note">
            <ha-icon icon="mdi:sofa-single-outline"></ha-icon>
            <span>${state.note ?? ""}</span>
          </div>`
        : html`
          ${state.controls.map((control) => renderControl(hass, control, deviceState, deviceHandlers))}
          <div class="fp-pop-note fp-pop-hint">
            <ha-icon icon="mdi:eye-outline"></ha-icon>
            <span>${localize(hass, "floorplan.local_preview_hint" as TranslationKey)}</span>
          </div>
        `}
    </div>

    <div class="fp-pop-foot">
      <button class="fp-pop-more is-primary" @click=${() => handlers.onRelink()}>
        ${bindLabel}
      </button>
    </div>
  `);
}
