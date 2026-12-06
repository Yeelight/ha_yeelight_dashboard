import { describe, expect, it, vi } from "vitest";
import type { TemplateResult } from "lit";

import "../src/register";

import {
  ONBOARDING_DONE_ENTITY,
  ONBOARDING_TAG,
  YeelightDashboardOnboardingCard,
  buildOnboardingCard,
  homekitBridgeLoaded,
  onboardingPending
} from "../src/features/onboarding/onboarding";
import { YeelightDashboardStrategy } from "../src/features/dashboard/strategy";
import { hass, entity } from "./fixtures";

describe("onboarding recipe", () => {
  it("puts the onboarding card first on overview while setup is not done", async () => {
    // 没有任何实体、也没有 yl_setup_done：向导未完成，必须出现在总览第一位
    const ha = hass({}, { areas: [], devices: [], entities: [] });
    const dashboard = await YeelightDashboardStrategy.generate({}, ha);
    const overview = dashboard.views.find((view) => view.path === "overview")!;
    const firstCard = overview.sections?.[0].cards[0];
    expect(firstCard?.type).toBe(`custom:${ONBOARDING_TAG}`);
  });

  it("still shows onboarding when devices exist but the user never finished setup", async () => {
    // 实体数不是信号：gateway 同步进来几十个实体也不代表用户做过向导
    const ha = hass(
      { "light.ceiling": entity("light.ceiling", "on") },
      {
        areas: [{ area_id: "living", name: "客厅" }],
        devices: [{ id: "device-1", area_id: "living", manufacturer: "Yeelight" }],
        entities: [{ entity_id: "light.ceiling", platform: "yeelight_pro", device_id: "device-1" }]
      }
    );
    const dashboard = await YeelightDashboardStrategy.generate({}, ha);
    const overview = dashboard.views.find((view) => view.path === "overview")!;
    expect(overview.sections?.[0].cards[0]?.type).toBe(`custom:${ONBOARDING_TAG}`);
  });

  it("disappears once yl_setup_done is on", async () => {
    const ha = hass(
      { "input_boolean.yl_setup_done": entity("input_boolean.yl_setup_done", "on") },
      { areas: [], devices: [], entities: [] }
    );
    const dashboard = await YeelightDashboardStrategy.generate({}, ha);
    const allCards = dashboard.views.flatMap((view) => (view.sections ?? []).flatMap((section) => section.cards));
    expect(allCards.some((card) => card.type === `custom:${ONBOARDING_TAG}`)).toBe(false);
  });

  it("treats an absent helper as pending and an off helper as pending", () => {
    expect(onboardingPending(hass({}, {}))).toBe(true);
    expect(onboardingPending(hass({ "input_boolean.yl_setup_done": entity(ONBOARDING_DONE_ENTITY, "off") }))).toBe(true);
    expect(onboardingPending(hass({ "input_boolean.yl_setup_done": entity(ONBOARDING_DONE_ENTITY, "on") }))).toBe(false);
  });

  it("builds a card without entities so the generic card pipeline ignores it", () => {
    const card = buildOnboardingCard();
    expect(card.type).toBe(`custom:${ONBOARDING_TAG}`);
    expect(card.entities).toBeUndefined();
  });

  it("detects a loaded HomeKit bridge from config entries", () => {
    expect(homekitBridgeLoaded([{ domain: "yeelight_pro", state: "loaded" }])).toBe(false);
    expect(homekitBridgeLoaded([{ domain: "homekit", state: "not_loaded" }])).toBe(false);
    expect(homekitBridgeLoaded([{ domain: "homekit", state: "loaded" }])).toBe(true);
    expect(homekitBridgeLoaded([{ domain: "homekit", state: "loaded" }, { domain: "homekit", state: "setup_retry" }])).toBe(true);
    expect(homekitBridgeLoaded(undefined)).toBe(false);
  });
});

