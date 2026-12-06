/**
 * 资源入口：只做一件事——被浏览器执行的那一刻就把 dashboard strategy 元素注册上。
 *
 * HA 解析仪表盘 strategy 时只等 5 秒（`customElements.whenDefined` 和一个 5 秒定时器赛跑），
 * 超时就是整页报错「Timeout waiting for strategy element … to be registered」，而且没有重试。
 * 首屏冷缓存时主包要下载、解析好几 MB，赶不上这 5 秒。所以这个入口不能有任何静态 import：
 * 入口自己的体积就是注册时刻；其余代码全部走动态 import，策略在 generate() / getConfigElement()
 * 里等主包加载完再转交（HA 对这两个静态方法都是 await 调用，返回 Promise 是合法的）。
 *
 * 这里的标签名与 features/dashboard/config.ts 重复是有意的（引常量就会把 config 及其依赖
 * 变成静态 import），tests/registration.test.ts 盯着两处不许走样。类型用 import type 引：
 * 编译后不存在，不算运行时依赖。
 */

import type { HomeAssistant, LovelaceDashboardConfig, YeelightDashboardConfig } from "./types";

const STRATEGY_TAG = "ll-strategy-dashboard-yeelight-dashboard";
const STRATEGY_TYPE = "yeelight-dashboard";
const STRATEGY_TITLE = "Yeelight Dashboard";
const STRATEGY_ICON = "mdi:view-dashboard";

type DashboardStrategyModule = typeof import("./register");

const real: Promise<DashboardStrategyModule> = import("./register");

class YeelightDashboardStrategyLoader extends HTMLElement {
  static configRequired = false;

  static getCreateSuggestions(): { title: string; icon: string } {
    return { title: STRATEGY_TITLE, icon: STRATEGY_ICON };
  }

  static async getConfigElement(): Promise<HTMLElement> {
    return (await real).createStrategyEditor();
  }

  static async generate(
    config: Partial<YeelightDashboardConfig> = {},
    hass?: HomeAssistant
  ): Promise<LovelaceDashboardConfig> {
    return (await real).generateDashboardStrategy(config, hass);
  }
}

if (!customElements.get(STRATEGY_TAG)) {
  customElements.define(STRATEGY_TAG, YeelightDashboardStrategyLoader);
}

// HA 的「添加仪表盘」列表读 window.customStrategies：主包没到之前也得能看到易来仪表盘
const strategies = window.customStrategies ?? (window.customStrategies = []);
if (!strategies.some((item) => item.type === STRATEGY_TYPE)) {
  strategies.push({
    type: STRATEGY_TYPE,
    strategyType: "dashboard",
    name: STRATEGY_TITLE,
    description: "A complete HA-native Yeelight home dashboard generated from registries and states.",
    documentationURL: "https://github.com/Yeelight/ha_yeelight_dashboard"
  });
}

real.catch((error: unknown) => {
  console.error("[yeelight-dashboard] 主包加载失败", error);
});

export { YeelightDashboardStrategyLoader };
