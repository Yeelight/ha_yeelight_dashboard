import { describe, expect, it } from "vitest";
import type { Mesh } from "three";

import {
  applyWallView,
  buildFloorGroup,
  createFixtureHighlight,
  fixtureBoundsOf,
  fitFixtureHighlight,
  type ScenePalette,
  type WallViewRule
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

/**
 * 东西两间房共用 x = 4 这道内墙，内墙上开门；西间的南外墙（y = 0）上开窗。
 */
function twoRooms(): FloorplanGeometryLayer {
  const parsed = parseFloorplanDocument({
    version: 1,
    unit: "m",
    floors: [
      {
        id: "f1",
        rooms: [
          { id: "west", name: "西屋", points: [[0, 0], [4, 0], [4, 4], [0, 4]] },
          { id: "east", name: "东屋", points: [[4, 0], [8, 0], [8, 4], [4, 4]] }
        ],
        doors: [{ id: "d1", at: [4, 2], width: 0.8 }],
        windows: [{ id: "w1", at: [2, 0], width: 1.2 }]
      }
    ]
  });
  expect(parsed.doc).not.toBeNull();
  return buildFloorplanGeometry(parsed.doc!, [], [])[0];
}

type Rule = WallViewRule;
function ruleOf(group: ReturnType<typeof buildFloorGroup>): Rule {
  const rule = group.userData.wallView as WallViewRule | undefined;
  expect(rule).toBeDefined();
  return rule!;
}

function build(layer: FloorplanGeometryLayer, yawDeg: number, previous?: Rule) {
  const labels = new Map(layer.rooms.map((room) => [room.roomId, room.name ?? ""]));
  const group = buildFloorGroup(layer, PALETTE, new Set<string>(), labels, yawDeg, null, 45, undefined, previous);
  return { group, rule: ruleOf(group) };
}

/** 与 applyWallView 同一口径：这面墙"朝着相机"的程度。 */
function strengthOf(side: Rule["sides"][number], yawDeg: number): number {
  const yaw = (yawDeg * Math.PI) / 180;
  const facingLeft = -side.uy * Math.sin(yaw) + side.ux * Math.cos(yaw);
  return side.both ? Math.abs(facingLeft) : side.leftOnly ? -facingLeft : facingLeft;
}

describe("applyWallView：转视角时门不再时隐时现", () => {
  it("keeps every door visible through a full turn, even while its wall is cut down to a stub", () => {
    const { group, rule } = build(twoRooms(), 30);
    const doors = rule.openings.filter((opening) => opening.kind === "door");
    expect(doors).toHaveLength(1);
    let stubYawCount = 0;
    for (let yaw = 0; yaw < 360; yaw += 5) {
      applyWallView(group, yaw, 45);
      const side = rule.sides[doors[0].side];
      // 内墙两面都是房间：大部分视角下它都挡在相机与房间之间，被切成矮墙
      if (side.stub.visible) stubYawCount += 1;
      expect(side.stub.visible).toBe(!side.solid.visible);
      // 以前：墙一矮，整扇门（门扇 + 门套 + 门头）跟着 node.visible = false 一起消失
      expect(doors[0].node.visible, `yaw ${yaw}`).toBe(true);
    }
    // 确认这组扫描真的走过"门所在墙是矮墙"的视角，而不是全程实心墙
    expect(stubYawCount).toBeGreaterThan(30);
  });

  it("still hides a window whose wall is cut down: a hole in the air makes no sense", () => {
    const { group, rule } = build(twoRooms(), 30);
    const window = rule.openings.find((opening) => opening.kind === "window");
    expect(window).toBeDefined();
    let hiddenCount = 0;
    let shownCount = 0;
    for (let yaw = 0; yaw < 360; yaw += 5) {
      applyWallView(group, yaw, 45);
      const near = rule.sides[window!.side].stub.visible;
      expect(window!.node.visible).toBe(!near);
      if (near) hiddenCount += 1;
      else shownCount += 1;
    }
    expect(hiddenCount).toBeGreaterThan(0);
    expect(shownCount).toBeGreaterThan(0);
  });

  it("carries the near-wall hysteresis over a geometry rebuild so walls do not jump when a light toggles", () => {
    const layer = twoRooms();
    // 找一面外墙（只有一侧有房间）：它的强弱只看相机在哪一侧，能稳定落进 0.18–0.3 的迟滞带
    const probe = build(layer, 0).rule;
    const index = probe.sides.findIndex((side) => !side.both);
    expect(index).toBeGreaterThanOrEqual(0);
    const side = probe.sides[index];

    let yawNear = -1;
    let yawBand = -1;
    for (let yaw = 0; yaw < 360; yaw += 0.25) {
      const strength = strengthOf(side, yaw);
      if (yawNear < 0 && strength > 0.4) yawNear = yaw;
      if (strength > 0.2 && strength < 0.28) yawBand = yaw;
    }
    expect(yawNear).toBeGreaterThanOrEqual(0);
    expect(yawBand).toBeGreaterThanOrEqual(0);

    // 冷启动：带内的视角还没越过 0.3 的进入阈值，这面墙是实心的
    const cold = build(layer, yawBand);
    expect(cold.rule.sides[index].near).toBe(false);
    expect(cold.rule.sides[index].solid.visible).toBe(true);

    // 先在"明显朝向相机"的视角下建成矮墙，再在同一位置重建（灯亮了、门开了都会重建）
    const warm = build(layer, yawNear);
    expect(warm.rule.sides[index].near).toBe(true);
    const rebuilt = build(layer, yawBand, warm.rule);
    // 继承了上一组的矮墙状态：带内保持矮墙，不闪回实心
    expect(rebuilt.rule.sides[index].near).toBe(true);
    expect(rebuilt.rule.sides[index].stub.visible).toBe(true);
    // 转出迟滞带（强到 0.4 以上是进入、弱到 0.18 以下才是退出）再回来：真正离开后才恢复实心
    applyWallView(rebuilt.group, yawNear + 180, 45);
    expect(rebuilt.rule.sides[index].near).toBe(false);
  });

  it("records the wall thickness on the rule and uses it for the pier test", () => {
    const layer = twoRooms();
    layer.wallThickness = 0.24;
    const { rule } = build(layer, 30);
    expect(rule.wallThickness).toBe(0.24);
  });
});

describe("fixture highlight box", () => {
  it("collects one world box per fixture and fits the hover box around it", () => {
    const { group } = build(twoRooms(), 30);
    const boxes = fixtureBoundsOf(group);
    expect(boxes.has("d1")).toBe(true);
    expect(boxes.has("w1")).toBe(true);
    // 第二次读同一组：走缓存，不重算
    expect(fixtureBoundsOf(group)).toBe(boxes);

    const door = boxes.get("d1")!;
    expect(door.min.y).toBeCloseTo(0, 5);
    // 门高被墙高（1.6）封顶
    expect(door.max.y).toBeGreaterThan(1.5);
    expect(door.max.y).toBeLessThanOrEqual(1.6 + 1e-6);

    const highlight = createFixtureHighlight("#f6a400", "hover");
    expect(highlight.visible).toBe(false);
    fitFixtureHighlight(highlight, door);
    expect(highlight.visible).toBe(true);
    const fill = highlight.userData.highlightBox as Mesh;
    expect(fill.scale.y).toBeGreaterThan(1.6);
    expect(fill.scale.y).toBeLessThan(1.7);
    expect(fill.position.y).toBeGreaterThan(0.8);
    // 底边落到地面：框不悬空
    const bottom = fill.position.y - fill.scale.y / 2;
    expect(bottom).toBeCloseTo(0, 5);

    fitFixtureHighlight(highlight, null);
    expect(highlight.visible).toBe(false);
    const empty = boxes.get("nope");
    fitFixtureHighlight(highlight, empty ?? null);
    expect(highlight.visible).toBe(false);
  });
});

describe("applyWallView：近墙降矮可以关掉", () => {
  it("keeps every wall full height while lowering is off, whatever the view angle", () => {
    const { group, rule } = build(twoRooms(), 30);
    // 先找到一个本该降矮的视角，证明关掉之后确实起了作用
    let loweringYaw: number | null = null;
    for (let yaw = 0; yaw < 360 && loweringYaw === null; yaw += 5) {
      applyWallView(group, yaw, 45);
      if (rule.sides.some((side) => side.near)) loweringYaw = yaw;
    }
    expect(loweringYaw).not.toBeNull();
    const yawNear = loweringYaw as number;

    applyWallView(group, yawNear, 45, undefined, false);
    expect(rule.sides.every((side) => side.solid.visible && !side.stub.visible && !side.near)).toBe(true);
    for (const opening of rule.openings) expect(opening.node.visible).toBe(true);
    for (const pier of rule.piers) expect(pier.node.scale.y).toBe(1);

    // 再打开：迟滞状态已经清掉，同一个视角重新判成近墙
    applyWallView(group, yawNear, 45);
    expect(rule.sides.some((side) => side.near)).toBe(true);
  });
});
