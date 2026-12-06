// 选中浮层的摆放规则（纯函数）：贴着被点的东西、不出视口、箭头指得准。
// 立体视图的平移上限与取景范围也在这里验：它们一起保证"缩到最小必然完整、居中"。
import { describe, expect, it } from "vitest";

import { layerExtent } from "../src/features/floorplan/components/scene-3d";
import {
  POPOVER_GAP,
  lockPopover,
  placePopover,
  type PopoverAnchor,
  type PopoverRect
} from "../src/features/floorplan/components/popover";
import { PAN3D_LIMIT, ZOOM3D_MAX, clampPan3d } from "../src/features/floorplan/editor/view";
import type { FloorplanGeometryLayer } from "../src/domain/floorplan/types";

const VIEWPORT = { w: 1000, h: 600 };
const POP = { w: 300, h: 200 };

function box(x: number, y: number, w: number, h: number): PopoverRect {
  return { x, y, w, h };
}

function around(rect: PopoverRect | null, point: { x: number; y: number } | null = null): PopoverAnchor {
  return { rect, point, spacious: false };
}

describe("placePopover", () => {
  it("贴在小物件的右侧、纵向对齐物件中线，箭头指向物件中线", () => {
    const placed = placePopover(around(box(200, 200, 80, 80)), POP, VIEWPORT);
    expect(placed.side).toBe("right");
    expect(placed.left).toBe(200 + 80 + POPOVER_GAP);
    expect(placed.top).toBe(240 - POP.h / 2);
    expect(placed.tip).toBe(100);
    // 左右两侧可以用整个视口高度
    expect(placed.maxH).toBe(600 - 24);
  });

  it("右侧放不下时改到左侧，仍然对着物件", () => {
    const placed = placePopover(around(box(880, 200, 80, 80)), POP, VIEWPORT);
    expect(placed.side).toBe("left");
    expect(placed.left).toBe(880 - POPOVER_GAP - POP.w);
    expect(placed.top).toBe(140);
    expect(placed.tip).toBe(100);
  });

  it("左右都放不下时放到下方：横向对着物件，最大高度只到视口下沿", () => {
    const placed = placePopover(around(box(160, 250, 80, 80)), POP, { w: 400, h: 600 });
    expect(placed.side).toBe("bottom");
    expect(placed.left).toBe(200 - POP.w / 2);
    expect(placed.top).toBe(250 + 80 + POPOVER_GAP);
    expect(placed.tip).toBe(200 - placed.left);
    expect(placed.maxH).toBe(600 - 12 - placed.top);
  });

  it("物件靠下沿时放到上方：最大高度是从上沿到物件的距离", () => {
    const placed = placePopover(around(box(160, 400, 80, 80)), POP, { w: 400, h: 600 });
    expect(placed.side).toBe("top");
    expect(placed.top).toBe(400 - POPOVER_GAP - POP.h);
    expect(placed.maxH).toBe(400 - POPOVER_GAP - 12);
  });

  it("点在大房间（或房间落点）上：浮层贴着落点，不去绕开整个房间", () => {
    const placed = placePopover(around(box(100, 100, 500, 300), { x: 300, y: 250 }), POP, VIEWPORT);
    expect(placed.side).toBe("right");
    // 离落点一个避让半径 + 缝；标题行（上沿往下约 30px）正对落点
    expect(placed.left).toBe(300 + 14 + POPOVER_GAP);
    expect(placed.tip).toBe(30);
  });

  it("落点略偏离物件时箭头夹回物件范围：点在设备热区边缘，箭头指向图标边缘", () => {
    // 设备的热区比图标大一圈：落点在图标右缘（240）之外 6px，箭头仍指向图标边缘
    const placed = placePopover(around(box(200, 200, 40, 40), { x: 246, y: 240 }), POP, VIEWPORT);
    expect(placed.side).toBe("right");
    expect(placed.left).toBe(240 + POPOVER_GAP);
    expect(placed.tip).toBe(240 - placed.top);
  });

  it("没有锚点时落在视口左上角、不带箭头", () => {
    expect(placePopover(null, POP, VIEWPORT)).toEqual({ left: 12, top: 12, side: "none", tip: 0, maxH: 576 });
    expect(placePopover({ rect: null, point: null, spacious: true }, POP, VIEWPORT).side).toBe("none");
  });

  it("视口比浮层还小：四侧都放不下，也要整体夹在视口里", () => {
    const placed = placePopover(around(box(100, 50, 80, 80)), { w: 280, h: 180 }, { w: 300, h: 200 });
    expect(placed.left).toBe(12);
    expect(placed.top).toBe(12);
    expect(placed.maxH).toBeGreaterThanOrEqual(140);
  });

  it("钉住位置：只做视口夹紧、不换边（逐级进入时内容原地替换）", () => {
    const placed = lockPopover({ left: 5, top: 999 }, POP, VIEWPORT);
    expect(placed).toEqual({ left: 12, top: 600 - 12 - POP.h, side: "none", tip: 0, maxH: 576 });
  });
});

describe("立体视图的平移上限", () => {
  it("整层入画时不许平移：缩到最小必然完整、居中", () => {
    expect(clampPan3d(0.8, 1)).toBe(0);
    expect(clampPan3d(-0.8, 1)).toBe(0);
  });

  it("放大后按「内容边缘贴住画布边缘」放开，且不超过硬上限", () => {
    // 入画占比 0.88：zoom = 2 时内容宽 1.76 个画布，每侧可拖 (1.76 − 1) ÷ 2 = 0.38
    expect(clampPan3d(5, 2)).toBeCloseTo(0.38, 5);
    expect(clampPan3d(-5, 2)).toBeCloseTo(-0.38, 5);
    expect(clampPan3d(0.2, 2)).toBe(0.2);
    // 放得足够大以后撞硬上限
    expect(clampPan3d(99, ZOOM3D_MAX)).toBe(PAN3D_LIMIT);
  });
});

describe("立体视图的取景范围", () => {
  it("房间外接盒，并上房间外的家具，再外扩半个墙厚与户外余量", () => {
    const layer = {
      rooms: [{ bounds: { minX: 0, minY: 0, maxX: 6, maxY: 4 } }],
      furniture: [{ type: "bed", at: [7, 2], size: [2, 1.8], lightKind: null, light: null }],
      doors: [],
      windows: []
    } as unknown as FloorplanGeometryLayer;
    const extent = layerExtent(layer);
    const pad = 0.12 / 2 + 0.25;
    const reach = Math.hypot(2, 1.8) / 2;
    expect(extent.minX).toBeCloseTo(0 - pad, 5);
    expect(extent.minY).toBeCloseTo(0 - pad, 5);
    expect(extent.maxX).toBeCloseTo(7 + reach + pad, 5);
    expect(extent.maxY).toBeCloseTo(4 + pad, 5);
  });
});
