import { describe, expect, it } from "vitest";
import { Group, PerspectiveCamera, Sprite, SpriteMaterial, SpotLight } from "three";

import {
  classifyWeather,
  environmentSignature,
  readEnvironmentInput,
  resolveEnvironment
} from "../src/features/floorplan/components/environment-light";
import { environmentInputFor, manualEnvironmentAtTime, sunArcAt } from "../src/domain/floorplan/environment-config";
import { buildRoomLights, declutterLabels, labelRectsOf } from "../src/features/floorplan/components/scene-3d";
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

/** 与面板同路：拨时间滑杆 = 高度 / 方位回到该时刻的轨迹（manualEnvironmentAtTime）。 */
function manualAt(localHour: number, weather: "sunny" | "rainy" | "snowy" | "cloudy" | "overcast" | "drizzle" | "heavy-rain" | "fog") {
  return manualEnvironmentAtTime({ mode: "manual", localHour: 12, sunElevationDeg: 65, sunAzimuthDeg: 180, intensityScale: 1, weather, backdrop: "auto" }, localHour);
}

function luminance(hex: string): number {
  return [1, 3, 5].reduce((sum, at) => sum + parseInt(hex.slice(at, at + 2), 16) / 255, 0);
}

/** 暖度：红通道减蓝通道（0~1），中性色 ≈ 0。 */
function warmthOf(hex: string): number {
  return (parseInt(hex.slice(1, 3), 16) - parseInt(hex.slice(5, 7), 16)) / 255;
}

function layerWith(rooms: FloorplanRoomGeometry[]): FloorplanGeometryLayer {
  return { docFloorId: "f1", haFloorId: null, haFloorName: null, ceilingHeight: 2.7, wallThickness: 0.12, rooms, doors: [], windows: [], furniture: [] };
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
    const cloudy = resolveEnvironment({ sunState: "above_horizon", localHour: 13, weatherState: "partlycloudy" });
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

  it("keeps the sun dimmer and the sky greyer as the new weather kinds get heavier", () => {
    const at = (weatherState: string) => resolveEnvironment({ sunState: "above_horizon", localHour: 13, weatherState });
    const drizzle = at("drizzle");
    const overcast = at("cloudy");
    const heavy = at("pouring");
    const fog = at("fog");
    // 小雨（0.3）在多云（0.35）与雨（0.2）之间；阴天 0.12；大雨 0.1；雾 0.15
    expect(drizzle.sun.intensity).toBeCloseTo(0.3, 5);
    expect(overcast.sun.intensity).toBeCloseTo(0.12, 5);
    expect(heavy.sun.intensity).toBeCloseTo(0.1, 5);
    expect(fog.sun.intensity).toBeCloseTo(0.15, 5);
    expect(overcast.hemi.sky).toBe("#D3D8DE");
    // 天空：阴天与大雨整片是云、日轮被遮；雾天乳白、能见度最低（雾的起止距离都是「相机到户型外沿」的更小倍率）
    expect(overcast.sky.clouds).toBe(1);
    expect(overcast.sky.sunDisc).toBeLessThan(0.1);
    expect(heavy.sky.clouds).toBe(1);
    expect(fog.sky.fogFarK).toBeLessThan(overcast.sky.fogFarK);
    expect(fog.sky.fogNearK).toBeLessThan(fog.sky.fogFarK);
    // 雾天的地平线是明亮的近中性灰（乳白），不带蓝也不带暖
    expect(Math.abs(warmthOf(fog.sky.horizon))).toBeLessThan(0.06);
    expect(luminance(fog.sky.horizon)).toBeGreaterThan(2.4);
    // 晴天：没有云、日轮完整
    expect(at("sunny").sky.clouds).toBe(0);
    expect(at("sunny").sky.sunDisc).toBe(1);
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
  it("maps HA weather states onto the scene weather kinds", () => {
    expect(classifyWeather("sunny")).toBe("clear");
    expect(classifyWeather("clear-night")).toBe("clear");
    expect(classifyWeather("partlycloudy")).toBe("cloudy");
    // HA 的 cloudy 是「阴」：整片云、没有日轮；partlycloudy 才是「多云」
    expect(classifyWeather("cloudy")).toBe("overcast");
    expect(classifyWeather("fog")).toBe("fog");
    expect(classifyWeather("mist")).toBe("fog");
    expect(classifyWeather("haze")).toBe("fog");
    expect(classifyWeather("drizzle")).toBe("drizzle");
    expect(classifyWeather("rainy")).toBe("rain");
    expect(classifyWeather("hail")).toBe("rain");
    expect(classifyWeather("pouring")).toBe("heavy-rain");
    expect(classifyWeather("lightning-rainy")).toBe("heavy-rain");
    expect(classifyWeather("stormy")).toBe("heavy-rain");
    expect(classifyWeather("snowy")).toBe("snow");
    expect(classifyWeather("snowy-rainy")).toBe("snow");
    expect(classifyWeather("something-new")).toBe("cloudy");
    // 没有天气实体 = 晴天固定值，不能落到"多云"把太阳砍掉三分之二
    expect(classifyWeather(null)).toBe("clear");
    expect(classifyWeather(undefined)).toBe("clear");
  });
});

describe("readEnvironmentInput", () => {
  it("prefers a real weather entity over the demo integration and falls back to demo only alone", () => {
    const state = (weather: string) => ({
      states: {
        "sun.sun": { state: "above_horizon", attributes: { elevation: 30, azimuth: 200 } },
        ...Object.fromEntries(weather.split(",").map((id) => [id.split(":")[0], { state: id.split(":")[1] ?? "cloudy" }])),
      },
    });
    expect(readEnvironmentInput(state("weather.demo_weather_north:rainy,weather.forecast_yi_lai_jia_ting_zhong_shu:cloudy"))).toMatchObject({
      weatherState: "cloudy",
    });
    expect(readEnvironmentInput(state("weather.demo_weather_north:rainy"))).toMatchObject({ weatherState: "rainy" });
  });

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
    expect(preset.weather).toBe("overcast");
    // 属性是脏值也不能抛
    expect(readEnvironmentInput({ states: { "sun.sun": { state: "above_horizon", attributes: { elevation: "high" } } } })).toEqual({
      sunState: "above_horizon",
      sunElevationDeg: null,
      sunAzimuthDeg: null,
      weatherState: null
    });
  });
});

