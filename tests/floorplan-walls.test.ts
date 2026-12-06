import { describe, expect, it } from "vitest";

import { buildWallNetwork, edgeInwardNormal, solidSpans, wallBoxes, type WallRun } from "../src/domain/floorplan/walls";
import { buildFloorplanGeometry } from "../src/domain/floorplan/layer";
import { parseFloorplanDocument } from "../src/domain/floorplan/parse";
import type { FloorplanDocument, FloorplanGeometryLayer } from "../src/domain/floorplan/types";

function layerOf(rooms: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}): FloorplanGeometryLayer {
  const parsed = parseFloorplanDocument({ version: 1, unit: "m", floors: [{ id: "f1", rooms, ...extra }] });
  expect(parsed.doc).not.toBeNull();
  return buildFloorplanGeometry(parsed.doc!, [], [])[0];
}

const findRun = (layer: FloorplanGeometryLayer, pick: (run: { ux: number; uy: number; start: number; end: number; ox: number; oy: number }) => boolean) =>
  buildWallNetwork(layer).runs.find(pick);

/**
 * 厨房与次卧并排坐在客餐厅上方：厨房的底边（2 m）和客餐厅的顶边（6 m）共线重叠，
 * 这正是「门开了洞却被邻居家的实心墙焊死」的现场。
 */
const KITCHEN_OVER_LIVING = [
  { id: "l", name: "客餐厅", points: [[0, 2.5], [6, 2.5], [6, 6], [0, 6]] },
  { id: "k", name: "厨房", points: [[2, 1.5], [4, 1.5], [4, 2.5], [2, 2.5]] },
  { id: "r", name: "次卧", points: [[4, 1.5], [6, 1.5], [6, 2.5], [4, 2.5]] }
];

