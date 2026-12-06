import { describe, expect, it } from "vitest";

import {
  ENVIRONMENT_BACKDROPS,
  environmentInputFor,
  formatEnvironmentClock,
  manualEnvironmentConfig,
  manualEnvironmentAtTime,
  normalizeEnvironmentConfig,
  readEnvironmentInput,
  sunPositionAt
} from "../src/domain/floorplan/environment-config";
import { environmentDraftFromPreset, environmentSignature, resolveEnvironment } from "../src/features/floorplan/components/environment-light";
import { buildFloorplanGeometryCard } from "../src/features/floorplan/components/geometry-card";
import { CONFIG_SCHEMA_VERSION, normalizeConfig } from "../src/features/dashboard/config";

const hass = {
  states: {
    "sun.sun": { state: "above_horizon", attributes: { elevation: 40, azimuth: 228.32 } },
    "weather.home": { state: "rainy" }
  }
};

const manual = (overrides: Record<string, unknown> = {}) =>
  normalizeEnvironmentConfig({
    mode: "manual",
    localHour: 14.5,
    sunElevationDeg: 45,
    sunAzimuthDeg: 120,
    intensityScale: 1.5,
    weather: "rainy",
    backdrop: "night",
    ...overrides
  });

describe("normalizeEnvironmentConfig", () => {
  it("falls back to following HA for anything that is not an explicit manual config", () => {
    expect(normalizeEnvironmentConfig(undefined)).toEqual({ mode: "ha" });
    expect(normalizeEnvironmentConfig(null)).toEqual({ mode: "ha" });
    expect(normalizeEnvironmentConfig("manual")).toEqual({ mode: "ha" });
    expect(normalizeEnvironmentConfig([])).toEqual({ mode: "ha" });
    expect(normalizeEnvironmentConfig({ mode: "follow", localHour: 8 })).toEqual({ mode: "ha" });
  });

  it("completes a manual config: clamps numbers, validates enums, keeps HA-untouched fields at defaults", () => {
    expect(normalizeEnvironmentConfig({ mode: "manual" })).toEqual({
      mode: "manual",
      localHour: 14,
      sunElevationDeg: 45,
      sunAzimuthDeg: 200,
      intensityScale: 1,
      weather: "sunny",
      backdrop: "auto"
    });
    expect(
      normalizeEnvironmentConfig({
        mode: "manual",
        localHour: 30,
        sunElevationDeg: -50,
        sunAzimuthDeg: 370.5,
        intensityScale: 5,
        weather: "stormy",
        backdrop: "blue"
      })
    ).toEqual({
      mode: "manual",
      localHour: 24,
      sunElevationDeg: -10,
      sunAzimuthDeg: 10.5,
      intensityScale: 2,
      weather: "sunny",
      backdrop: "auto"
    });
    expect(normalizeEnvironmentConfig({ mode: "manual", intensityScale: 0.1 })).toMatchObject({ intensityScale: 0.5 });
    expect(normalizeEnvironmentConfig({ mode: "manual", sunAzimuthDeg: 360 })).toMatchObject({ sunAzimuthDeg: 0 });
  });

  it("drops non-numeric values to the defaults instead of throwing", () => {
    expect(normalizeEnvironmentConfig({ mode: "manual", localHour: "14", sunElevationDeg: NaN, intensityScale: "x" })).toMatchObject({
      localHour: 14,
      sunElevationDeg: 45,
      intensityScale: 1
    });
    expect(manualEnvironmentConfig({ weather: "clear-night", backdrop: "dusk" })).toMatchObject({ weather: "clear-night", backdrop: "dusk" });
  });
});

describe("environmentInputFor", () => {
  it("passes HA input through untouched in HA mode", () => {
    const expected = readEnvironmentInput(hass);
    expect(expected).toEqual({ sunState: "above_horizon", sunElevationDeg: 40, sunAzimuthDeg: 228.32, weatherState: "rainy" });
    expect(environmentInputFor({ mode: "ha" }, hass)).toEqual(expected);
    expect(environmentInputFor({ mode: "ha" }, hass)).not.toHaveProperty("manual");
    expect(environmentInputFor(undefined, null)).toBeNull();
  });

  it("synthesises a manual input from the config alone and ignores hass", () => {
    expect(environmentInputFor(manual(), hass)).toEqual({
      sunState: "above_horizon",
      sunElevationDeg: 45,
      sunAzimuthDeg: 120,
      weatherState: "rainy",
      localHour: 14.5,
      manual: { intensityScale: 1.5, backdrop: "night" }
    });
    expect(environmentInputFor(manual(), null)).toEqual(environmentInputFor(manual(), hass));
    expect(environmentInputFor(manual({ sunElevationDeg: -10 }), hass)).toMatchObject({ sunState: "below_horizon", sunElevationDeg: -10 });
  });

  it("normalises a raw config on the way in", () => {
    const raw = { mode: "manual", intensityScale: 99, weather: "bogus" } as unknown as Parameters<typeof environmentInputFor>[0];
    expect(environmentInputFor(raw, null)).toMatchObject({
      weatherState: "sunny",
      manual: { intensityScale: 2, backdrop: "auto" }
    });
  });
});

