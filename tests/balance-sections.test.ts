import { describe, expect, it } from "vitest";

import { YeelightDashboardStrategy } from "../src/features/dashboard/strategy";
import {
  BALANCED_COLUMNS,
  balanceSections,
  consolidateCards,
  estimateCardHeight,
  estimateColumnHeight
} from "../src/features/dashboard/views/balance-sections";
import type { LovelaceCardConfig, LovelaceSectionConfig } from "../src/types";
import { entity, hass } from "./fixtures";

type Options = Parameters<typeof YeelightDashboardStrategy.generate>[0];

const OPTIONS = {
  profile: "advanced",
  scope: "all_area_devices",
  views: { overview: true, environment: true, media: true, health: true }
} as Options;

function custom(kind: string, entity?: string, extra: Partial<LovelaceCardConfig> = {}): LovelaceCardConfig {
  return { type: `custom:yeelight-dashboard-${kind}-card`, ...(entity ? { entities: [entity] } : {}), ...extra };
}

function native(type: string, entity: string): LovelaceCardConfig {
  return { type, entity, tap_action: { action: "more-info" } };
}

function columnsOf(sections: LovelaceSectionConfig[]): number[] {
  return sections.map((section) => estimateColumnHeight(section.cards || [], true));
}

/** 验收口径：三列里最高与最矮的高度差不超过约 1.5 倍。 */
function expectBalanced(sections: LovelaceSectionConfig[]): void {
  const heights = columnsOf(sections).filter((height) => height > 0);
  expect(heights).toHaveLength(BALANCED_COLUMNS);
  expect(Math.max(...heights) / Math.min(...heights)).toBeLessThanOrEqual(1.5);
}

/** 一套够铺满几个页面的实体：天气 / 温控 / 空气 / 插座 / 能耗 / 媒体 / 摄像头 / 人员 / 安防。 */
function richHass() {
  const ids = [
    "weather.home",
    "climate.living",
    "fan.ceiling",
    "humidifier.bedroom",
    "sensor.water_filter",
    "switch.wall_plug",
    "sensor.plug_power",
    "sensor.home_energy",
    "sensor.server_cpu",
    "calendar.family",
    "todo.shopping",
    "person.dong",
    "device_tracker.phone",
    "binary_sensor.front_door",
    "sensor.temperature",
    "media_player.tv",
    "media_player.speaker",
    "camera.door",
    "light.ceiling",
    "scene.movie"
  ];
  const states = Object.fromEntries(
    ids.map((id) => [
      id,
      entity(id, id === "sensor.temperature" ? "24" : id === "scene.movie" || id === "calendar.family" ? "on" : "idle", id === "sensor.temperature" ? { state_class: "measurement" } : {})
    ])
  );
  return hass(states, {
    areas: [{ area_id: "living", name: "客厅" }],
    entities: ids.map((entity_id) => ({ entity_id, platform: "demo" }))
  });
}