describe("sky preset", () => {
  it("follows the sun arc continuously in manual mode", () => {
    const dawn = resolveEnvironment(environmentInputFor(manualAt(6.5, "sunny"), undefined));
    expect(dawn.dayPart).toBe("morning");
    expect(dawn.sky.elevationDeg).toBeCloseTo(sunArcAt(6.5), 5);
    expect(dawn.sky.sunDisc).toBeGreaterThan(0.9);
    // 清晨：太阳还低，光色偏暖、强度没到满
    expect(dawn.sun.color).not.toBe("#FFF6EA");
    expect(dawn.sun.intensity).toBeGreaterThan(0.3);
    expect(dawn.sun.intensity).toBeLessThan(0.6);
    expect(dawn.indoorWarmth).toBeGreaterThan(0.5);
    const noon = resolveEnvironment(environmentInputFor(manualAt(12, "sunny"), undefined));
    expect(noon.sky.elevationDeg).toBeCloseTo(65, 5);
    expect(noon.sun.color).toBe("#FFF6EA");
    expect(noon.sun.intensity).toBeCloseTo(1, 5);
    expect(noon.indoorWarmth).toBe(0);
    // 正午的天最蓝最亮；夜里天顶最暗、星星与月亮都在
    const night = resolveEnvironment(environmentInputFor(manualAt(23, "sunny"), undefined));
    expect(night.sky.elevationDeg).toBeLessThan(0);
    expect(night.sky.stars).toBe(1);
    expect(night.sky.moon).toBe(1);
    expect(night.sky.sunDisc).toBe(0);
    expect(night.indoorWarmth).toBe(1);
    expect(luminance(night.sky.zenith)).toBeLessThan(luminance(dawn.sky.zenith));
    expect(luminance(dawn.sky.zenith)).toBeLessThan(luminance(noon.sky.zenith));
    // 日出日落：暖带色明显偏暖且强度高，整圈地平线也带一点暖；正午没有暖带
    expect(warmthOf(dawn.sky.glow)).toBeGreaterThan(0.2);
    expect(dawn.sky.glowStrength).toBeGreaterThan(0.5);
    const dusk = resolveEnvironment(environmentInputFor(manualAt(17.5, "sunny"), undefined));
    expect(warmthOf(dusk.sky.glow)).toBeGreaterThan(0.2);
    // 黄昏的地平线比正午明显偏暖（不再偏蓝）
    expect(warmthOf(dusk.sky.horizon)).toBeGreaterThan(warmthOf(noon.sky.horizon) + 0.1);
    expect(warmthOf(noon.sky.glow)).toBeLessThan(0.05);
    expect(noon.sky.glowStrength).toBeLessThan(0.2);
  });

  it("lets a pinned backdrop force the sky look without touching the light rig", () => {
    const pinned = resolveEnvironment(environmentInputFor({ ...manualAt(12, "sunny"), backdrop: "night" }, undefined));
    expect(pinned.sky.elevationDeg).toBe(-40);
    expect(pinned.sky.stars).toBe(1);
    expect(pinned.sun.intensity).toBeCloseTo(1, 5);
    expect(pinned.backdrop).toBe("night");
    const dusk = resolveEnvironment(environmentInputFor({ ...manualAt(12, "sunny"), backdrop: "dusk" }, undefined));
    expect(dusk.sky.elevationDeg).toBe(4);
    expect(warmthOf(dusk.sky.glow)).toBeGreaterThan(0.2);
    expect(dusk.sky.glowStrength).toBeGreaterThan(0.8);
  });

  it("derives the HA sky from sun.sun and greys it out with the weather", () => {
    const noon = resolveEnvironment({ sunState: "above_horizon", sunElevationDeg: 52, sunAzimuthDeg: 210, localHour: 13, weatherState: "sunny" });
    expect(noon.sky.elevationDeg).toBe(52);
    expect(noon.sky.azimuthDeg).toBe(210);
    expect(noon.sky.sunDisc).toBe(1);
    // 贴着地平线的太阳：日轮还在、光晕满格
    const low = resolveEnvironment({ sunState: "above_horizon", sunElevationDeg: 3, localHour: 7, weatherState: "sunny" });
    expect(low.sky.sunDisc).toBeGreaterThan(0.9);
    expect(warmthOf(low.sky.horizon)).toBeGreaterThan(warmthOf(noon.sky.horizon) + 0.1);
    // 阴 / 雨天天空变灰：地平线色接近中性灰，日轮消失
    for (const state of ["cloudy", "rainy", "pouring"]) {
      const grey = resolveEnvironment({ sunState: "above_horizon", sunElevationDeg: 52, localHour: 13, weatherState: state });
      expect(grey.sky.sunDisc).toBeLessThan(0.12);
      expect(warmthOf(grey.sky.horizon)).toBeLessThan(0.03);
      expect(grey.sky.clouds).toBeGreaterThan(0.9);
    }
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
    // 天空与灯架的高度角一致时不追加；钉死底图后天空另算一档，签名要跟着变
    expect(environmentSignature(resolveEnvironment(environmentInputFor(manualAt(12, "sunny"), undefined)))).toBe("noon|clear|180|65|day|100");
    const pinned = resolveEnvironment(environmentInputFor({ ...manualAt(12, "sunny"), backdrop: "dusk" }, undefined));
    expect(environmentSignature(pinned)).toBe("noon|clear|180|65|dusk|100|sky2");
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

  it("warms the room lights as the sun sinks (warmth 0~1)", () => {
    const lights = new Map([["r1", { on: 1, brightness: 255, colorTempKelvin: null }]]);
    const spotColor = (warmth?: number) => {
      let color = "";
      buildRoomLights(layerWith([RECT_ROOM]), lights, undefined, warmth).traverse((node) => {
        if ((node as SpotLight).isSpotLight) color = "#" + (node as SpotLight).color.getHexString();
      });
      return color;
    };
    const day = spotColor(0);
    const evening = spotColor(0.5);
    const night = spotColor(1);
    expect(spotColor()).toBe(day);
    // 默认色温 3000K 往下探：越暖越偏红，且不越过 2200K 的下限
    expect(warmthOf(night)).toBeGreaterThan(warmthOf(evening));
    expect(warmthOf(evening)).toBeGreaterThan(warmthOf(day));
    expect(warmthOf(spotColor(2))).toBe(warmthOf(night));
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
    const camera = new PerspectiveCamera(38, 1.6, 0.1, 400);
    // 视距 180m：0.45m 高的名牌标题只有 1.3 个像素，放大到极限（6 倍）也不够最小字号；视距 5m：有几十像素
    camera.position.set(0, 0, 40);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const root = new Group();
    const far = labelSprite(0.45);
    far.position.set(-6, 0.4, -140);
    // 视距 20m：原生字号不到最小值，靠放大补到 16px，而且必须完全不透明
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
    expect(midTitlePx).toBeGreaterThanOrEqual(15.9);
    expect((mid.material as { opacity: number }).opacity).toBe(1);
    const titlePx = ((focal * near.scale.y) / 5) * viewport.height * 0.5 * 0.5;
    expect(titlePx).toBeLessThanOrEqual(30.01);
    expect(titlePx).toBeGreaterThanOrEqual(16);
    expect((near.material as { opacity: number }).opacity).toBe(1);
  });

  it("grows distant labels far enough that a zoomed-out desktop view keeps every name readable", () => {
    const camera = new PerspectiveCamera(38, 1.6, 0.1, 400);
    camera.position.set(0, 0, 40);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const root = new Group();
    // 视距 20m 的小房间（远端卧室）：原生标题 11.8px，以前最多放大 2.2 倍也只是刚够，再远一点就整块淡掉
    const back = labelSprite(0.3);
    back.position.set(0, 0.4, 20);
    root.add(back);
    const shown = declutterLabels(camera, root, { width: 1150, height: 720 });
    expect(shown).toBe(1);
    const focal = 1 / Math.tan(((38 / 2) * Math.PI) / 180);
    const titlePx = ((focal * back.scale.y) / 20) * 720 * 0.5 * 0.5;
    expect(titlePx).toBeGreaterThanOrEqual(15.9);
    expect((back.material as { opacity: number }).opacity).toBe(1);
  });

  it("keeps labels on a phone-width viewport: 12px minimum, and reports the kept boxes for the badges to avoid", () => {
    const camera = new PerspectiveCamera(38, 1, 0.1, 400);
    camera.position.set(0, 0, 20);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const root = new Group();
    // 视距 26m 的房间在 360 宽的卡片里原生标题不到 5px：按 14px 的口径要淡到看不见，按手机口径放大后必须留着
    const corner = labelSprite(0.45);
    corner.position.set(-8, 0.4, -6);
    const centre = labelSprite(0.45);
    centre.position.set(2, 0.4, 4);
    const tooFar = labelSprite(0.45);
    tooFar.position.set(8, 0.4, -110);
    root.add(corner, centre, tooFar);
    const shown = declutterLabels(camera, root, { width: 360, height: 420 });
    expect(shown).toBe(2);
    expect(tooFar.visible).toBe(false);
    expect((corner.material as { opacity: number }).opacity).toBe(1);
    expect((centre.material as { opacity: number }).opacity).toBe(1);
    const rects = labelRectsOf(root);
    expect(rects).toHaveLength(2);
    for (const rect of rects) {
      expect(rect.right).toBeGreaterThan(rect.left);
      expect(rect.bottom).toBeGreaterThan(rect.top);
      expect(Number.isFinite(rect.left + rect.top + rect.right + rect.bottom)).toBe(true);
    }
    // 名牌互不重叠：两块都在屏幕上，占位矩形也就不能相交
    const [a, b] = rects;
    const overlap = a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    expect(overlap).toBe(false);
  });
});
