import { describe, expect, it } from "vitest";

import { YeelightDashboardStrategy } from "../src/features/dashboard/strategy";
import type { LovelaceCardConfig } from "../src/types";
import { hass, entity } from "./fixtures";

describe("dashboard strategy", () => {
  it("generates HA sections from registry and hass states", async () => {
    const ha = hass(
      {
        "input_boolean.yl_setup_done": entity("input_boolean.yl_setup_done", "on"),
        "light.ceiling": entity("light.ceiling", "on"),
        "cover.curtain": entity("cover.curtain", "open"),
        "vacuum.cleaner": entity("vacuum.cleaner", "docked"),
        "scene.movie": entity("scene.movie"),
        "update.gateway": entity("update.gateway", "on")
      },
      {
        areas: [{ area_id: "living", name: "Living Room" }],
        devices: [{ id: "device-1", area_id: "living", manufacturer: "Yeelight" }],
        entities: [
          { entity_id: "light.ceiling", platform: "yeelight_pro", device_id: "device-1" },
          { entity_id: "cover.curtain", platform: "yeelight_pro", device_id: "device-1" },
          { entity_id: "vacuum.cleaner", platform: "yeelight_pro", device_id: "device-1" },
          { entity_id: "scene.movie", platform: "yeelight_pro", device_id: "device-1" },
          { entity_id: "update.gateway", platform: "yeelight_pro", device_id: "device-1" }
        ]
      }
    );
    const dashboard = await YeelightDashboardStrategy.generate({}, ha);
    expect(dashboard.views.map((view) => view.title)).toEqual(["总览", "灯光", "设备", "场景", "健康", "户型图"]);
    expect(dashboard.views.map((view) => view.path)).toEqual([
      "overview",
      "lighting",
      "areas",
      "scenes",
      "health",
      "floorplan"
    ]);
    // 户型图走 panel 视图：sections 的单列被 HA 锁在约 500px，整块画布撑不开。
    expect(dashboard.views.filter((view) => view.type === "sections")).toHaveLength(5);
    expect(dashboard.views.find((view) => view.path === "floorplan")?.type).toBe("panel");
    const overviewSections = dashboard.views[0].sections || [];
    const overviewCards = overviewSections.flatMap((section) => section.cards);
    expect(overviewSections.map((section) => section.title)).toEqual(["家庭", "常用控制", "场景与提醒"]);
    // 总览 5 张卡：「家庭状态」「设备生态」的内容和英雄卡、灯光卡、房间卡完全重复，不再各铺一张。
    expect(overviewCards).toHaveLength(5);
    expect(overviewCards.map((card) => card.type)).toEqual(
      expect.arrayContaining(["custom:yeelight-dashboard-notice-card", "custom:yeelight-dashboard-routines-card"])
    );
    expect(overviewCards.map((card) => card.type)).not.toContain("custom:yeelight-dashboard-status-card");
    expect(overviewCards.map((card) => card.type)).not.toContain("custom:yeelight-dashboard-ecosystem-card");
    // 同一个数字一页只出现一次：英雄卡头部不报亮灯数（标题句里有），问题数归「房间」卡，快捷场景卡不重复例程总数。
    expect(overviewCards.find((card) => card.type === "custom:yeelight-dashboard-hero-card")?.metrics).toEqual(["metric.entities", "metric.rooms", "metric.online"]);
    expect(overviewCards.find((card) => card.type === "custom:yeelight-dashboard-light-card")?.metrics).toEqual(["metric.lights"]);
    // 问题数只在「提醒」卡头部报一次，房间卡不再重复。
    expect(overviewCards.find((card) => card.type === "custom:yeelight-dashboard-rooms-card")?.metrics).toEqual([]);
    expect(overviewCards.find((card) => card.type === "custom:yeelight-dashboard-routines-card")?.metrics).toEqual([]);
    // 分区视图里的卡片不写死行数：高度跟着内容走（HA 的 rows:"auto"），内容少不留白、内容多不被裁。
    for (const kind of ["hero", "light", "rooms"]) {
      expect(overviewCards.find((card) => card.type === `custom:yeelight-dashboard-${kind}-card`)?.grid_options).toBeUndefined();
    }
    expect(overviewCards.find((card) => card.type === "custom:yeelight-dashboard-hero-card")?.subtype).toBe("panel");
    expect(overviewCards.find((card) => card.type === "custom:yeelight-dashboard-light-card")?.subtype).toBe("favorites");
    expect(overviewCards.find((card) => card.type === "custom:yeelight-dashboard-routines-card")?.subtype).toBe("quick");
    expect(overviewCards.find((card) => card.type === "custom:yeelight-dashboard-rooms-card")?.area_summaries).toMatchObject([
      { areaId: "living", name: "Living Room", activeLightCount: 1 }
    ]);
    const areas = dashboard.views.find((view) => view.path === "areas")!;
    const areaCards = areas.sections?.flatMap((section) => section.cards) || [];
    expect(areas.title).toBe("设备");
    // 标准档：一张设备总览 + 每个房间一个分区（房间名做标题，下面是这个房间的设备）。HA 自带卡留给进阶档。
    expect(areas.sections?.map((section) => section.title)).toEqual(["设备与房间", "Living Room"]);
    expect(areaCards.filter((card) => card.type === "custom:yeelight-dashboard-devices-card")).toHaveLength(1);
    expect(areaCards.find((card) => card.type === "custom:yeelight-dashboard-devices-card")?.subtype).toBe("activity");
    expect(areaCards.some((card) => card.type === "area")).toBe(false);
    expect(areaCards.some((card) => card.type === "custom:yeelight-dashboard-room-card")).toBe(false);
    expect(areaCards).toEqual(expect.arrayContaining([expect.objectContaining({ type: "tile", entity: "cover.curtain" })]));
    expect(areaCards).toEqual(expect.arrayContaining([expect.objectContaining({ type: "tile", entity: "vacuum.cleaner" })]));
    const routines = dashboard.views.find((view) => view.path === "scenes")!;
    expect(routines.title).toBe("场景");
    // 场景页只有一张「场景」卡：场景 / 脚本 / 自动化 / 日程 / 按钮 五个分区在卡内，不再按子类型铺多张。
    expect(routines.sections?.map((section) => section.title)).toEqual(["场景"]);
    const routineCards = routines.sections?.[0].cards || [];
    expect(routineCards.map((card) => card.type)).toEqual(["custom:yeelight-dashboard-routines-card"]);
    expect(routineCards[0].subtype).toBe("overview");
    expect(routineCards[0].zones).toEqual(["scenes", "scripts", "automations", "schedule", "buttons"]);
    expect(routineCards[0].entities).toEqual(["scene.movie"]);
    // 标准档灯光页：一张灯光卡（头部指标 + 房间摘要 / 在开 / 全部灯光按房间折叠）。
    const lighting = dashboard.views.find((view) => view.path === "lighting")!;
    expect(
      (lighting.sections?.flatMap((section) => section.cards) || []).filter((card) => card.type === "custom:yeelight-dashboard-light-card").map(layoutKey)
    ).toEqual(["lighting.overview"]);
    expect(JSON.stringify(dashboard)).not.toContain("ha_yeelight_cards");
    expect(JSON.stringify(dashboard)).not.toContain("config/www/yeelight");
  });

  it("shows actionable setup guidance when setup is done but no scoped entities exist", async () => {
    // 向导已完成（yl_setup_done=on）却仍没有实体：回落到空态引导卡。
    // 向导未完成时由 onboarding recipe 承担引导，见 tests/onboarding.test.ts。
    const ha = hass(
      { "input_boolean.yl_setup_done": entity("input_boolean.yl_setup_done", "on") },
      { areas: [], devices: [], entities: [] }
    );
    const dashboard = await YeelightDashboardStrategy.generate({}, ha);
    const overview = dashboard.views.find((view) => view.path === "overview")!;
    expect(overview.sections).toHaveLength(1);
    // 向导已完成：分区就叫「总览」，卡里讲清楚“为什么是空的”（只显示易来设备和已分配区域的设备）。
    expect(overview.sections?.[0].title).toBe("总览");
    expect(overview.sections?.[0].cards).toHaveLength(1);
    const card = overview.sections?.[0].cards[0]!;
    expect(card.type).toBe("custom:yeelight-dashboard-empty-state-card");
    expect(card.title).toBe("还没有可显示的设备");
    expect(String(card.text)).toContain("只显示易来设备");
    expect(card.action_label).toBe("添加 Lucore Gateway");
    expect(card.action_path).toBe("/config/integrations/dashboard");
    expect(card.links).toEqual([
      { label: "设置区域并分配设备", path: "/config/areas" },
      { label: "查看已发现的局域网设备", path: "/config/devices" }
    ]);
  });

  it("generates HA custom canvas views with card view_layout when requested", async () => {
    const ha = hass(
      {
        "input_boolean.yl_setup_done": entity("input_boolean.yl_setup_done", "on"),
        "light.ceiling": entity("light.ceiling", "on"),
        "scene.movie": entity("scene.movie")
      },
      {
        areas: [{ area_id: "living", name: "Living Room" }],
        devices: [{ id: "device-1", area_id: "living", manufacturer: "Yeelight" }],
        entities: [
          { entity_id: "light.ceiling", platform: "yeelight_pro", device_id: "device-1" },
          { entity_id: "scene.movie", platform: "yeelight_pro", device_id: "device-1" }
        ]
      }
    );
    const dashboard = await YeelightDashboardStrategy.generate(
      {
        layout_mode: "canvas",
        layout_overrides: {
          overview: {
            "overview.hero": { x: 0, y: 0, w: 12, h: 4 },
            "overview.lights": { x: 0, y: 4, w: 6, h: 2 }
          }
        }
      },
      ha
    );

    const overview = dashboard.views.find((view) => view.path === "overview")!;
    expect(overview.type).toBe("custom:yeelight-dashboard-canvas-view");
    expect(overview.sections).toBeUndefined();
    expect(overview.cards?.[0].view_layout).toMatchObject({ key: "overview.hero", x: 0, y: 0, w: 12, h: 4 });
    // 画布按槽位摆放，卡片在这里必须带上数字行数（默认表：主视觉满宽、其余半宽）。
    expect(overview.cards?.[0].grid_options).toEqual({ columns: 12, rows: 5 });
    expect(overview.cards?.[1].grid_options).toEqual({ columns: 6, rows: 5 });
    expect(overview.cards?.[1].view_layout).toMatchObject({ key: "overview.lights", x: 0, w: 6, h: 2 });
    expect(Number((overview.cards?.[1].view_layout as { y?: number } | undefined)?.y)).toBeGreaterThanOrEqual(4);
  });

  it("lays canvas cards out as a full-width hero over two half-width columns", async () => {
    // 不带 input_boolean.yl_setup_done：向导还没做完，向导卡会出现在总览里。
    const ha = hass(
      {
        "light.ceiling": entity("light.ceiling", "on"),
        "scene.movie": entity("scene.movie")
      },
      {
        areas: [{ area_id: "living", name: "Living Room" }],
        devices: [{ id: "device-1", area_id: "living", manufacturer: "Yeelight" }],
        entities: [
          { entity_id: "light.ceiling", platform: "yeelight_pro", device_id: "device-1" },
          { entity_id: "scene.movie", platform: "yeelight_pro", device_id: "device-1" }
        ]
      }
    );

    const dashboard = await YeelightDashboardStrategy.generate({ layout_mode: "canvas" }, ha);
    const overview = dashboard.views.find((view) => view.path === "overview")!;
    type Layout = { key: string; x: number; y: number; w: number; h: number; floating?: boolean };
    const layouts = (overview.cards || []).map((card) => card.view_layout as Layout);
    const layoutOf = (key: string) => layouts.find((layout) => layout.key === key);

    // 向导卡悬浮在右下角：不占格子，也就不会把主视觉往下顶。
    expect(layoutOf("overview.onboarding")).toMatchObject({ floating: true });
    expect(layoutOf("overview.hero")).toMatchObject({ x: 0, y: 0, w: 12, h: 5 });
    // 主视觉下面两列：灯在左、房间在右。
    expect(layoutOf("overview.lights")).toMatchObject({ x: 0, y: 5, w: 6 });
    expect(layoutOf("overview.rooms")).toMatchObject({ x: 6, y: 5, w: 6 });
    // 再往下的卡回填到较矮一列的下方的空位，而不是另起一行留一个大洞。
    for (const layout of layouts) {
      if (layout.key === "overview.hero" || layout.floating) continue;
      expect(layout.w).toBe(6);
      expect(layout.y).toBeGreaterThanOrEqual(5);
    }
    // 没有任何两张卡重叠。
    const placed = layouts.filter((layout) => !layout.floating);
    for (const [index, a] of placed.entries()) {
      for (const b of placed.slice(index + 1)) {
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        expect(apart, `${a.key} overlaps ${b.key}`).toBe(true);
      }
    }
  });

  it("applies profile defaults and selected area filtering", async () => {
    const ha = hass(
      {
        "light.living": entity("light.living", "on"),
        "light.bedroom": entity("light.bedroom", "on"),
        "media_player.speaker": entity("media_player.speaker", "on")
      },
      {
        areas: [
          { area_id: "living", name: "Living Room" },
          { area_id: "bedroom", name: "Bedroom" }
        ],
        devices: [
          { id: "device-living", area_id: "living", manufacturer: "Yeelight" },
          { id: "device-bedroom", area_id: "bedroom", manufacturer: "Yeelight" },
          { id: "device-speaker", area_id: "living", manufacturer: "Other" }
        ],
        entities: [
          { entity_id: "light.living", platform: "yeelight_pro", device_id: "device-living" },
          { entity_id: "light.bedroom", platform: "yeelight_pro", device_id: "device-bedroom" },
          { entity_id: "media_player.speaker", platform: "other", device_id: "device-speaker" }
        ]
      }
    );

    const panel = await YeelightDashboardStrategy.generate({ profile: "panel" }, ha);
    expect(panel.views.every((view) => view.type === "custom:yeelight-dashboard-canvas-view")).toBe(true);
    expect(panel.views.some((view) => view.path === "health")).toBe(false);

    const lighting = await YeelightDashboardStrategy.generate({ profile: "lighting" }, ha);
    expect(lighting.views.some((view) => view.path === "media")).toBe(false);

    const selected = await YeelightDashboardStrategy.generate(
      { area_mode: "selected", selected_areas: ["living"], scope: "all_area_devices" },
      ha
    );
    expect(JSON.stringify(selected)).toContain("light.living");
    expect(JSON.stringify(selected)).not.toContain("light.bedroom");
  });

  it("shows lights on the lighting page when the lights are not Yeelight-branded but sit in an area", async () => {
    // 回归：灯景档默认范围曾钉死 yeelight_only，而分类器只认 yeelight_pro 平台与 Yeelight 厂商文本。
    // 家里只有第三方灯（或网关代管的子设备）时总览和灯光页一起空，灯光页还写着「还没有灯光」。
    const ha = hass(
      {
        "light.ceiling": entity("light.ceiling", "on"),
        "light.strip": entity("light.strip", "off"),
        "light.loose": entity("light.loose", "on"),
        "input_boolean.yl_setup_done": entity("input_boolean.yl_setup_done", "on")
      },
      {
        areas: [{ area_id: "living", name: "Living Room" }],
        devices: [
          { id: "tpl-1", manufacturer: "Shelly", model: "RGBW2" },
          { id: "gw-1", manufacturer: "Other Brand", model: "Spot X" }
        ],
        entities: [
          { entity_id: "light.ceiling", platform: "template", device_id: "tpl-1", area_id: "living" },
          { entity_id: "light.strip", platform: "lucore_gateway", device_id: "gw-1" },
          { entity_id: "light.loose", platform: "demo" }
        ]
      }
    );
    const dashboard = await YeelightDashboardStrategy.generate({ profile: "lighting" }, ha);
    const cardsOf = (path: string) =>
      dashboard.views.find((view) => view.path === path)?.sections?.flatMap((section) => section.cards) || [];

    // 灯光页出灯光卡：分了区域的灯 + 网关代管的灯；没分区域的第三方灯仍按范围规则排除。
    const lightingCards = cardsOf("lighting");
    const lightingEntities = (): string[] =>
      ((lightingCards.find((card) => card.type === "custom:yeelight-dashboard-light-card")?.entities || []) as string[]).slice().sort();
    expect(lightingEntities()).toEqual(["light.ceiling", "light.strip"]);
    expect(lightingCards.some((card) => card.type === "custom:yeelight-dashboard-empty-state-card")).toBe(false);
    // 总览和灯光页读的是同一份范围：hero 报的灯数必须等于灯光卡里的灯数。
    const overviewCards = cardsOf("overview");
    expect(overviewCards.some((card) => card.type === "custom:yeelight-dashboard-empty-state-card")).toBe(false);
    expect(overviewCards.find((card) => card.type === "custom:yeelight-dashboard-hero-card")?.entities).toEqual(
      expect.arrayContaining(["light.ceiling", "light.strip"])
    );
    expect(
      ((overviewCards.find((card) => card.type === "custom:yeelight-dashboard-light-card")?.entities || []) as string[]).slice().sort()
    ).toEqual(["light.ceiling", "light.strip"]);
    expect(JSON.stringify(dashboard)).not.toContain("light.loose");
  });

  it("generates Phase A product cards for media, cameras, security and presence", async () => {
    const ha = hass(
      {
        "media_player.speaker": entity("media_player.speaker", "playing"),
        "remote.tv": entity("remote.tv", "on"),
        "camera.door": entity("camera.door", "streaming"),
        "alarm_control_panel.home": entity("alarm_control_panel.home", "armed_home"),
        "lock.front": entity("lock.front", "locked"),
        "binary_sensor.motion": entity("binary_sensor.motion", "on", { device_class: "motion" })
      },
      {
        entities: [
          { entity_id: "media_player.speaker", platform: "demo" },
          { entity_id: "remote.tv", platform: "demo" },
          { entity_id: "camera.door", platform: "demo" },
          { entity_id: "alarm_control_panel.home", platform: "demo" },
          { entity_id: "lock.front", platform: "demo" },
          { entity_id: "binary_sensor.motion", platform: "demo", device_class: "motion" }
        ]
      }
    );
    const dashboard = await YeelightDashboardStrategy.generate({ profile: "advanced", scope: "all_area_devices", views: { media: true, health: true } } as Parameters<typeof YeelightDashboardStrategy.generate>[0], ha);
    const json = JSON.stringify(dashboard);
    const media = dashboard.views.find((view) => view.path === "media")!;
    // 三列按高度均衡：产品卡和 HA 原生卡混在一列里，不再有单独的「Home Assistant 卡片」列；列标题不重复。
    const mediaTitles = (media.sections || []).map((section) => section.title);
    // 列标题不压在自己的第一张卡上：「摄像头」列的第一张卡就叫「摄像头」，这一列不再重复一遍标题。
    expect(mediaTitles).toEqual(expect.arrayContaining(["媒体"]));
    expect(new Set(mediaTitles.filter(Boolean)).size).toBe(mediaTitles.filter(Boolean).length);
    expect(media.max_columns).toBe(3);
    const mediaCards = media.sections?.flatMap((section) => section.cards) || [];
    expect(mediaCards.map((card) => card.type)).toEqual(
      expect.arrayContaining(["custom:yeelight-dashboard-media-card", "custom:yeelight-dashboard-camera-card", "custom:yeelight-dashboard-camera-wall-card"])
    );
    expect(mediaCards.find((card) => card.type === "custom:yeelight-dashboard-media-card")?.subtype).toBe("hub");
    expect(mediaCards.find((card) => card.type === "custom:yeelight-dashboard-camera-wall-card")?.grid_options).toBeUndefined();
    expect(json).toContain("custom:yeelight-dashboard-security-card");
    expect(json).toContain("custom:yeelight-dashboard-presence-card");
    // 同一个实体在一个视图里只出现一次：这台播放器已经在媒体中枢卡里，不再出一张 media-control。
    expect(json).not.toContain('"type":"media-control"');
    // 同类自定义卡的头部指标只在第一张上显示，免得同一个数报好几遍。
    const mediaProductCards = mediaCards.filter((card) => card.type === "custom:yeelight-dashboard-media-card");
    expect(mediaProductCards.filter((card) => !Array.isArray(card.metrics) || card.metrics.length)).toHaveLength(1);
  });

  it("generates native recipes for weather, calendar, todo and history views", async () => {
    const ha = hass(
      {
        "weather.home": entity("weather.home", "sunny"),
        "climate.living": entity("climate.living", "cool"),
        "fan.ceiling": entity("fan.ceiling", "on"),
        "humidifier.bedroom": entity("humidifier.bedroom", "off"),
        "sensor.water_filter": entity("sensor.water_filter", "80", { friendly_name: "Water Filter" }),
        "switch.wall_plug": entity("switch.wall_plug", "on", { friendly_name: "Wall Plug" }),
        "sensor.plug_power": entity("sensor.plug_power", "42", { friendly_name: "Plug Power", device_class: "power" }),
        "sensor.home_energy": entity("sensor.home_energy", "12", { friendly_name: "Home Energy", device_class: "energy" }),
        "sensor.server_cpu": entity("sensor.server_cpu", "32", { friendly_name: "Server CPU" }),
        "calendar.family": entity("calendar.family", "on"),
        "todo.shopping": entity("todo.shopping", "0"),
        "person.dong": entity("person.dong", "home"),
        "device_tracker.phone": entity("device_tracker.phone", "home"),
        "binary_sensor.front_door": { ...entity("binary_sensor.front_door", "off", { device_class: "door" }), last_changed: new Date().toISOString() },
        "sensor.temperature": entity("sensor.temperature", "24", { state_class: "measurement" })
      },
      {
        entities: [
          { entity_id: "weather.home", platform: "demo" },
          { entity_id: "climate.living", platform: "demo" },
          { entity_id: "fan.ceiling", platform: "demo" },
          { entity_id: "humidifier.bedroom", platform: "demo" },
          { entity_id: "sensor.water_filter", platform: "demo" },
          { entity_id: "switch.wall_plug", platform: "demo" },
          { entity_id: "sensor.plug_power", platform: "demo", device_class: "power" },
          { entity_id: "sensor.home_energy", platform: "demo", device_class: "energy" },
          { entity_id: "sensor.server_cpu", platform: "demo" },
          { entity_id: "calendar.family", platform: "demo" },
          { entity_id: "todo.shopping", platform: "demo" },
          { entity_id: "person.dong", platform: "demo" },
          { entity_id: "device_tracker.phone", platform: "demo" },
          { entity_id: "binary_sensor.front_door", platform: "demo", device_class: "door" },
          { entity_id: "sensor.temperature", platform: "yeelight_pro" }
        ]
      }
    );
    const options = { scope: "all_area_devices", views: { environment: true, health: true } } as Parameters<typeof YeelightDashboardStrategy.generate>[0];
    const standard = await YeelightDashboardStrategy.generate(options, ha);
    const advanced = await YeelightDashboardStrategy.generate({ profile: "advanced", ...options }, ha);
    const dashboard = advanced;
    const json = JSON.stringify(advanced);
    const environment = standard.views.find((view) => view.path === "environment")!;
    const environmentSections = environment.sections || [];
    const environmentCards = environmentSections.flatMap((section) => section.cards || []);
    const environmentNativeCards = environmentCards.filter((card) => !String(card.type).startsWith("custom:"));
    expect(environment.title).toBe("环境");
    // 三列均衡：同一个标题不会出现在两列上，后面混进原生卡的列不再硬套「环境」；
    // 第一列的第一张卡自己就叫「环境」，列标题不再压着卡标题重复一遍。
    expect(environmentSections).toHaveLength(3);
    expect(environmentSections[0].title).toBeUndefined();
    expect(new Set(environmentSections.map((section) => section.title).filter(Boolean)).size).toBe(
      environmentSections.map((section) => section.title).filter(Boolean).length
    );
    expect(environment.max_columns).toBe(3);
    expect(environmentCards[0].type).toBe("custom:yeelight-dashboard-environment-card");
    expect(environmentCards[0].subtype).toBe("overview");
    expect(environmentCards.map((card) => card.type)).toEqual(
      expect.arrayContaining([
        "custom:yeelight-dashboard-air-card",
        "custom:yeelight-dashboard-water-card",
        "custom:yeelight-dashboard-power-card",
        "custom:yeelight-dashboard-energy-card"
      ])
    );
    expect(environmentCards.map((card) => card.type)).not.toContain("custom:yeelight-dashboard-climate-card");
    expect(environmentCards.find((card) => card.type === "custom:yeelight-dashboard-air-card")?.subtype).toBe("fan");
    expect(environmentCards.find((card) => card.type === "custom:yeelight-dashboard-water-card")?.grid_options).toBeUndefined();
    expect(environmentCards.find((card) => card.type === "custom:yeelight-dashboard-power-card")?.subtype).toBe("socket");
    expect(environmentNativeCards.map((card) => card.type)).toEqual(expect.arrayContaining(["thermostat", "humidifier", "gauge", "sensor"]));
    expect(environmentNativeCards.map((card) => card.type)).not.toContain("tile");
    const health = dashboard.views.find((view) => view.path === "health")!;
    const healthSections = health.sections || [];
    const healthCards = healthSections.flatMap((section) => section.cards || []).filter((card) => String(card.type).startsWith("custom:"));
    const healthNativeCards = healthSections.flatMap((section) => section.cards || []).filter((card) => !String(card.type).startsWith("custom:"));
    // 健康页收敛为 4 张：设备健康 / 安防 / 人员 / 网络与主机，再无按子类型铺开的十几张。
    // 三列按高度均衡后卡在列间混排，先后顺序由高度决定，这里比集合。
    // 第一列的第一张卡自己就叫「设备健康」，列标题不再压着卡标题重复一遍。
    expect(healthSections[0].title).toBeUndefined();
    expect(healthCards[0].type).toBe("custom:yeelight-dashboard-health-card");
    expect(healthCards[0].title).toBe("设备健康");
    expect([...healthCards.map((card) => card.type)].sort()).toEqual(
      [
        "custom:yeelight-dashboard-health-card",
        "custom:yeelight-dashboard-infrastructure-card",
        "custom:yeelight-dashboard-presence-card",
        "custom:yeelight-dashboard-security-card"
      ].sort()
    );
    expect(healthCards[0].zones).toEqual(["hero", "issues", "updates", "repairs", "network", "events"]);
    expect(healthCards.find((card) => card.type === "custom:yeelight-dashboard-infrastructure-card")?.subtype).toBe("overview");
    // 健康页原生卡只留报警面板 / 地图 / 日志簿 / 历史与统计曲线；日历待办归场景页。
    expect(healthNativeCards.map((card) => card.type)).toEqual(expect.arrayContaining(["map", "logbook", "history-graph", "statistics-graph"]));
    expect(healthNativeCards).toHaveLength(4);
    expect(json).toContain('"type":"weather-forecast"');
    expect(json).toContain('"type":"calendar"');
    expect(json).toContain('"type":"todo-list"');
    // entities / glance 窄卡会把名字截成“客…”，汇总一律用 tile。
    expect(json).not.toContain('"type":"entities"');
    expect(json).not.toContain('"type":"glance"');
    // 标准档的健康页只有易来自己的 4 张卡。
    const standardHealthSections = standard.views.find((view) => view.path === "health")!.sections!;
    expect(standardHealthSections[0].title).toBeUndefined();
    expect(standardHealthSections[0].cards?.[0]?.title).toBe("设备健康");
    expect(standardHealthSections.flatMap((section) => section.cards || []).filter((card) => String(card.type).startsWith("custom:"))).toHaveLength(4);
    expect(JSON.stringify(standard)).not.toContain('"type":"calendar"');
    expect(JSON.stringify(standard)).not.toContain('"type":"logbook"');
    expect(healthNativeCards.find((card) => card.type === "logbook")?.entities).toEqual(expect.arrayContaining(["binary_sensor.front_door"]));
    expect(healthNativeCards.find((card) => card.type === "map")?.entities).toEqual(expect.arrayContaining(["person.dong", "device_tracker.phone"]));
  });

  it("generates Phase D panel actions without forcing image or note content cards", async () => {
    const ha = hass(
      {
        "scene.movie": entity("scene.movie", "off"),
        "script.clean": entity("script.clean", "off"),
        "button.find": entity("button.find", "off")
      },
      {
        entities: [
          { entity_id: "scene.movie", platform: "demo" },
          { entity_id: "script.clean", platform: "demo" },
          { entity_id: "button.find", platform: "demo" }
        ]
      }
    );
    const dashboard = await YeelightDashboardStrategy.generate({ scope: "all_area_devices", views: { routines: true } } as Parameters<typeof YeelightDashboardStrategy.generate>[0], ha);
    const routines = dashboard.views.find((view) => view.path === "scenes")!;
    const cards = routines.sections?.flatMap((section) => section.cards) || [];
    // 场景页不再有「快捷场景」面板卡：一张场景卡内的五个分区已经覆盖场景 / 脚本 / 按钮。
    expect(cards.find((card) => card.type === "custom:yeelight-dashboard-panel-actions-card")).toBeUndefined();
    expect(cards.filter((card) => card.type === "custom:yeelight-dashboard-routines-card")).toHaveLength(1);
    expect(cards.find((card) => card.type === "custom:yeelight-dashboard-routines-card")?.grid_options).toBeUndefined();
    expect(JSON.stringify(dashboard)).not.toContain("custom:yeelight-dashboard-image-card");
    expect(JSON.stringify(dashboard)).not.toContain("custom:yeelight-dashboard-note-card");
  });

  it("keeps standard scenes and environment pages focused instead of duplicating every subtype", async () => {
    const ha = hass(
      {
        "scene.movie": entity("scene.movie", "off"),
        "script.clean": entity("script.clean", "off"),
        "button.find": entity("button.find", "off"),
        "weather.home": entity("weather.home", "sunny"),
        "climate.living": entity("climate.living", "cool"),
        "fan.ceiling": entity("fan.ceiling", "on"),
        "sensor.plug_power": entity("sensor.plug_power", "42", { device_class: "power", unit_of_measurement: "W" }),
        "sensor.energy": entity("sensor.energy", "12", { device_class: "energy", unit_of_measurement: "kWh" }),
        "sensor.lux": entity("sensor.lux", "410", { device_class: "illuminance", unit_of_measurement: "lx" })
      },
      {
        entities: [
          "scene.movie",
          "script.clean",
          "button.find",
          "weather.home",
          "climate.living",
          "fan.ceiling",
          "sensor.plug_power",
          "sensor.energy",
          "sensor.lux"
        ].map((entity_id) => ({ entity_id, platform: "demo" }))
      }
    );
    const dashboard = await YeelightDashboardStrategy.generate({ scope: "all_area_devices", views: { environment: true } } as Parameters<typeof YeelightDashboardStrategy.generate>[0], ha);
    const sceneCards = dashboard.views.find((view) => view.path === "scenes")?.sections?.flatMap((section) => section.cards) || [];
    const environmentCards = dashboard.views.find((view) => view.path === "environment")?.sections?.flatMap((section) => section.cards) || [];

    // 场景页一张「场景」卡（五个分区在卡内），不再额外铺「快捷场景」面板卡。
    expect(sceneCards.filter((card) => card.type === "custom:yeelight-dashboard-panel-actions-card")).toHaveLength(0);
    expect(subtypes(sceneCards, "custom:yeelight-dashboard-routines-card")).toEqual(["overview"]);
    // 「照度重点」的实体已经被环境总览列过，不再单独出一张（同一个实体一个视图只出现一次）。
    expect(environmentCards.filter((card) => String(card.type).startsWith("custom:yeelight-dashboard-"))).toHaveLength(3);
    expect(subtypes(environmentCards, "custom:yeelight-dashboard-environment-card")).toEqual(["overview"]);
    expect(subtypes(environmentCards, "custom:yeelight-dashboard-climate-card")).toEqual([]);
    expect(subtypes(environmentCards, "custom:yeelight-dashboard-power-card")).toEqual(["socket"]);
    expect(subtypes(environmentCards, "custom:yeelight-dashboard-energy-card")).toEqual([]);
  });

  it("keeps a single scene card even when only one routine type exists", async () => {
    const ha = hass(
      {
        "button.find": entity("button.find", "off")
      },
      {
        entities: [{ entity_id: "button.find", platform: "demo" }]
      }
    );
    const dashboard = await YeelightDashboardStrategy.generate({ profile: "advanced", scope: "all_area_devices", views: { routines: true } } as Parameters<typeof YeelightDashboardStrategy.generate>[0], ha);
    const sceneCards = dashboard.views.find((view) => view.path === "scenes")?.sections?.flatMap((section) => section.cards) || [];

    // 只有一种例程时仍是一张卡：卡内只渲染「按钮」分区，不会为同一实体集再出第二张。
    expect(subtypes(sceneCards, "custom:yeelight-dashboard-routines-card")).toEqual(["overview"]);
    expect(sceneCards.filter((card) => card.type === "custom:yeelight-dashboard-panel-actions-card")).toHaveLength(0);
  });

  it("hides all-unknown environment detail cards in standard profile", async () => {
    const ha = hass(
      {
        "climate.living": entity("climate.living", "cool"),
        "sensor.air_unknown": entity("sensor.air_unknown", "unknown", { friendly_name: "Air PM25", device_class: "pm25", unit_of_measurement: "%" }),
        "sensor.power_unknown": entity("sensor.power_unknown", "unknown", { friendly_name: "Plug Power", device_class: "power", unit_of_measurement: "W" }),
        "sensor.energy_unknown": entity("sensor.energy_unknown", "unknown", { friendly_name: "Home Energy", device_class: "energy", unit_of_measurement: "kWh" })
      },
      {
        entities: ["climate.living", "sensor.air_unknown", "sensor.power_unknown", "sensor.energy_unknown"].map((entity_id) => ({ entity_id, platform: "demo" }))
      }
    );
    const dashboard = await YeelightDashboardStrategy.generate({ scope: "all_area_devices", views: { environment: true } } as Parameters<typeof YeelightDashboardStrategy.generate>[0], ha);
    const environmentCards = dashboard.views.find((view) => view.path === "environment")?.sections?.flatMap((section) => section.cards) || [];

    expect(subtypes(environmentCards, "custom:yeelight-dashboard-environment-card")).toEqual(["overview"]);
    expect(environmentCards.some((card) => card.type === "custom:yeelight-dashboard-air-card")).toBe(false);
    expect(environmentCards.some((card) => card.type === "custom:yeelight-dashboard-power-card")).toBe(false);
    expect(environmentCards.some((card) => card.type === "custom:yeelight-dashboard-energy-card")).toBe(false);
  });

  it("deduplicates standard environment cards when climate detail repeats the overview entity set", async () => {
    const ha = hass(
      {
        "weather.home": entity("weather.home", "sunny"),
        "sensor.temperature": entity("sensor.temperature", "24", { device_class: "temperature", unit_of_measurement: "°C" })
      },
      {
        entities: [
          { entity_id: "weather.home", platform: "demo" },
          { entity_id: "sensor.temperature", platform: "demo", device_class: "temperature" }
        ]
      }
    );
    const dashboard = await YeelightDashboardStrategy.generate({ scope: "all_area_devices", views: { environment: true } } as Parameters<typeof YeelightDashboardStrategy.generate>[0], ha);
    const environmentCards = dashboard.views.find((view) => view.path === "environment")?.sections?.flatMap((section) => section.cards) || [];

    expect(environmentCards.filter((card) => String(card.type).startsWith("custom:yeelight-dashboard-")).map((card) => [card.type, card.subtype])).toEqual([
      ["custom:yeelight-dashboard-environment-card", "overview"]
    ]);
  });

  it("generates Phase D image cards only when matching content sources exist", async () => {
    const ha = hass(
      {
        "camera.door": entity("camera.door", "streaming", { friendly_name: "Door Camera" }),
        "camera.yard": entity("camera.yard", "idle", { friendly_name: "Yard Camera" }),
        "sensor.family_note": entity("sensor.family_note", "ok", { friendly_name: "Family Reminder Note" }),
        "sensor.random": entity("sensor.random", "42", { friendly_name: "Random Sensor" })
      },
      {
        entities: [
          { entity_id: "camera.door", platform: "demo" },
          { entity_id: "camera.yard", platform: "demo" },
          { entity_id: "sensor.family_note", platform: "demo" },
          { entity_id: "sensor.random", platform: "demo" }
        ]
      }
    );
    const dashboard = await YeelightDashboardStrategy.generate({ scope: "all_area_devices", views: { media: true, health: true } } as Parameters<typeof YeelightDashboardStrategy.generate>[0], ha);
    const mediaCards = dashboard.views.find((view) => view.path === "media")?.sections?.flatMap((section) => section.cards) || [];
    const healthCards = dashboard.views.find((view) => view.path === "health")?.sections?.flatMap((section) => section.cards) || [];

    expect(mediaCards.find((card) => card.type === "custom:yeelight-dashboard-image-card")).toMatchObject({
      subtype: "carousel",
      entities: ["camera.door", "camera.yard"]
    });
    // 健康页收敛后不再自动铺便签卡：便签保留为用户手动添加的卡类型。
    expect(healthCards.some((card) => card.type === "custom:yeelight-dashboard-note-card")).toBe(false);
    expect(healthCards.map((card) => card.type)).not.toContain("custom:yeelight-dashboard-image-card");
  });

  it("generates native routine cards without empty product cards when only calendar and todo exist", async () => {
    const ha = hass(
      {
        "calendar.family": entity("calendar.family", "on"),
        "todo.shopping": entity("todo.shopping", "0")
      },
      {
        entities: [
          { entity_id: "calendar.family", platform: "demo" },
          { entity_id: "todo.shopping", platform: "demo" }
        ]
      }
    );
    const options = { scope: "all_area_devices" } as Parameters<typeof YeelightDashboardStrategy.generate>[0];

    // 标准档不铺日历 / 待办：只有它们时不硬凑场景页（auto 直接不出这个视图）。
    const autoHidden = await YeelightDashboardStrategy.generate({ ...options, views: { routines: "auto" } } as Parameters<typeof YeelightDashboardStrategy.generate>[0], ha);
    expect(autoHidden.views.some((view) => view.path === "scenes")).toBe(false);

    // 用户明确打开了场景页：给一张带去向的空态卡，而不是一行“暂未匹配到实体”。
    const forced = await YeelightDashboardStrategy.generate({ ...options, views: { routines: true } } as Parameters<typeof YeelightDashboardStrategy.generate>[0], ha);
    const forcedCards = forced.views.find((view) => view.path === "scenes")!.sections?.flatMap((section) => section.cards) || [];
    expect(forcedCards).toHaveLength(1);
    expect(forcedCards[0]).toMatchObject({
      type: "custom:yeelight-dashboard-empty-state-card",
      title: "还没有场景",
      action_label: "创建场景",
      action_path: "/config/scene/dashboard"
    });

    // 进阶档：日历和待办作为 HA 自带卡铺出来，且不硬塞空的易来卡。
    const dashboard = await YeelightDashboardStrategy.generate({ ...options, profile: "advanced", views: { routines: "auto" } } as Parameters<typeof YeelightDashboardStrategy.generate>[0], ha);
    const routines = dashboard.views.find((view) => view.path === "scenes")!;
    const cards = routines.sections?.flatMap((section) => section.cards) || [];

    expect(cards.map((card) => card.type)).toEqual(["calendar", "todo-list"]);
    expect(cards[0]).toMatchObject({ entities: ["calendar.family"] });
    expect(cards[1]).toMatchObject({ entity: "todo.shopping" });
  });

  it("does not depend on ha_yeelight_cards even when that card pack is installed", async () => {
    window.customCards = [
      {
        type: "yeelight-light-card",
        name: "Yeelight Light Card",
        preview: true
      }
    ];
    const ha = hass(
      {
        "light.ceiling": entity("light.ceiling", "on")
      },
      {
        devices: [{ id: "device-1", manufacturer: "Yeelight" }],
        entities: [{ entity_id: "light.ceiling", platform: "yeelight_pro", device_id: "device-1" }]
      }
    );

    const dashboard = await YeelightDashboardStrategy.generate({}, ha);
    const json = JSON.stringify(dashboard);

    expect(json).toContain("custom:yeelight-dashboard-light-card");
    expect(json).not.toContain("ha_yeelight_cards");
    expect(json).not.toContain("custom:yeelight-light-card");
  });
});

