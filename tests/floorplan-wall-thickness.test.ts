import { describe, expect, it } from "vitest";

import {
  WALL_THICKNESS_M,
  WALL_THICKNESS_MAX_M,
  WALL_THICKNESS_MIN_M,
  layerWallThickness,
  resolveWallThickness,
  windowSymbol
} from "../src/domain/floorplan/geometry";
import { buildFloorplanGeometry } from "../src/domain/floorplan/layer";
import { parseFloorplanDocument } from "../src/domain/floorplan/parse";
import { appearanceSignature } from "../src/domain/floorplan/appearance";
import { buildWallNetwork } from "../src/domain/floorplan/walls";
import { planStrokeVars, wallBand, wallGapWidthM } from "../src/features/floorplan/components/plan-2d-common";
import { setWallThickness } from "../src/features/floorplan/editor/drawing";
import type { FloorplanDocument, FloorplanGeometryLayer, FloorplanWindowGeometry } from "../src/domain/floorplan/types";

const ROOMS = [{ id: "a", name: "南屋", points: [[0, 0], [4, 0], [4, 3], [0, 3]] }];
const WINDOWS = [{ id: "w1", at: [2, 0], width: 1.2 }];

/** root 落在文档根（wallThickness 在这里），floor 落在这一层里。 */
function docOf(root: Record<string, unknown> = {}, floor: Record<string, unknown> = {}): FloorplanDocument {
  const parsed = parseFloorplanDocument({ version: 1, unit: "m", floors: [{ id: "f1", rooms: ROOMS, windows: WINDOWS, ...floor }], ...root });
  expect(parsed.doc).not.toBeNull();
  return parsed.doc!;
}

function layerOf(wallThickness?: number): FloorplanGeometryLayer {
  return buildFloorplanGeometry(docOf(wallThickness === undefined ? {} : { wallThickness }), [], [])[0];
}

describe("resolveWallThickness", () => {
  it("falls back to the 12 cm default for anything that is not a finite number", () => {
    expect(resolveWallThickness(undefined)).toBe(WALL_THICKNESS_M);
    expect(resolveWallThickness(null)).toBe(WALL_THICKNESS_M);
    expect(resolveWallThickness(Number.NaN)).toBe(WALL_THICKNESS_M);
    expect(resolveWallThickness(Number.POSITIVE_INFINITY)).toBe(WALL_THICKNESS_M);
  });

  it("clamps into 5–40 cm and rounds to centimetres", () => {
    expect(resolveWallThickness(0.001)).toBe(WALL_THICKNESS_MIN_M);
    expect(resolveWallThickness(5)).toBe(WALL_THICKNESS_MAX_M);
    expect(resolveWallThickness(-1)).toBe(WALL_THICKNESS_MIN_M);
    expect(resolveWallThickness(0.23456)).toBe(0.23);
  });
});

describe("parseFloorplanDocument wallThickness", () => {
  it("leaves old documents without the field at the default", () => {
    const doc = docOf();
    expect("wallThickness" in doc).toBe(false);
    expect(layerWallThickness(layerOf())).toBe(0.12);
  });

  it("keeps a custom thickness and drops values that are not numbers", () => {
    expect(docOf({ wallThickness: 0.2 }).wallThickness).toBe(0.2);
    expect(docOf({ wallThickness: 9 }).wallThickness).toBe(WALL_THICKNESS_MAX_M);
    // 文档是用户手改过的 JSON：字符串、null 都当没填
    expect("wallThickness" in docOf({ wallThickness: "0.3" })).toBe(false);
    expect("wallThickness" in docOf({ wallThickness: null })).toBe(false);
    // 四舍五入后等于默认值：不写进文档
    expect("wallThickness" in docOf({ wallThickness: 0.1234 })).toBe(false);
  });

  it("resolves the thickness onto every floor layer", () => {
    const layers = buildFloorplanGeometry(docOf({ wallThickness: 0.24 }), [], []);
    expect(layers).toHaveLength(1);
    expect(layers[0].wallThickness).toBe(0.24);
    expect(layerWallThickness(layers[0])).toBe(0.24);
  });
});

