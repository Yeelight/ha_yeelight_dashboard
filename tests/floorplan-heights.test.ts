import { describe, expect, it } from "vitest";

import { appearanceSignature } from "../src/domain/floorplan/appearance";
import { FURNITURE_CATALOG, furnitureCategory } from "../src/domain/floorplan/catalog";
import {
  clampFurnitureBaseHeight,
  clampFurnitureHeight,
  parseFloorplanDocument
} from "../src/domain/floorplan/parse";
import { buildFloorplanGeometry } from "../src/domain/floorplan/layer";
import {
  OPENING_SWING_MAX_DEG,
  clampOpenRatio,
  doorPlanSymbol,
  openRatioFromPosition,
  windowSymbol
} from "../src/domain/floorplan/geometry";
import {
  defaultFurnitureBaseHeight,
  defaultFurnitureHeight,
  effectiveFurnitureBaseHeight,
  effectiveFurnitureHeight
} from "../src/domain/floorplan/fixture-heights";
import { updateDoor, updateFurnitureHeight, updateWindow } from "../src/features/floorplan/editor/drawing";
import { doorPanels, windowPanels } from "../src/features/floorplan/components/opening-models";
import { renderFloorplan2d, windowSillClass } from "../src/features/floorplan/components/plan-2d";
import type { FloorplanDocument, FloorplanDoorGeometry, FloorplanRoomGeometry, FloorplanWindowGeometry } from "../src/domain/floorplan/types";
import type { AreaRegistryEntry } from "../src/types";

const AREAS = [{ area_id: "living", floor_id: "f1", name: "客厅" }] as AreaRegistryEntry[];
const FLOORS = [{ floor_id: "f1", name: "一楼", level: 0 }] as Array<Record<string, unknown>>;

function doc(furniture: Array<Record<string, unknown>> = [], openings: Record<string, unknown> = {}): FloorplanDocument {
  const parsed = parseFloorplanDocument({
    version: 1,
    unit: "m",
    floors: [
      {
        id: "f1",
        rooms: [{ id: "r", name: "客厅", area: "living", points: [[0, 0], [4, 0], [4, 3], [0, 3]] }],
        furniture,
        ...openings
      }
    ]
  });
  expect(parsed.doc).not.toBeNull();
  return parsed.doc!;
}

const sofa = (patch: Record<string, unknown>) => ({ id: "f-sofa", type: "sofa", at: [1, 1], ...patch });

