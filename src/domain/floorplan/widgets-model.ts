/**
 * 户型图「家庭看板」挂件的配置模型：类型、锚点、清洗与默认集。
 *
 * 挂件是 dashboard strategy 配置的一部分（floorplan_widgets），由 normalizeConfig 清洗后
 * 经配方带给户型图卡。undefined 表示"用户没配置过"，卡片按默认挂件集渲染；
 * 空数组表示"用户把挂件全删了"，卡片一块都不画——两者必须分得开。
 */
import type { TranslationKey } from "../../shared/i18n/index";
import { MAX_FLOORPLAN_WIDGETS } from "./widgets-placement";

export const FLOORPLAN_WIDGET_TYPES = [
  "weather",
  "scenes",
  "lights",
  "media",
  "camera",
  "energy",
  "events",
  "security",
  "calendar",
  "card"
] as const;
export type FloorplanWidgetType = (typeof FLOORPLAN_WIDGET_TYPES)[number];

export const WIDGET_DOCKS = ["top-left", "top-right", "bottom-left", "bottom-right"] as const;
export type WidgetDock = (typeof WIDGET_DOCKS)[number];

export const WIDGET_SIZES = ["s", "m", "l"] as const;
export type WidgetSize = (typeof WIDGET_SIZES)[number];

/** 挂件在哪个视图显示：平面、立体，或两者。 */
export const WIDGET_VIEW_MODES = ["2d", "3d"] as const;
export type WidgetViewMode = (typeof WIDGET_VIEW_MODES)[number];

export type WidgetAnchor =
  | { kind: "dock"; dock: WidgetDock; order: number }
  | { kind: "screen"; x: number; y: number }
  | { kind: "plan"; floor_id: string; x: number; y: number };

export type FloorplanWidget = {
  /** 稳定 id：同一块挂件拖动、改大小、删除都靠它认。 */
  id: string;
  type: FloorplanWidgetType;
  /** 用户改过的标题；不填用类型名。 */
  title?: string;
  size: WidgetSize;
  views: WidgetViewMode[];
  anchor: WidgetAnchor;
  /** 作用对象：摄像头、能耗传感器、播放器、日历等；不填自动挑。 */
  entity_ids?: string[];
  /** type === "card"：任意 Lovelace 卡片配置（HA 原生卡或易来自定义卡）。 */
  card?: Record<string, unknown>;
};

/** 每种挂件的默认宽度（px）；高度随内容。停靠换算与落点判定用它估位。 */
export const WIDGET_WIDTH: Record<WidgetSize, number> = { s: 220, m: 280, l: 352 };

/** 默认挂件集：三块常用信息分占三个角，户型图主体留空。 */
export function defaultFloorplanWidgets(): FloorplanWidget[] {
  return [
    { id: "weather", type: "weather", size: "s", views: ["2d", "3d"], anchor: { kind: "dock", dock: "top-right", order: 0 } },
    { id: "scenes", type: "scenes", size: "m", views: ["2d", "3d"], anchor: { kind: "dock", dock: "bottom-left", order: 0 } },
    { id: "lights", type: "lights", size: "m", views: ["2d", "3d"], anchor: { kind: "dock", dock: "bottom-right", order: 0 } }
  ];
}

/** 配置里的挂件标题 → 文案键；没有专用的（card）返回 null。 */
export function widgetTitleKey(type: FloorplanWidgetType): TranslationKey | null {
  if (type === "card") return null;
  return `floorplan.widget_${type}` as TranslationKey;
}

/**
 * 清洗配置里的挂件列表：结构不对的整块丢弃，字段不合法的回默认值，id 去重，
 * 超出上限的截断。返回 undefined 表示"没配置过"。
 */
export function normalizeFloorplanWidgets(raw: unknown): FloorplanWidget[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: FloorplanWidget[] = [];
  const ids = new Set<string>();
  for (const item of raw) {
    if (out.length >= MAX_FLOORPLAN_WIDGETS) break;
    const widget = normalizeWidget(item, ids, out);
    if (widget) {
      ids.add(widget.id);
      out.push(widget);
    }
  }
  return out;
}

/** 生成一个没被占用的挂件 id：`<类型>-<序号>`。 */
export function nextWidgetId(type: FloorplanWidgetType, existing: FloorplanWidget[]): string {
  const used = new Set(existing.map((widget) => widget.id));
  let index = existing.filter((widget) => widget.type === type).length + 1;
  let id = `${type}-${index}`;
  while (used.has(id)) {
    index += 1;
    id = `${type}-${index}`;
  }
  return id;
}

function normalizeWidget(value: unknown, ids: Set<string>, accepted: FloorplanWidget[]): FloorplanWidget | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const type = FLOORPLAN_WIDGET_TYPES.find((candidate) => candidate === record.type);
  if (!type) return null;
  let id = typeof record.id === "string" && record.id.trim() ? record.id.trim().slice(0, 48) : "";
  // 补出来的 id 必须确定：配置每次加载都会重新归一化，带随机数的话同一块挂件每刷新一次就换个 id
  if (!id || ids.has(id)) {
    const base = nextWidgetId(type, accepted);
    id = base;
    for (let n = 2; ids.has(id); n += 1) id = `${base}-${n}`;
  }
  const widget: FloorplanWidget = {
    id,
    type,
    size: WIDGET_SIZES.find((size) => size === record.size) ?? "m",
    views: normalizeViews(record.views),
    anchor: normalizeAnchor(record.anchor)
  };
  if (typeof record.title === "string" && record.title.trim()) widget.title = record.title.trim().slice(0, 48);
  if (Array.isArray(record.entity_ids)) {
    const entityIds = record.entity_ids.filter((item): item is string => typeof item === "string" && item.includes(".")).slice(0, 12);
    if (entityIds.length) widget.entity_ids = entityIds;
  }
  if (type === "card" && record.card && typeof record.card === "object" && !Array.isArray(record.card)) {
    widget.card = record.card as Record<string, unknown>;
  }
  return widget;
}

function normalizeViews(value: unknown): WidgetViewMode[] {
  if (!Array.isArray(value)) return ["2d", "3d"];
  const views = value.filter((item): item is WidgetViewMode => (WIDGET_VIEW_MODES as readonly string[]).includes(item as string));
  return views.length ? [...new Set(views)] : ["2d", "3d"];
}

function normalizeAnchor(value: unknown): WidgetAnchor {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { kind: "dock", dock: "top-left", order: 0 };
  }
  const record = value as Record<string, unknown>;
  if (record.kind === "screen") {
    const x = Number(record.x);
    const y = Number(record.y);
    if (Number.isFinite(x) && Number.isFinite(y)) return { kind: "screen", x: unit(x), y: unit(y) };
  }
  if (record.kind === "plan") {
    const x = Number(record.x);
    const y = Number(record.y);
    if (typeof record.floor_id === "string" && Number.isFinite(x) && Number.isFinite(y)) {
      return { kind: "plan", floor_id: record.floor_id, x, y };
    }
  }
  const dock = WIDGET_DOCKS.find((candidate) => candidate === record.dock) ?? "top-left";
  const order = Number.isFinite(Number(record.order)) ? Math.max(0, Math.round(Number(record.order))) : 0;
  return { kind: "dock", dock, order };
}

function unit(value: number): number {
  return Math.min(1, Math.max(0, Math.round(value * 1000) / 1000));
}
