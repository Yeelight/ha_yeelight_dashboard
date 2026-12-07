import { describe, expect, it } from "vitest";
import { InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Scene, Texture, type Object3D } from "three";

import { createSceneEnvironment } from "../src/features/floorplan/components/scene-3d-environment";
import { createOutdoorStyle, OUTDOOR_FLAT_MARGIN, groundFlatRadius, groundHeightAt } from "../src/features/floorplan/components/scene-3d-outdoor";
import {
  OUTDOOR_DEFAULT,
  OUTDOOR_SETTINGS,
  environmentInputFor,
  manualEnvironmentConfig,
  normalizeEnvironmentConfig,
  type OutdoorSetting
} from "../src/domain/floorplan/environment-config";
import { environmentSignature, resolveEnvironment } from "../src/features/floorplan/components/environment-light";
import { buildFloorplanGeometryCard } from "../src/features/floorplan/components/geometry-card";

function presetFor(outdoor?: OutdoorSetting, localHour = 12) {
  return resolveEnvironment({
    sunElevationDeg: localHour >= 7 && localHour <= 17 ? 45 : -20,
    sunAzimuthDeg: 200,
    localHour,
    weatherState: "sunny",
    ...(outdoor ? { outdoor } : {})
  });
}

function all<T extends Object3D>(scene: Scene, matches: (node: Object3D) => boolean): T[] {
  const found: T[] = [];
  scene.traverse((node) => {
    if (matches(node)) found.push(node as T);
  });
  return found;
}

function propNames(scene: Scene): string[] {
  const names = new Set<string>();
  scene.traverse((node) => {
    if (node.name.startsWith("outdoor-")) names.add(node.name);
  });
  return [...names].sort();
}

/** 地面是场景里唯一接收阴影的网格；第 1 个顶点在平坦外沿上，到中心的距离就是平整半径。 */
function groundFlatRadiusInScene(scene: Scene): number {
  const ground = all<Mesh>(scene, (node) => node instanceof Mesh && node.receiveShadow)[0];
  if (!ground) throw new Error("ground missing");
  const position = ground.geometry.attributes.position;
  return Math.hypot(position.getX(1), position.getZ(1));
}

function mount(outdoor?: OutdoorSetting, hour = 12): { scene: Scene; env: ReturnType<typeof createSceneEnvironment> } {
  const scene = new Scene();
  const env = createSceneEnvironment(scene);
  env.setPlan(13, 10.4);
  env.apply(presetFor(outdoor, hour));
  return { scene, env };
}

describe("outdoor settings: configuration", () => {
  it("keeps a non-default setting in both modes and drops values that are not on the list", () => {
    expect(normalizeEnvironmentConfig({ mode: "ha", outdoor: "city" })).toEqual({ mode: "ha", outdoor: "city" });
    // 默认值不写进配置：卡配置里没有这一项就等于草坪庭院
    expect(normalizeEnvironmentConfig({ mode: "ha", outdoor: OUTDOOR_DEFAULT })).toEqual({ mode: "ha" });
    expect(normalizeEnvironmentConfig({ mode: "ha", outdoor: "mars" })).toEqual({ mode: "ha" });
    expect(normalizeEnvironmentConfig({ mode: "manual", outdoor: "village" })).toEqual(manualEnvironmentConfig({ outdoor: "village" }));
    expect(normalizeEnvironmentConfig({ mode: "manual", outdoor: "village" }).outdoor).toBe("village");
    expect(normalizeEnvironmentConfig({ mode: "manual", outdoor: "mars" })).toEqual(manualEnvironmentConfig());
    for (const setting of OUTDOOR_SETTINGS) {
      expect(environmentInputFor({ mode: "ha", outdoor: setting }, undefined)).toEqual(setting === OUTDOOR_DEFAULT ? null : { outdoor: setting });
      expect(environmentInputFor({ mode: "manual", outdoor: setting }, undefined)?.outdoor).toBe(setting === OUTDOOR_DEFAULT ? undefined : setting);
    }
  });

  it("puts the environment on the card only when it differs from the built-in default", () => {
    expect(buildFloorplanGeometryCard(undefined, { mode: "ha", outdoor: "city" }).environment).toEqual({ mode: "ha", outdoor: "city" });
    expect(buildFloorplanGeometryCard(undefined, { mode: "ha", outdoor: OUTDOOR_DEFAULT })).not.toHaveProperty("environment");
    expect(buildFloorplanGeometryCard(undefined, { mode: "manual", outdoor: "forest" }).environment).toMatchObject({
      mode: "manual",
      outdoor: "forest"
    });
  });
});

