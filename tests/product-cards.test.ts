import { describe, expect, it } from "vitest";

import "../src/register";
import { entity, hass } from "./fixtures";

type TestDashboardCard = HTMLElement & {
  setConfig: (config: Record<string, unknown>) => void;
  hass: unknown;
  updateComplete: Promise<boolean>;
  shadowRoot: ShadowRoot;
};

describe("product dashboard cards", () => {
  it("renders devices, routines and environment product cards", async () => {
    const states = {
      "light.living": entity("light.living", "on", { friendly_name: "Living Light" }),
      "switch.plug": entity("switch.plug", "off", { friendly_name: "Plug" }),
      "scene.movie": entity("scene.movie", "off", { friendly_name: "Movie" }),
      "weather.home": entity("weather.home", "sunny", { friendly_name: "Home Weather" }),
      "sensor.temperature": entity("sensor.temperature", "24", { friendly_name: "Temperature" })
    };
    const devices = document.createElement("yeelight-dashboard-devices-card") as TestDashboardCard;
    devices.setConfig({
      type: "custom:yeelight-dashboard-devices-card",
      entities: ["light.living", "switch.plug"],
      area_summaries: [{ areaId: "living", name: "客厅", entityCount: 2, lightCount: 1, activeLightCount: 1, routineCount: 0, issueCount: 0 }]
    });
    devices.hass = hass(states);
    document.body.append(devices);
    await devices.updateComplete;
    // 总览档：头部指标已经有在线 / 问题 / 可控，正文只留区域和设备，不再重复一排状态组。
    expect(devices.shadowRoot.textContent).toContain("设备");
    expect(devices.shadowRoot.querySelector(".area-strip")).not.toBeNull();
    expect(devices.shadowRoot.querySelector(".device-feature")).toBeNull();
    expect(devices.shadowRoot.querySelectorAll(".device-lane")).toHaveLength(0);
    // 总览档只列正在使用的设备（亮着的 Living Light）加一行总数；关着的 Plug 归「设备列表」卡，两张卡不再铺同一批设备。
    expect(devices.shadowRoot.textContent).toContain("1 个设备正在使用");
    expect([...devices.shadowRoot.querySelectorAll(".device-row strong")].map((node) => node.textContent)).toEqual(["Living Light"]);
    devices.remove();

    const idle = document.createElement("yeelight-dashboard-devices-card") as TestDashboardCard;
    idle.setConfig({
      type: "custom:yeelight-dashboard-devices-card",
      entities: ["switch.plug"],
      area_summaries: [{ areaId: "living", name: "客厅", entityCount: 1, lightCount: 0, activeLightCount: 0, routineCount: 0, issueCount: 0 }]
    });
    idle.hass = hass(states);
    document.body.append(idle);
    await idle.updateComplete;
    // 在用的比一屏多（limit 3 时给 3 行）：其余也收进「查看其余 N 条」，和「设备列表」卡一个机制。
    const busy = document.createElement("yeelight-dashboard-devices-card") as TestDashboardCard;
    busy.setConfig({ type: "custom:yeelight-dashboard-devices-card", item_limit: 2, entities: ["light.living", "switch.plug", "fan.ceiling"], area_summaries: [] });
    busy.hass = hass({ ...states, "switch.plug": entity("switch.plug", "on"), "fan.ceiling": entity("fan.ceiling", "on") });
    document.body.append(busy);
    await busy.updateComplete;
    expect(busy.shadowRoot.textContent).toContain("3 个设备正在使用");
    expect(busy.shadowRoot.querySelectorAll(".device-row")).toHaveLength(2);
    expect(busy.shadowRoot.textContent).toContain("查看其余 1 条");
    busy.remove();
    // 一台在用的都没有：给一句明确的「现在没有在用」，不是一张只剩房间条的空卡。
    expect(idle.shadowRoot.querySelector(".devices-clear")?.textContent).toContain("现在没有正在使用的设备");
    expect(idle.shadowRoot.querySelectorAll(".device-row")).toHaveLength(0);
    idle.remove();

    const list = document.createElement("yeelight-dashboard-devices-card") as TestDashboardCard;
    list.setConfig({ type: "custom:yeelight-dashboard-devices-card", subtype: "list", entities: ["light.living", "switch.plug", "scene.movie", "weather.home", "sensor.temperature"], item_limit: 3 });
    list.hass = hass(states);
    document.body.append(list);
    await list.updateComplete;
    // 列表卡「全部设备逐条列出」：先给 item_limit 行，其余收进「查看其余 N 条」，点一次多显示一页。
    expect(list.shadowRoot.querySelectorAll(".device-row")).toHaveLength(3);
    // 房间条和上一张「设备」卡一模一样，列表卡不再重复一遍。
    expect(list.shadowRoot.querySelector(".area-strip")).toBeNull();
    // 例程（场景）不算设备，被排除在外：一共 4 台，先列 3 台，其余 1 台收进展开器。
    expect(list.shadowRoot.textContent).toContain("查看其余 1 条");
    list.shadowRoot.querySelector<HTMLButtonElement>(".list-more button")!.click();
    await list.updateComplete;
    expect(list.shadowRoot.querySelectorAll(".device-row")).toHaveLength(4);
    expect(list.shadowRoot.querySelector(".list-more")).toBeNull();
    list.remove();

    const universal = document.createElement("yeelight-dashboard-devices-card") as TestDashboardCard;
    universal.setConfig({
      type: "custom:yeelight-dashboard-devices-card",
      subtype: "universal",
      entities: ["light.living", "switch.plug"],
      area_summaries: [{ areaId: "living", name: "客厅", entityCount: 2, lightCount: 1, activeLightCount: 1, routineCount: 0, issueCount: 0 }]
    });
    universal.hass = hass(states);
    document.body.append(universal);
    await universal.updateComplete;
    expect(universal.shadowRoot.textContent).toContain("设备重点");
    // 重点块给正在用的那台（亮着的 Living Light），它不再在下面的行里重复一遍；
    // 「活跃 / 关注 / 可控」泳道和头部指标是同一组数字（而且原来按截断后的 5 台数数），不再报第二遍。
    expect(universal.shadowRoot.querySelector(".device-feature strong")?.textContent).toBe("Living Light");
    expect(universal.shadowRoot.querySelectorAll(".device-lane")).toHaveLength(0);
    expect([...universal.shadowRoot.querySelectorAll(".device-row strong")].map((node) => node.textContent)).toEqual(["Plug"]);
    universal.remove();

    const routines = document.createElement("yeelight-dashboard-routines-card") as TestDashboardCard;
    routines.setConfig({ type: "custom:yeelight-dashboard-routines-card", entities: ["scene.movie"] });
    routines.hass = hass(states);
    document.body.append(routines);
    await routines.updateComplete;
    expect(routines.shadowRoot.textContent).toContain("推荐操作");
    expect(routines.shadowRoot.querySelector(".routine-hero-action")).not.toBeNull();
    expect(routines.shadowRoot.querySelector(".routine-hero-action")?.className).toContain("domain-scene");
    expect(routines.shadowRoot.querySelector(".routine-feature-main")).not.toBeNull();
    // 类型小计只列真有内容的类型：一张场景卡不再带三颗“0 脚本 / 0 自动化 / 0 按钮”。
    const chips = routines.shadowRoot.querySelectorAll<HTMLButtonElement>(".routine-type-chips button");
    expect(chips).toHaveLength(1);
    expect(chips[0].textContent).toContain("场景");
    expect(chips[0].dataset.viewPath).toBe("scenes");

    const environment = document.createElement("yeelight-dashboard-environment-card") as TestDashboardCard;
    environment.setConfig({ type: "custom:yeelight-dashboard-environment-card", entities: ["weather.home", "sensor.temperature"] });
    environment.hass = hass(states);
    document.body.append(environment);
    await environment.updateComplete;
    expect(environment.shadowRoot.textContent).toContain("环境");
    expect(environment.shadowRoot.textContent).toContain("主要读数");
    expect(environment.shadowRoot.querySelector(".environment-primary strong")?.textContent).toBe("晴");
    expect(environment.shadowRoot.querySelector(".environment-primary small")?.textContent).toBe("Home Weather");
    expect(environment.shadowRoot.querySelectorAll(".environment-zone")).toHaveLength(4);
    expect(environment.shadowRoot.querySelector(".environment-stat")).not.toBeNull();
  });

  it("opens HA more-info from concrete entity bodies and readings", async () => {
    const events: string[] = [];
    const states = {
      "light.living": entity("light.living", "on", { friendly_name: "Living Light" }),
      "scene.movie": entity("scene.movie", "off", { friendly_name: "Movie" }),
      "weather.home": entity("weather.home", "sunny", { friendly_name: "Home Weather" }),
      "sensor.temperature": entity("sensor.temperature", "24", { friendly_name: "Temperature", device_class: "temperature" })
    };
    const capture = (event: Event) => events.push((event as CustomEvent<{ entityId: string }>).detail.entityId);

    const light = document.createElement("yeelight-dashboard-light-card") as TestDashboardCard;
    light.setConfig({ type: "custom:yeelight-dashboard-light-card", entities: ["light.living"] });
    light.hass = hass(states);
    light.addEventListener("hass-more-info", capture);
    document.body.append(light);
    await light.updateComplete;
    light.shadowRoot.querySelector<HTMLButtonElement>(".entity-tile-main")!.click();

    const routines = document.createElement("yeelight-dashboard-routines-card") as TestDashboardCard;
    routines.setConfig({ type: "custom:yeelight-dashboard-routines-card", entities: ["scene.movie"] });
    routines.hass = hass(states);
    routines.addEventListener("hass-more-info", capture);
    document.body.append(routines);
    await routines.updateComplete;
    routines.shadowRoot.querySelector<HTMLButtonElement>(".routine-feature-main")!.click();

    const environment = document.createElement("yeelight-dashboard-environment-card") as TestDashboardCard;
    environment.setConfig({ type: "custom:yeelight-dashboard-environment-card", entities: ["weather.home", "sensor.temperature"] });
    environment.hass = hass(states);
    environment.addEventListener("hass-more-info", capture);
    document.body.append(environment);
    await environment.updateComplete;
    environment.shadowRoot.querySelector<HTMLButtonElement>(".environment-primary")!.click();
    environment.shadowRoot.querySelector<HTMLButtonElement>(".environment-stat")!.click();

    expect(events).toEqual(["light.living", "scene.movie", "weather.home", "sensor.temperature"]);
  });

  it("keeps aggregate navigation inside the dashboard and falls back to HA native pages elsewhere", async () => {
    const moreInfoEvents: string[] = [];
    const navigationEvents: string[] = [];
    const states = {
      "light.living": entity("light.living", "on", { friendly_name: "Living Light" }),
      "light.hall": entity("light.hall", "on", { friendly_name: "Hall Light" }),
      "switch.plug": entity("switch.plug", "off", { friendly_name: "Plug" }),
      "scene.movie": entity("scene.movie", "off", { friendly_name: "Movie" }),
      "button.find": entity("button.find", "off", { friendly_name: "Find Button" }),
      "sensor.temperature": entity("sensor.temperature", "24", { friendly_name: "Temperature" })
    };
    const captureNavigation = () => navigationEvents.push(`${window.location.pathname}${window.location.search}`);
    window.addEventListener("location-changed", captureNavigation);
    window.history.replaceState(null, "", "/yeelight-dashboard-codex-74317479/overview?edit=1");

    try {
      const light = document.createElement("yeelight-dashboard-light-card") as TestDashboardCard;
      light.setConfig({ type: "custom:yeelight-dashboard-light-card", entities: ["light.living", "light.hall"] });
      light.hass = hass(states);
      light.addEventListener("hass-more-info", (event) => moreInfoEvents.push((event as CustomEvent<{ entityId: string }>).detail.entityId));
      document.body.append(light);
      await light.updateComplete;
      const lightMetric = light.shadowRoot.querySelector<HTMLButtonElement>(".metric-link.hot")!;
      expect(lightMetric.textContent).not.toContain("打开页面");
      expect(lightMetric.getAttribute("data-native-path")).toBe("/light?historyBack=1");
      lightMetric.click();

      const rooms = document.createElement("yeelight-dashboard-rooms-card") as TestDashboardCard;
      rooms.setConfig({
        type: "custom:yeelight-dashboard-rooms-card",
        entities: ["light.living", "switch.plug"],
        area_summaries: [{ areaId: "living", name: "客厅", entityCount: 2, lightCount: 1, activeLightCount: 1, routineCount: 0, issueCount: 0 }]
      });
      rooms.hass = hass(states);
      rooms.addEventListener("hass-more-info", (event) => moreInfoEvents.push((event as CustomEvent<{ entityId: string }>).detail.entityId));
      document.body.append(rooms);
      await rooms.updateComplete;
      const roomMetric = rooms.shadowRoot.querySelector<HTMLButtonElement>(".metric-link[data-view-path='areas']")!;
      const roomCard = rooms.shadowRoot.querySelector<HTMLButtonElement>(".area-card-link[data-view-path='areas']")!;
      expect(roomMetric.getAttribute("data-native-path")).toBe("/config/areas/dashboard?historyBack=1");
      expect(roomCard.getAttribute("data-native-path")).toBe("/home/areas-living?historyBack=1");
      roomMetric.click();
      roomCard.click();

      const devices = document.createElement("yeelight-dashboard-devices-card") as TestDashboardCard;
      devices.setConfig({
        type: "custom:yeelight-dashboard-devices-card",
        entities: ["light.living", "switch.plug"],
        area_summaries: [{ areaId: "living", name: "客厅", entityCount: 2, lightCount: 1, activeLightCount: 1, routineCount: 0, issueCount: 0 }]
      });
      devices.hass = hass(states);
      devices.addEventListener("hass-more-info", (event) => moreInfoEvents.push((event as CustomEvent<{ entityId: string }>).detail.entityId));
      document.body.append(devices);
      await devices.updateComplete;
      const devicesMetric = devices.shadowRoot.querySelector<HTMLButtonElement>(".metric-link[data-native-path='/config/entities?historyBack=1']")!;
      const areaPill = devices.shadowRoot.querySelector<HTMLButtonElement>(".area-pill-link[data-view-path='areas']")!;
      expect(devicesMetric.getAttribute("data-native-path")).toBe("/config/entities?historyBack=1");
      expect(areaPill.getAttribute("data-native-path")).toBe("/home/areas-living?historyBack=1");
      devicesMetric.click();
      areaPill.click();

      const routines = document.createElement("yeelight-dashboard-routines-card") as TestDashboardCard;
      routines.setConfig({ type: "custom:yeelight-dashboard-routines-card", entities: ["scene.movie", "button.find"] });
      routines.hass = hass(states);
      routines.addEventListener("hass-more-info", (event) => moreInfoEvents.push((event as CustomEvent<{ entityId: string }>).detail.entityId));
      document.body.append(routines);
      await routines.updateComplete;
      // 指标 = 总数 + 真有内容的类型（场景、按钮各一），没有“0 控制项”这种凑数项。
      expect([...routines.shadowRoot.querySelectorAll(".metric")].map((metric) => metric.textContent?.replace(/\s+/g, ""))).toEqual(["2例程", "1场景", "1按钮"]);
      const routineMetric = routines.shadowRoot.querySelector<HTMLButtonElement>(".metric-link[data-native-path='/config/scene/dashboard?historyBack=1']")!;
      const routineChip = routines.shadowRoot.querySelector<HTMLButtonElement>(".routine-chip-link[data-native-path='/config/scene/dashboard?historyBack=1']")!;
      const buttonChip = routines.shadowRoot.querySelector<HTMLButtonElement>(".routine-chip-link[data-native-path='/config/entities?historyBack=1']")!;
      expect(routineMetric.getAttribute("data-native-path")).toBe("/config/scene/dashboard?historyBack=1");
      expect(routineChip.getAttribute("data-native-path")).toBe("/config/scene/dashboard?historyBack=1");
      expect(buttonChip.getAttribute("data-native-path")).toBe("/config/entities?historyBack=1");
      routineMetric.click();
      routineChip.click();
      buttonChip.click();

      const environment = document.createElement("yeelight-dashboard-environment-card") as TestDashboardCard;
      environment.setConfig({ type: "custom:yeelight-dashboard-environment-card", entities: ["weather.home", "sensor.temperature"] });
      environment.hass = hass(states);
      environment.addEventListener("hass-more-info", (event) => moreInfoEvents.push((event as CustomEvent<{ entityId: string }>).detail.entityId));
      document.body.append(environment);
      await environment.updateComplete;
      // 回到仪表盘的另一个视图上：指标应留在仪表盘里切到“环境”，同一张卡里的分区再点才去 HA 原生历史页。
      window.history.replaceState(null, "", "/yeelight-dashboard-codex-74317479/overview?edit=1");
      const environmentMetric = environment.shadowRoot.querySelector<HTMLButtonElement>(".metric-link[data-view-path='environment']")!;
      const environmentZone = environment.shadowRoot.querySelector<HTMLButtonElement>(".environment-zone-link[data-view-path='environment']")!;
      expect(environmentMetric.getAttribute("data-native-path")).toBe("/history?historyBack=1");
      expect(environmentZone.getAttribute("data-native-path")).toBe("/history?historyBack=1");
      environmentMetric.click();
      environmentZone.click();
    } finally {
      window.removeEventListener("location-changed", captureNavigation);
      window.history.replaceState(null, "", "/");
    }

    expect(moreInfoEvents).toEqual([]);
    expect(navigationEvents).toEqual([
      // 在总览视图上点“灯光 / 房间”指标：留在仪表盘里切视图，不再甩去 HA 设置页。
      "/yeelight-dashboard-codex-74317479/lighting?edit=1",
      "/yeelight-dashboard-codex-74317479/areas?edit=1",
      // 已经在“设备”视图上再点房间卡：往下一层，打开 HA 的区域页。
      "/home/areas-living?historyBack=1",
      // 离开仪表盘之后（HA 原生页里）：只能去原生页面。
      "/config/entities?historyBack=1",
      "/home/areas-living?historyBack=1",
      "/config/scene/dashboard?historyBack=1",
      "/config/scene/dashboard?historyBack=1",
      "/config/entities?historyBack=1",
      "/yeelight-dashboard-codex-74317479/environment?edit=1",
      "/history?historyBack=1"
    ]);
  });

  it("renders legacy core subtypes as visible card modes", async () => {
    const states = {
      "light.living": entity("light.living", "on", { friendly_name: "Living Light" }),
      "light.hall": entity("light.hall", "off", { friendly_name: "Hall Light" }),
      "scene.movie": entity("scene.movie", "off", { friendly_name: "Movie Scene" }),
      "script.goodnight": entity("script.goodnight", "off", { friendly_name: "Good Night Script" }),
      "automation.away": entity("automation.away", "on", { friendly_name: "Away Automation" }),
      "button.find": entity("button.find", "off", { friendly_name: "Find Button" }),
      "schedule.wake": entity("schedule.wake", "on", { friendly_name: "Wake Schedule" }),
      "weather.home": entity("weather.home", "sunny", { friendly_name: "Home Weather" }),
      "sensor.lux": entity("sensor.lux", "420", { friendly_name: "Living Illuminance", device_class: "illuminance", unit_of_measurement: "lx" }),
      "sensor.temperature": entity("sensor.temperature", "24", { friendly_name: "Temperature", device_class: "temperature", unit_of_measurement: "°C" }),
      "update.gateway": entity("update.gateway", "on", { friendly_name: "Gateway Update" }),
      "event.doorbell": entity("event.doorbell", "2026-06-21T10:00:00", { friendly_name: "Doorbell Event" }),
      "sensor.history": entity("sensor.history", "12", { friendly_name: "History Sensor" })
    };

    const heroTime = document.createElement("yeelight-dashboard-hero-card") as TestDashboardCard;
    heroTime.setConfig({ type: "custom:yeelight-dashboard-hero-card", subtype: "time", entities: ["light.living"] });
    heroTime.hass = hass(states);
    document.body.append(heroTime);
    await heroTime.updateComplete;
    expect(heroTime.shadowRoot.textContent).toContain("家庭时间");
    expect(heroTime.shadowRoot.querySelector(".card")?.className).toContain("subtype-time");

    const heroQuote = document.createElement("yeelight-dashboard-hero-card") as TestDashboardCard;
    heroQuote.setConfig({ type: "custom:yeelight-dashboard-hero-card", subtype: "quote", content: "欢迎回家", entities: ["scene.movie"] });
    heroQuote.hass = hass(states);
    document.body.append(heroQuote);
    await heroQuote.updateComplete;
    expect(heroQuote.shadowRoot.textContent).toContain("每日提示");
    expect(heroQuote.shadowRoot.textContent).toContain("欢迎回家");

    const lightStatus = document.createElement("yeelight-dashboard-light-card") as TestDashboardCard;
    lightStatus.setConfig({ type: "custom:yeelight-dashboard-light-card", subtype: "status", entities: ["light.living", "light.hall"] });
    lightStatus.hass = hass(states);
    document.body.append(lightStatus);
    await lightStatus.updateComplete;
    expect(lightStatus.shadowRoot.textContent).toContain("灯光状态");
    expect(lightStatus.shadowRoot.querySelectorAll(".entity-row")).toHaveLength(2);

    const routines = document.createElement("yeelight-dashboard-routines-card") as TestDashboardCard;
    routines.setConfig({
      type: "custom:yeelight-dashboard-routines-card",
      subtype: "scripts",
      entities: ["scene.movie", "script.goodnight", "automation.away", "button.find"]
    });
    routines.hass = hass(states);
    document.body.append(routines);
    await routines.updateComplete;
    expect(routines.shadowRoot.textContent).toContain("脚本操作");
    expect(routines.shadowRoot.textContent).toContain("Good Night Script");
    expect(routines.shadowRoot.textContent).not.toContain("Movie Scene");

    const schedule = document.createElement("yeelight-dashboard-routines-card") as TestDashboardCard;
    schedule.setConfig({
      type: "custom:yeelight-dashboard-routines-card",
      subtype: "schedule",
      entities: ["scene.movie", "schedule.wake"]
    });
    schedule.hass = hass(states);
    document.body.append(schedule);
    await schedule.updateComplete;
    expect(schedule.shadowRoot.textContent).toContain("计划操作");
    expect(schedule.shadowRoot.textContent).toContain("Wake Schedule");
    expect(schedule.shadowRoot.querySelector(".routine-hero-action")?.className).toContain("routine-disabled");

    const illuminance = document.createElement("yeelight-dashboard-environment-card") as TestDashboardCard;
    illuminance.setConfig({ type: "custom:yeelight-dashboard-environment-card", subtype: "illuminance", entities: ["weather.home", "sensor.lux", "sensor.temperature"] });
    illuminance.hass = hass(states);
    document.body.append(illuminance);
    await illuminance.updateComplete;
    expect(illuminance.shadowRoot.textContent).toContain("照度重点");
    expect(illuminance.shadowRoot.textContent).toContain("Living Illuminance");
    expect(illuminance.shadowRoot.textContent).not.toContain("Temperature");

    const healthUpdates = document.createElement("yeelight-dashboard-health-card") as TestDashboardCard;
    healthUpdates.setConfig({ type: "custom:yeelight-dashboard-health-card", subtype: "updates", entities: ["update.gateway", "event.doorbell", "sensor.history"] });
    healthUpdates.hass = hass(states);
    document.body.append(healthUpdates);
    await healthUpdates.updateComplete;
    expect(healthUpdates.shadowRoot.textContent).toContain("更新");
    expect(healthUpdates.shadowRoot.textContent).toContain("Gateway Update");
    expect(healthUpdates.shadowRoot.textContent).not.toContain("Doorbell Event");
    expect(healthUpdates.shadowRoot.querySelector(".health-hero")).not.toBeNull();
    expect(healthUpdates.shadowRoot.querySelector(".health-group")).not.toBeNull();
  });

  it("renders migrated media, camera, security and presence card families", async () => {
    const states = {
      "media_player.living": entity("media_player.living", "playing", { friendly_name: "Living Speaker", media_title: "Morning Radio" }),
      "remote.tv": entity("remote.tv", "on", { friendly_name: "TV Remote" }),
      "camera.door": entity("camera.door", "streaming", { friendly_name: "Door Camera" }),
      "camera.yard": entity("camera.yard", "idle", { friendly_name: "Yard Camera" }),
      "alarm_control_panel.home": entity("alarm_control_panel.home", "armed_home", { friendly_name: "Home Alarm" }),
      "lock.front": entity("lock.front", "locked", { friendly_name: "Front Door" }),
      "lock.back": entity("lock.back", "unlocked", { friendly_name: "Back Door" }),
      "lock.garage": entity("lock.garage", "unlocked", { friendly_name: "Garage Door" }),
      "person.alice": entity("person.alice", "home", { friendly_name: "Alice" }),
      "binary_sensor.motion": entity("binary_sensor.motion", "on", { friendly_name: "Hall Motion", device_class: "motion" })
    };

    const media = document.createElement("yeelight-dashboard-media-card") as TestDashboardCard;
    media.setConfig({ type: "custom:yeelight-dashboard-media-card", subtype: "broadcast", entities: ["media_player.living", "remote.tv"] });
    media.hass = hass(states);
    document.body.append(media);
    await media.updateComplete;
    expect(media.shadowRoot.textContent).toContain("影音");
    expect(media.shadowRoot.textContent).toContain("全屋广播");
    expect(media.shadowRoot.textContent).toContain("Morning Radio");
    expect(media.shadowRoot.querySelector(".media-feature")).not.toBeNull();
    // 卡内读数只留「播放中」：播放器 / 遥控器总数已经在头部指标里，不再报第二遍（而且原来按截断后的列表数数）。
    expect(media.shadowRoot.querySelectorAll(".media-context span")).toHaveLength(1);
    expect(media.shadowRoot.querySelector(".media-context span")?.textContent).toContain("播放中");

    const camera = document.createElement("yeelight-dashboard-camera-card") as TestDashboardCard;
    camera.setConfig({ type: "custom:yeelight-dashboard-camera-card", entities: ["camera.door", "camera.yard"] });
    camera.hass = hass(states);
    document.body.append(camera);
    await camera.updateComplete;
    expect(camera.shadowRoot.textContent).toContain("摄像头");
    expect(camera.shadowRoot.querySelector(".camera-feature")).not.toBeNull();
    expect(camera.shadowRoot.querySelector<HTMLImageElement>(".camera-preview img")?.getAttribute("src")).toBe("/api/camera_proxy/camera.door");

    const wall = document.createElement("yeelight-dashboard-camera-wall-card") as TestDashboardCard;
    wall.setConfig({ type: "custom:yeelight-dashboard-camera-wall-card", entities: ["camera.door", "camera.yard"] });
    wall.hass = hass(states);
    document.body.append(wall);
    await wall.updateComplete;
    expect(wall.shadowRoot.textContent).toContain("摄像头墙");
    expect(wall.shadowRoot.querySelectorAll(".camera-thumb")).toHaveLength(2);
    expect(wall.shadowRoot.querySelectorAll(".camera-thumb-frame img")).toHaveLength(2);

    let security = document.createElement("yeelight-dashboard-security-card") as TestDashboardCard;
    security.setConfig({ type: "custom:yeelight-dashboard-security-card", subtype: "lock", entities: ["alarm_control_panel.home", "lock.front", "lock.back", "lock.garage"] });
    security.hass = hass(states);
    document.body.append(security);
    await security.updateComplete;
    expect(security.shadowRoot.textContent).toContain("安防");
    expect(security.shadowRoot.textContent).toContain("Front Door");
    // 重点块给最需要留意的那台（未锁的 Back Door）并带警示色；已锁的 Front Door 是普通行。
    // 报警 / 门锁 / 传感器的小计已经在头部指标里，正文不再铺一排同样的数字。
    expect(security.shadowRoot.querySelector(".security-feature")?.className).toContain("warn");
    expect(security.shadowRoot.querySelector(".security-feature strong")?.textContent).toBe("Back Door");
    expect(security.shadowRoot.querySelector(".security-groups")).toBeNull();
    security.remove();

    const energy = document.createElement("yeelight-dashboard-energy-card") as TestDashboardCard;
    energy.setConfig({
      type: "custom:yeelight-dashboard-energy-card",
      entities: ["sensor.co", "sensor.total_energy", "sensor.plug_power"]
    });
    energy.hass = hass({
      ...states,
      "sensor.co": entity("sensor.co", "54", { friendly_name: "Carbon monoxide", device_class: "carbon_monoxide", unit_of_measurement: "ppm" }),
      "sensor.total_energy": entity("sensor.total_energy", "519", { friendly_name: "Total energy", device_class: "energy", unit_of_measurement: "kWh" }),
      "sensor.plug_power": entity("sensor.plug_power", "100", { friendly_name: "Power consumption", device_class: "power", unit_of_measurement: "W" })
    });
    document.body.append(energy);
    await energy.updateComplete;
    // 能源汇总的头条给真正的用电读数，不再把混进卡里的一氧化碳传感器顶在最上面；其余读数保持原顺序。
    expect(energy.shadowRoot.querySelector(".energy-feature strong")?.textContent).toBe("Total energy");
    expect([...energy.shadowRoot.querySelectorAll(".ops-reading span")].map((node) => node.textContent)).toEqual(["Carbon monoxide", "Power consumption"]);
    expect([...energy.shadowRoot.querySelectorAll(".ops-reading strong")].map((node) => node.textContent)).toEqual(["54ppm", "100W"]);
    energy.remove();

    security = document.createElement("yeelight-dashboard-security-card") as TestDashboardCard;
    security.setConfig({ type: "custom:yeelight-dashboard-security-card", subtype: "lock", entities: ["alarm_control_panel.home", "lock.front", "lock.back", "lock.garage"] });
    security.hass = hass(states);
    document.body.append(security);
    await security.updateComplete;
    // 另一扇未锁的门排在已锁的前面，同样带警示色。
    const [garageRow, frontRow] = Array.from(security.shadowRoot.querySelectorAll(".entity-row"));
    expect(garageRow.className).toContain("attention warn");
    expect(garageRow.querySelector(".tile-state")?.textContent).toBe("未锁定");
    expect(frontRow.className).not.toContain("attention");
    expect(frontRow.querySelector(".tile-state")?.textContent).toBe("已锁定");

    const presence = document.createElement("yeelight-dashboard-presence-card") as TestDashboardCard;
    presence.setConfig({ type: "custom:yeelight-dashboard-presence-card", entities: ["person.alice", "binary_sensor.motion"] });
    presence.hass = hass(states);
    document.body.append(presence);
    await presence.updateComplete;
    expect(presence.shadowRoot.textContent).toContain("人员");
    expect(presence.shadowRoot.textContent).toContain("Alice");
    expect(presence.shadowRoot.querySelector(".presence-person")).not.toBeNull();
    expect(presence.shadowRoot.querySelectorAll(".presence-summary span")).toHaveLength(3);
  });

  it("renders migrated climate, air and water card families with safe actions", async () => {
    const calls: Array<{ domain: string; service: string; data?: Record<string, unknown> }> = [];
    const states = {
      "climate.living": entity("climate.living", "cool", { friendly_name: "Living AC", current_temperature: 25, temperature: 24, temperature_unit: "°C" }),
      // 不带 temperature_unit 的温控器：单位要从 hass.config.unit_system 兜底。
      "climate.bare": entity("climate.bare", "heat", { friendly_name: "Bare Thermostat", current_temperature: 21.5, temperature: 22 }),
      "weather.outside": entity("weather.outside", "sunny", { friendly_name: "Outside Weather", temperature: -5 }),
      "sensor.humidity": entity("sensor.humidity", "48", { friendly_name: "Humidity", device_class: "humidity", unit_of_measurement: "%" }),
      "fan.ceiling": entity("fan.ceiling", "on", { friendly_name: "Ceiling Fan" }),
      "humidifier.room": entity("humidifier.room", "off", { friendly_name: "Humidifier" }),
      "sensor.air_quality": entity("sensor.air_quality", "22", { friendly_name: "Air PM25", device_class: "pm25" }),
      "sensor.water_filter": entity("sensor.water_filter", "83", { friendly_name: "Water Filter", unit_of_measurement: "%" }),
      "binary_sensor.water_leak": entity("binary_sensor.water_leak", "off", { friendly_name: "Water Leak", device_class: "moisture" })
    };

    const climate = document.createElement("yeelight-dashboard-climate-card") as TestDashboardCard;
    climate.setConfig({ type: "custom:yeelight-dashboard-climate-card", entities: ["climate.living", "climate.bare", "weather.outside", "sensor.humidity"] });
    // HA 的温度单位挂在 hass.config.unit_system 上：温控器自己没带 temperature_unit 时拿它兜底。
    climate.hass = { ...hass(states), config: { unit_system: { temperature: "°C" } } };
    document.body.append(climate);
    await climate.updateComplete;
    expect(climate.shadowRoot.textContent).toContain("温控");
    expect(climate.shadowRoot.textContent).toContain("Living AC");
    expect(climate.shadowRoot.textContent).toContain("目标 24°C");
    expect(climate.shadowRoot.querySelector(".climate-feature")).not.toBeNull();
    // 读数单位统一：不带单位属性的温控器也写成「21.5°C」「目标 22°C」，不会一行有单位一行没有。
    const bare = climate.shadowRoot.querySelector(".comfort-reading.domain-climate") ?? [...climate.shadowRoot.querySelectorAll(".comfort-reading")].find((node) => node.textContent?.includes("Bare Thermostat"));
    expect(bare?.querySelector("strong")?.textContent).toBe("21.5°C");
    // 室外天气不是温控设备：家里有温控器时不再混进温控列表。
    expect(climate.shadowRoot.textContent).not.toContain("Outside Weather");

    const air = document.createElement("yeelight-dashboard-air-card") as TestDashboardCard;
    air.setConfig({ type: "custom:yeelight-dashboard-air-card", subtype: "fan", entities: ["fan.ceiling", "humidifier.room", "sensor.air_quality"] });
    air.hass = hass(states, {}, calls);
    document.body.append(air);
    await air.updateComplete;
    expect(air.shadowRoot.textContent).toContain("空气");
    expect(air.shadowRoot.textContent).toContain("Ceiling Fan");
    expect(air.shadowRoot.querySelector(".comfort-action")).not.toBeNull();
    // 风扇没有读数时状态词只出现一次（原来圆标里写「开启」/「关闭」，第二行又原样再写一遍）。
    expect(air.shadowRoot.querySelector(".air-feature")?.textContent?.match(/开启/g)).toHaveLength(1);
    air.shadowRoot.querySelector<HTMLButtonElement>(".comfort-action")!.click();
    expect(calls).toEqual([{ domain: "fan", service: "turn_off", data: { entity_id: "fan.ceiling" } }]);
    states["fan.ceiling"].state = "off";
    air.hass = hass(states, {}, calls);
    await air.updateComplete;
    expect(air.shadowRoot.querySelector(".air-feature")?.textContent?.match(/关闭/g)).toHaveLength(1);

    const humidifier = document.createElement("yeelight-dashboard-air-card") as TestDashboardCard;
    humidifier.setConfig({ type: "custom:yeelight-dashboard-air-card", subtype: "humidifier", entities: ["humidifier.room", "sensor.humidity"] });
    humidifier.hass = hass(states);
    document.body.append(humidifier);
    await humidifier.updateComplete;
    expect(humidifier.shadowRoot.textContent).toContain("湿度重点");
    expect(humidifier.shadowRoot.querySelector(".comfort-action")).toBeNull();

    const water = document.createElement("yeelight-dashboard-water-card") as TestDashboardCard;
    water.setConfig({ type: "custom:yeelight-dashboard-water-card", entities: ["sensor.water_filter", "binary_sensor.water_leak"] });
    water.hass = hass(states);
    document.body.append(water);
    await water.updateComplete;
    expect(water.shadowRoot.textContent).toContain("净水");
    expect(water.shadowRoot.textContent).toContain("Water Filter");
    expect(water.shadowRoot.querySelector(".water-feature")).not.toBeNull();
  });

  it("renders migrated power, energy and infrastructure card families", async () => {
    const calls: Array<{ domain: string; service: string; data?: Record<string, unknown> }> = [];
    const states = {
      "switch.wall_plug": entity("switch.wall_plug", "on", { friendly_name: "Wall Plug" }),
      "sensor.plug_power": entity("sensor.plug_power", "42", { friendly_name: "Plug Power", device_class: "power", unit_of_measurement: "W" }),
      "sensor.plug_voltage": entity("sensor.plug_voltage", "220", { friendly_name: "Plug Voltage", device_class: "voltage", unit_of_measurement: "V" }),
      "sensor.home_energy": entity("sensor.home_energy", "12.5", { friendly_name: "Home Energy", device_class: "energy", unit_of_measurement: "kWh" }),
      "sensor.solar_power": entity("sensor.solar_power", "1.8", { friendly_name: "Solar Power", device_class: "power", unit_of_measurement: "kW" }),
      "sensor.server_cpu": entity("sensor.server_cpu", "32", { friendly_name: "Server CPU", unit_of_measurement: "%" }),
      "binary_sensor.router_wan": entity("binary_sensor.router_wan", "on", { friendly_name: "Router WAN" })
    };

    const power = document.createElement("yeelight-dashboard-power-card") as TestDashboardCard;
    power.setConfig({ type: "custom:yeelight-dashboard-power-card", subtype: "socket", entities: ["switch.wall_plug", "sensor.plug_power", "sensor.plug_voltage"] });
    power.hass = hass(states, {}, calls);
    document.body.append(power);
    await power.updateComplete;
    expect(power.shadowRoot.textContent).toContain("插座与用电");
    expect(power.shadowRoot.textContent).toContain("Wall Plug");
    expect(power.shadowRoot.textContent).toContain("实时功率");
    expect(power.shadowRoot.querySelectorAll(".ops-insights span, .ops-insight-link")).toHaveLength(2);
    const opened: string[] = [];
    power.addEventListener("hass-more-info", (event) => opened.push((event as CustomEvent<{ entityId: string }>).detail.entityId));
    power.shadowRoot.querySelector<HTMLButtonElement>(".ops-insight-link")!.click();
    expect(opened).toEqual(["sensor.plug_power"]);
    power.shadowRoot.querySelector<HTMLButtonElement>(".ops-action")!.click();
    expect(calls).toEqual([{ domain: "switch", service: "turn_off", data: { entity_id: "switch.wall_plug" } }]);

    const energy = document.createElement("yeelight-dashboard-energy-card") as TestDashboardCard;
    energy.setConfig({ type: "custom:yeelight-dashboard-energy-card", subtype: "insights", entities: ["sensor.home_energy", "sensor.plug_power", "sensor.solar_power"] });
    energy.hass = hass(states);
    document.body.append(energy);
    await energy.updateComplete;
    expect(energy.shadowRoot.textContent).toContain("能源");
    expect(energy.shadowRoot.textContent).toContain("Home Energy");
    expect(energy.shadowRoot.querySelector(".energy-feature")).not.toBeNull();
    expect(energy.shadowRoot.textContent).toContain("累计电量");
    expect(energy.shadowRoot.querySelectorAll(".energy-insights span, .energy-insights .ops-insight-link")).toHaveLength(2);

    const infrastructure = document.createElement("yeelight-dashboard-infrastructure-card") as TestDashboardCard;
    infrastructure.setConfig({ type: "custom:yeelight-dashboard-infrastructure-card", subtype: "server", entities: ["sensor.server_cpu", "binary_sensor.router_wan"] });
    infrastructure.hass = hass(states);
    document.body.append(infrastructure);
    await infrastructure.updateComplete;
    expect(infrastructure.shadowRoot.textContent).toContain("主机与网络");
    expect(infrastructure.shadowRoot.textContent).toContain("Server CPU");
    expect(infrastructure.shadowRoot.textContent).toContain("在线");
    expect(infrastructure.shadowRoot.textContent).not.toContain("online");
    expect(infrastructure.shadowRoot.querySelector(".infrastructure-feature")).not.toBeNull();
    expect(infrastructure.shadowRoot.querySelectorAll(".infrastructure-insights span, .infrastructure-insights .ops-insight-link")).toHaveLength(3);
  });

  it("renders migrated panel actions, image and note card families", async () => {
    const calls: Array<{ domain: string; service: string; data?: Record<string, unknown> }> = [];
    const states = {
      "scene.movie": entity("scene.movie", "off", { friendly_name: "Movie Scene" }),
      "button.doorbell": entity("button.doorbell", "off", { friendly_name: "Doorbell" }),
      "camera.door": entity("camera.door", "streaming", { friendly_name: "Door Camera" }),
      "sensor.status": entity("sensor.status", "ok", { friendly_name: "Status Note" })
    };

    const panelActions = document.createElement("yeelight-dashboard-panel-actions-card") as TestDashboardCard;
    panelActions.setConfig({ type: "custom:yeelight-dashboard-panel-actions-card", content: "回家动作\n适合入户后一键执行", entities: ["scene.movie", "button.doorbell"] });
    panelActions.hass = hass(states, {}, calls);
    document.body.append(panelActions);
    await panelActions.updateComplete;
    expect(panelActions.shadowRoot.textContent).toContain("快捷场景");
    expect(panelActions.shadowRoot.textContent).toContain("操作说明");
    expect(panelActions.shadowRoot.textContent).toContain("回家动作");
    expect(panelActions.shadowRoot.textContent).toContain("适合入户后一键执行");
    expect(panelActions.shadowRoot.querySelector(".panel-action-feature")).not.toBeNull();
    expect(panelActions.shadowRoot.querySelector(".panel-action-feature")?.className).toContain("domain-scene");
    expect(panelActions.shadowRoot.querySelector(".panel-action")?.className).toContain("domain-button");
    expect(panelActions.shadowRoot.querySelector(".panel-action-note")).not.toBeNull();
    expect(panelActions.shadowRoot.querySelectorAll(".panel-action")).toHaveLength(1);
    expect(panelActions.shadowRoot.querySelectorAll(".panel-action-chips span, .panel-action-chip-link")).toHaveLength(2);
    const actionDetails: string[] = [];
    panelActions.addEventListener("hass-more-info", (event) => actionDetails.push((event as CustomEvent<{ entityId: string }>).detail.entityId));
    panelActions.shadowRoot.querySelector<HTMLButtonElement>(".panel-action-chip-link")!.click();
    panelActions.shadowRoot.querySelector<HTMLButtonElement>(".panel-action-feature .panel-action-main")!.click();
    panelActions.shadowRoot.querySelector<HTMLButtonElement>(".panel-action .panel-action-main")!.click();
    expect(actionDetails).toEqual(["scene.movie", "scene.movie", "button.doorbell"]);
    panelActions.shadowRoot.querySelector<HTMLButtonElement>(".panel-action-feature .panel-action-run")!.click();
    expect(calls).toEqual([{ domain: "scene", service: "turn_on", data: { entity_id: "scene.movie" } }]);

    const panelActionsDraft = document.createElement("yeelight-dashboard-panel-actions-card") as TestDashboardCard;
    panelActionsDraft.setConfig({ type: "custom:yeelight-dashboard-panel-actions-card", content: "睡前快捷\n选择实体后即可执行" });
    panelActionsDraft.hass = hass(states);
    document.body.append(panelActionsDraft);
    await panelActionsDraft.updateComplete;
    expect(panelActionsDraft.shadowRoot.textContent).toContain("睡前快捷");
    expect(panelActionsDraft.shadowRoot.textContent).toContain("还没有可一键执行的快捷操作。");
    expect(panelActionsDraft.shadowRoot.querySelector(".panel-action-note")).not.toBeNull();

    const imageCard = document.createElement("yeelight-dashboard-image-card") as TestDashboardCard;
    imageCard.setConfig({
      type: "custom:yeelight-dashboard-image-card",
      subtype: "carousel",
      image_url: "/local/cover.jpg",
      image_urls: ["/local/second.jpg | 晚安模式"],
      content: "客厅相册\n今日精选",
      entities: ["camera.door"],
      url: "/lovelace/cameras"
    });
    imageCard.hass = hass(states);
    document.body.append(imageCard);
    await imageCard.updateComplete;
    expect(imageCard.shadowRoot.textContent).toContain("图片");
    expect(imageCard.shadowRoot.textContent).toContain("轮播 · 1/3");
    expect(imageCard.shadowRoot.textContent).toContain("客厅相册");
    expect(imageCard.shadowRoot.textContent).toContain("今日精选");
    expect(imageCard.shadowRoot.textContent).toContain("晚安模式");
    expect(imageCard.shadowRoot.querySelector(".image-feature")).not.toBeNull();
    expect(imageCard.shadowRoot.querySelectorAll(".image-thumb")).toHaveLength(2);
    expect(imageCard.shadowRoot.querySelectorAll(".image-dots span")).toHaveLength(3);

    const note = document.createElement("yeelight-dashboard-note-card") as TestDashboardCard;
    note.setConfig({ type: "custom:yeelight-dashboard-note-card", content: "回家模式\n- 检查门锁\n- [x] 打开玄关灯\n[ ] 关闭窗帘", entities: ["sensor.status"] });
    note.hass = hass(states);
    document.body.append(note);
    await note.updateComplete;
    expect(note.shadowRoot.textContent).toContain("便签");
    expect(note.shadowRoot.textContent).toContain("回家模式");
    expect(note.shadowRoot.textContent).toContain("检查门锁");
    expect(note.shadowRoot.textContent).toContain("打开玄关灯");
    expect(note.shadowRoot.textContent).toContain("关闭窗帘");
    expect(note.shadowRoot.textContent).toContain("已完成 1/2");
    expect(note.shadowRoot.textContent).toContain("Status Note");
    expect(note.shadowRoot.querySelector(".note-content")).not.toBeNull();
    expect(note.shadowRoot.querySelectorAll(".note-lines p")).toHaveLength(3);
    expect(note.shadowRoot.querySelectorAll(".note-lines p")[1]?.className).toBe("done");
    expect(note.shadowRoot.querySelector(".note-summary")).not.toBeNull();
    const noteIcons = note.shadowRoot.querySelectorAll(".note-lines ha-icon");
    expect((noteIcons[0] as HTMLElement & { icon?: string })?.icon).toBe("mdi:circle-small");
    expect((noteIcons[1] as HTMLElement & { icon?: string })?.icon).toBe("mdi:check-circle");
    expect((noteIcons[2] as HTMLElement & { icon?: string })?.icon).toBe("mdi:checkbox-blank-circle-outline");
  });
});
