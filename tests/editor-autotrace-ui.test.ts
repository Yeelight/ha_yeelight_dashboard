/**
 * 编辑器里的「自动识别房间（不用 AI）」：有底图才能识别；候选先叠在画布上，
 * 用户「采用」后才写进楼层（一步可撤销），「放弃」不动文档。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetFloorplanDocumentCache } from "../src/domain/floorplan/loader";
import type { AutotraceResult, TracedRegion } from "../src/domain/floorplan/autotrace";
import { LucoreFloorplanEditor } from "../src/features/floorplan/editor/panel";
import { autotraceFloorplan } from "../src/domain/floorplan/autotrace";

// 像素解码要 canvas 2d（happy-dom 没有），识别算法有自己的单测：这里把这两步都换成可控的替身。
vi.mock("../src/features/floorplan/editor/image-import", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/features/floorplan/editor/image-import")>()),
  rgbaImageFromDataUrl: vi.fn(async () => ({ width: 10, height: 10, data: new Uint8Array(400) }))
}));
vi.mock("../src/domain/floorplan/autotrace", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/domain/floorplan/autotrace")>()),
  autotraceFloorplan: vi.fn()
}));

type Panel = Record<string, any>;

const IMAGE = { dataUrl: "data:image/png;base64,AAAA", widthPx: 400, heightPx: 300, ppm: 40 };
/** 底图上一间 200×120 像素的房间（比例 40 px/m → 5×3 米）。 */
function roomAt(x: number, y: number): TracedRegion {
  return {
    points: [
      [x, y],
      [x + 200, y],
      [x + 200, y + 120],
      [x, y + 120]
    ],
    areaPx: 200 * 120,
    bbox: { x, y, w: 200, h: 120 }
  };
}
function traced(regions: TracedRegion[], reason?: string): AutotraceResult {
  return { regions, inkThreshold: 100, inkRatio: 0.05, wallMask: new Uint8Array(0), ok: regions.length > 0, reason };
}

/** 「自动识别房间」在侧栏的「底图」页里；新编辑器默认不开侧栏。 */
async function openBase(el: Panel): Promise<void> {
  el.sheet = "base";
  el.requestUpdate();
  await settle(el);
}

async function settle(el: Panel, rounds = 12): Promise<void> {
  for (let index = 0; index < rounds; index += 1) {
    await el.updateComplete;
    await Promise.resolve();
  }
}

async function mount(): Promise<Panel> {
  resetFloorplanDocumentCache();
  const el = new LucoreFloorplanEditor() as unknown as Panel;
  document.body.append(el as unknown as Node);
  el.hass = {
    states: {},
    services: {},
    user: { id: "u1", is_admin: true, is_owner: true },
    callWS: async (message: { type: string }) => (message.type === "call_service" ? { context: {}, response: {} } : [])
  };
  await settle(el);
  return el;
}

function side(el: Panel, selector: string): HTMLElement | null {
  return el.renderRoot.querySelector(selector) as HTMLElement | null;
}

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear()
  });
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })));
  vi.mocked(autotraceFloorplan).mockReset();
});

afterEach(async () => {
  // 用 remove() 而不是清空 body：Lit 排队中的更新还要找到自己的父节点
  Array.from(document.body.children).forEach((node) => node.remove());
  await Promise.resolve();
  vi.unstubAllGlobals();
});

