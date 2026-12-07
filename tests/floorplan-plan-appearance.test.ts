import { describe, expect, it } from "vitest";

import {
  DEFAULT_FLOOR_COLORS,
  DEFAULT_OPENING_COLORS,
  DEFAULT_WALL_COLORS,
  colorLuminance
} from "../src/domain/floorplan/appearance";
import { edgeKey } from "../src/features/floorplan/components/plan-2d-common";
import {
  ELEVATED_MOUNT_M,
  HIGH_WINDOW_SILL_M,
  PLAN_MIN_LIGHTNESS_DELTA,
  PLAN_PAPERS,
  PLAN_SLOT_PAPER_WEIGHT,
  isElevatedFixture,
  isHighWindow,
  lightKeyOf,
  mixPlanHex,
  planPaletteFor,
  planPaperDelta,
  styledSlots,
  type PlanSource,
  type PlanTheme
} from "../src/domain/floorplan/plan-appearance";
import type {
  FloorplanDoorGeometry,
  FloorplanGeometryLayer,
  FloorplanPoint,
  FloorplanRoomGeometry,
  FloorplanWindowGeometry
} from "../src/domain/floorplan/types";
import { furnitureSymbol, renderFloorplan2d } from "../src/features/floorplan/components/plan-2d";
import {
  furnitureStyleVars,
  splitWallEdges,
  wallBand
} from "../src/features/floorplan/components/plan-2d-common";
import {
  floorPatternDefs,
  floorPatternId,
  floorPatternOverlay,
  grainAngleDeg
} from "../src/features/floorplan/components/plan-2d-patterns";
import { floorplanCanvasStyles } from "../src/features/floorplan/styles/geometry-canvas.styles";
import { renderEditorCanvas, type CanvasHandlers, type CanvasState } from "../src/features/floorplan/editor/canvas-render";

/** 与 floorplan-widget-polish.test.ts 同一套摊平：只拼字符串 / 数字 / 布尔，事件处理器丢掉。 */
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

const SQUARE: FloorplanPoint[] = [
  [0, 0],
  [6, 0],
  [6, 4],
  [0, 4]
];
/** 两个相邻房间：共用 x = 4 那条竖边。 */
const LEFT: FloorplanPoint[] = [
  [0, 0],
  [4, 0],
  [4, 4],
  [0, 4]
];
const RIGHT: FloorplanPoint[] = [
  [4, 0],
  [8, 0],
  [8, 4],
  [4, 4]
];

function room(overrides: Partial<FloorplanRoomGeometry> = {}): FloorplanRoomGeometry {
  const polygon = overrides.polygon ?? SQUARE;
  const xs = polygon.map((point) => point[0]);
  const ys = polygon.map((point) => point[1]);
  const base: FloorplanRoomGeometry = {
    roomId: "r1",
    name: "客厅",
    areaId: null,
    outdoor: false,
    labelScale: null,
    floor: null,
    wall: null,
    polygon,
    bounds: { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) }
  };
  return Object.assign(base, overrides);
}

const SOFA = {
  id: "f1",
  type: "sofa",
  name: "沙发",
  at: [2, 1] as FloorplanPoint,
  rotation: 0,
  size: null,
  entityId: null,
  lightKind: null,
  mountHeight: null,
  labelScale: null,
  style: { body: { color: "#7a4a2a" }, soft: { color: "#3a6a8a" } }
};
const CEILING_LAMP = {
  id: "l1",
  type: "ceiling",
  name: "吸顶灯",
  at: [3, 2] as FloorplanPoint,
  rotation: 0,
  size: null,
  entityId: "light.a",
  lightKind: null,
  mountHeight: null,
  labelScale: null,
  style: { body: { color: "#c8b48a" } }
};
const TABLE_LAMP = { ...CEILING_LAMP, id: "l2", type: "table-lamp", name: "台灯", at: [1, 3] as FloorplanPoint };
/** 南墙（edgeIndex 2，从 [6,4] 到 [0,4]）上一扇居中的门；北墙（edgeIndex 0）上一扇窗。 */
const DOOR = {
  id: "d1",
  roomId: "r1",
  at: [3, 4] as FloorplanPoint,
  width: 0.9,
  name: null,
  labelScale: null,
  entityId: null,
  edgeIndex: 2,
  offsetRatio: 0.5,
  kind: "single",
  hinge: "start",
  swing: "in",
  height: null,
  state: "closed",
  material: "wood",
  color: "#aa3355"
};
const HIGH_WINDOW = {
  id: "w1",
  roomId: "r1",
  at: [3, 0] as FloorplanPoint,
  width: 1.2,
  name: null,
  labelScale: null,
  entityId: null,
  edgeIndex: 0,
  offsetRatio: 0.5,
  kind: "fixed",
  height: 1.2,
  sill: 1.4,
  material: "paint",
  color: null
};

function layer(rooms: FloorplanRoomGeometry[], extra: Partial<FloorplanGeometryLayer> = {}): FloorplanGeometryLayer {
  return {
    docFloorId: "f1",
    haFloorId: null,
    haFloorName: null,
    ceilingHeight: 2.8,
    rooms,
    doors: [],
    windows: [],
    furniture: [],
    ...extra
  } as unknown as FloorplanGeometryLayer;
}

function renderDashboard(plan: FloorplanGeometryLayer): string {
  return flatten(
    renderFloorplan2d({
      layer: plan,
      glowId: "g",
      renderWidthPx: 600,
      stats: () => ({ total: 0, on: 0, brightness: 0, colorTempKelvin: null }),
      onOpenRoom: () => undefined,
      furnitureStates: new Map() as never,
      selectedId: null,
      onPickFixture: () => undefined
    })
  );
}

