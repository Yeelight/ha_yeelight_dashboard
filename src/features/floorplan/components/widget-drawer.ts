/**
 * 家庭看板：户型图旁边的挂件抽屉。
 *
 * 用户在户型图上能看到的只有"绑了实体的家具"，可家里真正在发生的事——天气、
 * 谁在放音乐、门口摄像头、今天用了多少电、刚才有什么事件——都在别的页面。
 * 这个抽屉把它们搬到户型图旁边看一眼，不改任何状态，所以也不需要任何配置：
 * 打开就自动挑实体，挑不到就直说"没有"，而不是空白。
 *
 * 渲染与设备浮层同一套约定：纯渲染函数，不发请求、不存状态；
 * 拉取与刷新节奏都交给宿主卡（geometry-card），这里只通过 handlers 往回传。
 * 能单测的逻辑（页签键盘导航、预报刻度、进度推算、能源归一）都抽成了纯函数导出：
 * 测试摊平模板时事件处理器会被丢掉，渲染结果本身断言不了这些。
 */
import { html, nothing, svg, type TemplateResult } from "lit";
import { ref, type Ref } from "lit/directives/ref.js";

import { localize, stateText, stateTextOrNull, type TranslationKey } from "../../../shared/i18n/index";
import type { HomeAssistant } from "../../../types";
import type { ServiceCallSpec } from "../../../domain/floorplan/controls";
import {
  energyBase,
  type CameraItem,
  type EnergyItem,
  type ForecastDay,
  type LogEvent,
  type MediaItem,
  type WeatherNow
} from "../../../domain/floorplan/widgets";

/** 抽屉里能切的几块。顺序就是"最想一眼看到的"顺序。 */
export const WIDGET_TABS = ["weather", "media", "cameras", "energy", "events"] as const;
export type WidgetTab = (typeof WIDGET_TABS)[number];

export type WidgetData = {
  weather: WeatherNow | null;
  forecast: ForecastDay[];
  media: MediaItem[];
  cameras: CameraItem[];
  energy: EnergyItem[];
  /** 今日能耗合计；null = 没有统计（HA 没开 recorder / 传感器没有 state_class） */
  energyToday: number | null;
  events: LogEvent[];
};

export const EMPTY_WIDGET_DATA: WidgetData = {
  weather: null,
  forecast: [],
  media: [],
  cameras: [],
  energy: [],
  energyToday: null,
  events: []
};

/** 摄像头快照的加载状态；宿主按 entity_id 记一份，换破缓存戳时清空。 */
export type CameraStatus = "loading" | "ok" | "error";

export type WidgetDrawerState = {
  tab: WidgetTab;
  data: WidgetData;
  loading: boolean;
  /** 摄像头快照的破缓存时间戳；点「刷新」时宿主换一个 */
  cameraStamp: number;
  error: string | null;
  drawerRef?: Ref<HTMLElement>;
  /** 摄像头快照加载状态；没记的按"加载中"画 */
  cameraStatus?: Record<string, CameraStatus>;
  /** 正在关闭：播退场动画，不再接交互 */
  closing?: boolean;
  /** aria-controls / aria-labelledby 用的 id 前缀，一页多张户型图卡时不撞 */
  domId?: string;
};

export type WidgetDrawerHandlers = {
  onClose: () => void;
  onTab: (tab: WidgetTab) => void;
  onRefresh: () => void;
  /** 媒体控制：播放 / 暂停 / 上一首 / 下一首 / 音量 */
  onCall: (entityId: string, spec: ServiceCallSpec) => void;
  /** 打开某实体的 HA 原生详情（摄像头、能源传感器、日志条目） */
  onMoreInfo: (entityId: string) => void;
  /** 跳到 HA 原生历史页 */
  onOpenHistory: () => void;
  /** 关掉错误条；不传就不画关闭钮 */
  onDismissError?: () => void;
  /** 快照加载状态回报；不传就一直按"加载中"画（老调用方） */
  onCameraStatus?: (entityId: string, status: CameraStatus) => void;
};

const closeIcon = svg`<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
  <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"></path>
</svg>`;

const refreshIcon = svg`<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
  <path d="M13 8a5 5 0 1 1-1.6-3.7M13 3v2.6h-2.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"></path>
</svg>`;

const TAB_ICON: Record<WidgetTab, string> = {
  weather: "mdi:weather-partly-cloudy",
  media: "mdi:music-note",
  cameras: "mdi:cctv",
  energy: "mdi:lightning-bolt",
  events: "mdi:history"
};

