import { describe, expect, it } from "vitest";
import { Box3, MeshStandardMaterial, type Group, type Mesh } from "three";

import {
  CURTAIN_TRACK_CLOTH_HEIGHT_M,
  defaultFurnitureHeight,
  defaultLightShadeHeight,
  effectiveFurnitureHeight,
  standingLightDefaults
} from "../src/domain/floorplan/fixture-heights";
import { LIGHT_CATALOG, furnitureCategory, lightCategory } from "../src/domain/floorplan/catalog";
import { parseFloorplanDocument } from "../src/domain/floorplan/parse";
import { buildFloorplanGeometry } from "../src/domain/floorplan/layer";
import { assembleParts, lightShadeGeometry, plantModel, type MaterialSlot } from "../src/features/floorplan/components/furniture-models";
import { buildModel } from "../src/features/floorplan/components/model-registry";
import { buildFloorGroup, type ScenePalette } from "../src/features/floorplan/components/scene-3d";

const PALETTE: ScenePalette = {
  floor: "#d8b98c",
  floorLit: "#f6a400",
  wall: "#ede7dc",
  wallEdge: "#3a3a3a",
  furniture: "#8a6f52",
  furnitureEdge: "#4a3a2a",
  background: "#f4f1ea",
  door: "#b98a5a",
  window: "#cfe3ea"
};

const ROOM = [
  [0, 0],
  [6, 0],
  [6, 4],
  [0, 4]
];

type Furniture = Record<string, unknown> & { id: string };

function layerOf(furniture: Furniture[]) {
  const parsed = parseFloorplanDocument({
    version: 1,
    unit: "m",
    floors: [{ id: "f1", rooms: [{ id: "r", name: "客厅", points: ROOM }], furniture }]
  });
  expect(parsed.doc).not.toBeNull();
  return buildFloorplanGeometry(parsed.doc!, [], [])[0];
}

function scene(furniture: Furniture[], wallHeightM = 1.6): Group {
  return buildFloorGroup(layerOf(furniture), PALETTE, new Set(), new Map(), 30, null, 45, wallHeightM);
}

/** 场景里有没有某个网格的底面正好落在 y 上（灯杆底座这类不挂 fixtureId 的零件用它来验）。 */
function hasMeshSittingOn(group: Group, y: number): boolean {
  group.updateMatrixWorld(true);
  let found = false;
  group.traverse((node) => {
    const mesh = node as Mesh;
    if (!mesh.isMesh || found) return;
    if (Math.abs(new Box3().setFromObject(mesh).min.y - y) < 0.012) found = true;
  });
  return found;
}

/** 某件家具 / 灯具在场景里的世界包围盒（只算挂了 fixtureId 的网格）。 */
function fixtureBox(group: Group, id: string): Box3 {
  group.updateMatrixWorld(true);
  const box = new Box3();
  let found = false;
  group.traverse((node) => {
    const mesh = node as Mesh;
    if (!mesh.isMesh || mesh.userData.fixtureId !== id) return;
    box.union(new Box3().setFromObject(mesh));
    found = true;
  });
  if (!found) throw new Error(`场景里没有 ${id}`);
  return box;
}

function materials(): Record<MaterialSlot, MeshStandardMaterial> {
  const make = (): MeshStandardMaterial => new MeshStandardMaterial();
  return { body: make(), soft: make(), accent: make(), glass: make(), leaf: make(), metal: make(), water: make() };
}

/** 模型自身（未摆放）在局部坐标里的包围盒：position.y = 0 就是地面 / 安装点。 */
function modelBox(group: Group): Box3 {
  group.updateMatrixWorld(true);
  return new Box3().setFromObject(group);
}

const near = (actual: number, expected: number, tolerance = 0.005) =>
  expect(Math.abs(actual - expected)).toBeLessThan(tolerance);
const heightOf = (box: Box3): number => box.max.y - box.min.y;

