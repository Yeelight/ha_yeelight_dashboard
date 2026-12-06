import { afterEach, describe, expect, it, vi } from "vitest";

import "../src/register";
import { hass } from "./fixtures";
import { canWriteDashboardConfig } from "../src/domain/floorplan/dashboard-access";

type Card = HTMLElement & {
  hass: unknown;
  setConfig: (config: Record<string, unknown>) => void;
  updateComplete: Promise<boolean>;
};

/** 户型卡要有配置才渲染（与仪表盘里挂卡时一致），其余交给默认值。 */
function newFloorplanCard(): Card {
  const card = document.createElement("yeelight-dashboard-floorplan-geometry-card") as Card;
  card.setConfig({ type: "custom:yeelight-dashboard-floorplan-geometry-card" });
  return card;
}

type Unsubscribe = () => void;

const MIN_DOC = {
  version: 1,
  unit: "m",
  floors: [
    {
      id: "f1",
      rooms: [{ id: "r-living", name: "客厅", area: "living", points: [[0, 0], [4, 0], [4, 3], [0, 3]] }]
    }
  ]
};

/** 有户型文档才有工具条：工具条上的按钮是下面几个用例的对象。 */
function stubFloorplanDocument() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, status: 200, json: async () => MIN_DOC }) as unknown as Response)
  );
}

/** 卡片一挂上就会去拉户型文档；这里统一回 404，卡片停在"没有户型"的状态。 */
function stubFloorplanFetch() {
  return vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: false, status: 404, text: async () => "" }) as unknown as Response)
  );
}

function mount(user: { is_admin: boolean } | undefined) {
  const subscribeEvents = vi.fn<(_callback: (event: unknown) => void, _eventType: string) => Promise<Unsubscribe>>(
    async () => () => {}
  );
  const ha = hass({}) as Record<string, unknown> & { user?: unknown };
  ha.user = user;
  ha.connection = { subscribeEvents };
  const card = newFloorplanCard();
  card.hass = ha;
  document.body.append(card);
  return { card, subscribeEvents };
}

