import type {
  AreaMode,
  DashboardLayoutOverride,
  DashboardLayoutOverrides,
  DashboardProfile,
  DashboardScope,
  DashboardViewKey,
  LayoutMode,
  YeelightDashboardConfig
} from "../../types";
import { normalizeEnvironmentConfig } from "../../domain/floorplan/environment-config";
import { normalizeFloorplanWidgets } from "../../domain/floorplan/widgets-model";

export const STRATEGY_TYPE = "yeelight-dashboard";
export const STRATEGY_CONFIG_TYPE = `custom:${STRATEGY_TYPE}`;
export const STRATEGY_TAG = "ll-strategy-dashboard-yeelight-dashboard";
export const EDITOR_TAG = "yeelight-dashboard-strategy-editor";
/**
 * 「跟随用户主题」：仪表盘不自带主题，视图沿用用户在个人资料里选的那一套
 * （侧栏、弹框本来就用它）。取值沿用 HA 自己的写法 backend-selected——
 * dashboard 原生配置里它表示「用后端保存的用户主题」；这里的机制是把取值归一后，
 * 生成视图时干脆不写 theme 键，视图就继承全局主题。
 */
export const FOLLOW_USER_THEME = "backend-selected";
/** 跟随用户主题的各种写法（空串、follow、大小写变体）都归一到这一个值。 */
const FOLLOW_USER_THEME_ALIASES = new Set(["backend-selected", "backend_selected", "follow", "follow-user", "user", "default"]);
/**
 * 配置结构版本：2 起 profile 默认主题不再用 Yeelight Minimal（会刷白仪表盘）；
 * 3 起多出 floorplan_widgets（户型图看板挂件）；
 * 4 起四个模式预设（standard / lighting / panel / advanced）默认都跟随用户主题（见 FOLLOW_USER_THEME），
 * 并多出 floorplan_environment（3D 户型图自然光设置）。
 */
export const CONFIG_SCHEMA_VERSION = 4;

const DEFAULT_VIEWS: Record<DashboardViewKey, boolean | "auto"> = {
  overview: true,
  lighting: true,
  areas: true,
  routines: true,
  environment: "auto",
  media: "auto",
  health: true,
  floorplan: "auto"
};

const PROFILE_DEFAULTS: Record<
  DashboardProfile,
  Partial<Pick<YeelightDashboardConfig, "theme" | "scope" | "layout_mode">> & {
    views?: Partial<Record<DashboardViewKey, boolean | "auto">>;
    preferences?: Partial<YeelightDashboardConfig["preferences"]>;
  }
> = {
  standard: {
    // 默认跟随用户主题：之前这里固定写一个主题，用户在个人资料里换成浅色后，
    // 侧栏跟着变浅、内容区仍是深色，一页出现两套皮。显式主题仍可在 THEME_OPTIONS 里自选。
    theme: FOLLOW_USER_THEME,
    scope: "yeelight_and_area",
    layout_mode: "sections"
  },
  lighting: {
    // 灯景 / 面板两档以前各自固定一个主题，和 standard / advanced 一样会跟用户个人资料里的主题脱节；
    // 四档统一跟随用户主题，Yeelight Light / Yeelight Panel 仍可在 THEME_OPTIONS 里自选。
    theme: FOLLOW_USER_THEME,
    // 灯景档曾钉死 yeelight_only：分类器只认 yeelight_pro 平台和 Yeelight / Lucore 厂商文本，
    // 网关代管的灯、第三方灯一概不算「易来」，家里明明有灯，总览和灯光页却一起空。
    // 范围规则与 standard 档和总览空态说明（「易来设备或已分配到区域的实体」）保持同一句承诺。
    scope: "yeelight_and_area",
    layout_mode: "sections",
    views: { areas: true, environment: false, media: false },
    preferences: { show_non_yeelight_entities: false, scene_limit: 6 }
  },
  panel: {
    theme: FOLLOW_USER_THEME,
    scope: "yeelight_and_area",
    layout_mode: "canvas",
    views: { health: false, media: false },
    preferences: { density: "compact", scene_limit: 6 }
  },
  advanced: {
    theme: FOLLOW_USER_THEME,
    scope: "all_area_devices",
    layout_mode: "sections",
    views: { environment: true, media: "auto", health: true },
    preferences: { show_non_yeelight_entities: true, scene_limit: 12 }
  }
};

export function defaultConfig(): YeelightDashboardConfig {
  const profileDefaults = PROFILE_DEFAULTS.standard;
  return {
    type: STRATEGY_CONFIG_TYPE,
    schema_version: CONFIG_SCHEMA_VERSION,
    profile: "standard",
    theme: profileDefaults.theme || FOLLOW_USER_THEME,
    scope: profileDefaults.scope || "yeelight_and_area",
    layout_mode: profileDefaults.layout_mode || "sections",
    area_mode: "auto",
    selected_areas: [],
    views: { ...DEFAULT_VIEWS },
    preferences: {
      density: "comfortable",
      show_offline: true,
      show_non_yeelight_entities: true,
      scene_limit: 8
    },
    labels: {
      featured: "",
      hidden: ""
    }
  };
}

