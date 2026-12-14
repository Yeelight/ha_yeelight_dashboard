/**
 * 户型图「家庭看板」挂件层：每一块挂件（天气、场景、灯光……或一整张 HA 卡片）
 * 是叠在户型图上方的一块独立面板，位置、大小、显示在哪个视图都由用户摆。
 *
 * 职责边界：
 * - 这里只管"画出来 + 能拖 + 能改"，数据（天气 / 媒体 / 能耗 / 事件）由宿主卡拉好传进来，
 *   保存也由宿主卡负责（本层只派发 board-change，带上改完的挂件列表）。
 * - 内置挂件用宿主传来的 hass 与数据即时渲染；`card` 类型用 HA 自己的
 *   `loadCardHelpers().createCardElement()`，所以 HA 原生卡与易来自定义卡都能放进来。
 * - 摆放：dock（四角停靠，同角按 order 排）/ screen（视口比例坐标）/ plan（户型米制坐标，
 *   由宿主传入的投影函数换算，3D 里跟着相机走）。换算都是纯函数（widgets-placement）。
 */
import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import type { PropertyValues } from "lit";
import { createRef, ref, type Ref } from "lit/directives/ref.js";

import { fireMoreInfo, navigateToDashboardView } from "../../../domain/actions";
import { canWriteDashboardConfig } from "../../../domain/floorplan/dashboard-access";
import { areaEntries } from "../../../domain/home/registry";
import type { ServiceCallSpec } from "../../../domain/floorplan/controls";
import {
  temperatureSymbol,
  type CameraItem,
  type EnergyItem,
  type LogEvent,
  type MediaItem
} from "../../../domain/floorplan/widgets";
import {
  nextWidgetId,
  widgetTitleKey,
  type FloorplanWidget,
  type FloorplanWidgetType,
  type WidgetAnchor,
  type WidgetDock,
  type WidgetSize,
  type WidgetViewMode
} from "../../../domain/floorplan/widgets-model";
import {
  WIDGET_GAP,
  WIDGET_INSET,
  clampToViewport,
  dropAnchor,
  resolveWidgetCollisions,
  stackInDock,
  type Box,
  type Point
} from "../../../domain/floorplan/widgets-placement";
import { localize, stateText, type TranslationKey } from "../../../shared/i18n/index";
import type { HomeAssistant, LovelaceCardConfig } from "../../../types";
import { relativeTime, eventIcon, weatherIcon, type CameraStatus, type WidgetData, type WidgetTab } from "./widget-drawer";

export const WIDGET_LAYER_TAG = "yeelight-dashboard-floorplan-widget-layer";

/** 每种挂件最多显示几行 / 几个，按大小档。 */
/** 比例坐标保留三位小数：存进配置里别拖出一长串浮点尾数。 */
/** 钉在户型上的挂件摆在落点上方这段距离：像一块立在户型里的牌子，不压住落点本身。 */
const PLAN_LIFT_PX = 16;
/** 视口窄于这个宽度（手机竖屏）时挂件改成两列窄卡。 */
export const COMPACT_VIEWPORT_WIDTH = 640;
const NARROW_VIEWPORT_WIDTH = 900;
/** 抽屉开着时，面板旁边至少还得放得下一块最小号（s）挂件，否则面板自动收回一条 */
const MIN_WIDGET_ROOM = 220;

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function three(offset: number, total: number): number {
  return Math.round((offset / Math.max(1, total)) * 1000) / 1000;
}

const ROW_LIMIT: Record<WidgetSize, number> = { s: 3, m: 6, l: 9 };

/** `card` 挂件等 HA 把卡片脚本加载好最多等多久；超时按"加载失败"显示。 */
const CARD_MOUNT_TIMEOUT_MS = 6000;

const WIDGET_ICON: Record<FloorplanWidgetType, string> = {
  weather: "mdi:weather-partly-cloudy",
  scenes: "mdi:star-four-points-outline",
  lights: "mdi:lightbulb-group",
  media: "mdi:play-box-multiple",
  camera: "mdi:cctv",
  energy: "mdi:lightning-bolt",
  events: "mdi:history",
  security: "mdi:shield-home-outline",
  calendar: "mdi:calendar-month",
  card: "mdi:card-multiple-outline"
};

const BUILTIN_TYPES: FloorplanWidgetType[] = ["weather", "scenes", "lights", "media", "camera", "energy", "events", "security", "calendar"];

/** HA 原生卡的快捷添加项：点一下再选实体（或填文字）就能放进看板。 */
type CardPreset = { id: string; titleKey: TranslationKey; icon: string; pick: "entity" | "text"; build: (value: string) => Record<string, unknown> };

const CARD_PRESETS: CardPreset[] = [
  { id: "tile", titleKey: "floorplan.card_tile", icon: "mdi:card", pick: "entity", build: (entity) => ({ type: "tile", entity, tap_action: { action: "more-info" } }) },
  { id: "history", titleKey: "floorplan.card_history", icon: "mdi:chart-line", pick: "entity", build: (entity) => ({ type: "history-graph", entities: [{ entity }] }) },
  { id: "gauge", titleKey: "floorplan.card_gauge", icon: "mdi:gauge", pick: "entity", build: (entity) => ({ type: "gauge", entity }) },
  { id: "thermostat", titleKey: "floorplan.card_thermostat", icon: "mdi:thermostat", pick: "entity", build: (entity) => ({ type: "thermostat", entity }) },
  { id: "media", titleKey: "floorplan.card_media", icon: "mdi:play-box", pick: "entity", build: (entity) => ({ type: "media-control", entity }) },
  { id: "calendar", titleKey: "floorplan.card_calendar", icon: "mdi:calendar", pick: "entity", build: (entity) => ({ type: "calendar", entities: [entity] }) },
  { id: "markdown", titleKey: "floorplan.card_markdown", icon: "mdi:text-box-outline", pick: "text", build: (content) => ({ type: "markdown", content }) }
];

/** 挂件 → 抽屉页签：点挂件标题打开对应的完整面板。 */
const DETAIL_TAB: Partial<Record<FloorplanWidgetType, WidgetTab>> = {
  weather: "weather",
  media: "media",
  camera: "cameras",
  energy: "energy",
  events: "events"
};

type HassRegistries = {
  areas?: Array<{ area_id: string; name: string }>;
  entities?: Record<string, { area_id?: string | null; device_id?: string | null }>;
  devices?: Record<string, { area_id?: string | null }>;
};

type CardHelpers = {
  createCardElement: (config: Record<string, unknown>) => Promise<HTMLElement>;
};

type CardHost = HTMLElement & { hass?: HomeAssistant };

type DragState = { id: string; pointerId: number; startX: number; startY: number; left: number; top: number; moved: boolean };

/**
 * 挂件层样式：与选中浮层同一套材质（实色面 + 一层细边 + 投影），多一层轻微毛玻璃，
 * 叠在户型图上不抢戏。挂件尺寸档只定宽度，高度随内容、上限到视口内。
 */