describe("buildWallNetwork", () => {
  it("merges partially overlapping collinear edges into one wall run", () => {
    const layer = layerOf(KITCHEN_OVER_LIVING);
    const run = findRun(layer, (candidate) => Math.abs(candidate.uy) < 1e-9 && Math.abs(candidate.oy - 2.5) < 1e-9);
    expect(run).toBeDefined();
    expect(run!.start).toBeCloseTo(0, 6);
    expect(run!.end).toBeCloseTo(6, 6);
    // 沿这条墙从西往东：只有客餐厅 → 厨房|客餐厅 → 次卧|客餐厅
    const sides = [...run!.atoms]
      .sort((a, b) => a.start - b.start)
      .map((atom) => [atom.left?.roomId ?? null, atom.right?.roomId ?? null].sort().join("+"));
    expect(sides).toEqual(["l+", "k+l", "l+r"]);
  });

  it("cuts a door opening into the long neighbour wall, not only into the edge it was drawn on", () => {
    const layer = layerOf(KITCHEN_OVER_LIVING, { doors: [{ id: "d1", at: [3, 2.5], width: 0.8 }] });
    const run = findRun(layer, (candidate) => Math.abs(candidate.uy) < 1e-9 && Math.abs(candidate.oy - 2.5) < 1e-9);
    expect(run!.openings).toHaveLength(1);
    expect(run!.openings[0]).toMatchObject({ fixtureId: "d1", kind: "door", sill: 0, top: 2.05 });
    expect(run!.openings[0].start).toBeCloseTo(2.6, 6);
    expect(run!.openings[0].end).toBeCloseTo(3.4, 6);
    // 整面墙只剩门两侧的实心段：不再有一块从 2 到 4 的「厨房底边」盖在洞上
    expect(solidSpans(run!, 0, 2.7).map((span) => [span.start, span.end])).toEqual([
      [expect.closeTo(0, 6), expect.closeTo(2.6, 6)],
      [expect.closeTo(3.4, 6), expect.closeTo(6, 6)]
    ]);
  });

  it("treats two edges a few centimetres apart as one wall, centred on the gap", () => {
    // 两间房没贴严，中间留了 6cm 缝：以前立出两道互相穿插的墙，俯视时压顶叠在一起闪
    const layer = layerOf([
      { id: "a", name: "南屋", points: [[0, 0], [4, 0], [4, 3], [0, 3]] },
      { id: "b", name: "北屋", points: [[0, 3.06], [4, 3.06], [4, 6], [0, 6]] }
    ]);
    // 只看两间房之间那一段（y≈3），南北两头的外墙不算
    const runs = buildWallNetwork(layer).runs.filter(
      (candidate) => Math.abs(candidate.uy) < 1e-9 && candidate.oy > 2.5 && candidate.oy < 3.5
    );
    expect(runs).toHaveLength(1);
    expect(runs[0].oy).toBeCloseTo(3.03, 6);
    expect(runs[0].atoms).toHaveLength(1);
    // 一颗原子段，两间房各在一侧（哪边算左取决于基准边的方向，不写死）
    expect([runs[0].atoms[0].left?.roomId, runs[0].atoms[0].right?.roomId].sort()).toEqual(["a", "b"]);
    // 洞口照常能切进这堵墙
    const withDoor = layerOf(
      [
        { id: "a", name: "南屋", points: [[0, 0], [4, 0], [4, 3], [0, 3]] },
        { id: "b", name: "北屋", points: [[0, 3.06], [4, 3.06], [4, 6], [0, 6]] }
      ],
      { doors: [{ id: "d1", at: [2, 3], width: 0.8 }] }
    );
    const run = buildWallNetwork(withDoor).runs.find(
      (candidate) => Math.abs(candidate.uy) < 1e-9 && candidate.oy > 2.5 && candidate.oy < 3.5
    )!;
    expect(run.openings).toHaveLength(1);
    expect(solidSpans(run, 0, 2.7)).toHaveLength(2);
  });

  it("keeps two walls that are further apart than one wall thickness", () => {
    const layer = layerOf([
      { id: "a", name: "南屋", points: [[0, 0], [4, 0], [4, 3], [0, 3]] },
      { id: "b", name: "北屋", points: [[0, 3.4], [4, 3.4], [4, 6], [0, 6]] }
    ]);
    const runs = buildWallNetwork(layer).runs.filter(
      (candidate) => Math.abs(candidate.uy) < 1e-9 && candidate.oy > 2.5 && candidate.oy < 3.5
    );
    expect(runs.map((run) => run.oy).sort((x, y) => x - y)).toEqual([expect.closeTo(3, 6), expect.closeTo(3.4, 6)]);
  });

  it("keeps the wall under and over a window", () => {
    const layer = layerOf(
      [{ id: "a", name: "卧室", points: [[0, 0], [4, 0], [4, 4], [0, 4]] }],
      { windows: [{ id: "w1", at: [2, 0], width: 1.2, sill: 0.9, height: 1.4 }] }
    );
    const run = findRun(layer, (candidate) => Math.abs(candidate.oy) < 1e-9 && Math.abs(candidate.uy) < 1e-9);
    expect(run!.openings[0]).toMatchObject({ kind: "window", sill: 0.9, top: 2.3 });
    // 窗台以下、窗顶以上都还是墙
    expect(solidSpans(run!, 0, 0.9)).toHaveLength(1);
    expect(solidSpans(run!, 2.3, 2.7)).toHaveLength(1);
    expect(solidSpans(run!, 0.9, 2.3)).toHaveLength(2);
  });

  it("cuts a T junction so a door on the stem opens into both rooms", () => {
    const layer = layerOf([
      { id: "w", name: "西屋", points: [[0, 0], [4, 0], [4, 4], [0, 4]] },
      { id: "n", name: "北屋", points: [[4, 0], [8, 0], [8, 2], [4, 2]] },
      { id: "s", name: "南屋", points: [[4, 2], [8, 2], [8, 4], [4, 4]] },
      { id: "e", name: "东屋", points: [[8, 0], [12, 0], [12, 4], [8, 4]] }
    ]);
    const vertical = findRun(layer, (candidate) => Math.abs(candidate.ux) < 1e-9 && Math.abs(candidate.ox - 4) < 1e-9);
    expect(vertical).toBeDefined();
    expect(vertical!.start).toBeCloseTo(0, 6);
    expect(vertical!.end).toBeCloseTo(4, 6);
    // T 型相接处没有重复的墙：整条 x=4 只有一条墙段
    const duplicates = buildWallNetwork(layer).runs.filter((run) => Math.abs(run.ux) < 1e-9 && Math.abs(run.ox - 4) < 1e-9);
    expect(duplicates).toHaveLength(1);
  });

  it("derives the inner normal from the polygon winding, not from the bounding box", () => {
    // L 形房间的包围盒中心正好落在内凹角上：按包围盒判内法向会判错
    const layer = layerOf([
      { id: "l", name: "L 形客厅", points: [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]] },
      { id: "n", name: "书房", points: [[2, 2], [6, 2], [6, 4], [2, 4]] }
    ]);
    const room = layer.rooms.find((candidate) => candidate.roomId === "l")!;
    // (2,2)→(2,4) 这条边的房间在西侧；(2,4)→(0,4) 这条边的房间在北侧
    expect(edgeInwardNormal(room, 3)).toEqual([-1, 0]);
    expect(edgeInwardNormal(room, 4)).toEqual([0, -1]);
    const run = findRun(layer, (candidate) => Math.abs(candidate.ux) < 1e-9 && Math.abs(candidate.ox - 2) < 1e-9);
    expect(run).toBeDefined();
    const atom = run!.atoms[0];
    expect(atom.left?.roomId).toBe("l");
    expect(atom.right?.roomId).toBe("n");
  });

  it("marks walls with a room on only one side", () => {
    const layer = layerOf([{ id: "a", name: "独屋", points: [[0, 0], [4, 0], [4, 3], [0, 3]] }]);
    const network = buildWallNetwork(layer);
    expect(network.runs).toHaveLength(4);
    for (const run of network.runs) {
      expect(run.atoms).toHaveLength(1);
      const atom = run.atoms[0];
      expect(atom.left?.roomId === "a" || atom.right?.roomId === "a").toBe(true);
      expect(atom.left === null || atom.right === null).toBe(true);
    }
  });

  it("only rails the outdoor edges that no wall covers", () => {
    const layer = layerOf(
      [
        { id: "l", name: "客厅", points: [[0, 0], [4, 0], [4, 4], [0, 4]] },
        { id: "b", name: "阳台", points: [[4, 0], [6, 0], [6, 4], [4, 4]], outdoor: true }
      ],
      { doors: [{ id: "d1", at: [4, 2], width: 0.9 }] }
    );
    const { rails } = buildWallNetwork(layer);
    // 阳台三面朝外要栏杆；与客厅共用的那条已经被墙（带门洞）占了
    expect(rails).toHaveLength(3);
    expect(rails.some((rail) => Math.abs(rail.x1 - 4) < 1e-9 && Math.abs(rail.x2 - 4) < 1e-9)).toBe(false);
  });

  it("ignores fixtures that never snapped to a wall", () => {
    const layer = layerOf(
      [{ id: "a", name: "卧室", points: [[0, 0], [4, 0], [4, 4], [0, 4]] }],
      { doors: [{ id: "lost", at: [40, 40], width: 0.9 }] }
    );
    const network = buildWallNetwork(layer);
    expect(network.runs.flatMap((run) => run.openings)).toHaveLength(0);
  });
});

