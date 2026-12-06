/**
 * controls.ts 的单测：控件必须"按实体真实能力生成"，且不画点了会失败的按钮。
 *
 * 这些断言锁的是用户能直接看到的坏结果：
 * - 不支持的控件（点一下 404）不许出现；
 * - 只读域只有状态说明，没有可点按钮；
 * - 状态文案必须走本地化（天气显示「晴」而不是 sunny）。
 */
import { describe, expect, it } from "vitest";

import { describeControls, hexOf, hexToRgb, isDirectActionDomain } from "../src/domain/floorplan/controls";
import type { ControlDescriptor } from "../src/domain/floorplan/controls";

type State = { state?: string; attributes?: Record<string, unknown> };

function controlsOf(states: Record<string, State>, entityId: string): ControlDescriptor[] {
  return describeControls({ states }, entityId);
}

function ids(controls: ControlDescriptor[]): string[] {
  return controls.map((control) => control.id);
}

describe("describeControls — 不可用与只读", () => {
  it("实体不存在、不可用、状态为空都不画任何控件", () => {
    expect(controlsOf({}, "light.ghost")).toEqual([]);
    expect(controlsOf({ "light.a": { state: "unavailable" } }, "light.a")).toEqual([]);
    expect(controlsOf({ "light.a": { state: "" } }, "light.a")).toEqual([]);
    expect(controlsOf({ "light.a": {} }, "light.a")).toEqual([]);
  });

  it("天气只有一行状态说明，没有可点的按钮", () => {
    const controls = controlsOf(
      { "weather.home": { state: "sunny", attributes: { temperature: 21.6, humidity: 92 } } },
      "weather.home"
    );
    expect(controls).toHaveLength(1);
    expect(controls[0]?.kind).toBe("note");
    // 数值在 text 里，状况原文在 state 里（渲染层负责本地化）
    expect(controls[0]).toMatchObject({ id: "weather", text: "21.6° · 92%", state: "sunny" });
    expect(controls.some((control) => control.kind !== "note")).toBe(false);
  });

  it("未知域只给状态原文，不画按钮", () => {
    const controls = controlsOf({ "sensor.outside": { state: "15.6", attributes: { unit_of_measurement: "°C" } } }, "sensor.outside");
    expect(controls).toHaveLength(1);
    expect(controls[0]).toMatchObject({ kind: "note", id: "state", text: "", state: "15.6" });
  });
});

describe("describeControls — 灯", () => {
  it("只有开关的灯不画亮度 / 色温 / 颜色", () => {
    const controls = controlsOf({ "light.plain": { state: "on", attributes: { supported_color_modes: ["onoff"] } } }, "light.plain");
    expect(ids(controls)).toEqual(["power"]);
  });

  it("亮度灯给亮度滑杆，值换算成百分比", () => {
    const controls = controlsOf(
      { "light.dim": { state: "on", attributes: { supported_color_modes: ["brightness"], brightness: 102 } } },
      "light.dim"
    );
    const slider = controls.find((control) => control.id === "brightness");
    expect(slider?.kind).toBe("slider");
    expect(slider).toMatchObject({ value: 40, min: 1, max: 100, step: 1 });
    expect(slider?.kind === "slider" && slider.call(40)).toEqual({
      domain: "light",
      service: "turn_on",
      data: { brightness_pct: 40 }
    });
  });

  it("色温滑杆夹在实体上报的范围内", () => {
    const controls = controlsOf(
      {
        "light.ct": {
          state: "on",
          attributes: { supported_color_modes: ["color_temp"], color_temp_kelvin: 9000, min_color_temp_kelvin: 2000, max_color_temp_kelvin: 6500 }
        }
      },
      "light.ct"
    );
    const slider = controls.find((control) => control.id === "color_temp");
    expect(slider).toMatchObject({ min: 2000, max: 6500, step: 50, value: 6500 });
  });

  it("脏 rgb_color 回落成中性灰，解析不了的颜色不发请求", () => {
    const controls = controlsOf(
      { "light.rgb": { state: "on", attributes: { supported_color_modes: ["rgb"], rgb_color: "nope" } } },
      "light.rgb"
    );
    const color = controls.find((control) => control.id === "color");
    expect(color).toMatchObject({ kind: "color", value: "#c8c8c8" });
    expect(color?.kind === "color" && color.call("#ff3b30")).toEqual({
      domain: "light",
      service: "turn_on",
      data: { rgb_color: [255, 59, 48] }
    });
    expect(hexToRgb("#12")).toBeNull();
  });
});

