/**
 * 实体候选与推荐分层的单测。
 *
 * 这一层以前没有测试，但它是"户型图上能绑什么"的总闸：
 * 白名单写错一行，用户就绑不上自己想绑的东西，而且不会有任何报错。
 */
import { describe, expect, it } from "vitest";

import {
  collectEntityOptions,
  entityDomainOptions,
  rankEntityOptions,
  type EntityOption
} from "../src/features/floorplan/editor/fixture-group";
import { DOMAIN_BY_KIND, kindGroupOf } from "../src/domain/floorplan/entity-kinds";

const state = (name: string) => ({ attributes: { friendly_name: name } });

const hass = {
  states: {
    "light.living": state("客厅吊灯"),
    "light.bedroom": state("卧室灯"),
    "weather.home": state("家庭天气"),
    "sensor.sunrise": state("日出时间"),
    "calendar.family": state("家庭日历"),
    "camera.door": state("门口摄像头"),
    "binary_sensor.motion": state("客厅人体传感器"),
    "switch.hidden": state("被隐藏的开关"),
    "switch.disabled": state("被禁用的开关")
  }
};

const registry = {
  devices: [
    { id: "dev-yeelight", area_id: "living", manufacturer: "Yeelight", model: "YLXD", name: "吊灯" },
    { id: "dev-other", area_id: "bedroom", manufacturer: "Other", model: "X", name: "灯" }
  ],
  entities: [
    { entity_id: "light.living", device_id: "dev-yeelight", platform: "yeelight_pro" },
    { entity_id: "light.bedroom", device_id: "dev-other", platform: "demo" },
    { entity_id: "weather.home", platform: "met" },
    { entity_id: "sensor.sunrise", platform: "sun" },
    { entity_id: "calendar.family", platform: "local_calendar" },
    { entity_id: "camera.door", device_id: "dev-other", platform: "generic" },
    { entity_id: "binary_sensor.motion", device_id: "dev-yeelight", platform: "yeelight_pro" },
    { entity_id: "switch.hidden", device_id: "dev-other", hidden_by: "user" },
    { entity_id: "switch.disabled", device_id: "dev-other", disabled_by: "integration" }
  ]
};

describe("collectEntityOptions", () => {
  it("keeps every domain: 天气 / 日历 / 摄像头都能绑", () => {
    const ids = collectEntityOptions(hass, registry).map((option) => option.entityId);
    expect(ids).toContain("weather.home");
    expect(ids).toContain("calendar.family");
    expect(ids).toContain("camera.door");
  });

  it("skips entities disabled or hidden in the registry", () => {
    const ids = collectEntityOptions(hass, registry).map((option) => option.entityId);
    expect(ids).not.toContain("switch.hidden");
    expect(ids).not.toContain("switch.disabled");
  });

  it("marks HA built-in sensors as system without dropping them", () => {
    const options = collectEntityOptions(hass, registry);
    expect(options.find((option) => option.entityId === "sensor.sunrise")?.system).toBe(true);
    expect(options.find((option) => option.entityId === "weather.home")?.system).toBe(false);
  });

  it("resolves area through the device and flags Yeelight devices", () => {
    const options = collectEntityOptions(hass, registry);
    const living = options.find((option) => option.entityId === "light.living");
    expect(living?.areaId).toBe("living");
    expect(living?.yeelight).toBe(true);
    expect(options.find((option) => option.entityId === "light.bedroom")?.yeelight).toBe(false);
  });

  it("records which fixture already took an entity", () => {
    const options = collectEntityOptions(hass, registry, new Map([["light.bedroom", "furniture-7"]]));
    expect(options.find((option) => option.entityId === "light.bedroom")?.takenBy).toBe("furniture-7");
  });

  it("survives a missing registry and a missing hass", () => {
    expect(collectEntityOptions(undefined, undefined)).toEqual([]);
    expect(collectEntityOptions({ states: { "light.a": state("A") } }, undefined)).toHaveLength(1);
  });
});

const option = (patch: Partial<EntityOption> & Pick<EntityOption, "entityId" | "name" | "domain">): EntityOption => ({
  areaId: null,
  yeelight: false,
  takenBy: null,
  system: false,
  ...patch
});

