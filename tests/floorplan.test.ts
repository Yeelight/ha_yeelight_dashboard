import { describe, expect, it } from "vitest";

import { buildFloorplanModel } from "../src/features/floorplan/components/lights-card";
import { FLOORPLAN_GEOMETRY_TAG } from "../src/features/floorplan/components/geometry-card";
import { defaultKeyForView } from "../src/features/dashboard/options/layout-overrides";
import { YeelightDashboardStrategy } from "../src/features/dashboard/strategy";
import { entity, hass, type RegistryFixture } from "./fixtures";

const FLOORS = [
  { floor_id: "f1", name: "一楼", level: 1 },
  { floor_id: "f2", name: "二楼", level: 2 },
  { floor_id: "f3", name: "车库", level: null }
];

const AREAS = [
  { area_id: "living", name: "客厅", floor_id: "f1" },
  { area_id: "study", name: "书房", floor_id: "f2" },
  { area_id: "loft", name: "阁楼", floor_id: "f2" },
  { area_id: "garage", name: "车库", floor_id: "f3" },
  { area_id: "yard", name: "院子", floor_id: null }
];

function registryWithLights(): RegistryFixture {
  return {
    areas: AREAS,
    floors: FLOORS,
    devices: [
      { id: "d1", area_id: "living", manufacturer: "Yeelight" },
      { id: "d2", area_id: "study", manufacturer: "Yeelight" }
    ],
    entities: [
      { entity_id: "light.living", platform: "yeelight_pro", device_id: "d1" },
      { entity_id: "light.study", platform: "yeelight_pro", device_id: "d2" }
    ]
  };
}

describe("floorplan model", () => {
  it("groups areas by floor, highest level first, unassigned area last", () => {
    const model = buildFloorplanModel(AREAS, FLOORS, {}, new Map());
    expect(model.map((group) => group.name)).toEqual(["二楼", "一楼", "车库", null]);
    expect(model[0].areas.map((a) => a.name)).toEqual(["书房", "阁楼"]);
    expect(model[3].areas.map((a) => a.name)).toEqual(["院子"]);
  });

  it("counts lights per area from live states", () => {
    const model = buildFloorplanModel(
      AREAS,
      FLOORS,
      {
        "light.living": entity("light.living", "on"),
        "light.study": entity("light.study", "off"),
        "light.loft": entity("light.loft", "on")
      },
      new Map([
        ["living", ["light.living"]],
        ["study", ["light.study"]],
        ["loft", ["light.loft"]]
      ])
    );
    const byName = new Map(model.flatMap((g) => g.areas).map((a) => [a.name, a]));
    expect(byName.get("客厅")).toMatchObject({ lightOn: 1, lightTotal: 1 });
    expect(byName.get("书房")).toMatchObject({ lightOn: 0, lightTotal: 1 });
    expect(byName.get("阁楼")).toMatchObject({ lightOn: 1, lightTotal: 1 });
    expect(byName.get("院子")).toMatchObject({ lightOn: 0, lightTotal: 0 });
  });

  it("averages brightness of on lights per area", () => {
    const model = buildFloorplanModel(
      AREAS,
      FLOORS,
      {
        "light.living": entity("light.living", "on", { brightness: 128 }),
        "light.study": entity("light.study", "off", { brightness: 255 }),
        "light.loft": entity("light.loft", "on")
      },
      new Map([
        ["living", ["light.living"]],
        ["study", ["light.study"]],
        ["loft", ["light.loft"]]
      ])
    );
    const byName = new Map(model.flatMap((g) => g.areas).map((a) => [a.name, a]));
    expect(byName.get("客厅")!.brightness).toBeCloseTo(128 / 255, 5);
    expect(byName.get("书房")!.brightness).toBe(0);
    // on 但没报 brightness 的灯（开关型）按全亮参与平均
    expect(byName.get("阁楼")!.brightness).toBe(1);
  });

  it("ignores non-light entities and unknown states", () => {
    const model = buildFloorplanModel(
      [{ area_id: "a", name: "A", floor_id: null }],
      [],
      { "switch.x": entity("switch.x", "on"), "light.y": entity("light.y", "unavailable") },
      new Map([["a", ["switch.x", "light.y", "light.ghost"]]])
    );
    expect(model[0].areas[0]).toMatchObject({ lightOn: 0, lightTotal: 1 });
  });

  it("sorts floors without a level after leveled ones but before unassigned areas", () => {
    const model = buildFloorplanModel(AREAS, [...FLOORS].reverse(), {}, new Map());
    expect(model.map((group) => group.name)).toEqual(["二楼", "一楼", "车库", null]);
  });
});

describe("floorplan view integration", () => {
  it("adds a floorplan view when areas exist and the view is auto", async () => {
    const ha = hass(
      { "light.living": entity("light.living", "on") },
      registryWithLights()
    );
    const dashboard = await YeelightDashboardStrategy.generate({}, ha);
    const floorplan = dashboard.views.find((view) => view.path === "floorplan");
    expect(floorplan).toBeDefined();
    expect(floorplan?.title).toBe("户型图");
    // panel 视图是扁平 cards 数组，卡片撑满整个内容区。
    expect(floorplan?.type).toBe("panel");
    const card = floorplan?.cards?.[0];
    expect(card?.type).toBe(`custom:${FLOORPLAN_GEOMETRY_TAG}`);
    expect(card?.grid_options).toEqual({ columns: "full", rows: 5 });
  });

  it("gives the floorplan view a full-width viewport in sections mode", async () => {
    // 回归护栏：sections 视图的单列上限约 500px，户型图一旦退回 sections 就会被挤成窄条。
    const ha = hass(
      { "light.living": entity("light.living", "on") },
      registryWithLights()
    );
    const dashboard = await YeelightDashboardStrategy.generate({}, ha);
    const floorplan = dashboard.views.find((view) => view.path === "floorplan");
    expect(floorplan?.type).not.toBe("sections");
    expect(floorplan?.sections).toBeUndefined();
  });

  it("omits the floorplan view when no areas exist", async () => {
    const ha = hass({}, { areas: [], devices: [], entities: [] });
    const dashboard = await YeelightDashboardStrategy.generate({}, ha);
    expect(dashboard.views.find((view) => view.path === "floorplan")).toBeUndefined();
  });

  it("respects views.floorplan=false", async () => {
    const ha = hass(
      { "light.living": entity("light.living", "on") },
      registryWithLights()
    );
    const dashboard = await YeelightDashboardStrategy.generate(
      { views: { floorplan: false } } as Parameters<typeof YeelightDashboardStrategy.generate>[0],
      ha
    );
    expect(dashboard.views.find((view) => view.path === "floorplan")).toBeUndefined();
  });

  it("maps the layout override editor to the floorplan card key", () => {
    expect(defaultKeyForView("floorplan")).toBe("floorplan.core");
  });
});
