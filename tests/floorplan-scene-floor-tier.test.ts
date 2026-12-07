import { describe, expect, it } from "vitest";
import { PerspectiveCamera, Raycaster, Scene, Vector3, type Mesh, type MeshStandardMaterial } from "three";

import {
  buildFloorGroup,
  layerCenter,
  pickRoomAt,
  roomFloorPieces,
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

function layerOf(rooms: { id: string; points: [number, number][] }[]): FloorplanGeometryLayer {
  const parsed = parseFloorplanDocument({
    version: 1,
    unit: "m",
    floors: [{ id: "f1", rooms: rooms.map((room) => ({ id: room.id, name: room.id, points: room.points })) }]
  });
  expect(parsed.doc).not.toBeNull();
  return buildFloorplanGeometry(parsed.doc!, [], [])[0];
}

function overlappingRooms(): FloorplanGeometryLayer {
  return layerOf([
    { id: "living", points: LIVING },
    { id: "bed", points: BEDROOM }
  ]);
}

function floorOf(group: ReturnType<typeof buildFloorGroup>, roomId: string): Mesh | null {
  let found: Mesh | null = null;
  group.traverse((node) => {
    if (!found && node.userData.roomId === roomId && (node as Mesh).isMesh) found = node as Mesh;
  });
  return found;
}

function requireFloor(group: ReturnType<typeof buildFloorGroup>, roomId: string): Mesh {
  const found = floorOf(group, roomId);
  expect(found).not.toBeNull();
  return found!;
}

/** 从正上方往下打一条射线，看哪些房间的地面被命中（地面重叠时一条射线会打中多块）。 */
function floorsUnder(group: ReturnType<typeof buildFloorGroup>, layer: FloorplanGeometryLayer, x: number, y: number): string[] {
  const scene = new Scene();
  scene.add(group);
  const [cx, cy] = layerCenter(layer);
  const origin = new Vector3(x - cx, 5, y - cy);
  const ray = new Raycaster(origin, new Vector3(0, -1, 0));
  scene.updateMatrixWorld(true);
  const hit = ray.intersectObject(group, true).map((entry) => entry.object.userData.roomId).filter(Boolean);
  // 同一块地面被切成的相邻三角形会各中一次，按房间去重
  return [...new Set(hit)];
}

/** 地面几何在平面上的总面积（平方米）。 */
function floorArea(mesh: Mesh): number {
  const position = mesh.geometry.getAttribute("position");
  let sum = 0;
  for (let index = 0; index + 2 < position.count; index += 3) {
    const a = new Vector3().fromBufferAttribute(position, index);
    const b = new Vector3().fromBufferAttribute(position, index + 1);
    const c = new Vector3().fromBufferAttribute(position, index + 2);
    sum += Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x)) / 2;
  }
  return sum;
}

