import type { HassEntity, HomeAssistant } from "../../types";

export type DashboardCardKind =
  | "hero"
  | "status"
  | "notice"
  | "light"
  | "rooms"
  | "room"
  | "devices"
  | "routines"
  | "environment"
  | "climate"
  | "air"
  | "water"
  | "power"
  | "energy"
  | "infrastructure"
  | "media"
  | "camera"
  | "cameraWall"
  | "security"
  | "presence"
  | "panelActions"
  | "image"
  | "note"
  | "ecosystem"
  | "health";

// 报给 HA 分区栅格的尺寸：rows 为 "auto" 时卡片按内容自然撑高。
export type DashboardCardGridOptions = {
  columns: number;
  rows: number | "auto";
};

// 纯数字尺寸，给画布布局与编辑器预览用（画布的槽位必须知道行数）。
export type DashboardCardSize = {
  columns: number;
  rows: number;
};

export type DashboardAreaSummary = {
  areaId: string;
  name: string;
  entityCount: number;
  lightCount: number;
  activeLightCount: number;
  routineCount: number;
  issueCount: number;
};

export type DashboardCardConfig = {
  type: string;
  title?: string;
  subtitle?: string;
  subtype?: string;
  content?: string;
  image_url?: string;
  image_urls?: string[];
  url?: string;
  entities?: string[];
  area_summaries?: DashboardAreaSummary[];
  density?: "comfortable" | "compact";
  item_limit?: number;
  show_metrics?: boolean;
  // 头部指标白名单（metric.* 词条名）。不写 = 该类卡片的全部指标；
  // 同一页里同一个数字只在一张卡上出现，配方用它把重复的指标收掉；写空数组 = 不显示指标行。
  metrics?: string[];
  show_actions?: boolean;
  show_area_summaries?: boolean;
  variant?: "standard" | "compact" | "panel";
  // 进阶档增量：卡片内要显示的分区。配方按档位决定放哪些分区，
  // 不写时各卡用默认分区（见 cards/config.ts 的 defaultZonesFor）。
  zones?: string[];
  // 实体 → 区域 id。配方从注册表算好写进卡配置，卡内按房间分组时不必再查注册表。
  area_by_entity?: Record<string, string>;
  grid_options?: Partial<DashboardCardGridOptions>;
};

export type NormalizedEntity = {
  entityId: string;
  domain: string;
  state: string;
  name: string;
  icon: string;
  available: boolean;
  readOnly: boolean;
  attributes: Record<string, unknown>;
  /** 实体注册表的 entity_category（config / diagnostic）：健康类卡把这些「设置项」当设备故障算进去是误报。 */
  category?: string;
  /** 设备注册表的厂商 / 型号（hass.devices 上有才填）。 */
  manufacturer?: string;
  model?: string;
  /** 状态最近一次真正变化的时间：场景用它表示「上次激活」。 */
  lastChanged?: string;
};

export type DashboardCardSummary = {
  entities: NormalizedEntity[];
  lights: NormalizedEntity[];
  activeLights: NormalizedEntity[];
  routines: NormalizedEntity[];
  controllable: NormalizedEntity[];
  updates: NormalizedEntity[];
  unknown: NormalizedEntity[];
  issues: NormalizedEntity[];
  unavailable: NormalizedEntity[];
  online: NormalizedEntity[];
};

export type CardActionHost = HTMLElement & { hass?: HomeAssistant };

export type { HassEntity, HomeAssistant };