/**
 * 各档位曾经写死进 storage 的默认主题（按最后出现的 schema 版本从小到大）。
 *
 * schema 1 时期 standard / advanced 把默认主题 Yeelight Minimal 持久化进 storage——Minimal 自带
 * modes.light/dark 两套分支，HA 在 darkMode=false（用户系统没开夜间）时套它的浅色分支，会让 view
 * 容器把 --ha-card-background 重算成 #FFFFFF，整块仪表盘变白底。schema 2 / 3 时期 lighting / panel
 * 两个档位同样把各自的 Yeelight Light / Yeelight Panel 写了进去。
 *
 * 这些存量值来自旧默认，不是用户手选，所以升级到 schema 4 时统一改成跟随用户主题；
 * 升上来之后用户再手动选这些主题就照存不误。
 */
const LEGACY_PROFILE_THEMES: Record<DashboardProfile, string[]> = {
  standard: ["Yeelight Minimal"],
  advanced: ["Yeelight Minimal"],
  lighting: ["Yeelight Light"],
  panel: ["Yeelight Panel"]
};

/** 主题取值归一：跟随用户主题的各种写法归一；空值退回该 profile 的默认主题。 */
export function normalizeTheme(theme: unknown, fallback: string = FOLLOW_USER_THEME): string {
  const raw = typeof theme === "string" ? theme.trim() : "";
  if (!raw || FOLLOW_USER_THEME_ALIASES.has(raw.toLowerCase())) return fallback;
  return raw;
}

/** schema 2 / 3 时期 standard 与 advanced 还把当时的默认值 Yeelight Dark 一并写进了 storage。 */
const LEGACY_DARK_PROFILES: DashboardProfile[] = ["standard", "advanced"];

function migrateTheme(
  profile: DashboardProfile,
  theme: unknown,
  profileDefaults: { theme?: string },
  schemaVersion: number
): string {
  const fallback = profileDefaults.theme || FOLLOW_USER_THEME;
  const raw = typeof theme === "string" ? theme.trim() : "";
  if (schemaVersion < 4 && LEGACY_PROFILE_THEMES[profile].includes(raw)) return fallback;
  if (schemaVersion < 4 && raw === "Yeelight Dark" && LEGACY_DARK_PROFILES.includes(profile)) return fallback;
  return normalizeTheme(raw, fallback);
}

export function normalizeConfig(input?: Partial<YeelightDashboardConfig>): YeelightDashboardConfig {
  const base = defaultConfig();
  const profile = enumValue(input?.profile, ["standard", "lighting", "panel", "advanced"], base.profile);
  const profileDefaults = PROFILE_DEFAULTS[profile];
  // 主题迁移只针对旧版本（那时的 Minimal / Yeelight Dark 来自旧默认值，不是用户手选）；
  // 当前版本里用户手选的主题照存不误，所以要比的是输入自带的版本号。
  const schemaVersion = Number(input?.schema_version ?? 1);
  const defaultPreferences = { ...base.preferences, ...(profileDefaults.preferences || {}) };
  return {
    ...base,
    ...input,
    type: STRATEGY_CONFIG_TYPE,
    schema_version: CONFIG_SCHEMA_VERSION,
    profile,
    theme: migrateTheme(profile, input?.theme, profileDefaults, schemaVersion),
    scope: enumValue(input?.scope, ["yeelight_only", "yeelight_and_area", "all_area_devices"], profileDefaults.scope || base.scope),
    layout_mode: enumValue(input?.layout_mode, ["sections", "canvas"], profileDefaults.layout_mode || base.layout_mode),
    area_mode: enumValue(input?.area_mode, ["auto", "selected"], base.area_mode),
    selected_areas: uniqueStrings(input?.selected_areas),
    views: { ...base.views, ...(profileDefaults.views || {}), ...(input?.views || {}) },
    preferences: {
      ...defaultPreferences,
      ...(input?.preferences || {}),
      density: enumValue(input?.preferences?.density, ["comfortable", "compact"], defaultPreferences.density),
      show_offline: booleanValue(input?.preferences?.show_offline, defaultPreferences.show_offline),
      show_non_yeelight_entities: booleanValue(
        input?.preferences?.show_non_yeelight_entities,
        defaultPreferences.show_non_yeelight_entities
      ),
      scene_limit: clampNumber(input?.preferences?.scene_limit, 1, 24, defaultPreferences.scene_limit)
    },
    labels: { ...base.labels, ...(input?.labels || {}) },
    layout_overrides: normalizeLayoutOverrides(input?.layout_overrides),
    floorplan_widgets: normalizeFloorplanWidgets(input?.floorplan_widgets),
    floorplan_environment: normalizeEnvironmentConfig(input?.floorplan_environment)
  };
}