const NOOP_HANDLERS = new Proxy({}, { get: () => () => undefined }) as unknown as CanvasHandlers;

function renderEditor(plan: FloorplanGeometryLayer): string {
  const state: CanvasState = {
    layer: plan,
    image: null,
    imageOpacity: 1,
    drawingPoints: [],
    calibrationPts: null,
    selectedRoomId: null,
    selectedFixture: null,
    labelScale: 1,
    labelMode: "full",
    litRooms: new Set<string>(),
    labelScales: { room: 1, furniture: 1, fixture: 1 },
    view: null,
    zoomPercent: 100,
    panning: false,
    spaceHeld: false,
    pxPerMeter: 60,
    snapPoint: null,
    hint: null,
    empty: false,
    analyzeReady: false,
    tool: "select",
    multiSelection: [],
    marquee: null,
    alignGuide: null,
    sceneBounds: null,
    placePreview: null
  };
  return flatten(renderEditorCanvas(state, NOOP_HANDLERS));
}

/** 一批覆盖明暗两端的颜色：灰阶 + 若干饱和色。 */
const SWEEP = [
  "#000000",
  "#111111",
  "#242932",
  "#333333",
  "#555555",
  "#777777",
  "#999999",
  "#bbbbbb",
  "#dddddd",
  "#eeeeee",
  "#f8f8f8",
  "#ffffff",
  "#c81e1e",
  "#e8a0a0",
  "#f4d6d6",
  "#1e5cc8",
  "#a8c4f0",
  "#1ec864",
  "#d8f0c8",
  "#c8a01e",
  "#f4ecc0",
  "#7a4a2a",
  "#3a6a8a",
  "#8a6a4a"
];

const ALL_DEFAULTS = [...Object.values(DEFAULT_FLOOR_COLORS), ...Object.values(DEFAULT_WALL_COLORS), ...Object.values(DEFAULT_OPENING_COLORS)];

function paletteOf(source: PlanSource, theme: PlanTheme) {
  const palette = planPaletteFor(source, theme);
  expect(palette).not.toBeNull();
  return palette!;
}

