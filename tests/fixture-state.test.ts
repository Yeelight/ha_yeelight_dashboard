import { describe, expect, it } from "vitest";

import { EMPTY_STATE, type BoundEntityState } from "../src/domain/floorplan/entities";
import {
  LOCAL_CONTROL_BRIGHTNESS,
  LOCAL_CONTROL_POSITION,
  LOCAL_CONTROL_POWER,
  applyLocalControl,
  describeFixtureControls,
  fixtureQuickAction,
  localCallValue,
  localFixtureState,
  mergeLocalFixtureStates,
  mergeLocalOpeningStates,
  openingQuickAction,
  openingValueText,
  type LocalFixtureState
} from "../src/domain/floorplan/fixture-state";
import { isInteractiveFixture } from "../src/features/floorplan/components/plan-2d";
import type {
  FloorplanDoorGeometry,
  FloorplanFurnitureFixture,
  FloorplanWindowGeometry
} from "../src/domain/floorplan/types";

function furniture(type: string, patch: Partial<FloorplanFurnitureFixture> = {}): FloorplanFurnitureFixture {
  return {
    id: `${type}-1`,
    type,
    name: null,
    at: [1, 1],
    rotation: 0,
    size: null,
    entityId: null,
    lightKind: null,
    mountHeight: null,
    labelScale: 1,
    style: null,
    ...patch
  } as FloorplanFurnitureFixture;
}

function opening(id: string, kind: string): FloorplanDoorGeometry {
  return { id, entityId: null, kind, width: 0.9 } as unknown as FloorplanDoorGeometry;
}

function bound(entityId: string, patch: Partial<BoundEntityState> = {}): BoundEntityState {
  return { ...EMPTY_STATE, entityId, available: true, domain: entityId.split(".")[0], ...patch };
}

