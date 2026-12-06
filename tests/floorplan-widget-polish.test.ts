import { describe, expect, it, vi } from "vitest";

import { floorMiniPath } from "../src/features/floorplan/components/geometry-card";
import { declutterY, renderFloorplan2d, type MarkBox } from "../src/features/floorplan/components/plan-2d";
import {
  EMPTY_WIDGET_DATA,
  WIDGET_TABS,
  energyBarPercents,
  energyFromBase,
  eventIcon,
  formatClock,
  formatDuration,
  forecastRange,
  forecastScale,
  mediaProgress,
  nextTabIndex,
  panelHasData,
  renderWidgetDrawer,
  sliderValue,
  sumPower,
  type WidgetData,
  type WidgetDrawerState,
  type WidgetTab
} from "../src/features/floorplan/components/widget-drawer";
import type { EnergyItem, ForecastDay, MediaItem } from "../src/domain/floorplan/widgets";
import { energyBase, fetchEnergyToday } from "../src/domain/floorplan/widgets";
import type { FloorplanGeometryLayer } from "../src/domain/floorplan/types";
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

/** 与 floorplan-widget-drawer.test.ts 同一套摊平：只拼字符串 / 数字 / 布尔，事件处理器丢掉。 */
function flatten(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(flatten).join("");
  if (typeof value === "object") {
    const template = value as { strings?: readonly string[]; values?: readonly unknown[] };
    if (Array.isArray(template.strings) && Array.isArray(template.values)) {
      return template.strings.reduce((text, chunk, index) => text + chunk + flatten(template.values?.[index]), "");
    }
  }
  return "";
}

function sourceOf(
  tab: WidgetTab,
  data: Partial<WidgetData> = {},
  extra: Partial<WidgetDrawerState> = {},
  handlers: Record<string, unknown> = NOOP_HANDLERS
): string {
  return flatten(
    renderWidgetDrawer(
      hass,
      { tab, data: { ...EMPTY_WIDGET_DATA, ...data }, loading: false, cameraStamp: 1, error: null, ...extra },
      handlers as never
    )
  );
}

const media: MediaItem = {
  entityId: "media_player.a",
  name: "客厅",
  state: "playing",
  title: "晴天",
  artist: "周杰伦",
  album: "",
  picture: null,
  playing: true,
  volume: 42,
  canToggle: true,
  canNext: true,
  canPrev: true,
  canVolume: true,
  position: 30,
  duration: 240,
  positionAt: "2026-12-06T08:00:00.000Z"
};

const power = (entityId: string, value: number, unit = "W"): EnergyItem => ({
  entityId,
  name: entityId,
  kind: "power",
  value,
  unit,
  available: true
});

describe("页签键盘导航与 ARIA", () => {
  it("方向键循环、Home / End 跳首尾、非导航键 -1", () => {
    expect(nextTabIndex(0, "ArrowLeft", 5)).toBe(4);
    expect(nextTabIndex(4, "ArrowRight", 5)).toBe(0);
    expect(nextTabIndex(1, "ArrowRight", 5)).toBe(2);
    expect(nextTabIndex(1, "ArrowDown", 5)).toBe(2);
    expect(nextTabIndex(1, "ArrowUp", 5)).toBe(0);
    expect(nextTabIndex(3, "Home", 5)).toBe(0);
    expect(nextTabIndex(3, "End", 5)).toBe(4);
    expect(nextTabIndex(3, "Tab", 5)).toBe(-1);
    expect(nextTabIndex(0, "ArrowRight", 0)).toBe(-1);
  });

  it("tablist / tab / tabpanel 语义齐全，选中页签 tabindex 0、其余 -1，aria-controls 指向面板", () => {
    const source = sourceOf("media", { media: [media] }, { domId: "fp-widgets-3" });
    // 摊平后的绑定属性没有引号（lit 解析时把表达式两侧的引号吃掉了），静态属性有
    expect(source).toContain('role="tablist"');
    expect(source).toContain('role="tabpanel"');
    expect(source).toContain("id=fp-widgets-3-panel");
    expect(source).toContain("aria-labelledby=fp-widgets-3-tab-media");
    expect(source).toContain("--fp-tab-index:1");
    // 选中页签可聚焦，其它页签 -1（roving tabindex）
    expect(source).toMatch(/class="fp-widgets-tab on"\s+id=fp-widgets-3-tab-media\s+role="tab"\s+data-widget-tab=media[\s\S]*?tabindex=0\s/);
    expect(source).toMatch(/id=fp-widgets-3-tab-weather\s+role="tab"[\s\S]*?tabindex=-1\s/);
    for (const tab of WIDGET_TABS) expect(source).toContain(`data-widget-tab=${tab}`);
  });

  it("每个页签 aria-selected 与当前页一致", () => {
    const source = sourceOf("energy");
    expect(source).toMatch(/id=fp-widgets-tab-energy[^>]*aria-selected=true/);
    expect(source).toMatch(/id=fp-widgets-tab-weather[^>]*aria-selected=false/);
  });
});