export const widgetLayerStyles = css`
  /* 宿主是卡片栅格里的一格，与画布同一行（geometry-card.styles 的 [plan]）：自己不占高度，挂件按它绝对定位 */
  :host {
    position: relative;
    z-index: 2;
    pointer-events: none;
  }
  /* 拖动中的挂件要浮在宿主的「家庭看板」抽屉（z-index: 3）之上：拖着经过抽屉时不会从指针底下消失 */
  :host(.is-dragging) {
    z-index: 4;
  }
  :host,
  :host * {
    box-sizing: border-box;
  }
  .fw {
    position: absolute;
    left: 0;
    top: 0;
    display: flex;
    flex-direction: column;
    max-height: calc(100% - 24px);
    pointer-events: auto;
    visibility: hidden;
    background: color-mix(in srgb, var(--fp-surface-raised, var(--card-background-color, #1b1e25)) 90%, transparent);
    backdrop-filter: blur(14px) saturate(1.15);
    border: 1px solid color-mix(in srgb, var(--primary-text-color, #fff) 9%, transparent);
    border-radius: 14px;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.2), 0 1px 2px rgba(0, 0, 0, 0.16);
    color: var(--fp-text, var(--primary-text-color, #fff));
    transition: box-shadow 0.15s, border-color 0.15s;
  }
  /* 摆好位（layout 写入 left / top）才显示：首帧不至于全部叠在左上角闪一下 */
  .fw[data-placed] {
    visibility: visible;
  }
  /* 「挂件设置」菜单开在哪块挂件上，哪块就浮到编辑面板（z-index: 3）之上：贴着面板的挂件，菜单不会被面板盖住点不到 */
  .fw[data-menu-open] {
    z-index: 5;
  }
  .fw.is-dragging {
    z-index: 6;
  }
  /* 手机竖屏：挂件排到画布下方，单列铺满、跟着内容走，不叠在户型图上。
     卡内布局沿用桌面那套——358px 宽的一张卡放得下「图标 温度 天气 高/低」和两列场景按钮 */
  :host([data-compact]) {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
    pointer-events: auto;
  }
  :host([data-compact]) .fw {
    position: static;
    width: auto;
    max-height: none;
  }
  /* 编辑面板在窄屏里也跟着内容排，不压住挂件；「完成」要一眼够得着，所以排在挂件前面 */
  :host([data-compact]) .fw-palette {
    order: -1;
    position: static;
    width: auto;
    max-width: none;
    max-height: none;
  }
  .fw.size-s {
    width: 220px;
  }
  .fw.size-m {
    width: 280px;
  }
  .fw.size-l {
    width: 352px;
  }
  /* 编辑态整块挂件都是拖动把手：按住标题或内容都行，内容本身此时不响应点击（见 .fw-body 的 inert） */
  .fw.is-edit {
    border-color: color-mix(in srgb, var(--fp-accent, #ffa811) 55%, transparent);
    cursor: grab;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .fw.is-edit:focus-visible {
    outline: 2px solid var(--fp-accent, #ffa811);
    outline-offset: 2px;
  }
  .fw.is-dragging {
    box-shadow: 0 18px 40px rgba(0, 0, 0, 0.34);
    transition: none;
    opacity: 0.96;
    cursor: grabbing;
  }
  /* 键盘用户看得见焦点落在哪个按钮上（原生 button 在 HA 主题里没有默认焦点环） */
  .fw button:focus-visible,
  .fw-head:focus-visible,
  .fw-palette button:focus-visible,
  .fw-palette select:focus-visible,
  .fw-palette textarea:focus-visible {
    outline: 2px solid var(--fp-accent, #ffa811);
    outline-offset: 2px;
  }
  .fw-head {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: none;
    min-height: 44px;
    padding: 0 8px 0 14px;
    cursor: pointer;
    user-select: none;
    -webkit-user-select: none;
    touch-action: pan-y;
  }
  .is-edit .fw-head {
    cursor: grab;
    touch-action: none;
  }
  .is-dragging .fw-head {
    cursor: grabbing;
  }
  .fw-grip {
    flex: none;
    color: var(--fp-text-muted, var(--secondary-text-color, #9aa0a6));
    --mdc-icon-size: 16px;
  }
  .fw-icon {
    flex: none;
    color: var(--fp-accent, #ffa811);
    --mdc-icon-size: 16px;
  }
  .fw-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: inherit;
    font-size: 13px;
    font-weight: 600;
    line-height: 1.2;
  }
  .fw-more {
    appearance: none;
    flex: none;
    width: 32px;
    height: 32px;
    border: 0;
    border-radius: 8px;
    display: grid;
    place-items: center;
    background: transparent;
    color: inherit;
    cursor: pointer;
  }
  .is-edit .fw-more {
    cursor: pointer;
  }
  .fw-more:hover,
  .fw-more:focus-visible {
    background: color-mix(in srgb, var(--primary-text-color, #fff) 10%, transparent);
  }
  .fw-body {
    min-height: 0;
    padding: 0 14px 12px;
    overflow: auto;
    scrollbar-width: thin;
    border-radius: 0 0 14px 14px;
    font-family: inherit;
    font-size: 13px;
  }
  .fw-empty {
    padding: 2px 0 4px;
    color: var(--fp-text-muted, var(--secondary-text-color, #9aa0a6));
    font-size: 12px;
  }
  /* 温度带单位、再加「示例」标记以后一行常常放不下：允许换行，让最高 / 最低掉到第二行，
     而不是从挂件卡片里溢出去 */
  .fw-now {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 8px;
  }
  .fw-now > ha-icon {
    flex: none;
    color: var(--fp-lit, #ffa811);
    --mdc-icon-size: 22px;
  }
  .fw-now > b {
    flex: none;
    font-size: 20px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .fw-now > span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--fp-text-muted, var(--secondary-text-color, #9aa0a6));
    font-size: 12px;
  }
  /* 演示天气的标记：一眼看得出这不是当地天气 */
  .fw-now > .fw-demo {
    flex: none;
    font-size: 10.5px;
    line-height: 1.5;
    padding: 0 6px;
    border: 1px solid var(--fp-border, var(--divider-color, #d9dce1));
    border-radius: 999px;
    cursor: help;
  }
  .fw-now > small {
    margin-left: auto;
    white-space: nowrap;
    color: var(--fp-text-muted, var(--secondary-text-color, #9aa0a6));
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .fw-forecast {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(0, 1fr));
    gap: 6px;
    margin-top: 10px;
    padding-top: 10px;
    border-top: 1px solid color-mix(in srgb, var(--primary-text-color, #fff) 8%, transparent);
  }
  .fw-day {
    display: grid;
    justify-items: center;
    gap: 2px;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .fw-day small,
  .fw-day span {
    color: var(--fp-text-muted, var(--secondary-text-color, #9aa0a6));
    font-size: 11px;
  }
  .fw-day ha-icon {
    color: var(--fp-lit, #ffa811);
    --mdc-icon-size: 18px;
  }
  /* 灯光行尾的电源钮：这一行点下去是整间房开 / 关灯，不是进详情——别用「›」冒充导航 */
  .fw-power {
    flex: none;
    display: inline-grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, var(--primary-text-color, #fff) 12%, transparent);
    color: var(--fp-text-muted, var(--secondary-text-color, #9aa0a6));
  }
  .fw-power.is-on {
    border-color: transparent;
    background: var(--fp-lit, #ffa811);
    color: #1b1e25;
  }
  .fw-power ha-icon {
    --mdc-icon-size: 16px;
  }
  /* 只给内容区的按钮阵列用：外壳 section 也带着类型标记 fw-scenes，同名规则会让标题和内容并排成两列 */
  .fw-chips {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .fw-chip {
    appearance: none;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    min-height: 36px;
    padding: 0 10px;
    border: 1px solid color-mix(in srgb, var(--primary-text-color, #fff) 10%, transparent);
    border-radius: 999px;
    background: color-mix(in srgb, var(--primary-text-color, #fff) 5%, transparent);
    color: inherit;
    font-family: inherit;
    font-size: 13px;
    text-align: left;
    cursor: pointer;
    transition: background 0.15s ease;
  }
  .fw-chip:hover,
  .fw-chip:focus-visible {
    background: color-mix(in srgb, var(--fp-accent, #ffa811) 16%, transparent);
    border-color: color-mix(in srgb, var(--fp-accent, #ffa811) 40%, transparent);
  }
  /* 场景名最多两行：单行省略时四个里三个都读不全（「易来示例: …」），两行才看得出点的是什么 */
  .fw-chip > span {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
    line-height: 1.25;
    padding-block: 6px;
  }
  .fw-chip > ha-icon {
    flex: none;
    color: var(--fp-accent, #ffa811);
    --mdc-icon-size: 16px;
  }
  .fw-chip.is-active {
    border-color: var(--fp-accent, #ffa811);
    background: color-mix(in srgb, var(--fp-accent, #ffa811) 16%, transparent);
  }
  .is-edit .fw-chips,
  .is-edit .fw-rows,
  .is-edit .fw-media-actions,
  .is-edit .fw-card-slot {
    pointer-events: none;
    opacity: 0.82;
  }
  .fw-rows {
    display: grid;
    gap: 2px;
  }
  .fw-row {
    display: grid;
    grid-template-columns: 32px minmax(0, 1fr) auto;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    padding: 4px 6px 4px 2px;
    border-radius: 10px;
    cursor: pointer;
  }
  .fw-row.is-static {
    cursor: default;
  }
  .fw-row:hover {
    background: color-mix(in srgb, var(--primary-text-color, #fff) 5%, transparent);
  }
  .fw-row.is-static:hover {
    background: transparent;
  }
  .fw-dot {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: color-mix(in srgb, var(--primary-text-color, #fff) 7%, transparent);
    color: var(--fp-text-muted, var(--secondary-text-color, #9aa0a6));
  }
  .fw-dot.is-on {
    background: color-mix(in srgb, var(--fp-lit, #ffa811) 22%, transparent);
    color: var(--fp-lit, #ffa811);
  }
  .fw-dot > ha-icon {
    --mdc-icon-size: 16px;
  }
  .fw-line {
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  .fw-line > b {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
    font-weight: 500;
  }
  .fw-line > small {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--fp-text-muted, var(--secondary-text-color, #9aa0a6));
    font-size: 12px;
  }
  .fw-chevron {
    color: var(--fp-text-muted, var(--secondary-text-color, #9aa0a6));
    --mdc-icon-size: 16px;
  }
  .fw-media {
    display: grid;
    gap: 8px;
  }
  .fw-media-art {
    width: 100%;
    aspect-ratio: 16 / 9;
    border-radius: 10px;
    overflow: hidden;
    display: grid;
    place-items: center;
    background: color-mix(in srgb, var(--primary-text-color, #fff) 6%, transparent);
    color: var(--fp-accent, #ffa811);
  }
  .fw-media-art > ha-icon {
    --mdc-icon-size: 24px;
  }
  .fw-media-art > img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .fw-media-actions {
    display: flex;
    justify-content: center;
    gap: 8px;
  }
  .fw-btn {
    appearance: none;
    width: 36px;
    height: 36px;
    border: 0;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: color-mix(in srgb, var(--primary-text-color, #fff) 8%, transparent);
    color: inherit;
    font-family: inherit;
    cursor: pointer;
  }
  .fw-btn:hover {
    background: color-mix(in srgb, var(--primary-text-color, #fff) 14%, transparent);
  }
  .fw-btn.is-accent {
    background: var(--fp-accent, #ffa811);
    color: var(--yd-on-accent, #1b1e25);
  }
  .fw-btn.is-wide {
    width: auto;
    min-height: 36px;
    height: auto;
    border-radius: 999px;
    padding: 0 14px;
    font-family: inherit;
    font-size: 13px;
    font-weight: 600;
    line-height: 1;
  }
  .fw-camera {
    aspect-ratio: 16 / 9;
    border-radius: 10px;
    overflow: hidden;
    display: grid;
    place-items: center;
    align-content: center;
    gap: 4px;
    background: rgba(0, 0, 0, 0.3);
    color: var(--fp-text-muted, var(--secondary-text-color, #9aa0a6));
    font-size: 12px;
  }
  .fw-camera > img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .fw-energy .fw-big {
    display: flex;
    align-items: baseline;
    gap: 4px;
  }
  .fw-energy .fw-big > b {
    font-size: 22px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .fw-energy .fw-big > small,
  .fw-energy .fw-big > span {
    color: var(--fp-text-muted, var(--secondary-text-color, #9aa0a6));
    font-size: 12px;
  }
  .fw-energy .fw-big > span {
    margin-left: auto;
  }
  /* 卡片容器与挂件类型修饰名（fw-card）分开叫：同名的话挂载时先选中外层 section，把标题栏整个冲掉 */
  .fw-card-slot {
    margin: 0 -14px -12px;
  }
  .fw-card-status {
    display: none;
    margin: -6px 0 0;
    color: var(--fp-text-muted, var(--secondary-text-color, #9aa0a6));
    font-size: 12px;
  }
  .fw-card-slot[data-mounting="1"] + .fw-card-status.is-loading,
  .fw-card-slot[data-state="error"] + .fw-card-status.is-error {
    display: block;
  }
  .fw-menu {
    position: absolute;
    right: 8px;
    top: 44px;
    z-index: 2;
    width: min(260px, calc(100% - 16px));
    padding: 10px;
    display: grid;
    gap: 10px;
    border-radius: 12px;
    background: var(--fp-surface-raised, var(--card-background-color, #1b1e25));
    border: 1px solid color-mix(in srgb, var(--primary-text-color, #fff) 10%, transparent);
    box-shadow: 0 12px 28px rgba(0, 0, 0, 0.3);
  }
  .fw-menu.is-above {
    top: auto;
    bottom: 8px;
  }
  .fw-menu-row {
    display: grid;
    gap: 6px;
    color: var(--fp-text-muted, var(--secondary-text-color, #9aa0a6));
    font-size: 12px;
  }
  .fw-seg {
    display: flex;
    gap: 4px;
    padding: 3px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--primary-text-color, #fff) 7%, transparent);
  }
  .fw-seg-btn {
    appearance: none;
    flex: 1;
    min-height: 28px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: inherit;
    font-family: inherit;
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
  }
  .fw-seg-btn.is-active {
    background: var(--fp-accent, #ffa811);
    color: var(--yd-on-accent, #1b1e25);
  }
  .fw-menu-remove {
    appearance: none;
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 6px;
    min-height: 34px;
    padding: 0 8px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: #ff8e8e;
    font-family: inherit;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
  }
  .fw-menu-remove:hover {
    background: rgba(255, 142, 142, 0.1);
  }
  .fw-menu-pin {
    appearance: none;
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 6px;
    min-height: 34px;
    padding: 0 8px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--primary-text-color, #ece7df);
    font-family: inherit;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
  }
  .fw-menu-pin:hover,
  .fw-menu-pin[aria-pressed="true"] {
    background: color-mix(in srgb, var(--yl-accent, #ffa811) 14%, transparent);
  }
  .fw-menu-pin[aria-pressed="true"] {
    color: var(--yl-accent, #ffa811);
  }
  .fw-menu-error {
    margin: 2px 8px 0;
    color: var(--error-color, #ff8e8e);
    font-size: 12px;
    line-height: 1.5;
  }
  .fw-palette {
    position: absolute;
    left: 0;
    top: 0;
    z-index: 3;
    width: 300px;
    max-width: calc(100% - 24px);
    max-height: calc(100% - 24px);
    overflow: auto;
    pointer-events: auto;
    padding: 12px;
    display: grid;
    gap: 8px;
    border-radius: 16px;
    background: var(--fp-surface-raised, var(--card-background-color, #1b1e25));
    border: 1px solid color-mix(in srgb, var(--primary-text-color, #fff) 10%, transparent);
    box-shadow: 0 14px 32px rgba(0, 0, 0, 0.3);
    font-family: inherit;
    /* 落点由 layout 挑（挑最空的角）再写 left / top；写之前先不露面，免得先在 (0,0) 闪一下 */
    visibility: hidden;
  }
  .fw-palette[data-placed],
  :host([data-compact]) .fw-palette {
    visibility: visible;
  }
  /* 「添加挂件」是一条常驻的开关行：收起时面板只占标题 + 这一行 + 一句提示，不挡户型 */
  .fw-palette-toggle {
    appearance: none;
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 34px;
    padding: 0 10px;
    border: 1px solid color-mix(in srgb, var(--primary-text-color, #fff) 10%, transparent);
    border-radius: 10px;
    background: color-mix(in srgb, var(--primary-text-color, #fff) 5%, transparent);
    color: inherit;
    font-family: inherit;
    font-size: 13px;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
  }
  .fw-palette-toggle:hover,
  .fw-palette-toggle[aria-expanded="true"] {
    background: color-mix(in srgb, var(--fp-accent, #ffa811) 16%, transparent);
    border-color: color-mix(in srgb, var(--fp-accent, #ffa811) 40%, transparent);
  }
  .fw-palette-toggle > ha-icon {
    flex: none;
    color: var(--fp-accent, #ffa811);
    --mdc-icon-size: 16px;
  }
  .fw-palette-toggle > .fw-chevron {
    margin-left: auto;
    color: var(--fp-text-muted, var(--secondary-text-color, #9aa0a6));
    transition: transform 0.15s ease;
  }
  .fw-palette-toggle[aria-expanded="true"] > .fw-chevron {
    transform: rotate(180deg);
  }
  .fw-palette-picker {
    display: grid;
    gap: 8px;
  }
  /* 平时按住挂件想拖：一句话告诉他要先点「编辑挂件」，几秒后自己消失，不吃点击 */
  .fw-nudge {
    position: absolute;
    left: 50%;
    top: 12px;
    transform: translateX(-50%);
    z-index: 4;
    max-width: calc(100% - 24px);
    padding: 8px 14px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, var(--primary-text-color, #fff) 10%, transparent);
    background: color-mix(in srgb, var(--card-background-color, #1b1e25) 92%, transparent);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
    color: var(--primary-text-color, #fff);
    font-family: inherit;
    font-size: 12.5px;
    white-space: nowrap;
    pointer-events: none;
  }
  .fw-palette-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: 14px;
  }
  .fw-palette-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .fw-btn.is-text {
    width: auto;
    padding: 0 12px;
    border-radius: 999px;
    background: transparent;
    color: var(--fp-text-muted, var(--secondary-text-color, #9aa0a6));
    font-size: 13px;
    font-weight: 600;
  }
  .fw-btn.is-text:hover {
    background: color-mix(in srgb, var(--primary-text-color, #fff) 8%, transparent);
    color: inherit;
  }
  .fw-palette-hint {
    margin: 0;
    color: var(--fp-text-muted, var(--secondary-text-color, #9aa0a6));
    font-size: 12px;
    line-height: 1.5;
  }
  .fw-palette-title {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
  }
  .fw-back {
    appearance: none;
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: inherit;
    font-family: inherit;
    font-size: 20px;
    line-height: 1;
    cursor: pointer;
  }
  .fw-palette-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
  }
  :host([data-narrow]) .fw-palette-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .fw-palette-grid .fw-chip {
    border-radius: 10px;
  }
  .fw-palette-reset {
    appearance: none;
    min-height: 32px;
    padding: 0 4px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--fp-text-muted, var(--secondary-text-color, #9aa0a6));
    font-family: inherit;
    font-size: 12px;
    font-weight: 500;
    text-align: left;
    cursor: pointer;
  }
  .fw-palette-reset.is-armed {
    color: var(--error-color, #ff8e8e);
    font-weight: 600;
  }
  .fw-palette-reset:hover {
    color: var(--primary-text-color, #fff);
  }
  .fw-field {
    display: grid;
    gap: 6px;
    color: var(--fp-text-muted, var(--secondary-text-color, #9aa0a6));
    font-size: 12px;
  }
  .fw-field select,
  .fw-field textarea {
    width: 100%;
    padding: 8px 10px;
    border: 1px solid color-mix(in srgb, var(--primary-text-color, #fff) 12%, transparent);
    border-radius: 10px;
    background: color-mix(in srgb, var(--primary-text-color, #fff) 6%, transparent);
    color: var(--primary-text-color, #fff);
    font-family: inherit;
    font-size: 13px;
  }
  .fw-json {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12px;
    line-height: 1.5;
    resize: vertical;
  }
  .fw-palette-error {
    margin: 0;
    color: #ff8e8e;
    font-size: 12px;
  }
  @media (prefers-reduced-motion: reduce) {
    .fw,
    .fw-palette-toggle > .fw-chevron {
      transition: none;
    }
  }
`;

