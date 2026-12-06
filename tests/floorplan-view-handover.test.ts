import { describe, expect, it } from "vitest";

import { claimHandover, takeHandover, VIEW_HANDOVER_TTL_MS } from "../src/features/floorplan/components/view-handover";

const state = (viewMode: "2d" | "3d", zoom3d: number) => ({
  viewMode,
  activeFloor: 0,
  showControls: false,
  showEnvironment: false,
  view2d: null,
  zoom3d,
  pan3d: { x: 0, y: 0 }
});

describe("view handover", () => {
  it("hands the previous card's view state to the rebuilt card", () => {
    const touch = claimHandover("yeelight", () => state("3d", 1.5));
    touch();
    expect(takeHandover("yeelight", Date.now())).toMatchObject({ viewMode: "3d", zoom3d: 1.5 });
    // 只交一次：再建一张卡就是首次打开的默认视图
    expect(takeHandover("yeelight", Date.now())).toBeNull();
  });

  it("ignores a handover from another dashboard or one that has expired", () => {
    const t0 = 1_000_000;
    claimHandover("other", () => state("3d", 2), t0);
    expect(takeHandover("yeelight", t0 + VIEW_HANDOVER_TTL_MS)).toBeNull();
    claimHandover("yeelight", () => state("3d", 2), t0);
    expect(takeHandover("yeelight", t0 + VIEW_HANDOVER_TTL_MS)).toMatchObject({ viewMode: "3d" });
    claimHandover("yeelight", () => state("3d", 2), t0);
    expect(takeHandover("yeelight", t0 + VIEW_HANDOVER_TTL_MS + 1)).toBeNull();
  });

  it("keeps cards of the same dashboard in creation order", () => {
    const now = Date.now();
    claimHandover("yeelight", () => state("3d", 1));
    claimHandover("yeelight", () => state("2d", 1));
    expect(takeHandover("yeelight", now)?.viewMode).toBe("3d");
    expect(takeHandover("yeelight", now)?.viewMode).toBe("2d");
  });

  it("reads the old card's live values, so late zooms are not lost", () => {
    let zoom3d = 1;
    const touch = claimHandover("yeelight", () => state("3d", zoom3d));
    touch();
    zoom3d = 2.25;
    expect(takeHandover("yeelight", Date.now())?.zoom3d).toBe(2.25);
  });
});
