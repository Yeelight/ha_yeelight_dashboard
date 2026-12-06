import { describe, expect, it } from "vitest";

import { doorPanels, windowPanels, DEFAULT_DOOR_HEIGHT_M } from "../src/features/floorplan/components/opening-models";
import type { FloorplanDoorGeometry, FloorplanRoomGeometry, FloorplanWindowGeometry } from "../src/domain/floorplan/types";

/** 4×3 的房间：南墙 edgeIndex 2 从 [4,3] 走到 [0,3]，内法线朝上（指向房间质心）。 */
const ROOM: FloorplanRoomGeometry = {
  roomId: "r-1",
  name: "客厅",
  areaId: null,
  outdoor: false,
  labelScale: null,
  floor: null,
  wall: null,
  polygon: [
    [0, 0],
    [4, 0],
    [4, 3],
    [0, 3]
  ],
  bounds: { minX: 0, minY: 0, maxX: 4, maxY: 3 }
};

function door(patch: Partial<FloorplanDoorGeometry> = {}): FloorplanDoorGeometry {
  return {
    id: "d-1",
    at: [3, 3],
    width: 0.9,
    roomId: "r-1",
    edgeIndex: 2,
    offsetRatio: 0.25,
    name: null,
    labelScale: null,
    entityId: null,
    kind: "single",
    hinge: "start",
    swing: "in",
    height: null,
    state: "ajar",
    material: "wood",
    color: null,
    ...patch
  } as FloorplanDoorGeometry;
}

function window_(patch: Partial<FloorplanWindowGeometry> = {}): FloorplanWindowGeometry {
  return {
    id: "w-1",
    at: [3, 3],
    width: 1.2,
    roomId: "r-1",
    edgeIndex: 2,
    offsetRatio: 0.25,
    name: null,
    labelScale: null,
    entityId: null,
    kind: "fixed",
    height: 1.4,
    sill: 0.9,
    material: "paint",
    color: null,
    ...patch
  } as FloorplanWindowGeometry;
}

const near = (actual: number, expected: number): void => {
  expect(Math.abs(actual - expected)).toBeLessThan(1e-3);
};

