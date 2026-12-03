import type { DashboardContext } from "../domain/home/context";
import { floorplanRecipes } from "../features/floorplan/recipe";
import type { LovelaceSectionConfig } from "../types";
import { RECIPES, type DashboardRecipe, type RecipeTarget } from "./recipes";

/**
 * 配方总装。
 *
 * `recipes.ts` 只放通用配方；各 feature 把自己的配方声明在自己目录里（如
 * `features/floorplan/recipe.ts`），由这里聚合。聚合层知道所有 feature 是合理的，
 * 反过来（feature 被聚合层反向依赖）才是错的——那会让 recipes chunk 把户型
 * 渲染代码一并收走，产物里就看不出代码归属。
 */
export const ALL_RECIPES: DashboardRecipe[] = [...RECIPES, ...floorplanRecipes];

export function resolveRecipeSections(
  target: RecipeTarget,
  context: DashboardContext
): LovelaceSectionConfig[] {
  return ALL_RECIPES.filter((recipe) => recipe.target === target && recipe.match(context))
    .sort((a, b) => a.priority - b.priority)
    .flatMap((recipe) => recipe.build(context));
}

export { RECIPES, type DashboardRecipe, type RecipeTarget };
