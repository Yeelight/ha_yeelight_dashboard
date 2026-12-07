import type { DashboardContext } from "../../../domain/home/context";
import { buildCanvasCards, canvasStyle } from "../../../shared/layout/canvas-layout";
import type { CanvasLayoutOverride } from "../../../shared/layout/types";
import { resolveRecipeSections, type RecipeTarget } from "../../../recipes/index";
import { EN } from "../../../shared/i18n/en";
import { localize, type TranslationKey } from "../../../shared/i18n/index";
import type { HomeAssistant, LovelaceCardConfig, LovelaceSectionConfig, LovelaceViewConfig } from "../../../types";
import { CANVAS_VIEW_TAG } from "./canvas-view";
import { BALANCED_COLUMNS, balanceSections, dedupeSectionCards } from "./balance-sections";
import { FOLLOW_USER_THEME } from "../config";
import { emptyStateCard } from "../../cards/empty-state-card";
import { withCanvasGridOptions } from "../../cards/grid-options";
import { buildOnboardingCard, onboardingPending } from "../../onboarding/onboarding";

const VIEW_META: Record<RecipeTarget, { titleKey: TranslationKey; path: string; icon: string }> = {
  overview: { titleKey: "view.overview", path: "overview", icon: "mdi:view-dashboard" },
  lighting: { titleKey: "view.lighting", path: "lighting", icon: "mdi:lightbulb-group" },
  // 户型图 tab 用的也是 mdi:floor-plan：两个 tab 同一个图标，只能靠位置分辨
  areas: { titleKey: "view.areas", path: "areas", icon: "mdi:home-variant-outline" },
  routines: { titleKey: "view.routines", path: "scenes", icon: "mdi:movie-open-play" },
  environment: { titleKey: "view.environment", path: "environment", icon: "mdi:thermometer" },
  media: { titleKey: "view.media", path: "media", icon: "mdi:play-network" },
  health: { titleKey: "view.health", path: "health", icon: "mdi:heart-pulse" },
  floorplan: { titleKey: "view.floorplan", path: "floorplan", icon: "mdi:floor-plan" }
};

/** 视图空着时那一个“下一步”按钮：没有文案词条的视图不出按钮。 */
const EMPTY_VIEW_ACTIONS: Partial<Record<RecipeTarget, { labelKey: TranslationKey; path: string }>> = {
  lighting: { labelKey: "empty.action.add_devices", path: "/config/devices" },
  environment: { labelKey: "empty.action.add_devices", path: "/config/devices" },
  media: { labelKey: "empty.action.add_devices", path: "/config/devices" },
  areas: { labelKey: "empty.action.manage_areas", path: "/config/areas" },
  routines: { labelKey: "empty.action.create_scene", path: "/config/scene/dashboard" }
};

export function buildSectionsViews(context: DashboardContext): LovelaceViewConfig[] {
  const order: RecipeTarget[] = ["overview", "lighting", "areas", "routines", "environment", "media", "health", "floorplan"];
  return order
    .filter((target) => shouldIncludeView(context, target))
    .map((target) => {
      const meta = VIEW_META[target];
      const sections =
        target === "overview" && context.entities.length === 0
          ? // 一台设备都没有（或当前范围一台都不匹配）：一页空卡片没有意义，给一张讲清楚“为什么空、下一步去哪”的引导卡。
            [overviewEmptySection(context)]
          : resolveRecipeSections(target, context);
      const title = localize(context.hass, meta.titleKey);
      // 「跟随用户主题」= 不给视图写 theme：HA 没有名为 backend-selected 的主题，视图不设 theme 时才跟着个人资料里选的主题走。
      const theme = context.config.theme === FOLLOW_USER_THEME ? undefined : context.config.theme;
      const withTheme = theme ? { theme } : {};
      if (context.config.layout_mode === "canvas") {
        return {
          title,
          path: meta.path,
          icon: meta.icon,
          type: `custom:${CANVAS_VIEW_TAG}`,
          ...withTheme,
          cards: buildCanvasCards(
            sections.map((section) => ({ ...section, cards: section.cards.map(withCanvasGridOptions) })),
            { overrides: readLayoutOverrides(context, target) }
          ),
          style: canvasStyle()
        };
      }
      // 户型图是整块画布：sections 视图的单列被 HA 锁在约 500px，撑不开。
      // panel 视图内容区能到全宽，且顶部视图 tab 仍然保留，因此单独走 panel。
      // 卡片自带标题与图例，扁平化后丢掉 section 标题不会丢失信息。
      if (target === "floorplan") {
        const cards = sections.length ? sections.flatMap((section) => section.cards) : emptyViewCards(context, target);
        return {
          title,
          path: meta.path,
          icon: meta.icon,
          type: "panel",
          ...withTheme,
          cards
        };
      }
      const balanced = balancedView(target, sections);
      return {
        title,
        path: meta.path,
        icon: meta.icon,
        type: "sections",
        ...withTheme,
        // 三列铺满内容区：列数固定，同一页里卡片的左缘才一致（少于三列时 HA 会把列宽封顶 500 并居中）。
        max_columns: BALANCED_COLUMNS,
        sections: balanced.length ? balanced : [{ type: "grid", title, cards: emptyViewCards(context, target) }]
      };
    });
}