const CLICK_SLOP_PX = 6;
/** 平时（非编辑态）按住挂件挪出这么多像素，就认定是想拖：提示他先点「编辑挂件」。 */
const NUDGE_SLOP_PX = 12;
const NUDGE_TTL_MS = 4000;
/** 编辑态聚焦挂件后，方向键每一下挪多少（按住 Shift 走大步）。 */
const KEY_MOVE_PX = 10;
const KEY_MOVE_LARGE_PX = 40;
/** 连按方向键时不必每下都回写锚点：停手这么久后写一次。 */
const MOVE_COMMIT_MS = 180;

const ARROW_DELTA: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1]
};

type Viewport = { w: number; h: number };

/** 两块矩形隔着 gap 还碰得到（gap = 0 就是普通相交）。 */
function overlaps(a: Box, b: Box, gap = 0): boolean {
  return a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;
}

function overlapArea(a: Box, b: Box): number {
  const width = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}

function insideViewport(rect: Box, viewport: Viewport): boolean {
  return rect.x >= WIDGET_INSET && rect.y >= WIDGET_INSET && rect.x + rect.w <= viewport.w - WIDGET_INSET && rect.y + rect.h <= viewport.h - WIDGET_INSET;
}

/**
 * 把一块挂件挪到不压住 obstacle 的位置：下、上、右、左四个落点里，先比「压到 avoid 里那些的面积」（优先不叠到
 * 已经摆好的挂件上），再比位移，且整块仍留在视口内。哪边都放不下返回 null，调用方保留原位。
 * 整体摆位走 placeNear；这里只服务键盘一下一下挪的场景——要的是「挪一小步就避开」，不是跳到最佳空位。
 */
