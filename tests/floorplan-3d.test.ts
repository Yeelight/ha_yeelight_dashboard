import { describe, expect, it } from "vitest";

import {
  FURNITURE_HEIGHT_M,
  ISO_PRESET,
  applyViewPreset,
  matchedViewPreset,
  buildIsoScene,
  furnitureFaces,
  isoSceneViewBox,
  isoYawProject,
  loadIsoViewConfig,
  roomFaces,
  saveIsoViewConfig,
  sortFaces
} from "../src/domain/floorplan/projection";
import { parseFloorplanDocument } from "../src/domain/floorplan/parse";
import { buildFloorplanGeometry } from "../src/domain/floorplan/layer";
import { FloorplanRoomGeometry } from "../src/domain/floorplan/types";

const RECT_ROOM: FloorplanRoomGeometry = {
  roomId: "r1",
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

describe("isoYawProject", () => {
  it("projects the origin to the origin at yaw 0", () => {
    expect(isoYawProject([0, 0], 0, 0)).toEqual({ sx: 0, sy: 0 });
  });

  it("maps the x axis horizontally and the y axis at the pitch angle at yaw 0", () => {
    const px = isoYawProject([1, 0], 0, 0);
    expect(px.sx).toBeCloseTo(1, 7);
    expect(px.sy).toBeCloseTo(0, 7);
    const py = isoYawProject([0, 1], 0, 0);
    expect(py.sx).toBeCloseTo(0, 7);
    expect(py.sy).toBeCloseTo(Math.sin(Math.PI / 6), 7);
  });

  it("lifts z upward on screen scaled by cos(pitch)", () => {
    const ground = isoYawProject([1, 0], 0, 0);
    const roof = isoYawProject([1, 0], 2.6, 0);
    expect(ground.sy - roof.sy).toBeCloseTo(2.6 * Math.cos(Math.PI / 6), 7);
  });

  it("swaps front/back when yawed 180 degrees", () => {
    const front = isoYawProject([0, 3], 0, 0);
    const yawed = isoYawProject([0, 3], 0, 180);
    // 180° 后 (0,3) 转到 (0,-3)：sy 反号
    expect(yawed.sy).toBeCloseTo(-front.sy, 7);
  });
});

describe("roomFaces", () => {
  const WALL_HEIGHT = 2.6;

  it("emits a ground face plus one wall face per polygon edge", () => {
    const faces = roomFaces(RECT_ROOM, WALL_HEIGHT, 0);
    expect(faces.filter((f) => f.kind === "ground")).toHaveLength(1);
    expect(faces.filter((f) => f.kind === "wall")).toHaveLength(4);
  });

  it("keeps room identity on every face", () => {
    const faces = roomFaces(RECT_ROOM, WALL_HEIGHT, 0);
    expect(faces.every((f) => f.roomId === "r1" && f.name === "客厅")).toBe(true);
  });

  it("ranks the back wall shallower than the front wall (painter order)", () => {
    const faces = sortFaces(roomFaces(RECT_ROOM, WALL_HEIGHT, 0));
    const kinds = faces.map((f) => f.kind);
    const wallDepths = faces.filter((f) => f.kind === "wall").map((f) => f.depth);
    // 严格升序：远处先画
    expect([...wallDepths].sort((a, b) => a - b)).toEqual(wallDepths);
    // 第一面墙是 y=0 的背面墙（depth 最小），最后画的是正面或地面
    expect(kinds[0]).toBe("wall");
  });

  it("walls span ground to wall height in screen space", () => {
    const faces = roomFaces(RECT_ROOM, WALL_HEIGHT, 0);
    const wall = faces.find((f) => f.kind === "wall")!;
    // 同一条竖边：地面点与抬升点的屏幕差 = 墙高·cos(pitch)
    expect(wall.points[0].sy - wall.points[3].sy).toBeCloseTo(WALL_HEIGHT * Math.cos(Math.PI / 6), 7);
  });
});

describe("furnitureFaces", () => {
  it("emits four sides plus a top face", () => {
    const faces = furnitureFaces(
      { id: "f1", type: "sofa", name: null, at: [2, 2], rotation: 0, size: [2.2, 0.9], entityId: null, lightKind: null, mountHeight: null, labelScale: null, style: null },
      0
    );
    expect(faces).toHaveLength(5);
    expect(faces.filter((f) => f.kind === "top")).toHaveLength(1);
    expect(faces.every((f) => f.kind === "top" || f.kind === "side")).toBe(true);
  });

  it("places the top face at the furniture height", () => {
    const faces = furnitureFaces(
      { id: "f1", type: "sofa", name: null, at: [2, 2], rotation: 0, size: [2.2, 0.9], entityId: null, lightKind: null, mountHeight: null, labelScale: null, style: null },
      0
    );
    const top = faces.find((f) => f.kind === "top")!;
    // 顶面第一个角 = 家具左上角 (2-1.1, 2-0.45) 抬到家具高度
    const expected = isoYawProject([2 - 1.1, 2 - 0.45], FURNITURE_HEIGHT_M.sofa, 0);
    expect(top.points[0].sy).toBeCloseTo(expected.sy, 7);
    const ground = isoYawProject([2, 2], 0, 0);
    expect(expected.sy).toBeLessThan(ground.sy);
  });

  it("defaults missing size to a 0.8 m box", () => {
    const faces = furnitureFaces({ id: "f2", type: "table", name: null, at: [1, 1], rotation: 0, size: null, entityId: null, lightKind: null, mountHeight: null, labelScale: null, style: null }, 0);
    const top = faces.find((f) => f.kind === "top")!;
    const xs = top.points.map((p) => p.sx);
    // 0.8×0.8 方块顶面在 yaw 0 下水平投影宽 = 0.8（x 轴 1:1）
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(0.8, 7);
  });
});

// ---------- pitch 俯仰角参数化 ----------

describe("isoYawProject pitch", () => {
  it("defaults to 30 degrees (classic isometric) for compatibility", () => {
    expect(isoYawProject([1, 0], 0, 0)).toEqual(isoYawProject([1, 0], 0, 0, 30));
  });

  it("degenerates to a top-down plan at pitch 90", () => {
    const p = isoYawProject([2, 1], 0, 0, 90);
    expect(p.sx).toBeCloseTo(2, 7);
    expect(p.sy).toBeCloseTo(1, 7);
  });

  it("degenerates to a pure elevation view at pitch 0", () => {
    const p = isoYawProject([2, 1], 0, 0, 0);
    // 水平轴仍 1:1，纵深 ry 与 z 的贡献都归零
    expect(p.sx).toBeCloseTo(2, 7);
    expect(p.sy).toBeCloseTo(0, 7);
  });
});

describe("buildIsoScene", () => {
  const DOC = {
    version: 1,
    unit: "m",
    floors: [
      {
        id: "f1",
        level: 0,
        rooms: [
          {
            id: "r1",
            name: "客厅",
            points: [
              [0, 0],
              [4, 0],
              [4, 3],
              [0, 3]
            ]
          }
        ],
        doors: [{ at: [4, 1.5], width: 0.9 }],
        windows: [{ at: [2, 0], width: 1.2, height: 1.4, sill: 0.9 }],
        furniture: [{ id: "bd1", type: "bed", at: [1, 1.5], rotation: 0, size: [1.6, 2] }]
      }
    ]
  };

  function scene(yaw = 30, pitch = 30) {
    const parsed = parseFloorplanDocument(JSON.parse(JSON.stringify(DOC)));
    expect(parsed.doc).toBeTruthy();
    const layers = buildFloorplanGeometry(parsed.doc!, [], []);
    return buildIsoScene(layers[0], yaw, pitch)!;
  }

  it("emits faces, fixture marks and room labels as pure data", () => {
    const s = scene();
    // 1 地面 + 4 墙 + 5 家具面
    expect(s.faces).toHaveLength(10);
    expect(s.doorLines).toHaveLength(3); // 门洞两竖线 + 顶梁线
    expect(s.windowLines).toHaveLength(1);
    expect(s.labels).toEqual([{ text: "客厅", at: { sx: expect.any(Number), sy: expect.any(Number) } }]);
  });

  it("returns null for a layer without rooms", () => {
    const parsed = parseFloorplanDocument({ version: 1, unit: "m", floors: [{ id: "f1", level: 0, rooms: [] }] });
    const layers = buildFloorplanGeometry(parsed.doc!, [], []);
    expect(buildIsoScene(layers[0], 30, 30)).toBeNull();
  });

  it("honours yaw and pitch in all emitted points", () => {
    const s = scene(45, 60);
    // 第一条门洞线是竖线：a 为地面端（offsetRatio 0.5、宽 0.9 → y = 1.5 − 0.45）
    const expected = isoYawProject([4, 1.05], 0, 45, 60);
    expect(s.doorLines[0].a).toEqual(expected);
  });

describe("isoSceneViewBox", () => {
  it("computes the bounding box with padding", () => {
    const s = scene();
    const box = isoSceneViewBox(s, 0.5);
    const all = [
      ...s.faces.flatMap((f) => f.points),
      ...s.doorLines.flatMap((l) => [l.a, l.b]),
      ...s.windowLines.flatMap((l) => [l.a, l.b])
    ];
    const minX = Math.min(...all.map((p) => p.sx));
    const minY = Math.min(...all.map((p) => p.sy));
    const maxX = Math.max(...all.map((p) => p.sx));
    const maxY = Math.max(...all.map((p) => p.sy));
    // 四周各留 0.5m：宽高 = 跨度 + 2·pad
    expect(box.minX).toBeCloseTo(minX - 0.5, 7);
    expect(box.minY).toBeCloseTo(minY - 0.5, 7);
    expect(box.width).toBeCloseTo(maxX - minX + 1, 7);
    expect(box.height).toBeCloseTo(maxY - minY + 1, 7);
  });
});
});


// ---------- 视角预设与持久化 ----------

describe("applyViewPreset", () => {
  it("iso preset is the classic isometric view", () => {
    expect(applyViewPreset("iso", 130, 70)).toEqual({ yaw: 45, pitch: ISO_PRESET.pitch });
    expect(ISO_PRESET.pitch).toBeGreaterThan(30);
    expect(ISO_PRESET.pitch).toBeLessThan(45);
  });

  it("top preset keeps yaw and pitches straight down", () => {
    expect(applyViewPreset("top", 200, 30)).toEqual({ yaw: 200, pitch: 90 });
  });

  it("elevation preset keeps yaw and flattens to the slider minimum", () => {
    expect(applyViewPreset("elevation", 200, 60)).toEqual({ yaw: 200, pitch: ISO_PRESET.minPitch });
  });
});

describe("matchedViewPreset", () => {
  it("flags the preset the camera currently sits on", () => {
    expect(matchedViewPreset(200, 90)).toBe("top");
    expect(matchedViewPreset(200, ISO_PRESET.minPitch)).toBe("elevation");
    expect(matchedViewPreset(45, 35.3)).toBe("iso");
    expect(matchedViewPreset(405, ISO_PRESET.pitch)).toBe("iso");
  });

  it("returns null once the user has dragged away from every preset", () => {
    expect(matchedViewPreset(30, 30)).toBeNull();
    expect(matchedViewPreset(45, 50)).toBeNull();
    expect(matchedViewPreset(135, ISO_PRESET.pitch)).toBeNull();
  });
});

describe("iso view persistence", () => {
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      }
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("round-trips yaw and pitch", () => {
    saveIsoViewConfig({ yaw: 210, pitch: 55 });
    expect(loadIsoViewConfig()).toEqual({ yaw: 210, pitch: 55 });
  });

  it("returns null for absent or corrupt data", () => {
    expect(loadIsoViewConfig()).toBeNull();
    store.set("lucore-floorplan-view-v1", "not json");
    expect(loadIsoViewConfig()).toBeNull();
    store.set("lucore-floorplan-view-v1", JSON.stringify({ yaw: "x" }));
    expect(loadIsoViewConfig()).toBeNull();
  });

  it("clamps stored values into the slider ranges", () => {
    saveIsoViewConfig({ yaw: 400, pitch: -5 });
    expect(loadIsoViewConfig()).toEqual({ yaw: 40, pitch: 5 });
  });
});
