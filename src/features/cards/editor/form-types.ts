import type { DashboardCardConfig } from "../types";

/** 表单原始值：ha-form 的 value-changed 与原生 input 都往这里收敛。 */
export type FormValue = Record<string, unknown>;
/** ha-form 的 schema 数组。 */
export type FormSchema = Array<Record<string, unknown>>;
/** 编辑器向上抛出的卡片补丁。 */
export type EditorPatch = Partial<DashboardCardConfig>;

/** 只保留有值的字段，避免把 undefined 写进表单数据显示成空选项。 */
export function pickDefined(value: FormValue): FormValue {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined));
}

/** 空字符串等同于"用户清空"，要转成 undefined 才能真正删掉配置项。 */
export function cleanPatch<T extends Record<string, unknown>>(patch: T): T {
  return Object.fromEntries(Object.entries(patch).map(([key, value]) => [key, value === "" ? undefined : value])) as T;
}

export function has(value: FormValue, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

export function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export function asOptionalNumber(value: unknown): number | undefined {
  if (value === "" || value === undefined || value === null) return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

export function asBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

export function asDensity(value: unknown): DashboardCardConfig["density"] | undefined {
  return value === "comfortable" || value === "compact" ? value : undefined;
}

export function asVariant(value: unknown): DashboardCardConfig["variant"] | undefined {
  return value === "standard" || value === "compact" || value === "panel" ? value : undefined;
}

export function valueAsNumber(event: Event): number | undefined {
  return asOptionalNumber((event.target as HTMLInputElement).value);
}

/** 写一格栅格尺寸：值为空就删键，全空则整个 grid_options 去掉。 */
export function setOptionalNumber(
  target: Partial<NonNullable<DashboardCardConfig["grid_options"]>>,
  key: "columns" | "rows",
  value: unknown
): void {
  const number = asOptionalNumber(value);
  if (number === undefined) {
    delete target[key];
    return;
  }
  target[key] = number;
}

/** 原生表单单点改栅格时的补丁（ha-form 路径走 setOptionalNumber）。 */
export function gridPatch(
  config: DashboardCardConfig,
  key: "columns" | "rows",
  value: number | undefined
): EditorPatch {
  const gridOptions = { ...(config.grid_options || {}) };
  if (value === undefined) {
    delete gridOptions[key];
  } else {
    gridOptions[key] = value;
  }
  return { grid_options: Object.keys(gridOptions).length ? gridOptions : undefined };
}