describe("setWallThickness", () => {
  it("writes a changed value and removes the key when back at the default", () => {
    const base = docOf();
    const [thick] = setWallThickness(base, 0.25);
    expect(thick.wallThickness).toBe(0.25);
    expect(base.wallThickness).toBeUndefined();
    // 没变化就返回原文档：调用方据此不提交
    expect(setWallThickness(thick, 0.25)[0]).toBe(thick);
    expect(setWallThickness(base, 0.12)[0]).toBe(base);
    const [reset] = setWallThickness(thick, 0.12);
    expect("wallThickness" in reset).toBe(false);
  });

  it("clamps out-of-range input from the number field", () => {
    expect(setWallThickness(docOf(), 2)[0].wallThickness).toBe(WALL_THICKNESS_MAX_M);
    expect(setWallThickness(docOf(), 0)[0].wallThickness).toBe(WALL_THICKNESS_MIN_M);
  });
});

describe("geometry follows the wall thickness", () => {
  it("draws window frames and glass lines across the full wall", () => {
    const layer = layerOf(0.24);
    const room = layer.rooms[0];
    expect(layer.windows).toHaveLength(1);
    const sliding: FloorplanWindowGeometry = { ...layer.windows[0], kind: "sliding" };
    const casement: FloorplanWindowGeometry = { ...layer.windows[0], kind: "casement" };
    const spanOf = (frame: [number, number, number, number]) => Math.hypot(frame[2] - frame[0], frame[3] - frame[1]);
    // 推拉窗两端的封口线：从内轨跨到外轨，长度就是整幅墙厚
    const slidingThick = windowSymbol(room, sliding, null, 0.24)!;
    const slidingThin = windowSymbol(room, sliding, null, 0.12)!;
    expect(slidingThick.frames.length).toBeGreaterThan(0);
    for (const frame of slidingThick.frames) expect(spanOf(frame)).toBeCloseTo(0.24, 6);
    for (const frame of slidingThin.frames) expect(spanOf(frame)).toBeCloseTo(0.12, 6);
    // 平开窗的玻璃线离墙中线 = 半幅墙厚 × 1.6：墙越厚玻璃线越靠室内
    const casementThick = windowSymbol(room, casement, null, 0.24)!;
    const casementThin = windowSymbol(room, casement, null, 0.12)!;
    const wallY = 0; // 南外墙在 y = 0
    expect(Math.abs(casementThick.leaves[0][1] - wallY)).toBeCloseTo(0.12 * 1.6, 6);
    expect(Math.abs(casementThin.leaves[0][1] - wallY)).toBeCloseTo(0.06 * 1.6, 6);
    // 不传墙厚 = 默认 12cm
    expect(spanOf(windowSymbol(room, sliding, null)!.frames[0])).toBeCloseTo(0.12, 6);
  });

  it("sizes 2D wall bands and opening gaps by it", () => {
    const layer = layerOf(0.24);
    const room = layer.rooms[0];
    const band = wallBand(room, [0, 0], [4, 0], false, 0.24)!;
    expect(band.height).toBeCloseTo(0.24, 6);
    expect(band.width).toBeCloseTo(4, 6);
    expect(wallBand(room, [0, 0], [4, 0], false)!.height).toBeCloseTo(0.12, 6);
    expect(wallGapWidthM(0.24)).toBe(0.24);
    expect(wallGapWidthM()).toBe(0.12);
    const vars = planStrokeVars((px) => px * 10, 0.24);
    expect(vars.edge).toBe(8);
    expect(vars.gap).toBeCloseTo(8.24, 6);
    expect(vars.gapHalf).toBeCloseTo(8.12, 6);
    expect(planStrokeVars((px) => px * 10).gap).toBeCloseTo(8.12, 6);
  });

  it("lets buildWallNetwork join edges up to the configured thickness apart", () => {
    // 两间房之间留 35cm 缝（超出了建层时 30cm 的墙角吸附）：12cm 的墙当它们是两道墙，40cm 的墙把它们并成一道
    const rooms = [
      { id: "a", name: "南屋", points: [[0, 0], [4, 0], [4, 3], [0, 3]] },
      { id: "b", name: "北屋", points: [[0, 3.35], [4, 3.35], [4, 6], [0, 6]] }
    ];
    const network = (wallThickness: number) =>
      buildWallNetwork(buildFloorplanGeometry(docOf({ wallThickness }, { rooms }), [], [])[0]).runs.filter(
        (run) => Math.abs(run.uy) < 1e-9 && run.oy > 2.5 && run.oy < 3.8
      );
    expect(network(0.12)).toHaveLength(2);
    expect(network(0.4)).toHaveLength(1);
    expect(network(0.4)[0].oy).toBeCloseTo(3.175, 6);
  });

  it("is part of the 3D rebuild signature", () => {
    const thin = appearanceSignature(layerOf(0.12));
    const thick = appearanceSignature(layerOf(0.24));
    expect(thin).not.toBe(thick);
    expect(thin).toContain('"wall":0.12');
  });
});
