import { buildOnboardingCard, onboardingPending } from "../features/onboarding/onboarding";
import { emptyStateCard } from "../features/cards/empty-state-card";
import type { DashboardContext } from "../domain/home/context";
import { localize } from "../shared/i18n/index";
import type { LovelaceCardConfig, LovelaceSectionConfig } from "../types";
import {
  areaByEntity,
  areaSummaries,
  areaSummary,
  cameraEntities,
  domainEntities,
  environmentEntities,
  featuredAreaEntities,
  infrastructureEntities,
  mediaEntities,
  populatedAreas,
  presenceEntities,
  routineEntities,
  securityEntities,
  visibleAreaEntities,
  waterEntities
} from "./entity-groups";
import {
  areaProductCards,
  dashboardCard,
  environmentProductCards,
  mediaProductCards,
  mediaUtilityProductCards,
  nativeExtrasEnabled,
  optionalDashboardCard,
  phaseAOverviewCards
} from "./product-cards";
import {
  AREA_NATIVE_LEGACY_WIDGETS,
  ENVIRONMENT_NATIVE_LEGACY_WIDGETS,
  FOUNDATION_NATIVE_LEGACY_WIDGETS,
  HEALTH_NATIVE_LEGACY_WIDGETS,
  LIGHTING_NATIVE_LEGACY_WIDGETS,
  MEDIA_NATIVE_LEGACY_WIDGETS,
  ROUTINE_NATIVE_LEGACY_WIDGETS,
  areaNativeCards,
  environmentNativeCards,
  healthNativeCards,
  mediaNativeCards,
  routineNativeCards,
  routineNativeEntities,
  tiles
} from "./native-cards";

export type RecipeTarget =
  | "overview"
  | "lighting"
  | "areas"
  | "routines"
  | "environment"
  | "media"
  | "health"
  | "floorplan";

export type DashboardRecipe = {
  id: string;
  target: RecipeTarget;
  priority: number;
  sourceLegacyWidgets: string[];
  match(context: DashboardContext): boolean;
  build(context: DashboardContext): LovelaceSectionConfig[];
};

