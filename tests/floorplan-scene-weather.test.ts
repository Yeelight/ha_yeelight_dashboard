import { describe, expect, it } from "vitest";
import { InstancedBufferGeometry, LineSegments, Mesh, PerspectiveCamera, Points, Scene } from "three";
import type { Object3D } from "three";

import { CLOUD_MAX, RAIN_MAX, SNOW_MAX, createSceneEnvironment } from "../src/features/floorplan/components/scene-3d-environment";
import { environmentInputFor, manualEnvironmentAtTime, manualEnvironmentConfig } from "../src/domain/floorplan/environment-config";
import { resolveEnvironment } from "../src/features/floorplan/components/environment-light";
import type { EnvironmentWeather } from "../src/domain/floorplan/environment-config";

function presetFor(weather: EnvironmentWeather, localHour = 12) {
  return resolveEnvironment(environmentInputFor(manualEnvironmentAtTime(manualEnvironmentConfig({ weather }), localHour), undefined));
}

function find<T extends Object3D>(scene: Scene, matches: (node: Object3D) => boolean): T | null {
  let found: T | null = null;
  scene.traverse((node) => {
    if (!found && matches(node)) found = node as T;
  });
  return found;
}

describe("scene weather", () => {
  it("stays inside the particle budgets", () => {
    expect(RAIN_MAX).toBeLessThanOrEqual(1500);
    expect(SNOW_MAX).toBeLessThanOrEqual(800);
    expect(CLOUD_MAX).toBeLessThanOrEqual(28);
  });

  it("spawns rain lines, snow points and cloud sprites only for the matching weather", () => {
    const scene = new Scene();
    const env = createSceneEnvironment(scene);
    const rain = find<LineSegments>(scene, (node) => node instanceof LineSegments);
    const snow = find<Points>(scene, (node) => node instanceof Points);
    const clouds = find<Mesh>(scene, (node) => node.type === "Mesh" && (node as Mesh).geometry instanceof InstancedBufferGeometry);
    expect(rain && snow && clouds).toBeTruthy();
    if (!rain || !snow || !clouds) return;
    // 缓冲区按上限分配一次，之后只改绘制范围：小雨 450、雨 1000、大雨 1500 条
    expect(rain.geometry.attributes.position.count).toBe(RAIN_MAX * 2);
    expect(snow.geometry.attributes.position.count).toBe(SNOW_MAX);
    expect((clouds.geometry as InstancedBufferGeometry).instanceCount).toBeLessThanOrEqual(CLOUD_MAX);

    env.apply(presetFor("heavy-rain"));
    expect(rain.visible).toBe(true);
    expect(rain.geometry.drawRange.count).toBe(RAIN_MAX * 2);
    expect(snow.visible).toBe(false);
    expect(env.animated).toBe(true);
    expect(env.precipitating).toBe(true);

    env.apply(presetFor("drizzle"));
    expect(rain.geometry.drawRange.count).toBe(450 * 2);
    expect(env.precipitating).toBe(true);

    env.apply(presetFor("snowy"));
    expect(rain.visible).toBe(false);
    expect(snow.visible).toBe(true);
    expect(snow.geometry.drawRange.count).toBe(SNOW_MAX);
    expect(env.precipitating).toBe(true);

    env.apply(presetFor("cloudy"));
    expect(rain.visible).toBe(false);
    expect(snow.visible).toBe(false);
    expect(clouds.visible).toBe(true);
    expect(env.animated).toBe(true);
    expect(env.precipitating).toBe(false);

    // 晴天没有云、雾天与整片阴天不需要常驻动画
    for (const weather of ["sunny", "fog", "overcast"] as const) {
      env.apply(presetFor(weather));
      expect(rain.visible).toBe(false);
      expect(snow.visible).toBe(false);
      expect(env.animated).toBe(false);
    }
    env.apply(presetFor("sunny"));
    expect(clouds.visible).toBe(false);
  });

  it("stops the clock when motion is reduced and resumes afterwards", () => {
    const scene = new Scene();
    const env = createSceneEnvironment(scene);
    const camera = new PerspectiveCamera();
    camera.position.set(8, 9, 15);
    camera.lookAt(0, 0, 0);
    env.apply(presetFor("snowy"));
    env.setMotionEnabled(false);
    env.frame(camera, 0.05);
    env.frame(camera, 0.05);
    expect(env.elapsed).toBe(0);
    env.setMotionEnabled(true);
    env.frame(camera, 0.05);
    expect(env.elapsed).toBeCloseTo(0.05, 6);
    // 没有动画内容的天气不累加时钟
    env.apply(presetFor("sunny"));
    env.frame(camera, 0.05);
    expect(env.elapsed).toBeCloseTo(0.05, 6);
  });

  it("keeps the sky dome and ground out of the way after dispose", () => {
    const scene = new Scene();
    const env = createSceneEnvironment(scene);
    expect(scene.getObjectByName("outdoor")).toBeTruthy();
    env.dispose();
    expect(scene.getObjectByName("outdoor")).toBeUndefined();
  });
});
