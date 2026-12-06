import { describe, expect, it } from "vitest";

import { entityReadingText, entityStateText, localizeLanguage, stateText } from "../src/shared/i18n/index";
import type { HomeAssistant } from "../src/types";

function hassWithLanguage(language: string): HomeAssistant {
  return { states: {}, locale: { language } } as HomeAssistant;
}

describe("i18n locale handling", () => {
  it("treats Home Assistant Chinese locale variants as Chinese", () => {
    expect(localizeLanguage("zh-CN", "state.playing")).toBe("播放中");
    expect(localizeLanguage("zh_CN", "state.locked")).toBe("已锁定");
    expect(localizeLanguage("zh_Hans", "state.not_home")).toBe("离家");
    expect(localizeLanguage("zh-Hant", "state.unlocked")).toBe("未锁定");
  });

  it("localizes entity states through hass locale variants", () => {
    expect(stateText(hassWithLanguage("zh_CN"), "playing")).toBe("播放中");
    expect(stateText(hassWithLanguage("zh_CN"), "sunny")).toBe("晴");
    expect(stateText(hassWithLanguage("zh_CN"), "cool")).toBe("制冷");
    expect(stateText(hassWithLanguage("zh_CN"), "online")).toBe("在线");
    expect(stateText(hassWithLanguage("zh_CN"), "ok")).toBe("正常");
    expect(stateText(hassWithLanguage("en"), "playing")).toBe("Playing");
  });
});

describe("实体状态文案", () => {
  it("场景、按钮这类没有状态可说的实体不显示状态，脚本和自动化说人话", () => {
    const hass = hassWithLanguage("zh-Hans");
    expect(entityStateText(hass, { domain: "scene", state: "2026-12-05T10:00:00.000Z" })).toBe("");
    expect(entityStateText(hass, { domain: "button", state: "unknown" })).toBe("");
    expect(entityStateText(hass, { domain: "schedule", state: "on" })).toBe("");
    expect(entityStateText(hass, { domain: "script", state: "on" })).toBe("运行中");
    expect(entityStateText(hass, { domain: "script", state: "off" })).toBe("");
    expect(entityStateText(hass, { domain: "automation", state: "off" })).toBe("未启用");
    expect(entityStateText(hass, { domain: "light", state: "on" })).toBe("开启");
  });

  it("补齐温控双模式，传感器读数带单位", () => {
    const zh = hassWithLanguage("zh-Hans");
    expect(entityStateText(zh, { domain: "climate", state: "heat_cool" })).toBe("制冷制热");
    expect(entityStateText(hassWithLanguage("en"), { domain: "climate", state: "heat_cool" })).toBe("Heat / cool");
    expect(entityReadingText(zh, { domain: "sensor", state: "23.4", attributes: { unit_of_measurement: "°C" } })).toBe("23.4°C");
    expect(entityReadingText(zh, { domain: "sensor", state: "42", attributes: {} })).toBe("42");
    expect(entityReadingText(zh, { domain: "sensor", state: "unknown", attributes: { unit_of_measurement: "°C" } })).toBe("未知");
    expect(entityReadingText(zh, { domain: "light", state: "on", attributes: { unit_of_measurement: "lm" } })).toBe("开启");
  });
});