describe("balanced sections", () => {
  it("keeps the three columns of every card page within 1.5× of each other", async () => {
    const ha = richHass();
    const dashboard = await YeelightDashboardStrategy.generate(OPTIONS, ha);
    const sectionsCache: Record<string, LovelaceSectionConfig[]> = {};
    for (const view of dashboard.views) {
      // 设备页按房间分 section（每个房间一段），刻意不重排。
      if (!view.sections || view.path === "areas") continue;
      sectionsCache[view.path!] = view.sections;
      expect(view.max_columns).toBe(BALANCED_COLUMNS);
      const cards = view.sections.flatMap((section) => section.cards || []);
      // 卡少的页面（不足 6 张）谈倍数没有意义：每张卡都占一列就是最匀的。
      if (cards.length >= 6) expectBalanced(view.sections);
      const titles = view.sections.map((section) => section.title).filter(Boolean);
      expect(new Set(titles).size).toBe(titles.length);
    }
    // 总览、环境、媒体、健康四页都铺出了三列（只有一两张卡的页面有几张占几列）。
    for (const path of ["overview", "environment", "media", "health"]) {
      expect(sectionsCache[path]).toHaveLength(BALANCED_COLUMNS);
    }
    expect(sectionsCache.overview[0].cards?.[0].type).toBe("custom:yeelight-dashboard-onboarding-card");
  });

  it("splits a top-heavy section so the page is never laid out in two capped columns", () => {
    // 两个 section 时 HA 把列宽封顶在 500px 居中，卡片左缘会跳：拆成三列后才会铺满。
    const sections: LovelaceSectionConfig[] = [
      { title: "家庭", cards: [custom("hero"), custom("rooms", "light.ceiling"), custom("notice", "sensor.temperature")] },
      { title: "常用控制", cards: [custom("light", "light.ceiling"), custom("routines", "scene.movie"), custom("security", "binary_sensor.front_door")] }
    ];
    const balanced = balanceSections(sections);
    expect(balanced).toHaveLength(3);
    expect(balanced[0].title).toBe("家庭");
    expectBalanced(balanced);
  });

  it("flattens a very uneven layout into three columns of comparable height", () => {
    const sections: LovelaceSectionConfig[] = [
      { title: "总览", cards: [custom("hero")] },
      { title: "灯光", cards: Array.from({ length: 4 }, (_, index) => custom("light", `light.${index}`)) },
      { title: "提醒", cards: [custom("notice", "sensor.temperature")] }
    ];
    const balanced = balanceSections(sections);
    expectBalanced(balanced);
    // 卡一张不少（哪张卡落在哪一列由高度决定，先后只保证在同一列里）。
    expect(balanced.flatMap((section) => section.cards || []).length).toBe(6);
  });

  it("does not repeat a title on two columns", () => {
    const sections: LovelaceSectionConfig[] = [{ title: "环境", cards: Array.from({ length: 7 }, (_, index) => custom("environment", `sensor.${index}`)) }];
    const balanced = balanceSections(sections);
    expect(balanced[0].title).toBe("环境");
    expect(balanced.slice(1).map((section) => section.title)).toEqual([undefined, undefined]);
  });

  it("does not print a column title that is just the title of the column's first card", () => {
    const sections: LovelaceSectionConfig[] = [
      { title: "环境", cards: [{ ...custom("environment", "weather.home"), title: "环境" }, custom("environment", "sensor.0"), custom("environment", "sensor.1")] }
    ];
    const balanced = balanceSections(sections);
    // 环境页：列标题「环境」压在「环境」卡上，同一句话就连着出现两遍。这个标题算用过，别的列也不会反过来拿它当标题。
    expect(balanced.map((section) => section.title)).toEqual([undefined, undefined, undefined]);
    // 列标题和第一张卡的标题不是同一句时照常保留。
    const mixed: LovelaceSectionConfig[] = [{ title: "设备与房间", cards: [{ ...custom("devices", "light.a"), title: "设备" }] }];
    expect(balanceSections(mixed)[0].title).toBe("设备与房间");
  });

  it("shows an entity only once per view and keeps at most two of each native card type", () => {
    const cards = [
      custom("media", "media_player.tv"),
      native("tile", "media_player.tv"),
      native("tile", "light.ceiling"),
      native("tile", "light.desk"),
      native("tile", "light.bed"),
      native("thermostat", "climate.living"),
      native("media-control", "media_player.tv"),
      native("media-control", "media_player.speaker"),
      native("media-control", "media_player.kitchen")
    ];
    const consolidated = consolidateCards(cards);
    // 已经在媒体卡里的实体不再出 tile / media-control；每种「再铺一遍」的原生卡最多两张；
    // 带行内控件的原生卡（温控器）不受影响。
    expect(consolidated).toEqual([cards[0], cards[2], cards[3], cards[5], cards[7], cards[8]]);
  });

  it("keeps at most two cards of the same custom type and only the first one reports metrics", () => {
    const cards = [
      custom("media", "media_player.tv", { view_layout: { key: "media.hub" } }),
      custom("media", "media_player.speaker", { view_layout: { key: "media.players" } }),
      custom("media", "media_player.kitchen", { view_layout: { key: "media.voice" } }),
      custom("camera", "camera.door", { metrics: ["metric.online"] })
    ];
    const consolidated = consolidateCards(cards);
    expect(consolidated.map((card) => card.view_layout)).toEqual([{ key: "media.hub" }, { key: "media.players" }, undefined]);
    expect(consolidated[0].metrics).toBeUndefined();
    expect(consolidated[1].metrics).toEqual([]);
    // 手写过白名单的卡不改。
    expect(consolidated[2].metrics).toEqual(["metric.online"]);
  });

  it("reports the camera count once across the three camera presentations", () => {
    // 媒体页的图片轮播、摄像头、摄像头墙铺的是同一批摄像头：「3 摄像头」只报一次。
    const consolidated = consolidateCards([custom("image", "camera.door"), custom("camera", "camera.door"), custom("camera-wall", "camera.door")]);
    expect(consolidated.map((card) => card.metrics)).toEqual([undefined, [], []]);
  });

  it("drops a same-type card whose entities were all listed by an earlier card of that type", () => {
    const cards = [
      custom("power", undefined, { entities: ["switch.ac", "sensor.power", "sensor.energy"] }),
      // 「用电」= 上面那批里的传感器子集：同样的读数不再铺第二遍。
      custom("power", undefined, { entities: ["sensor.power", "sensor.energy"] }),
      // 有一半是新实体的卡照常保留。
      custom("power", undefined, { entities: ["sensor.energy", "sensor.voltage"] }),
      // 别的类型带着同一批实体不算覆盖（讲的是另一件事）。
      custom("environment", "sensor.energy"),
      // 向导、便签这类没有实体的卡不受影响。
      custom("note")
    ];
    const consolidated = consolidateCards(cards);
    expect(consolidated.map((card) => (card.entities as string[] | undefined || []).join("|"))).toEqual(["switch.ac|sensor.power|sensor.energy", "sensor.energy|sensor.voltage", "sensor.energy", ""]);
  });

  it("estimates half-width native cards as one shared row and list cards by entity count", () => {
    // 6 列的温控 + 两张 3 列的仪表正好排满一行，按行取最高；下一张温控另起一行。
    const packed = [
      { type: "thermostat", entity: "climate.a", grid_options: { columns: 6 } },
      { type: "gauge", entity: "sensor.a", grid_options: { columns: 3 } },
      { type: "gauge", entity: "sensor.b", grid_options: { columns: 3 } },
      { type: "thermostat", entity: "climate.b", grid_options: { columns: 6 } }
    ];
    expect(estimateColumnHeight(packed)).toBe(184 * 2 + 12 * 2);
    expect(estimateColumnHeight(packed, true)).toBe(184 * 2 + 12 * 3 + 26);
    // 列表卡按实体条数加高，到上限不再长。
    expect(estimateCardHeight(custom("media", undefined, { entities: ["a", "b", "c"] }))).toBe(300 + 62 * 3);
    expect(estimateCardHeight(custom("media", undefined, { entities: Array.from({ length: 20 }, (_, index) => `media_player.${index}`) }))).toBe(300 + 62 * 6);
  });

  it("shows an entity in only one native card per generated view", async () => {
    const dashboard = await YeelightDashboardStrategy.generate(OPTIONS, richHass());
    for (const view of dashboard.views) {
      if (view.path === "areas") continue;
      const cards = (view.sections || []).flatMap((section) => section.cards || []);
      const entities = cards.flatMap((card) => (Array.isArray(card.entities) ? card.entities : card.entity ? [card.entity] : []));
      // 「把实体状态再铺一遍」的原生卡（tile / media-control / picture-entity）一个实体一张。
      const repeated = cards.filter((card) => ["tile", "media-control", "picture-entity"].includes(String(card.type))).map((card) => card.entity);
      expect(repeated.filter((entity, index) => repeated.indexOf(entity) !== index)).toEqual([]);
      expect(repeated.filter((entity) => entities.indexOf(entity) !== entities.lastIndexOf(entity))).toEqual([]);
    }
  });
});
