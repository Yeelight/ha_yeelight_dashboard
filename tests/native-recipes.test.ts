import { describe, expect, it } from "vitest";

import { YeelightDashboardStrategy } from "../src/features/dashboard/strategy";
import { entity, hass } from "./fixtures";

describe("native dashboard recipes", () => {
  it("generates safe HA-native cards for legacy native wrappers without rewrapping them", async () => {
    const ha = hass(
      {
        "light.ceiling": entity("light.ceiling", "on"),
        "binary_sensor.front_door": { ...entity("binary_sensor.front_door", "off", { device_class: "door" }), last_changed: new Date().toISOString() },
        "switch.wall_plug": entity("switch.wall_plug", "on", { friendly_name: "Wall Plug" }),
        "cover.curtain": entity("cover.curtain", "open"),
        "vacuum.cleaner": entity("vacuum.cleaner", "docked"),
        "weather.home": entity("weather.home", "sunny"),
        "climate.living": entity("climate.living", "heat"),
        "humidifier.bedroom": entity("humidifier.bedroom", "on"),
        "sensor.battery": entity("sensor.battery", "78", { device_class: "battery", unit_of_measurement: "%", state_class: "measurement" }),
        "sensor.temperature": entity("sensor.temperature", "24", { device_class: "temperature", unit_of_measurement: "°C", state_class: "measurement" }),
        "media_player.speaker": entity("media_player.speaker", "playing"),
        "camera.door": entity("camera.door", "streaming"),
        "alarm_control_panel.home": entity("alarm_control_panel.home", "armed_home"),
        "calendar.family": entity("calendar.family", "on"),
        "todo.shopping": entity("todo.shopping", "0")
      },
      {
        areas: [{ area_id: "living", name: "Living Room" }],
        devices: [{ id: "device-living", area_id: "living", manufacturer: "Yeelight" }],
        entities: [
          "light.ceiling",
          "switch.wall_plug",
          "cover.curtain",
          "vacuum.cleaner",
          "weather.home",
          "climate.living",
          "humidifier.bedroom",
          "sensor.battery",
          "sensor.temperature",
          "media_player.speaker",
          "camera.door",
          "alarm_control_panel.home",
          "calendar.family",
          "todo.shopping"
        ].map((entity_id) => ({ entity_id, platform: "demo", device_id: "device-living" }))
      }
    );
    const generate = (profile: "standard" | "advanced") =>
      YeelightDashboardStrategy.generate(
        { profile, scope: "all_area_devices", views: { environment: true, media: true, health: true } } as Parameters<typeof YeelightDashboardStrategy.generate>[0],
        ha
      );
    const standard = await generate("standard");
    const advanced = await generate("advanced");

    // 标准档只放易来自己的卡片；HA 自带卡留给进阶档，避免同一批设备铺两三遍。
    // 灯光页两档都是「灯光」卡 + 「按房间看灯光」卡各占一个分区并排，不再铺 8 张 tile。
    expect(typesFor(standard, "lighting")).toEqual(["custom:yeelight-dashboard-light-card", "custom:yeelight-dashboard-rooms-card"]);
    expect(typesFor(advanced, "lighting")).toEqual(["custom:yeelight-dashboard-light-card", "custom:yeelight-dashboard-rooms-card"]);
    const standardLightingSections = standard.views.find((view) => view.path === "lighting")!.sections!;
    // 每列只有一张卡、卡自己的标题就是原来的分区名：列标题不再压着卡标题重复一遍。
    expect(standardLightingSections.map((section) => section.title)).toEqual([undefined, undefined]);
    expect(standardLightingSections.map((section) => section.cards?.[0]?.title)).toEqual(["灯光", "按房间看灯光"]);
    expect(standardLightingSections[0].cards).toHaveLength(1);
    expect(standardLightingSections[1].cards).toHaveLength(1);
    for (const path of ["areas", "health"]) {
      expect(typesFor(standard, path)).not.toContain("entities");
      expect(typesFor(standard, path)).not.toContain("glance");
    }
    expect(typesFor(standard, "areas")).not.toContain("area");
    expect(typesFor(standard, "health")).not.toContain("calendar");
    // 环境页的原生卡（天气预报、温控、仪表、曲线）在标准档也保留：它们是自定义卡没有的控件和看法。
    expect(typesFor(standard, "environment")).toEqual(expect.arrayContaining(["weather-forecast", "thermostat", "humidifier", "gauge", "sensor"]));
    expect(typesFor(standard, "environment")).not.toContain("tile");
    // 媒体页：同一个实体在一个视图里只出现一次——播放器和摄像头已经在媒体卡 / 摄像头卡里，不再各出一张 media-control / picture-entity。
    expect(typesFor(standard, "media")).toContain("custom:yeelight-dashboard-media-card");
    expect(typesFor(standard, "media")).not.toContain("media-control");
    expect(typesFor(standard, "media")).not.toContain("picture-entity");

    expect(typesFor(advanced, "areas")).toEqual(expect.arrayContaining(["area", "tile"]));
    expect(typesFor(advanced, "areas")).not.toContain("entities");
    expect(typesFor(advanced, "areas")).not.toContain("glance");
    // 健康页：设备健康 + 安防两张易来卡（夹具里没有人员与主机实体），原生卡只留报警面板 / 日志簿 / 历史与统计曲线。
    // 三列按高度均衡后原生卡和自定义卡混排，先后顺序由高度决定，这里只比集合。
    expect([...typesFor(advanced, "health")].sort()).toEqual(
      [
        "custom:yeelight-dashboard-health-card",
        "custom:yeelight-dashboard-security-card",
        "alarm-panel",
        "logbook",
        "history-graph",
        "statistics-graph"
      ].sort()
    );
    expect(typesFor(advanced, "health")).not.toContain("tile");
    expect(typesFor(advanced, "health")).not.toContain("calendar");
    expect(typesFor(advanced, "health")).not.toContain("entities");
    expect(typesFor(advanced, "health")).not.toContain("glance");
    // 场景页：夹具里没有场景 / 脚本 / 自动化 / 按钮，只剩原生日历 / 待办（有的话才会多一张场景卡）。
    expect(typesFor(advanced, "scenes")).toEqual(["calendar", "todo-list"]);

    const areaCards = cardsFor(advanced, "areas");
    expect(areaCards.find((card) => card.type === "area" && card.area === "living")).toMatchObject({
      navigation_path: "/home/areas-living?historyBack=1",
      tap_action: { action: "navigate", navigation_path: "/home/areas-living?historyBack=1" }
    });
    expect(areaCards.find((card) => card.type === "tile" && card.entity === "cover.curtain")).toMatchObject({
      tap_action: { action: "more-info" },
      grid_options: { columns: 12, rows: 1 }
    });
    // 灯光卡带 zones 与房间映射：卡内按房间折叠，进阶档多一行亮度 / 色温读数。
    const lightingCard = cardsFor(advanced, "lighting")[0];
    expect(lightingCard).toMatchObject({ subtype: "overview", view_layout: { key: "lighting.overview" } });
    expect(lightingCard.zones).toEqual(["on", "all", "detailed"]);
    expect(lightingCard.area_by_entity).toMatchObject({ "light.ceiling": "living" });
    const mediaCards = cardsFor(standard, "media");
    // 摄像头已经在摄像头卡里（卡内就是实时画面），同一个实体不在一个视图里出现第二次。
    expect(mediaCards.find((card) => card.type === "picture-entity" && card.entity === "camera.door")).toBeUndefined();
    expect(
      mediaCards.some((card) => card.type === "custom:yeelight-dashboard-camera-card" && (card.entities as string[] | undefined)?.includes("camera.door"))
    ).toBe(true);
    for (const dashboard of [standard, advanced]) {
      const allNativeCards = dashboard.views.flatMap((view) => view.sections?.flatMap((section) => section.cards || []) || []).filter((card) => !String(card.type || "").startsWith("custom:"));
      const entityNativeCards = allNativeCards.filter((card) => card.entity || Array.isArray(card.entities));
      expect(entityNativeCards.length).toBeGreaterThan(0);
      expect(entityNativeCards.every((card) => hasMoreInfoTapAction(card))).toBe(true);
      expect(JSON.stringify(dashboard)).not.toContain("custom:webrtc-camera");
      expect(JSON.stringify(dashboard)).not.toContain("config/www/yeelight");
    }
  });

  it("does not create native gauges for non-numeric sensor states", async () => {
    const ha = hass(
      {
        "sensor.percent_unknown": entity("sensor.percent_unknown", "unknown", { device_class: "battery", unit_of_measurement: "%" }),
        "sensor.numeric_power": entity("sensor.numeric_power", "42", { device_class: "power", unit_of_measurement: "W" })
      },
      {
        entities: ["sensor.percent_unknown", "sensor.numeric_power"].map((entity_id) => ({ entity_id, platform: "demo" }))
      }
    );
    const dashboard = await YeelightDashboardStrategy.generate({ scope: "all_area_devices", views: { environment: true } } as Parameters<typeof YeelightDashboardStrategy.generate>[0], ha);
    const cards = dashboard.views.find((view) => view.path === "environment")?.sections?.flatMap((section) => section.cards) || [];
    const gauge = cards.find((card) => card.type === "gauge");

    expect(gauge?.entity).toBe("sensor.numeric_power");
  });
});