describe("door panels in 3D follow the configured door", () => {
  it("single door hinged at the start opens inward, toward the other end of the opening", () => {
    const panels = doorPanels(ROOM, door(), 1.6)!;
    // 一扇门板 + 两侧各一组执手（立柱 + 手柄）
    expect(panels.filter((panel) => panel.role === "leaf")).toHaveLength(1);
    expect(panels.filter((panel) => panel.role === "handle")).toHaveLength(4);
    const leaf = panels[0];
    // 枢轴 = 洞口起点 [3.45, 3]
    near(leaf.x1, 3.45);
    near(leaf.y1, 3);
    // 半开：扇尖在房间一侧（y < 3），并且扫向洞口另一端（x < 3.45）
    expect(leaf.y2).toBeLessThan(3);
    expect(leaf.x2).toBeLessThan(3.45);
    // 扇长不变
    near(Math.hypot(leaf.x2 - leaf.x1, leaf.y2 - leaf.y1), 0.9);
    expect(leaf.yBottom).toBe(0);
    expect(leaf.height).toBeCloseTo(1.6);
  });

  it("mirrors the leaf when the hinge moves to the other end", () => {
    const start = doorPanels(ROOM, door(), 1.6)![0];
    const end = doorPanels(ROOM, door({ hinge: "end" }), 1.6)![0];
    // 铰链换边后执手跟着换到另一端：两侧执手的中点关于洞口中线 x=3 镜像
    const handleMid = (panels: NonNullable<ReturnType<typeof doorPanels>>) =>
      panels.filter((panel) => panel.role === "handle").map((panel) => (panel.x1 + panel.x2) / 2).sort((a, b) => a - b);
    expect(
      handleMid(doorPanels(ROOM, door(), 1.6)!)
        .map((x) => Math.round((6 - x) * 1000))
        .sort((a, b) => a - b)
    ).toEqual(handleMid(doorPanels(ROOM, door({ hinge: "end" }), 1.6)!).map((x) => Math.round(x * 1000)));
    // 枢轴换到洞口终点 [2.55, 3]，扇尖关于洞口中线 x=3 镜像
    near(end.x1, 2.55);
    near(end.x2, 6 - start.x2);
    near(end.y2, start.y2);
  });

  it("swings outside the room when the door is configured to open out", () => {
    const leaf = doorPanels(ROOM, door({ swing: "out" }), 1.6)![0];
    expect(leaf.y2).toBeGreaterThan(3);
  });

  it("double door: two half leaves hinged at both ends, both opening inward", () => {
    const panels = doorPanels(ROOM, door({ kind: "double" }), 1.6)!.filter((panel) => panel.role === "leaf");
    expect(panels).toHaveLength(2);
    near(panels[0].x1, 3.45);
    near(panels[1].x1, 2.55);
    for (const leaf of panels) {
      near(Math.hypot(leaf.x2 - leaf.x1, leaf.y2 - leaf.y1), 0.45);
      expect(leaf.y2).toBeLessThan(3);
    }
  });

  it("closed door: the leaf lies inside the opening, with handles on both faces and a threshold", () => {
    const panels = doorPanels(ROOM, door({ state: "closed" }), 1.6)!;
    const leaves = panels.filter((panel) => panel.role === "leaf");
    const handles = panels.filter((panel) => panel.role === "handle");
    const thresholds = panels.filter((panel) => panel.role === "threshold");
    expect(leaves).toHaveLength(1);
    expect(handles).toHaveLength(4);
    expect(thresholds).toHaveLength(1);
    // 门扇落在洞口线上：从枢轴 [3.45, 3] 铺到另一端 [2.55, 3]
    near(leaves[0].x1, 3.45);
    near(leaves[0].y1, 3);
    near(leaves[0].x2, 2.55);
    near(leaves[0].y2, 3);
    expect(leaves[0].thickness).toBeLessThan(0.12);
    // 执手分居门扇两侧，离地约 95 cm
    const sides = new Set(handles.map((handle) => Math.sign((handle.y1 + handle.y2) / 2 - 3)));
    expect(sides).toEqual(new Set([1, -1]));
    for (const handle of handles) expect(handle.yBottom).toBeGreaterThan(0.9);
    // 门槛横贯整个洞口 [3.45, 3] → [2.55, 3]
    near(thresholds[0].x1, 3.45);
    near(thresholds[0].x2, 2.55);
    near(thresholds[0].y1, 3);
  });

  it("closed door with the hinge at the far end closes toward the start of the opening", () => {
    const leaf = doorPanels(ROOM, door({ state: "closed", hinge: "end" }), 1.6)!.find((panel) => panel.role === "leaf")!;
    near(leaf.x1, 2.55);
    near(leaf.x2, 3.45);
    near(leaf.y1, 3);
    near(leaf.y2, 3);
  });

  it("fully open door stands perpendicular to the wall", () => {
    const panels = doorPanels(ROOM, door({ state: "open" }), 1.6)!;
    const leaf = panels.find((panel) => panel.role === "leaf")!;
    near(leaf.x1, 3.45);
    near(leaf.x2, 3.45);
    near(leaf.y2, 2.1);
    expect(panels.some((panel) => panel.role === "threshold")).toBe(false);
  });

  it("half open door sweeps 55° from the wall", () => {
    const leaf = doorPanels(ROOM, door({ state: "ajar" }), 1.6)!.find((panel) => panel.role === "leaf")!;
    const alongWall = Math.abs(leaf.x2 - leaf.x1);
    const intoRoom = Math.abs(leaf.y2 - leaf.y1);
    near(Math.atan2(intoRoom, alongWall) * (180 / Math.PI), 55);
  });

  // 推拉门这组用例的洞口：宽 0.9 m，中心 [3, 3]，起点 [3.45, 3]、终点 [2.55, 3]
  const SLIDING = { width: 0.9, start: 3.45, end: 2.55 };
  const xSpan = (panels: NonNullable<ReturnType<typeof doorPanels>>, role: "glass" | "frame" | "leaf"): [number, number] => {
    const mine = panels.filter((panel) => panel.role === role).flatMap((panel) => [panel.x1, panel.x2]);
    return [Math.min(...mine), Math.max(...mine)];
  };

  it("sliding door: two framed glass panels on two tracks, a full-width top track and a floor guide", () => {
    const { width, start: from, end: to } = SLIDING;
    const panels = doorPanels(ROOM, door({ kind: "sliding", material: "glass", width, state: "closed" }), 1.6)!;
    const glass = panels.filter((panel) => panel.role === "glass");
    expect(glass).toHaveLength(2);
    expect(panels.filter((panel) => panel.role === "frame")).toHaveLength(8);
    const tracks = panels.filter((panel) => panel.role === "track");
    const guides = panels.filter((panel) => panel.role === "threshold");
    expect(tracks).toHaveLength(1);
    expect(guides).toHaveLength(1);
    // 两扇平行于墙（y 恒定），分居墙中线两侧的两条轨上
    const [first, second] = glass;
    near(first.y1, first.y2);
    near(second.y1, second.y2);
    expect(first.y1).not.toBe(3);
    expect(Math.sign(first.y1 - 3)).not.toBe(Math.sign(second.y1 - 3));
    // 关闭时两扇搭接：靠起点的一扇占 0→56%，靠终点的一扇占 44%→100%
    const firstSpan = xSpan(panels.filter((panel) => panel.y1 === first.y1), "frame");
    const secondSpan = xSpan(panels.filter((panel) => panel.y1 === second.y1), "frame");
    near(firstSpan[1], from);
    near(firstSpan[0], from - width * 0.56);
    near(secondSpan[0], to);
    near(secondSpan[1], to + width * 0.56);
    near(Math.min(firstSpan[1], secondSpan[1]) - Math.max(firstSpan[0], secondSpan[0]), width * 0.12);
    // 顶轨通长、顶与门高齐平；地面导轨是一条薄片
    near(Math.max(tracks[0].x1, tracks[0].x2), from);
    near(Math.min(tracks[0].x1, tracks[0].x2), to);
    expect(tracks[0].height).toBeLessThan(0.1);
    near(tracks[0].yBottom + tracks[0].height, 1.6);
    expect(guides[0].height).toBeLessThan(0.02);
  });

  it("sliding door opened: the moving panel parks behind the fixed one and frees the other half", () => {
    const { width, start: from } = SLIDING;
    const panels = doorPanels(ROOM, door({ kind: "sliding", material: "glass", width, state: "open" }), 1.6)!;
    // 两扇都停在洞口起点一侧（0→56%），终点一侧敞开出 44% 洞口宽
    const glass = panels.filter((panel) => panel.role === "glass");
    const spans = glass.map((panel) => [Math.min(panel.x1, panel.x2), Math.max(panel.x1, panel.x2)]);
    expect(spans).toHaveLength(2);
    near(spans[0][0], spans[1][0]);
    near(spans[0][1], spans[1][1]);
    near(spans[0][0], from - width * 0.56 + 0.06);
    near(spans[0][1], from - 0.06);
  });

  it("sliding door with the fixed panel at the far end frees the start instead", () => {
    const { width, end: to } = SLIDING;
    const panels = doorPanels(ROOM, door({ kind: "sliding", material: "glass", width, state: "open", hinge: "end" }), 1.6)!;
    const glass = panels.filter((panel) => panel.role === "glass");
    // 两扇都停在洞口终点一侧（44%→100%），起点一侧敞开
    for (const panel of glass) {
      near(Math.min(panel.x1, panel.x2), to + 0.06);
      near(Math.max(panel.x1, panel.x2), to + width * 0.56 - 0.06);
    }
  });

  it("sliding door in wood is two solid leaves, not glass", () => {
    const panels = doorPanels(ROOM, door({ kind: "sliding", material: "wood", state: "closed" }), 1.6)!;
    expect(panels.filter((panel) => panel.role === "leaf")).toHaveLength(2);
    expect(panels.filter((panel) => panel.role === "glass")).toHaveLength(0);
    expect(panels.filter((panel) => panel.role === "track")).toHaveLength(1);
    expect(panels.filter((panel) => panel.role === "threshold")).toHaveLength(1);
  });

  it("plain opening has no leaf at all", () => {
    expect(doorPanels(ROOM, door({ kind: "opening" }), 1.6)).toEqual([]);
  });

  it("door height follows the configured height and never exceeds the wall", () => {
    expect(doorPanels(ROOM, door({ height: 1.2 }), 1.6)![0].height).toBeCloseTo(1.2);
    expect(doorPanels(ROOM, door(), 2.7)![0].height).toBeCloseTo(DEFAULT_DOOR_HEIGHT_M);
    expect(doorPanels(ROOM, door({ height: 2.2 }), 2.7)![0].height).toBeCloseTo(2.2);
    expect(doorPanels(ROOM, door({ height: 2.2 }), 1.6)![0].height).toBeCloseTo(1.6);
    // 推拉门的扇顶要给轨道让出一截，轨道顶才与门高齐平
    const sliding = doorPanels(ROOM, door({ kind: "sliding", height: 2.2 }), 2.7)!;
    const track = sliding.find((panel) => panel.role === "track")!;
    near(track.yBottom + track.height, 2.2);
  });

  it("returns null when the door has no usable wall placement", () => {
    expect(doorPanels(ROOM, door({ edgeIndex: null }), 1.6)).toBeNull();
  });
});