describe("resolveEnvironment with a manual input", () => {
  it("uses the configured sun height and scales light by the intensity factor without touching exposure", () => {
    const preset = resolveEnvironment(environmentInputFor(manual({ weather: "sunny", backdrop: "auto" }), null));
    expect(preset).toMatchObject({
      dayPart: "noon",
      weather: "clear",
      night: false,
      backdrop: "day",
      sun: { azimuthDeg: 120, elevationDeg: 45, intensity: 1.5 },
      hemi: { intensity: 0.62 * 1.5 },
      ambient: 0.06 * 1.5,
      fill: 0.14 * 1.5,
      environmentIntensity: 0.45 * 1.5,
      exposure: 0.95
    });
    // 跟随 HA 的同一时刻仍用时段设计高度 65°，且没有底图
    const haPreset = resolveEnvironment({ sunState: "above_horizon", sunElevationDeg: 45, sunAzimuthDeg: 120, localHour: 14.5 });
    expect(haPreset.sun.elevationDeg).toBe(65);
    expect(haPreset).not.toHaveProperty("backdrop");
  });

  it("is night when the time is outside 5–20h or the sun is within 2° of the horizon", () => {
    const late = resolveEnvironment(environmentInputFor(manual({ localHour: 23, backdrop: "auto" }), null));
    expect(late).toMatchObject({ night: true, dayPart: "night", backdrop: "night", sun: { intensity: 0 } });
    const low = resolveEnvironment(environmentInputFor(manual({ sunElevationDeg: 1.5 }), null));
    expect(low.night).toBe(true);
    expect(resolveEnvironment(environmentInputFor(manual({ localHour: 8, backdrop: "auto" }), null))).toMatchObject({ dayPart: "morning", backdrop: "day" });
    expect(resolveEnvironment(environmentInputFor(manual({ localHour: 18, backdrop: "auto" }), null))).toMatchObject({ dayPart: "evening", backdrop: "dusk" });
    expect(resolveEnvironment(environmentInputFor(manual({ localHour: 18, backdrop: "night" }), null)).backdrop).toBe("night");
  });

  it("lets the weather tint the sky light at night (and only in manual mode)", () => {
    const rain = resolveEnvironment(environmentInputFor(manual({ sunElevationDeg: -10 }), null));
    expect(rain.hemi).toEqual({ sky: "#A0B0CD", ground: "#414550", intensity: 0.5 * 1.5 * 0.75 });
    const snow = resolveEnvironment(environmentInputFor(manual({ sunElevationDeg: -10, weather: "snowy" }), null));
    expect(snow.hemi.intensity).toBeCloseTo(0.5 * 1.5 * 1.35, 10);
    expect(snow.hemi.sky).not.toBe("#8FA3C8");
    const clear = resolveEnvironment(environmentInputFor(manual({ sunElevationDeg: -10, weather: "sunny" }), null));
    expect(clear.hemi.sky).toBe("#8FA3C8");
    // 跟随 HA：夜里天气只影响阴影半径，天光保持原样
    const haNight = resolveEnvironment({ sunState: "below_horizon", weatherState: "rainy" });
    expect(haNight.hemi).toEqual({ sky: "#8FA3C8", ground: "#2E3340", intensity: 0.5 });
    expect(haNight).not.toHaveProperty("backdrop");
  });

  it("clamps the intensity factor to 50%–200%", () => {
    const bright = resolveEnvironment(environmentInputFor(manual({ intensityScale: 99, weather: "sunny" }), null));
    expect(bright.sun.intensity).toBe(2);
    const dim = resolveEnvironment(environmentInputFor(manual({ intensityScale: 0.01, weather: "sunny" }), null));
    expect(dim.sun.intensity).toBe(0.5);
  });

  it("feeds the signature with height, scale and backdrop so hosts can detect manual changes", () => {
    const a = resolveEnvironment(environmentInputFor(manual({ weather: "sunny" }), null));
    const b = resolveEnvironment(environmentInputFor(manual({ weather: "sunny", backdrop: "day" }), null));
    const c = resolveEnvironment(environmentInputFor(manual({ weather: "sunny", intensityScale: 1 }), null));
    expect(environmentSignature(a)).not.toBe(environmentSignature(b));
    expect(environmentSignature(a)).not.toBe(environmentSignature(c));
    expect(environmentSignature(a)).toBe(environmentSignature(resolveEnvironment(environmentInputFor(manual({ weather: "sunny" }), null))));
    expect(environmentSignature(resolveEnvironment())).toBe("noon|clear|200");
  });
});