describe("高度默认值：窗帘轨道的自身高度 = 帘布高度，灯具按品类给灯体高度", () => {
  it("窗帘轨道：目录里 0.06 是轨道粗细，不是用户要的「窗帘高度」，缺省按帘布高 2.45 算", () => {
    expect(furnitureCategory("curtain-track").height).toBe(0.06);
    expect(defaultFurnitureHeight("curtain-track")).toBe(CURTAIN_TRACK_CLOTH_HEIGHT_M);
    expect(effectiveFurnitureHeight({ type: "curtain-track", heightM: null })).toBe(CURTAIN_TRACK_CLOTH_HEIGHT_M);
    // 旧文档把轨道粗细（≤ 0.3）当成自身高度存了下来：读出来按「没填」处理
    expect(effectiveFurnitureHeight({ type: "curtain-track", heightM: 0.06 })).toBe(CURTAIN_TRACK_CLOTH_HEIGHT_M);
    expect(effectiveFurnitureHeight({ type: "curtain-track", heightM: 1 })).toBe(1);
    // 解析层直接把这种旧值丢掉，文档 / 立体图 / 属性面板三处口径一致
    const layer = layerOf([
      { id: "legacy", type: "curtain-track", at: [1, 0.2], heightM: 0.06 },
      { id: "real", type: "curtain-track", at: [3, 0.2], heightM: 1.2 }
    ]);
    expect(layer.furniture.find((item) => item.id === "legacy")!.heightM).toBeNull();
    expect(layer.furniture.find((item) => item.id === "real")!.heightM).toBe(1.2);
  });

  it("灯具：落地的灯给整灯高度，其余给灯罩自然高度；每一类都有默认", () => {
    expect(standingLightDefaults("floor-lamp")).toEqual({ base: 0, height: 1.58 });
    // 台灯默认立在床头柜面上，不是立在地板上
    expect(standingLightDefaults("table-lamp")).toEqual({ base: 0.5, height: 0.45 });
    expect(standingLightDefaults("pendant")).toBeNull();
    for (const light of LIGHT_CATALOG) {
      const standing = standingLightDefaults(light.key);
      expect(defaultFurnitureHeight(light.key), light.key).toBe(standing ? standing.height : defaultLightShadeHeight(light.shape, light.size));
      expect(defaultFurnitureHeight(light.key), light.key).toBeGreaterThan(0);
    }
    expect(defaultLightShadeHeight("panel", [0.6, 0.6])).toBeCloseTo(0.3 * 0.22, 6);
  });

  it("没写尺寸的灯具按灯具目录取默认尺寸，不再落到「其它家具」的 0.8 m 方块", () => {
    const layer = layerOf([{ id: "l", type: "light", light: "downlight", at: [1, 1] }]);
    expect(layer.furniture[0].size).toEqual(lightCategory("downlight")!.size);
    expect(layer.furniture[0].lightKind).toBe("downlight");
  });
});

describe("模型自身的竖向尺寸", () => {
  it("灯罩几何吃 height：面板 / 圆环 / 锥体都是这个高，圆环是躺平的而不是立着的轮子", () => {
    const size = (shape: string, height: number) => {
      const geometry = lightShadeGeometry(shape, { width: 0.4, depth: 0.4, height });
      geometry.computeBoundingBox();
      const box = geometry.boundingBox!;
      return { y: box.max.y - box.min.y, x: box.max.x - box.min.x, z: box.max.z - box.min.z };
    };
    near(size("panel", 0.08).y, 0.08);
    near(size("cone", 0.3).y, 0.3);
    near(size("strip", 0.05).y, 0.05);
    const ring = size("ring", 0.03);
    near(ring.y, 0.03, 0.002);
    near(ring.x, 0.4, 0.01);
    near(ring.z, 0.4, 0.01);
  });

  it("绿植：heightM 是整棵的高（花盆 + 树冠），不再是只把花盆拉高", () => {
    for (const height of [0.55, 1.6]) {
      const model = assembleParts(plantModel({ width: 0.5, depth: 0.5, height }), materials());
      const box = modelBox(model);
      near(box.max.y, height, 1e-6);
      expect(box.min.y).toBeGreaterThanOrEqual(-1e-6);
    }
  });
});