describe("wallBoxes", () => {
  const sharedWall = (extra: Record<string, unknown>): WallRun => {
    const layer = layerOf(KITCHEN_OVER_LIVING, extra);
    const run = findRun(layer, (candidate) => Math.abs(candidate.uy) < 1e-9 && Math.abs(candidate.oy - 2.5) < 1e-9);
    expect(run).toBeDefined();
    return run!;
  };
  const shape = (run: WallRun, wallHeight: number) =>
    wallBoxes(run, run.start, run.end, wallHeight)
      .map((box) => [box.start, box.end, box.bottom, box.top].map((value) => Math.round(value * 1000) / 1000))
      .sort((a, b) => a[0] - b[0] || a[2] - b[2]);

  it("keeps a lintel over a door when the wall is taller than the door", () => {
    const run = sharedWall({ doors: [{ id: "d1", at: [3, 2.5], width: 0.8 }] });
    expect(shape(run, 2.7)).toEqual([
      [0, 2.6, 0, 2.7],
      [2.6, 3.4, 2.05, 2.7],
      [3.4, 6, 0, 2.7]
    ]);
  });

  it("drops the lintel when the cut wall is lower than the door", () => {
    const run = sharedWall({ doors: [{ id: "d1", at: [3, 2.5], width: 0.8 }] });
    expect(shape(run, 1.6)).toEqual([
      [0, 2.6, 0, 1.6],
      [3.4, 6, 0, 1.6]
    ]);
  });

  it("keeps the wall under and over a window", () => {
    const run = sharedWall({ windows: [{ id: "w1", at: [3, 2.5], width: 1.2, height: 1.4, sill: 0.9 }] });
    expect(shape(run, 2.7)).toEqual([
      [0, 2.4, 0, 2.7],
      [2.4, 3.6, 0, 0.9],
      [2.4, 3.6, 2.3, 2.7],
      [3.6, 6, 0, 2.7]
    ]);
  });

  it("only builds the stretch it was asked for, so neighbouring atoms never draw the same wall twice", () => {
    const run = sharedWall({ doors: [{ id: "d1", at: [3, 2.5], width: 0.8 }] });
    // 这条墙的原子段是 0–2 / 2–4 / 4–6；逐段立盒子后拼起来必须恰好铺满整条墙、不重不漏
    const pieces = run.atoms.flatMap((atom) => wallBoxes(run, atom.start, atom.end, 2.7));
    const coveredAt = (t: number): number => pieces.filter((box) => box.start <= t && box.end >= t).reduce((sum, box) => sum + (box.top - box.bottom), 0);
    for (const t of [0.5, 1.9, 2.1, 2.5, 3, 3.9, 4.1, 5.5]) {
      // 门洞那一节只有过梁（0.65 m），其余各处都是整墙 2.7 m
      expect(coveredAt(t)).toBeCloseTo(t > 2.6 && t < 3.4 ? 0.65 : 2.7, 6);
    }
    // 中间原子段自己不该伸出 2–4
    for (const box of wallBoxes(run, 2, 4, 2.7)) {
      expect(box.start).toBeGreaterThanOrEqual(2 - 1e-9);
      expect(box.end).toBeLessThanOrEqual(4 + 1e-9);
    }
  });
});

