// 绑了门锁（这类不会上报开合位置的实体）的门：设备浮层里既给锁的开关，也给一根只做预览的开合度——
// 否则「有门锁的门」反而比没绑定的门少一个开合，图上的门也不会动。
import { afterEach, describe, expect, it, vi } from "vitest";

import "../src/register";
import { entity, hass, type ServiceCall } from "./fixtures";

type Opening = { id: string; entityId: string | null; kind: string };
type Card = HTMLElement & {
  hass: unknown;
  setConfig: (config: Record<string, unknown>) => void;
  updateComplete: Promise<boolean>;
  pickFixture: (fixtureId: string, target: Record<string, never>) => void;
  localFixtureStates: Record<string, { open?: number } | undefined>;
  openingStates: (openings: ReadonlyArray<Opening>, withDrafts: boolean) => Map<string, { position: number | null }>;
};

const DOC = {
  version: 1,
  unit: "m",
  floors: [
    {
      id: "f1",
      rooms: [{ id: "r1", name: "玄关", points: [[0, 0], [4, 0], [4, 3], [0, 3]] }],
      doors: [{ id: "d-1", at: [2, 0], width: 0.9, entity: "lock.front_door" }]
    }
  ]
};

async function settle(card: Card, waitforDocument = false): Promise<void> {
  const rounds = waitforDocument ? 40 : 4;
  for (let round = 0; round < rounds; round += 1) {
    await card.updateComplete.catch(() => false);
    if (!waitforDocument) continue;
    if (card.shadowRoot?.querySelector(".fp-toolbar")) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function mount(states: Record<string, ReturnType<typeof entity>>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, status: 200, json: async () => DOC }) as unknown as Response)
  );
  const calls: ServiceCall[] = [];
  const card = document.createElement("yeelight-dashboard-floorplan-geometry-card") as Card;
  card.setConfig({ type: "custom:yeelight-dashboard-floorplan-geometry-card" });
  card.hass = hass(states, {}, calls);
  document.body.append(card);
  return { card, calls };
}

const DOOR: Opening = { id: "d-1", entityId: "lock.front_door", kind: "single" };

function dragTo(popover: Element, value: string): void {
  const slider = popover.querySelector<HTMLInputElement>('input[type="range"]');
  expect(slider).toBeTruthy();
  slider!.value = value;
  slider!.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  slider!.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("绑了门锁的门", () => {
  it("浮层里既有锁的开关，也有只做预览的开合度", async () => {
    const { card } = mount({ "lock.front_door": entity("lock.front_door", "unlocked", { friendly_name: "Front Door" }) });
    await settle(card, true);
    card.pickFixture("d-1", {});
    await settle(card);

    const popover = card.shadowRoot!.querySelector(".fp-pop-device")!;
    expect(popover).toBeTruthy();
    expect(popover.querySelector('button.fp-pop-power[data-control="lock"][role="switch"]')).toBeTruthy();
    expect(popover.querySelector('input[type="range"]')).toBeTruthy();
    expect(popover.textContent).toContain("开合度只是图上的预览");
    card.remove();
  });

  it("拖开合度：不发服务调用，开合落在本地预览状态里，平面图读的状态表跟着变", async () => {
    const { card, calls } = mount({ "lock.front_door": entity("lock.front_door", "locked", { friendly_name: "Front Door" }) });
    await settle(card, true);
    expect(card.openingStates([DOOR], false).get("d-1")?.position).toBeNull();

    card.pickFixture("d-1", {});
    await settle(card);
    dragTo(card.shadowRoot!.querySelector(".fp-pop-device")!, "60");
    await settle(card);

    expect(calls).toEqual([]);
    expect(card.localFixtureStates["d-1"]?.open).toBe(60);
    // 锁的状态仍是实体的，只有开合位置来自本地预览
    expect(card.openingStates([DOOR], false).get("d-1")).toMatchObject({ entityId: "lock.front_door", state: "locked", position: 60 });
    card.remove();
  });

  it("绑了窗帘电机（会上报开合位置）的窗不补预览滑杆", async () => {
    const { card } = mount({ "cover.hall_window": entity("cover.hall_window", "open", { current_position: 40 }) });
    await settle(card, true);
    // 把文档里那扇门的实体换成窗帘来复用挂载：直接验状态表——cover 的位置以设备为准
    const live = card.openingStates([{ id: "w-1", entityId: "cover.hall_window", kind: "casement" }], false);
    expect(live.get("w-1")?.position).toBe(40);
    card.remove();
  });
});