describe("骨架屏 / 空态 / 错误态", () => {
  it("当前页签无数据且在载入 → 画骨架，不画空态", () => {
    for (const tab of WIDGET_TABS) {
      const source = sourceOf(tab, {}, { loading: true });
      expect(source).toContain("fp-widgets-loading");
      expect(source).toContain("fp-skeleton");
      expect(source).not.toContain("fp-widgets-empty");
    }
  });

  it("已有数据时刷新不打断：不画骨架，但刷新按钮转圈", () => {
    const source = sourceOf("media", { media: [media] }, { loading: true });
    expect(source).not.toContain("fp-skeleton");
    expect(source).toContain("is-busy");
    expect(source).toContain("晴天");
  });

  it("panelHasData 按页签判断", () => {
    expect(panelHasData("weather", EMPTY_WIDGET_DATA)).toBe(false);
    expect(panelHasData("media", { ...EMPTY_WIDGET_DATA, media: [media] })).toBe(true);
    expect(panelHasData("events", { ...EMPTY_WIDGET_DATA, events: [] })).toBe(false);
  });

  it("空态有图标 + 标题 + 提示三层", () => {
    const source = sourceOf("cameras");
    expect(source).toContain("fp-widgets-empty-icon");
    expect(source).toContain("fp-widgets-empty-title");
    expect(source).toContain("还没有摄像头");
    expect(source).toContain("fp-widgets-empty-hint");
  });

  it("错误条带 role=alert 与图标；只有宿主给了关闭处理器才画关闭按钮", () => {
    const plain = sourceOf("weather", {}, { error: "出错了" });
    expect(plain).toContain('role="alert"');
    expect(plain).toContain("出错了");
    expect(plain).not.toContain("data-widget-dismiss");
    const dismissable = sourceOf("weather", {}, { error: "出错了" }, { ...NOOP_HANDLERS, onDismissError: () => undefined });
    expect(dismissable).toContain("data-widget-dismiss");
  });

  it("关闭中加 is-closing 并 inert", () => {
    const source = sourceOf("weather", {}, { closing: true });
    expect(source).toContain("fp-widgets is-closing");
    expect(source).toContain("inert");
  });
});

describe("天气预报范围条与事实瓦片", () => {
  const days: ForecastDay[] = [
    { datetime: "2026-12-06T12:00:00+00:00", condition: "sunny", high: 18, low: 9, precipitation: 10 },
    { datetime: "2026-12-07T12:00:00+00:00", condition: "rainy", high: 12, low: 6, precipitation: 60 },
    { datetime: "2026-12-08T12:00:00+00:00", condition: "sunny", high: null, low: null, precipitation: null }
  ];

  it("刻度取全期最低 / 最高；差距太小撑到 4°", () => {
    expect(forecastScale(days)).toEqual({ min: 6, max: 18 });
    expect(forecastScale([{ ...days[0], high: 10, low: 9 }])).toEqual({ min: 7.5, max: 11.5 });
    expect(forecastScale([])).toEqual({ min: 0, max: 4 });
  });

  it("范围条按刻度定位，最小 6% 宽，缺高低温不画", () => {
    expect(forecastRange(days[0], { min: 6, max: 18 })).toEqual({ left: 25, width: 75 });
    expect(forecastRange(days[1], { min: 6, max: 18 })).toEqual({ left: 0, width: 50 });
    expect(forecastRange({ ...days[0], low: 17.9, high: 18 }, { min: 6, max: 18 })).toEqual({ left: 99.2, width: 0.8 });
    expect(forecastRange(days[2], { min: 6, max: 18 })).toEqual({ left: 0, width: 0 });
  });

  it("渲染出范围条与高温值，降水为 0 不画雨量", () => {
    const weather = {
      entityId: "weather.home",
      name: "家",
      condition: "sunny",
      temperature: 21.6,
      humidity: 92,
      windSpeed: 3.4,
      feelsLike: 20.1,
      pressure: 1013,
      pressureUnit: "hPa",
      unit: "°C"
    };
    const source = sourceOf("weather", { weather, forecast: days });
    expect(source).toContain("fp-forecast-bar");
    expect(source).toContain("--fp-lo:25%;--fp-hi:75%");
    expect(source).toContain("fp-forecast-hi");
    expect(source).toContain("体感");
    expect(source).toContain("气压");
    expect(source).toContain("1013");
    // 第三天缺高低温度：高温位给占位，不出现 NaN / undefined
    expect(source).not.toContain("NaN");
    expect(source).not.toContain("undefined");
  });
});

