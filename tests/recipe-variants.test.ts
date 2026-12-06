import { describe, expect, it } from "vitest";

import { YeelightDashboardStrategy } from "../src/features/dashboard/strategy";
import type { LovelaceCardConfig, LovelaceDashboardConfig } from "../src/types";
import { entity, hass } from "./fixtures";

describe("dashboard recipe variants", () => {
  it("generates editable product-card variants for legacy-rich dashboard pages", async () => {
    const ha = hass(
      {
        "light.living": entity("light.living", "on", { friendly_name: "Living Light" }),
        "switch.wall_plug": entity("switch.wall_plug", "on", { friendly_name: "Wall Plug" }),
        "cover.curtain": entity("cover.curtain", "open", { friendly_name: "Living Curtain" }),
        "vacuum.cleaner": entity("vacuum.cleaner", "docked", { friendly_name: "Cleaner" }),
        "scene.movie": entity("scene.movie", "off", { friendly_name: "Movie" }),
        "script.goodnight": entity("script.goodnight", "off", { friendly_name: "Good Night" }),
        "automation.away": entity("automation.away", "on", { friendly_name: "Away Automation" }),
        "button.find": entity("button.find", "off", { friendly_name: "Find Remote" }),
        "schedule.wake": entity("schedule.wake", "on", { friendly_name: "Wake Schedule" }),
        "weather.home": entity("weather.home", "sunny", { friendly_name: "Home Weather" }),
        "climate.living": entity("climate.living", "cool", { friendly_name: "Living AC" }),
        "fan.ceiling": entity("fan.ceiling", "on", { friendly_name: "Ceiling Fan" }),
        "humidifier.room": entity("humidifier.room", "off", { friendly_name: "Room Humidifier" }),
        "sensor.lux": entity("sensor.lux", "410", { friendly_name: "Living Illuminance", device_class: "illuminance", unit_of_measurement: "lx" }),
        "sensor.temperature": entity("sensor.temperature", "24", { friendly_name: "Temperature", device_class: "temperature", unit_of_measurement: "°C", state_class: "measurement" }),
        "sensor.plug_power": entity("sensor.plug_power", "42", { friendly_name: "Plug Power", device_class: "power", unit_of_measurement: "W" }),
        "sensor.home_energy": entity("sensor.home_energy", "12.5", { friendly_name: "Home Energy", device_class: "energy", unit_of_measurement: "kWh" }),
        "media_player.speaker": entity("media_player.speaker", "playing", { friendly_name: "Speaker", media_title: "Morning Mix" }),
        "media_player.broadcast": entity("media_player.broadcast", "playing", { friendly_name: "Broadcast Radio" }),
        "media_player.voice": entity("media_player.voice", "idle", { friendly_name: "Voice Assistant" }),
        "remote.tv": entity("remote.tv", "on", { friendly_name: "TV Remote" }),
        "camera.door": entity("camera.door", "streaming", { friendly_name: "Door Camera" }),
        "alarm_control_panel.home": entity("alarm_control_panel.home", "armed_home", { friendly_name: "Home Alarm" }),
        "lock.front": entity("lock.front", "locked", { friendly_name: "Front Lock" }),
        "binary_sensor.front_door": { ...entity("binary_sensor.front_door", "off", { friendly_name: "Front Door", device_class: "door" }), last_changed: new Date().toISOString() },
        "person.dong": entity("person.dong", "home", { friendly_name: "Dong" }),
        "device_tracker.phone": entity("device_tracker.phone", "home", { friendly_name: "Phone" }),
        "sensor.server_cpu": entity("sensor.server_cpu", "32", { friendly_name: "Server CPU", unit_of_measurement: "%" }),
        "sensor.router_wan": entity("sensor.router_wan", "online", { friendly_name: "Router WAN" }),
        "sensor.nas_disk": entity("sensor.nas_disk", "62", { friendly_name: "NAS Disk", unit_of_measurement: "%" }),
        "sensor.pve_cpu": entity("sensor.pve_cpu", "18", { friendly_name: "PVE CPU", unit_of_measurement: "%" }),
        "update.gateway": entity("update.gateway", "on", { friendly_name: "Gateway Update" }),
        "binary_sensor.backup_problem": entity("binary_sensor.backup_problem", "on", { friendly_name: "Backup Problem", device_class: "problem" }),
        "event.doorbell": entity("event.doorbell", "2026-06-21T10:00:00", { friendly_name: "Doorbell Event" })
      },
      {
        areas: [{ area_id: "living", name: "Living Room" }],
        devices: [{ id: "device-living", area_id: "living", manufacturer: "Yeelight" }],
        entities: [
          "light.living",
          "switch.wall_plug",
          "cover.curtain",
          "vacuum.cleaner",
          "scene.movie",
          "script.goodnight",
          "automation.away",
          "button.find",
          "schedule.wake",
          "weather.home",
          "climate.living",
          "fan.ceiling",
          "humidifier.room",
          "sensor.lux",
          "sensor.temperature",
          "sensor.plug_power",
          "sensor.home_energy",
          "media_player.speaker",
          "media_player.broadcast",
          "media_player.voice",
          "remote.tv",
          "camera.door",
          "alarm_control_panel.home",
          "lock.front",
          "binary_sensor.front_door",
          "person.dong",
          "device_tracker.phone",
          "sensor.server_cpu",
          "sensor.router_wan",
          "sensor.nas_disk",
          "sensor.pve_cpu",
          "update.gateway",
          "binary_sensor.backup_problem",
          "event.doorbell"
        ].map((entity_id) => ({ entity_id, platform: "demo", device_id: "device-living" }))
      }
    );

    const dashboard = await YeelightDashboardStrategy.generate(
      { profile: "advanced", scope: "all_area_devices", views: { environment: true, media: true, health: true } } as Parameters<typeof YeelightDashboardStrategy.generate>[0],
      ha
    );

    expect(subtypes(cardsFor(dashboard, "areas"), "custom:yeelight-dashboard-devices-card")).toEqual(expect.arrayContaining(["activity", "list", "universal", "single"]));
    // 场景页进阶档也只铺一张场景卡：五个分区在卡内，不再按子类型各出一张。
    expect(subtypes(cardsFor(dashboard, "scenes"), "custom:yeelight-dashboard-routines-card")).toEqual(["overview"]);
    const sceneCard = cardsFor(dashboard, "scenes").find((card) => card.type === "custom:yeelight-dashboard-routines-card")!;
    expect(sceneCard.zones).toEqual(["scenes", "scripts", "automations", "schedule", "buttons"]);
    expect(sceneCard.entities).toEqual(expect.arrayContaining(["scene.movie", "script.goodnight", "automation.away", "schedule.wake", "button.find"]));
    // 同一类自定义卡里，实体全被前面同类卡列过的不再出卡：天气 / 照度 / 温控单卡 / 加湿器 / 用电 / 能耗趋势
    // 都是前面那张卡的子集，环境页从十几张收到五张（同一个实体一个视图只出现一次）。
    expect(subtypes(cardsFor(dashboard, "environment"), "custom:yeelight-dashboard-environment-card")).toEqual(["overview"]);
    expect(subtypes(cardsFor(dashboard, "environment"), "custom:yeelight-dashboard-climate-card")).toEqual(["overview"]);
    expect(subtypes(cardsFor(dashboard, "environment"), "custom:yeelight-dashboard-air-card")).toEqual(["fan"]);
    expect(subtypes(cardsFor(dashboard, "environment"), "custom:yeelight-dashboard-power-card")).toEqual(["socket"]);
    expect(subtypes(cardsFor(dashboard, "environment"), "custom:yeelight-dashboard-energy-card")).toEqual(["summary"]);
    // 媒体中枢卡已经列了全部播放器，单台播放器卡是它的子集，不再单独出卡；头部指标只在第一张同类卡上（见 balance-sections 用例）。
    const mediaCards = cardsFor(dashboard, "media").filter((card) => card.type === "custom:yeelight-dashboard-media-card");
    expect(mediaCards.map((card) => card.subtype)).toEqual(["hub"]);
    expect(mediaCards[0].metrics).toBeUndefined();
    // 只有一台摄像头时「单摄」卡与摄像头总览是同一批实体，只留总览。
    expect(subtypes(cardsFor(dashboard, "media"), "custom:yeelight-dashboard-camera-card")).toEqual(["overview"]);
    // 健康页进阶档收敛为 4 张易来卡：设备健康（五个分区）/ 安防 / 人员 / 网络与主机，各一张总览卡；
    // 后面紧跟 5 种 HA 原生卡（报警面板 / 地图 / 日志簿 / 历史与统计曲线）。
    const healthCards = cardsFor(dashboard, "health");
    // 三列按高度均衡后卡在列间混排，先后顺序由高度决定，这里比集合。
    expect([...healthCards.map((card) => card.type)].sort()).toEqual(
      [
        "custom:yeelight-dashboard-health-card",
        "custom:yeelight-dashboard-security-card",
        "custom:yeelight-dashboard-presence-card",
        "custom:yeelight-dashboard-infrastructure-card",
        "alarm-panel",
        "map",
        "logbook",
        "history-graph",
        "statistics-graph"
      ].sort()
    );
    expect(healthCards.filter((card) => String(card.type).startsWith("custom:")).map((card) => String(card.subtype))).toEqual([
      "overview",
      "overview",
      "overview",
      "overview"
    ]);
    expect(healthCards[0].zones).toEqual(["hero", "issues", "updates", "repairs", "network", "events"]);
    expect(healthCards.find((card) => card.type === "custom:yeelight-dashboard-presence-card")?.entities).toEqual(expect.arrayContaining(["person.dong", "device_tracker.phone"]));
    expect(healthCards.find((card) => card.type === "custom:yeelight-dashboard-infrastructure-card")?.entities).toEqual(
      expect.arrayContaining(["sensor.server_cpu", "sensor.router_wan", "sensor.nas_disk", "sensor.pve_cpu"])
    );
  });
});

function cardsFor(dashboard: LovelaceDashboardConfig, path: string): LovelaceCardConfig[] {
  return dashboard.views.find((view) => view.path === path)?.sections?.flatMap((section) => section.cards) || [];
}

function subtypes(cards: LovelaceCardConfig[], type: string): string[] {
  return cards.filter((card) => card.type === type).map((card) => String(card.subtype || ""));
}