describe("window panels in 3D follow the configured window", () => {
  it("fixed window: one glass pane inside the wall, from the sill up to the cut", () => {
    const panels = windowPanels(ROOM, window_(), 1.6)!;
    expect(panels).toHaveLength(1);
    const pane = panels[0];
    expect(pane.role).toBe("glass");
    near(pane.y1, 3);
    near(pane.y2, 3);
    near(Math.hypot(pane.x2 - pane.x1, pane.y2 - pane.y1), 1.2);
    expect(pane.yBottom).toBeCloseTo(0.9);
    expect(pane.yBottom + pane.height).toBeCloseTo(1.6);
  });

  it("sliding window: two panes on opposite sides of the wall, overlapping in the middle", () => {
    const panels = windowPanels(ROOM, window_({ kind: "sliding" }), 1.6)!;
    expect(panels).toHaveLength(2);
    expect(panels[0].y1).not.toBe(3);
    expect(Math.sign(panels[0].y1 - 3)).not.toBe(Math.sign(panels[1].y1 - 3));
    // 0→0.58 与 0.42→1：两扇在洞口中段叠在一起
    near(Math.hypot(panels[0].x2 - panels[0].x1, 0), 1.2 * 0.58);
    near(Math.hypot(panels[1].x2 - panels[1].x1, 0), 1.2 * 0.58);
  });

  it("casement window: the sash stands open into the room, hinged at the start of the opening", () => {
    const panels = windowPanels(ROOM, window_({ kind: "casement" }), 1.6)!;
    expect(panels).toHaveLength(1);
    const sash = panels[0];
    expect(sash.role).toBe("sash");
    // 1.2m 宽的洞口起点在 [3.6, 3]
    near(sash.x1, 3.6);
    near(sash.y1, 3);
    expect(sash.y2).toBeLessThan(3);
    expect(sash.x2).toBeLessThan(3.6);
    near(Math.hypot(sash.x2 - sash.x1, sash.y2 - sash.y1), 1.2);
  });

  it("plain opening has neither glass nor sash", () => {
    expect(windowPanels(ROOM, window_({ kind: "opening" }), 1.6)).toEqual([]);
  });

  it("glass height follows sill, window height and the wall", () => {
    const tall = windowPanels(ROOM, window_({ sill: 0.4, height: 2.0 }), 2.7)![0];
    expect(tall.yBottom).toBeCloseTo(0.4);
    expect(tall.yBottom + tall.height).toBeCloseTo(2.4);
    const cut = windowPanels(ROOM, window_({ sill: 0.4, height: 2.0 }), 1.6)![0];
    expect(cut.yBottom + cut.height).toBeCloseTo(1.6);
  });

  it("returns null when the window has no usable wall placement", () => {
    expect(windowPanels(ROOM, window_({ roomId: null }), 1.6)).toBeNull();
  });
});