describe("未绑定物件的本地状态 → 渲染用的状态表", () => {
  it("没有本地状态时原表原样返回（宿主缓存键不白变）", () => {
    const table = new Map([["a-1", bound("light.a")]]);
    expect(mergeLocalFixtureStates(table, [furniture("plant")], {})).toBe(table);
  });

  it("未绑定的灯：本地开着、亮度 40% → 一条 light 域、on、brightness=102 的状态", () => {
    const table = mergeLocalFixtureStates(
      new Map(),
      [furniture("ceiling")],
      { "ceiling-1": { on: true, brightness: 40 } }
    );
    const state = table.get("ceiling-1")!;
    expect(state.domain).toBe("light");
    expect(state.on).toBe(true);
    expect(state.brightness).toBe(Math.round((40 / 100) * 255));
    expect(state.canBrightness).toBe(true);
    expect(state.hex).toBe(EMPTY_STATE.hex);
    expect(state.available).toBe(true);
    // 实体 id 为空串：本地状态没有 HA 实体
    expect(state.entityId).toBe("");
  });

  it("未绑定的帘轨：本地开合 60% → cover 域、on、position=60、读数 60%", () => {
    const table = mergeLocalFixtureStates(new Map(), [furniture("curtain-track")], { "curtain-track-1": { open: 60 } });
    const state = table.get("curtain-track-1")!;
    expect(state.domain).toBe("cover");
    expect(state.on).toBe(true);
    expect(state.position).toBe(60);
    expect(state.valueText).toBe("60%");
    expect(state.state).toBe("open");
  });

  it("开合 0% = 关：on=false、读数为空；100% 全开时读数也为空（状态文字已经说明）", () => {
    const closed = localFixtureState("opening", { open: 0 });
    expect(closed.on).toBe(false);
    expect(closed.position).toBe(0);
    expect(closed.valueText).toBeNull();
    expect(closed.state).toBe("closed");
    expect(localFixtureState("opening", { open: 100 }).valueText).toBeNull();
    expect(openingValueText(100)).toBeNull();
  });

  it("电器的本地状态：switch 域 + 开关", () => {
    const table = mergeLocalFixtureStates(new Map(), [furniture("fan")], { "fan-1": { on: true } });
    const state = table.get("fan-1")!;
    expect(state.domain).toBe("switch");
    expect(state.on).toBe(true);
    expect(state.brightness).toBeNull();
  });

  it("已绑定的物件以 HA 状态为准，本地状态不覆盖", () => {
    const live = bound("light.a", { on: false });
    const table = mergeLocalFixtureStates(
      new Map([["ceiling-1", live]]),
      [furniture("ceiling", { id: "ceiling-1", lightKind: "ceiling", entityId: "light.a" })],
      { "light-1": { on: true, brightness: 80 } }
    );
    expect(table.get("ceiling-1")).toBe(live);
    expect(table.get("ceiling-1")?.on).toBe(false);
  });

  it("纯陈设（没有快捷语义）即使写了本地状态也不进表", () => {
    const table = mergeLocalFixtureStates(new Map(), [furniture("plant")], { "plant-1": { on: true } });
    expect(table.size).toBe(0);
  });

  it("门窗：未绑定且有本地开合才补；门洞 / 窗洞没有扇，不补", () => {
    const door = opening("d-1", "single");
    const cut = opening("d-2", "opening");
    const win = opening("w-1", "casement") as unknown as FloorplanWindowGeometry;
    const table = mergeLocalOpeningStates(new Map(), [door, cut, win], { "d-1": { open: 30 }, "d-2": { open: 30 }, "w-1": {} });
    expect(table.size).toBe(1);
    expect(table.get("d-1")?.position).toBe(30);
    expect(table.get("d-1")?.domain).toBe("cover");
    // 一条本地状态都没有 → 原表原样返回
    const empty = new Map<string, BoundEntityState>();
    expect(mergeLocalOpeningStates(empty, [door], {})).toBe(empty);
  });

  it("门窗：已绑定的以 HA 为准", () => {
    const live = bound("cover.garage", { position: 15 });
    const table = mergeLocalOpeningStates(new Map([["d-1", live]]), [opening("d-1", "single")], { "d-1": { open: 90 } });
    expect(table.get("d-1")).toBe(live);
  });

  it("门窗：绑了门锁这类没有开合位置的实体，开合取本地预览值，锁的状态照旧保留", () => {
    const live = bound("lock.front_door", { state: "locked" });
    const table = mergeLocalOpeningStates(
      new Map([["d-1", live]]),
      [opening("d-1", "single")],
      { "d-1": { open: 45 } }
    );
    expect(table.get("d-1")).not.toBe(live);
    expect(table.get("d-1")).toMatchObject({ entityId: "lock.front_door", domain: "lock", state: "locked", position: 45 });
    // 没拖过滑杆：原表原样返回，不让宿主的缓存键白变
    const untouched = new Map<string, BoundEntityState>([["d-1", live]]);
    expect(mergeLocalOpeningStates(untouched, [opening("d-1", "single")], {})).toBe(untouched);
  });
});

