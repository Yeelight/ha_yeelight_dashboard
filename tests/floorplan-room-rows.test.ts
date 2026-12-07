// 房间设备清单的状态文本：场景的 state 是上次激活的时间（ISO 串），要写成「上次激活 x 分钟前」。
import { afterEach, describe, expect, it, vi } from "vitest";

import "../src/register";
import { entity, hass } from "./fixtures";

type Card = HTMLElement & {
  hass: unknown;
  setConfig: (config: Record<string, unknown>) => void;
  updateComplete: Promise<boolean>;
  roomRows: (areaId: string) => Array<{ entityId: string; status: string }>;
};

const DOC = {
  version: 1,
  unit: "m",
  floors: [
    {
      id: "f1",
      rooms: [{ id: "r1", name: "客厅", area: "living", points: [[0, 0], [4, 0], [4, 3], [0, 3]] }],
      furniture: [{ id: "fu-1", type: "table", at: [1, 1], entity: "scene.movie" }]
    }
  ]
};

async function settle(card: Card): Promise<void> {
  for (let round = 0; round < 40; round += 1) {
    await card.updateComplete.catch(() => false);
    if (card.shadowRoot?.querySelector(".fp-toolbar")) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function mount(state: string): Card {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, status: 200, json: async () => DOC }) as unknown as Response)
  );
  const card = document.createElement("yeelight-dashboard-floorplan-geometry-card") as Card;
  card.setConfig({ type: "custom:yeelight-dashboard-floorplan-geometry-card" });
  // 房间要关联到 HA 里真实存在的区域，清单才会按区域收设备
  const registry = { areas: [{ area_id: "living", name: "客厅" }] } as unknown as Parameters<typeof hass>[1];
  card.hass = hass({ "scene.movie": entity("scene.movie", state, { friendly_name: "观影模式" }) }, registry);
  document.body.append(card);
  return card;
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("房间设备清单的状态文本", () => {
  it("场景：显示成「上次激活 x 分钟前」，不露出原始 ISO 时间串", async () => {
    const card = mount(new Date(Date.now() - 5 * 60_000).toISOString());
    await settle(card);
    const row = card.roomRows("living").find((item) => item.entityId === "scene.movie");
    expect(row).toBeTruthy();
    expect(row!.status).toContain("上次激活");
    expect(row!.status).toMatch(/分钟前/);
    expect(row!.status).not.toMatch(/T\d\d:\d\d:\d\d/);
    card.remove();
  });

  it("场景还没激活过（unknown）：状态留空，不显示「未知」", async () => {
    const card = mount("unknown");
    await settle(card);
    const row = card.roomRows("living").find((item) => item.entityId === "scene.movie");
    expect(row?.status).toBe("");
    card.remove();
  });
});