/**
 * sections 视图的卡按估算高度重新分到三列（见 balance-sections.ts）。
 * 「房间」页是一个房间一个 section，本来就能自己铺满，原样不动；
 * 「灯光」页的第二组是按房间铺的同类卡，每张报的是自己房间的数，只拆列、不收敛。
 */
function balancedView(target: RecipeTarget, sections: LovelaceSectionConfig[]): LovelaceSectionConfig[] {
  // 设备页按房间分 section，不重排，只把同一实体重复铺的卡挑掉。
  if (target === "areas") return dedupeSectionCards(sections);
  return balanceSections(sections, { consolidate: target !== "lighting" });
}

/**
 * 设置面板只对管理员开放（HA 把 /config 注册为 require_admin），非管理员点进去只会看到“找不到页面”。
 * 所以空态卡上的“去添加/去创建”只给管理员；非管理员保留说明文字，知道为什么空。
 */
function canReachConfig(hass: HomeAssistant | undefined): boolean {
  return hass?.user?.is_admin === true;
}

/** 视图一张卡都没有：一张空态卡讲清楚“为什么空、下一步去哪”，取代原来的 markdown 占位行。 */
function emptyViewCards(context: DashboardContext, target: RecipeTarget): LovelaceCardConfig[] {
  const meta = VIEW_META[target];
  const titleKey = `empty.view.${target}.title` as TranslationKey;
  const hasCopy = titleKey in EN;
  const textKey = (hasCopy ? `empty.view.${target}.text` : "empty.no_entities") as TranslationKey;
  const action = canReachConfig(context.hass) ? EMPTY_VIEW_ACTIONS[target] : undefined;
  return [
    emptyStateCard(
      {
        icon: meta.icon,
        title: localize(context.hass, hasCopy ? titleKey : meta.titleKey),
        text: localize(context.hass, textKey),
        ...(action ? { action_label: localize(context.hass, action.labelKey), action_path: action.path } : {})
      },
      `empty.view.${target}`
    )
  ];
}

/**
 * 总览页一台设备都没有：
 * - 向导没走完：引导卡（主按钮添加网关，次按钮去设区域 / 看已发现设备）。
 * - 向导已完成：说明“为什么是空的”（只显示易来设备和已分配区域的设备），并给出下一步。
 */
function overviewEmptySection(context: DashboardContext): LovelaceSectionConfig {
  const setup = onboardingPending(context.hass);
  const title = localize(context.hass, setup ? "setup.title" : "empty.view.overview.title");
  const text = setup
    ? `${localize(context.hass, "setup.intro")}\n\n${localize(context.hass, "setup.why_empty")} ${localize(context.hass, "setup.why_empty_detail")}`
    : localize(context.hass, "empty.view.overview.text");
  const admin = canReachConfig(context.hass);
  return {
    type: "grid",
    title: localize(context.hass, setup ? "setup.section_title" : VIEW_META.overview.titleKey),
    cards: [
      // 向导卡是悬浮层，必须挂在已有的 section 里；放在最前，保证它仍是总览的第一张卡。
      // 向导的每一步都是设置页里的操作，非管理员看不到它。
      ...(setup && admin ? [buildOnboardingCard()] : []),
      emptyStateCard(
        {
          icon: setup ? "mdi:robot-happy-outline" : VIEW_META.overview.icon,
          title,
          text,
          ...(admin
            ? {
                action_label: localize(context.hass, "setup.gateway"),
                action_path: "/config/integrations/dashboard",
                links: [
                  { label: localize(context.hass, "setup.areas"), path: "/config/areas" },
                  { label: localize(context.hass, "setup.discovered"), path: "/config/devices" }
                ]
              }
            : {})
        },
        setup ? "overview.setup" : "overview.empty"
      )
    ]
  };
}

function shouldIncludeView(context: DashboardContext, target: RecipeTarget): boolean {
  const configured = context.config.views[target === "routines" ? "routines" : target];
  if (configured === false) return false;
  if (configured === true) return true;
  return resolveRecipeSections(target, context).length > 0;
}

function readLayoutOverrides(context: DashboardContext, target: RecipeTarget): Record<string, CanvasLayoutOverride> | undefined {
  const overrides = context.config.layout_overrides?.[target];
  return overrides && typeof overrides === "object" && !Array.isArray(overrides)
    ? (overrides as Record<string, CanvasLayoutOverride>)
    : undefined;
}