export const RECIPES: DashboardRecipe[] = [
  {
    id: "overview-core",
    target: "overview",
    priority: 10,
    sourceLegacyWidgets: ["hero", "panel-hero", "time-card", "daily-quote-card", "status", "notice", "rooms", "favorite-lights", "quick-scenes", "ecosystem", "health", ...FOUNDATION_NATIVE_LEGACY_WIDGETS],
    match: () => true,
    build: (context) => [
      // 向导卡是 position:fixed 的悬浮层，脱离文档流、不占栅格；
      // 但它必须挂在已有一个 section 里——单独成 section 会让那个 section
      // 因唯一子元素脱离文档流而塌成空列，就是页面上多出来的那一条空白。
      section(context, localize(context.hass, "section.home"), [
        // 向导的每一步都要进设置页（HA 的 /config 只对管理员开放），非管理员不该被一块点不动的悬浮层挡住。
        ...(onboardingPending(context.hass) && context.hass?.user?.is_admin === true ? [buildOnboardingCard()] : []),
        // 总览里每个数字只出现一次：英雄卡头部留「实体 / 房间 / 在线」，
        // 亮灯数在标题句里，问题数给「提醒」卡，例程与控制项数在副标题里。
        dashboardCard(context, "hero", context.entities, "overview.hero", {
          subtype: "panel",
          area_summaries: areaSummaries(context),
          metrics: ["metric.entities", "metric.rooms", "metric.online"]
        })
      ]),
      section(context, localize(context.hass, "section.control"), [
        dashboardCard(context, "light", domainEntities(context, "light"), "overview.lights", { subtype: "favorites", metrics: ["metric.lights"] }),
        dashboardCard(context, "rooms", context.entities, "overview.rooms", {
          subtype: "overview",
          area_summaries: areaSummaries(context),
          // 问题数在「提醒」卡头部已经报过，这里不再重复。
          metrics: []
        })
      ]),
      section(context, localize(context.hass, "section.operations"), [
        // 总览里只在真有场景/自动化时才放快捷入口；没有就交给「场景」页的空态引导。
        // 头部不重复「例程」总数（英雄卡副标题已有），各类型的数量下面的快捷块里都有。
        ...optionalDashboardCard(context, "routines", routineEntities(context), "overview.routines", { subtype: "quick", metrics: [] }),
        dashboardCard(context, "notice", context.entities, "overview.notice"),
        ...phaseAOverviewCards(context)
      ])
    ]
  },
  {
    id: "lighting-native",
    target: "lighting",
    priority: 20,
    sourceLegacyWidgets: ["favorite-lights", "light-status-card", "light-overview-card", "light-devices", ...LIGHTING_NATIVE_LEGACY_WIDGETS],
    match: (context) => domainEntities(context, "light").length > 0,
    build: lightingProductCards
  },
  {
    id: "areas-product",
    target: "areas",
    priority: 30,
    sourceLegacyWidgets: ["rooms", "room-card", "room-devices", "devices", "device-list", "device-single", "universal-card", ...AREA_NATIVE_LEGACY_WIDGETS],
    match: (context) => context.index.areas.length > 0,
    build: (context) => [
      section(context, localize(context.hass, "section.devices"), [
        ...areaProductCards(context),
        dashboardCard(context, "rooms", context.entities, "areas.rooms", { subtype: "overview", area_summaries: areaSummaries(context) })
      ]),
      ...(nativeExtrasEnabled(context) ? optionalSections(context, localize(context.hass, "section.native_controls"), areaNativeCards(context)) : []),
      ...populatedAreas(context).slice(0, 8).map((area) => areaSection(context, area))
    ]
  },
  {
    id: "routines-product",
    target: "routines",
    priority: 40,
    sourceLegacyWidgets: ["quick-scenes", "scene-list", "quick-command-card", "script-panel", "automations", "schedule", "scene-single-card", "automation-single-card", "script-single-card", "button-card", "panel-actions", ...ROUTINE_NATIVE_LEGACY_WIDGETS],
    match: (context) => routineEntities(context).length > 0 || (nativeExtrasEnabled(context) && routineNativeEntities(context).length > 0),
    build: (context) => routineSections(context)
  },
  {
    id: "environment-product",
    target: "environment",
    priority: 50,
    sourceLegacyWidgets: ["weather", "weather-card", "sensor-card", "illuminance-card", "climate", "climate-card", "fan-card", "humidifier-card", "water-purifier-card", "socket-card", "electricity-card", "energy", "insights", ...ENVIRONMENT_NATIVE_LEGACY_WIDGETS],
    match: (context) => environmentEntities(context).length > 0,
    build: (context) => [
      section(context, localize(context.hass, "section.environment"), [...environmentProductCards(context), ...optionalDashboardCard(context, "water", waterEntities(context), "environment.water", { subtype: "purifier" })]),
      ...optionalSections(context, localize(context.hass, "section.native_controls"), environmentNativeCards(context))
    ]
  },
  {
    id: "media-native",
    target: "media",
    priority: 60,
    sourceLegacyWidgets: ["media", "media-player-card", "max-player-card", "broadcast-radio-card", "voice-assistant-card", "remote-card", "cameras", "camera-card", "camera-wall-card", "image", "image-carousel", ...MEDIA_NATIVE_LEGACY_WIDGETS],
    match: (context) => mediaEntities(context).length > 0 || cameraEntities(context).length > 0,
    build: (context) => [
      section(context, localize(context.hass, "section.media"), [...mediaProductCards(context), ...mediaUtilityProductCards(context)]),
      ...optionalSections(context, localize(context.hass, "section.cameras"), [
        ...optionalDashboardCard(context, "camera", cameraEntities(context), "media.cameras", { subtype: "overview" }),
        // 单路画面和摄像头墙与上面的总览用的是同一批摄像头，只在进阶档铺开。
        ...(nativeExtrasEnabled(context)
          ? [
              ...optionalDashboardCard(context, "camera", cameraEntities(context).slice(0, 1), "media.camera_single", { subtype: "single" }),
              ...optionalDashboardCard(context, "cameraWall", cameraEntities(context), "media.camera_wall", { subtype: "wall" })
            ]
          : [])
      ]),
      ...optionalSections(context, localize(context.hass, "section.native_controls"), mediaNativeCards(context, nativeExtrasEnabled(context) ? 4 : 2))
    ]
  },
  {
    id: "health-native",
    target: "health",
    priority: 70,
    sourceLegacyWidgets: [
      "ecosystem",
      "health",
      "updates-card",
      "repairs-backup-card",
      "iot-network-card",
      "events",
      "history",
      "text-note",
      "security",
      "alarm-card",
      "lock-card",
      "binary-sensor-card",
      "motion-card",
      "people",
      "family-card",
      "device-tracker-card",
      "server-card",
      "router-card",
      "nas-card",
      "pve-card",
      "server-devices",
      "pve-devices",
      ...HEALTH_NATIVE_LEGACY_WIDGETS
    ],
    match: () => true,
    build: (context) => [
      // 健康页收敛为 4 张卡：设备健康（需处理 / 固件 / 备份修复 / 网络 / 事件）、安防、人员、网络与主机。
      // 原来按子类型铺开的 16 张（healthProductCards）不再进配方，只保留给用户手动添加。
      section(context, localize(context.hass, "section.health"), [
        dashboardCard(context, "health", context.entities, "health.summary", {
          subtype: "overview",
          zones: ["hero", "issues", "updates", "repairs", "network", "events"],
          item_limit: 6
        }),
        ...optionalDashboardCard(context, "security", securityEntities(context), "health.security", { subtype: "overview" }),
        ...optionalDashboardCard(context, "presence", presenceEntities(context), "health.presence", { subtype: "overview" }),
        ...optionalDashboardCard(context, "infrastructure", infrastructureEntities(context), "health.infrastructure", { subtype: "overview" })
      ]),
      ...(nativeExtrasEnabled(context) ? optionalSections(context, localize(context.hass, "section.native_controls"), healthNativeCards(context)) : [])
    ]
  }
];

