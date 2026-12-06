// 编辑器 3D 预览与仪表盘立体视图的"相机手感"共享测试。
//
// 两边曾经各写一份魔法数字：预览的 zoom 是"<1 拉近"、夹 0.35~3，
// 仪表盘是">1 放大"、夹 1~4；右键拖动在预览里仍按旋转公式改 yaw/pitch。
// 现在统一到 editor/view.ts 的常量与 clamp 函数，这里把它们钉住，
// 防止以后有人又给其中一边单独改手感。
import { describe, expect, it } from "vitest";

import {
  DRAG_SLOP_PX,
  PAN3D_LIMIT,
  ZOOM3D_MAX,
  clampPan3d,
  clampZoom3d,
  pinchZoomFactor,
  wheelZoomFactor
} from "../src/features/floorplan/editor/view";

describe("3D camera feel is shared by the card and the editor preview", () => {
  it("zoom is 1..ZOOM3D_MAX, never below the fitted view", () => {
    expect(clampZoom3d(0.35)).toBe(1);
    expect(clampZoom3d(1)).toBe(1);
    expect(clampZoom3d(2.5)).toBe(2.5);
    expect(clampZoom3d(99)).toBe(ZOOM3D_MAX);
    expect(ZOOM3D_MAX).toBe(4);
  });

  it("pan is bounded in both axes so the plan cannot be dragged off screen", () => {
    expect(clampPan3d(0)).toBe(0);
    expect(clampPan3d(0.8)).toBe(0.8);
    expect(clampPan3d(PAN3D_LIMIT + 5)).toBe(PAN3D_LIMIT);
    expect(clampPan3d(-PAN3D_LIMIT - 5)).toBe(-PAN3D_LIMIT);
  });

  it("drag slop matches the tap/click threshold used by both views", () => {
    expect(DRAG_SLOP_PX).toBe(6);
    // 5px 抖动仍算点选，7px 起算拖动
    expect(5 < DRAG_SLOP_PX).toBe(true);
    expect(7 > DRAG_SLOP_PX).toBe(true);
  });

  it("wheel direction is the same regardless of deltaMode", () => {
    // deltaY > 0 = 向下滚 = 缩小；< 0 = 向上滚 = 放大（zoom>1 放大）
    expect(wheelZoomFactor(3)).toBeLessThan(1);
    expect(wheelZoomFactor(-3)).toBeGreaterThan(1);
    expect(wheelZoomFactor(3, 1)).toBeLessThan(1);
    expect(wheelZoomFactor(-3, 2)).toBeGreaterThan(1);
  });

  it("pinch yields a relative factor, not an absolute zoom (no exponential accumulation)", () => {
    // 捏合每帧都传「相对起点的总比例」，必须换算成相对当前 zoom 的倍率。
    // 起点 zoom=2、指距 100→120：目标 zoom=2.4，第一帧倍率=1.2。
    const startZoom = 2;
    const startDist = 100;
    const f1 = pinchZoomFactor(startZoom, startZoom, startDist, 120);
    expect(f1).toBeCloseTo(1.2, 6);
    expect(startZoom * f1).toBeCloseTo(2.4, 6);

    // 第二帧指距没再变，但当前 zoom 已经是 2.4：倍率必须是 1，不能把 2.4 又乘一遍。
    const f2 = pinchZoomFactor(startZoom, 2.4, startDist, 120);
    expect(f2).toBeCloseTo(1, 6);
    expect(2.4 * f2).toBeCloseTo(2.4, 6);

    // 继续张到 150：目标 zoom=3，倍率 1.25。
    const f3 = pinchZoomFactor(startZoom, 2.4, startDist, 150);
    expect(f3).toBeCloseTo(1.25, 6);
    expect(2.4 * f3).toBeCloseTo(3, 6);

    // 收缩回起点指距：回到起始 zoom。
    const f4 = pinchZoomFactor(startZoom, 3, startDist, startDist);
    expect(3 * f4).toBeCloseTo(startZoom, 6);
  });
});