function enumValue<T extends string>(value: unknown, allowed: T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, Math.round(number)));
}

function booleanValue(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function uniqueStrings(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === "string" && item.trim().length > 0))] : [];
}

/**
 * 配方收敛后不再出现的卡键：用户以前在画布模式给这些卡摆过的位置，迁到承接它内容的新卡上，
 * 而不是静默丢掉。多个旧键指向同一个新键时，先到先得（按对象键顺序）。
 */
export const LEGACY_LAYOUT_KEYS: Record<string, string> = {
  "lighting.status": "lighting.overview",
  "lighting.devices": "lighting.overview",
  "lighting.native.light": "lighting.overview",
  "lighting.native": "lighting.overview",
  "routines.panel_actions": "routines.summary",
  "routines.quick": "routines.summary",
  "routines.commands": "routines.summary",
  "routines.scripts": "routines.summary",
  "routines.automations": "routines.summary",
  "routines.schedule": "routines.summary",
  "routines.buttons": "routines.summary",
  "health.updates": "health.summary",
  "health.repairs_backup": "health.summary",
  "health.network": "health.summary",
  "health.events": "health.summary",
  "health.history_product": "health.summary",
  "health.security_alarm": "health.security",
  "health.security_lock": "health.security",
  "health.security_sensors": "health.security",
  "health.presence_family": "health.presence",
  "health.presence_people": "health.presence",
  "health.presence_tracker": "health.presence",
  "health.infrastructure_router": "health.infrastructure",
  "health.infrastructure_nas": "health.infrastructure",
  "health.infrastructure_pve": "health.infrastructure",
  "health.infrastructure_server_list": "health.infrastructure",
  "health.infrastructure_pve_list": "health.infrastructure"
};

/**
 * 把一个视图里已废弃的卡键搬到对应的新卡键上。
 * 新键自己已经有位置时保留新键；多个旧键指向同一个新键时，按对象键顺序先到先得。
 */
export function migrateLayoutKeys(viewOverrides: Record<string, DashboardLayoutOverride> | undefined): Record<string, DashboardLayoutOverride> {
  const entries = Object.entries(viewOverrides || {});
  const migrated: Record<string, DashboardLayoutOverride> = {};
  for (const [key, box] of entries) {
    if (!LEGACY_LAYOUT_KEYS[key]) migrated[key] = box;
  }
  for (const [key, box] of entries) {
    const target = LEGACY_LAYOUT_KEYS[key];
    if (target && !(target in migrated)) migrated[target] = box;
  }
  return migrated;
}

function normalizeLayoutOverrides(value: unknown): DashboardLayoutOverrides | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const normalized: DashboardLayoutOverrides = {};
  for (const [view, cards] of Object.entries(value)) {
    if (!VIEW_OPTIONS.includes(view as DashboardViewKey) || !cards || typeof cards !== "object" || Array.isArray(cards)) continue;
    const viewOverrides: Record<string, DashboardLayoutOverride> = {};
    for (const [key, override] of Object.entries(cards)) {
      if (!key.trim() || !override || typeof override !== "object" || Array.isArray(override)) continue;
      const box = normalizeBox(override as Record<string, unknown>);
      if (Object.keys(box).length) viewOverrides[key] = box;
    }
    if (Object.keys(viewOverrides).length) normalized[view] = migrateLayoutKeys(viewOverrides);
  }
  return Object.keys(normalized).length ? normalized : undefined;
}

function normalizeBox(value: Record<string, unknown>): DashboardLayoutOverride {
  const box: DashboardLayoutOverride = {};
  for (const key of ["x", "y", "w", "h", "z"] as const) {
    const number = Number(value[key]);
    if (Number.isFinite(number)) box[key] = Math.round(number);
  }
  return box;
}

export const PROFILE_OPTIONS: DashboardProfile[] = ["standard", "lighting", "panel", "advanced"];
export const SCOPE_OPTIONS: DashboardScope[] = ["yeelight_only", "yeelight_and_area", "all_area_devices"];
export const LAYOUT_OPTIONS: LayoutMode[] = ["sections", "canvas"];
export const AREA_MODE_OPTIONS: AreaMode[] = ["auto", "selected"];
export const VIEW_OPTIONS: DashboardViewKey[] = ["overview", "lighting", "areas", "routines", "environment", "media", "health", "floorplan"];
export const THEME_OPTIONS = [
  FOLLOW_USER_THEME,
  "Yeelight Minimal",
  "Yeelight Light",
  "Yeelight Dark",
  "Yeelight Panel",
  "Yeelight Classic Light",
  "Yeelight Classic Dark"
];
