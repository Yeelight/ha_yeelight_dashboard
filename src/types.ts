import type { FloorplanEnvironmentConfig } from "./domain/floorplan/environment-config";
import type { FloorplanWidget } from "./domain/floorplan/widgets-model";

export type DashboardProfile = "standard" | "lighting" | "panel" | "advanced";
export type DashboardScope = "yeelight_only" | "yeelight_and_area" | "all_area_devices";
export type LayoutMode = "sections" | "canvas";
export type AreaMode = "auto" | "selected";
export type DashboardViewKey =
  | "overview"
  | "lighting"
  | "areas"
  | "routines"
  | "environment"
  | "media"
  | "health"
  | "floorplan";

export type DashboardLayoutOverride = {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  z?: number;
};

export type DashboardLayoutOverrides = Record<string, Record<string, DashboardLayoutOverride>>;

export type YeelightDashboardConfig = {
  type?: string;
  schema_version: number;
  profile: DashboardProfile;
  theme: string;
  scope: DashboardScope;
  layout_mode: LayoutMode;
  area_mode: AreaMode;
  selected_areas: string[];
  views: Record<DashboardViewKey, boolean | "auto">;
  preferences: {
    density: "comfortable" | "compact";
    show_offline: boolean;
    /** @deprecated 从首个提交起就没有任何地方消费，范围（scope）已覆盖同一需求；只为旧配置兼容保留，不再出现在编辑器里。 */
    show_non_yeelight_entities: boolean;
    scene_limit: number;
  };
  labels: {
    featured: string;
    hidden: string;
  };
  layout_overrides?: DashboardLayoutOverrides;
  /** 户型图「家庭看板」挂件：undefined = 用户没配置过（按默认集渲染），[] = 全删了。 */
  floorplan_widgets?: FloorplanWidget[];
  /** 3D 户型图的自然光 / 天气设置：默认跟随 HA（sun.sun + weather.*），手动时各项由配置决定。 */
  floorplan_environment?: FloorplanEnvironmentConfig;
};

export type HassEntity = {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
  last_changed?: string;
  last_updated?: string;
};

export type HomeAssistant = {
  states: Record<string, HassEntity>;
  /** 实例配置：目前只用 unit_system.temperature 给不带单位属性的温控 / 温度读数补单位。 */
  config?: { unit_system?: { temperature?: string } };
  areas?: AreaRegistryEntry[];
  /** HA 前端自带的设备 / 实体注册表快照（2024.3+ 的 hass 对象上直接挂着），卡片里读厂商 / 型号、entity_category。 */
  devices?: Record<string, DeviceRegistryEntry>;
  entities?: Record<string, EntityRegistryEntry>;
  language?: string;
  connected?: boolean;
  locale?: { language?: string };
  themes?: { themes?: Record<string, unknown>; darkMode?: boolean; theme?: string };
  selectedTheme?: { theme?: string; dark?: boolean };
  /** 当前登录用户：id 用来认出他自己的 person 实体；is_admin / is_owner 用来判断能不能替全家居改仪表盘配置。 */
  user?: { id?: string; is_admin?: boolean; is_owner?: boolean };
  /** HA 自己的文案本地化（预设模式、动作名等由 HA 翻译，不另抄一份词表）。 */
  localize?: (key: string, values?: Record<string, unknown>) => string;
  callService?: (
    domain: string,
    service: string,
    data?: Record<string, unknown>,
    target?: Record<string, unknown>
  ) => Promise<unknown>;
  services?: Record<string, Record<string, unknown>>;
  callWS?: <T = unknown>(message: Record<string, unknown>) => Promise<T>;
  /** 当前仪表盘的 url_path（如 "yeelight"）：挂件配置保存时要读写它的 lovelace 配置。 */
  panelUrl?: string;
  /** HA 已注册侧栏面板索引：用于判断是否启用了 /lucore-floorplan-editor 面板，未启用时不跳 404。 */
  panels?: Record<string, { url_path?: string; component_name?: string; title?: string }>;
  /** HA 前端连接对象：只用到 subscribeEvents（户型卡订阅 lucore_floorplan_saved） */
  /** subscribeEvents 是异步的：返回 Promise<unsubscribe>（曾经按同步写，断开时"unsubscribe is not a function"且监听泄漏）。 */
  connection?: {
    subscribeEvents?: (callback: (event: unknown) => void, eventType: string) => Promise<() => void>;
    /** 订阅式 WS 命令（天气预报用它）：返回 Promise<unsubscribe>，unsubscribe 可能不是函数。 */
    subscribeMessage?: (
      callback: (message: unknown) => void,
      subscription: Record<string, unknown>
    ) => Promise<unknown>;
  };
  auth?: unknown;
  /**
   * HA 前端带鉴权的 fetch。注意：运行时签名只有 (path, auth)，会忽略
   * 第三参 init —— 不能传 method/body（上传等自定义请求直接用原生 fetch
   * 加 `Bearer hass.auth.accessToken`）。未登录或用户面板里可能缺失，调用前必须判空。
   */
  fetchWithAuth?: (path: string, auth: unknown) => Promise<Response>;
};

export type AreaRegistryEntry = {
  area_id: string;
  name: string;
  icon?: string | null;
  floor_id?: string | null;
};

export type DeviceRegistryEntry = {
  id: string;
  area_id?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  name?: string | null;
  name_by_user?: string | null;
};

export type EntityRegistryEntry = {
  entity_id: string;
  platform?: string;
  device_id?: string | null;
  area_id?: string | null;
  labels?: string[];
  disabled_by?: string | null;
  hidden_by?: string | null;
  entity_category?: string | null;
  device_class?: string | null;
};

export type RegistryData = {
  areas: AreaRegistryEntry[];
  devices: DeviceRegistryEntry[];
  entities: EntityRegistryEntry[];
  floors: Array<Record<string, unknown>>;
  labels: Array<Record<string, unknown>>;
  error?: string;
};

export type LovelaceCardConfig = Record<string, unknown> & { type: string };
export type LovelaceSectionConfig = {
  type?: string;
  title?: string;
  /** 视图像素列数上限；户型图是整块画布，限 1 列让它占满整行 */
  max_columns?: number;
  cards: LovelaceCardConfig[];
};
export type LovelaceViewConfig = {
  title: string;
  path: string;
  icon?: string;
  type?: string;
  theme?: string;
  sections?: LovelaceSectionConfig[];
  /** sections 视图最多铺几列（HA 默认随内容 1~4 列浮动；固定列数，卡片左缘才不会跳）。 */
  max_columns?: number;
  cards?: LovelaceCardConfig[];
  style?: Record<string, string>;
  subview?: boolean;
};
export type LovelaceDashboardConfig = { views: LovelaceViewConfig[] };

export type DashboardCustomStrategy = {
  type: string;
  strategyType: "dashboard" | "view";
  name: string;
  description?: string;
  documentationURL?: string;
};

declare global {
  interface Window {
    customStrategies?: DashboardCustomStrategy[];
    customCards?: Array<Record<string, unknown>>;
  }
}