describe("家具高度覆盖进入文档与图层", () => {
  it("baseHeightM / heightM 在解析白名单里：有就保留、没有就不凭空出现", () => {
    const { doc: parsed } = parseFloorplanDocument({ ...doc([sofa({ baseHeightM: 0.2, heightM: 1.1 })]) } as object);
    expect(parsed!.floors[0].furniture![0].baseHeightM).toBe(0.2);
    expect(parsed!.floors[0].furniture![0].heightM).toBe(1.1);
    const plain = doc([sofa({})]);
    expect("baseHeightM" in plain.floors[0].furniture![0]).toBe(false);
    expect("heightM" in plain.floors[0].furniture![0]).toBe(false);
  });

  it("解析时夹到合理范围：离地 0–4.5、自身 0.02–4.5，坏值丢弃", () => {
    const clamped = doc([sofa({ baseHeightM: 12, heightM: 9 })]).floors[0].furniture![0];
    expect(clamped.baseHeightM).toBe(4.5);
    expect(clamped.heightM).toBe(4.5);
    expect(doc([sofa({ baseHeightM: -1 })]).floors[0].furniture![0].baseHeightM).toBe(0);
    expect(doc([sofa({ heightM: 0 })]).floors[0].furniture![0].heightM).toBe(0.02);
    const broken = doc([sofa({ baseHeightM: "abc", heightM: null })]).floors[0].furniture![0];
    expect("baseHeightM" in broken).toBe(false);
    expect("heightM" in broken).toBe(false);
    expect(clampFurnitureBaseHeight(0.123456)).toBe(0.123);
    expect(clampFurnitureHeight(Number.NaN)).toBeNull();
  });

  it("几何层透传两个覆盖；没写的是 null（= 跟随类型默认）", () => {
    const [layer] = buildFloorplanGeometry(doc([sofa({ baseHeightM: 0.3, heightM: 1.2 }), { id: "f-plant", type: "plant", at: [3, 2] }]), AREAS, FLOORS);
    const withOverride = layer.furniture.find((item) => item.id === "f-sofa")!;
    expect(withOverride.baseHeightM).toBe(0.3);
    expect(withOverride.heightM).toBe(1.2);
    const plain = layer.furniture.find((item) => item.id === "f-plant")!;
    expect(plain.baseHeightM).toBeNull();
    expect(plain.heightM).toBeNull();
  });

  it("改高度覆盖会改变 3D 缓存指纹（否则拖完滑杆立体图不重建）", () => {
    const base = appearanceSignature(buildFloorplanGeometry(doc([sofa({})]), AREAS, FLOORS)[0]);
    const withHeight = appearanceSignature(buildFloorplanGeometry(doc([sofa({ heightM: 1.3 })]), AREAS, FLOORS)[0]);
    const withBase = appearanceSignature(buildFloorplanGeometry(doc([sofa({ baseHeightM: 0.3 })]), AREAS, FLOORS)[0]);
    expect(new Set([base, withHeight, withBase]).size).toBe(3);
  });

  it("生效高度：有覆盖用覆盖，否则按类型默认；灯具的离地高度沿用安装高度", () => {
    expect(effectiveFurnitureHeight({ type: "sofa", heightM: 1.9 })).toBe(1.9);
    expect(effectiveFurnitureHeight({ type: "sofa", heightM: null })).toBe(furnitureCategory("sofa").height);
    expect(defaultFurnitureHeight("sofa")).toBe(furnitureCategory("sofa").height);
    // 目录里每一类都有默认高度可查
    for (const category of FURNITURE_CATALOG) expect(defaultFurnitureHeight(category.key), category.key).toBeGreaterThan(0);
    expect(defaultFurnitureBaseHeight({ type: "air-conditioner" })).toBe(furnitureCategory("air-conditioner").mountHeight);
    expect(effectiveFurnitureBaseHeight({ type: "sofa", baseHeightM: 0.25, heightM: 0.8 })).toBe(0.25);
    // 覆盖优先于旧字段 mountHeight，mountHeight 优先于目录
    expect(effectiveFurnitureBaseHeight({ type: "ceiling", lightKind: "ceiling", mountHeight: 2.4, baseHeightM: 2.2 })).toBe(2.2);
    expect(effectiveFurnitureBaseHeight({ type: "ceiling", lightKind: "ceiling", mountHeight: 2.4 })).toBe(2.4);
    expect(effectiveFurnitureBaseHeight({ type: "sofa" })).toBe(0);
  });
});

describe("编辑器改高度：写入 / 清除覆盖", () => {
  it("家具：写覆盖、null 清掉、只动给到的键、超界夹紧", () => {
    const base = doc([sofa({ baseHeightM: 0.2, heightM: 1.1 })]);
    const [onlyHeight] = updateFurnitureHeight(base, "f1", "f-sofa", { heightM: 0.9 });
    const item = onlyHeight.floors[0].furniture![0];
    expect(item.heightM).toBe(0.9);
    expect(item.baseHeightM).toBe(0.2);
    const [cleared] = updateFurnitureHeight(onlyHeight, "f1", "f-sofa", { heightM: null, baseHeightM: null });
    expect("heightM" in cleared.floors[0].furniture![0]).toBe(false);
    expect("baseHeightM" in cleared.floors[0].furniture![0]).toBe(false);
    const [clamped] = updateFurnitureHeight(base, "f1", "f-sofa", { baseHeightM: 99 });
    expect(clamped.floors[0].furniture![0].baseHeightM).toBe(4.5);
    // 不存在的家具 / 楼层：文档原样返回
    expect(updateFurnitureHeight(base, "f1", "f-none", { heightM: 1 })[0]).toBe(base);
    expect(updateFurnitureHeight(base, "f9", "f-sofa", { heightM: 1 })[0]).toBe(base);
    // 原文档不被改动（撤销栈靠这个）
    expect(base.floors[0].furniture![0].heightM).toBe(1.1);
  });

  it("门窗：height / sill 传 null 清掉覆盖，数值照旧夹紧", () => {
    const base = doc([], {
      doors: [{ id: "d1", at: [2, 0.05], width: 0.9, height: 2.2 }],
      windows: [{ id: "w1", at: [3, 0.05], width: 1.2, height: 1.6, sill: 0.8 }]
    });
    const [doorCleared] = updateDoor(base, "f1", "d1", { height: null });
    expect("height" in doorCleared.floors[0].doors![0]).toBe(false);
    const [doorTooTall] = updateDoor(base, "f1", "d1", { height: 5 });
    expect(doorTooTall.floors[0].doors![0].height).toBe(3);
    const [windowCleared] = updateWindow(base, "f1", "w1", { height: null, sill: null });
    expect("height" in windowCleared.floors[0].windows![0]).toBe(false);
    expect("sill" in windowCleared.floors[0].windows![0]).toBe(false);
    const [windowLow] = updateWindow(base, "f1", "w1", { sill: -2 });
    expect(windowLow.floors[0].windows![0].sill).toBe(0);
  });
});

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
    state: "closed",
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
    kind: "casement",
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