export function dodgeRect(rect: Box, obstacle: Box, viewport: Viewport, gap = WIDGET_GAP, avoid: readonly Box[] = []): Box | null {
  if (!overlaps(rect, obstacle, gap)) return rect;
  const candidates: Box[] = [
    { ...rect, y: obstacle.y + obstacle.h + gap },
    { ...rect, y: obstacle.y - gap - rect.h },
    { ...rect, x: obstacle.x + obstacle.w + gap },
    { ...rect, x: obstacle.x - gap - rect.w }
  ];
  let best: Box | null = null;
  let bestScore = Infinity;
  for (const candidate of candidates) {
    if (!insideViewport(candidate, viewport)) continue;
    const crowded = avoid.reduce((sum, other) => sum + overlapArea(candidate, other), 0);
    const score = crowded * 1000 + Math.hypot(candidate.x - rect.x, candidate.y - rect.y);
    if (score < bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}

/** rect 压着 blocks 多少：每块按 gap 外扩后再算重叠面积——隔着不到 gap 也算「挤」，完全让开才是 0。 */
function crowdedBy(rect: Box, blocks: readonly Box[], gap = WIDGET_GAP): number {
  return blocks.reduce((sum, block) => {
    const padded = { x: block.x - gap, y: block.y - gap, w: block.w + gap * 2, h: block.h + gap * 2 };
    return sum + overlapArea(rect, padded);
  }, 0);
}

/**
 * 摆位时要避让的一块浮层，带权重：压到编辑面板最糟（它就是用来编辑的，被盖住按钮就点不到），压到抽屉次之
 * （一关就恢复）。挂件互压另算两倍：两块都点不全，看着也像坏了。
 */
export interface Obstacle {
  rect: Box;
  weight: number;
}

const DRAWER_WEIGHT = 1;
const PALETTE_WEIGHT = 4;

/**
 * 给一块挂件挑落点。候选项：自然位置，贴着每一块浮层 / 已摆挂件的左侧、右侧、上方、下方，与它们左边 / 右边 /
 * 上边 / 下边对齐的位置，以及画布四角；整块必须留在画布内。
 * 先比「压着多少」（按权重：面板 4、抽屉 1、别的挂件 2），再比离自然位置多远——有不压任何人的位置就一定挑最近的那个，
 * 真放不下时返回压得最少的那个（多半就是自然位置，不会白挪）。
 */
export function placeNear(natural: Box, obstacles: readonly Obstacle[], widgets: readonly Box[], viewport: Viewport, gap = WIDGET_GAP): Box {
  const blocks = [...obstacles.map((obstacle) => obstacle.rect), ...widgets];
  const crowd = (rect: Box) => obstacles.reduce((sum, obstacle) => sum + obstacle.weight * crowdedBy(rect, [obstacle.rect], gap), 0) + 2 * crowdedBy(rect, widgets, gap);
  const xs = new Set<number>([natural.x, WIDGET_INSET, viewport.w - WIDGET_INSET - natural.w]);
  const ys = new Set<number>([natural.y, WIDGET_INSET, viewport.h - WIDGET_INSET - natural.h]);
  for (const block of blocks) {
    xs.add(block.x - gap - natural.w);
    xs.add(block.x + block.w + gap);
    xs.add(block.x);
    xs.add(block.x + block.w - natural.w);
    ys.add(block.y - gap - natural.h);
    ys.add(block.y + block.h + gap);
    ys.add(block.y);
    ys.add(block.y + block.h - natural.h);
  }
  let best = natural;
  let bestCrowded = insideViewport(natural, viewport) ? crowd(natural) : Infinity;
  let bestDistance = 0;
  for (const x of xs) {
    for (const y of ys) {
      const candidate: Box = { x, y, w: natural.w, h: natural.h };
      if (!insideViewport(candidate, viewport)) continue;
      const crowded = crowd(candidate);
      const distance = Math.hypot(x - natural.x, y - natural.y);
      if (crowded < bestCrowded || (crowded === bestCrowded && distance < bestDistance)) {
        best = candidate;
        bestCrowded = crowded;
        bestDistance = distance;
      }
    }
  }
  return best;
}

/** 每有一块挂件被压到就另记的一笔（约等于一块最小号挂件的面积）：三块全露、一块藏起，好过两块各露一半。 */
const COVERED_PENALTY = 15000;

/** 摆完还压着多少（与 placeNear 同一套权重，再加每块被压到的固定一笔），用来在面板的几个角、几种摆法里挑最好的。 */
function overlapLoad(boxes: readonly Box[], obstacles: readonly Obstacle[]): number {
  return boxes.reduce((sum, box, i) => {
    const crowded = obstacles.reduce((total, obstacle) => total + obstacle.weight * crowdedBy(box, [obstacle.rect]), 0) + 2 * crowdedBy(box, boxes.slice(0, i));
    return sum + crowded + (crowded > 0 ? COVERED_PENALTY : 0);
  }, 0);
}

/**
 * 把一组挂件的自然位置摆成互不遮挡、也不压障碍的落点。
 * 没有障碍时沿用 widgets-placement 的纵向推挤（靠角堆叠的语义不变）。
 * 有障碍（编辑面板、宿主已开的抽屉）时：自然位置谁都碰不到的先原样定下（绝不被挪），其余一块块用 placeNear 挑、
 * 后摆的避开先摆的。先后顺序影响结果（先摆的占了道，后摆的就没处站），所以按原顺序、高的先、矮的先、靠上的先
 * 各摆一遍，取摆完压得最少的一版。最后逐块再看一遍：还压着的，只有能挪到完全空的位置才挪
 * （不添新的重叠，有限步内停），画布真放不下就保持原位。
 */
export function arrangeWidgets(rects: Box[], obstacles: readonly Obstacle[], viewport: Viewport): Box[] {
  let out: Box[];
  if (obstacles.length) {
    const moving = (index: number) =>
      obstacles.some((obstacle) => overlaps(rects[index], obstacle.rect, WIDGET_GAP)) ||
      rects.some((other, k) => k !== index && overlaps(rects[index], other, WIDGET_GAP));
    const anchored = rects.map((_, index) => index).filter((index) => !moving(index));
    const rest = rects.map((_, index) => index).filter(moving);
    const orderings: Array<(a: number, b: number) => number> = [
      (a, b) => a - b,
      (a, b) => rects[b].h - rects[a].h || a - b,
      (a, b) => rects[a].h - rects[b].h || a - b,
      (a, b) => rects[a].y - rects[b].y || a - b
    ];
    out = rects;
    let bestLoad = Infinity;
    for (const ordering of orderings) {
      const placed: Box[] = [];
      const byIndex = new Map<number, Box>();
      for (const index of [...anchored, ...[...rest].sort(ordering)]) {
        const rect = anchored.includes(index) ? rects[index] : placeNear(rects[index], obstacles, placed, viewport);
        placed.push(rect);
        byIndex.set(index, rect);
      }
      const candidate = rects.map((_, index) => byIndex.get(index)!);
      const load = overlapLoad(candidate, obstacles);
      if (load < bestLoad) {
        bestLoad = load;
        out = candidate;
      }
    }
  } else {
    out = resolveWidgetCollisions(rects, viewport);
  }
  for (let pass = 0; pass <= out.length; pass += 1) {
    let moved = false;
    for (let i = 0; i < out.length; i += 1) {
      const others = out.filter((_, k) => k !== i);
      const blocks = [...obstacles.map((obstacle) => obstacle.rect), ...others];
      if (crowdedBy(out[i], blocks) === 0) continue;
      // 只接受「完全让开」的挪法：真放不下时宁可留着原样（抽屉、面板是瞬态的，关掉就恢复），不为了少压一点来回倒腾
      const candidate = placeNear(out[i], obstacles, others, viewport);
      if (crowdedBy(candidate, blocks) > 0) continue;
      out[i] = candidate;
      moved = true;
    }
    if (!moved) break;
  }
  return out;
}

/**
 * 编辑面板落哪个角：左上、右上、左下、右下依次试，取与「已在的挂件自然位置 + 已开的面板」重叠面积（带权重）
 * 最小的一个；并列为先试的优先。四个角都有挂件时挑被压面积最小的那块，被压到的再由 placeNear 让位。
 */
export function paletteCorners(size: { w: number; h: number }, viewport: Viewport): Box[] {
  return [
    { x: WIDGET_INSET, y: WIDGET_INSET, w: size.w, h: size.h },
    { x: viewport.w - WIDGET_INSET - size.w, y: WIDGET_INSET, w: size.w, h: size.h },
    { x: WIDGET_INSET, y: viewport.h - WIDGET_INSET - size.h, w: size.w, h: size.h },
    { x: viewport.w - WIDGET_INSET - size.w, y: viewport.h - WIDGET_INSET - size.h, w: size.w, h: size.h }
  ].map((rect) => ({ ...rect, x: Math.max(WIDGET_INSET, rect.x), y: Math.max(WIDGET_INSET, rect.y) }));
}

export function choosePaletteCorner(size: { w: number; h: number }, viewport: Viewport, avoid: Array<{ rect: Box; weight: number }>): Box {
  const candidates = paletteCorners(size, viewport);
  let best = candidates[0];
  let bestScore = Infinity;
  for (const candidate of candidates) {
    const score = avoid.reduce((sum, item) => sum + overlapArea(candidate, item.rect) * item.weight, 0);
    if (score < bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}

export class FloorplanWidgetLayer extends LitElement {
  static properties = {
    hass: { attribute: false },
    widgets: { attribute: false },
    data: { attribute: false },
    loading: { attribute: false },
    cameraStamp: { attribute: false },
    cameraStatus: { attribute: false },
    edit: { type: Boolean },
    viewMode: { attribute: false },
    roomNames: { attribute: false }
  };

  hass?: HomeAssistant;
  widgets: FloorplanWidget[] = [];
  data: WidgetData = { weather: null, forecast: [], media: [], cameras: [], energy: [], energyToday: null, events: [] };
  loading = false;
  cameraStamp = 0;
  cameraStatus: Record<string, CameraStatus> = {};
  edit = false;
  /** 自上次存盘以来改过：编辑面板才给出「取消」（没改过就不必让人多想一步）。 */
  dirty = false;
  viewMode: "2d" | "3d" = "2d";
  /** 区域 id → 户型图房间名（由宿主传入）；灯光挂件优先显示户型图里的房名。 */
  roomNames: Record<string, string> = {};
  /** 户型米制坐标 → 挂件层内像素；转出画面或不在当前楼层时返回 null（宿主提供）。 */
  projectPlan: ((floorId: string, x: number, y: number) => Point | null) | null = null;
  /** 挂件层内坐标 → 户型米制坐标（「钉在户型上」的反算）；宿主不提供时钉不住。 */
  toPlan: ((x: number, y: number) => { floorId: string; mx: number; my: number } | null) | null = null;

  static styles = widgetLayerStyles;

  connectedCallback(): void {
    super.connectedCallback();
    this.renderRoot.addEventListener("pointerdown", this.rememberPress, true);
    this.renderRoot.addEventListener("click", this.dropDraggedClick, true);
    // 挂件菜单开在挂件里面：点页面别处、按 Esc 都该收起，不能要求用户再点一次「…」
    document.addEventListener("pointerdown", this.onDocumentPointerDown, true);
    document.addEventListener("keydown", this.onDocumentKeydown, true);
    // 挂件内容会变高矮（日程加载完、天气回来、媒体开始播放）：尺寸缓存失效就重摆，停靠角不会悬空也不会压到邻块
    if (typeof ResizeObserver !== "undefined") {
      this.sizeObserver = new ResizeObserver(this.onWidgetResize);
      // 画布本身变高变矮（窗口缩放、侧栏收起）也要重摆：停靠角是按画布尺寸算的
      this.sizeObserver.observe(this);
    }
  }

  disconnectedCallback(): void {
    this.sizeObserver?.disconnect();
    this.sizeObserver = null;
    if (this.layoutFrame) cancelAnimationFrame(this.layoutFrame);
    this.renderRoot.removeEventListener("pointerdown", this.rememberPress, true);
    this.renderRoot.removeEventListener("click", this.dropDraggedClick, true);
    document.removeEventListener("pointerdown", this.onDocumentPointerDown, true);
    document.removeEventListener("keydown", this.onDocumentKeydown, true);
    if (this.resetTimer) clearTimeout(this.resetTimer);
    if (this.nudgeTimer) clearTimeout(this.nudgeTimer);
    if (this.moveTimer) clearTimeout(this.moveTimer);
    this.stopWatchPress?.();
    this.stopWatchPress = null;
    for (const timer of this.mountTimers) window.clearTimeout(timer);
    this.mountTimers.clear();
    super.disconnectedCallback();
  }

  private readonly onDocumentPointerDown = (event: PointerEvent): void => {
    if (!this.menuId) return;
    const inside = event
      .composedPath()
      .some((node) => node instanceof HTMLElement && (node.matches(".fw-menu, .fw-more") || !!node.closest(".fw-menu, .fw-more")));
    if (!inside) {
      this.menuId = null;
      this.requestUpdate();
    }
  };

  private readonly onDocumentKeydown = (event: KeyboardEvent): void => {
    if (event.key !== "Escape" || !this.menuId) return;
    this.menuId = null;
    this.requestUpdate();
  };

  /** 「恢复默认」是两步：第一下只是变色提醒，四秒内再点一下才真的恢复。 */
  private armReset(): void {
    if (this.resetArmed) {
      this.resetArmed = false;
      this.dispatchEvent(new CustomEvent("board-reset", { detail: {}, composed: true }));
      return;
    }
    this.resetArmed = true;
    this.requestUpdate();
    if (this.resetTimer) clearTimeout(this.resetTimer);
    this.resetTimer = setTimeout(() => {
      this.resetArmed = false;
      this.requestUpdate();
    }, 4000);
  }

  /** 每块挂件量出来的尺寸；只有首帧、挂件集变化或大小档变化时才重新量。 */
  /** 视口窄于 COMPACT_VIEWPORT_WIDTH：挂件改两列窄卡（见 widgetLayerStyles 的 :host([data-compact])）。 */
  private compact = false;
  private sizes = new Map<string, Box>();
  private remeasure = true;
  private drag: DragState | null = null;
  private menuId: string | null = null;
  /** 上一次摆位时开着的挂件菜单：换了挂件就重量一次（菜单开在挂件正下方，占位要算进去）。 */
  private menuIdAtLayout: string | null = null;
  /** 上一帧摆位时宿主的抽屉是否开着：用来认出「抽屉刚打开」这一刻 */
  private drawerWasOpen = false;
  /** 挂件菜单里的一句话提示（例如钉不住的原因）；换一块挂件或关菜单就清掉。 */
  private menuError = "";
  /** 开着菜单的挂件上下都放不下菜单：摆位时把菜单高度算进占位（见 fitMenu）。 */
  private menuNeedsRoom = false;
  /** 添加挂件面板停在哪一步："root" 选类型；"card" 选 HA 卡片；"custom" 填卡片 JSON。 */
  private palette: "root" | "card" | "custom" = "root";
  /** 「添加挂件」这一行是否展开：进编辑态默认收起，面板只占标题 + 这一行 + 一句提示，不挡户型。 */
  private paletteOpen = false;
  private presetId: string | null = null;
  /** 「恢复默认看板」已经点过第一下（等用户确认）。 */
  private resetArmed = false;
  private resetTimer: ReturnType<typeof setTimeout> | null = null;
  private draftEntity = "";
  private draftText = "";
  private draftError: string | null = null;
  private readonly paletteRef: Ref<HTMLElement> = createRef();
  /** 平时（非编辑态）按住挂件的起点：挪出 NUDGE_SLOP_PX 就提示「先点编辑挂件」。 */
  private nudgeShown = false;
  private nudgeTimer: ReturnType<typeof setTimeout> | null = null;
  /** 方向键挪挂件的回写定时器（连按时合并成一次）。 */
  private moveTimer: ReturnType<typeof setTimeout> | null = null;
  private stopWatchPress: (() => void) | null = null;
  private readonly mountTimers = new Set<number>();
  /** 这一次摆位时当作障碍的面板（宿主的看板抽屉、本层的编辑面板）：方向键挪挂件时同样绕开。 */
  private obstacles: Box[] = [];
  /** 已挂载的 HA 卡片元素（card 类型挂件用），hass 更新时要跟着喂。 */
  private cardElements = new Map<string, CardHost>();

  protected willUpdate(changed: PropertyValues): void {
    if (changed.has("widgets") || changed.has("edit")) {
      // 标题栏多出「…」按钮、挂件增删都会改尺寸：下一帧全部重量一遍
      this.remeasure = true;
    }
    // 宿主也可以直接结束编辑态（工具条的「完成」、取消）：面板、菜单、提示一并收掉
    if (changed.has("edit") && !this.edit) this.leaveEdit();
  }

  protected updated(): void {
    this.mountCards();
    this.layout(this.remeasure);
    this.remeasure = false;
    this.fitMenu();
    if (this.sizeObserver) {
      for (const el of this.renderRoot.querySelectorAll<HTMLElement>(".fw, .fw-palette")) this.sizeObserver.observe(el);
    }
  }

  /**
   * 菜单开在挂件下方会被画布裁掉时翻到上方；上方也放不下才让摆位给菜单让出高度（菜单高度随内容变，所以渲染后再量）。
   * 菜单本身在挂件里面绝对定位，上下放得下时挂件不用动。
   * 上下都放得下时挑不压编辑面板 / 抽屉的一侧：贴着面板的挂件，菜单翻上去会被面板盖住。
   */
  private fitMenu(): void {
    if (!this.edit || !this.menuId || this.compact) return;
    const el = this.renderRoot.querySelector<HTMLElement>(`.fw[data-id="${cssEscape(this.menuId)}"]`);
    const menu = el?.querySelector<HTMLElement>(".fw-menu");
    if (!el || !menu) return;
    const top = parseFloat(el.style.top) || 0;
    const height = menu.offsetHeight;
    const width = menu.offsetWidth;
    const x = (parseFloat(el.style.left) || 0) + menu.offsetLeft;
    const below = top + el.offsetHeight + height + WIDGET_INSET <= this.clientHeight;
    const fitsAbove = top - height - 8 >= 0;
    const blocked = (rect: Box) => this.obstacles.some((obstacle) => overlaps(rect, obstacle));
    const above =
      fitsAbove &&
      (!below ||
        (blocked({ x, y: top + el.offsetHeight, w: width, h: height }) && !blocked({ x, y: top - height - 8, w: width, h: height })));
    menu.classList.toggle("is-above", above);
    if (below || fitsAbove) {
      if (this.menuNeedsRoom) {
        this.menuNeedsRoom = false;
        this.layout();
      }
      return;
    }
    if (!this.menuNeedsRoom) {
      this.menuNeedsRoom = true;
      this.layout();
    }
  }

  private sizeObserver: ResizeObserver | null = null;
  private layoutFrame = 0;

  private readonly onWidgetResize = (entries: ResizeObserverEntry[]): void => {
    let changed = false;
    for (const entry of entries) {
      const el = entry.target as HTMLElement;
      const id = el.dataset.id;
      if (!id) {
        // 画布或编辑面板变了尺寸：没有缓存可比，直接重摆
        changed = true;
        continue;
      }
      const size = this.sizes.get(id);
      if (size && size.w === el.offsetWidth && size.h === el.offsetHeight) continue;
      this.sizes.set(id, { x: 0, y: 0, w: el.offsetWidth, h: el.offsetHeight });
      changed = true;
    }
    if (!changed || this.layoutFrame) return;
    // 同一帧里多块一起变，合并成一次重摆
    this.layoutFrame = requestAnimationFrame(() => {
      this.layoutFrame = 0;
      this.layout();
    });
  };

  private leaveEdit(): void {
    this.flushMove();
    this.menuId = null;
    this.menuError = "";
    this.palette = "root";
    this.paletteOpen = false;
    this.resetArmed = false;
    if (this.resetTimer) clearTimeout(this.resetTimer);
    this.nudgeShown = false;
    this.classList.remove("is-dragging");
  }

  /**
   * 已就位的挂件在页面坐标里的占位。宿主的选中浮层拿它当障碍：挂件叠在画布上时占着两角，
   * 浮层不躲就会盖住挂件。挂件排在画布下方（窄屏）时不占画布，返回空。
   */
  placedWidgetBoxes(): Box[] {
    if (this.compact) return [];
    const boxes: Box[] = [];
    for (const widget of this.visibleWidgets()) {
      const el = this.renderRoot.querySelector<HTMLElement>(`.fw[data-id="${cssEscape(widget.id)}"]`);
      if (!el || !el.dataset.placed) continue;
      const rect = el.getBoundingClientRect();
      boxes.push({ x: rect.left, y: rect.top, w: rect.width, h: rect.height });
    }
    return boxes;
  }

  /**
   * 重新摆放全部挂件。宿主在 2D 平移缩放、3D 相机变化后每帧调用；
   * 没有跟随户型的挂件、且尺寸没变时，只做一次很轻的遍历。
   */
  layout(forceMeasure = false): void {
    const vw = this.clientWidth;
    const vh = this.clientHeight;
    // 只拿宽度当门槛：窄屏里宿主排在画布下方，高度全靠挂件撑出来——此刻还是 0，
    // 连高度一起要求就永远进不了窄屏分支，挂件也就永远不会显示
    if (!(vw > 0)) return;
    const root = this.renderRoot;
    // 手机竖屏：挂件改成两列窄卡，四块默认挂件正好排成上下两排
    const compact = vw < COMPACT_VIEWPORT_WIDTH;
    // 画布偏窄（平板横屏）：展开的添加面板排三列，矮一截，挂件才挤得下
    this.toggleAttribute("data-narrow", !compact && vw < NARROW_VIEWPORT_WIDTH);
    if (compact !== this.compact) {
      this.compact = compact;
      forceMeasure = true;
      this.toggleAttribute("data-compact", compact);
    }
    if (compact) {
      // 窄屏：挂件排在画布下方（:host([data-compact]) 的两列栅格），没有摆位可算，
      //      只要把上一轮留下的 left / top 清掉并标记为已就位（样式靠它才显示）
      for (const widget of this.visibleWidgets()) {
        const el = root.querySelector<HTMLElement>(`.fw[data-id="${cssEscape(widget.id)}"]`);
        if (!el) continue;
        el.style.left = "";
        el.style.top = "";
        el.dataset.placed = "1";
      }
      return;
    }
    const force = forceMeasure || this.menuId !== this.menuIdAtLayout;
    this.menuIdAtLayout = this.menuId;
    const viewport: Viewport = { w: vw, h: vh };
    const placements: Array<{ el: HTMLElement; rect: Box }> = [];
    const docks = new Map<WidgetDock, Array<{ widget: FloorplanWidget; size: Box }>>();
    for (const widget of this.visibleWidgets()) {
      const el = root.querySelector<HTMLElement>(`.fw[data-id="${cssEscape(widget.id)}"]`);
      if (!el) continue;
      // 正在拖的那块跟着指针走，这一帧不归位
      if (this.drag?.id === widget.id) continue;
      let size = this.sizes.get(widget.id);
      if (!size || force) {
        size = { x: 0, y: 0, w: el.offsetWidth, h: el.offsetHeight };
        this.sizes.set(widget.id, size);
      }
      // 「挂件设置」开在挂件正下方：贴着视口下沿的挂件按「挂件 + 菜单」的整体占位去摆，菜单才不会被画布裁掉
      // 「挂件设置」默认开在挂件正下方、放不下就翻到正上方；上下都放不下（画布很矮）才按「挂件 + 菜单」的整体占位去摆
      const menu = this.edit && this.menuNeedsRoom && this.menuId === widget.id ? el.querySelector<HTMLElement>(".fw-menu") : null;
      const box: Box = menu ? { x: 0, y: 0, w: size.w, h: size.h + menu.offsetHeight } : size;
      if (widget.anchor.kind === "dock") {
        const group = docks.get(widget.anchor.dock) ?? [];
        group.push({ widget, size: box });
        docks.set(widget.anchor.dock, group);
        continue;
      }
      let rect: Box | null = null;
      if (widget.anchor.kind === "screen") {
        rect = clampToViewport({ x: widget.anchor.x * vw - box.w / 2, y: widget.anchor.y * vh - box.h / 2, w: box.w, h: box.h }, viewport);
      } else if (this.projectPlan) {
        const point = this.projectPlan(widget.anchor.floor_id, widget.anchor.x, widget.anchor.y);
        if (point) {
          // 贴在落点上方 16px：像一块立在户型里的牌子，不压住落点本身
          rect = clampToViewport({ x: point.x - box.w / 2, y: point.y - box.h - PLAN_LIFT_PX, w: box.w, h: box.h }, viewport);
        }
      }
      if (rect) placements.push({ el, rect });
      else el.removeAttribute("data-placed");
    }
    for (const [dock, group] of docks) {
      group.sort((a, b) => (a.widget.anchor as { order: number }).order - (b.widget.anchor as { order: number }).order);
      const points = stackInDock(
        dock,
        group.map((item) => item.size),
        viewport
      );
      group.forEach((item, index) => {
        const el = root.querySelector<HTMLElement>(`.fw[data-id="${cssEscape(item.widget.id)}"]`);
        if (el) placements.push({ el, rect: { x: points[index].x, y: points[index].y, w: item.size.w, h: item.size.h } });
      });
    }
    // 编辑面板挑最空的一个角落下（与挂件的自然位置、宿主已开的抽屉重叠最少），再把它和抽屉一起当作障碍：
    // 面板先占位，挂件绕开——任何挂件都不会被面板盖住，也就没有「看得见却拖不到」的死角
    const obstacles: Obstacle[] = [];
    const drawer = this.openDrawerRect();
    if (drawer) obstacles.push({ rect: drawer, weight: DRAWER_WEIGHT });
    const natural = placements.map((item) => item.rect);
    const palette = this.edit ? (this.paletteRef.value ?? null) : null;
    // 画布不宽时，抽屉加展开的添加面板会把挂件挤到没处站：抽屉刚打开那一刻把面板收回一条，想加挂件再点开就是
    const drawerJustOpened = Boolean(drawer) && !this.drawerWasOpen;
    this.drawerWasOpen = Boolean(drawer);
    if (palette && drawer && drawerJustOpened && this.paletteOpen && vw - drawer.w - palette.offsetWidth < 3 * WIDGET_INSET + MIN_WIDGET_ROOM) {
      this.paletteOpen = false;
      this.requestUpdate();
    }
    if (palette) {
      const size = { w: palette.offsetWidth, h: palette.offsetHeight };
      let corner = choosePaletteCorner(size, viewport, [
        ...obstacles.map((obstacle) => ({ rect: obstacle.rect, weight: 4 * obstacle.weight })),
        ...placements.map((item) => ({ rect: item.rect, weight: 1 }))
      ]);
      // 这个角压到挂件时，四个角各实摆一遍，取摆完还压着的面积最小的那个（光看自然位置会选到让不开的角）
      if (natural.some((rect) => overlaps(rect, corner, WIDGET_GAP))) {
        let bestLoad = Infinity;
        for (const candidate of paletteCorners(size, viewport)) {
          // 面板自己不能被抽屉盖住：压到抽屉的角不参与比较
          if (obstacles.some((obstacle) => overlaps(candidate, obstacle.rect))) continue;
          const trial: Obstacle[] = [...obstacles, { rect: candidate, weight: PALETTE_WEIGHT }];
          const load = overlapLoad(arrangeWidgets(natural, trial, viewport), trial);
          if (load < bestLoad) {
            bestLoad = load;
            corner = candidate;
          }
        }
      }
      palette.style.left = `${Math.round(corner.x)}px`;
      palette.style.top = `${Math.round(corner.y)}px`;
      palette.dataset.placed = "1";
      obstacles.push({ rect: corner, weight: PALETTE_WEIGHT });
    }
    this.obstacles = obstacles.map((obstacle) => obstacle.rect);
    const settled = arrangeWidgets(natural, obstacles, viewport);
    placements.forEach((item, index) => this.place(item.el, settled[index].x, settled[index].y));
  }

  /**
   * 宿主此刻开着的「家庭看板」抽屉在挂件层坐标系里的占位；没开返回 null。
   * 抽屉与挂件层都绝对定位在 .fp-viewport 里，offsetLeft / offsetTop 同一个基准，相减即可；
   * 读 offset 系而不是 getBoundingClientRect：抽屉进场是位移动画，前者量的是最终落点。
   */
  private openDrawerRect(): Box | null {
    const root = this.getRootNode();
    const drawer = root instanceof ShadowRoot ? root.querySelector<HTMLElement>(".fp-widgets") : null;
    if (!drawer || !drawer.offsetWidth) return null;
    // 抽屉的 offsetParent 是 .fp-viewport，挂件层的是外层卡片（两者只占同一块栅格区，并不互相包含），
    // 所以先把抽屉换到页面坐标再减去挂件层的左上角；抽屉自己的位移动画不进 offset 系，量到的是最终落点
    const anchor = drawer.offsetParent;
    if (!(anchor instanceof HTMLElement)) return null;
    const origin = this.getBoundingClientRect();
    const base = anchor.getBoundingClientRect();
    return {
      x: base.left - origin.left + drawer.offsetLeft,
      y: base.top - origin.top + drawer.offsetTop,
      w: drawer.offsetWidth,
      h: drawer.offsetHeight
    };
  }

  private place(el: HTMLElement, left: number, top: number): void {
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    el.dataset.placed = "1";
  }

  /** 当前视图下该出现的挂件：按 views 过滤；媒体挂件没东西在放时自动收起（编辑态除外）。 */
  private visibleWidgets(): FloorplanWidget[] {
    return this.widgets.filter((widget) => {
      if (!widget.views.includes(this.viewMode as WidgetViewMode)) return false;
      if (widget.type === "media" && !this.edit && !widget.entity_ids?.length && this.mediaItem(widget) === null) return false;
      return true;
    });
  }

  // ---------------- 渲染 ----------------

  protected render(): TemplateResult {
    return html`${this.nudgeShown ? html`<div class="fw-nudge" role="status">${localize(this.hass, "floorplan.widget_drag_locked")}</div>` : nothing}
      ${this.visibleWidgets().map((widget) => this.renderWidget(widget))}${this.edit ? this.renderPalette() : nothing}`;
  }

  private titleOf(widget: FloorplanWidget): string {
    if (widget.title) return widget.title;
    const key = widgetTitleKey(widget.type);
    if (key) return localize(this.hass, key);
    // 预设卡片用与添加面板相同的叫法（「实体磁贴」而不是 "tile"）；自定义卡片才露类型名
    const type = String(widget.card?.type ?? "");
    const preset = CARD_PRESETS.find((item) => item.build("").type === type);
    if (preset) return localize(this.hass, preset.titleKey);
    return type.startsWith("custom:") ? type.slice("custom:".length) : (type || localize(this.hass, "floorplan.widget_card"));
  }

  private renderWidget(widget: FloorplanWidget): TemplateResult {
    const menuOpen = this.edit && this.menuId === widget.id;
    const title = this.titleOf(widget);
    return html`<section
      class="fw fw-${widget.type} size-${widget.size}${this.edit ? " is-edit" : ""}"
      data-id=${widget.id}
      ?data-menu-open=${this.menuId === widget.id}
      aria-label=${title}
      tabindex=${this.edit ? "0" : nothing}
      aria-roledescription=${this.edit ? localize(this.hass, "floorplan.widget_movable") : nothing}
      aria-describedby=${this.edit ? "fw-drag-hint" : nothing}
      @pointerdown=${(event: PointerEvent) => this.dragStart(event, widget)}
      @pointermove=${(event: PointerEvent) => this.dragMove(event, widget)}
      @pointerup=${(event: PointerEvent) => this.dragEnd(event, widget)}
      @pointercancel=${(event: PointerEvent) => this.dragEnd(event, widget)}
      @keydown=${(event: KeyboardEvent) => this.widgetKeydown(event, widget)}
    >
      ${/* 编辑态标题栏只是把手（整块挂件都能拖）；平时它是个按钮：点开详情，键盘回车 / 空格同样生效 */ nothing}
      <header
        class="fw-head"
        role=${this.edit ? nothing : "button"}
        tabindex=${this.edit ? nothing : "0"}
        title=${!this.edit && this.canNudge() ? localize(this.hass, "floorplan.widget_drag_locked") : nothing}
        @click=${(event: MouseEvent) => this.headClick(event, widget)}
        @keydown=${(event: KeyboardEvent) => this.onRowKeydown(event, () => this.openWidget(widget))}
      >
        ${this.edit ? html`<ha-icon class="fw-grip" icon="mdi:drag" aria-hidden="true"></ha-icon>` : nothing}
        <ha-icon class="fw-icon" icon=${WIDGET_ICON[widget.type]}></ha-icon>
        <span class="fw-title">${title}</span>
        ${this.edit
          ? html`<button
              class="fw-more"
              aria-label=${localize(this.hass, "floorplan.widget_options")}
              aria-expanded=${menuOpen ? "true" : "false"}
              @pointerdown=${(event: PointerEvent) => event.stopPropagation()}
              @click=${(event: MouseEvent) => {
                event.stopPropagation();
                this.menuId = menuOpen ? null : widget.id;
                this.menuError = "";
                this.menuNeedsRoom = false;
                this.requestUpdate();
              }}
            >
              <ha-icon icon="mdi:dots-vertical"></ha-icon>
            </button>`
          : nothing}
      </header>
      ${/* 编辑态内容只是预览（半透明、点不动）：inert 同时把它移出 Tab 序，键盘也走不到那些此刻不该响应的按钮 */ nothing}
      <div class="fw-body" ?inert=${this.edit}>${this.renderBody(widget)}</div>
      ${menuOpen ? this.renderMenu(widget) : nothing}
    </section>`;
  }

  private renderBody(widget: FloorplanWidget): TemplateResult {
    const body = this.bodyFor(widget);
    if (body) return body;
    // 数据还在路上时说「正在读取」，别让人以为这块挂件是空的
    return html`<div class="fw-empty">${localize(this.hass, this.loading ? "widget.loading" : "floorplan.widget_no_data")}</div>`;
  }

  private bodyFor(widget: FloorplanWidget): TemplateResult | null {
    switch (widget.type) {
      case "weather":
        return this.renderWeather(widget);
      case "scenes":
        return this.renderScenes(widget);
      case "lights":
        return this.renderLights(widget);
      case "media":
        return this.renderMedia(widget);
      case "camera":
        return this.renderCamera(widget);
      case "energy":
        return this.renderEnergy(widget);
      case "events":
        return this.renderEvents(widget);
      case "security":
        return this.renderSecurity(widget);
      case "calendar":
        return this.renderCalendar(widget);
      case "card":
        return html`<div class="fw-card-slot" data-id=${widget.id}></div>
          <p class="fw-card-status is-loading">${localize(this.hass, "floorplan.card_loading")}</p>
          <p class="fw-card-status is-error">${localize(this.hass, "floorplan.card_load_failed")}</p>`;
      default:
        return null;
    }
  }

  private renderWeather(widget: FloorplanWidget): TemplateResult | null {
    const now = this.data.weather;
    if (!now) return null;
    const today = this.data.forecast[0];
    const rows =
      widget.size === "s"
        ? nothing
        : html`<div class="fw-forecast">
            ${this.data.forecast.slice(0, widget.size === "m" ? 4 : 5).map((day) => {
              const date = new Date(day.datetime);
              return html`<div class="fw-day">
                <small>${Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(this.hass?.locale?.language ?? undefined, { weekday: "short" })}</small>
                <ha-icon icon=${weatherIcon(day.condition)}></ha-icon>
                <b>${day.high ?? "--"}°</b><span>${day.low ?? "--"}°</span>
              </div>`;
            })}
          </div>`;
    const unit = temperatureSymbol(now.unit);
    return html`<div class="fw-now">
        <ha-icon icon=${weatherIcon(now.condition)}></ha-icon>
        <b>${now.temperature ?? "--"}${unit}</b>
        <span>${stateText(this.hass, now.condition)}</span>
        ${now.demo
          ? html`<span class="fw-demo" title=${localize(this.hass, "floorplan.weather_demo_hint")}>${localize(this.hass, "floorplan.weather_demo_tag")}</span>`
          : nothing}
        ${today?.high != null ? html`<small>${today.high}° / ${today.low ?? "--"}°</small>` : nothing}
      </div>${rows}`;
  }

  private scenes(): Array<{ entityId: string; name: string }> {
    const states = this.hass?.states ?? {};
    return Object.keys(states)
      .filter((entityId) => entityId.startsWith("scene."))
      .map((entityId) => ({ entityId, name: String(states[entityId].attributes.friendly_name ?? entityId.slice(6)) }))
      .sort((a, b) => a.name.localeCompare(b.name, "zh-Hans-CN"));
  }

  private renderScenes(widget: FloorplanWidget): TemplateResult | null {
    const scenes = this.scenes().slice(0, ROW_LIMIT[widget.size]);
    if (!scenes.length) return null;
    return html`<div class="fw-chips">
      ${scenes.map(
        (scene) => html`<button class="fw-chip" title=${scene.name} data-entity-id=${scene.entityId} @click=${() => this.runScene(scene.entityId)}>
          <ha-icon icon="mdi:star-four-points-outline"></ha-icon><span>${scene.name}</span>
        </button>`
      )}
    </div>`;
  }

  /** 房间 → 灯：先看实体自己关联的区域，再看所属设备的区域。 */
  private roomLights(): Array<{ areaId: string; name: string; lights: string[]; on: number }> {
    const hass = this.hass as (HomeAssistant & HassRegistries) | undefined;
    const states = hass?.states ?? {};
    const entityArea = (entityId: string): string | null => {
      const entry = hass?.entities?.[entityId];
      if (entry?.area_id) return entry.area_id;
      const device = entry?.device_id ? hass?.devices?.[entry.device_id] : undefined;
      return device?.area_id ?? null;
    };
    const byArea = new Map<string, string[]>();
    for (const entityId of Object.keys(states)) {
      if (!entityId.startsWith("light.")) continue;
      const areaId = entityArea(entityId);
      if (!areaId) continue;
      byArea.set(areaId, [...(byArea.get(areaId) ?? []), entityId]);
    }
    const areas = areaEntries(hass);
    return [...byArea.entries()]
      .map(([areaId, lights]) => ({
        areaId,
        name: this.roomNames?.[areaId] || areas.find((area) => area.area_id === areaId)?.name || areaId,
        lights,
        on: lights.filter((entityId) => states[entityId]?.state === "on").length
      }))
      .sort((a, b) => b.on - a.on || a.name.localeCompare(b.name, "zh-Hans-CN"));
  }

  private renderLights(widget: FloorplanWidget): TemplateResult | null {
    const rooms = this.roomLights().slice(0, ROW_LIMIT[widget.size]);
    if (!rooms.length) return null;
    return html`<div class="fw-rows">
      ${rooms.map((room) => {
        const on = room.on > 0;
        return html`<div
          class="fw-row"
          role="button"
          tabindex="0"
          aria-pressed=${on ? "true" : "false"}
          data-area-id=${room.areaId}
          @click=${() => this.toggleRoom(room.lights, on)}
          @keydown=${(event: KeyboardEvent) => this.onRowKeydown(event, () => this.toggleRoom(room.lights, on))}
        >
          <span class="fw-dot${on ? " is-on" : ""}"><ha-icon icon="mdi:lightbulb-outline"></ha-icon></span>
          <span class="fw-line"><b>${room.name}</b><small>${localize(this.hass, on ? "floorplan.room_lights_on" : "floorplan.room_lights_off", { count: room.on })}</small></span>
          <span class="fw-power${on ? " is-on" : ""}" aria-hidden="true">
            <ha-icon icon=${on ? "mdi:power" : "mdi:power-standby"}></ha-icon>
          </span>
        </div>`;
      })}
    </div>`;
  }

  /** 行能聚焦就得能用键盘触发：回车 / 空格等同于点击（div 不会自己响应）。 */
  private onRowKeydown(event: KeyboardEvent, run: () => void): void {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    run();
  }

  private mediaItem(widget: FloorplanWidget): MediaItem | null {
    const wanted = widget.entity_ids?.[0];
    return this.data.media.find((item) => item.entityId === wanted) ?? this.data.media[0] ?? null;
  }

  private renderMedia(widget: FloorplanWidget): TemplateResult | null {
    const item = this.mediaItem(widget);
    if (!item) return null;
    const paused = item.state !== "playing";
    return html`<div class="fw-media">
      <div class="fw-media-art">${item.picture ? html`<img src=${item.picture} alt="" />` : html`<ha-icon icon="mdi:music-note"></ha-icon>`}</div>
      <div class="fw-line">
        <b>${item.title}</b>
        <small>${item.name}</small>
      </div>
      <div class="fw-media-actions">
        <button class="fw-btn" aria-label=${localize(this.hass, "floorplan.widget_media_prev")} @click=${() => this.call(item.entityId, { domain: "media_player", service: "media_previous_track" })}>
          <ha-icon icon="mdi:skip-previous"></ha-icon>
        </button>
        <button class="fw-btn is-accent" aria-label=${localize(this.hass, paused ? "floorplan.widget_media_play" : "floorplan.widget_media_pause")} @click=${() => this.call(item.entityId, { domain: "media_player", service: "media_play_pause" })}>
          <ha-icon icon=${paused ? "mdi:play" : "mdi:pause"}></ha-icon>
        </button>
        <button class="fw-btn" aria-label=${localize(this.hass, "floorplan.widget_media_next")} @click=${() => this.call(item.entityId, { domain: "media_player", service: "media_next_track" })}>
          <ha-icon icon="mdi:skip-next"></ha-icon>
        </button>
      </div>
    </div>`;
  }

  private cameraItem(widget: FloorplanWidget): CameraItem | null {
    const wanted = widget.entity_ids?.[0];
    return this.data.cameras.find((item) => item.entityId === wanted) ?? this.data.cameras[0] ?? null;
  }

  private renderCamera(widget: FloorplanWidget): TemplateResult | null {
    const item = this.cameraItem(widget);
    if (!item) return null;
    const status = this.cameraStatus[item.entityId] ?? "loading";
    if (status !== "ok") {
      return html`<div class="fw-camera is-${status}">
        <ha-icon icon=${status === "error" ? "mdi:cctv-off" : "mdi:progress-clock"}></ha-icon>
        <span>${status === "error" ? localize(this.hass, "floorplan.widget_camera_error") : localize(this.hass, "floorplan.widget_camera_loading")}</span>
      </div>`;
    }
    return html`<div class="fw-camera">
      <img
        src=${item.src}
        alt=${item.name}
        @error=${() => this.setCameraStatus(item.entityId, "error")}
      />
    </div>`;
  }

  private setCameraStatus(entityId: string, status: CameraStatus): void {
    if (this.cameraStatus[entityId] === status) return;
    this.dispatchEvent(new CustomEvent("board-camera-status", { detail: { entityId, status } }));
  }

  private renderEnergy(widget: FloorplanWidget): TemplateResult | null {
    const today = this.data.energyToday;
    const items = this.data.energy.slice(0, widget.size === "s" ? 1 : 3);
    if (today === null && !items.length) return null;
    return html`<div class="fw-energy">
      <div class="fw-big">
        <b>${today === null ? "--" : today.toFixed(1)}</b><small>${today === null ? "" : "kWh"}</small>
        <span>${localize(this.hass, "floorplan.widget_energy_today")}</span>
      </div>
      ${items.length
        ? html`<div class="fw-rows">
            ${items.map((item) => this.renderEnergyRow(item))}
          </div>`
        : nothing}
    </div>`;
  }

  private renderEnergyRow(item: EnergyItem): TemplateResult {
    return html`<div class="fw-row is-static">
      <span class="fw-dot"><ha-icon icon="mdi:lightning-bolt"></ha-icon></span>
      <span class="fw-line"><b>${item.name}</b><small>${item.value} ${item.unit}</small></span>
    </div>`;
  }

  private renderEvents(widget: FloorplanWidget): TemplateResult | null {
    const events = this.data.events.slice(0, ROW_LIMIT[widget.size]);
    if (!events.length) return null;
    return html`<div class="fw-rows">
      ${events.map((event) => this.renderEventRow(event))}
    </div>`;
  }

  private renderEventRow(event: LogEvent): TemplateResult {
    return html`<div class="fw-row is-static">
      <span class="fw-dot"><ha-icon icon=${eventIcon(event.entityId)}></ha-icon></span>
      <span class="fw-line"><b>${event.name}</b><small>${[event.message, relativeTime(this.hass, event.when, Date.now())].filter(Boolean).join(" · ")}</small></span>
    </div>`;
  }

  private renderSecurity(widget: FloorplanWidget): TemplateResult | null {
    const states = this.hass?.states ?? {};
    const people = Object.keys(states).filter((entityId) => entityId.startsWith("person."));
    const home = people.filter((entityId) => states[entityId].state === "home").length;
    const locks = Object.keys(states).filter((entityId) => entityId.startsWith("lock."));
    const locked = locks.filter((entityId) => states[entityId].state === "locked").length;
    const alarm = Object.keys(states).find((entityId) => entityId.startsWith("alarm_control_panel."));
    if (!people.length && !locks.length && !alarm) return null;
    return html`<div class="fw-rows">
      ${people.length
        ? html`<div class="fw-row is-static">
            <span class="fw-dot${home ? " is-on" : ""}"><ha-icon icon="mdi:account-group"></ha-icon></span>
            <span class="fw-line"><b>${localize(this.hass, "floorplan.widget_people_home", { count: home })}</b><small>${people.length - home ? localize(this.hass, "floorplan.widget_people_away", { count: people.length - home }) : ""}</small></span>
          </div>`
        : nothing}
      ${locks.length
        ? html`<div class="fw-row is-static">
            <span class="fw-dot${locked === locks.length ? " is-on" : ""}"><ha-icon icon="mdi:door-closed-lock"></ha-icon></span>
            <span class="fw-line"><b>${localize(this.hass, "floorplan.widget_locks", { locked, total: locks.length })}</b></span>
          </div>`
        : nothing}
      ${alarm
        ? html`<div class="fw-row is-static" role="button" tabindex="0" data-entity-id=${alarm} @click=${() => this.openMoreInfo(alarm)} @keydown=${(event: KeyboardEvent) => this.onRowKeydown(event, () => this.openMoreInfo(alarm))}>
            <span class="fw-dot"><ha-icon icon="mdi:shield-home-outline"></ha-icon></span>
            <span class="fw-line"><b>${states[alarm].attributes.friendly_name ?? alarm.slice("alarm_control_panel.".length)}</b><small>${stateText(this.hass, states[alarm].state)}</small></span>
          </div>`
        : nothing}
    </div>`;
  }

  private renderCalendar(widget: FloorplanWidget): TemplateResult | null {
    const states = this.hass?.states ?? {};
    const rows = Object.keys(states)
      .filter((entityId) => entityId.startsWith("calendar.") && states[entityId].state !== "off")
      .map((entityId) => {
        const attributes = states[entityId].attributes;
        const start = typeof attributes.start_time === "string" ? attributes.start_time : "";
        const allDay = attributes.all_day === true;
        const time = allDay || !start ? "" : new Date(start).toLocaleTimeString(this.hass?.locale?.language ?? undefined, { hour: "2-digit", minute: "2-digit" });
        return { entityId, start, name: String(attributes.friendly_name ?? entityId.slice(9)), message: states[entityId].state, time };
      })
      .sort((a, b) => a.start.localeCompare(b.start))
      .slice(0, ROW_LIMIT[widget.size]);
    if (!rows.length) return null;
    return html`<div class="fw-rows">
      ${rows.map(
        (row) => html`<div class="fw-row is-static">
          <span class="fw-dot"><ha-icon icon="mdi:calendar"></ha-icon></span>
          <span class="fw-line"><b>${row.message}</b><small>${row.name}${row.time ? ` · ${row.time}` : ""}</small></span>
        </div>`
      )}
    </div>`;
  }

  // ---------------- 编辑态：面板 / 菜单 ----------------

  private renderPalette(): TemplateResult {
    return html`<div class="fw-palette" role="dialog" aria-label=${localize(this.hass, "floorplan.board_edit")}
      ${ref(this.paletteRef)}
    >
      <header class="fw-palette-head">
        <b>${localize(this.hass, "floorplan.board_edit")}</b>
        <div class="fw-palette-actions">
          ${this.dirty
            ? html`<button
                class="fw-btn is-text"
                @click=${() => this.dispatchEvent(new CustomEvent("board-cancel", { detail: {}, composed: true }))}
              >
                ${localize(this.hass, "floorplan.board_cancel")}
              </button>`
            : nothing}
          <button class="fw-btn is-accent is-wide" @click=${() => this.emitEdit(false)}>${localize(this.hass, "floorplan.board_done")}</button>
        </div>
      </header>
      <button
        class="fw-palette-toggle"
        aria-expanded=${this.paletteOpen ? "true" : "false"}
        aria-controls="fw-widget-picker"
        @click=${() => {
          this.paletteOpen = !this.paletteOpen;
          this.requestUpdate();
        }}
      >
        <ha-icon icon="mdi:plus"></ha-icon><span>${localize(this.hass, "floorplan.board_add")}</span
        ><ha-icon class="fw-chevron" icon="mdi:chevron-down"></ha-icon>
      </button>
      ${this.paletteOpen
        ? html`<div class="fw-palette-picker" id="fw-widget-picker">
            ${this.palette === "card" ? this.renderCardPicker() : this.palette === "custom" ? this.renderCustomPicker() : this.renderTypePicker()}
          </div>`
        : nothing}
      <p class="fw-palette-hint" id="fw-drag-hint">
        ${localize(this.hass, this.compact ? "floorplan.widget_drag_hint_compact" : "floorplan.widget_drag_hint")}
      </p>
    </div>`;
  }

  private renderTypePicker(): TemplateResult {
    return html`<div class="fw-palette-title">${localize(this.hass, "floorplan.board_add")}</div>
      <div class="fw-palette-grid">
        ${BUILTIN_TYPES.map(
          (type) => html`<button class="fw-chip" data-widget-type=${type} @click=${() => this.addWidget(type)}>
            <ha-icon icon=${WIDGET_ICON[type]}></ha-icon><span>${localize(this.hass, `floorplan.widget_${type}` as TranslationKey)}</span>
          </button>`
        )}
        <button
          class="fw-chip"
          @click=${() => {
            this.palette = "card";
            this.presetId = CARD_PRESETS[0].id;
            this.draftError = null;
            this.requestUpdate();
          }}
        >
          <ha-icon icon="mdi:card-plus-outline"></ha-icon><span>${localize(this.hass, "floorplan.card_add")}</span>
        </button>
        <button
          class="fw-chip"
          @click=${() => {
            this.palette = "custom";
            this.draftError = null;
            this.requestUpdate();
          }}
        >
          <ha-icon icon="mdi:code-json"></ha-icon><span>${localize(this.hass, "floorplan.card_custom")}</span>
        </button>
      </div>
      <button class="fw-palette-reset${this.resetArmed ? " is-armed" : ""}" @click=${() => this.armReset()}>
        ${localize(this.hass, this.resetArmed ? "floorplan.board_reset_confirm" : "floorplan.board_reset")}
      </button>`;
  }

  /** 某种 HA 卡片能选的实体：按域过滤，名字用 friendly_name。 */
  private pickerEntities(preset: CardPreset): string[] {
    const states = this.hass?.states ?? {};
    const domains: string[] =
      preset.id === "thermostat"
        ? ["climate"]
        : preset.id === "media"
          ? ["media_player"]
          : preset.id === "calendar"
            ? ["calendar"]
            : preset.id === "history" || preset.id === "gauge"
              ? ["sensor", "binary_sensor"]
              : ["light", "switch", "fan", "cover", "climate", "lock", "media_player", "scene", "script", "vacuum", "humidifier", "input_boolean", "sensor", "binary_sensor"];
    return Object.keys(states)
      .filter((entityId) => {
        const domain = entityId.split(".")[0] ?? "";
        return domains.includes(domain) && states[entityId].state !== "unavailable";
      })
      .sort((a, b) => this.entityLabel(a).localeCompare(this.entityLabel(b), "zh-Hans-CN"));
  }

  private entityLabel(entityId: string): string {
    const friendly = this.hass?.states?.[entityId]?.attributes.friendly_name;
    return typeof friendly === "string" && friendly ? `${friendly} · ${entityId}` : entityId;
  }

  private renderCardPicker(): TemplateResult {
    const preset = CARD_PRESETS.find((item) => item.id === this.presetId) ?? CARD_PRESETS[0];
    const entities = this.pickerEntities(preset);
    return html`<div class="fw-palette-title">
        <button class="fw-back" aria-label=${localize(this.hass, "floorplan.board_back")} @click=${() => this.backToTypes()}>‹</button>
        ${localize(this.hass, "floorplan.card_add")}
      </div>
      <div class="fw-palette-grid">
        ${CARD_PRESETS.map(
          (item) => html`<button
            class="fw-chip${item.id === preset.id ? " is-active" : ""}"
            data-preset=${item.id}
            @click=${() => {
              this.presetId = item.id;
              this.draftError = null;
              this.requestUpdate();
            }}
          >
            <ha-icon icon=${item.icon}></ha-icon><span>${localize(this.hass, item.titleKey)}</span>
          </button>`
        )}
      </div>
      ${preset.pick === "entity"
        ? html`<label class="fw-field">
            <span>${localize(this.hass, "floorplan.widget_entity")}</span>
            <select .value=${this.draftEntity} @change=${(event: Event) => (this.draftEntity = (event.target as HTMLSelectElement).value)}>
              ${entities.map((entityId) => html`<option value=${entityId}>${this.entityLabel(entityId)}</option>`)}
            </select>
          </label>`
        : html`<label class="fw-field">
            <span>${localize(this.hass, "floorplan.card_text")}</span>
            <textarea rows="4" .value=${this.draftText} @input=${(event: Event) => (this.draftText = (event.target as HTMLTextAreaElement).value)}></textarea>
          </label>`}
      ${this.draftError ? html`<p class="fw-palette-error" role="alert">${this.draftError}</p>` : nothing}
      <button class="fw-btn is-accent is-wide" @click=${() => this.addPresetCard(preset, entities)}>
        ${localize(this.hass, "floorplan.board_add")}
      </button>`;
  }

  private renderCustomPicker(): TemplateResult {
    return html`<div class="fw-palette-title">
        <button class="fw-back" aria-label=${localize(this.hass, "floorplan.board_back")} @click=${() => this.backToTypes()}>‹</button>
        ${localize(this.hass, "floorplan.card_custom")}
      </div>
      <label class="fw-field">
        <span>${localize(this.hass, "floorplan.card_json")}</span>
        <textarea class="fw-json" rows="7" .value=${this.draftText} @input=${(event: Event) => (this.draftText = (event.target as HTMLTextAreaElement).value)}></textarea>
      </label>
      ${this.draftError ? html`<p class="fw-palette-error" role="alert">${this.draftError}</p>` : nothing}
      <button class="fw-btn is-accent is-wide" @click=${() => this.addCustomCard()}>
        ${localize(this.hass, "floorplan.board_add")}
      </button>`;
  }

  private backToTypes(): void {
    this.palette = "root";
    this.draftError = null;
    this.requestUpdate();
  }

  /** 新挂件放进最空的一个角；四个角都有人了就放视口中间。落点即使撞上编辑面板或抽屉，摆位时也会被让到面板旁边。 */
  private addWidget(type: FloorplanWidgetType, card?: Record<string, unknown>): void {
    const docks: WidgetDock[] = ["top-right", "bottom-right", "bottom-left", "top-left"];
    const dock =
      docks.find((candidate) => !this.widgets.some((widget) => widget.anchor.kind === "dock" && widget.anchor.dock === candidate)) ??
      null;
    const widget: FloorplanWidget = {
      id: nextWidgetId(type, this.widgets),
      type,
      size: type === "weather" || type === "media" || type === "energy" ? "s" : "m",
      views: ["2d", "3d"],
      anchor: dock ? { kind: "dock", dock, order: 0 } : { kind: "screen", x: 0.5, y: 0.5 }
    };
    if (card) widget.card = card;
    this.emitWidgets([...this.widgets, widget]);
  }

  private addPresetCard(preset: CardPreset, entities: string[]): void {
    if (preset.pick === "entity") {
      const entity = this.draftEntity && entities.includes(this.draftEntity) ? this.draftEntity : (entities[0] ?? "");
      if (!entity) {
        this.draftError = localize(this.hass, "floorplan.card_no_entity");
        this.requestUpdate();
        return;
      }
      this.addWidget("card", preset.build(entity));
      return;
    }
    const content = this.draftText.trim();
    if (!content) {
      this.draftError = localize(this.hass, "floorplan.card_no_text");
      this.requestUpdate();
      return;
    }
    this.addWidget("card", preset.build(content));
  }

  private addCustomCard(): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(this.draftText);
    } catch {
      parsed = null;
    }
    const record = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
    if (!record || typeof record.type !== "string" || !record.type.trim()) {
      this.draftError = localize(this.hass, "floorplan.card_bad_json");
      this.requestUpdate();
      return;
    }
    this.addWidget("card", record);
  }

  private renderMenu(widget: FloorplanWidget): TemplateResult {
    const views = widget.views;
    const pinned = widget.anchor.kind === "plan";
    return html`<div class="fw-menu" role="group" aria-label=${localize(this.hass, "floorplan.widget_options")}>
      <div class="fw-menu-row">
        <span>${localize(this.hass, "floorplan.widget_size")}</span>
        <div class="fw-seg" role="group">
          ${(["s", "m", "l"] as WidgetSize[]).map(
            (size) => html`<button
              class="fw-seg-btn${widget.size === size ? " is-active" : ""}"
              aria-pressed=${widget.size === size ? "true" : "false"}
              @click=${() => this.patchWidget(widget.id, { size })}
            >
              ${localize(this.hass, `floorplan.widget_size_${size}` as TranslationKey)}
            </button>`
          )}
        </div>
      </div>
      <div class="fw-menu-row">
        <span>${localize(this.hass, "floorplan.widget_views")}</span>
        <div class="fw-seg" role="group">
          ${(["2d", "3d"] as WidgetViewMode[]).map((view) => {
            const on = views.includes(view);
            return html`<button
              class="fw-seg-btn${on ? " is-active" : ""}"
              aria-pressed=${on ? "true" : "false"}
              @click=${() => {
                const next = on ? views.filter((item) => item !== view) : [...views, view];
                if (next.length) this.patchWidget(widget.id, { views: next });
              }}
            >
              ${localize(this.hass, `floorplan.widget_view_${view}` as TranslationKey)}
            </button>`;
          })}
        </div>
      </div>
      <button class="fw-menu-pin" aria-pressed=${pinned} @click=${() => this.togglePin(widget)}>
        <ha-icon icon=${pinned ? "mdi:pin" : "mdi:pin-outline"}></ha-icon
        >${localize(this.hass, pinned ? "floorplan.widget_unpin" : "floorplan.widget_pin" as TranslationKey)}
      </button>
      ${this.menuError ? html`<p class="fw-menu-error" role="status">${this.menuError}</p>` : nothing}
      <button class="fw-menu-remove" @click=${() => this.removeWidget(widget.id)}>
        <ha-icon icon="mdi:trash-can-outline"></ha-icon>${localize(this.hass, "floorplan.widget_remove")}
      </button>
    </div>`;
  }

  /**
   * 钉在户型上 / 取消跟随。钉的时候按挂件现在在屏幕上的位置反算出户型坐标：以后平移、缩放、
   * 转到立体视图，它都跟着户型里的那个点走。反算不出（点在户型范围外）就只在菜单里说明原因。
   */
  private togglePin(widget: FloorplanWidget): void {
    const placed = this.placedRect(widget.id);
    if (widget.anchor.kind === "plan") {
      const anchor: WidgetAnchor = placed
        ? { kind: "screen", x: three(placed.x + placed.w / 2, this.clientWidth), y: three(placed.y + placed.h / 2, this.clientHeight) }
        : { kind: "screen", x: 0.5, y: 0.5 };
      this.patchWidget(widget.id, { anchor });
      return;
    }
    const plan = placed ? this.toPlan?.(placed.x + placed.w / 2, placed.y + placed.h + PLAN_LIFT_PX) : null;
    if (!plan) {
      this.setMenuError(localize(this.hass, "floorplan.widget_pin_failed" as TranslationKey));
      return;
    }
    this.setMenuError("");
    this.patchWidget(widget.id, { anchor: { kind: "plan", floor_id: plan.floorId, x: round3(plan.mx), y: round3(plan.my) } });
  }

  /** 菜单里多一行提示就多占一行高：下一帧按新的整体占位重摆，贴着下沿的挂件不会因此被裁。 */
  private setMenuError(text: string): void {
    if (this.menuError === text) return;
    this.menuError = text;
    this.remeasure = true;
    this.requestUpdate();
  }

  /** 挂件此刻在层内的位置（样式里的 left/top + 量出来的宽高）；还没摆过返回 null。 */
  private placedRect(id: string): Box | null {
    const el = this.renderRoot.querySelector<HTMLElement>(`.fw[data-id="${cssEscape(id)}"]`);
    const size = this.sizes.get(id);
    if (!el || !size || el.dataset.placed !== "1") return null;
    const left = parseFloat(el.style.left || "");
    const top = parseFloat(el.style.top || "");
    if (!Number.isFinite(left) || !Number.isFinite(top)) return null;
    return { x: left, y: top, w: size.w, h: size.h };
  }

  private patchWidget(id: string, patch: Partial<FloorplanWidget>): void {
    this.emitWidgets(this.widgets.map((widget) => (widget.id === id ? { ...widget, ...patch } : widget)));
  }

  private removeWidget(id: string): void {
    this.menuId = null;
    this.cardElements.delete(id);
    this.emitWidgets(this.widgets.filter((widget) => widget.id !== id));
  }

  private emitWidgets(widgets: FloorplanWidget[]): void {
    this.dispatchEvent(new CustomEvent("board-change", { detail: { widgets }, composed: true }));
  }

  private emitEdit(edit: boolean): void {
    this.menuId = null;
    this.palette = "root";
    this.paletteOpen = false;
    this.flushMove();
    this.dispatchEvent(new CustomEvent("board-edit", { detail: { edit }, composed: true }));
  }

  // ---------------- 拖动 ----------------

  /** 在这块挂件上面按下算不算「想拖挂件」：挂件设置里的按钮、「…」自己有动作，在它们上面起手不算。 */
  private isControl(target: EventTarget | null): boolean {
    return !!((target as Element | null)?.closest?.(".fw-menu, .fw-more, button, a, input, select, textarea, [role='button']"));
  }

  /** 编辑态整块挂件都是把手（标题、内容都行）：按下即记起点，挪出 4px 才算开始拖。 */
  private dragStart(event: PointerEvent, widget: FloorplanWidget): void {
    // 窄屏里挂件跟着内容排，没有摆位可拖：增删、恢复默认照常可用
    if (this.compact) return;
    const el = (event.currentTarget as HTMLElement).closest<HTMLElement>(".fw");
    if (!el) return;
    if (!this.edit) {
      // 平时不开放拖动（要和平移户型、点挂件里的按钮分开）：按住挪远了就提示「先点编辑挂件」。
      // 挂件没有捕获指针，指针一移出挂件就收不到 move / up，所以这一次按压挂在 window 上看。
      // 标题栏平时是 role=button（键盘可点），不算「控件」：用户最先就是去抓它
      const onHead = !!(event.target as Element | null)?.closest?.(".fw-head");
      if (this.isControl(event.target) && !onHead) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      this.watchPress(event);
      return;
    }
    if (this.isControl(event.target)) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    this.menuId = null;
    this.drag = {
      id: widget.id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      // 起点取挂件当前真实位置（sizes 只记量出来的宽高，不记位置）
      left: parseFloat(el.style.left) || 0,
      top: parseFloat(el.style.top) || 0,
      moved: false
    };
    // 拖动过程中不断读 offsetLeft 逼浏览器回流，所以先记下尺寸
    this.dragSize = { w: el.offsetWidth, h: el.offsetHeight };
    el.setPointerCapture?.(event.pointerId);
    this.requestUpdate();
  }

  private dragSize: { w: number; h: number } = { w: 0, h: 0 };

  private dragMove(event: PointerEvent, widget: FloorplanWidget): void {
    const drag = this.drag;
    if (!drag || drag.id !== widget.id) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      this.dragSize = this.sizes.get(widget.id) ?? this.dragSize;
    }
    const el = this.renderRoot.querySelector<HTMLElement>(`.fw[data-id="${cssEscape(widget.id)}"]`);
    if (!el) return;
    el.classList.add("is-dragging");
    this.classList.add("is-dragging");
    const rect = clampToViewport(
      { x: drag.left + dx, y: drag.top + dy, w: this.dragSize.w, h: this.dragSize.h },
      { w: this.clientWidth, h: this.clientHeight }
    );
    this.place(el, rect.x, rect.y);
    event.preventDefault();
  }

  private dragEnd(event: PointerEvent, widget: FloorplanWidget): void {
    const drag = this.drag;
    if (!drag || drag.id !== widget.id) return;
    this.drag = null;
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
    this.classList.remove("is-dragging");
    const el = this.renderRoot.querySelector<HTMLElement>(`.fw[data-id="${cssEscape(widget.id)}"]`);
    el?.classList.remove("is-dragging");
    if (!drag.moved) return;
    // 落点按挂件松手时的真实位置算，不是按下时的起点
    const rect: Box = {
      x: parseFloat(el?.style.left || "") || drag.left,
      y: parseFloat(el?.style.top || "") || drag.top,
      w: this.dragSize.w,
      h: this.dragSize.h
    };
    // 松手后浏览器还会补一次 click，不能让它变成「点标题」
    this.suppressHeadClick = true;
    this.commitAnchor(widget, this.anchorFor(widget, rect));
  }

  /**
   * 松手位置 → 锚点。近角停靠，否则记视口比例；钉在户型上的只要不是拖去角落停靠，就还钉着
   * （按新位置换算户型坐标），落到了户型外才退回自由位置。
   */
  private anchorFor(widget: FloorplanWidget, rect: Box): WidgetAnchor {
    const others = this.widgets.filter((item) => item.id !== widget.id);
    let anchor: WidgetAnchor = dropAnchor(rect, { w: this.clientWidth, h: this.clientHeight }, others);
    if (widget.anchor.kind === "plan" && anchor.kind !== "dock") {
      const plan = this.toPlan?.(rect.x + rect.w / 2, rect.y + rect.h + PLAN_LIFT_PX);
      if (plan) anchor = { kind: "plan", floor_id: plan.floorId, x: round3(plan.mx), y: round3(plan.my) };
    }
    return anchor;
  }

  private commitAnchor(widget: FloorplanWidget, anchor: WidgetAnchor): void {
    this.emitWidgets(this.widgets.map((item) => (item.id === widget.id ? { ...item, anchor } : item)));
  }

  /** 键盘挪挂件：编辑态聚焦某块挂件后，方向键一下挪 10px（按住 Shift 40px），同样绕开面板、不出视口。 */
  private widgetKeydown(event: KeyboardEvent, widget: FloorplanWidget): void {
    const delta = this.edit && !this.compact ? ARROW_DELTA[event.key] : undefined;
    if (!delta) return;
    event.preventDefault();
    const placed = this.placedRect(widget.id);
    const el = this.renderRoot.querySelector<HTMLElement>(`.fw[data-id="${cssEscape(widget.id)}"]`);
    if (!placed || !el) return;
    const viewport: Viewport = { w: this.clientWidth, h: this.clientHeight };
    const step = event.shiftKey ? KEY_MOVE_LARGE_PX : KEY_MOVE_PX;
    let rect = clampToViewport({ x: placed.x + delta[0] * step, y: placed.y + delta[1] * step, w: placed.w, h: placed.h }, viewport);
    const others = this.visibleWidgets()
      .filter((item) => item.id !== widget.id)
      .map((item) => this.placedRect(item.id))
      .filter((item): item is Box => item !== null);
    for (const obstacle of this.obstacles) rect = dodgeRect(rect, obstacle, viewport, WIDGET_GAP, others) ?? rect;
    this.place(el, rect.x, rect.y);
    // 连按方向键不必每下都回写：攒着，停手后写一次（结束编辑态前由 flushMove 补写）
    this.pendingMove = { widget, anchor: this.anchorFor(widget, rect) };
    if (this.moveTimer) clearTimeout(this.moveTimer);
    this.moveTimer = setTimeout(() => this.flushMove(), MOVE_COMMIT_MS);
  }

  private pendingMove: { widget: FloorplanWidget; anchor: WidgetAnchor } | null = null;

  private flushMove(): void {
    if (this.moveTimer) {
      clearTimeout(this.moveTimer);
      this.moveTimer = null;
    }
    const pending = this.pendingMove;
    if (!pending) return;
    this.pendingMove = null;
    this.commitAnchor(pending.widget, pending.anchor);
  }

  /**
   * 平时按住挂件挪了 NUDGE_SLOP_PX 以上：他多半是想拖。拖动只在编辑态开放，所以挂件不跟着走，
   * 只提示一句「先点编辑挂件」。没有写权限的人进不了编辑态，不提。
   */
  /** 平时按住挂件挪动超过阈值：提示「要挪位置先进编辑挂件」。只在 window 上看这一次按压，松手即撤。 */
  private watchPress(event: PointerEvent): void {
    this.stopWatchPress?.();
    const { clientX: x, clientY: y } = event;
    const stop = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      if (this.stopWatchPress === stop) this.stopWatchPress = null;
    };
    const onMove = (moved: PointerEvent) => {
      if (Math.hypot(moved.clientX - x, moved.clientY - y) < NUDGE_SLOP_PX) return;
      stop();
      this.showNudge();
    };
    this.stopWatchPress = stop;
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }

  private showNudge(): void {
    if (this.edit || !this.canNudge()) return;
    this.nudgeShown = true;
    this.requestUpdate();
    if (this.nudgeTimer) clearTimeout(this.nudgeTimer);
    this.nudgeTimer = setTimeout(() => {
      this.nudgeShown = false;
      this.requestUpdate();
    }, NUDGE_TTL_MS);
  }

  private canNudge(): boolean {
    return !this.compact && canWriteDashboardConfig(this.hass?.user);
  }

  private suppressHeadClick = false;

  // 浏览器把「按住、拖走、松开」也派发成一次 click（落在按下点与松开点的共同祖先上）。
  // 在挂件上起手拖户型图，松手时不该触发标题跳转或场景执行：按下点与松开点超过 6px 的 click 一律拦在捕获阶段。
  private pressAt: { x: number; y: number } | null = null;

  private rememberPress = (event: Event): void => {
    const { clientX, clientY } = event as PointerEvent;
    this.pressAt = { x: clientX, y: clientY };
    // 「拖完那一下 click 不算点标题」只管紧接着的那一次：新一轮按下就重新算
    // （拖动被系统打断——比如触摸被浏览器接管成滚动——不会有 click 跟上来，否则下一回真点击就被白白吞掉）
    this.suppressHeadClick = false;
  };

  private dropDraggedClick = (event: Event): void => {
    const press = this.pressAt;
    this.pressAt = null;
    const { clientX, clientY } = event as MouseEvent;
    if (!press || Math.hypot(clientX - press.x, clientY - press.y) <= CLICK_SLOP_PX) return;
    event.preventDefault();
    event.stopPropagation();
  };

  private headClick(event: MouseEvent, widget: FloorplanWidget): void {
    if (this.suppressHeadClick) {
      this.suppressHeadClick = false;
      event.preventDefault();
      return;
    }
    if (this.edit || (event.target as Element).closest?.(".fw-more")) return;
    this.openWidget(widget);
  }

  /** 点挂件标题：有完整面板的类型打开抽屉对应页签；灯光、场景跳到仪表盘对应视图。 */
  private openWidget(widget: FloorplanWidget): void {
    if (this.edit) return;
    const tab = DETAIL_TAB[widget.type];
    if (tab) this.dispatchEvent(new CustomEvent("board-detail", { detail: { tab }, composed: true }));
    else if (widget.type === "lights") navigateToDashboardView("lighting");
    else if (widget.type === "scenes") navigateToDashboardView("scenes");
  }

  private openMoreInfo(entityId: string): void {
    if (this.edit) return;
    fireMoreInfo(this, entityId);
  }

  // ---------------- 动作 ----------------

  private runScene(entityId: string): void {
    if (this.edit) return;
    this.call(entityId, { domain: "scene", service: "turn_on" });
  }

  private toggleRoom(lights: string[], on: boolean): void {
    if (this.edit) return;
    void this.hass?.callService?.("light", on ? "turn_off" : "turn_on", {}, { entity_id: lights }).catch((error: unknown) => this.reportError(error));
  }

  private call(entityId: string, spec: ServiceCallSpec): void {
    if (this.edit) return;
    void this.hass?.callService?.(spec.domain, spec.service, spec.data, { entity_id: entityId }).catch((error: unknown) => this.reportError(error));
  }

  private reportError(error: unknown): void {
    const message = error instanceof Error ? error.message : String(error ?? "");
    this.dispatchEvent(new CustomEvent("board-error", { detail: { text: message }, composed: true }));
  }

  // ---------------- HA 卡片挂件 ----------------

  /** `card` 类型挂件：把 HA 卡片元素建出来塞进容器；建过的只跟着喂 hass。 */
  private mountCards(): void {
    const present = new Set<string>();
    for (const widget of this.widgets) {
      if (widget.type !== "card") continue;
      present.add(widget.id);
      const container = this.renderRoot.querySelector<HTMLElement>(`.fw-card-slot[data-id="${cssEscape(widget.id)}"]`);
      if (!container) continue;
      const existing = this.cardElements.get(widget.id);
      if (existing) {
        if (existing.hass !== this.hass) existing.hass = this.hass;
        continue;
      }
      if (!widget.card || container.dataset.mounting === "1") continue;
      container.dataset.mounting = "1";
      void this.mountCard(widget, container);
    }
    for (const id of [...this.cardElements.keys()]) {
      if (!present.has(id)) this.cardElements.delete(id);
    }
  }

  private async mountCard(widget: FloorplanWidget, container: HTMLElement): Promise<void> {
    let timer = 0;
    try {
      const helpers = await (window as unknown as { loadCardHelpers?: () => Promise<CardHelpers> }).loadCardHelpers?.();
      if (!helpers) throw new Error("loadCardHelpers unavailable");
      const card = (await helpers.createCardElement(widget.card as Record<string, unknown>)) as CardHost;
      if (!container.isConnected) return;
      card.hass = this.hass;
      container.replaceChildren(card);
      this.cardElements.set(widget.id, card);
      container.dataset.mounting = "";
      container.dataset.state = "ok";
      // custom 卡的脚本可能还在按需加载：给一段时间，还升不了级就当失败
      timer = window.setTimeout(() => {
        this.mountTimers.delete(timer);
        if (!container.isConnected) return;
        if (!card.shadowRoot && !card.childElementCount && !customElements.get(card.localName)) {
          container.dataset.state = "error";
        }
      }, CARD_MOUNT_TIMEOUT_MS);
      this.mountTimers.add(timer);
    } catch (error) {
      if (container.isConnected) {
        container.dataset.mounting = "";
        container.dataset.state = "error";
        container.dataset.message = error instanceof Error ? error.message : String(error);
      }
    }
  }
}

function cssEscape(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") return CSS.escape(value);
  return value.replace(/[^a-zA-Z0-9_-]/g, "\\$&");
}

if (!customElements.get(WIDGET_LAYER_TAG)) {
  customElements.define(WIDGET_LAYER_TAG, FloorplanWidgetLayer);
}
