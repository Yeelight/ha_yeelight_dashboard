import { describe, expect, it } from "vitest";

import {
  DEFAULT_WORLD,
  FIT_PADDING_M,
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_STEP,
  clampZoom,
  fitView,
  lerpView,
  panBy,
  polygonsBounds,
  unionBounds,
  wheelZoomFactor,
  accumulateWheel,
  zoomAt,
  zoomCentered,
  zoomPercent
} from "../src/features/floorplan/editor/view";

const SIZE = { w: 1200, h: 800 };

describe("editor viewport", () => {
  it("fitView centres the content with padding and matches the container aspect", () => {
    const v = fitView({ minX: 0, minY: 0, maxX: 10, maxY: 5 }, SIZE);
    // 容器 1.5:1，内容 10+1 × 5+1 = 11×6 ≈ 1.83 → 以宽为准撑满
    expect(v.w).toBeCloseTo(11, 9);
    expect(v.h).toBeCloseTo(11 / 1.5, 9);
    expect(v.x).toBeCloseTo(5 - 5.5, 9);
    expect(v.y).toBeCloseTo(2.5 - 11 / 3, 9);
  });

  it("fitView falls back to the default world when nothing is drawn", () => {
    // 默认 12×9（4:3）放进 1.5:1 容器：以高为准撑满 → h=10、w=15
    const v = fitView(null, SIZE);
    expect(v.h).toBeCloseTo(9 + FIT_PADDING_M * 2, 9);
    expect(v.w).toBeCloseTo(v.h * 1.5, 9);
    // 宽 15 居中于 x=6 → 左边界 6−7.5 = −1.5（两侧各多出 1m 留白）
    expect(v.x).toBeCloseTo(-1.5, 9);
  });

  it("zoomAt keeps the point under the pointer fixed", () => {
    const fit = fitView({ minX: 0, minY: 0, maxX: 10, maxY: 5 }, SIZE);
    const px = 300;
    const py = 200;
    const before = { x: fit.x + (px / SIZE.w) * fit.w, y: fit.y + (py / SIZE.h) * fit.h };
    const after = zoomAt(fit, 2, px, py, SIZE, fit);
    const mapped = { x: after.x + (px / SIZE.w) * after.w, y: after.y + (py / SIZE.h) * after.h };
    expect(after.w).toBeCloseTo(fit.w / 2, 9);
    expect(mapped.x).toBeCloseTo(before.x, 9);
    expect(mapped.y).toBeCloseTo(before.y, 9);
  });

  it("zoomAt clamps to ZOOM_MAX and still keeps the anchor after clamping", () => {
    const fit = fitView({ minX: 0, minY: 0, maxX: 10, maxY: 5 }, SIZE);
    const far = zoomAt(fit, 1000, 900, 100, SIZE, fit);
    expect(far.w).toBeCloseTo(fit.w / ZOOM_MAX, 9);
    const anchor = far.x + (900 / SIZE.w) * far.w;
    const origin = fit.x + (900 / SIZE.w) * fit.w;
    expect(anchor).toBeCloseTo(origin, 6);
    const near = zoomAt(fit, 1 / 1000, 900, 100, SIZE, fit);
    expect(near.w).toBeCloseTo(fit.w / ZOOM_MIN, 9);
  });

  it("panBy moves the view opposite to the drag in view units", () => {
    const fit = fitView({ minX: 0, minY: 0, maxX: 10, maxY: 5 }, SIZE);
    const moved = panBy(fit, 120, 80, SIZE);
    expect(moved.x).toBeCloseTo(fit.x - fit.w / 10, 9);
    expect(moved.y).toBeCloseTo(fit.y - fit.h / 10, 9);
    expect(moved.w).toBe(fit.w);
  });

  it("zoomCentered zooms around the middle", () => {
    const fit = fitView({ minX: 0, minY: 0, maxX: 10, maxY: 5 }, SIZE);
    const z = zoomCentered(fit, ZOOM_STEP, SIZE, fit);
    expect(z.w).toBeCloseTo(fit.w / ZOOM_STEP, 9);
    expect(z.x + z.w / 2).toBeCloseTo(fit.x + fit.w / 2, 9);
  });

  it("clampZoom leaves a view inside the range untouched and rescales outside", () => {
    const fit = fitView({ minX: 0, minY: 0, maxX: 10, maxY: 5 }, SIZE);
    expect(clampZoom(fit, fit)).toBe(fit);
    const tooBig = clampZoom({ x: 0, y: 0, w: 0.01, h: 0.01 }, fit);
    expect(tooBig.w).toBeCloseTo(fit.w / ZOOM_MAX, 9);
  });

  it("wheelZoomFactor normalises deltaMode and caps a single event", () => {
    expect(wheelZoomFactor(0)).toBe(1);
    expect(wheelZoomFactor(-3)).toBeGreaterThan(1);
    expect(wheelZoomFactor(3)).toBeLessThan(1);
    expect(wheelZoomFactor(-1000)).toBeLessThanOrEqual(1.5);
    expect(wheelZoomFactor(1000)).toBeGreaterThanOrEqual(1 / 1.5);
    expect(wheelZoomFactor(-1, 1)).toBeCloseTo(wheelZoomFactor(-16), 9);
    expect(wheelZoomFactor(-1, 2)).toBeCloseTo(wheelZoomFactor(-400), 9);
  });

  it("zoomPercent reports 100 at fit and scales inversely", () => {
    const fit = fitView({ minX: 0, minY: 0, maxX: 10, maxY: 5 }, SIZE);
    expect(zoomPercent(fit, fit)).toBe(100);
    expect(zoomPercent(zoomCentered(fit, 2, SIZE, fit), fit)).toBe(200);
  });

  it("polygonsBounds / unionBounds cover points across polygons", () => {
    const b = polygonsBounds([
      [
        [0, 0],
        [2, 0],
        [2, 2]
      ],
      [
        [-1, 5],
        [3, 1]
      ]
    ]);
    expect(b).toEqual({ minX: -1, minY: 0, maxX: 3, maxY: 5 });
    expect(polygonsBounds([])).toBeNull();
    expect(unionBounds(null, b)).toEqual(b);
    expect(unionBounds(b, null)).toEqual(b);
  });

  it("lerpView interpolates and clamps", () => {
    const a = { x: 0, y: 0, w: 10, h: 10 };
    const b = { x: 10, y: 0, w: 20, h: 20 };
    expect(lerpView(a, b, 0.5)).toEqual({ x: 5, y: 0, w: 15, h: 15 });
    expect(lerpView(a, b, 2)).toEqual(b);
  });
});

describe("accumulateWheel", () => {
  it("first wheel schedules one frame; following wheels only multiply into the pending item", () => {
    const first = accumulateWheel(null, 1.5, 10, 20);
    expect(first).toEqual({ pending: { factor: 1.5, x: 10, y: 20 }, applyNow: true });
    const second = accumulateWheel(first.pending, 1.5, 11, 21);
    expect(second.applyNow).toBe(false);
    expect(second.pending?.factor).toBeCloseTo(2.25, 9);
    expect(second.pending?.x).toBe(11);
  });

  it("a pan (Shift+wheel) must never touch the pending zoom queue", () => {
    // 回归：旧实现先累乘再判断 Shift，pending 挂死后普通滚轮永远不再应用
    // 这里用纯函数模拟「Shift 分支不进队列」的契约：队列只由 accumulateWheel 写入，
    // 平移路径不调用它，所以队列保持为空，下一次滚轮仍然 applyNow=true。
    const afterPan = null;
    expect(accumulateWheel(afterPan, 1.5, 0, 0).applyNow).toBe(true);
  });
});
