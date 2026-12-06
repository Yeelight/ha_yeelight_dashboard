import { describe, expect, it } from "vitest";

import { EN_WIDGET } from "../src/shared/i18n/locales/en/widget";
import { ZH_WIDGET } from "../src/shared/i18n/locales/zh/widget";
import { EN_CONTROL } from "../src/shared/i18n/locales/en/control";
import { ZH_CONTROL } from "../src/shared/i18n/locales/zh/control";
import { EN_FLOORPLAN } from "../src/shared/i18n/locales/en/floorplan";
import { ZH_FLOORPLAN } from "../src/shared/i18n/locales/zh/floorplan";
import { EN, ZH } from "../src/shared/i18n/translations";
import { localizeLanguage } from "../src/shared/i18n/index";
import { WIDGET_TABS } from "../src/features/floorplan/components/widget-drawer";

describe("i18n 命名空间键集一致", () => {
  it("widget 的中英键集合相同", () => {
    expect(Object.keys(ZH_WIDGET).sort()).toEqual(Object.keys(EN_WIDGET).sort());
  });

  it("control 的中英键集合相同", () => {
    expect(Object.keys(ZH_CONTROL).sort()).toEqual(Object.keys(EN_CONTROL).sort());
  });

  it("floorplan 的中英键集合相同", () => {
    expect(Object.keys(ZH_FLOORPLAN).sort()).toEqual(Object.keys(EN_FLOORPLAN).sort());
  });
});

describe("i18n 汇总表", () => {
  it("EN / ZH 都接进了 widget 与 control 命名空间", () => {
    for (const key of Object.keys(EN_WIDGET)) expect(EN).toHaveProperty(key);
    for (const key of Object.keys(ZH_WIDGET)) expect(ZH).toHaveProperty(key);
    for (const key of Object.keys(EN_CONTROL)) expect(EN).toHaveProperty(key);
    for (const key of Object.keys(ZH_CONTROL)) expect(ZH).toHaveProperty(key);
  });

  it("EN / ZH 汇总后的键集合相同（漏接一个命名空间就会在这里红）", () => {
    expect(Object.keys(ZH).sort()).toEqual(Object.keys(EN).sort());
  });
});

describe("widget 文案", () => {
  it("每个页签都有对应文案，且能本地化出非空文本", () => {
    for (const tab of WIDGET_TABS) {
      const zh = localizeLanguage("zh-Hans", `widget.${tab}` as never);
      const en = localizeLanguage("en", `widget.${tab}` as never);
      expect(zh).not.toBe("");
      expect(zh).not.toBe(`widget.${tab}`);
      expect(en).not.toBe("");
      expect(en).not.toBe(`widget.${tab}`);
    }
  });

  it("带占位符的文案会插值", () => {
    expect(localizeLanguage("zh-Hans", "widget.minutes_ago" as never, { count: 12 })).toBe("12 分钟前");
    expect(localizeLanguage("en", "widget.events_window" as never, { hours: 6 })).toBe("Last 6 hours");
  });
});