describe("媒体进度 / 时长 / 音量", () => {
  it("播放中按 positionAt 往后推算；暂停不推算；没时长返回 null", () => {
    const now = Date.parse("2026-12-06T08:00:30.000Z");
    expect(mediaProgress(media, now)).toBeCloseTo(0.25, 5);
    expect(mediaProgress({ ...media, playing: false }, now)).toBeCloseTo(0.125, 5);
    expect(mediaProgress({ ...media, duration: null }, now)).toBeNull();
    expect(mediaProgress({ ...media, positionAt: "垃圾" }, now)).toBeCloseTo(0.125, 5);
    // 推过头不越界
    expect(mediaProgress(media, now + 10 * 60_000)).toBe(1);
  });

  it("时长格式化 m:ss / h:mm:ss，负数按 0", () => {
    expect(formatDuration(185)).toBe("3:05");
    expect(formatDuration(3723)).toBe("1:02:03");
    expect(formatDuration(-5)).toBe("0:00");
    expect(formatClock(Date.parse("2026-12-06T08:05:00"))).toMatch(/\d{1,2}:05/);
    expect(formatClock(Number.NaN)).toBe("");
  });

  it("画进度条、时长与原生 ha-slider；没音量能力不画音量行", () => {
    // 渲染按真实时钟往后推算播放进度。夹具从 08:00:00 起播、已播 30 秒，
    // 不把表拨回起播那一刻的话，过了 08:00 已播时间就不再是 0:30，这条用例会按时刻忽红忽绿
    //（2026-12-06 16:02 之后它就红了）。
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.parse(media.positionAt ?? ""));
    try {
      const source = sourceOf("media", { media: [media] });
      expect(source).toContain("fp-media-progress");
      expect(source).toContain("0:30");
      expect(source).toContain("4:00");
      expect(source).toContain("ha-slider");
      expect(source).toContain("data-media-volume");
      const silent = sourceOf("media", { media: [{ ...media, canVolume: false, volume: null, duration: null }] });
      expect(silent).not.toContain("ha-slider");
      expect(silent).not.toContain("fp-media-progress");
    } finally {
      clock.mockRestore();
    }
  });

  it("完全不可控的播放器标成只读并给详情入口", () => {
    const source = sourceOf("media", { media: [{ ...media, canToggle: false, canNext: false, canPrev: false, canVolume: false }] });
    expect(source).toContain("is-readonly");
    expect(source).toContain("仅查看");
    // 没有任何可控能力时，封面按钮就是详情入口
    expect(source).toContain("fp-media-art-button");
  });

  it("sliderValue 认 number / 数字字符串，脏值 null", () => {
    expect(sliderValue({ target: { value: 42 } } as unknown as Event)).toBe(42);
    expect(sliderValue({ target: { value: "130" } } as unknown as Event)).toBe(100);
    expect(sliderValue({ target: { value: "" } } as unknown as Event)).toBeNull();
    expect(sliderValue({ target: null } as unknown as Event)).toBeNull();
  });
});

describe("摄像头状态与快照时间", () => {
  const camera = { entityId: "camera.door", name: "门口", src: "/api/camera_proxy/camera.door?token=t", available: true };

  it("默认加载中：占位 + 快照时间", () => {
    const source = sourceOf("cameras", { cameras: [camera] });
    expect(source).toContain("fp-camera is-loading");
    expect(source).toContain("快照加载中");
    expect(source).toContain("fp-camera-time");
  });

  it("加载失败换成失败占位，加载成功隐藏占位", () => {
    const failed = sourceOf("cameras", { cameras: [camera] }, { cameraStatus: { "camera.door": "error" } });
    expect(failed).toContain("fp-camera is-error");
    expect(failed).toContain("快照不可用");
    const ok = sourceOf("cameras", { cameras: [camera] }, { cameraStatus: { "camera.door": "ok" } });
    expect(ok).toContain("fp-camera is-ok");
  });
});

