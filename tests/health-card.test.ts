import { describe, expect, it, vi } from "vitest";

import "../src/register";
import { YeelightDashboardStrategy } from "../src/features/dashboard/strategy";
import type { LovelaceCardConfig } from "../src/types";
import { entity, hass } from "./fixtures";

type TestDashboardCard = HTMLElement & {
  setConfig: (config: Record<string, unknown>) => void;
  hass: unknown;
  updateComplete: Promise<boolean>;
  shadowRoot: ShadowRoot;
};

async function mount(tag: string, config: Record<string, unknown>, ha: ReturnType<typeof hass> & { user?: { id?: string } }): Promise<TestDashboardCard> {
  const card = document.createElement(tag) as TestDashboardCard;
  card.setConfig(config);
  card.hass = ha;
  document.body.append(card);
  await card.updateComplete;
  await card.updateComplete;
  return card;
}

const PERSON = "person.dong";
const GUEST = "person.guest";
const DOORBELL = "event.front_door";

function healthHass(userId?: string) {
  const ha = hass(
    {
      [PERSON]: entity(PERSON, "unknown", { friendly_name: "董小东", user_id: "u1" }),
      [GUEST]: entity(GUEST, "unknown", { friendly_name: "来访的同事", user_id: "u2" }),
      [DOORBELL]: entity(DOORBELL, "2026-12-05T21:19:23.790+00:00", { friendly_name: "门铃", event_type: "doorbell" }),
      "sensor.temperature": entity("sensor.temperature", "21", { friendly_name: "室温" })
    },
    { entities: [{ entity_id: DOORBELL, platform: "demo" }] }
  ) as ReturnType<typeof hass> & { user?: { id?: string } };
  if (userId) ha.user = { id: userId };
  return ha;
}

describe("health card", () => {
  it("does not count the signed-in user's own person entity as unknown", async () => {
    const card = await mount(
      "yeelight-dashboard-health-card",
      { type: "custom:yeelight-dashboard-health-card", entities: [PERSON, GUEST, "sensor.temperature"] },
      healthHass("u1")
    );
    const text = card.shadowRoot.textContent || "";
    // 自己的 person 实体没有定位设备时状态就是 unknown，这不是「未知设备」，不该挂在需要关注里。
    expect(text).not.toContain("董小东");
    expect(text).toContain("来访的同事");
  });

  it("still lists other people's unknown person entities when the user is unknown to the card", async () => {
    // 没有 hass.user（旧前端 / 测试夹具）时保持原样：两个人都列出，宁可多报也不漏报。
    const card = await mount(
      "yeelight-dashboard-health-card",
      { type: "custom:yeelight-dashboard-health-card", entities: [PERSON, GUEST, "sensor.temperature"] },
      healthHass()
    );
    const text = card.shadowRoot.textContent || "";
    expect(text).toContain("董小东");
    expect(text).toContain("来访的同事");
  });

  it("shows event timestamps as relative time instead of raw ISO strings", async () => {
    // 夹具里的事件时间是写死的：把「现在」也钉在事件之后一分钟，
    // 免得这条用例在事件过去 24 小时之后自己变红（超过一天显示的是本地日期时间）
    vi.setSystemTime(new Date("2026-12-05T21:20:30Z"));
    try {
      const card = await mount(
        "yeelight-dashboard-health-card",
        { type: "custom:yeelight-dashboard-health-card", entities: [DOORBELL, "sensor.temperature"], zones: ["hero", "events"] },
        healthHass("u1")
      );
      const text = card.shadowRoot.textContent || "";
      expect(text).not.toContain("2026-12-05T21:19:23.790+00:00");
      expect(text).toMatch(/分钟前/);
    } finally {
      vi.useRealTimers();
    }
  });

  it("labels the signed-in user's own person as 本人 in the presence card instead of unknown", async () => {
    const card = await mount(
      "yeelight-dashboard-presence-card",
      { type: "custom:yeelight-dashboard-presence-card", subtype: "motion", entities: [PERSON, GUEST] },
      healthHass("u1")
    );
    const text = (card.shadowRoot.textContent || "").replace(/\s+/g, "");
    expect(text).toContain("董小东本人");
    // 别人的 person 实体照常显示状态。
    expect(text).toContain("来访的同事未知");
  });
});

describe("overview counts", () => {
  it("shows each number on the overview only once", async () => {
    const ids = ["light.ceiling", "light.desk", "scene.movie", "sensor.temperature", "person.dong", "binary_sensor.front_door"];
    const states = Object.fromEntries(
      ids.map((id) => [
        id,
        entity(id, id.startsWith("light.") ? "on" : id === "binary_sensor.front_door" ? "off" : "idle", id === "binary_sensor.front_door" ? { device_class: "door" } : {})
      ])
    );
    const ha = hass(states, {
      areas: [{ area_id: "living", name: "客厅" }],
      entities: ids.map((entity_id) => ({ entity_id, platform: "demo", ...(entity_id === "binary_sensor.front_door" ? { device_class: "door" } : {}) }))
    });
    const dashboard = await YeelightDashboardStrategy.generate({ profile: "advanced", scope: "all_area_devices", views: { overview: true } } as Parameters<typeof YeelightDashboardStrategy.generate>[0], ha);
    const cards = dashboard.views[0].sections!.flatMap((section) => section.cards || []);
    // 「家庭状态」「设备生态」「设备健康」三张卡的总数都已经在别的卡上，总览不再铺它们。
    const types = cards.map((card) => card.type);
    expect(types).not.toContain("custom:yeelight-dashboard-status-card");
    expect(types).not.toContain("custom:yeelight-dashboard-ecosystem-card");
    // 每个头部指标在整页只归一张卡。
    const metricKeys = cards.flatMap((card) => (Array.isArray(card.metrics) ? (card.metrics as string[]) : []));
    expect(new Set(metricKeys).size).toBe(metricKeys.length);
    expect(metricKeys).toContain("metric.lights");
    expect(metricKeys).not.toContain("metric.lights_on");
    // 问题数只在「提醒」卡（不带白名单）头部报一次。
    expect(metricKeys).not.toContain("metric.issues");
    expect(cards.find((card) => card.type === "custom:yeelight-dashboard-rooms-card")?.metrics).toEqual([]);

    const hero = await mount(
      "yeelight-dashboard-hero-card",
      cards.find((card) => card.type === "custom:yeelight-dashboard-hero-card") as LovelaceCardConfig,
      ha
    );
    const text = hero.shadowRoot.textContent || "";
    // 亮灯数只在标题里出现一次，头部指标行不再重复报。
    expect(text.match(/盏灯/g)).toHaveLength(1);
    expect(hero.shadowRoot.querySelectorAll(".metric")).toHaveLength(3);
  });
});