describe("onboarding card render", () => {
  it("renders before the registry index has loaded", () => {
    // 真机首帧即崩：render() 里算了兜底 index，renderStep() 却用 this.index!，
    // 而 index 要等异步 refreshIndex() 落地。未加载时就渲染必须不抛。
    const card = document.createElement(ONBOARDING_TAG) as unknown as {
      hass?: unknown;
      render: () => unknown;
    };
    card.hass = hass({}, { areas: [], devices: [], entities: [] });
    expect(() => card.render()).not.toThrow();
  });
});

describe("onboarding collapsed state", () => {
  it("restores the collapsed host class from storage before the first paint", async () => {
    // 用户上次收起了引导：再进页面不该又糊一层遮罩，宿主类名必须在首帧前就是 is-collapsed。
    const store = new Map<string, string>([["lucore-onboarding-collapsed-v1", "1"]]);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value)
    });
    const card = document.createElement(ONBOARDING_TAG);
    // 类名在 connectedCallback 里落，必须真的挂进文档才触发。
    document.body.append(card);
    expect(card.classList.contains("is-collapsed")).toBe(true);
    card.remove();
    vi.unstubAllGlobals();
  });
});

describe("onboarding card update loop", () => {
  // 回归：willUpdate 每次都重算索引并按对象引用比较，buildRegistryIndex 又每次返回
  // 新对象 → requestUpdate → willUpdate → …… 缓存命中时整条链全在微任务里，
  // 事件循环被饿死，整个"易来家庭中枢"页卡死。渲染次数必须收敛。
  // 注意：退回旧实现时这个用例会"挂死"而不是失败——微任务链饿死了计时器，连 vitest
  // 的 5s 超时都触发不了；浏览器里的表现就是整页无响应。
  class Probe extends YeelightDashboardOnboardingCard {
    renders = 0;
    protected override render(): TemplateResult {
      this.renders += 1;
      if (this.renders > 10) throw new Error(`render loop: ${this.renders} renders without settling`);
      return super.render();
    }
  }
  customElements.define("yeelight-onboarding-probe", Probe);

  async function flush(rounds = 20): Promise<void> {
    for (let i = 0; i < rounds; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  }

  it("settles after the registry lands and stays idle across later hass updates", async () => {
    const ha = hass(
      { "light.ceiling": entity("light.ceiling", "on"), "input_boolean.yl_setup_done": entity("input_boolean.yl_setup_done", "off") },
      {
        areas: [{ area_id: "living", name: "客厅" }],
        devices: [{ id: "device-1", area_id: "living", manufacturer: "Yeelight" }],
        entities: [{ entity_id: "light.ceiling", platform: "yeelight_pro", device_id: "device-1" }]
      }
    );
    const card = new Probe();
    document.body.appendChild(card);
    card.hass = ha;
    await card.updateComplete;
    await flush();
    const settled = card.renders;
    expect(settled).toBeGreaterThanOrEqual(1);
    expect(settled).toBeLessThanOrEqual(3);

    // hass 每次 state_changed 都会换新对象：索引要重算，但结论没变就不能再渲染
    for (let i = 0; i < 5; i += 1) {
      card.hass = { ...ha, states: { ...ha.states, "light.ceiling": entity("light.ceiling", i % 2 ? "on" : "off") } };
      await card.updateComplete;
    }
    await flush();
    expect(card.renders).toBe(settled + 5); // 每次 hass 变化只渲染一次，没有额外的 requestUpdate
    card.remove();
  });

  it("re-renders once when a step conclusion actually changes", async () => {
    const ha = hass({ "input_boolean.yl_setup_done": entity("input_boolean.yl_setup_done", "off") }, { areas: [], devices: [], entities: [] });
    const card = new Probe();
    document.body.appendChild(card);
    card.hass = ha;
    await card.updateComplete;
    await flush();
    const settled = card.renders;

    // 新建一个区域 → "areas" 步骤结论翻转 → 允许多一次渲染
    const withArea = hass(
      { "input_boolean.yl_setup_done": entity("input_boolean.yl_setup_done", "off") },
      { areas: [{ area_id: "kitchen", name: "厨房" }], devices: [], entities: [] }
    );
    card.hass = withArea;
    await card.updateComplete;
    await flush();
    expect(card.renders).toBe(settled + 2);
    card.remove();
  });
});
