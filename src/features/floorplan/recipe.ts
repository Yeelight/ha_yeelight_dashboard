import type { DashboardContext } from "../../domain/home/context";
import { localize } from "../../shared/i18n/index";
import type { DashboardRecipe } from "../../recipes/recipes";
import { buildFloorplanGeometryCard } from "./components/geometry-card";

/**
 * 户型配方：由 floorplan 模块自己声明，而不是由 recipes 反查户型目录。
 *
 * 这样依赖方向是 floorplan → recipes（类型），产物也能把户型渲染代码
 * 收进 chunks/floorplan.js，不在 recipes.js 里混着看不出来源。
 */
export const floorplanRecipes: DashboardRecipe[] = [
  {
    // 户型平面：floor/area registry 驱动的 2D 平面卡，单卡一个 section。
    id: "floorplan-core",
    target: "floorplan",
    priority: 10,
    sourceLegacyWidgets: [],
    match: (context: DashboardContext) => context.index.areas.length > 0,
    build: (context: DashboardContext) => [
      {
        type: "grid",
        title: localize(context.hass, "floorplan.title"),
        cards: [buildFloorplanGeometryCard(context.config.floorplan_widgets, context.config.floorplan_environment)]
      }
    ]
  }
];