describe("appearance fields survive a document round trip", () => {
  const doc: FloorplanDocument = {
    version: 1,
    unit: "m",
    floors: [
      {
        id: "f1",
        ceilingHeight: 2.85,
        rooms: [
          {
            id: "r",
            name: "主卧",
            points: [[0, 0], [4, 0], [4, 4], [0, 4]],
            floor: { material: "wood", color: "#c89666" },
            wall: { material: "paint", color: "#eef2f5" }
          }
        ],
        doors: [{ id: "d1", at: [2, 0], width: 0.9, state: "open", material: "paint", color: "#ffffff" }],
        windows: [{ id: "w1", at: [4, 2], width: 1.2, material: "metal", color: "#333333" }],
        furniture: [
          {
            id: "sofa",
            type: "sofa",
            at: [2, 3],
            rotation: 180,
            style: { body: { color: "#7a8b99", material: "fabric" }, accent: { material: "metal" } }
          }
        ]
      }
    ]
  };

  it("keeps valid style fields and layer defaults", () => {
    const parsed = parseFloorplanDocument(JSON.parse(JSON.stringify(doc)));
    expect(parsed.doc).toEqual(doc);
    const layer = buildFloorplanGeometry(parsed.doc!, [], [])[0];
    expect(layer.ceilingHeight).toBe(2.85);
    expect(layer.rooms[0].floor).toEqual({ material: "wood", color: "#c89666" });
    expect(layer.rooms[0].wall).toEqual({ material: "paint", color: "#eef2f5" });
    expect(layer.doors[0]).toMatchObject({ state: "open", material: "paint", color: "#ffffff" });
    expect(layer.windows[0]).toMatchObject({ material: "metal", color: "#333333" });
    expect(layer.furniture[0].style).toEqual({ body: { color: "#7a8b99", material: "fabric" }, accent: { material: "metal" } });
  });

  it("fills in the defaults that keep the current look", () => {
    const parsed = parseFloorplanDocument({
      version: 1,
      unit: "m",
      floors: [
        {
          id: "f1",
          rooms: [{ id: "r", points: [[0, 0], [4, 0], [4, 4], [0, 4]] }],
          doors: [
            { id: "swing", at: [1, 0], width: 0.9 },
            { id: "slide", at: [3, 0], width: 1.6, kind: "sliding" }
          ],
          windows: [{ id: "w1", at: [4, 2], width: 1.2 }]
        }
      ]
    });
    const layer = buildFloorplanGeometry(parsed.doc!, [], [])[0];
    expect(layer.ceilingHeight).toBe(2.7);
    expect(layer.rooms[0].floor).toBeNull();
    expect(layer.rooms[0].wall).toBeNull();
    expect(layer.doors[0]).toMatchObject({ id: "swing", state: "closed", material: "wood", color: null });
    expect(layer.doors[1]).toMatchObject({ id: "slide", state: "closed", material: "glass", color: null });
    expect(layer.windows[0]).toMatchObject({ material: "paint", color: null });
    expect(layer.furniture).toEqual([]);
  });

  it("drops malformed style values instead of poisoning the document", () => {
    const parsed = parseFloorplanDocument({
      version: 1,
      unit: "m",
      floors: [
        {
          id: "f1",
          rooms: [
            { id: "r", points: [[0, 0], [4, 0], [4, 4], [0, 4]], floor: { material: "lava", color: "red" }, wall: { color: 12 } },
            { id: "bad", points: [[5, 0], [9, 0], [9, 4], [5, 4]], floor: "carpet" }
          ],
          doors: [{ id: "d1", at: [1, 0], width: 0.9, state: "missing", material: "gold", color: "#12" }],
          windows: [{ id: "w1", at: [4, 2], width: 1.2, state: "open", material: "glass" }],
          furniture: [
            { id: "a", type: "bed", at: [2, 2], style: "red" },
            { id: "b", type: "desk", at: [6, 2], style: { body: { color: "nope", material: "plasma" }, tail: { color: "#ffffff" } } },
            { id: "c", type: "desk", at: [7, 3], style: { body: { material: "gold" } } }
          ]
        }
      ]
    });
    const floor = parsed.doc!.floors[0];
    expect(floor.rooms[0].floor).toBeUndefined();
    expect(floor.rooms[0].wall).toBeUndefined();
    expect(floor.rooms[1].floor).toBeUndefined();
    expect(floor.doors![0]).toEqual({ id: "d1", at: [1, 0], width: 0.9 });
    // 窗不保留开启状态；玻璃对窗框不是合法材质
    expect(floor.windows![0]).toEqual({ id: "w1", at: [4, 2], width: 1.2 });
    expect(floor.furniture![0].style).toBeUndefined();
    expect(floor.furniture![1].style).toBeUndefined();
    expect(floor.furniture![2].style).toBeUndefined();
  });
});
