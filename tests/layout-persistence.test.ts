import { describe, expect, it, vi } from "vitest";

import { withViewLayoutOverrides } from "../src/features/dashboard/options/layout-overrides";
import { buildCanvasCards, defaultCanvasLayouts } from "../src/shared/layout/canvas-layout";
import { StrategyConfigWriter } from "../src/shared/lovelace/strategy-config";
import type { HomeAssistant } from "../src/types";

type Hass = Pick<HomeAssistant, "callWS" | "panelUrl">;

const CARDS = [
  {
    type: "custom:yeelight-dashboard-onboarding-card",
    view_layout: { key: "overview.onboarding", x: 0, y: 0, w: 0, h: 0, floating: true }
  },
  {
    type: "custom:yeelight-dashboard-hero-card",
    grid_options: { columns: 12, rows: 5 },
    view_layout: { key: "overview.hero", x: 6, y: 9, w: 6, h: 2 }
  },
  {
    type: "custom:yeelight-dashboard-light-card",
    grid_options: { columns: 6, rows: 5 },
    view_layout: { key: "overview.lights", x: 3, y: 0, w: 6, h: 2 }
  },
  {
    type: "custom:yeelight-dashboard-rooms-card",
    grid_options: { columns: 6, rows: 6 },
    view_layout: { key: "overview.rooms", x: 6, y: 5, w: 6, h: 6 }
  }
];

describe("defaultCanvasLayouts", () => {
  it("places a full-width hero over two half-width columns and leaves floating cards out", () => {
    // 卡上已有的 view_layout 是存过的覆盖，不能影响默认摆位
    expect(defaultCanvasLayouts(CARDS)).toEqual([
      { x: 0, y: 0, w: 0, h: 0, key: "overview.onboarding", floating: true },
      { x: 0, y: 0, w: 12, h: 5, key: "overview.hero" },
      { x: 0, y: 5, w: 6, h: 5, key: "overview.lights" },
      { x: 6, y: 5, w: 6, h: 6, key: "overview.rooms" }
    ]);
  });

  it("is exactly what buildCanvasCards produces when there are no overrides", () => {
    const built = buildCanvasCards([{ cards: CARDS }]).map((card) => card.view_layout);
    expect(built).toEqual(defaultCanvasLayouts(CARDS));
  });

  it("honours the column count the canvas was built with", () => {
    const [layout] = defaultCanvasLayouts([CARDS[2]], { columns: 8 });
    expect(layout).toMatchObject({ x: 0, y: 0, w: 6, h: 5 });
    const [narrow] = defaultCanvasLayouts([{ ...CARDS[2], grid_options: { columns: 9, rows: 2 } }], { columns: 8 });
    expect(narrow).toMatchObject({ x: 0, y: 0, w: 8, h: 2 });
  });
});

describe("withViewLayoutOverrides", () => {
  it("stores the view's overrides next to the other views", () => {
    const next = withViewLayoutOverrides({ lighting: { "lighting.card": { x: 1 } } }, "overview", { "overview.hero": { y: 2 } });
    expect(next).toEqual({ lighting: { "lighting.card": { x: 1 } }, overview: { "overview.hero": { y: 2 } } });
  });

  it("replaces the view's previous overrides instead of merging card by card", () => {
    const before = { overview: { "overview.hero": { y: 2 }, "overview.lights": { x: 3 } } };
    expect(withViewLayoutOverrides(before, "overview", { "overview.lights": { x: 3 } })).toEqual({
      overview: { "overview.lights": { x: 3 } }
    });
  });

  it("drops the view key when nothing differs from the default layout", () => {
    expect(withViewLayoutOverrides({ overview: { "overview.hero": { y: 2 } }, lighting: {} }, "overview", {})).toEqual({ lighting: {} });
    expect(withViewLayoutOverrides(undefined, "overview", {})).toEqual({});
  });
});

describe("StrategyConfigWriter", () => {
  function harness(strategy: unknown) {
    const callWS = vi.fn(async (message: Record<string, unknown>) =>
      message.type === "lovelace/config" ? strategy : null
    );
    return { callWS, hass: { callWS, panelUrl: "yeelight" } as unknown as Hass };
  }

  it("patches only the given fields and keeps the {strategy} wrapper", async () => {
    const { callWS, hass } = harness({ strategy: { schema_version: 4, profile: "panel", theme: "backend-selected" } });
    const beforeSave = vi.fn();
    const writer = new StrategyConfigWriter(() => hass, beforeSave);

    await writer.save({ floorplan_widgets: [] });

    expect(callWS).toHaveBeenLastCalledWith({
      type: "lovelace/config/save",
      url_path: "yeelight",
      config: { strategy: { schema_version: 4, profile: "panel", theme: "backend-selected", floorplan_widgets: [] } }
    });
    // 存盘前续上视图交接，重建出来的卡片才接得上当前视图
    expect(beforeSave).toHaveBeenCalledTimes(1);
  });

  it("queues concurrent saves so the later one merges into what the earlier one wrote", async () => {
    const strategy: Record<string, unknown> = { schema_version: 4, profile: "panel" };
    const callWS = vi.fn(async (message: Record<string, unknown>) => {
      if (message.type === "lovelace/config/save") {
        Object.assign(strategy, (message.config as { strategy: Record<string, unknown> }).strategy);
        return null;
      }
      return { strategy: { ...strategy } };
    });
    const hass = { callWS, panelUrl: "yeelight" } as unknown as Hass;
    const writer = new StrategyConfigWriter(() => hass);

    await Promise.all([writer.save({ floorplan_widgets: [] }), writer.save((latest) => ({ count: (latest.floorplan_widgets as unknown[]).length + 1 }))]);

    expect(strategy).toMatchObject({ schema_version: 4, profile: "panel", floorplan_widgets: [], count: 1 });
    expect(callWS.mock.calls.filter(([message]) => message.type === "lovelace/config/save")).toHaveLength(2);
  });

  it("refuses to overwrite a dashboard that has no strategy config", async () => {
    const { callWS, hass } = harness({ title: "手工搭的仪表盘", views: [] });
    const writer = new StrategyConfigWriter(() => hass);

    // 卡片被手工加进普通仪表盘时没有 strategy 可写：宁可失败，也不能把人家的配置整个盖掉
    await expect(writer.save({ floorplan_widgets: [] })).rejects.toThrow("no strategy config");
    expect(callWS.mock.calls.map(([message]) => message.type)).toEqual(["lovelace/config"]);
  });

  it("accepts the {config: {strategy}} wrapper and keeps working after a failed save", async () => {
    const { callWS, hass } = harness({ config: { strategy: { schema_version: 4, profile: "panel" } } });
    const writer = new StrategyConfigWriter(() => hass);
    const nothing = { callWS: undefined, panelUrl: "yeelight" } as unknown as Hass;
    await new StrategyConfigWriter(() => nothing).save({ a: 1 });

    await writer.save({ a: 1 });
    expect(callWS).toHaveBeenLastCalledWith({
      type: "lovelace/config/save",
      url_path: "yeelight",
      config: { strategy: { schema_version: 4, profile: "panel", a: 1 } }
    });
  });

  it("does nothing and reports nothing when Home Assistant is gone", async () => {
    const callWS = vi.fn();
    const writer = new StrategyConfigWriter(() => undefined);

    await writer.save({ a: 1 });

    expect(callWS).not.toHaveBeenCalled();
  });
});