/** 天气状况 → mdi 图标。HA 的状态名是固定的十几种，其余退回通用云。 */
const CONDITION_ICON: Record<string, string> = {
  "clear-night": "mdi:weather-night",
  cloudy: "mdi:weather-cloudy",
  exceptional: "mdi:alert-circle-outline",
  fog: "mdi:weather-fog",
  hail: "mdi:weather-hail",
  lightning: "mdi:weather-lightning",
  "lightning-rainy": "mdi:weather-lightning-rainy",
  partlycloudy: "mdi:weather-partly-cloudy",
  pouring: "mdi:weather-pouring",
  rainy: "mdi:weather-rainy",
  snowy: "mdi:weather-snowy",
  "snowy-rainy": "mdi:weather-snowy-rainy",
  sunny: "mdi:weather-sunny",
  windy: "mdi:weather-windy",
  "windy-variant": "mdi:weather-windy-variant"
};

/** 天气状况 → mdi 图标；看板挂件与抽屉共用，认不出的状况退回通用云。 */
export function weatherIcon(condition: string): string {
  return CONDITION_ICON[condition] ?? "mdi:weather-cloudy";
}

/** 日志条目的 domain → 图标；只按域分，够让"灯 / 锁 / 窗帘"一眼分开。 */
const DOMAIN_ICON: Record<string, string> = {
  alarm_control_panel: "mdi:shield-home-outline",
  automation: "mdi:robot-outline",
  binary_sensor: "mdi:motion-sensor",
  button: "mdi:gesture-tap-button",
  calendar: "mdi:calendar-outline",
  camera: "mdi:cctv",
  climate: "mdi:thermostat",
  cover: "mdi:curtains",
  device_tracker: "mdi:map-marker-outline",
  event: "mdi:bell-outline",
  fan: "mdi:fan",
  humidifier: "mdi:air-humidifier",
  input_boolean: "mdi:toggle-switch-outline",
  lawn_mower: "mdi:robot-mower",
  light: "mdi:lightbulb-outline",
  lock: "mdi:lock-outline",
  media_player: "mdi:music-note",
  person: "mdi:account-outline",
  remote: "mdi:remote",
  scene: "mdi:palette-outline",
  script: "mdi:script-text-outline",
  sensor: "mdi:gauge",
  siren: "mdi:bullhorn",
  sun: "mdi:weather-sunny",
  switch: "mdi:toggle-switch-variant",
  timer: "mdi:timer-outline",
  vacuum: "mdi:robot-vacuum",
  water_heater: "mdi:water-boiler"
};

const conditionIcon = (condition: string): string => CONDITION_ICON[condition] ?? "mdi:weather-cloudy";

const widgetKey = (key: string): TranslationKey => `widget.${key}` as TranslationKey;

function tabLabel(hass: HomeAssistant | undefined, tab: WidgetTab): string {
  return localize(hass, widgetKey(tab));
}