const pool: EntityOption[] = [
  option({ entityId: "light.living", name: "客厅吊灯", domain: "light", areaId: "living", yeelight: true }),
  option({ entityId: "light.bedroom", name: "卧室灯", domain: "light", areaId: "bedroom" }),
  option({ entityId: "weather.home", name: "家庭天气", domain: "weather", areaId: null }),
  option({ entityId: "sensor.sunrise", name: "日出时间", domain: "sensor", areaId: null, system: true }),
  option({ entityId: "switch.taken", name: "被占用的开关", domain: "switch", areaId: "living", takenBy: "furniture-9" })
];

const areaNames = new Map([
  ["living", "客厅"],
  ["bedroom", "卧室"]
]);

describe("rankEntityOptions", () => {
  it("matches the search query against the domain's Chinese name", () => {
    // friendly_name 是英文、实体也没分区域时，搜「天气」必须还能找到天气实体。
    const english = [option({ entityId: "weather.demo_weather_south", name: "Demo Weather South", domain: "weather" })];
    const ranked = rankEntityOptions(english, { domains: DOMAIN_BY_KIND.light, roomAreaId: null, filter: { query: "天气", domain: "" } });
    expect(ranked.matched).toBe(1);
    expect(ranked.others.map((item) => item.entityId)).toEqual(["weather.demo_weather_south"]);
    // 反过来，域筛选 + 搜索的组合也不能把当前绑定挤掉
    const withFilter = rankEntityOptions(english, {
      domains: DOMAIN_BY_KIND.light,
      roomAreaId: null,
      current: "weather.demo_weather_south",
      filter: { query: "天气", domain: "weather" }
    });
    expect(withFilter.matched).toBe(1);
  });

  it("keeps the chip row honest: no area, no chips", () => {
    // 胶囊区标题是「本房间的设备」，所以没分区域的实体一个都不能进胶囊。
    const noArea = [option({ entityId: "light.a", name: "A 灯", domain: "light" })];
    const ranked = rankEntityOptions(noArea, { domains: DOMAIN_BY_KIND.light, roomAreaId: null });
    expect(ranked.recommended).toEqual([]);
    expect(ranked.others.map((item) => item.entityId)).toEqual(["light.a"]);
  });

  it("keeps Yeelight devices of another room out of the chip row", () => {
    // 易来的 −3 只在同区域 / 没分区域时生效：别的房间的易来灯不该进「本房间的设备」。
    const ranked = rankEntityOptions(
      [option({ entityId: "light.other", name: "次卧易来灯", domain: "light", areaId: "bedroom", yeelight: true })],
      { domains: DOMAIN_BY_KIND.light, roomAreaId: "living", areaNames }
    );
    expect(ranked.recommended).toEqual([]);
    expect(ranked.others.map((item) => item.entityId)).toEqual(["light.other"]);

    // 没分区域的易来设备仍然优先（家里很多人不给实体分区域）
    const unassigned = rankEntityOptions(
      [option({ entityId: "light.free", name: "未分配易来灯", domain: "light", yeelight: true })],
      { domains: DOMAIN_BY_KIND.light, roomAreaId: "living", areaNames }
    );
    expect(unassigned.recommended.map((item) => item.entityId)).toEqual(["light.free"]);
  });

  it("recommends same-room entities of the kind's domains first", () => {
    const ranked = rankEntityOptions(pool, { domains: DOMAIN_BY_KIND.light, roomAreaId: "living", areaNames });
    expect(ranked.recommended.map((item) => item.entityId)).toEqual(["light.living"]);
    // 卧室的灯与天气都还在"其它"里：没被丢弃
    expect(ranked.others.map((item) => item.entityId)).toEqual(["light.bedroom", "weather.home", "sensor.sunrise"]);
  });

  it("never recommends a domain outside the kind, even in the same room", () => {
    const ranked = rankEntityOptions(pool, { domains: ["cover"], roomAreaId: "living", areaNames });
    expect(ranked.recommended).toEqual([]);
    // 被别的物件占用的 switch.taken 已被过滤，剩下 4 个都在"其它"里且顺序确定：
    // light.living 同区域又易来（−10 −3 +100 = 87）排最前，随后是同分按名字排的三个。
    expect(ranked.others.map((item) => item.entityId)).toEqual(["light.living", "weather.home", "light.bedroom", "sensor.sunrise"]);
  });

  it("excludes entities taken by another fixture but keeps the current one", () => {
    const withoutCurrent = rankEntityOptions(pool, { domains: DOMAIN_BY_KIND.switch, roomAreaId: "living" });
    // switch.taken 同区域又同品类，若占用过滤失效它会进 recommended —— 两边都要断言
    expect(withoutCurrent.recommended.map((item) => item.entityId)).not.toContain("switch.taken");
    expect(withoutCurrent.others.map((item) => item.entityId)).not.toContain("switch.taken");
    const withCurrent = rankEntityOptions(pool, {
      domains: DOMAIN_BY_KIND.switch,
      roomAreaId: "living",
      current: "switch.taken"
    });
    expect(withCurrent.recommended.map((item) => item.entityId)).toContain("switch.taken");
  });

  it("filters by search text over name, entity id and area name", () => {
    expect(rankEntityOptions(pool, { domains: [], roomAreaId: null, filter: { query: "卧室", domain: "" } }).matched).toBe(1);
    // 名字里没有"客厅"、但它就分配在客厅：按区域名也要能搜到
    expect(rankEntityOptions(pool, { domains: [], roomAreaId: null, filter: { query: "客厅", domain: "" }, areaNames }).matched).toBe(1);
    expect(rankEntityOptions(pool, { domains: [], roomAreaId: null, filter: { query: "weather.", domain: "" } }).matched).toBe(1);
    expect(rankEntityOptions(pool, { domains: [], roomAreaId: null, filter: { query: "不存在的词", domain: "" } }).matched).toBe(0);
  });

  it("matches by area name when the entity name does not contain it", () => {
    const withArea = [option({ entityId: "sensor.temp", name: "温度", domain: "sensor", areaId: "living" })];
    expect(rankEntityOptions(withArea, { domains: [], roomAreaId: null, filter: { query: "客厅", domain: "" } }).matched).toBe(0);
    expect(
      rankEntityOptions(withArea, { domains: [], roomAreaId: null, filter: { query: "客厅", domain: "" }, areaNames }).matched
    ).toBe(1);
  });

  it("filters by domain", () => {
    const ranked = rankEntityOptions(pool, { domains: [], roomAreaId: null, filter: { query: "", domain: "light" } });
    expect(ranked.matched).toBe(2);
    expect(ranked.total).toBe(pool.length);
  });

  it("ranks system sensors below real devices of the same domain", () => {
    const same: EntityOption[] = [
      option({ entityId: "sensor.sunrise", name: "日出时间", domain: "sensor", system: true }),
      option({ entityId: "sensor.temp", name: "客厅温度", domain: "sensor", areaId: "living" })
    ];
    const ranked = rankEntityOptions(same, { domains: ["sensor"], roomAreaId: "living" });
    expect(ranked.recommended.map((item) => item.entityId)).toEqual(["sensor.temp"]);
  });
});

