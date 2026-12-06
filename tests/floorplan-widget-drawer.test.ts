import { describe, expect, it } from "vitest";

import {
  EMPTY_WIDGET_DATA,
  mediaActions,
  relativeTime,
  renderWidgetDrawer,
  type WidgetData,
  type WidgetDrawerState,
  type WidgetTab
} from "../src/features/floorplan/components/widget-drawer";
import type { HomeAssistant } from "../src/types";

const hass = { states: {}, locale: { language: "zh-Hans" } } as unknown as HomeAssistant;

const NOOP_HANDLERS = {
  onClose: () => undefined,
  onTab: () => undefined,
  onRefresh: () => undefined,
  onCall: () => undefined,
  onMoreInfo: () => undefined,
  onOpenHistory: () => undefined
};

/**
 * 把 Lit 模板摊平成一段可断言的源码字符串。
 *
 * 直接 String(template.values) 会炸（ref / nothing 是 Symbol），也不需要真的建 DOM：
 * 抽屉是纯展示组件，只要"该出现的类名 / 文案 / 服务名出现在渲染结果里"就能守住回归，
 * 而解模板树会把测试和 lit 的内部实现绑在一起。嵌套模板递归展开，事件处理器与指令丢掉。
 */
function flatten(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(flatten).join("");
  if (typeof value === "object") {
    const template = value as { strings?: readonly string[]; values?: readonly unknown[] };
    if (Array.isArray(template.strings) && Array.isArray(template.values)) {
      return template.strings.reduce(
        (text, chunk, index) => text + chunk + flatten(template.values?.[index]),
        ""
      );
    }
  }
  // 函数（事件处理器）、Symbol（ref / nothing）、其余对象：与内容断言无关
  return "";
}

function sourceOf(tab: WidgetTab, data: Partial<WidgetData> = {}, extra: Partial<WidgetDrawerState> = {}): string {
  return flatten(
    renderWidgetDrawer(
      hass,
      {
        tab,
        data: { ...EMPTY_WIDGET_DATA, ...data },
        loading: false,
        cameraStamp: 1,
        error: null,
        ...extra
      },
      NOOP_HANDLERS
    )
  );
}

describe("相对时间", () => {
  const now = Date.parse("2026-12-05T12:00:00+00:00");

  it("一分钟内是「刚刚」", () => {
    expect(relativeTime(hass, "2026-12-05T11:59:30+00:00", now)).toBe("刚刚");
  });

  it("一小时内按分钟算", () => {
    expect(relativeTime(hass, "2026-12-05T11:48:00+00:00", now)).toBe("12 分钟前");
  });

  it("超过一小时按小时算", () => {
    expect(relativeTime(hass, "2026-12-05T09:30:00+00:00", now)).toBe("2 小时前");
  });

  it("未来时间（时钟偏差）不出现负数", () => {
    expect(relativeTime(hass, "2026-12-05T12:05:00+00:00", now)).toBe("刚刚");
  });

  it("脏时间返回空串，不显示 Invalid Date", () => {
    expect(relativeTime(hass, "not-a-date", now)).toBe("");
    expect(relativeTime(hass, "", now)).toBe("");
  });
});

describe("挂件抽屉骨架", () => {
  it("五个页签都在", () => {
    const source = sourceOf("weather");
    expect(source).toContain("data-widget-tab");
    for (const tab of ["weather", "media", "cameras", "energy", "events"]) {
      expect(source).toContain(tab);
    }
  });

  it("载入中与错误条都会画", () => {
    const source = sourceOf("weather", {}, { loading: true, error: "出错了" });
    expect(source).toContain("fp-widgets-loading");
    expect(source).toContain("fp-widgets-error");
    expect(source).toContain("出错了");
  });

  it("没数据时每个页签都给出引导文案，而不是空白", () => {
    expect(sourceOf("weather")).toContain("fp-widgets-empty");
    expect(sourceOf("media")).toContain("fp-widgets-empty");
    expect(sourceOf("cameras")).toContain("fp-widgets-empty");
    expect(sourceOf("energy")).toContain("fp-widgets-empty");
    expect(sourceOf("events")).toContain("fp-widgets-empty");
  });
});

describe("天气页", () => {
  const weather = {
    entityId: "weather.home",
    name: "家",
    condition: "sunny",
    temperature: 21.6,
    humidity: 92,
    windSpeed: 3.4,
    feelsLike: null,
    pressure: null,
    pressureUnit: "hPa",
    unit: "°C"
  };

  it("实况与预报都画出来", () => {
    const source = sourceOf("weather", {
      weather,
      forecast: [{ datetime: "2026-12-06T12:00:00+00:00", condition: "rainy", high: 18, low: 9, precipitation: 60 }]
    });
    expect(source).toContain("fp-weather-temp");
    expect(source).toContain("21.6");
    expect(source).toContain("fp-forecast");
    expect(source).toContain("fp-forecast-rain");
  });

  it("没有数值时不画湿度 / 风速胶囊", () => {
    const source = sourceOf("weather", {
      weather: { ...weather, temperature: null, humidity: null, windSpeed: null }
    });
    expect(source).toContain("fp-weather-temp");
    expect(source).not.toContain("fp-weather-fact");
    expect(source).not.toContain("fp-forecast");
  });

  it("降水概率为 0 时不显示 0%", () => {
    const source = sourceOf("weather", {
      weather,
      forecast: [{ datetime: "2026-12-06T12:00:00+00:00", condition: "sunny", high: 18, low: 9, precipitation: 0 }]
    });
    expect(source).not.toContain("fp-forecast-rain");
  });
});