/** 数值保留到最多 1 位小数，去掉 ".0" 尾巴：21.6 / 320 / 12.5 */
function formatValue(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

/** 老调用方传的数据可能缺新字段（undefined），只有真数字才画。 */
const isNum = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** 相对时间：日志条目上的"12 分钟前"。超过 1 小时按小时算。 */
export function relativeTime(hass: HomeAssistant | undefined, when: string, now: number): string {
  const stamp = Date.parse(when);
  if (!Number.isFinite(stamp)) return "";
  // 向下取整：30 秒前是「刚刚」，不是「1 分钟前」（四舍五入会把半分钟说成一分钟）
  const minutes = Math.max(0, Math.floor((now - stamp) / 60_000));
  if (minutes < 1) return localize(hass, widgetKey("just_now"));
  if (minutes < 60) return localize(hass, widgetKey("minutes_ago"), { count: minutes });
  return localize(hass, widgetKey("hours_ago"), { count: Math.floor(minutes / 60) });
}

/** 时间戳 → "14:52"；摄像头快照时间、日志条目的绝对时间都用它。脏值返回空串。 */
export function formatClock(stamp: number): string {
  const date = new Date(stamp);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

/** 秒 → "3:05" / "1:02:03"，媒体进度用。 */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${minutes}:${ss}`;
}

/**
 * 页签键盘导航（ARIA tabs 模式）：左右 / 上下方向键循环切，Home / End 跳首尾。
 * 不是导航键返回 -1，调用方就不用自己 switch 一遍。
 */
export function nextTabIndex(current: number, key: string, count: number): number {
  if (count <= 0) return -1;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (key === "ArrowRight" || key === "ArrowDown") return (current + 1) % count;
  if (key === "ArrowLeft" || key === "ArrowUp") return (current - 1 + count) % count;
  return -1;
}

/** 当前页签有没有可画的数据。没有且在载入 → 画骨架屏；有 → 边刷新边看，不打断。 */
export function panelHasData(tab: WidgetTab, data: WidgetData): boolean {
  switch (tab) {
    case "weather":
      return data.weather !== null;
    case "media":
      return data.media.length > 0;
    case "cameras":
      return data.cameras.length > 0;
    case "energy":
      return data.energy.length > 0;
    case "events":
      return data.events.length > 0;
    default:
      return false;
  }
}

/**
 * 日志条目上「变成什么状态」。
 *
 * HA 的 state 有词条（on / locked / sunny…）就显示译文；没有词条的多半是数值类实体
 * （传感器读数），这种状态对用户没有信息量，退回 logbook 给的 message。
 */
function eventStateText(hass: HomeAssistant | undefined, event: LogEvent): string {
  if (!event.state) return "";
  return stateTextOrNull(hass, event.state) ?? "";
}

export function eventIcon(entityId: string | null): string {
  if (!entityId) return "mdi:bell-outline";
  return DOMAIN_ICON[entityId.split(".")[0] ?? ""] ?? "mdi:circle-small";
}

export type MediaAction = {
  id: "prev" | "toggle" | "next";
  icon: string;
  label: string;
  service: "media_previous_track" | "media_play" | "media_pause" | "media_next_track";
};

/**
 * 一个播放器该给哪几个按钮。
 *
 * 抽成纯函数是为了能单测：按钮画在事件处理器里，测试里摊平模板时处理器会被丢掉，
 * 光靠渲染结果断言不了"按的是暂停还是播放"。
 */
export function mediaActions(hass: HomeAssistant | undefined, item: MediaItem): MediaAction[] {
  const actions: MediaAction[] = [];
  if (item.canPrev) {
    actions.push({ id: "prev", icon: "mdi:skip-previous", label: localize(hass, widgetKey("prev")), service: "media_previous_track" });
  }
  // 播放 / 暂停都不支持时（例如 browse / search / group 这类"只有状态没有控制"的播放器）
  // 不画主按钮：点了 HA 会回 service_validation_error，等于给用户一个必失败的按钮
  if (item.canToggle) {
    actions.push(
      item.playing
        ? { id: "toggle", icon: "mdi:pause", label: localize(hass, widgetKey("pause")), service: "media_pause" }
        : { id: "toggle", icon: "mdi:play", label: localize(hass, widgetKey("play")), service: "media_play" }
    );
  }
  if (item.canNext) {
    actions.push({ id: "next", icon: "mdi:skip-next", label: localize(hass, widgetKey("next")), service: "media_next_track" });
  }
  return actions;
}

/**
 * 播放进度 0-1；没有时长（电台 / 电视直播）返回 null，不画进度条。
 * 播放中按 HA 最后一次更新 media_position 的时间往后推算，否则进度条会卡在上次状态更新那一刻。
 */
export function mediaProgress(item: MediaItem, now = Date.now()): number | null {
  if (!isNum(item.position) || !isNum(item.duration) || item.duration <= 0) return null;
  let position = item.position;
  if (item.playing && item.positionAt) {
    const stamp = Date.parse(item.positionAt);
    if (Number.isFinite(stamp)) position += Math.max(0, (now - stamp) / 1000);
  }
  return clamp(position / item.duration, 0, 1);
}

/** ha-slider 的 change 事件值 → 0-100；拖到一半松手以外的脏值返回 null。 */
export function sliderValue(event: Event): number | null {
  const raw = (event.target as { value?: unknown } | null)?.value;
  const value = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : Number.NaN;
  return Number.isFinite(value) ? clamp(value, 0, 100) : null;
}

/** 预报刻度：几天里的最低 / 最高，撑开到至少 4°，否则一条条都是满格看不出差别。 */
export type ForecastScale = { min: number; max: number };

export function forecastScale(days: ForecastDay[]): ForecastScale {
  const lows = days.map((day) => day.low).filter((value): value is number => value !== null);
  const highs = days.map((day) => day.high).filter((value): value is number => value !== null);
  if (lows.length === 0 && highs.length === 0) return { min: 0, max: 4 };
  const min = Math.min(...lows, ...highs);
  const max = Math.max(...lows, ...highs);
  if (max - min < 4) {
    const mid = (max + min) / 2;
    return { min: mid - 2, max: mid + 2 };
  }
  return { min, max };
}

/** 某天的低温→高温落在轨道上的位置（百分比）。高低温缺一个就不画条。 */
export function forecastRange(day: ForecastDay, scale: ForecastScale): { left: number; width: number } {
  if (day.low === null || day.high === null) return { left: 0, width: 0 };
  const span = scale.max - scale.min || 1;
  const left = clamp(((day.low - scale.min) / span) * 100, 0, 100);
  const right = clamp(((day.high - scale.min) / span) * 100, 0, 100);
  const width = clamp(Math.max(right - left, 6), 0, 100 - left);
  return { left: Math.round(left * 10) / 10, width: Math.round(width * 10) / 10 };
}

/**
 * 能源条形图的百分比：先把单位折成基本单位（W / kWh）再按组内最大值归一。
 * 一台 0.5 kW 的空调和一盏 60 W 的灯直接按原值比，灯永远是一根线；
 * 单位全都认不出时退回原值比，认不出的条按 0 画。
 */
export function energyBarPercents(items: EnergyItem[]): number[] {
  const bases = items.map((item) => (item.available ? energyBase(item.value, item.unit, item.kind) : null));
  const comparable = bases.filter((value): value is number => value !== null);
  const max = comparable.length > 0 ? Math.max(...comparable) : items.reduce((peak, item) => Math.max(peak, item.value), 0);
  return items.map((item, index) => {
    if (!item.available) return 0;
    const value = comparable.length > 0 ? (bases[index] ?? 0) : item.value;
    return max > 0 ? Math.round((value / max) * 100) : 0;
  });
}

/** 当前功率合计（按 W 相加，≥1000 显示成 kW）；没有可比的功率传感器返回 null。 */
export function sumPower(items: EnergyItem[]): { value: number; unit: string } | null {
  let total = 0;
  let seen = false;
  for (const item of items) {
    if (item.kind !== "power" || !item.available) continue;
    const base = energyBase(item.value, item.unit, "power");
    if (base === null) continue;
    total += base;
    seen = true;
  }
  if (!seen) return null;
  return Math.abs(total) >= 1000 ? { value: total / 1000, unit: "kW" } : { value: total, unit: "W" };
}

/** 今日累计（kWh）换到展示单位：全是 Wh 传感器的家庭就显示 Wh，不至于出现 "0.5 kWh" 对 "500 Wh"。 */
export function energyFromBase(kwh: number, unit: string): { value: number; unit: string } {
  const factor = energyBase(1, unit, "energy");
  return factor ? { value: kwh / factor, unit } : { value: kwh, unit: "kWh" };
}

export function renderWidgetDrawer(
  hass: HomeAssistant | undefined,
  state: WidgetDrawerState,
  handlers: WidgetDrawerHandlers
): TemplateResult {
  const title = localize(hass, widgetKey("title"));
  const closeLabel = localize(hass, "floorplan.close" as TranslationKey);
  const refreshLabel = localize(hass, widgetKey("refresh"));
  const dismissLabel = localize(hass, widgetKey("dismiss"));
  const domId = state.domId ?? "fp-widgets";
  const tabIndex = Math.max(0, WIDGET_TABS.indexOf(state.tab));
  const hasData = panelHasData(state.tab, state.data);
  const skeleton = state.loading && !hasData;
  return html`<div
    class="fp-widgets${state.closing ? " is-closing" : ""}"
    role="dialog"
    aria-label=${title}
    tabindex="-1"
    data-widget-drawer
    ?inert=${state.closing === true}
    ${state.drawerRef ? ref(state.drawerRef) : nothing}
    @keydown=${(event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // 不再冒泡：HA 自己也监听 Esc（关侧栏），关个抽屉不该把侧栏一起收起
      event.stopPropagation();
      handlers.onClose();
    }}
    @pointerdown=${(event: Event) => event.stopPropagation()}
    @wheel=${(event: Event) => event.stopPropagation()}
  >
    <div class="fp-widgets-head">
      <div class="fp-widgets-title">${title}</div>
      <div class="fp-widgets-tools">
        <button
          class="fp-iconbtn${state.loading ? " is-busy" : ""}"
          aria-label=${refreshLabel}
          title=${refreshLabel}
          aria-busy=${state.loading ? "true" : "false"}
          @click=${() => handlers.onRefresh()}
        >
          ${refreshIcon}
        </button>
        <button class="fp-iconbtn" aria-label=${closeLabel} title=${closeLabel} @click=${() => handlers.onClose()}>
          ${closeIcon}
        </button>
      </div>
    </div>

    <div
      class="fp-widgets-tabs"
      role="tablist"
      aria-label=${title}
      style=${`--fp-tab-index:${tabIndex}`}
      @keydown=${(event: KeyboardEvent) => {
        const next = nextTabIndex(tabIndex, event.key, WIDGET_TABS.length);
        if (next < 0) return;
        event.preventDefault();
        event.stopPropagation();
        handlers.onTab(WIDGET_TABS[next]);
        // roving tabindex 下只有选中的页签能 Tab 到，方向键也得把焦点一起挪过去
        (event.currentTarget as HTMLElement | null)
          ?.querySelector<HTMLElement>(`[data-widget-tab="${WIDGET_TABS[next]}"]`)
          ?.focus();
      }}
    >
      <span class="fp-widgets-ink" aria-hidden="true"></span>
      ${WIDGET_TABS.map(
        (tab) => html`<button
          class="fp-widgets-tab${state.tab === tab ? " on" : ""}"
          id=${`${domId}-tab-${tab}`}
          role="tab"
          data-widget-tab=${tab}
          aria-selected=${state.tab === tab ? "true" : "false"}
          aria-controls=${`${domId}-panel`}
          tabindex=${state.tab === tab ? "0" : "-1"}
          title=${tabLabel(hass, tab)}
          @click=${() => handlers.onTab(tab)}
        >
          <ha-icon icon=${TAB_ICON[tab]}></ha-icon>
          <span>${tabLabel(hass, tab)}</span>
        </button>`
      )}
    </div>

    <div
      class="fp-widgets-body${skeleton ? " is-skeleton" : ""}"
      id=${`${domId}-panel`}
      role="tabpanel"
      aria-labelledby=${`${domId}-tab-${state.tab}`}
      data-widget-panel=${state.tab}
    >
      ${state.error
        ? html`<div class="fp-widgets-error" role="alert">
          <ha-icon icon="mdi:alert-circle-outline"></ha-icon>
          <span class="fp-widgets-error-text" title=${state.error}>${state.error}</span>
          ${handlers.onDismissError
            ? html`<button
                class="fp-iconbtn"
                aria-label=${dismissLabel}
                title=${dismissLabel}
                data-widget-dismiss
                @click=${() => handlers.onDismissError?.()}
              >
                ${closeIcon}
              </button>`
            : nothing}
        </div>`
        : nothing}
      ${skeleton ? renderSkeleton(hass, state.tab) : renderPanel(hass, state, handlers)}
    </div>
  </div>`;
}

type Renderable = TemplateResult | typeof nothing;

function renderPanel(
  hass: HomeAssistant | undefined,
  state: WidgetDrawerState,
  handlers: WidgetDrawerHandlers
): Renderable {
  switch (state.tab) {
    case "weather":
      return renderWeather(hass, state.data);
    case "media":
      return renderMedia(hass, state.data, handlers);
    case "cameras":
      return renderCameras(hass, state, handlers);
    case "energy":
      return renderEnergy(hass, state.data, handlers);
    case "events":
      return renderEvents(hass, state.data, handlers);
    default:
      return nothing;
  }
}

const skeletonLine = (width: string): TemplateResult => html`<span class="fp-skeleton-line" style=${`width:${width}`}></span>`;

const skeletonRows = (count: number): TemplateResult[] =>
  Array.from(
    { length: count },
    () =>
      html`<span class="fp-skeleton-row">
        <span class="fp-skeleton-circle"></span>
        <span class="fp-skeleton-col">${skeletonLine("38%")}${skeletonLine("62%")}</span>
      </span>`
  );

/** 各页签的骨架屏：按真实内容的形状画灰块，比一行"正在读取…"安静得多。 */
const SKELETON: Record<WidgetTab, TemplateResult> = {
  weather: html`${html`<span class="fp-skeleton-row">
      <span class="fp-skeleton-circle is-lg"></span>
      <span class="fp-skeleton-col">${skeletonLine("34%")}${skeletonLine("58%")}</span>
    </span>`}${skeletonLine("100%")}${skeletonLine("100%")}${skeletonLine("100%")}`,
  media: html`${skeletonRows(2).map((row) => row)}`,
  cameras: html`<span class="fp-skeleton-grid">
    <span class="fp-skeleton-tile"></span>
    <span class="fp-skeleton-tile"></span>
  </span>`,
  energy: html`${skeletonLine("46%")}${skeletonLine("40%")}${skeletonLine("100%")}${skeletonLine("72%")}`,
  events: html`${skeletonRows(3).map((row) => row)}`
};

function renderSkeleton(hass: HomeAssistant | undefined, tab: WidgetTab): TemplateResult {
  return html`<div class="fp-widgets-loading" aria-busy="true">
    <span class="fp-sr-only">${localize(hass, widgetKey("loading"))}</span>
    ${SKELETON[tab]}
  </div>`;
}

function renderEmpty(hass: HomeAssistant | undefined, tab: WidgetTab): TemplateResult {
  return html`<div class="fp-widgets-empty">
    <span class="fp-widgets-empty-icon"><ha-icon icon=${TAB_ICON[tab]}></ha-icon></span>
    <div class="fp-widgets-empty-title">${localize(hass, widgetKey(`empty_${tab}_title`))}</div>
    <div class="fp-widgets-empty-hint">${localize(hass, widgetKey(`empty_${tab}`))}</div>
  </div>`;
}

// ---------------- 天气 ----------------

type WeatherFact = { icon: string; label: string; value: string };

function weatherFacts(hass: HomeAssistant | undefined, now: WeatherNow): WeatherFact[] {
  const facts: WeatherFact[] = [];
  if (isNum(now.feelsLike)) {
    facts.push({ icon: "mdi:thermometer-lines", label: localize(hass, widgetKey("feels_like")), value: `${formatValue(now.feelsLike)}°` });
  }
  if (isNum(now.humidity)) {
    facts.push({ icon: "mdi:water-percent", label: localize(hass, widgetKey("humidity")), value: `${Math.round(now.humidity)}%` });
  }
  if (isNum(now.windSpeed)) {
    const windUnit = now.windSpeedUnit || "km/h";
    facts.push({ icon: "mdi:weather-windy", label: localize(hass, widgetKey("wind")), value: `${formatValue(now.windSpeed)} ${windUnit}` });
  }
  if (isNum(now.pressure)) {
    facts.push({
      icon: "mdi:gauge",
      label: localize(hass, widgetKey("pressure")),
      value: `${Math.round(now.pressure)} ${now.pressureUnit}`
    });
  }
  return facts;
}

function renderWeather(hass: HomeAssistant | undefined, data: WidgetData): Renderable {
  const now = data.weather;
  if (!now) return renderEmpty(hass, "weather");
  const facts = weatherFacts(hass, now);
  const scale = forecastScale(data.forecast);
  return html`<div class="fp-weather">
    <div class="fp-weather-now">
      <ha-icon class="fp-weather-icon" icon=${conditionIcon(now.condition)}></ha-icon>
      <div class="fp-weather-main">
        <div class="fp-weather-temp">
          ${now.temperature === null
            ? "—"
            : html`<span class="fp-weather-num">${formatValue(now.temperature)}</span><span class="fp-weather-unit">${now.unit}</span>`}
        </div>
        <div class="fp-weather-cond">
          ${stateText(hass, now.condition) || now.name}${now.demo
            ? html` <span class="fp-weather-demo" title=${localize(hass, "floorplan.weather_demo_hint")}>${localize(hass, "floorplan.weather_demo_tag")}</span>`
            : nothing}
        </div>
      </div>
    </div>
    ${facts.length > 0
      ? html`<div class="fp-weather-facts">
          ${facts.map(
            (fact) => html`<div class="fp-weather-fact">
              <span class="fp-weather-fact-value">${fact.value}</span>
              <span class="fp-weather-fact-label"><ha-icon icon=${fact.icon}></ha-icon>${fact.label}</span>
            </div>`
          )}
        </div>`
      : nothing}
    ${data.forecast.length > 0
      ? html`<div class="fp-forecast">
          ${data.forecast.map((day) => {
            const range = forecastRange(day, scale);
            const rain = day.precipitation !== null && day.precipitation > 0 ? Math.round(day.precipitation) : null;
            return html`<div class="fp-forecast-day" title=${`${weekdayLabel(day.datetime)} · ${stateText(hass, day.condition)}`}>
              <span class="fp-forecast-date">${weekdayLabel(day.datetime)}</span>
              <ha-icon class="fp-forecast-icon" icon=${conditionIcon(day.condition)}></ha-icon>
              <span class="fp-forecast-lo">${day.low === null ? "—" : `${formatValue(day.low)}°`}</span>
              <span class="fp-forecast-track" aria-hidden="true">
                <i class="fp-forecast-bar" style=${`--fp-lo:${range.left}%;--fp-hi:${range.width}%`}></i>
              </span>
              <span class="fp-forecast-hi">${day.high === null ? "—" : `${formatValue(day.high)}°`}</span>
              ${rain
                ? html`<span class="fp-forecast-rain" title=${localize(hass, widgetKey("precipitation"))}>
                    <ha-icon icon="mdi:umbrella-outline"></ha-icon>${rain}%
                  </span>`
                : html`<span class="fp-forecast-cell"></span>`}
            </div>`;
          })}
        </div>`
      : nothing}
  </div>`;
}

/** 预报日期显示成「周三」。拿不到日期（脏数据）就退回空串，不显示 Invalid Date。 */
function weekdayLabel(datetime: string): string {
  const date = new Date(datetime);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, { weekday: "short" });
}

// ---------------- 正在播放 ----------------

function volumeIcon(volume: number): string {
  if (volume <= 0) return "mdi:volume-off";
  if (volume < 50) return "mdi:volume-low";
  if (volume < 85) return "mdi:volume-medium";
  return "mdi:volume-high";
}

function renderMedia(hass: HomeAssistant | undefined, data: WidgetData, handlers: WidgetDrawerHandlers): Renderable {
  if (data.media.length === 0) return renderEmpty(hass, "media");
  return html`<div class="fp-media-list">
    ${data.media.map((item) => renderMediaItem(hass, item, handlers))}
  </div>`;
}

function renderMediaItem(
  hass: HomeAssistant | undefined,
  item: MediaItem,
  handlers: WidgetDrawerHandlers
): TemplateResult {
  const stateLabel = localize(
    hass,
    widgetKey(item.state === "playing" ? "now_playing" : item.state === "paused" ? "paused" : "buffering")
  );
  const title = item.title || localize(hass, widgetKey("no_title"));
  const meta = [item.artist, item.album].filter((part) => part !== "").join(" · ");
  const actions = mediaActions(hass, item);
  const readOnly = actions.length === 0 && !item.canVolume;
  const progress = mediaProgress(item);
  const moreLabel = localize(hass, widgetKey("more_info"));
  const volumeLabel = localize(hass, widgetKey("volume"));
  return html`<div class="fp-media${item.playing ? " is-playing" : ""}${readOnly ? " is-readonly" : ""}" data-media=${item.entityId}>
    <button
      class="fp-media-art-button"
      aria-label=${`${item.name} · ${moreLabel}`}
      title=${moreLabel}
      @click=${() => handlers.onMoreInfo(item.entityId)}
    >
      ${item.picture
        ? html`<img class="fp-media-art" src=${item.picture} alt="" loading="lazy" />`
        : html`<div class="fp-media-art is-blank"><ha-icon icon="mdi:music-note"></ha-icon></div>`}
    </button>
    <div class="fp-media-text">
      <div class="fp-media-title" title=${title}>${title}</div>
      <div class="fp-media-meta" title=${meta || item.name}>${meta || item.name} · ${stateLabel}</div>
      ${progress !== null
        ? html`<div class="fp-media-progress-row">
            <div
              class="fp-media-progress"
              role="progressbar"
              aria-label=${title}
              aria-valuemin="0"
              aria-valuemax="100"
              aria-valuenow=${String(Math.round(progress * 100))}
            >
              <i style=${`--fp-media-progress:${Math.round(progress * 100)}%`}></i>
            </div>
            <span class="fp-media-time">
              ${formatDuration(progress * (item.duration ?? 0))} / ${formatDuration(item.duration ?? 0)}
            </span>
          </div>`
        : nothing}
      <div class="fp-media-ctl">
        ${actions.map(
          (action) => html`<button
            class="fp-iconbtn${action.id === "toggle" ? " is-primary" : ""}"
            aria-label=${action.label}
            title=${action.label}
            data-media-action=${action.id}
            @click=${() => handlers.onCall(item.entityId, { domain: "media_player", service: action.service })}
          >
            <ha-icon icon=${action.icon}></ha-icon>
          </button>`
        )}
        ${item.canVolume && isNum(item.volume)
          ? html`<span class="fp-media-vol" data-media-volume>
              <ha-icon class="fp-media-vol-icon" icon=${volumeIcon(item.volume)}></ha-icon>
              <ha-slider
                class="fp-media-slider"
                min="0"
                max="100"
                step="1"
                value=${String(item.volume)}
                aria-label=${volumeLabel}
                @change=${(event: Event) => {
                  const value = sliderValue(event);
                  if (value === null) return;
                  handlers.onCall(item.entityId, {
                    domain: "media_player",
                    service: "volume_set",
                    data: { volume_level: value / 100 }
                  });
                }}
              ></ha-slider>
              <span class="fp-media-vol-num">${item.volume}%</span>
            </span>`
          : isNum(item.volume)
            ? html`<span class="fp-media-vol is-static" title=${volumeLabel}>
                <ha-icon icon=${volumeIcon(item.volume)}></ha-icon>${item.volume}%
              </span>`
            : nothing}
        ${readOnly ? html`<span class="fp-media-readonly">${localize(hass, widgetKey("view_only"))}</span>` : nothing}
      </div>
    </div>
  </div>`;
}

// ---------------- 摄像头 ----------------

function renderCameras(hass: HomeAssistant | undefined, state: WidgetDrawerState, handlers: WidgetDrawerHandlers): Renderable {
  if (state.data.cameras.length === 0) return renderEmpty(hass, "cameras");
  const openLabel = localize(hass, widgetKey("open_camera"));
  const clock = formatClock(state.cameraStamp);
  const stampLabel = clock ? localize(hass, widgetKey("snapshot_at"), { time: clock }) : "";
  return html`<div class="fp-camera-grid">
    ${state.data.cameras.map((camera) => {
      const status: CameraStatus = camera.available ? (state.cameraStatus?.[camera.entityId] ?? "loading") : "error";
      return html`<button
        class="fp-camera is-${status}"
        data-camera=${camera.entityId}
        title=${openLabel}
        @click=${() => handlers.onMoreInfo(camera.entityId)}
      >
        <span class="fp-camera-frame">
          ${camera.available
            ? html`<img
                src=${camera.src}
                alt=${camera.name}
                loading="lazy"
                @load=${() => handlers.onCameraStatus?.(camera.entityId, "ok")}
                @error=${() => handlers.onCameraStatus?.(camera.entityId, "error")}
              />`
            : nothing}
          ${status === "loading"
            ? html`<span class="fp-camera-placeholder">
                <ha-icon icon="mdi:cctv"></ha-icon><span>${localize(hass, widgetKey("snapshot_loading"))}</span>
              </span>`
            : status === "error"
              ? html`<span class="fp-camera-placeholder is-error">
                  <ha-icon icon="mdi:camera-off-outline"></ha-icon>
                  <span>${camera.available ? localize(hass, widgetKey("snapshot_failed")) : localize(hass, widgetKey("unavailable"))}</span>
                </span>`
              : nothing}
        </span>
        <span class="fp-camera-meta">
          <span class="fp-camera-name" title=${camera.name}>${camera.name}</span>
          ${stampLabel ? html`<span class="fp-camera-time">${stampLabel}</span>` : nothing}
        </span>
      </button>`;
    })}
  </div>`;
}

// ---------------- 能源 ----------------

function renderEnergy(hass: HomeAssistant | undefined, data: WidgetData, handlers: WidgetDrawerHandlers): Renderable {
  if (data.energy.length === 0) return renderEmpty(hass, "energy");
  const power = data.energy.filter((item) => item.kind === "power");
  const energy = data.energy.filter((item) => item.kind === "energy");
  const today = data.energyToday === null ? null : energyFromBase(data.energyToday, energy[0]?.unit ?? "kWh");
  const total = sumPower(power);
  return html`<div class="fp-energy">
    <div class="fp-energy-summary">
      <div class="fp-energy-stat">
        <span class="fp-energy-stat-label">${localize(hass, widgetKey("today_usage"))}</span>
        <span class="fp-energy-stat-value${today === null ? " is-muted" : ""}">
          ${today === null ? localize(hass, widgetKey("no_statistics")) : `${formatValue(today.value)} ${today.unit}`}
        </span>
      </div>
      ${total
        ? html`<div class="fp-energy-stat">
            <span class="fp-energy-stat-label">${localize(hass, widgetKey("current_power"))}</span>
            <span class="fp-energy-stat-value">${formatValue(total.value)} ${total.unit}</span>
          </div>`
        : nothing}
    </div>
    ${renderEnergyGroup(hass, power, localize(hass, widgetKey("power")), handlers)}
    ${renderEnergyGroup(hass, energy, localize(hass, widgetKey("energy_total")), handlers)}
  </div>`;
}

function renderEnergyGroup(
  hass: HomeAssistant | undefined,
  items: EnergyItem[],
  label: string,
  handlers: WidgetDrawerHandlers
): Renderable {
  if (items.length === 0) return nothing;
  const percents = energyBarPercents(items);
  return html`<div class="fp-energy-group">
    <div class="fp-energy-group-label">${label}</div>
    ${items.map(
      (item, index) => html`<button
        class="fp-energy-row${item.available ? "" : " is-offline"}"
        data-energy=${item.entityId}
        title=${item.available ? `${item.name} · ${formatValue(item.value)}${item.unit ? ` ${item.unit}` : ""}` : item.name}
        @click=${() => handlers.onMoreInfo(item.entityId)}
      >
        <span class="fp-energy-name">${item.name}</span>
        <span class="fp-energy-bar"><i style=${`--fp-energy:${percents[index] ?? 0}%`}></i></span>
        <span class="fp-energy-val">
          ${item.available ? `${formatValue(item.value)}${item.unit ? ` ${item.unit}` : ""}` : localize(hass, widgetKey("unavailable"))}
        </span>
      </button>`
    )}
  </div>`;
}

// ---------------- 历史事件 ----------------

function renderEvents(hass: HomeAssistant | undefined, data: WidgetData, handlers: WidgetDrawerHandlers): Renderable {
  if (data.events.length === 0) return renderEmpty(hass, "events");
  const now = Date.now();
  const windowLabel = localize(hass, widgetKey("events_window"), { hours: 6 });
  const historyLabel = localize(hass, widgetKey("open_history"));
  return html`<div class="fp-events">
    <div class="fp-events-window">${windowLabel}</div>
    <ol class="fp-events-list">
      ${data.events.map((event) => {
        const text = eventStateText(hass, event) || event.message;
        const stamp = Date.parse(event.when);
        const clock = Number.isFinite(stamp) ? formatClock(stamp) : "";
        const body = html`<span class="fp-event-dot" aria-hidden="true"></span>
          <span class="fp-event-icon"><ha-icon icon=${eventIcon(event.entityId)}></ha-icon></span>
          <span class="fp-event-body">
            <span class="fp-event-name" title=${event.name}>${event.name}</span>
            <span class="fp-event-state" title=${text}>${text}</span>
          </span>
          <time class="fp-event-time" datetime=${event.when} title=${clock}>${relativeTime(hass, event.when, now)}</time>`;
        return event.entityId
          ? html`<li class="fp-event" data-event=${event.entityId}>
              <button class="fp-event-btn" @click=${() => handlers.onMoreInfo(event.entityId!)}>${body}</button>
            </li>`
          : html`<li class="fp-event is-static">${body}</li>`;
      })}
    </ol>
    <div class="fp-events-foot">
      <button class="fp-chip" @click=${() => handlers.onOpenHistory()}>${historyLabel}</button>
    </div>
  </div>`;
}