describe("开合比例驱动门扇 / 窗扇（2D 符号与 3D 面板同一套几何）", () => {
  it("比例换算：cover 的 current_position 0–100 → 0–1，坏值为 null", () => {
    expect(openRatioFromPosition(0)).toBe(0);
    expect(openRatioFromPosition(100)).toBe(1);
    expect(openRatioFromPosition(45)).toBeCloseTo(0.45, 5);
    expect(openRatioFromPosition(140)).toBe(1);
    expect(openRatioFromPosition(null)).toBeNull();
    expect(openRatioFromPosition(Number.NaN)).toBeNull();
    expect(clampOpenRatio(0.5)).toBe(0.5);
    expect(OPENING_SWING_MAX_DEG).toBe(90);
  });

  it("平开门：0 = 关在洞口里、1 = 全开垂直墙、0.5 在中间；不传比例 = 跟随静态状态", () => {
    const closed = doorPanels(ROOM, door({ state: "closed" }), 1.6)!.find((panel) => panel.role === "leaf")!;
    const half = doorPanels(ROOM, door({ state: "closed" }), 1.6, 0.5)!.find((panel) => panel.role === "leaf")!;
    const open = doorPanels(ROOM, door({ state: "closed" }), 1.6, 1)!.find((panel) => panel.role === "leaf")!;
    const liveClosed = doorPanels(ROOM, door({ state: "open" }), 1.6, 0)!.find((panel) => panel.role === "leaf")!;
    near(liveClosed.x1, closed.x1);
    near(liveClosed.x2, closed.x2);
    near(liveClosed.y2, closed.y2);
    near(open.x1, 3.45);
    near(open.x2, 3.45);
    near(open.y2, 2.1);
    // 0.5：扇尖落在 45° 方向，到枢轴的距离仍是一个扇长
    near(Math.hypot(half.x2 - half.x1, half.y2 - half.y1), Math.hypot(open.x2 - open.x1, open.y2 - open.y1));
    near(half.x2 - half.x1, (open.y2 - open.y1) * Math.SQRT1_2);
    near(half.y2 - half.y1, (open.y2 - open.y1) * Math.SQRT1_2);
    // 传了实时比例就不再看静态状态：状态写着 open、比例 0 照样是关
    expect(doorPanels(ROOM, door({ state: "open" }), 1.6, 0)!.some((panel) => panel.role === "threshold")).toBe(true);

    const planClosed = doorPlanSymbol(ROOM, door({ state: "open" }), 0)!;
    near(planClosed.leaves[0][2], closed.x2);
    const planOpen = doorPlanSymbol(ROOM, door({ state: "closed" }), 1)!;
    near(planOpen.leaves[0][2], open.x2);
  });

  it("推拉门 / 推拉窗：按比例沿墙平移；0 与原来的关、1 与原来的开位置一致", () => {
    // 木扇推拉门：玻璃扇会被拆成框 + 玻璃，就没有 role=leaf 的整扇可比了
    const sliding = door({ kind: "sliding", material: "wood" });
    const closed = doorPanels(ROOM, sliding, 1.6, 0)!;
    const open = doorPanels(ROOM, sliding, 1.6, 1)!;
    const staticClosed = doorPanels(ROOM, { ...sliding, state: "closed" }, 1.6)!;
    const staticOpen = doorPanels(ROOM, { ...sliding, state: "open" }, 1.6)!;
    expect(closed.map((panel) => [panel.x1, panel.x2])).toEqual(staticClosed.map((panel) => [panel.x1, panel.x2]));
    expect(open.map((panel) => [panel.x1, panel.x2])).toEqual(staticOpen.map((panel) => [panel.x1, panel.x2]));
    // 铰链在起点：被拉走的是第二扇，第一扇原地不动
    const leavesOf = (panels: typeof closed) => panels.filter((panel) => panel.role === "leaf");
    const half = leavesOf(doorPanels(ROOM, sliding, 1.6, 0.5)!)[1];
    const closedLeaf = leavesOf(closed)[1];
    expect(leavesOf(doorPanels(ROOM, sliding, 1.6, 0.5)!)[0].x1).toBe(leavesOf(closed)[0].x1);
    // 半开：被拉走的那一扇移动了行程的一半（0.44 × 0.9 × 0.5）
    near(Math.abs(half.x1 - closedLeaf.x1), 0.44 * 0.9 * 0.5);

    const win = window_({ kind: "sliding" });
    const winClosed = windowPanels(ROOM, win, 1.6, 0)!;
    const winOpen = windowPanels(ROOM, win, 1.6, 1)!;
    near(winClosed[1].x1, winOpen[1].x1 - 0.42 * 1.2);
    // 窗扇仍贴着墙、离地 = 窗台高
    expect(winOpen.every((panel) => panel.yBottom === 0.9)).toBe(true);
  });

  it("平开窗：比例把窗扇从洞口里折出来；固定窗 / 窗洞没有扇，不响应", () => {
    const casement = window_();
    const shut = windowSymbol(ROOM, casement, 0)!;
    // 关：窗扇铺回洞口里，从枢轴（洞口起点）伸向另一端
    near(shut.leaves[1][0], shut.cut.x1);
    near(shut.leaves[1][2], shut.cut.x2);
    near(shut.leaves[1][3], shut.cut.y2);
    const swung = windowSymbol(ROOM, casement, 1)!;
    near(swung.leaves[1][2], swung.leaves[1][0]);
    expect(windowSymbol(ROOM, casement, null)!.leaves[1]).not.toEqual(shut.leaves[1]);
    const panel = windowPanels(ROOM, casement, 1.6, 1)!.find((item) => item.role === "sash")!;
    near(panel.x2, panel.x1);
    expect(windowPanels(ROOM, window_({ kind: "fixed" }), 1.6, 1)).toHaveLength(1);
    expect(windowPanels(ROOM, window_({ kind: "opening" }), 1.6, 1)).toEqual([]);
    expect(doorPanels(ROOM, door({ kind: "opening" }), 1.6, 1)).toEqual([]);
  });
});