describe("正在播放页", () => {
  const playing = {
    entityId: "media_player.a",
    name: "客厅",
    state: "playing",
    title: "晴天",
    artist: "周杰伦",
    album: "叶惠美",
    picture: "/api/media_player_proxy/media_player.a",
    playing: true,
    volume: 42,
    canToggle: true,
    canNext: true,
    canPrev: true,
    canVolume: true,
    position: 90,
    duration: 269,
    positionAt: "2026-12-06T08:00:00+00:00"
  };

  it("播放中给暂停、上一首、下一首", () => {
    const source = sourceOf("media", { media: [playing] });
    expect(source).toContain("fp-media");
    expect(source).toContain("is-playing");
    expect(source).toContain("data-media-action=prev");
    expect(source).toContain("data-media-action=toggle");
    expect(source).toContain("data-media-action=next");
    expect(mediaActions(hass, playing).map((action) => action.service)).toEqual([
      "media_previous_track",
      "media_pause",
      "media_next_track"
    ]);
  });

  it("已暂停时给播放按钮，且没有 is-playing", () => {
    const paused = { ...playing, state: "paused", playing: false };
    expect(sourceOf("media", { media: [paused] })).not.toContain("is-playing");
    expect(mediaActions(hass, paused).map((action) => action.service)).toEqual([
      "media_previous_track",
      "media_play",
      "media_next_track"
    ]);
  });

  it("没有上一首 / 下一首能力时不画对应按钮", () => {
    const limited = { ...playing, canPrev: false, canNext: false };
    const source = sourceOf("media", { media: [limited] });
    expect(source).not.toContain("data-media-action=prev");
    expect(source).not.toContain("data-media-action=next");
    expect(source).toContain("data-media-action=toggle");
    expect(mediaActions(hass, limited)).toHaveLength(1);
  });

  it("播放与暂停都不支持时不画主按钮（点了 HA 会回 service_validation_error）", () => {
    const readOnly = { ...playing, canToggle: false, canPrev: false, canNext: false };
    const source = sourceOf("media", { media: [readOnly] });
    expect(source).not.toContain("data-media-action=toggle");
    expect(mediaActions(hass, readOnly)).toEqual([]);
  });

  it("没有封面时用占位块", () => {
    expect(sourceOf("media", { media: [{ ...playing, picture: null }] })).toContain("fp-media-art is-blank");
  });
});

describe("能源页", () => {
  it("没有统计时显示「暂无统计」而不是 0", () => {
    const source = sourceOf("energy", {
      energy: [{ entityId: "sensor.p", name: "整机功率", kind: "power", value: 320, unit: "W", available: true }],
      energyToday: null
    });
    expect(source).toContain("暂无统计");
    expect(source).toContain("fp-energy-bar");
  });

  it("有统计时画数值与单位", () => {
    const source = sourceOf("energy", {
      energy: [{ entityId: "sensor.e", name: "今日用电", kind: "energy", value: 12.5, unit: "kWh", available: true }],
      energyToday: 4.25
    });
    expect(source).toContain("4.3 kWh");
    expect(source).not.toContain("暂无统计");
  });

  it("失联的传感器显示「已失联」而不是数值", () => {
    const source = sourceOf("energy", {
      energy: [{ entityId: "sensor.p", name: "整机功率", kind: "power", value: 0, unit: "W", available: false }]
    });
    expect(source).toContain("已失联");
    expect(source).toContain("is-offline");
  });

  it("条形图宽度按组内最大值归一", () => {
    const source = sourceOf("energy", {
      energy: [
        { entityId: "sensor.p1", name: "A", kind: "power", value: 100, unit: "W", available: true },
        { entityId: "sensor.p2", name: "B", kind: "power", value: 200, unit: "W", available: true }
      ]
    });
    expect(source).toContain("--fp-energy:50%");
    expect(source).toContain("--fp-energy:100%");
  });
});

describe("历史事件页", () => {
  it("有实体 id 的条目是按钮，没有的是静态行", () => {
    const source = sourceOf("events", {
      events: [
        { when: "2026-12-05T11:00:00+00:00", name: "客厅灯", message: "打开", entityId: "light.living", state: "on" },
        { when: "2026-12-05T10:00:00+00:00", name: "系统", message: "重启", entityId: null, state: null }
      ]
    });
    expect(source).toContain("data-event");
    expect(source).toContain("is-static");
    expect(source).toContain("fp-events-foot");
  });

  it("状态有词条就显示译文", () => {
    const localized = sourceOf("events", {
      events: [{ when: "2026-12-05T11:00:00+00:00", name: "门锁", message: "已上锁", entityId: "lock.a", state: "locked" }]
    });
    expect(localized).toContain("已锁定");
    expect(localized).not.toContain("已上锁");
  });

  it("状态没有词条（数值类实体）退回 message，不显示裸数字", () => {
    const fallback = sourceOf("events", {
      events: [{ when: "2026-12-05T11:00:00+00:00", name: "传感器", message: "读数变化", entityId: "sensor.a", state: "12.5" }]
    });
    expect(fallback).toContain("读数变化");
    expect(fallback).not.toContain("12.5");
  });

  it("状态与 message 都空时留空，不显示 undefined", () => {
    const empty = sourceOf("events", {
      events: [{ when: "2026-12-05T11:00:00+00:00", name: "x", message: "", entityId: null, state: null }]
    });
    expect(empty).not.toContain("undefined");
  });
});

describe("摄像头页", () => {
  it("快照地址原样使用（含破缓存戳）", () => {
    const source = sourceOf("cameras", {
      cameras: [{ entityId: "camera.a", name: "门厅", src: "/api/camera_proxy/camera.a?_t=99", available: true }]
    });
    expect(source).toContain("fp-camera-grid");
    expect(source).toContain("_t=99");
  });
});