describe("entityDomainOptions", () => {
  it("puts common domains first and counts each domain", () => {
    const options = entityDomainOptions(pool);
    expect(options[0]).toEqual({ domain: "light", label: "灯光", count: 2 });
    expect(options.map((item) => item.domain)).toEqual(["light", "switch", "sensor", "weather"]);
    expect(options.find((item) => item.domain === "weather")?.label).toBe("天气");
  });

  it("falls back to the raw domain name for unknown domains", () => {
    const options = entityDomainOptions([option({ entityId: "brand_new.thing", name: "新东西", domain: "brand_new" })]);
    expect(options[0]?.label).toBe("brand_new");
  });
});

describe("kindGroupOf", () => {
  it("maps device types to their domain group", () => {
    expect(kindGroupOf("ceiling", true)).toBe("light");
    expect(kindGroupOf("curtain-motor", false)).toBe("cover");
    expect(kindGroupOf("garage-opener", false)).toBe("cover");
    expect(kindGroupOf("motion-sensor", false)).toBe("sensor");
    expect(kindGroupOf("air-conditioner", false)).toBe("climate");
    expect(kindGroupOf("smart-lock", false)).toBe("lock");
    expect(kindGroupOf("camera", false)).toBe("camera");
    expect(kindGroupOf("vacuum", false)).toBe("vacuum");
    expect(kindGroupOf("robot-mower", false)).toBe("mower");
    expect(kindGroupOf("water-valve", false)).toBe("valve");
    expect(kindGroupOf("emergency-button", false)).toBe("button");
    expect(kindGroupOf("sofa", false)).toBe("switch");
  });
});
