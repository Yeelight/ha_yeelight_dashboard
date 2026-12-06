import { describe, expect, it } from "vitest";
import { Group, PerspectiveCamera, Sprite, SpriteMaterial, SpotLight } from "three";

import {
  classifyWeather,
  environmentSignature,
  readEnvironmentInput,
  resolveEnvironment
} from "../src/features/floorplan/components/environment-light";
import { buildRoomLights, declutterLabels } from "../src/features/floorplan/components/scene-3d";
import type { FloorplanGeometryLayer, FloorplanRoomGeometry } from "../src/domain/floorplan/types";

const RECT_ROOM: FloorplanRoomGeometry = {
  roomId: "r1",
  name: "客厅",
  areaId: null,
  outdoor: false,
  labelScale: null,
  floor: null,
  wall: null,
  polygon: [
    [0, 0],
    [4, 0],
    [4, 3],
    [0, 3]
  ],
  bounds: { minX: 0, minY: 0, maxX: 4, maxY: 3 }
};

function layerWith(rooms: FloorplanRoomGeometry[]): FloorplanGeometryLayer {
  return { docFloorId: "f1", haFloorId: null, haFloorName: null, ceilingHeight: 2.7, rooms, doors: [], windows: [], furniture: [] };
}

describe("resolveEnvironment", () => {
  it("falls back to a fixed sunny-afternoon preset when there is no sun entity", () => {
    const preset = resolveEnvironment(null);
    expect(preset.dayPart).toBe("noon");
    expect(preset.weather).toBe("clear");
    expect(preset.night).toBe(false);
    expect(preset.exposure).toBe(0.95);
    expect(preset.environmentIntensity).toBe(0.45);
    expect(preset.sun).toMatchObject({ intensity: 1, color: "#FFF6EA", elevationDeg: 65 });
    expect(preset.hemi).toMatchObject({ intensity: 0.62, sky: "#DCE8FF" });
    // 没有 sun 实体时本地时间不参与：深夜打开也要是固定的白天预设
    expect(resolveEnvironment({ localHour: 23 }).dayPart).toBe("noon");
  });

  it("picks the sun position and colour from the local hour bucket", () => {
    const morning = resolveEnvironment({ sunState: "above_horizon", localHour: 7 });
    expect(morning.dayPart).toBe("morning");
    expect(morning.sun).toMatchObject({ azimuthDeg: 95, elevationDeg: 25, color: "#FFE2B8", intensity: 0.8 });
    const noon = resolveEnvironment({ sunState: "above_horizon", localHour: 13 });
    expect(noon.sun).toMatchObject({ azimuthDeg: 200, elevationDeg: 65, intensity: 1 });
    const evening = resolveEnvironment({ sunState: "above_horizon", localHour: 18 });
    expect(evening.dayPart).toBe("evening");
    expect(evening.sun).toMatchObject({ azimuthDeg: 265, elevationDeg: 20, color: "#FFC98A", intensity: 0.75 });
  });

  it("turns the sun off at night and keeps a dim cool sky", () => {
    const night = resolveEnvironment({ sunState: "above_horizon", localHour: 23 });
    expect(night.dayPart).toBe("night");
    expect(night.night).toBe(true);
    expect(night.sun.intensity).toBe(0);
    expect(night.hemi).toMatchObject({ intensity: 0.5, sky: "#8FA3C8" });
    expect(night.exposure).toBe(0.98);
    // sun.sun 说已经落山：就算本地时间是中午也按夜里
    expect(resolveEnvironment({ sunState: "below_horizon", localHour: 13 }).night).toBe(true);
    expect(resolveEnvironment({ sunState: "above_horizon", sunElevationDeg: 1.2, localHour: 12 }).night).toBe(true);
  });

  it("scales sun, sky and exposure by weather", () => {
    const cloudy = resolveEnvironment({ sunState: "above_horizon", localHour: 13, weatherState: "cloudy" });
    expect(cloudy.sun.intensity).toBeCloseTo(0.35, 5);
    expect(cloudy.hemi).toMatchObject({ intensity: 0.8, sky: "#E0E4EA" });
    const rain = resolveEnvironment({ sunState: "above_horizon", localHour: 13, weatherState: "rainy" });
    expect(rain.sun.intensity).toBeCloseTo(0.2, 5);
    expect(rain.hemi.sky).toBe("#B9C4D4");
    expect(rain.exposure).toBeLessThan(0.95);
    const snow = resolveEnvironment({ sunState: "above_horizon", localHour: 13, weatherState: "snowy" });
    expect(snow.sun.intensity).toBeCloseTo(0.5, 5);
    expect(snow.hemi).toMatchObject({ intensity: 1.0, sky: "#EEF2F8" });
    // 晴天阴影最硬
    const clear = resolveEnvironment({ sunState: "above_horizon", localHour: 13, weatherState: "sunny" });
    expect(clear.shadowRadius).toBeLessThan(cloudy.shadowRadius);
  });

  it("prefers the real azimuth and ignores nonsense input", () => {
    const preset = resolveEnvironment({ sunState: "above_horizon", localHour: 13, sunAzimuthDeg: 228.32 });
    expect(preset.sun.azimuthDeg).toBeCloseTo(228.32, 5);
    // 高度角一律用时段设计值，真实值只用来判断是否贴地
    expect(preset.sun.elevationDeg).toBe(65);
    expect(resolveEnvironment({ sunState: "above_horizon", localHour: 13, sunAzimuthDeg: Number.NaN }).sun.azimuthDeg).toBe(200);
    expect(resolveEnvironment({ sunState: "above_horizon", localHour: -5 }).dayPart).toBe("night");
  });
});