describe("environmentDraftFromPreset", () => {
  it("starts a manual draft from what is on screen so switching does not jump", () => {
    const noon = resolveEnvironment({ sunState: "above_horizon", sunElevationDeg: 40, sunAzimuthDeg: 228.32, localHour: 14 });
    const draft = environmentDraftFromPreset(noon, readEnvironmentInput(hass), new Date(2026, 0, 1, 14, 20));
    expect(draft).toEqual({
      mode: "manual",
      localHour: 14.5,
      sunElevationDeg: 65,
      sunAzimuthDeg: 228,
      intensityScale: 1,
      weather: "sunny",
      backdrop: "auto"
    });
  });

  it("puts the sun below the horizon at night and keeps the night weather", () => {
    const night = resolveEnvironment({ sunState: "below_horizon", weatherState: "snowy" });
    expect(environmentDraftFromPreset(night, null, new Date(2026, 0, 1, 23, 50))).toMatchObject({
      localHour: 24,
      sunElevationDeg: -10,
      weather: "snowy"
    });
    expect(environmentDraftFromPreset(undefined)).toMatchObject({ sunElevationDeg: 45, sunAzimuthDeg: 200, weather: "sunny" });
  });

  it("moves the clock to night when the screen is dark but the clock says daytime", () => {
    // HA 的太阳与本地时间对不上（时区 / 经纬度没配）：时间不能停在 12:30，否则面板自相矛盾
    const night = resolveEnvironment({ sunState: "below_horizon", weatherState: "rainy" });
    const draft = environmentDraftFromPreset(night, null, new Date(2026, 0, 1, 12, 25));
    expect(draft).toMatchObject({ mode: "manual", localHour: 22, sunElevationDeg: -10, weather: "rainy" });
  });
});

describe("sunPositionAt", () => {
  it("follows a sunrise–noon–sunset arc and puts the sun below the horizon at night", () => {
    expect(sunPositionAt(5)).toEqual({ elevationDeg: -10, azimuthDeg: 90 });
    expect(sunPositionAt(12)).toEqual({ elevationDeg: 65, azimuthDeg: 180 });
    expect(sunPositionAt(6.5)).toEqual({ elevationDeg: 8, azimuthDeg: 98 });
    expect(sunPositionAt(18)).toEqual({ elevationDeg: -10, azimuthDeg: 270 });
    expect(sunPositionAt(24)).toEqual({ elevationDeg: -10, azimuthDeg: 270 });
    expect(Number.isNaN(sunPositionAt(Number.NaN).elevationDeg)).toBe(false);
  });

  it("drives the sun with the time slider and leaves intensity, weather and backdrop alone", () => {
    // 先把太阳压低成斜阳，再拖时间：高度 / 方位重新按轨迹取值
    const lowSun = normalizeEnvironmentConfig({ mode: "manual", localHour: 14, sunElevationDeg: 12, sunAzimuthDeg: 250, intensityScale: 1.5, weather: "snowy", backdrop: "dusk" });
    expect(manualEnvironmentAtTime(lowSun, 9)).toEqual({
      mode: "manual",
      localHour: 9,
      sunElevationDeg: 46,
      sunAzimuthDeg: 135,
      intensityScale: 1.5,
      weather: "snowy",
      backdrop: "dusk"
    });
    expect(manualEnvironmentAtTime(lowSun, 23)).toMatchObject({ localHour: 23, sunElevationDeg: -10, sunAzimuthDeg: 270 });
  });
});


describe("formatEnvironmentClock", () => {
  it("renders hours with fractions as a wall-clock time", () => {
    expect(formatEnvironmentClock(14.5)).toBe("14:30");
    expect(formatEnvironmentClock(9)).toBe("09:00");
    expect(formatEnvironmentClock(23.75)).toBe("23:45");
    expect(formatEnvironmentClock(24)).toBe("00:00");
  });
});

describe("environment config flow", () => {
  it("normalises through the dashboard config and only lands on the card when manual", () => {
    expect(normalizeConfig().floorplan_environment).toEqual({ mode: "ha" });
    expect(normalizeConfig({ schema_version: 3 }).schema_version).toBe(CONFIG_SCHEMA_VERSION);
    const normalized = normalizeConfig({ floorplan_environment: { mode: "manual", localHour: 99, weather: "rainy" } });
    expect(normalized.floorplan_environment).toMatchObject({ mode: "manual", localHour: 24, weather: "rainy" });
    const card = buildFloorplanGeometryCard(undefined, normalized.floorplan_environment);
    expect(card.environment).toEqual(normalized.floorplan_environment);
    expect(buildFloorplanGeometryCard(undefined, { mode: "ha" })).not.toHaveProperty("environment");
    expect(buildFloorplanGeometryCard()).not.toHaveProperty("environment");
  });

  it("offers auto plus the three fixed backdrops", () => {
    expect(ENVIRONMENT_BACKDROPS).toEqual(["auto", "day", "dusk", "night"]);
  });
});