describe("outdoor settings: preset", () => {
  it("carries the setting on the preset and into the signature", () => {
    expect(presetFor().outdoor).toBe(OUTDOOR_DEFAULT);
    const city = presetFor("city");
    expect(city.outdoor).toBe("city");
    // 签名变了宿主才会重画；默认值不追加，老配置的签名与之前完全一样
    expect(environmentSignature(city)).toBe(`${environmentSignature(presetFor())}|city`);
  });
});

describe("outdoor settings: ground shader", () => {
  const compile = (setting: (typeof OUTDOOR_SETTINGS)[number]): string => {
    const style = createOutdoorStyle(setting, new Texture());
    const shader = {
      uniforms: {},
      vertexShader: "#include <common>\n#include <begin_vertex>\n",
      fragmentShader: "#include <common>\n#include <map_fragment>\n#include <emissivemap_fragment>\n"
    };
    (style.groundMaterial.onBeforeCompile as unknown as (params: object) => void)(shader);
    style.dispose();
    return `${shader.vertexShader}\n${shader.fragmentShader}`;
  };

  it("injects one ground recipe per setting and the vertex position as terrain coordinates", () => {
    const marks: Record<(typeof OUTDOOR_SETTINGS)[number], string> = {
      garden: "float soil =",
      residential: "float ringDist =",
      city: "vec3 blockCol =",
      village: "vec3 cropCol =",
      forest: "vec3 forestFloor =",
      waterside: "vec3 sandCol ="
    };
    for (const setting of OUTDOOR_SETTINGS) {
      const fragment = compile(setting);
      expect(fragment, setting).toContain(marks[setting]);
      expect(fragment, setting).toContain("vTerrainXZ = position.xz;");
      for (const other of OUTDOOR_SETTINGS) {
        if (other === setting) continue;
        // 小区与城市共用环路那一段，其余各写各的
        if ((setting === "residential" || setting === "city") && (other === "residential" || other === "city")) continue;
        expect(fragment, `${setting} must not contain ${other}`).not.toContain(marks[other]);
      }
    }
    // 只有城市按楼板以外的半径切街区，需要知道平整半径
    expect(compile("city")).toContain("uniform float uFlatRadius;");
    expect(compile("garden")).toContain("uniform float uFlatRadius;");
  });
});