/** 让挂载后的几轮更新跑完；渲染阶段缺东西抛错不影响 willUpdate 里已经发生的订阅。 */
async function settle(card: Card, waitforDocument = false): Promise<void> {
  const rounds = waitforDocument ? 40 : 3;
  for (let round = 0; round < rounds; round += 1) {
    await card.updateComplete.catch(() => false);
    if (waitforDocument) {
      if (card.shadowRoot?.querySelector(".fp-toolbar")) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("who may write to the dashboard config", () => {
  it("lets administrators and the owner write, but not regular members", () => {
    expect(canWriteDashboardConfig({ id: "u1", is_admin: true, is_owner: true })).toBe(true);
    expect(canWriteDashboardConfig({ id: "u1", is_admin: false, is_owner: true })).toBe(true);
    expect(canWriteDashboardConfig({ id: "u2", is_admin: false, is_owner: false })).toBe(false);
    // 没拿到用户资料（老前端、测试假 hass）：按可写处理，真存不上时由失败提示兜住
    expect(canWriteDashboardConfig(undefined)).toBe(true);
    expect(canWriteDashboardConfig({ id: "u3" })).toBe(true);
    expect(canWriteDashboardConfig("u3")).toBe(true);
  });

  it("offers the home-board edit button to an administrator only", async () => {
    stubFloorplanDocument();
    const mountWithUser = (is_admin: boolean) => {
      const ha = hass({}) as Record<string, unknown> & { user?: unknown };
      ha.user = { id: "u", is_admin, is_owner: is_admin };
      const card = newFloorplanCard();
      card.hass = ha;
      document.body.append(card);
      return card;
    };
    const admin = mountWithUser(true);
    const member = mountWithUser(false);
    await settle(admin, true);
    await settle(member, true);

    const editButton = (card: Card) =>
      !!card.shadowRoot?.querySelector(".fp-toolbar [data-board-toggle]");
    expect(editButton(admin)).toBe(true);
    // 成员改完摆位存不进去：与其让他白改一场再报失败，不如像 Home Assistant 自己的看板编辑一样不给入口
    expect(editButton(member)).toBe(false);
    admin.remove();
    member.remove();
  });

  it("keeps the home-board (widget drawer) button for members, it only shows things", async () => {
    stubFloorplanDocument();
    const ha = hass({}) as Record<string, unknown> & { user?: unknown };
    ha.user = { id: "u2", is_admin: false, is_owner: false };
    const card = newFloorplanCard();
    card.hass = ha;
    document.body.append(card);
    await settle(card, true);

    expect(!!card.shadowRoot?.querySelector(".fp-toolbar [data-widget-toggle]")).toBe(true);
    card.remove();
  });

  type EnvCard = Card & {
    setEnvironmentMode: (mode: "ha" | "manual") => void;
    closeEnvironment: () => void;
    showEnvironment: boolean;
  };

  function mountEnvironmentPanel(user: { is_admin: boolean; is_owner: boolean }) {
    stubFloorplanFetch();
    const saved: string[] = [];
    const ha = hass({}) as Record<string, unknown> & { user?: unknown };
    ha.user = user;
    // 真实链路：写入最终都会走到 lovelace/config/save，这里只记命令名，其余命令照常应答
    const callWS = ha.callWS as (message: Record<string, unknown>) => Promise<unknown>;
    ha.callWS = async (message: Record<string, unknown>) => {
      if (message.type === "lovelace/config/save") saved.push(String(message.type));
      if (message.type === "lovelace/config") return { strategy: {} };
      return callWS(message);
    };
    const card = newFloorplanCard() as EnvCard;
    card.hass = ha;
    document.body.append(card);
    return { card, saved };
  }

  it("does not write the dashboard config when a member previews daylight settings and closes the panel", async () => {
    const { card, saved } = mountEnvironmentPanel({ is_admin: false, is_owner: false });
    await settle(card);
    card.showEnvironment = true;
    card.setEnvironmentMode("manual");
    card.closeEnvironment();
    await settle(card);

    expect(saved).toEqual([]);
  });

  it("saves unsaved changes on close for an administrator", async () => {
    const { card, saved } = mountEnvironmentPanel({ is_admin: true, is_owner: false });
    await settle(card);
    card.showEnvironment = true;
    card.setEnvironmentMode("manual");
    card.closeEnvironment();
    await settle(card);

    expect(saved).toEqual(["lovelace/config/save"]);
  });
});

describe("floorplan card subscribing to lucore_floorplan_saved", () => {
  it("subscribes for an administrator so a saved floorplan shows up without waiting for the cache", async () => {
    stubFloorplanFetch();
    const { card, subscribeEvents } = mount({ is_admin: true });
    await settle(card);

    expect(subscribeEvents).toHaveBeenCalledTimes(1);
    expect(subscribeEvents.mock.calls[0]?.[1]).toBe("lucore_floorplan_saved");
  });

  it("never subscribes for a regular member: Home Assistant only lets administrators subscribe to custom events", async () => {
    stubFloorplanFetch();
    const { card, subscribeEvents } = mount({ is_admin: false });
    await settle(card);

    expect(subscribeEvents).not.toHaveBeenCalled();
  });

  it("keeps subscribing when the signed-in user is unknown to the card", async () => {
    stubFloorplanFetch();
    const { card, subscribeEvents } = mount(undefined);
    await settle(card);

    expect(subscribeEvents).toHaveBeenCalledTimes(1);
  });

  it("installs the visibility listener and stale timer only once across updates, for members too", async () => {
    stubFloorplanFetch();
    const addEventListener = vi.spyOn(document, "addEventListener");
    const setIntervalSpy = vi.spyOn(window, "setInterval");
    const { card } = mount({ is_admin: false });
    await settle(card);
    // 成员没有订阅，守卫不能靠"已订阅"挡住重入，否则每次 hass 更新都多装一套监听和定时器
    card.hass = { ...(card.hass as object), states: {} };
    await settle(card);

    const visibility = addEventListener.mock.calls.filter(([type]) => type === "visibilitychange");
    expect(visibility).toHaveLength(1);
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);

    const removeEventListener = vi.spyOn(document, "removeEventListener");
    card.remove();
    expect(removeEventListener.mock.calls.filter(([type]) => type === "visibilitychange")).toHaveLength(1);
  });

  it("subscribes again after the card is reconnected", async () => {
    stubFloorplanFetch();
    const { card, subscribeEvents } = mount({ is_admin: true });
    await settle(card);
    card.remove();
    document.body.append(card);
    await settle(card);

    expect(subscribeEvents).toHaveBeenCalledTimes(2);
  });
});