describe("empty states for non-admins", () => {
  const nonAdmin = { user: { id: "member", is_admin: false, is_owner: false } };
  const emptyStates = (dashboard: unknown) => JSON.stringify(dashboard).match(/"action_label":"[^"]*","action_path":"[^"]*"/g) || [];

  it("keeps the explanation but drops setup links a non-admin cannot open", async () => {
    // 设置面板在 HA 里是 require_admin：非管理员点「添加设备 / 创建场景」只会落到“找不到页面”。
    const ha = hass({ "input_boolean.yl_setup_done": entity("input_boolean.yl_setup_done", "on") }, nonAdmin);
    const dashboard = await YeelightDashboardStrategy.generate({}, ha);
    const json = JSON.stringify(dashboard);
    expect(json).toContain("custom:yeelight-dashboard-empty-state-card");
    expect(json).not.toContain("/config/");
    expect(json).not.toContain("custom:yeelight-dashboard-onboarding-card");
    expect(emptyStates(dashboard)).toEqual([]);
  });

  it("does not float the onboarding wizard over a non-admin's dashboard", async () => {
    // 向导没走完 + 范围里有设备：非管理员的总览不该出现那块“已完成 3/4 步”的悬浮层，它的每一步都在设置页里。
    const ha = hass({ "light.ceiling": entity("light.ceiling", "on") }, {
      user: { id: "member", is_admin: false, is_owner: false },
      areas: [{ area_id: "living", name: "Living Room" }],
      entities: [{ entity_id: "light.ceiling", platform: "yeelight_pro", device_id: "device-1" }],
      devices: [{ id: "device-1", area_id: "living", manufacturer: "Yeelight" }]
    });
    const nonAdmin = await YeelightDashboardStrategy.generate({}, ha);
    const cards = (view: { sections?: Array<{ cards?: unknown[] }> }) => (view.sections || []).flatMap((section) => section.cards || []);
    expect(JSON.stringify(cards(nonAdmin.views[0]))).not.toContain("onboarding");
    expect(cards(nonAdmin.views[0]).some((card) => JSON.stringify(card).includes("hero-card"))).toBe(true);
    // 同样的数据给管理员：向导层照常出现。
    const admin = await YeelightDashboardStrategy.generate({}, { ...ha, user: { id: "owner", is_admin: true, is_owner: true } });
    expect(JSON.stringify(cards(admin.views[0]))).toContain("onboarding");
  });

  it("still offers setup links to admins", async () => {
    const ha = hass({ "input_boolean.yl_setup_done": entity("input_boolean.yl_setup_done", "on") });
    const json = JSON.stringify(await YeelightDashboardStrategy.generate({}, ha));
    expect(json).toContain('"/config/devices"');
  });

  it("drops the empty-view action for non-admins and keeps the card itself", async () => {
    // 一盏灯都没有、也没有场景：灯光页与场景页都是空态卡，非管理员只看到说明文字。
    const ha = hass({ "input_boolean.yl_setup_done": entity("input_boolean.yl_setup_done", "on") }, { ...nonAdmin, areas: [{ area_id: "living", name: "Living Room" }] });
    const dashboard = await YeelightDashboardStrategy.generate({}, ha);
    const scenes = dashboard.views.find((view) => view.path === "scenes");
    const cards = (scenes?.sections || []).flatMap((section) => section.cards || []);
    expect(cards.map((card) => card.type)).toContain("custom:yeelight-dashboard-empty-state-card");
    expect(cards.find((card) => card.type === "custom:yeelight-dashboard-empty-state-card")).not.toHaveProperty("action_path");
  });
});

function subtypes(cards: LovelaceCardConfig[], type: string): string[] {
  return cards.filter((card) => card.type === type).map((card) => String(card.subtype || ""));
}

function layoutKey(card: LovelaceCardConfig): string {
  return String((card.view_layout as { key?: unknown } | undefined)?.key || "");
}