describe("describeControls — 彩光灯的色温与状态圆", () => {
  it("彩光模式下色温滑杆标成未生效，状态圆用当前灯色", () => {
    const controls = controlsOf(
      {
        "light.color": {
          state: "on",
          attributes: {
            supported_color_modes: ["color_temp", "rgb"],
            color_mode: "rgb",
            color_temp_kelvin: 4268,
            min_color_temp_kelvin: 2700,
            max_color_temp_kelvin: 6500,
            rgb_color: [255, 20, 30],
            brightness: 128
          }
        }
      },
      "light.color"
    );
    expect(controls.find((control) => control.id === "color_temp")).toMatchObject({ kind: "slider", inactive: true, value: 4268 });
    expect(controls[0]).toMatchObject({ kind: "toggle", id: "power", tint: "rgb(255, 20, 30)" });
  });

  it("白光模式下色温滑杆照常生效，状态圆不着色", () => {
    const controls = controlsOf(
      {
        "light.warm": {
          state: "on",
          attributes: { supported_color_modes: ["color_temp"], color_mode: "color_temp", color_temp_kelvin: 3200, min_color_temp_kelvin: 2700, max_color_temp_kelvin: 6500 }
        }
      },
      "light.warm"
    );
    expect(controls.find((control) => control.id === "color_temp")).not.toHaveProperty("inactive");
    expect(controls[0]).not.toHaveProperty("tint");
  });
});

describe("describeControls — 窗帘 / 空调 / 媒体 / 风扇", () => {
  it("窗帘按 supported_features 位掩码给动作，没上报时兜底一个开关", () => {
    const full = controlsOf(
      { "cover.a": { state: "open", attributes: { supported_features: 1 | 2 | 4 | 8, current_position: 60 } } },
      "cover.a"
    );
    const actions = full.find((control) => control.id === "cover");
    expect(actions?.kind === "actions" && actions.actions.map((action) => action.id)).toEqual(["open", "close", "stop"]);
    expect(full.find((control) => control.id === "position")).toMatchObject({ value: 60, min: 0, max: 100 });

    const legacy = controlsOf({ "cover.b": { state: "open" } }, "cover.b");
    expect(ids(legacy)).toEqual(["power"]);
    expect(legacy[0]).toMatchObject({ kind: "toggle", on: true, call: { domain: "cover", service: "close_cover" } });
  });

  it("supported_features 是字符串 / undefined 时按无能力处理，不抛异常", () => {
    expect(() => controlsOf({ "cover.c": { state: "open", attributes: { supported_features: "15" } } }, "cover.c")).not.toThrow();
    expect(ids(controlsOf({ "cover.c": { state: "open", attributes: { supported_features: "15" } } }, "cover.c"))).toEqual(["power"]);
    expect(() => controlsOf({ "fan.c": { state: "on", attributes: { supported_features: -1 } } }, "fan.c")).not.toThrow();
  });

  it("空调多模式才画模式选择；有目标温度能力才画温度滑杆", () => {
    const controls = controlsOf(
      {
        "climate.a": {
          state: "heat",
          attributes: { hvac_modes: ["off", "heat", "cool"], supported_features: 1, min_temp: 16, max_temp: 30, temperature: 24 }
        }
      },
      "climate.a"
    );
    expect(ids(controls)).toEqual(["mode", "target_temp"]);
    const mode = controls.find((control) => control.id === "mode");
    expect(mode?.kind === "choice" && mode.options.map((option) => option.value)).toEqual(["off", "heat", "cool"]);
    expect(mode?.kind === "choice" && mode.call("cool")).toEqual({ domain: "climate", service: "set_hvac_mode", data: { hvac_mode: "cool" } });

    const readonly = controlsOf({ "climate.b": { state: "heat", attributes: { hvac_modes: ["heat"] } } }, "climate.b");
    expect(readonly).toHaveLength(1);
    expect(readonly[0]).toMatchObject({ kind: "note", id: "state", state: "heat" });
  });

  it("媒体播放中给暂停，正在待机给打开；音量换算成 0-1", () => {
    const playing = controlsOf(
      {
        "media_player.a": {
          state: "playing",
          attributes: { supported_features: 1 | 4 | 32 | 256 | 4096, media_title: "Song", media_artist: "Band", volume_level: 0.42 }
        }
      },
      "media_player.a"
    );
    expect(playing[0]).toMatchObject({ kind: "note", id: "now_playing", text: "Song · Band" });
    const transport = playing.find((control) => control.id === "transport");
    expect(transport?.kind === "actions" && transport.actions.map((action) => action.id)).toEqual(["pause", "next", "stop", "off"]);
    const volume = playing.find((control) => control.id === "volume");
    expect(volume).toMatchObject({ value: 42 });
    expect(volume?.kind === "slider" && volume.call(42)).toEqual({
      domain: "media_player",
      service: "volume_set",
      data: { volume_level: 0.42 }
    });
  });

  it("风扇有调速能力才画转速滑杆", () => {
    expect(ids(controlsOf({ "fan.a": { state: "on", attributes: { supported_features: 1, percentage: 66 } } }, "fan.a"))).toEqual([
      "power",
      "speed"
    ]);
    expect(ids(controlsOf({ "fan.b": { state: "on" } }, "fan.b"))).toEqual(["power"]);
  });
});