describe("outdoor settings: scene", () => {
  it("builds a different set of props for each setting", () => {
    expect(propNames(mount(OUTDOOR_DEFAULT).scene)).toEqual([]);
    expect(propNames(mount("residential").scene)).toEqual([
      "outdoor-hedges",
      "outdoor-lamp-heads",
      "outdoor-lamp-poles",
      "outdoor-slabs",
      "outdoor-tree-crowns",
      "outdoor-tree-trunks"
    ]);
    expect(propNames(mount("city").scene)).toEqual([
      "outdoor-lamp-heads",
      "outdoor-lamp-poles",
      "outdoor-tower-glass",
      "outdoor-tower-walls"
    ]);
    expect(propNames(mount("village").scene)).toEqual([
      "outdoor-house-roofs",
      "outdoor-house-walls",
      "outdoor-tree-crowns",
      "outdoor-tree-trunks"
    ]);
    expect(propNames(mount("forest").scene)).toEqual(["outdoor-hills", "outdoor-tree-crowns", "outdoor-tree-trunks"]);
    expect(propNames(mount("waterside").scene)).toEqual([
      "outdoor-hills",
      "outdoor-pier",
      "outdoor-reeds",
      "outdoor-tree-crowns",
      "outdoor-tree-trunks",
      "outdoor-water"
    ]);
  });

  it("gives styles with a ring road more flat ground and rebuilds it when the setting changes", () => {
    const halfDiagonal = Math.hypot(13, 10.4) / 2;
    const { scene, env } = mount("city");
    expect(groundFlatRadiusInScene(scene)).toBeCloseTo(halfDiagonal + OUTDOOR_FLAT_MARGIN.city, 5);
    expect(OUTDOOR_FLAT_MARGIN.city).toBeGreaterThan(OUTDOOR_FLAT_MARGIN.garden);
    expect(groundFlatRadius(13, 10.4, OUTDOOR_FLAT_MARGIN.city)).toBeCloseTo(halfDiagonal + OUTDOOR_FLAT_MARGIN.city, 5);

    env.apply(presetFor(OUTDOOR_DEFAULT));
    expect(groundFlatRadiusInScene(scene)).toBeCloseTo(halfDiagonal + OUTDOOR_FLAT_MARGIN.garden, 5);
    expect(all(scene, (node) => node.name === "outdoor-tower-walls")).toHaveLength(0);
    // 之前那套陈设要真的从场景里拿掉，不是留着隐藏
    expect(all(scene, (node) => node.name.startsWith("outdoor-"))).toHaveLength(0);
    env.dispose();
  });

  it("stands every prop on the terrain curve", () => {
    const { scene } = mount("village");
    const walls = all<InstancedMesh>(scene, (node) => node.name === "outdoor-house-walls")[0];
    const roofs = all<InstancedMesh>(scene, (node) => node.name === "outdoor-house-roofs")[0];
    expect(walls && roofs).toBeTruthy();
    if (!walls || !roofs) return;
    const matrix = new Matrix4();
    const flat = groundFlatRadius(13, 10.4, OUTDOOR_FLAT_MARGIN.village);
    for (let index = 0; index < walls.count; index++) {
      walls.getMatrixAt(index, matrix);
      const x = matrix.elements[12];
      const z = matrix.elements[14];
      const height = matrix.elements[5];
      // 绕 y 轴旋转之后，缩放在矩阵的列向量长度里
      const depth = Math.hypot(matrix.elements[8], matrix.elements[10]);
      const base = matrix.elements[13];
      // 脚取下坡那一侧的地面，再往下压 15 cm
      expect(base).toBeCloseTo(groundHeightAt(Math.hypot(x, z) + depth / 2, flat) - 0.15, 5);
      roofs.getMatrixAt(index, matrix);
      // 屋顶坐在墙顶上
      expect(matrix.elements[13]).toBeCloseTo(base + height, 5);
      expect(matrix.elements[13] - base).toBeGreaterThan(3);
    }
  });

  it("sinks a tall prop that stands between the camera and the home, and lifts it when the camera moves on", () => {
    const { scene, env } = mount("city");
    const towers = [
      ...all<InstancedMesh>(scene, (node) => node.name === "outdoor-tower-walls"),
      ...all<InstancedMesh>(scene, (node) => node.name === "outdoor-tower-glass")
    ];
    expect(towers.length).toBeGreaterThan(0);
    const mesh = towers[0];
    const matrix = new Matrix4();
    let target = 0;
    let farthest = 0;
    for (let index = 0; index < mesh.count; index++) {
      mesh.getMatrixAt(index, matrix);
      const radius = Math.hypot(matrix.elements[12], matrix.elements[14]);
      if (radius > farthest) {
        farthest = radius;
        target = index;
      }
    }
    mesh.getMatrixAt(target, matrix);
    const x = matrix.elements[12];
    const z = matrix.elements[14];
    const top = matrix.elements[13];
    const camera = new PerspectiveCamera(38, 1.6, 0.1, 400);

    // 相机在这栋楼外侧、正对户型：楼挡在中间，沉到地面以下
    camera.position.set(x * 2.4, 16, z * 2.4);
    env.frame(camera, 0);
    mesh.getMatrixAt(target, matrix);
    expect(matrix.elements[13]).toBeLessThan(top - 5);

    // 相机绕到户型另一侧：楼在户型背后，不再挡路
    camera.position.set(-x * 2.4, 16, -z * 2.4);
    env.frame(camera, 0);
    mesh.getMatrixAt(target, matrix);
    expect(matrix.elements[13]).toBeCloseTo(top, 5);
    env.dispose();
  });

  it("keeps the lake animated without precipitation", () => {
    const lake = mount("waterside");
    expect(lake.env.animated).toBe(true);
    expect(lake.env.precipitating).toBe(false);
    lake.env.dispose();
    for (const setting of ["garden", "residential", "city", "village", "forest"] as const) {
      const other = mount(setting);
      expect(other.env.animated, setting).toBe(false);
      other.env.dispose();
    }
  });
});
