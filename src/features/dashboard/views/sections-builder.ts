import type { DashboardContext } from "../../../domain/home/context";
import { buildCanvasCards, canvasStyle } from "../../../shared/layout/canvas-layout";
import type { CanvasLayoutOverride } from "../../../shared/layout/types";
import { resolveRecipeSections, type RecipeTarget } from "../../../recipes/index";
import { localize, type TranslationKey } from "../../../shared/i18n/index";
import type { LovelaceSectionConfig, LovelaceViewConfig } from "../../../types";
import { CANVAS_VIEW_TAG } from "./canvas-view";
import { onboardingPending } from "../../onboarding/onboarding";

const VIEW_META: Record<RecipeTarget, { titleKey: TranslationKey; path: string; icon: string }> = {
  overview: { titleKey: "view.overview", path: "overview", icon: "mdi:view-dashboard" },
  lighting: { titleKey: "view.lighting", path: "lighting", icon: "mdi:lightbulb-group" },
  areas: { titleKey: "view.areas", path: "areas", icon: "mdi:floor-plan" },
  routines: { titleKey: "view.routines", path: "scenes", icon: "mdi:movie-open-play" },
  environment: { titleKey: "view.environment", path: "environment", icon: "mdi:thermometer" },
  media: { titleKey: "view.media", path: "media", icon: "mdi:play-network" },
  health: { titleKey: "view.health", path: "health", icon: "mdi:heart-pulse" },
  floorplan: { titleKey: "view.floorplan", path: "floorplan", icon: "mdi:floor-plan" }
};

export function buildSectionsViews(context: DashboardContext): LovelaceViewConfig[] {
  const order: RecipeTarget[] = ["overview", "lighting", "areas", "routines", "environment", "media", "health", "floorplan"];
  return order
    .filter((target) => shouldIncludeView(context, target))
    .map((target) => {
      const meta = VIEW_META[target];
      const sections =
        target === "overview" && context.entities.length === 0 && !onboardingPending(context.hass)
          ? [setupSection(context)]
          : resolveRecipeSections(target, context);
      const title = localize(context.hass, meta.titleKey);
      if (context.config.layout_mode === "canvas") {
        return {
          title,
          path: meta.path,
          icon: meta.icon,
          type: `custom:${CANVAS_VIEW_TAG}`,
          theme: context.config.theme,
          layout_studio: true,
          cards: buildCanvasCards(sections, {
            overrides: readLayoutOverrides(context, target)
          }),
          style: canvasStyle()
        };
      }
      // 户型图是整块画布：sections 视图的单列被 HA 锁在约 500px，撑不开。
      // panel 视图内容区能到全宽，且顶部视图 tab 仍然保留，因此单独走 panel。
      // 卡片自带标题与图例，扁平化后丢掉 section 标题不会丢失信息。
      if (target === "floorplan") {
        const cards = sections.length
          ? sections.flatMap((section) => section.cards)
          : [{ type: "markdown", content: `### ${title}\n${localize(context.hass, "empty.no_entities")}` }];
        return {
          title,
          path: meta.path,
          icon: meta.icon,
          type: "panel",
          theme: context.config.theme,
          cards
        };
      }
      return {
        title,
        path: meta.path,
        icon: meta.icon,
        type: "sections",
        theme: context.config.theme,
        sections: sections.length ? sections : [{ type: "grid", title, cards: [{ type: "markdown", content: `### ${title}\n${localize(context.hass, "empty.no_entities")}` }] }]
      };
    });
}

function setupSection(context: DashboardContext): LovelaceSectionConfig {
  const title = localize(context.hass, "setup.title");
  const content = [
    `## ${title}`,
    localize(context.hass, "setup.intro"),
    "",
    `- [${localize(context.hass, "setup.gateway")}](/config/integrations/dashboard)`,
    `- [${localize(context.hass, "setup.areas")}](/config/areas)`,
    `- [${localize(context.hass, "setup.discovered")}](/config/devices)`,
    "",
    `> **${localize(context.hass, "setup.why_empty")}** ${localize(context.hass, "setup.why_empty_detail")}`
  ].join("\n");
  return {
    type: "grid",
    title: localize(context.hass, "setup.section_title"),
    cards: [{ type: "markdown", content }]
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