describe("3D 摆放：heightM / baseHeightM 按常理改变整体尺寸或离地高度", () => {
  const track = (patch: Record<string, unknown> = {}): Furniture => ({ id: "ct", type: "curtain-track", at: [3, 0.1], rotation: 0, ...patch });

  it("窗帘轨道：heightM 是帘布高度，帘布从轨道底下垂；baseHeightM 是轨道顶边离地", () => {
    // 剖切墙 1.6m：轨道顶边压到 1.58，默认 2.45 的帘布被墙高截到 1.50，贴地不穿地
    const cut = scene([track()]);
    const cutBox = fixtureBox(cut, "ct");
    near(cutBox.max.y, 1.58);
    near(cutBox.min.y, 1.58 - 0.06 - 1.5);
    // 整墙 2.7m：目录安装高度 2.55，帘布 2.45 完整展开，底边离地 4cm
    const fullBox = fixtureBox(scene([track()], 2.7), "ct");
    near(fullBox.max.y, 2.55);
    near(fullBox.min.y, 0.04);

    const custom = fixtureBox(scene([track({ heightM: 1, baseHeightM: 1.2 })]), "ct");
    near(custom.max.y, 1.2);
    near(custom.min.y, 0.14);

    // 帘布网格（userData.cloth）本身的高度就是 heightM，不再固定 0.32
    const group = scene([track({ heightM: 1, baseHeightM: 1.2 })]);
    group.updateMatrixWorld(true);
    const cloths: Mesh[] = [];
    group.traverse((node) => {
      if ((node as Mesh).isMesh && node.userData.cloth) cloths.push(node as Mesh);
    });
    expect(cloths.length).toBeGreaterThan(0);
    for (const cloth of cloths) near(heightOf(new Box3().setFromObject(cloth)), 1);
  });

  it("窗帘轨道：旧文档里的 heightM 0.06（轨道粗细）按默认帘布高度画", () => {
    const legacy = fixtureBox(scene([{ id: "ct", type: "curtain-track", at: [3, 0.1], heightM: 0.06 }]), "ct");
    near(legacy.max.y, 1.58);
    expect(legacy.min.y).toBeLessThan(0.05);
  });

  it("落地灯 / 台灯：heightM 是整灯高度（灯罩顶），baseHeightM 是底座所在面", () => {
    const lamp = (light: string, patch: Record<string, unknown> = {}): Furniture => ({ id: "lamp", type: "light", light, at: [3, 2], ...patch });
    near(fixtureBox(scene([lamp("floor-lamp")]), "lamp").max.y, 1.5); // 1.58 被剖切墙高压到 1.5
    near(fixtureBox(scene([lamp("floor-lamp")], 2.7), "lamp").max.y, 1.58);
    near(fixtureBox(scene([lamp("floor-lamp", { heightM: 1 })]), "lamp").max.y, 1);
    const raised = fixtureBox(scene([lamp("floor-lamp", { heightM: 0.6, baseHeightM: 0.45 })]), "lamp");
    near(raised.max.y, 1.05);
    // 旧文档的 mountHeight 是灯罩离地高：折算后灯罩顶基本还在原处
    near(fixtureBox(scene([lamp("floor-lamp", { mountHeight: 1.5 })], 2.7), "lamp").max.y, 1.5 + 0.1575 / 2, 0.01);

    // 台灯默认立在床头柜面上；灯罩顶 = 底座面 + 整灯高度，底座圆盘就落在底座面上
    const bedside = fixtureBox(scene([lamp("table-lamp")]), "lamp");
    near(bedside.max.y, 0.95);
    near(bedside.min.y, 0.95 - 0.1125, 0.01);
    expect(hasMeshSittingOn(scene([lamp("table-lamp")]), 0.5)).toBe(true);
    const onDesk = fixtureBox(scene([lamp("table-lamp", { baseHeightM: 0.75 })], 2.7), "lamp");
    near(onDesk.max.y, 1.2);
    expect(hasMeshSittingOn(scene([lamp("table-lamp", { baseHeightM: 0.75 })], 2.7), 0.75)).toBe(true);
  });

  it("吸顶灯 / 吊灯 / 筒灯：heightM 是灯罩竖向尺寸，加高后不穿天花、不进地板；筒灯是躺平的圆环", () => {
    const light = (kind: string, patch: Record<string, unknown> = {}): Furniture => ({ id: "l", type: "light", light: kind, at: [3, 2], ...patch });
    const ceiling = fixtureBox(scene([light("ceiling", { heightM: 0.8 })]), "l");
    near(heightOf(ceiling), 0.8);
    near(ceiling.max.y, 1.58);
    const pendant = fixtureBox(scene([light("pendant", { heightM: 0.8 })], 2.7), "l");
    near(heightOf(pendant), 0.8);
    near(pendant.min.y, 1.9 - 0.4, 0.01); // 安装高度 1.9 是灯罩中心：够放得下时仍以它为中心
    near(pendant.max.y, 1.9 + 0.4, 0.01);
    const downlight = fixtureBox(scene([light("downlight")]), "l");
    expect(heightOf(downlight)).toBeLessThan(0.05);
    near(downlight.max.x - downlight.min.x, 0.15, 0.01);
  });

  it("底边贴离地高度：挂画 / 镜子 / 空调 / 微波炉 / 摇椅这些「原点在中间」或悬空、陷地的模型也成立", () => {
    const group = scene([
      { id: "p", type: "painting", at: [1, 0.06] },
      { id: "p2", type: "painting", at: [2, 0.06], baseHeightM: 0.6 },
      { id: "m", type: "mirror", at: [3, 0.06] },
      { id: "ac", type: "air-conditioner", at: [4, 0.06] },
      { id: "mw", type: "microwave", at: [1.2, 2] },
      { id: "rc", type: "rocking-chair", at: [3, 2], rotation: 180 }
    ]);
    const painting = fixtureBox(group, "p");
    near(painting.min.y, 0.8); // 目录安装高度 1.5 被剖切墙高压到 墙高 − 自身高
    near(heightOf(painting), 0.8);
    near(fixtureBox(group, "p2").min.y, 0.6);
    near(fixtureBox(group, "p2").max.y, 1.4);
    near(fixtureBox(group, "m").min.y, 0.4);
    near(fixtureBox(group, "ac").min.y, 1.3);
    near(fixtureBox(group, "mw").min.y, 0);
    near(fixtureBox(group, "mw").max.y, 0.3);
    const rocker = fixtureBox(group, "rc");
    near(rocker.min.y, 0);
    near(heightOf(rocker), 0.723, 0.01);
  });

  it("落地家具照旧：heightM 等比拉伸，baseHeightM 整体抬高", () => {
    const group = scene([
      { id: "s", type: "sofa", at: [2, 2] },
      { id: "s2", type: "sofa", at: [2, 3], heightM: 1.2 },
      { id: "w", type: "wardrobe", at: [5, 2], rotation: 90, heightM: 1, baseHeightM: 0.4 }
    ]);
    near(heightOf(fixtureBox(group, "s")), 0.705, 0.01);
    near(fixtureBox(group, "s").min.y, 0);
    near(heightOf(fixtureBox(group, "s2")), 1.128, 0.01);
    near(fixtureBox(group, "w").min.y, 0.4);
    near(fixtureBox(group, "w").max.y, 1.4);
  });
});

describe("模型库里的部件原点约定", () => {
  it("buildModel 给出的普通落地模型，最低点在 y=0 附近（摆放层只补差、不改语义）", () => {
    for (const type of ["sofa", "bed", "wardrobe", "plant", "fan", "bathtub", "toilet"]) {
      const model = assembleParts(buildModel(type, { width: 1, depth: 1, height: 1 }), materials());
      const box = modelBox(model);
      expect(box.min.y, type).toBeGreaterThan(-0.02);
      expect(box.max.y, type).toBeGreaterThan(0.2);
    }
  });
});