describe("describeControls — 门锁 / 按钮 / 情景 / 摄像头", () => {
  it("门锁按当前状态给相反的服务", () => {
    expect(controlsOf({ "lock.a": { state: "locked" } }, "lock.a")[0]).toMatchObject({
      kind: "toggle",
      id: "lock",
      on: true,
      call: { domain: "lock", service: "unlock" }
    });
    expect(controlsOf({ "lock.b": { state: "unlocked" } }, "lock.b")[0]).toMatchObject({
      on: false,
      call: { domain: "lock", service: "lock" }
    });
  });

  it("input_button 发 input_button.press（不是 button.press）", () => {
    const button = controlsOf({ "button.a": { state: "2026-01-01" } }, "button.a");
    const inputButton = controlsOf({ "input_button.a": { state: "2026-01-01" } }, "input_button.a");
    expect(button[0]?.kind === "actions" && button[0].actions[0]?.call).toEqual({ domain: "button", service: "press" });
    expect(inputButton[0]?.kind === "actions" && inputButton[0].actions[0]?.call).toEqual({ domain: "input_button", service: "press" });
  });

  it("自动化用 trigger，情景 / 脚本用 turn_on", () => {
    const call = (entityId: string) => {
      const first = controlsOf({ [entityId]: { state: "off" } }, entityId)[0];
      return first?.kind === "actions" ? first.actions[0]?.call : null;
    };
    expect(call("scene.a")).toEqual({ domain: "scene", service: "turn_on" });
    expect(call("script.a")).toEqual({ domain: "script", service: "turn_on" });
    expect(call("automation.a")).toEqual({ domain: "automation", service: "trigger" });
  });

  it("摄像头快照带访问令牌", () => {
    const controls = controlsOf({ "camera.a": { state: "idle", attributes: { access_token: "abc/def" } } }, "camera.a");
    expect(controls[0]).toMatchObject({ kind: "camera", id: "snapshot", src: "/api/camera_proxy/camera.a?token=abc%2Fdef" });
  });
});

describe("hexOf / isDirectActionDomain", () => {
  it("hexOf 归一化数组与字符串，脏数据回落中性灰", () => {
    expect(hexOf([255, 59, 48])).toBe("#ff3b30");
    expect(hexOf("#FF3B30")).toBe("#ff3b30");
    expect(hexOf([300, -5, 12.6])).toBe("#ff000d");
    expect(hexOf(undefined)).toBe("#c8c8c8");
    expect(hexOf([1, 2])).toBe("#c8c8c8");
  });

  it("情景 / 脚本 / 自动化点一下直接执行", () => {
    expect(isDirectActionDomain("scene.a")).toBe(true);
    expect(isDirectActionDomain("script.a")).toBe(true);
    expect(isDirectActionDomain("automation.a")).toBe(true);
    expect(isDirectActionDomain("light.a")).toBe(false);
    expect(isDirectActionDomain("")).toBe(false);
  });
});