describe("classifyWeather", () => {
  it("maps HA weather states onto four buckets", () => {
    expect(classifyWeather("sunny")).toBe("clear");
    expect(classifyWeather("clear-night")).toBe("clear");
    expect(classifyWeather("partlycloudy")).toBe("cloudy");
    expect(classifyWeather("fog")).toBe("cloudy");
    expect(classifyWeather("pouring")).toBe("rain");
    expect(classifyWeather("lightning-rainy")).toBe("rain");
    expect(classifyWeather("snowy-rainy")).toBe("snow");
    expect(classifyWeather("something-new")).toBe("cloudy");
    // 没有天气实体 = 晴天固定值，不能落到"多云"把太阳砍掉三分之二
    expect(classifyWeather(null)).toBe("clear");
    expect(classifyWeather(undefined)).toBe("clear");
  });
});

describe("readEnvironmentInput", () => {
  it("returns null instead of throwing for missing hass or states", () => {
    expect(readEnvironmentInput(null)).toBeNull();
    expect(readEnvironmentInput(undefined)).toBeNull();
    expect(readEnvironmentInput("home")).toBeNull();
    expect(readEnvironmentInput({})).toBeNull();
    expect(readEnvironmentInput({ states: { "light.bed_light": { state: "on" } } })).toBeNull();
  });

  it("reads sun.sun and the first weather entity, tolerating partial data", () => {
    const input = readEnvironmentInput({
      states: {
        "sun.sun": { state: "above_horizon", attributes: { elevation: 2.07, azimuth: 228.32, next_rising: "x" } },
        "weather.demo_weather_south": { state: "sunny" },
        "weather.demo_weather_north": { state: "rainy" }
      }
    });
    expect(input).toEqual({ sunState: "above_horizon", sunElevationDeg: 2.07, sunAzimuthDeg: 228.32, weatherState: "rainy" });
    // 多枚天气实体：跳过 unavailable，优先 *_home，其余按 id 排序
    const preferred = readEnvironmentInput({
      states: {
        "weather.aaa": { state: "sunny" },
        "weather.demo_home": { state: "unavailable" },
        "weather.forecast_home": { state: "snowy" }
      }
    });
    expect(preferred?.weatherState).toBe("snowy");
    const skipped = readEnvironmentInput({
      states: { "weather.aaa": { state: "unavailable" }, "weather.bbb": { state: "unknown" }, "sun.sun": { state: "below_horizon" } }
    });
    expect(skipped).toEqual({ sunState: "below_horizon", sunElevationDeg: null, sunAzimuthDeg: null, weatherState: null });
    // 只有天气、没有太阳实体：sunState 为 null，预设回到固定的白天
    const weatherOnly = readEnvironmentInput({ states: { "weather.home": { state: "cloudy", attributes: {} } } });
    expect(weatherOnly).toEqual({ sunState: null, sunElevationDeg: null, sunAzimuthDeg: null, weatherState: "cloudy" });
    const preset = resolveEnvironment(weatherOnly);
    expect(preset.dayPart).toBe("noon");
    expect(preset.weather).toBe("cloudy");
    // 属性是脏值也不能抛
    expect(readEnvironmentInput({ states: { "sun.sun": { state: "above_horizon", attributes: { elevation: "high" } } } })).toEqual({
      sunState: "above_horizon",
      sunElevationDeg: null,
      sunAzimuthDeg: null,
      weatherState: null
    });
  });
});