function typesFor(dashboard: Awaited<ReturnType<typeof YeelightDashboardStrategy.generate>>, path: string): string[] {
  return cardsFor(dashboard, path).map((card) => card.type);
}

function cardsFor(dashboard: Awaited<ReturnType<typeof YeelightDashboardStrategy.generate>>, path: string) {
  return dashboard.views.find((view) => view.path === path)?.sections?.flatMap((section) => section.cards) || [];
}

function hasMoreInfoTapAction(card: Record<string, unknown>): boolean {
  const action = card.tap_action as { action?: string } | undefined;
  return action?.action === "more-info";
}

describe("health native cards", () => {
  it("skips the logbook and statistics graph when nothing in the window would have data", async () => {
    const ha = hass(
      {
        "binary_sensor.front_door": entity("binary_sensor.front_door", "off", { device_class: "door" }),
        "sensor.backup_last": entity("sensor.backup_last", "unknown", { friendly_name: "Backup Last" }),
        "sensor.temperature": entity("sensor.temperature", "24", { state_class: "measurement", unit_of_measurement: "°C" })
      },
      {
        entities: ["binary_sensor.front_door", "sensor.backup_last", "sensor.temperature"].map((entity_id) => ({ entity_id, platform: "demo" }))
      }
    );
    const dashboard = await YeelightDashboardStrategy.generate({ profile: "advanced", views: { health: true } } as Parameters<typeof YeelightDashboardStrategy.generate>[0], ha);
    const nativeCards = cardsFor(dashboard, "health").filter((card) => !String(card.type || "").startsWith("custom:"));
    const types = nativeCards.map((card) => card.type);

    // 门磁 24 小时内没动过 → 不放空日志簿；备份传感器没有 state_class → 统计曲线只画温度。
    expect(types).not.toContain("logbook");
    expect(types).toContain("history-graph");
    expect(nativeCards.find((card) => card.type === "statistics-graph")?.entities).toEqual(["sensor.temperature"]);
  });

  it("merges every calendar entity into one calendar card instead of repeating the month", async () => {
    const ha = hass(
      {
        "scene.movie": entity("scene.movie", "on"),
        "calendar.family": entity("calendar.family", "on"),
        "calendar.work": entity("calendar.work", "on")
      },
      {
        entities: ["scene.movie", "calendar.family", "calendar.work"].map((entity_id) => ({ entity_id, platform: "demo", device_id: "device-living" }))
      }
    );
    const config = await YeelightDashboardStrategy.generate(
      { profile: "advanced", scope: "all_area_devices", views: { routines: true } } as Parameters<typeof YeelightDashboardStrategy.generate>[0],
      ha
    );
    const cards = config.views.find((view) => view.path === "scenes")!.sections!.flatMap((section) => section.cards);
    const calendars = cards.filter((card) => card.type === "calendar");
    expect(calendars).toHaveLength(1);
    expect(calendars[0].entities).toEqual(["calendar.family", "calendar.work"]);
  });
});