describe("能源量纲归一", () => {
  it("energyBase 把 kW / Wh / MJ 折成基本单位，认不出返回 null", () => {
    expect(energyBase(1.5, "kW", "power")).toBe(1500);
    expect(energyBase(500, "Wh", "energy")).toBe(0.5);
    expect(energyBase(3.6, "MJ", "energy")).toBeCloseTo(1, 5);
    expect(energyBase(1, "BTU", "power")).toBeNull();
    expect(energyBase(Number.NaN, "W", "power")).toBeNull();
  });

  it("条形按归一后的值比较：0.5 kW 的空调是 60 W 灯的满格", () => {
    const items = [power("sensor.ac", 0.5, "kW"), power("sensor.lamp", 60), power("sensor.dead", 0, "W")];
    const dead = { ...items[2], available: false };
    expect(energyBarPercents([items[0], items[1], dead])).toEqual([100, 12, 0]);
  });

  it("当前功率合计 ≥1000 W 显示 kW", () => {
    expect(sumPower([power("sensor.a", 0.5, "kW"), power("sensor.b", 700)])).toEqual({ value: 1.2, unit: "kW" });
    expect(sumPower([power("sensor.a", 320)])).toEqual({ value: 320, unit: "W" });
    expect(sumPower([{ ...power("sensor.a", 1), kind: "energy", unit: "kWh" }])).toBeNull();
  });

  it("今日累计换到传感器自己的单位", () => {
    expect(energyFromBase(1.5, "kWh")).toEqual({ value: 1.5, unit: "kWh" });
    expect(energyFromBase(0.5, "Wh")).toEqual({ value: 500, unit: "Wh" });
    expect(energyFromBase(2, "??")).toEqual({ value: 2, unit: "kWh" });
  });

  it("今日能耗混单位时先折成 kWh 再相加", async () => {
    const callWS = async () => ({ "sensor.kwh": [{ change: 1.5 }], "sensor.wh": [{ change: 500 }] });
    const hass = { states: {}, callWS } as unknown as HomeAssistant;
    await expect(fetchEnergyToday(hass, ["sensor.kwh", "sensor.wh"], { "sensor.kwh": "kWh", "sensor.wh": "Wh" })).resolves.toBe(2);
    // 不传单位表：退回原来的直接相加
    await expect(fetchEnergyToday(hass, ["sensor.kwh", "sensor.wh"])).resolves.toBe(501.5);
  });

  it("渲染出今日 / 当前功率两张统计卡", () => {
    const source = sourceOf("energy", { energy: [power("sensor.ac", 0.5, "kW")], energyToday: 1.5 });
    expect(source).toContain("fp-energy-summary");
    expect(source).toContain("当前功率");
    expect(source).toContain("500 W");
  });
});

describe("历史事件图标", () => {
  it("按域给图标，未知域与空 id 有兜底", () => {
    expect(eventIcon("light.ceiling")).toBe("mdi:lightbulb-outline");
    expect(eventIcon("person.alice")).toBe("mdi:account-outline");
    expect(eventIcon("binary_sensor.door")).toBe("mdi:motion-sensor");
    expect(eventIcon("cover.garage")).toBe("mdi:curtains");
    expect(eventIcon("iot.thing")).toBe("mdi:circle-small");
    expect(eventIcon(null)).toBe("mdi:bell-outline");
  });

  it("条目带域图标与两行结构，长名字有 title 全文", () => {
    const event = { when: "2026-12-06T07:58:10+00:00", name: "客厅吸顶灯", entityId: "light.ceiling", state: "on", message: "" };
    const source = sourceOf("events", { events: [event] });
    expect(source).toContain("fp-event-icon");
    expect(source).toContain("mdi:lightbulb");
    expect(source).toContain("fp-event-body");
    expect(source).toContain("title=客厅吸顶灯");
  });
});