describe("environmentSignature", () => {
  it("is stable for tiny azimuth drifts and changes with the inputs that matter", () => {
    const a = resolveEnvironment({ sunState: "above_horizon", localHour: 13, sunAzimuthDeg: 200, weatherState: "sunny" });
    const drift = resolveEnvironment({ sunState: "above_horizon", localHour: 13, sunAzimuthDeg: 202, weatherState: "sunny" });
    const rainy = resolveEnvironment({ sunState: "above_horizon", localHour: 13, sunAzimuthDeg: 200, weatherState: "rainy" });
    const night = resolveEnvironment({ sunState: "below_horizon", localHour: 13 });
    expect(environmentSignature(drift)).toBe(environmentSignature(a));
    expect(environmentSignature(rainy)).not.toBe(environmentSignature(a));
    expect(environmentSignature(night)).not.toBe(environmentSignature(a));
  });
});

describe("buildRoomLights", () => {
  const small: FloorplanRoomGeometry = { ...RECT_ROOM, roomId: "r2", name: "次卧", polygon: [[10, 0], [12, 0], [12, 2], [10, 2]], bounds: { minX: 10, minY: 0, maxX: 12, maxY: 2 } };

  it("gives every lit room a downward spot whose intensity follows brightness", () => {
    const group = buildRoomLights(layerWith([RECT_ROOM, small]), new Map([["r1", { on: 1, brightness: 255, colorTempKelvin: null }], ["r2", { on: 2, brightness: 51, colorTempKelvin: null }]]));
    const spots: SpotLight[] = [];
    group.traverse((node) => {
      if ((node as SpotLight).isSpotLight) spots.push(node as SpotLight);
    });
    expect(spots).toHaveLength(2);
    const full = spots.find((s) => s.castShadow);
    const dim = spots.find((s) => s !== full);
    expect(full).toBeDefined();
    expect(dim).toBeDefined();
    if (!full || !dim) return;
    expect(full.intensity).toBeCloseTo(3.5, 5);
    expect(dim.intensity).toBeCloseTo(3.5 * (51 / 255), 5);
    // 仪表盘卡传的是 0~1（brightnessOf 已除 255）：0.2 就是两成亮度，不能再除一次 255
    const normalized = buildRoomLights(layerWith([RECT_ROOM]), new Map([["r1", { on: 1, brightness: 0.2, colorTempKelvin: null }]]));
    normalized.traverse((node) => {
      if ((node as SpotLight).isSpotLight) expect((node as SpotLight).intensity).toBeCloseTo(3.5 * 0.2, 5);
    });
    // 朝下照：目标在地板上、光源在剖切墙高的 72% 处
    expect(full.target.position.y).toBe(0);
    expect(full.position.y).toBeCloseTo(1.6 * 0.72, 5);
  });

  it("only lets the biggest rooms cast shadows and skips dark rooms", () => {
    const third: FloorplanRoomGeometry = { ...RECT_ROOM, roomId: "r3", name: "书房", polygon: [[20, 0], [21, 0], [21, 1], [20, 1]], bounds: { minX: 20, minY: 0, maxX: 21, maxY: 1 } };
    const fourth: FloorplanRoomGeometry = { ...RECT_ROOM, roomId: "r4", name: "走廊", polygon: [[30, 0], [31, 0], [31, 1], [30, 1]], bounds: { minX: 30, minY: 0, maxX: 31, maxY: 1 } };
    const group = buildRoomLights(
      layerWith([small, third, RECT_ROOM, fourth]),
      new Map([
        ["r1", { on: 1, brightness: 200, colorTempKelvin: null }],
        ["r2", { on: 1, brightness: 200, colorTempKelvin: null }],
        ["r3", { on: 1, brightness: 200, colorTempKelvin: null }],
        ["r4", { on: 0, brightness: 0, colorTempKelvin: null }]
      ])
    );
    const casters: SpotLight[] = [];
    let total = 0;
    group.traverse((node) => {
      if ((node as SpotLight).isSpotLight) {
        total += 1;
        if ((node as SpotLight).castShadow) casters.push(node as SpotLight);
      }
    });
    // 三间亮灯 + 一间关灯：关灯的没有光源，三盏里只有最大的一间投影
    expect(total).toBe(3);
    expect(casters).toHaveLength(1);
    expect(casters.every((spot) => spot.shadow.mapSize.x === 512)).toBe(true);
    expect(casters.every((spot) => spot.shadow.camera.far <= 1.6 * 0.72 + 0.2)).toBe(true);
    // 最小的书房（1 m²）不在投影名单里
    expect(casters.some((spot) => spot.target.position.x > 10)).toBe(false);
  });
});