function flatten(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(flatten).join("");
  if (typeof value === "object") {
    const template = value as { strings?: readonly string[]; values?: readonly unknown[] };
    if (Array.isArray(template.strings) && Array.isArray(template.values)) {
      return template.strings.reduce((text, chunk, index) => text + chunk + flatten(template.values?.[index]), "");
    }
  }
  return "";
}

describe("2D 平面图表达窗台高与开启程度", () => {
  const room = {
    roomId: "r1",
    name: "客厅",
    areaId: null,
    outdoor: false,
    labelScale: 1,
    floor: "#ffffff",
    wall: "#000000",
    polygon: [
      [0, 0],
      [6, 0],
      [6, 4],
      [0, 4]
    ],
    bounds: { minX: 0, minY: 0, maxX: 6, maxY: 4 }
  };

  it("窗台 ≥ 1.5m 是高窗、≤ 0.1m 是落地窗、其间不标", () => {
    expect(windowSillClass({ sill: 1.5 } as FloorplanWindowGeometry)).toBe("is-high");
    // 高窗的分界就是剖切面（1.2m，见 HIGH_WINDOW_SILL_M）：1.3m 算，1.2m 不算
    expect(windowSillClass({ sill: 1.3 } as FloorplanWindowGeometry)).toBe("is-high");
    expect(windowSillClass({ sill: 1.2 } as FloorplanWindowGeometry)).toBe("");
    expect(windowSillClass({ sill: 0.9 } as FloorplanWindowGeometry)).toBe("");
    expect(windowSillClass({ sill: 0.1 } as FloorplanWindowGeometry)).toBe("is-floor");
    expect(windowSillClass({ sill: 0 } as FloorplanWindowGeometry)).toBe("is-floor");
    expect(windowSillClass({ sill: null } as FloorplanWindowGeometry)).toBe("");
  });

  const render = (win: Record<string, unknown>, position?: number): string => {
    const windowGeometry = {
      id: "w1",
      at: [2, 0],
      width: 1.2,
      roomId: "r1",
      edgeIndex: 0,
      offsetRatio: 0.5,
      name: null,
      labelScale: null,
      entityId: null,
      kind: "casement",
      height: 1.4,
      sill: 0.9,
      material: "paint",
      color: null,
      ...win
    } as unknown as FloorplanWindowGeometry;
    const layer = {
      docFloorId: "f1",
      haFloorId: null,
      haFloorName: null,
      ceilingHeight: 2.8,
      rooms: [room],
      doors: [],
      windows: [windowGeometry],
      furniture: []
    } as unknown as Parameters<typeof renderFloorplan2d>[0]["layer"];
    return flatten(
      renderFloorplan2d({
        layer,
        glowId: "g",
        renderWidthPx: 600,
        stats: () => ({ total: 0, on: 0, brightness: 0, colorTempKelvin: null }),
        onOpenRoom: () => undefined,
        furnitureStates: new Map(),
        windowStates:
          position === undefined
            ? undefined
            : new Map([["w1", { on: position > 0, hex: "#fff", available: true, domain: "cover", position }]]),
        selectedId: null,
        onPickFixture: () => undefined
      } as never)
    );
  };

  // 只看窗那一组的 class 属性（svg 内联样式表里也有 .is-high 这些选择器，不能整段搜）
  const groupClass = (html: string): string =>
    /(?<![\w.-])fp-window-g(?![\w-])[^\n"<]*/.exec(html)?.[0].replace(/[\s>]+$/, "") ?? "";

  it("高窗 / 落地窗在线型上区分；有开合状态时画出刻度线与开启段", () => {
    expect(groupClass(render({ sill: 1.6 }))).toBe("fp-window-g is-high");
    expect(groupClass(render({ sill: 0 }))).toBe("fp-window-g is-floor");
    expect(groupClass(render({ sill: 0.9 }))).toBe("fp-window-g");
    // 没有状态：不画开启刻度，窗是关着的
    const idle = render({ sill: 0.9 });
    expect(idle).not.toMatch(/<line class="??fp-window-open/);
    expect(idle).not.toMatch(/<line class="??fp-window-scale/);
    expect(groupClass(idle)).not.toContain("is-open");
    // 本地开到 40%：刻度尺 + 开启段都出现，窗扇折到 36°
    const opened = render({ sill: 0.9 }, 40);
    expect(opened).toMatch(/<line class="??fp-window-scale/);
    expect(opened).toMatch(/<line class="??fp-window-open/);
    expect(groupClass(opened)).toContain("is-open");
    const lineOf = (html: string, cls: string): { x1: number; x2: number } => {
      // lit 模板里的动态属性渲染成不带引号的 `x1=3.6`，按引号可选来匹配
      const match = new RegExp(`class="?${cls}"? x1=?"?([\\d.-]+)"? y1=?"?[\\d.-]+"? x2=?"?([\\d.-]+)"?`).exec(html);
      expect(match, cls).not.toBeNull();
      return { x1: Number(match![1]), x2: Number(match![2]) };
    };
    const scaleLine = lineOf(opened, "fp-window-scale");
    const openLine = lineOf(opened, "fp-window-open");
    const scaleLength = Math.abs(scaleLine.x2 - scaleLine.x1);
    const openLength = Math.abs(openLine.x2 - openLine.x1);
    expect(scaleLength).toBeCloseTo(1.2, 3);
    expect(openLength).toBeCloseTo(1.2 * 0.4, 3);
    // 全开：开启段铺满整条刻度
    const full = render({ sill: 0.9 }, 100);
    const fullLine = lineOf(full, "fp-window-open");
    expect(Math.abs(fullLine.x2 - fullLine.x1)).toBeCloseTo(1.2, 3);
  });
});