describe("plan-appearance：3D 材质色值 → 2D 平面图调色", () => {
  it("mixPlanHex 与 CSS color-mix(in srgb, a w%, b) 同一套算法", () => {
    expect(mixPlanHex("#000000", "#ffffff", 50)).toBe("#808080");
    expect(mixPlanHex("#ff0000", "#0000ff", 100)).toBe("#ff0000");
    expect(mixPlanHex("#ff0000", "#0000ff", 0)).toBe("#0000ff");
    // 越界的比例钳到 0–100
    expect(mixPlanHex("#102030", "#ffffff", 150)).toBe("#102030");
    expect(mixPlanHex("#102030", "#ffffff", -5)).toBe("#ffffff");
  });

  it("地面材质决定图案类型：木纹 / 方格 / 点阵 / 细点；混凝土与没设置的不出图案", () => {
    const patterns = {
      wood: "wood",
      tile: "tile",
      stone: "stone",
      carpet: "carpet",
      concrete: "none"
    } as const;
    for (const [material, pattern] of Object.entries(patterns) as [keyof typeof patterns, string][]) {
      const palette = paletteOf({ role: "floor", style: { material } }, "auto");
      expect(palette.pattern).toBe(pattern);
      expect(palette.weight).toBe(64);
    }
    // 只给了颜色、没给材质：按默认的木地板出木纹
    expect(paletteOf({ role: "floor", style: { color: "#8a6a4a" } }, "auto").pattern).toBe("wood");
    expect(planPaletteFor({ role: "floor", style: null }, "auto")).toBeNull();
    expect(planPaletteFor({ role: "floor", style: {} }, "auto")).toBeNull();
    expect(planPaletteFor({ role: "floor", style: "#ffffff" as never }, "auto")).toBeNull();
  });

  it("非木地板不指定颜色时取 appearance 的默认色；木地板不指定颜色只出木纹、不改地面色（与 3D 一致）", () => {
    for (const material of ["tile", "stone", "carpet", "concrete"] as const) {
      expect(paletteOf({ role: "floor", style: { material } }, "light").fill).toBe(DEFAULT_FLOOR_COLORS[material]);
    }
    const wood = paletteOf({ role: "floor", style: { material: "wood" } }, "auto");
    expect(wood.fill).toBeNull();
    expect(wood.pattern).toBe("wood");
    // 没有锚色时图案墨色交给主题墨色
    expect(wood.stroke).toBe("var(--fp-ink, var(--primary-text-color, #212121))");
  });

  it("自定义色优先于材质默认色：结果从自定义色出发推，与默认色的结果无关", () => {
    const custom = "#3050c0";
    const byDefault = paletteOf({ role: "floor", style: { material: "tile" } }, "auto").fill;
    const byCustom = paletteOf({ role: "floor", style: { material: "tile", color: custom } }, "auto").fill!;
    expect(byCustom).not.toBe(byDefault);
    expect(byCustom).not.toBe(DEFAULT_FLOOR_COLORS.tile);
    // 要么原样、要么是「自定义色朝某张纸面的反方向推」得到的
    const pushed = Array.from({ length: 100 }, (_, index) => index + 1).some(
      (push) => mixPlanHex(custom, "#ffffff", 100 - push) === byCustom || mixPlanHex(custom, "#000000", 100 - push) === byCustom
    );
    expect(byCustom === custom || pushed).toBe(true);
    // 门窗同理：有自定义色就不再走材质默认
    const door = paletteOf({ role: "opening", kind: "door", material: "wood", color: custom }, "auto");
    expect(door.weight).toBe(100);
    expect(door.fill).not.toBe(DEFAULT_OPENING_COLORS.wood);
  });

  it("墙面：烤漆不指定颜色 = 默认墙面（不出变量）；其余材质取默认色，自定义色优先", () => {
    expect(planPaletteFor({ role: "wall", style: { material: "paint" } }, "auto")).toBeNull();
    expect(planPaletteFor({ role: "wall", style: null }, "auto")).toBeNull();
    expect(planPaletteFor({ role: "wall", style: {} }, "auto")).toBeNull();
    const papered = paletteOf({ role: "wall", style: { material: "wallpaper" } }, "light");
    expect(papered.fill).toBe(DEFAULT_WALL_COLORS.wallpaper);
    expect(papered.weight).toBe(72);
    const painted = paletteOf({ role: "wall", style: { material: "paint", color: "#2f6f5f" } }, "light");
    expect(painted.fill).not.toBe(DEFAULT_WALL_COLORS.paint);
  });

  it("门窗：默认外观（木质门 / 烤漆窗框不指定颜色）不出变量；木色 / 烤漆掺墙面色，金属与玻璃用本色", () => {
    expect(planPaletteFor({ role: "opening", kind: "door", material: "wood", color: null }, "auto")).toBeNull();
    expect(planPaletteFor({ role: "opening", kind: "door" }, "auto")).toBeNull();
    expect(planPaletteFor({ role: "opening", kind: "window", material: "paint", color: null }, "auto")).toBeNull();
    expect(planPaletteFor({ role: "opening", kind: "window" }, "auto")).toBeNull();

    const woodWindow = paletteOf({ role: "opening", kind: "window", material: "wood", color: null }, "auto");
    expect(woodWindow.fill).toBe(DEFAULT_OPENING_COLORS.wood);
    expect(woodWindow.weight).toBe(62);
    const paintDoor = paletteOf({ role: "opening", kind: "door", material: "paint", color: null }, "auto");
    expect(paintDoor.weight).toBe(55);
    // 3D 给烤漆的近白色在浅色纸面上几乎看不见：掺进纸面后仍要够读，会被压深一档
    for (const paper of [...PLAN_PAPERS.light, ...PLAN_PAPERS.dark]) {
      expect(Math.abs(planPaperDelta(paintDoor.fill!, paper, 55))).toBeGreaterThanOrEqual(PLAN_MIN_LIGHTNESS_DELTA);
    }
    const metal = paletteOf({ role: "opening", kind: "window", material: "metal", color: null }, "auto");
    expect(metal.fill).toBe(DEFAULT_OPENING_COLORS.metal);
    expect(metal.weight).toBe(100);
    // 3D 给玻璃的深灰在深色纸面上不够读，会被推亮：只断言原样权重与可读
    const glass = paletteOf({ role: "opening", kind: "door", material: "glass", color: null }, "auto");
    expect(glass.weight).toBe(100);
    for (const paper of PLAN_PAPERS.dark) {
      expect(Math.abs(planPaperDelta(glass.fill!, paper, 100))).toBeGreaterThanOrEqual(PLAN_MIN_LIGHTNESS_DELTA);
    }
  });

  it("家具槽位：只认设了颜色的槽位，变量里给锚色本身；只改材质不改颜色时平面图不动", () => {
    expect(planPaletteFor({ role: "slot", slot: "soft", style: { material: "fabric" } }, "auto")).toBeNull();
    expect(planPaletteFor({ role: "slot", slot: "soft", style: null }, "auto")).toBeNull();
    expect(planPaletteFor({ role: "slot", slot: "soft", style: { color: "red" } }, "auto")).toBeNull();
    const soft = paletteOf({ role: "slot", slot: "soft", style: { color: "#3a6a8a" } }, "auto");
    expect(soft.weight).toBe(100);
    expect(soft.pattern).toBe("none");
  });

  it("深浅主题：锚色按比例掺进纸面后，与纸面至少差 8% 明度", () => {
    const sources: PlanSource[] = [
      ...SWEEP.map((color) => ({ role: "floor", style: { material: "tile" as const, color } }) as PlanSource),
      ...SWEEP.map((color) => ({ role: "wall", style: { material: "paint" as const, color } }) as PlanSource),
      ...SWEEP.map((color) => ({ role: "opening", kind: "door" as const, material: "paint" as const, color }) as PlanSource),
      ...SWEEP.map((color) => ({ role: "slot", slot: "soft" as const, style: { color } }) as PlanSource)
    ];
    for (const source of sources) {
      for (const theme of ["light", "dark", "auto"] as const) {
        const palette = planPaletteFor(source, theme);
        expect(palette).not.toBeNull();
        if (!palette?.fill) continue;
        const papers = theme === "auto" ? [...PLAN_PAPERS.light, ...PLAN_PAPERS.dark] : PLAN_PAPERS[theme];
        // 槽位的掺入比例在样式表里（PLAN_SLOT_PAPER_WEIGHT），其余随 palette.weight 交给样式表
        const weight = source.role === "slot" ? PLAN_SLOT_PAPER_WEIGHT : palette.weight;
        for (const paper of papers) {
          expect(Math.abs(planPaperDelta(palette.fill, paper, weight)), `${JSON.stringify(source)} / ${theme} / ${paper}`).toBeGreaterThanOrEqual(
            PLAN_MIN_LIGHTNESS_DELTA
          );
        }
      }
    }
    // appearance 里的全部默认色值同样过关
    for (const color of ALL_DEFAULTS) {
      const fill = paletteOf({ role: "slot", slot: "body", style: { color } }, "auto").fill!;
      for (const paper of [...PLAN_PAPERS.light, ...PLAN_PAPERS.dark]) {
        expect(Math.abs(planPaperDelta(fill, paper, PLAN_SLOT_PAPER_WEIGHT))).toBeGreaterThanOrEqual(PLAN_MIN_LIGHTNESS_DELTA);
      }
    }
  });

  it("深浅主题：不越界——自身方向够得着时只朝远离纸面的方向推，动得越少越好", () => {
    for (const color of [...SWEEP, ...ALL_DEFAULTS]) {
      for (const theme of ["light", "dark"] as const) {
        const fill = paletteOf({ role: "floor", style: { color } }, theme).fill!;
        // 纸面的远端是纯黑（浅色纸）或纯白（深色纸）；只要朝那边走得到位，就不会穿过纸面到另一侧
        const away = theme === "light" ? "#000000" : "#ffffff";
        for (const paper of PLAN_PAPERS[theme]) {
          const before = planPaperDelta(color, paper, 64);
          const after = planPaperDelta(fill, paper, 64);
          expect(Math.abs(after), `${color} / ${theme} / ${paper}`).toBeGreaterThanOrEqual(PLAN_MIN_LIGHTNESS_DELTA);
          // 离这个主题的每一张纸面都已经够远的颜色原样返回
          if (PLAN_PAPERS[theme].every((other) => Math.abs(planPaperDelta(color, other, 64)) >= PLAN_MIN_LIGHTNESS_DELTA)) {
            expect(fill, `${color} / ${theme} / ${paper}`).toBe(color);
          }
          if (Math.abs(planPaperDelta(away, paper, 64)) >= PLAN_MIN_LIGHTNESS_DELTA) {
            expect(Math.sign(after), `${color} / ${theme} / ${paper}`).toBe(Math.sign(planPaperDelta(away, paper, 64)));
          }
        }
      }
    }
  });

  it("极端色：深色主题下的纯黑朝自身方向推到头也不够读，越过纸面推成一层灰；浅色主题下原样保留", () => {
    const onDark = paletteOf({ role: "floor", style: { color: "#000000" } }, "dark").fill!;
    expect(onDark).not.toBe("#000000");
    for (const paper of PLAN_PAPERS.dark) {
      expect(planPaperDelta(onDark, paper, 64)).toBeGreaterThanOrEqual(PLAN_MIN_LIGHTNESS_DELTA);
      expect(colorLuminance(onDark)).toBeGreaterThan(colorLuminance(paper));
    }
    expect(paletteOf({ role: "floor", style: { color: "#000000" } }, "light").fill).toBe("#000000");
    // 浅色主题下的纯白同理，朝反方向压深
    const onLight = paletteOf({ role: "floor", style: { color: "#ffffff" } }, "light").fill!;
    for (const paper of PLAN_PAPERS.light) {
      expect(Math.abs(planPaperDelta(onLight, paper, 64))).toBeGreaterThanOrEqual(PLAN_MIN_LIGHTNESS_DELTA);
      expect(colorLuminance(onLight)).toBeLessThan(colorLuminance(paper));
    }
  });

  it("描边：锚色朝主题墨色压一档；light / dark 给出色值，auto 交给 --fp-ink", () => {
    const fill = "#8a6a4a";
    for (const theme of ["light", "dark", "auto"] as const) {
      const stroke = paletteOf({ role: "slot", slot: "body", style: { color: fill } }, theme).stroke;
      const anchor = paletteOf({ role: "slot", slot: "body", style: { color: fill } }, theme).fill!;
      if (theme === "light") {
        // 浅色纸面上描边比面深
        expect(stroke).toBe(mixPlanHex(anchor, "#17191d", 55));
        expect(colorLuminance(stroke)).toBeLessThan(colorLuminance(anchor));
      } else if (theme === "dark") {
        // 深色纸面上描边比面亮
        expect(stroke).toBe(mixPlanHex(anchor, "#e8eaed", 55));
        expect(colorLuminance(stroke)).toBeGreaterThan(colorLuminance(anchor));
      } else {
        expect(stroke).toBe(`color-mix(in srgb, ${anchor} 55%, var(--fp-ink, var(--primary-text-color, #212121)))`);
      }
    }
  });

  it("仪表盘样式表按 PLAN_SLOT_PAPER_WEIGHT 掺锚色（两头改一处要同时改另一处）", () => {
    const css = floorplanCanvasStyles.cssText;
    expect(css).toContain(`var(--fx-body) ${PLAN_SLOT_PAPER_WEIGHT}%`);
    expect(css).toContain(`var(--fx-soft) ${PLAN_SLOT_PAPER_WEIGHT}%`);
    expect(css).toContain("var(--fx-glass) 78%");
    expect(css).toContain("var(--fx-accent, #1976d2) 58%");
  });

  it("房间热区关掉浏览器自带的焦点环，键盘焦点用自己的虚线描边", () => {
    // 平面图的 viewBox 以米为单位：浏览器那圈 5px 的 auto 焦点环会被按用户单位描在热区上，
    // 真实 Edge 里画成盖住半张图的实心黑盘加一圈白边（12-07 用户报的「点房间一圈黑」）。
    const css = floorplanCanvasStyles.cssText.replace(/\s+/g, " ");
    const base = css.match(/\.fp-hit \{ ([^}]*)\}/)?.[1] ?? "";
    expect(base).toContain("outline: none");
    const focus = css.match(/\.fp-hit:focus-visible \{ ([^}]*)\}/)?.[1] ?? "";
    expect(focus).toContain("stroke-dasharray: var(--fp-dash, 0.04 0.03)");
    expect(focus).toContain("stroke: var(--fp-accent, #1976d2)");
  });

  it("高窗与吊装的判定阈值", () => {
    expect(HIGH_WINDOW_SILL_M).toBe(1.2);
    expect(isHighWindow({ sill: 1.3 })).toBe(true);
    expect(isHighWindow({ sill: 1.2 })).toBe(false);
    expect(isHighWindow({ sill: 0.9 })).toBe(false);
    expect(isHighWindow({ sill: null })).toBe(false);
    expect(isHighWindow({})).toBe(false);
    expect(isHighWindow({ sill: Number.NaN })).toBe(false);

    expect(ELEVATED_MOUNT_M).toBe(2.2);
    // 高度取值与 3D 一致：用户填的优先，其次灯具目录的默认安装高度
    expect(isElevatedFixture({ type: "ceiling", mountHeight: null, lightKind: null })).toBe(true);
    expect(isElevatedFixture({ type: "light", mountHeight: null, lightKind: "ceiling" })).toBe(true);
    expect(isElevatedFixture({ type: "light-strip", mountHeight: null, lightKind: null })).toBe(true);
    expect(isElevatedFixture({ type: "table-lamp", mountHeight: null, lightKind: null })).toBe(false);
    expect(isElevatedFixture({ type: "floor-lamp", mountHeight: 2.3, lightKind: null })).toBe(true);
    expect(isElevatedFixture({ type: "ceiling", mountHeight: 1.5, lightKind: null })).toBe(false);
    // 不是灯具的家具不标，哪怕填了安装高度
    expect(isElevatedFixture({ type: "sofa", mountHeight: 2.5, lightKind: null })).toBe(false);
    expect(isElevatedFixture({ type: "air-conditioner", mountHeight: null, lightKind: null })).toBe(false);
  });

  it("styledSlots / lightKeyOf：只算设了有效颜色的槽位，顺序固定", () => {
    expect(styledSlots(null)).toEqual([]);
    expect(styledSlots({ soft: { color: "#3a6a8a" }, body: { material: "wood" }, accent: { color: "red" } })).toEqual(["soft"]);
    expect(styledSlots({ glass: { color: "#ABC" }, body: { color: "#112233" } })).toEqual(["glass", "body"]);
    expect(lightKeyOf({ type: "ceiling", lightKind: null })).toBe("ceiling");
    expect(lightKeyOf({ type: "light", lightKind: "pendant" })).toBe("pendant");
    expect(lightKeyOf({ type: "sofa", lightKind: null })).toBeNull();
  });
});