describe("3D 地面重叠：大房间的地面把小房间那块挖掉", () => {
  it("removes the contained bedroom from the living-room floor so no two floors overlap", () => {
    const layer = overlappingRooms();
    const group = buildFloorGroup(layer, PALETTE, new Set<string>(), new Map(), 30, null, 45);
    const living = requireFloor(group, "living");
    const bed = requireFloor(group, "bed");
    // 次卧中心：只剩次卧自己的地面；客餐厅里次卧之外的一点：只剩客餐厅
    expect(floorsUnder(group, layer, 8.3, 8.1)).toEqual(["bed"]);
    expect(floorsUnder(group, layer, 2.4, 5.5)).toEqual(["living"]);
    // 挖掉的那块 = 次卧 ∩ 客餐厅：次卧右下角有 0.0063 m² 伸在客餐厅多边形外
    //（客餐厅右边缘在 y=6.4 处是 x=9.7505，到 y=7.73 才越过 x=9.76），那一条留给客餐厅
    expect(floorArea(living)).toBeCloseTo(51.18015 - (9.9078 - 0.0063), 3);
    expect(floorArea(bed)).toBeCloseTo(9.908, 2);
    expect(bed.userData.roomArea).toBeCloseTo(9.908, 3);
  });

  it("keeps every floor at the same height whether the room is lit or not", () => {
    const layer = overlappingRooms();
    const lit = buildFloorGroup(layer, PALETTE, new Set(["living"]), new Map(), 30, null, 45);
    const plain = buildFloorGroup(layer, PALETTE, new Set(), new Map(), 30, null, 45);
    for (const roomId of ["living", "bed"]) {
      expect(requireFloor(lit, roomId).position.y).toBe(0);
      expect(requireFloor(plain, roomId).position.y).toBe(0);
    }
    // 亮灯只换材质（暖色自发光），不再靠抬高几毫米分先后
    const litMaterial = requireFloor(lit, "living").material as MeshStandardMaterial;
    expect(litMaterial.emissiveIntensity).toBeGreaterThan(0);
    // 贴图相位不变：UV 仍取 (x, −z)
    const position = requireFloor(lit, "bed").geometry.getAttribute("position");
    const uv = requireFloor(lit, "bed").geometry.getAttribute("uv");
    expect(uv.getX(0)).toBeCloseTo(position.getX(0), 6);
    expect(uv.getY(0)).toBeCloseTo(-position.getZ(0), 6);
  });

  it("clips chained overlaps (equal-area rooms inside the big one) by area order", () => {
    const layer = layerOf([
      { id: "big", points: [[0, 0], [8, 0], [8, 8], [0, 8]] },
      { id: "a", points: [[1, 1], [4, 1], [4, 4], [1, 4]] },
      { id: "b", points: [[2, 2], [5, 2], [5, 5], [2, 5]] }
    ]);
    const group = buildFloorGroup(layer, PALETTE, new Set<string>(), new Map(), 30, null, 45);
    // a、b 面积相同：按文档顺序分层，后者压在前者上
    expect(floorsUnder(group, layer, 1.5, 1.5)).toEqual(["a"]);
    expect(floorsUnder(group, layer, 4.5, 4.5)).toEqual(["b"]);
    expect(floorsUnder(group, layer, 2.5, 2.5)).toEqual(["b"]);
    expect(floorsUnder(group, layer, 7, 7)).toEqual(["big"]);
    expect(floorArea(requireFloor(group, "big"))).toBeCloseTo(64 - 9 - 9 + 4, 5);
    expect(floorArea(requireFloor(group, "a"))).toBeCloseTo(9 - 4, 5);
    expect(floorArea(requireFloor(group, "b"))).toBeCloseTo(9, 5);
  });

  it("leaves rooms that only share an edge untouched", () => {
    const layer = layerOf([
      { id: "left", points: [[0, 0], [4, 0], [4, 4], [0, 4]] },
      { id: "right", points: [[4, 0], [8, 0], [8, 4], [4, 4]] }
    ]);
    const group = buildFloorGroup(layer, PALETTE, new Set<string>(), new Map(), 30, null, 45);
    expect(floorArea(requireFloor(group, "left"))).toBeCloseTo(16, 6);
    expect(floorArea(requireFloor(group, "right"))).toBeCloseTo(16, 6);
    // 四边形还是两个三角形，没被多余的刀切过
    expect(requireFloor(group, "left").geometry.getAttribute("position").count).toBe(6);
    expect(floorsUnder(group, layer, 2, 2)).toEqual(["left"]);
    expect(floorsUnder(group, layer, 6, 2)).toEqual(["right"]);
  });

  it("drops a floor that is completely covered by a smaller room drawn above it", () => {
    const SQUARE: [number, number][] = [[0, 0], [4, 0], [4, 4], [0, 4]];
    const layer = layerOf([
      { id: "dup", points: SQUARE },
      { id: "bed", points: SQUARE }
    ]);
    // 两块同形状：按顺序后者（bed）在上，前者整块被盖住就不画
    expect(floorOf(buildFloorGroup(layer, PALETTE, new Set<string>(), new Map(), 30, null, 45), "dup")).toBeNull();
    expect(floorOf(buildFloorGroup(layer, PALETTE, new Set<string>(), new Map(), 30, null, 45), "bed")).not.toBeNull();
  });

  it("exposes the clipped region as convex pieces", () => {
    const layer = overlappingRooms();
    const [living, bed] = layer.rooms;
    const pieces = roomFloorPieces(living, [bed]);
    const area = pieces.reduce((sum, piece) => sum + floorAreaOf(piece), 0);
    expect(area).toBeCloseTo(51.18015 - (9.9078 - 0.0063), 3);
    expect(roomFloorPieces(bed, [])).toHaveLength(2);
    // 每一块都是凸的：任意顶点的拐角不向内折
    for (const piece of pieces) {
      let sign = 0;
      for (let index = 0; index < piece.length; index += 1) {
        const a = piece[index];
        const b = piece[(index + 1) % piece.length];
        const c = piece[(index + 2) % piece.length];
        const turn = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
        if (Math.abs(turn) > 1e-9) {
          if (!sign) sign = Math.sign(turn);
          expect(Math.sign(turn)).toBe(sign);
        }
      }
    }
  });

  it("picks the smaller room when a click lands on the overlap", () => {
    const layer = overlappingRooms();
    const group = buildFloorGroup(layer, PALETTE, new Set<string>(), new Map(), 30, null, 45);
    const scene = new Scene();
    scene.add(group);
    const bed = requireFloor(group, "bed");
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

function floorAreaOf(piece: [number, number][]): number {
  let sum = 0;
  for (let index = 1; index + 1 < piece.length; index += 1) {
    const [a, b, c] = [piece[0], piece[index], piece[index + 1]];
    sum += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
  }
  return sum;
}
