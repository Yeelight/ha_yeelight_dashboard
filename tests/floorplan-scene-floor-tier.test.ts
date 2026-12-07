import { describe, expect, it } from "vitest";
import { PerspectiveCamera, Scene, Vector3, type Mesh, type MeshStandardMaterial } from "three";

import {
  buildFloorGroup,
  pickRoomAt,
  type ScenePalette
} from "../src/features/floorplan/components/scene-3d";
import { buildFloorplanGeometry } from "../src/domain/floorplan/layer";
import { parseFloorplanDocument } from "../src/domain/floorplan/parse";
import type { FloorplanGeometryLayer } from "../src/domain/floorplan/types";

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

/** 客餐厅的 L 形多边形把整间次卧包在里面（验证容器里真实的重叠关系）。 */
const LIVING: [number, number][] = [
  [3.26, 2.5], [7.05, 2.49], [7.05, 3.58], [8.62, 3.61], [8.61, 4.93], [9.74, 4.92],
  [9.78, 10.54], [3.19, 10.53], [3.16, 6.44], [1.46, 6.45], [1.47, 4.71], [3.27, 4.74]
];
const BEDROOM: [number, number][] = [[6.82, 6.4], [9.76, 6.4], [9.76, 9.77], [6.82, 9.77]];

function overlappingRooms(): FloorplanGeometryLayer {
  const parsed = parseFloorplanDocument({
    version: 1,
    unit: "m",
    floors: [{ id: "f1", rooms: [{ id: "living", name: "客餐厅", points: LIVING }, { id: "bed", name: "次卧", points: BEDROOM }] }]
  });
  expect(parsed.doc).not.toBeNull();
  return buildFloorplanGeometry(parsed.doc!, [], [])[0];
}

function floorOf(group: ReturnType<typeof buildFloorGroup>, roomId: string): Mesh {
  let found: Mesh | null = null;
  group.traverse((node) => {
    if (node.userData.roomId === roomId && (node as Mesh).isMesh) found = node as Mesh;
  });
  expect(found).not.toBeNull();
  return found!;
}

function materialOf(group: ReturnType<typeof buildFloorGroup>, roomId: string): MeshStandardMaterial {
  return floorOf(group, roomId).material as MeshStandardMaterial;
}

describe("3D 地面重叠：小房间永远压在大房间上", () => {
  it("lifts the contained room's floor towards the camera and leaves the largest room alone", () => {
    const layer = overlappingRooms();
    const group = buildFloorGroup(layer, PALETTE, new Set<string>(), new Map(), 30, null, 45);
    const living = materialOf(group, "living");
    const bed = materialOf(group, "bed");
    expect(living).not.toBe(bed);
    expect(living.polygonOffset).toBe(false);
    expect(bed.polygonOffset).toBe(true);
    expect(bed.polygonOffsetUnits).toBeLessThan(0);
    expect(floorOf(group, "bed").userData.roomArea).toBeCloseTo(9.908, 3);
    expect(floorOf(group, "living").userData.roomArea).toBeGreaterThan(floorOf(group, "bed").userData.roomArea);
  });

  it("gives equal-area rooms distinct layers so neither can flicker over the other", () => {
    const parsed = parseFloorplanDocument({
      version: 1,
      unit: "m",
      floors: [
        {
          id: "f1",
          rooms: [
            { id: "big", name: "大", points: [[0, 0], [8, 0], [8, 8], [0, 8]] },
            { id: "a", name: "甲", points: [[1, 1], [4, 1], [4, 4], [1, 4]] },
            { id: "b", name: "乙", points: [[2, 2], [5, 2], [5, 5], [2, 5]] }
          ]
        }
      ]
    });
    const layer = buildFloorplanGeometry(parsed.doc!, [], [])[0];
    const group = buildFloorGroup(layer, PALETTE, new Set<string>(), new Map(), 30, null, 45);
    const units = [materialOf(group, "a").polygonOffsetUnits, materialOf(group, "b").polygonOffsetUnits];
    expect(units[0]).not.toBe(units[1]);
    expect(units[0]).toBeLessThan(0);
    expect(units[1]).toBeLessThan(0);
  });

  it("picks the smaller room when a click lands on the overlap", () => {
    const layer = overlappingRooms();
    const group = buildFloorGroup(layer, PALETTE, new Set<string>(), new Map(), 30, null, 45);
    const scene = new Scene();
    scene.add(group);
    const bed = floorOf(group, "bed");
    bed.geometry.computeBoundingBox();
    const target = bed.geometry.boundingBox!.getCenter(new Vector3());
    const camera = new PerspectiveCamera(38, 1, 0.1, 200);
    camera.position.set(target.x, 8, target.z + 0.5);
    camera.lookAt(target);
    camera.updateMatrixWorld(true);
    scene.updateMatrixWorld(true);
    const ndc = target.clone().project(camera);
    const rect = { left: 0, top: 0, width: 400, height: 400 };
    const clientX = rect.left + ((ndc.x + 1) / 2) * rect.width;
    const clientY = rect.top + ((1 - ndc.y) / 2) * rect.height;
    expect(pickRoomAt({ camera, scene }, group, clientX, clientY, rect)).toBe("bed");
  });
});
