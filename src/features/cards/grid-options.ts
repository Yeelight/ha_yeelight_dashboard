import type { LovelaceCardConfig } from "../../types";
import type { DashboardCardGridOptions, DashboardCardKind, DashboardCardSize } from "./types";
import { cardDefinitionFromType } from "./definitions";

// 每种卡片的“推荐行数”：只在画布布局和编辑器预览里当作槽位高度，
// 分区布局默认不用它（见 dashboardGridOptions）。
const GRID_OPTIONS: Record<DashboardCardKind, DashboardCardSize> = {
  hero: { columns: 12, rows: 9 },
  status: { columns: 12, rows: 5 },
  notice: { columns: 12, rows: 5 },
  light: { columns: 12, rows: 8 },
  rooms: { columns: 12, rows: 9 },
  room: { columns: 12, rows: 6 },
  devices: { columns: 12, rows: 7 },
  routines: { columns: 12, rows: 5 },
  environment: { columns: 12, rows: 7 },
  climate: { columns: 12, rows: 7 },
  air: { columns: 12, rows: 6 },
  water: { columns: 12, rows: 6 },
  power: { columns: 12, rows: 6 },
  energy: { columns: 12, rows: 6 },
  infrastructure: { columns: 12, rows: 6 },
  media: { columns: 12, rows: 7 },
  camera: { columns: 12, rows: 7 },
  cameraWall: { columns: 12, rows: 8 },
  security: { columns: 12, rows: 6 },
  presence: { columns: 12, rows: 6 },
  panelActions: { columns: 12, rows: 4 },
  image: { columns: 12, rows: 6 },
  note: { columns: 12, rows: 4 },
  ecosystem: { columns: 12, rows: 7 },
  health: { columns: 12, rows: 6 }
};

export function gridOptionsForKind(kind: DashboardCardKind): DashboardCardSize {
  return GRID_OPTIONS[kind];
}

// 画布布局（面板档）的默认占位：主视觉和几张整行卡满宽，其余半宽两列铺排。
// 画布是先定格子再放卡，行数取“内容刚好填满”的高度——多了卡内留白，少了卡内滚动。
// 分区布局不用这张表（那里高度跟内容走，见 dashboardGridOptions）。
const CANVAS_GRID_OPTIONS: Record<DashboardCardKind, DashboardCardSize> = {
  hero: { columns: 12, rows: 5 },
  status: { columns: 12, rows: 4 },
  panelActions: { columns: 12, rows: 4 },
  cameraWall: { columns: 12, rows: 6 },
  notice: { columns: 6, rows: 4 },
  light: { columns: 6, rows: 5 },
  rooms: { columns: 6, rows: 6 },
  room: { columns: 6, rows: 5 },
  devices: { columns: 6, rows: 6 },
  routines: { columns: 6, rows: 4 },
  environment: { columns: 6, rows: 5 },
  climate: { columns: 6, rows: 5 },
  air: { columns: 6, rows: 4 },
  water: { columns: 6, rows: 4 },
  power: { columns: 6, rows: 4 },
  energy: { columns: 6, rows: 4 },
  infrastructure: { columns: 6, rows: 4 },
  media: { columns: 6, rows: 5 },
  camera: { columns: 6, rows: 5 },
  security: { columns: 6, rows: 5 },
  presence: { columns: 6, rows: 5 },
  image: { columns: 6, rows: 5 },
  note: { columns: 6, rows: 3 },
  ecosystem: { columns: 6, rows: 5 },
  health: { columns: 6, rows: 5 }
};

export function canvasGridOptionsForKind(kind: DashboardCardKind): DashboardCardSize {
  return CANVAS_GRID_OPTIONS[kind];
}

export function kindFromCardType(type: unknown): DashboardCardKind {
  return cardDefinitionFromType(type)?.kind ?? "hero";
}

export function gridOptionsForConfig(
  kind: DashboardCardKind,
  gridOptions: unknown,
  fallback: DashboardCardSize = gridOptionsForKind(kind)
): DashboardCardSize {
  const override = normalizeGridOptionsOverride(gridOptions);
  return {
    columns: override?.columns ?? fallback.columns,
    rows: override?.rows ?? fallback.rows
  };
}

/**
 * 报给 HA 分区栅格的尺寸。
 *
 * 行数默认 "auto"：卡片高度跟着内容走，内容少不留白、内容多不被裁。
 * 只有用户在卡片配置里显式写了数字行数（或旧配置里带了数字）才固定高度，
 * 固定后内容超出时在卡片内部滚动。
 */
export function dashboardGridOptions(
  kind: DashboardCardKind,
  gridOptions: unknown
): DashboardCardGridOptions {
  const override = normalizeGridOptionsOverride(gridOptions);
  return {
    columns: override?.columns ?? gridOptionsForKind(kind).columns,
    rows: override?.rows ?? "auto"
  };
}

/**
 * 画布布局给每张卡补上数字尺寸：分区视图里卡片默认 rows:"auto"，
 * 但画布按槽位摆放，必须知道每张卡占几行。没写的按画布默认表（主视觉满宽、
 * 其余半宽），用户显式写了数字的照用（会被规范化到 1–12）。
 */
export function withCanvasGridOptions(card: LovelaceCardConfig): LovelaceCardConfig {
  const definition = cardDefinitionFromType(card.type);
  if (!definition) return card;
  return {
    ...card,
    grid_options: gridOptionsForConfig(definition.kind, card.grid_options, canvasGridOptionsForKind(definition.kind))
  };
}

export function normalizeGridOptionsOverride(value: unknown): Partial<DashboardCardSize> | undefined {
  const columns = optionalClampedNumber(readOption(value, "columns"), 2, 12);
  const rows = optionalClampedNumber(readOption(value, "rows"), 1, 12);
  if (columns === undefined && rows === undefined) return undefined;
  return {
    ...(columns === undefined ? {} : { columns }),
    ...(rows === undefined ? {} : { rows })
  };
}

function readOption(value: unknown, key: "columns" | "rows"): unknown {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Partial<Record<"columns" | "rows", unknown>>)[key] : undefined;
}

function optionalClampedNumber(value: unknown, min: number, max: number): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const number = Number(value);
  if (!Number.isFinite(number)) return undefined;
  return Math.min(max, Math.max(min, Math.round(number)));
}