describe("编辑器里的自动识别房间（不用 AI）", () => {
  it("没有底图时按钮不可用，有底图后可用", async () => {
    const el = await mount();
    await openBase(el);
    const button = () => side(el, "[data-autotrace]") as HTMLButtonElement;
    expect(button().textContent.trim()).toBe("自动识别房间（不用 AI）");
    expect(button().disabled).toBe(true);
    expect(button().title).toBe("先上传一张户型图作底图");

    el.image = { ...IMAGE };
    el.requestUpdate();
    await settle(el);
    expect(button().disabled).toBe(false);
    expect(button().title).toBe("");
  });

  it("像素坐标按底图比例换算成米，候选以多边形叠在画布上并给出采用入口", async () => {
    const el = await mount();
    el.image = { ...IMAGE };
    el.tracePreview = [roomAt(40, 40)];
    await openBase(el);

    expect(el.tracePreviewMeters()).toEqual([
      [
        [1, 1],
        [6, 1],
        [6, 4],
        [1, 4]
      ]
    ]);
    const polygon = el.renderRoot.querySelector("svg .fp-trace-preview polygon");
    expect(polygon?.getAttribute("points")).toBe("1.000,1.000 6.000,1.000 6.000,4.000 1.000,4.000");
    const accept = side(el, "[data-trace-accept]") as HTMLButtonElement;
    expect(accept.textContent.trim()).toBe("采用这 1 个房间");
    expect(side(el, "[data-trace-discard]")?.textContent.trim()).toBe("放弃");
  });

  it("采用：候选写进当前楼层、算一步可撤销的改动、清掉预览", async () => {
    const el = await mount();
    el.image = { ...IMAGE };
    el.tracePreview = [roomAt(40, 40), roomAt(40, 200)];
    el.acceptTrace();

    const floor = el.doc.floors[0];
    expect(floor.rooms).toHaveLength(2);
    expect(floor.rooms[0].points).toEqual([
      [1, 1],
      [6, 1],
      [6, 4],
      [1, 4]
    ]);
    expect(floor.rooms[1].points[0]).toEqual([1, 5]);
    expect(el.tracePreview).toBe(null);
    expect(el.dirty).toBe(true);
    expect(el.undoStack).toHaveLength(1);
    expect(el.message).toContain("已把 2 个识别出的房间放到当前楼层");
  });

  it("放弃：清掉预览，不动文档", async () => {
    const el = await mount();
    el.image = { ...IMAGE };
    el.tracePreview = [roomAt(40, 40)];
    el.discardTrace();
    await settle(el);

    expect(el.tracePreview).toBe(null);
    expect(el.doc.floors[0].rooms).toHaveLength(0);
    expect(el.dirty).toBe(false);
    expect(el.renderRoot.querySelector("svg .fp-trace-preview")).toBe(null);
  });

  it("识别成功：结果叠在画布上等确认，此时文档还没变", async () => {
    vi.mocked(autotraceFloorplan).mockReturnValue(traced([roomAt(40, 40), roomAt(40, 200)]));
    const el = await mount();
    el.image = { ...IMAGE };
    await openBase(el);
    await el.runAutotrace();
    await settle(el);

    expect(el.traceBusy).toBe(false);
    expect(el.tracePreview).toHaveLength(2);
    expect(el.traceNotice).toContain("找到 2 个封闭区域");
    expect(el.doc.floors[0].rooms).toHaveLength(0);
    expect(el.dirty).toBe(false);
    expect((side(el, "[data-trace-accept]") as HTMLButtonElement).textContent.trim()).toBe("采用这 2 个房间");
  });

  it("识别不出：给出原因，不画候选，也不动文档", async () => {
    vi.mocked(autotraceFloorplan).mockReturnValue(traced([], "只围出 0 个封闭区域（阈值 102）：门洞太大或墙线太浅，无法确认房间"));
    const el = await mount();
    el.image = { ...IMAGE };
    await openBase(el);
    await el.runAutotrace();
    await settle(el);

    expect(el.tracePreview).toBe(null);
    expect(el.traceNotice).toContain("门洞太大或墙线太浅");
    expect(side(el, "[data-trace-notice]")?.textContent).toContain("门洞太大或墙线太浅");
    expect(el.renderRoot.querySelector("svg .fp-trace-preview")).toBe(null);
    expect(el.dirty).toBe(false);
  });

  it("没有底图时点了也不跑", async () => {
    const el = await mount();
    await el.runAutotrace();
    expect(autotraceFloorplan).not.toHaveBeenCalled();
  });
});