describe("declutterLabels 字号约束", () => {
  function labelSprite(worldHeight: number) {
    // 不走 canvas：只造 declutterLabels 依赖的那几个字段
    const sprite = new Sprite(new SpriteMaterial());
    const base: [number, number] = [worldHeight * 3, worldHeight];
    sprite.scale.set(base[0], base[1], 1);
    sprite.userData.label = true;
    sprite.userData.labelBaseScale = base;
    sprite.userData.labelTitleRatio = 0.5;
    return sprite;
  }

  it("hides labels that cannot reach the minimum font size, grows small ones and caps large ones", () => {
    const camera = new PerspectiveCamera(38, 1.6, 0.1, 200);
    // 视距 80m：0.45m 高的名牌屏幕上只有 1 个像素，放大到极限也读不出来；视距 5m：有几十像素
    camera.position.set(0, 0, 40);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const root = new Group();
    const far = labelSprite(0.45);
    far.position.set(-6, 0.4, -40);
    // 视距 20m：原生字号不到最小值，靠放大补到 14px，而且必须完全不透明
    const mid = labelSprite(0.45);
    mid.position.set(6, 0.4, 20);
    const near = labelSprite(0.45);
    near.position.set(6, 0.4, 35);
    root.add(far, mid, near);
    const viewport = { width: 1150, height: 720 };
    const shown = declutterLabels(camera, root, viewport);
    expect(shown).toBe(2);
    expect(far.visible).toBe(false);
    expect(mid.visible).toBe(true);
    expect(near.visible).toBe(true);
    // 近处的名牌被压到最大字号以内
    const focal = 1 / Math.tan(((38 / 2) * Math.PI) / 180);
    const midTitlePx = ((focal * mid.scale.y) / 20) * viewport.height * 0.5 * 0.5;
    expect(midTitlePx).toBeGreaterThanOrEqual(13.5);
    expect((mid.material as { opacity: number }).opacity).toBe(1);
    const titlePx = ((focal * near.scale.y) / 5) * viewport.height * 0.5 * 0.5;
    expect(titlePx).toBeLessThanOrEqual(30.01);
    expect(titlePx).toBeGreaterThanOrEqual(13);
    expect((near.material as { opacity: number }).opacity).toBe(1);
  });
});