describe("按物件类型选择快捷控件", () => {
  it("灯具类（类型是灯或 lightKind 非空）→ 开关 + 亮度", () => {
    expect(fixtureQuickAction(furniture("ceiling"))).toBe("light");
    expect(fixtureQuickAction(furniture("sofa", { lightKind: "floor-lamp" }))).toBe("light");
  });

  it("门 / 窗 / 窗帘轨与卷帘 → 开合程度；门洞窗洞没有扇 → 无", () => {
    expect(fixtureQuickAction(furniture("curtain-track"))).toBe("opening");
    expect(fixtureQuickAction(furniture("curtain"))).toBe("opening");
    expect(fixtureQuickAction(furniture("blind"))).toBe("opening");
    expect(openingQuickAction("single")).toBe("opening");
    expect(openingQuickAction("sliding")).toBe("opening");
    expect(openingQuickAction("casement")).toBe("opening");
    expect(openingQuickAction("opening")).toBe("none");
  });

  it("风扇 / 电视 / 空调 / 浴霸等电器 → 开关", () => {
    for (const type of ["fan", "tower-fan", "tv", "monitor", "air-conditioner", "bathroom-heater", "towel-warmer"]) {
      expect(fixtureQuickAction(furniture(type)), type).toBe("power");
    }
  });

  it("植物 / 地毯 / 桌子等纯陈设 → 无快捷操作", () => {
    for (const type of ["plant", "rug", "table", "sofa", "bed", "other"]) {
      expect(fixtureQuickAction(furniture(type)), type).toBe("none");
    }
  });

  it("平面图上谁能点：有快捷操作的都能点；陈设也能点（弹装饰说明），只有平铺的地毯放行给房间", () => {
    expect(isInteractiveFixture(furniture("ceiling"), false)).toBe(true);
    expect(isInteractiveFixture(furniture("curtain-track"), false)).toBe(true);
    expect(isInteractiveFixture(furniture("fan"), false)).toBe(true);
    expect(isInteractiveFixture(furniture("table"), false)).toBe(true);
    expect(isInteractiveFixture(furniture("plant"), false)).toBe(true);
    expect(isInteractiveFixture(furniture("rug"), false)).toBe(false);
    expect(isInteractiveFixture(furniture("bath-mat"), false)).toBe(false);
    // 绑了实体就一律能点
    expect(isInteractiveFixture(furniture("rug", { entityId: "cover.curtain" }), true)).toBe(true);
  });

  it("三种快捷操作各自的控件清单", () => {
    expect(describeFixtureControls("opening", { open: 35 }).map((control) => control.kind)).toEqual(["slider"]);
    const openingSlider = describeFixtureControls("opening", { open: 35 })[0];
    expect(openingSlider.kind === "slider" && openingSlider.id).toBe("position");
    expect(openingSlider.kind === "slider" && openingSlider.value).toBe(35);

    const lightControls = describeFixtureControls("light", { on: true, brightness: 20 });
    expect(lightControls.map((control) => `${control.kind}:${control.id}`)).toEqual(["toggle:power", "slider:brightness"]);
    const brightness = lightControls[1];
    expect(brightness.kind === "slider" && brightness.inactive).toBeFalsy();
    // 灯关着时亮度滑杆置灰
    const offBrightness = describeFixtureControls("light", { on: false })[1];
    expect(offBrightness.kind === "slider" && offBrightness.inactive).toBe(true);

    expect(describeFixtureControls("power", { on: false }).map((control) => `${control.kind}:${control.id}`)).toEqual(
      ["toggle:power"]
    );
    expect(describeFixtureControls("none", undefined)).toEqual([]);
  });

  it("本地控件的 call 只携带数值，不发 HA 服务", () => {
    const slider = describeFixtureControls("opening", { open: 10 })[0];
    expect(slider.kind === "slider" && localCallValue(slider.call(55))).toBe(55);
    const toggle = describeFixtureControls("power", { on: false })[0];
    expect(toggle.kind === "toggle" && localCallValue(toggle.call)).toBeUndefined();
  });
});

describe("本地快捷操作落回内存", () => {
  it("开关：翻转；灯第一次开时亮度落到 100%", () => {
    expect(applyLocalControl("power", undefined, LOCAL_CONTROL_POWER)).toEqual({ on: true });
    expect(applyLocalControl("power", { on: true }, LOCAL_CONTROL_POWER)).toEqual({ on: false });
    expect(applyLocalControl("light", undefined, LOCAL_CONTROL_POWER)).toEqual({ on: true, brightness: 100 });
  });

  it("亮度 / 开合：取值夹到 0–100，调亮度会顺手把灯打开", () => {
    expect(applyLocalControl("light", { on: false }, LOCAL_CONTROL_BRIGHTNESS, 140)).toEqual({ on: true, brightness: 100 });
    expect(applyLocalControl("light", { on: true }, LOCAL_CONTROL_BRIGHTNESS, -5)).toEqual({ on: true, brightness: 0 });
    expect(applyLocalControl("opening", undefined, LOCAL_CONTROL_POSITION, 42)).toEqual({ open: 42 });
    expect(applyLocalControl("opening", { open: 42 }, LOCAL_CONTROL_POSITION, 300)).toEqual({ open: 100 });
  });

  it("纯陈设没有可操作的控件：什么都不改", () => {
    expect(applyLocalControl("none", { on: true }, LOCAL_CONTROL_POWER)).toBeNull();
  });
});