describe("楼层缩略轮廓", () => {
  const layer = {
    docFloorId: "f1",
    haFloorId: null,
    haFloorName: null,
    ceilingHeight: 2.8,
    rooms: [
      {
        roomId: "r1",
        name: "客厅",
        areaId: null,
        outdoor: false,
        labelScale: 1,
        floor: "#fff",
        wall: "#000",
        polygon: [
          [0, 0],
          [10, 0],
          [10, 6],
          [0, 6]
        ],
        bounds: { minX: 0, minY: 0, maxX: 10, maxY: 6 }
      }
    ],
    doors: [],
    windows: [],
    furniture: []
  } as unknown as FloorplanGeometryLayer;

  it("归一到 28×20 并居中；没有房间的层返回 null", () => {
    // computeLayerViewBox 四周留了 0.5 m 边距，缩略图按它居中：左右各留 2.6
    const path = floorMiniPath(layer);
    expect(path).toBe("M2.6 3.2L25.4 3.2L25.4 16.8L2.6 16.8Z");
    expect(floorMiniPath({ ...layer, rooms: [] })).toBeNull();
  });
});

describe("读数胶囊避让", () => {
  const box: MarkBox = { x: 10, y: 5, w: 2, h: 1 };
  it("没撞上不动；撞上往上挪一格；挪到不撞为止（最多 4 次）", () => {
    expect(declutterY(box, [], 0.3)).toBe(5);
    expect(declutterY(box, [{ x: 10, y: 5, w: 2, h: 1 }], 0.3)).toBeCloseTo(3.7, 5);
    // 刚好挪开一步（自身高度 + 间隙）的就不算撞；两处都占着才挪第二步
    expect(declutterY(box, [{ x: 10, y: 3.7, w: 2, h: 1 }], 0.3)).toBe(5);
    expect(declutterY(box, [{ x: 10, y: 5, w: 2, h: 1 }, { x: 10, y: 3.75, w: 2, h: 1 }], 0.3)).toBeCloseTo(2.4, 5);
    // 竖着排满 4 格也不松手：返回第 4 次后的位置
    const wall = Array.from({ length: 6 }, (_, i) => ({ x: 10, y: 5 - i * 1.3, w: 2, h: 1 }));
    expect(declutterY(box, wall, 0.3)).toBeCloseTo(5 - 4 * 1.3, 5);
    // 横向错开的不算撞
    expect(declutterY(box, [{ x: 20, y: 5, w: 2, h: 1 }], 0.3)).toBe(5);
  });
});

describe("2D 平面里的选中环", () => {
  const room = {
    roomId: "r1",
    name: "客厅",
    areaId: null,
    outdoor: false,
    labelScale: 1,
    floor: "#ffffff",
    wall: "#000000",
    polygon: [
      [0, 0],
      [6, 0],
      [6, 4],
      [0, 4]
    ],
    bounds: { minX: 0, minY: 0, maxX: 6, maxY: 4 }
  };
  const light = { id: "l1", type: "light", name: "吸顶灯", at: [3, 2], rotation: 0, size: null, entityId: "light.a", lightKind: "ceiling", mountHeight: null, labelScale: null, style: null };
  const sensor = { id: "s1", type: "sensor", name: "温湿度", at: [1, 1], rotation: 0, size: null, entityId: "sensor.th", lightKind: null, mountHeight: null, labelScale: null, style: null };
  const layer = { docFloorId: "f1", haFloorId: null, haFloorName: null, ceilingHeight: 2.8, rooms: [room], doors: [], windows: [], furniture: [light, sensor] } as unknown as FloorplanGeometryLayer;
  const states = new Map([
    ["l1", { on: true, hex: "#fff", available: true, domain: "light" }],
    ["s1", { on: true, hex: "#fff", available: true, domain: "sensor", valueText: "22.5°" }]
  ]);
  const render = (selectedId: string | null): string =>
    flatten(
      renderFloorplan2d({
        layer,
        glowId: "g",
        renderWidthPx: 600,
        stats: () => ({ total: 0, on: 0, brightness: 0, colorTempKelvin: null }),
        onOpenRoom: () => undefined,
        furnitureStates: states as never,
        selectedId,
        onPickFixture: () => undefined
      })
    );

  it("被选中的设备带 data-fixture-id 与 is-selected；它的读数标记也带 is-selected", () => {
    const plain = render(null);
    expect(plain).toContain("data-fixture-id=l1");
    expect(plain).not.toContain("is-selected");
    const selected = render("s1");
    expect(selected).toMatch(/class="fp-fixture is-clickable is-selected"\s+data-fixture-id=s1/);
    expect(selected).toContain("fp-mark is-value is-selected");
    expect(selected).not.toContain("fp-fixture is-clickable is-selected\"\n      data-fixture-id=l1");
  });
});
