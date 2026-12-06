import { registerDashboardCards } from "./features/cards/register";
import { EMPTY_STATE_TAG, YeelightDashboardEmptyStateCard } from "./features/cards/empty-state-card";
import { YeelightDashboardStrategy } from "./features/dashboard/strategy";
import { EDITOR_TAG, STRATEGY_TAG, STRATEGY_TYPE } from "./features/dashboard/config";
import { YeelightDashboardStrategyEditor } from "./features/dashboard/options/editor";
import { CANVAS_VIEW_TAG, YeelightDashboardCanvasView } from "./features/dashboard/views/canvas-view";
import { ONBOARDING_TAG, YeelightDashboardOnboardingCard } from "./features/onboarding/onboarding";
import { FLOORPLAN_TAG, YeelightDashboardFloorplanCard } from "./features/floorplan/components/lights-card";
import { FLOORPLAN_GEOMETRY_TAG, FloorplanGeometryCard } from "./features/floorplan/components/geometry-card";
import type { HomeAssistant, LovelaceDashboardConfig, YeelightDashboardConfig } from "./types";

/**
 * 仪表盘主包的注册入口，由 index.ts 动态加载。
 *
 * index.ts 必须保持零静态 import（HA 只给 strategy 元素 5 秒注册时间），所以这里才是
 * 真正的注册处；策略的 generate / getConfigElement 通过下面两个导出转交给本模块的类。
 */
register();

function register(): void {
  if (!customElements.get(EDITOR_TAG)) {
    customElements.define(EDITOR_TAG, YeelightDashboardStrategyEditor);
  }
  if (!customElements.get(STRATEGY_TAG)) {
    // 正常路径下 index.ts 已经先注册了转发用的加载器；单独加载本模块（测试、工具）时在这里兜底
    customElements.define(STRATEGY_TAG, YeelightDashboardStrategy);
  }
  if (!customElements.get(CANVAS_VIEW_TAG)) {
    customElements.define(CANVAS_VIEW_TAG, YeelightDashboardCanvasView);
  }
  if (!customElements.get(EMPTY_STATE_TAG)) {
    customElements.define(EMPTY_STATE_TAG, YeelightDashboardEmptyStateCard);
  }
  if (!customElements.get(ONBOARDING_TAG)) {
    customElements.define(ONBOARDING_TAG, YeelightDashboardOnboardingCard);
  }
  if (!customElements.get(FLOORPLAN_TAG)) {
    customElements.define(FLOORPLAN_TAG, YeelightDashboardFloorplanCard);
  }
  if (!customElements.get(FLOORPLAN_GEOMETRY_TAG)) {
    customElements.define(FLOORPLAN_GEOMETRY_TAG, FloorplanGeometryCard);
  }
  registerDashboardCards();
  registerCommunityDashboard();
  console.info(
    "%c YEELIGHT DASHBOARD %c Strategy ",
    "color:white;background:#111;padding:2px 4px;border-radius:4px 0 0 4px",
    "color:white;background:#1976d2;padding:2px 4px;border-radius:0 4px 4px 0"
  );
}

/** HA 调 strategy 的 `generate(config, hass)`：入口的加载器等本模块就绪后转交到这里。 */
export async function generateDashboardStrategy(
  config: Partial<YeelightDashboardConfig>,
  hass?: HomeAssistant
): Promise<LovelaceDashboardConfig> {
  return YeelightDashboardStrategy.generate(config, hass);
}

/** HA 调 strategy 的 `getConfigElement()`：返回仪表盘可视化配置的编辑器元素。 */
export function createStrategyEditor(): HTMLElement {
  return document.createElement(EDITOR_TAG);
}

function registerCommunityDashboard(): void {
  const strategies = window.customStrategies ?? (window.customStrategies = []);
  const existingIndex = strategies.findIndex(
    (strategy) => strategy.type === STRATEGY_TYPE && strategy.strategyType === "dashboard"
  );
  const metadata = {
    type: STRATEGY_TYPE,
    strategyType: "dashboard" as const,
    name: "Yeelight Dashboard",
    description: "A complete HA-native Yeelight home dashboard generated from registries and states.",
    documentationURL: "https://github.com/Yeelight/ha_yeelight_dashboard"
  };
  if (existingIndex >= 0) strategies[existingIndex] = metadata;
  else strategies.push(metadata);
}

export { YeelightDashboardStrategy };