describe("家具槽位 → 内联变量与 class", () => {
  it("主体挂 has-style 与 --fx-body / --fx-line，其余槽位各挂 has-<slot>；叶冠用描边色", () => {
    const style = furnitureStyleVars({
      body: { color: "#7a4a2a" },
      soft: { color: "#3a6a8a" },
      leaf: { color: "#4f8a3a" },
      water: { color: "#2a6ac8" },
      metal: { color: "#9aa0a6" }
    });
    expect(style.classes).toBe(" has-style has-soft has-leaf has-water");
    expect(style.vars).toMatch(/--fx-body:#[0-9a-f]{6};--fx-line:/);
    expect(style.vars).toMatch(/--fx-soft:#[0-9a-f]{6}/);
    expect(style.vars).toMatch(/--fx-water:#[0-9a-f]{6}/);
    // leaf 挂的是描边（掺主题墨色），metal 在线稿里没有对应笔画、不挂变量
    expect(style.vars).toMatch(/--fx-leaf:color-mix\(in srgb, #4f8a3a 55%, var\(--fp-ink/);
    expect(style.vars).not.toContain("--fx-metal");
    expect(style.vars).toMatch(/--fx-line:color-mix\(in srgb, #[0-9a-f]{6} 55%, var\(--fp-ink/);
  });

  it("没有会落到平面图上的颜色时什么都不挂", () => {
    expect(furnitureStyleVars(null)).toEqual({ vars: null, classes: "" });
    expect(furnitureStyleVars({ body: { material: "wood" } })).toEqual({ vars: null, classes: "" });
    expect(furnitureStyleVars({ metal: { color: "#9aa0a6" } })).toEqual({ vars: null, classes: "" });
  });
});

describe("地面图案层", () => {
  it("图案 id 带前缀，房间 id 里的非法字符被清掉", () => {
    expect(floorPatternId("g", "room 1/a")).toBe("g-pat-room1a");
  });

  it("木纹顺房间最长边铺：横长的房间 0°，竖长的房间 90°，与轮廓方向无关", () => {
    expect(grainAngleDeg(room())).toBe(0);
    const tall: FloorplanPoint[] = [
      [0, 0],
      [3, 0],
      [3, 5],
      [0, 5]
    ];
    expect(grainAngleDeg(room({ polygon: tall }))).toBe(90);
    expect(grainAngleDeg(room({ polygon: [...tall].reverse() }))).toBe(90);
  });

  it("图案随图纸缩放（userSpaceOnUse），笔画收在图块内，墨色与线宽由渲染根给", () => {
    const ink = "color-mix(in srgb, #8a6a4a 55%, var(--fp-ink, var(--primary-text-color, #212121)))";
    const wood = flatten(floorPatternDefs("g", room(), "wood", ink, 0.02));
    expect(wood).toContain('<pattern id=g-pat-r1 patternUnits="userSpaceOnUse" width="1.2" height="0.3" patternTransform=rotate(0)>');
    expect(wood).toContain('opacity="0.5"');
    // 贴边的线往里让半个线宽（0.01），不被图块裁掉一半
    expect(wood).toContain("d=M0 0.01H1.2M0 0.15H1.2");
    expect(wood).toContain(`style=stroke:${ink};stroke-width:0.02;fill:none`);
    expect(wood).not.toContain("<circle");

    const tile = flatten(floorPatternDefs("g", room(), "tile", ink, 0.02));
    expect(tile).toContain('width="0.6" height="0.6"');
    expect(tile).toContain("d=M0.01 0V0.6M0 0.01H0.6");
    const stone = flatten(floorPatternDefs("g", room(), "stone", ink, 0.02));
    expect(stone).toContain('width="0.45" height="0.45"');
    expect(stone).toContain('r=0.018');
    const carpet = flatten(floorPatternDefs("g", room(), "carpet", ink, 0.02));
    expect(carpet).toContain('width="0.1" height="0.1"');
    // 点不小于 3mm，缩小后还看得见
    expect(carpet).toContain("r=0.009");
    expect(flatten(floorPatternDefs("g", room(), "carpet", ink, 0.002))).toContain("r=0.003");
    expect(flatten(floorPatternDefs("g", room(), "none", ink, 0.02))).toBe("");
  });

  it("图案层与房间轮廓同一组点；none 不出这一层", () => {
    const overlay = flatten(floorPatternOverlay("g", room(), "tile"));
    expect(overlay).toContain('class="fp-room-pattern"');
    expect(overlay).toContain("points=0,0 6,0 6,4 0,4");
    expect(overlay).toContain("fill=url(#g-pat-r1)");
    expect(flatten(floorPatternOverlay("g", room(), "none"))).toBe("");
  });
});

describe("两侧墙色不同的共用墙各画半幅", () => {
  const shared = edgeKey([4, 0], [4, 4]);
  const left = room({ roomId: "a", polygon: LEFT, wall: { material: "paint", color: "#2f6f5f" } });
  const right = room({ roomId: "b", polygon: RIGHT });

  it("只有墙色不同的共用边进集合", () => {
    const byRoom = new Map([
      [left.roomId, "#2f6f5f"],
      [right.roomId, null]
    ]);
    expect([...splitWallEdges(layer([left, right]), (item) => byRoom.get(item.roomId) ?? null)]).toEqual([shared]);
    const fillOf = (item: FloorplanRoomGeometry): string | null => planPaletteFor({ role: "wall", style: item.wall })?.fill ?? null;
    expect(splitWallEdges(layer([left, { ...right, wall: left.wall }]), fillOf).size).toBe(0);
    expect(splitWallEdges(layer([right]), () => null).size).toBe(0);
  });

  it("丁字相接：走道一整条边对面压着两间小房，三条边都算共用、各画半幅", () => {
    const north: FloorplanPoint[] = [
      [0, 0],
      [4, 0],
      [4, 2],
      [0, 2]
    ];
    const south: FloorplanPoint[] = [
      [0, 2],
      [4, 2],
      [4, 4],
      [0, 4]
    ];
    const hall = room({ roomId: "h", polygon: RIGHT, wall: { material: "paint", color: "#2f6f5f" } });
    const fillOf = (item: FloorplanRoomGeometry): string | null => planPaletteFor({ role: "wall", style: item.wall })?.fill ?? null;
    const split = splitWallEdges(layer([hall, room({ roomId: "n", polygon: north }), room({ roomId: "s", polygon: south })]), fillOf);
    expect([...split].sort()).toEqual(["4,0|4,2", "4,0|4,4", "4,2|4,4"]);
    // 图上：走道那一侧整条是走道的墙色，两间小房各自画自己那一侧
    const out = renderDashboard(layer([hall, room({ roomId: "n", polygon: north }), room({ roomId: "s", polygon: south })]));
    expect(out.match(/height=0\.06/g)).toHaveLength(3);
    expect(out).toContain("x=2.03 y=1.97 width=4 height=0.06");
    expect(out).toContain("x=2.97 y=0.97 width=2 height=0.06");
    expect(out).toContain("x=2.97 y=2.97 width=2 height=0.06");
  });

  it("整幅骑在边线上；半幅只取落在自己房间里的一侧，方向与边的起止无关", () => {
    const full = wallBand(left, [4, 0], [4, 4], false)!;
    expect(full).toMatchObject({ x: 2, y: 1.94, width: 4, height: 0.12, rotation: 90, cx: 4, cy: 2 });
    const leftHalf = wallBand(left, [4, 0], [4, 4], true)!;
    expect(leftHalf).toMatchObject({ x: 1.97, y: 1.97, width: 4, height: 0.06, rotation: 90, cx: 3.97, cy: 2 });
    // 右边房间这条边的起止是反的，半幅仍落在 x > 4 的一侧
    const rightHalf = wallBand(right, [4, 4], [4, 0], true)!;
    expect(rightHalf).toMatchObject({ x: 2.03, y: 1.97, width: 4, height: 0.06, rotation: -90, cx: 4.03, cy: 2 });
    expect(wallBand(left, [4, 0], [4, 0], false)).toBeNull();
  });
});

describe("仪表盘 2D：材质 / 颜色 / 高度落到图上", () => {
  const styled = room({ floor: { material: "tile", color: "#3050c0" }, wall: { material: "paint", color: "#2f6f5f" } });
  const plan = layer([styled], {
    doors: [{ ...DOOR, roomId: styled.roomId } as unknown as FloorplanDoorGeometry],
    windows: [{ ...HIGH_WINDOW, roomId: styled.roomId } as unknown as FloorplanWindowGeometry],
    furniture: [SOFA, CEILING_LAMP, TABLE_LAMP] as never
  });
  const out = renderDashboard(plan);

  it("房间地面：底色变量 + 材质图案（方格），图案层在房间轮廓之后、家具之前", () => {
    const floor = planPaletteFor({ role: "floor", style: styled.floor })!;
    expect(out).toContain(`style=--fx-floor:color-mix(in srgb, ${floor.fill} 64%, var(--fp-room));--fx-floor-line:${floor.stroke}`);
    expect(out).toMatch(/<pattern id=g-pat-r1 patternUnits="userSpaceOnUse" width="0.6" height="0.6"/);
    expect(out).toContain('class="fp-room-pattern"');
    expect(out).toContain("fill=url(#g-pat-r1)");
    expect(out.indexOf('class="fp-room-pattern"')).toBeLessThan(out.indexOf("fp-finish-soft"));
  });

  it("没碰过地板设置的房间不改色、不出图案；木地板不指定颜色只出木纹", () => {
    const plain = renderDashboard(layer([room()]));
    expect(plain).not.toContain("--fx-floor:");
    expect(plain).not.toContain("fp-room-pattern");
    const wood = renderDashboard(layer([room({ floor: { material: "wood" } })]));
    expect(wood).not.toContain("--fx-floor:");
    expect(wood).toContain("fp-room-pattern");
    expect(wood).toContain(`style=stroke:var(--fp-ink, var(--primary-text-color, #212121));`);
    // 户外区域不吃室内地板外观
    expect(renderDashboard(layer([room({ outdoor: true, floor: { material: "tile" } })]))).not.toContain("fp-room-pattern");
  });

  it("自定义墙面色跟随到墙体；两侧墙色不同的共用墙各画半幅", () => {
    const wall = planPaletteFor({ role: "wall", style: styled.wall })!;
    expect(out).toContain(`class="fp-wall"`);
    expect(out).toContain(`style=--fx-wall:color-mix(in srgb, ${wall.fill} 72%, var(--fp-wall-solid))`);
    const split = renderDashboard(
      layer([room({ roomId: "a", polygon: LEFT, wall: { material: "paint", color: "#2f6f5f" } }), room({ roomId: "b", polygon: RIGHT })])
    );
    expect(split.match(/height=0\.06/g)).toHaveLength(2);
    expect(split.match(/height=0\.12/g)).toHaveLength(6);
    expect(split).toContain("x=1.97 y=1.97 width=4 height=0.06");
    const same = renderDashboard(layer([room({ roomId: "a", polygon: LEFT }), room({ roomId: "b", polygon: RIGHT })]));
    expect(same.match(/height=0\.12/g)).toHaveLength(8);
    expect(same).not.toContain("height=0.06");
  });

  it("门窗：自定义色直接生效到门扇 / 窗框；洞口抹墙线分两半，各取所在那一侧的颜色", () => {
    expect(out).toMatch(/class="fp-door-leaf"[^>]*style=--fx-part:#[0-9a-f]{6}/);
    // 本房间这半挂本房间的地面色，墙外那半挂画布底色；两半都不带 --fx-floor（那是房间轮廓自己的变量）
    const floor = planPaletteFor({ role: "floor", style: styled.floor })!;
    expect(out).toMatch(
      new RegExp(`class=fp-door-gap is-near\\s+x1=[^>]*style=--fx-gap:color-mix\\(in srgb, ${floor.fill} ${floor.weight}%, var\\(--fp-room\\)\\)`)
    );
    expect(out).toMatch(/class=fp-window-gap is-far\s+x1=[^>]*style=--fx-gap: var\(--fp-canvas\)/);
    expect(out).not.toMatch(/class=fp-(door|window)-gap[^>]*--fx-floor/);
  });

  it("通向隔壁的门：两半各取两侧房间的地面色，谁的地板色都不串到别人地上", () => {
    const east = planPaletteFor({ role: "floor", style: { material: "wood", color: "#b07a3a" } })!;
    const shared = renderDashboard(
      layer(
        [
          room({ roomId: "a", polygon: LEFT, floor: { material: "tile", color: "#3050c0" } }),
          room({ roomId: "b", polygon: RIGHT, floor: { material: "wood", color: "#b07a3a" } })
        ],
        // LEFT 的 edgeIndex 1 是 x = 4 那条与 RIGHT 共用的墙
        { doors: [{ ...DOOR, id: "d9", roomId: "a", at: [4, 2], edgeIndex: 1 } as unknown as FloorplanDoorGeometry] }
      )
    );
    const tile = planPaletteFor({ role: "floor", style: { material: "tile", color: "#3050c0" } })!;
    expect(shared).toMatch(
      new RegExp(`class=fp-door-gap is-near\\s+x1=[^>]*style=--fx-gap:color-mix\\(in srgb, ${tile.fill} ${tile.weight}%, var\\(--fp-room\\)\\)`)
    );
    expect(shared).toMatch(
      new RegExp(`class=fp-door-gap is-far\\s+x1=[^>]*style=--fx-gap:color-mix\\(in srgb, ${east.fill} ${east.weight}%, var\\(--fp-room\\)\\)`)
    );
    // 没自定义地板的邻居那半不写颜色，走样式表的主题地面色
    const plainNeighbor = renderDashboard(
      layer(
        [room({ roomId: "a", polygon: LEFT, floor: { material: "tile", color: "#3050c0" } }), room({ roomId: "b", polygon: RIGHT })],
        { doors: [{ ...DOOR, id: "d9", roomId: "a", at: [4, 2], edgeIndex: 1 } as unknown as FloorplanDoorGeometry] }
      )
    );
    expect(plainNeighbor).toMatch(/class=fp-door-gap is-far\s+x1=[^>]*></);
  });

  it("高窗的线型 class 挂在窗那一组上（is-high），框线不动；普通窗没有", () => {
    expect(out.match(/<g class=fp-window-g is-high>/g)).toHaveLength(1);
    expect(out.match(/class="fp-window"\s+x1=/g)).toHaveLength(2);
    const normal = renderDashboard(
      layer([room()], { windows: [{ ...HIGH_WINDOW, sill: 0.9 } as unknown as FloorplanWindowGeometry] })
    );
    expect(normal).toMatch(/<g class=fp-window-g>/);
    expect(normal.match(/class="fp-window"\s+x1=/g)).toHaveLength(2);
    expect(normal).not.toMatch(/<g class=fp-window-g is-high>/);
  });

  it("家具：各槽位颜色挂到对应笔画，没设颜色的家具保持中性线稿", () => {
    expect(out).toContain('class=" fp-finish-soft has-style has-soft"');
    expect(out).toMatch(/--fx-soft:#[0-9a-f]{6}/);
    expect(out).toMatch(/--fx-body:#[0-9a-f]{6};--fx-line:color-mix\(in srgb, #[0-9a-f]{6} 55%, var\(--fp-ink/);
    const plain = renderDashboard(layer([room()], { furniture: [{ ...SOFA, style: null }] as never }));
    expect(plain).not.toContain("has-style");
    expect(plain).not.toContain("has-soft");
    expect(plain).not.toContain("--fx-body");
  });

  it("吊装灯具（吸顶灯）符号外加虚线圈；台灯与调低安装高度的灯不标", () => {
    expect(out.match(/<circle class="fp-mount-ring" cx=3 cy=2 r=[0-9.]+><\/circle>/g)).toHaveLength(1);
    const strip = flatten(furnitureSymbol("light-strip", 3, 2, 1.2, 0.05, 0.016, null, true));
    expect(strip).toMatch(/class="fp-mount-ring"\s+x=2\.336\s+y=1\.911\s+width=1\.328\s+height=0\.178\s+rx=0\.089/);
    expect(flatten(furnitureSymbol("ceiling", 3, 2, 0.6, 0.6, 0.016, null, false))).not.toContain("fp-mount-ring");
    // 细长灯具（长宽比 > 1.6）改用虚线圆角框，免得圆从灯带中间穿过；框比符号四周宽 4 倍发丝线宽
  });
});

describe("编辑器画布：与仪表盘 2D 所见即所得", () => {
  const styled = room({ floor: { material: "tile", color: "#3050c0" }, wall: { material: "paint", color: "#2f6f5f" } });
  const plan = layer([styled], {
    doors: [{ ...DOOR, roomId: styled.roomId } as unknown as FloorplanDoorGeometry],
    windows: [{ ...HIGH_WINDOW, roomId: styled.roomId } as unknown as FloorplanWindowGeometry],
    furniture: [SOFA, CEILING_LAMP, TABLE_LAMP] as never
  });
  const editor = renderEditor(plan);
  const dashboard = renderDashboard(plan);

  it("同一份文档在两边给出同一组锚色（纸面变量各用各的）", () => {
    for (const name of ["--fx-soft", "--fx-body", "--fx-part"]) {
      const pick = (text: string): string | undefined => text.match(new RegExp(`${name}:(#[0-9a-f]{6})`))?.[1];
      expect(pick(editor), name).toBeTruthy();
      expect(pick(editor), name).toBe(pick(dashboard));
    }
    const anchor = (text: string, name: string): string | undefined =>
      text.match(new RegExp(`${name}:color-mix\\(in srgb, (#[0-9a-f]{6})`))?.[1];
    expect(anchor(editor, "--fx-floor")).toBe(anchor(dashboard, "--fx-floor"));
    expect(anchor(editor, "--fx-wall")).toBe(anchor(dashboard, "--fx-wall"));
  });

  it("地面底色与材质图案", () => {
    const floor = planPaletteFor({ role: "floor", style: styled.floor })!;
    expect(editor).toContain(`--fx-floor:color-mix(in srgb, ${floor.fill} 64%, var(--fp-ground))`);
    expect(editor).toMatch(/<pattern id=room-plan-pat-r1 patternUnits="userSpaceOnUse" width="0.6" height="0.6"/);
    expect(editor).toContain('class="fp-room-pattern"');
    expect(editor).toContain("fill=url(#room-plan-pat-r1)");
    // 图案层不拦点击：落在可点的房间轮廓之后、顶点手柄之前
    expect(editor.indexOf("fp-room-pattern")).toBeGreaterThan(editor.indexOf('class="room-poly'));
    const plain = renderEditor(layer([room()]));
    expect(plain).not.toContain("--fx-floor:");
    expect(plain).not.toContain("fp-room-pattern");
  });

  it("墙面、门窗、高窗、家具槽位、吊装标记与仪表盘同一套", () => {
    const wall = planPaletteFor({ role: "wall", style: styled.wall })!;
    expect(editor).toContain(`class="wall-band" x=`);
    expect(editor).toContain(`style=--fx-wall:color-mix(in srgb, ${wall.fill} 72%, var(--fp-wall-2d))`);
    expect(editor).toMatch(/class="door-leaf"[^>]*style=--fx-part:#[0-9a-f]{6}/);
    expect(editor).not.toMatch(/class=(door-cut|win-cut)[^>]*--fx-floor/);
    // 洞口抹墙线与仪表盘同一套：本房间这半挂本房间的地面色（纸面变量换成编辑器的 --fp-ground）
    const floor = planPaletteFor({ role: "floor", style: styled.floor })!;
    expect(editor).toMatch(
      new RegExp(`class=door-cut is-near\\s+x1=[^>]*style=--fx-gap:color-mix\\(in srgb, ${floor.fill} ${floor.weight}%, var\\(--fp-ground\\)\\)`)
    );
    expect(editor).toMatch(/class=win-cut is-far\s+x1=[^>]*style=--fx-gap: var\(--fp-surface\)/);
    expect(editor).toMatch(/<g class="fixture\s+is-high" data-kind="window"/);
    expect(editor.match(/class=win-frame\s+x1=/g)).toHaveLength(2);
    expect(editor).toMatch(/class=fixture\s+has-style has-soft\s/);
    expect(editor).toMatch(/<circle class="fp-mount-ring" cx=3 cy=2 r=[0-9.]+><\/circle>/);
    expect(editor.match(/fp-mount-ring/g)).toHaveLength(1);
  });
});