export function buildRecipeSections(target: RecipeTarget, context: DashboardContext): LovelaceSectionConfig[] {
  return RECIPES.filter((recipe) => recipe.target === target && recipe.match(context))
    .sort((a, b) => a.priority - b.priority)
    .flatMap((recipe) => recipe.build(context));
}

/** 一个分区；里面一张卡都没有时放一张空态卡，而不是留一条英文占位文字。 */
function section(context: DashboardContext, title: string, cards: LovelaceCardConfig[]): LovelaceSectionConfig {
  return { type: "grid", title, cards: cards.length ? cards : [emptyStateCard({ title, text: localize(context.hass, "empty.no_entities") }, `empty.${title}`)] };
}

function optionalSections(context: DashboardContext, title: string, cards: LovelaceCardConfig[]): LovelaceSectionConfig[] {
  return cards.length ? [section(context, title, cards)] : [];
}

/**
 * 每个房间一个分区：分区标题就是房间名，下面是这个房间的设备。
 * 不再叠一张房间摘要卡——它列的和下面的设备是同一批，叠着放既重复又容易对不上；房间汇总留给「房间」卡。
 */
function areaSection(context: DashboardContext, area: { area_id: string; name: string }): LovelaceSectionConfig {
  const key = `area.${area.area_id}`;
  return section(context, area.name, [...tiles(featuredAreaEntities(context, area.area_id).slice(0, 12), key)]);
}

function routineSections(context: DashboardContext): LovelaceSectionConfig[] {
  const routines = routineEntities(context);
  // 场景页只放一张「场景」卡：场景 / 脚本 / 自动化 / 日程 / 按钮 五个分区都在卡内。
  // 原来按子类型各出一张（quick/commands/scripts/automations/schedule/button）的做法只保留给用户手动添加。
  const productCards = [
    ...optionalDashboardCard(context, "routines", routines, "routines.summary", {
      subtype: "overview",
      zones: ["scenes", "scripts", "automations", "schedule", "buttons"],
      // 每个分区最多列 6 条：五个分区叠在一张卡里，放满了整张卡会比一屏还高；超出部分计数写成「已列 / 总数」
      item_limit: 6
    })
  ];
  return [
    ...optionalSections(context, localize(context.hass, "section.routines"), productCards),
    ...(nativeExtrasEnabled(context) ? optionalSections(context, localize(context.hass, "section.native_controls"), routineNativeCards(context, "routines")) : [])
  ];
}

/**
 * 灯光页：「灯光」卡（在开行 + 全部灯光按房间折叠）与「按房间看灯光」卡各占一个分区并排，
 * 不再挤在同一个约 500px 的居中分区里。进阶档的增量只是行内亮度 / 色温读数（zones 里带 "detailed"）。
 */
function lightingProductCards(context: DashboardContext): LovelaceSectionConfig[] {
  const lights = domainEntities(context, "light");
  const advanced = context.config.profile === "advanced";
  const areas = areaSummaries(context);
  return [
    section(context, localize(context.hass, "section.lighting"), [
      dashboardCard(context, "light", lights, "lighting.overview", {
        subtype: "overview",
        item_limit: advanced ? 8 : 6,
        area_summaries: areas,
        area_by_entity: areaByEntity(context, lights),
        zones: ["on", "all", ...(advanced ? ["detailed"] : [])]
      })
    ]),
    ...(areas.length ? optionalSections(context, localize(context.hass, "recipe.lighting.rooms.title"), [dashboardCard(context, "rooms", context.entities, "lighting.rooms", { subtype: "overview", area_summaries: areas, item_limit: 6 })]) : [])
  ];
}
