/**
 * 户型编辑器面板（LucoreFloorplanEditor）在真实 DOM 里的交互回归。
 *
 * 这些用例都对应亲测里踩到过的缺陷：缺陷都在「事件怎么从画布物件走到面板」这一层，
 * 纯函数测试覆盖不到，所以把面板挂进 happy-dom，用合成的指针 / 键盘 / contextmenu 事件走一遍。
 */
import { afterEach, describe, expect, it } from "vitest";

import { LucoreFloorplanEditor } from "../src/features/floorplan/editor/panel";
import {
  addDoor,
  addFixtureFurniture,
  addFloor,
  addWindow,
  closeRoom,
  emptyDocument
} from "../src/features/floorplan/editor/drawing";

/** 测试里要直接读写面板的私有状态与方法，统一按宽松句柄用。 */
type Panel = Record<string, any>;

const CANVAS = { w: 900, h: 675 };
const CANVAS_RECT = { x: 0, y: 0, left: 0, top: 0, right: CANVAS.w, bottom: CANVAS.h, width: CANVAS.w, height: CANVAS.h, toJSON: () => ({}) } as DOMRect;
const PointerCtor = (globalThis as Record<string, unknown>).PointerEvent as typeof PointerEvent | undefined;

/**
 * 客厅 [0,0]-[5,4]、卧室 [6,0]-[9,4]（上墙与客厅共线）、书房 [0,6]-[4,9]；
 * 门 d1 在客厅上墙中点、窗 w1 在卧室上墙中点、一件沙发在客厅里。
 */
function fixtureDoc() {
  const base = addFloor(emptyDocument(), { id: "f1", level: 1 })[0];
  const [a] = closeRoom(base, "f1", [[0, 0], [5, 0], [5, 4], [0, 4]], "客厅");
  const [b] = closeRoom(a, "f1", [[6, 0], [9, 0], [9, 4], [6, 4]], "卧室");
  const [c] = closeRoom(b, "f1", [[0, 6], [4, 6], [4, 9], [0, 9]], "书房");
  return addFixtureFurniture(addWindow(addDoor(c, "f1", [2.5, 0]), "f1", [7.5, 0]), "f1", "sofa", [1.5, 2]);
}

async function mount(): Promise<Panel> {
  const el = new LucoreFloorplanEditor() as unknown as Panel;
  document.body.append(el as unknown as Node);
  await el.updateComplete;
  el.doc = fixtureDoc();
  el.activeFloorId = "f1";
  await el.updateComplete;
  // happy-dom 量不出布局：把画布钉成固定尺寸，面板据此算适配视口（真实页面里由 ResizeObserver 做）
  const svg = el.renderRoot.querySelector("svg.floorplan-canvas") as SVGSVGElement;
  svg.getBoundingClientRect = () => CANVAS_RECT;
  el.measureCanvas(svg);
  await el.updateComplete;
  expect(el.view).not.toBeNull();
  return el;
}

/** 米坐标 → 屏幕坐标（按面板当前视口与画布尺寸换算，与 pointerToMeter 的逆变换一致）。 */
function client(el: Panel, at: [number, number]): { clientX: number; clientY: number } {
  const view = el.view;
  const ppm = CANVAS.w / view.w;
  return { clientX: (at[0] - view.x) * ppm, clientY: (at[1] - view.y) * ppm };
}

function firePointer(
  el: Panel,
  type: "pointerdown" | "pointermove" | "pointerup",
  at: [number, number],
  target?: Element,
  init: { shiftKey?: boolean; button?: number } = {}
): void {
  const svg = el.renderRoot.querySelector("svg.floorplan-canvas") as SVGSVGElement;
  const element = target ?? svg;
  const initDict: MouseEventInit = { bubbles: true, composed: true, cancelable: true, ...client(el, at), ...init };
  if (PointerCtor) {
    element.dispatchEvent(new PointerCtor(type, { ...initDict, pointerId: 1, isPrimary: true }));
    return;
  }
  element.dispatchEvent(new MouseEvent(type, initDict));
}

function click(el: Panel, target: Element, shiftKey = false): void {
  target.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, cancelable: true, shiftKey }));
}

/** 一次完整的「按下 + 抬起 + click」。 */
function tap(el: Panel, at: [number, number], target?: Element, shiftKey = false): void {
  firePointer(el, "pointerdown", at, target, { shiftKey });
  firePointer(el, "pointerup", at, target, { shiftKey });
  if (target) click(el, target, shiftKey);
}

function key(el: Panel, keyName: string, target?: EventTarget): void {
  (target ?? document.body).dispatchEvent(
    new KeyboardEvent("keydown", { key: keyName, bubbles: true, composed: true, cancelable: true })
  );
}

function poly(el: Panel, roomId: string): Element {
  return el.renderRoot.querySelector(`polygon.room-poly[data-room-id="${roomId}"]`);
}

function menuLabels(el: Panel): string[] {
  return el.contextMenu.sections.flatMap((section: { items: Array<{ label: string }> }) => section.items.map((item) => item.label));
}

/** happy-dom 没有坐标矩阵：按「画布 900px 宽 = 视口宽」造一个，client() 才能和 pointerToMeter 对得上。 */
function stubSvgGeometry(el: Panel): void {
  const svg = el.renderRoot.querySelector("svg.floorplan-canvas") as SVGSVGElement;
  svg.createSVGPoint = (() => {
    const point = {
      x: 0,
      y: 0,
      matrixTransform(matrix: { a: number; b: number; c: number; d: number; e: number; f: number }) {
        return { x: point.x * matrix.a + point.y * matrix.c + matrix.e, y: point.x * matrix.b + point.y * matrix.d + matrix.f };
      }
    };
    return point;
  }) as unknown as typeof svg.createSVGPoint;
  svg.getScreenCTM = () =>
    ({
      inverse: () => {
        const view = el.view;
        const ppm = CANVAS.w / view.w;
        return { a: 1 / ppm, b: 0, c: 0, d: 1 / ppm, e: view.x, f: view.y };
      }
    }) as unknown as DOMMatrix;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("LucoreFloorplanEditor 画布交互", () => {
  describe("逐点画房间", () => {
    it("点回起点就闭合房间", async () => {
      const el = await mount();
      stubSvgGeometry(el);
      el.pickTool("room");
      const before = el.doc.floors[0].rooms.length;
      for (const at of [[1, 1], [4, 1], [4, 3]] as Array<[number, number]>) {
        firePointer(el, "pointerdown", at);
        firePointer(el, "pointerup", at);
      }
      expect(el.drawingPoints).toHaveLength(3);
      // 离起点不到 10px（75px/m 下 ≈0.13m）的那一下 = 闭合
      firePointer(el, "pointerdown", [1.06, 1.06]);
      expect(el.doc.floors[0].rooms.length).toBe(before + 1);
      expect(el.drawingPoints).toEqual([]);
      expect(el.selection).toMatchObject({ kind: "room" });
      // 回归：以前这一下只是追加一个与首点重合的点，房间并不闭合
      expect(el.doc.floors[0].rooms.at(-1).points.at(-1)).not.toEqual([1.06, 1.06]);
    });

    it("不足 3 个点时点回起点照常追加，不闭合", async () => {
      const el = await mount();
      stubSvgGeometry(el);
      el.pickTool("room");
      const before = el.doc.floors[0].rooms.length;
      firePointer(el, "pointerdown", [1, 1]);
      firePointer(el, "pointerup", [1, 1]);
      firePointer(el, "pointerdown", [4, 1]);
      firePointer(el, "pointerup", [4, 1]);
      firePointer(el, "pointerdown", [1.06, 1.06]);
      expect(el.drawingPoints).toHaveLength(3);
      expect(el.doc.floors[0].rooms.length).toBe(before);
    });

    it("只有 2 个点时按 Enter 给出提示，而不是毫无反应", async () => {
      const el = await mount();
      stubSvgGeometry(el);
      el.pickTool("room");
      for (const at of [[1, 1], [4, 1]] as Array<[number, number]>) {
        firePointer(el, "pointerdown", at);
        firePointer(el, "pointerup", at);
      }
      key(el, "Enter");
      expect(el.message).toBe("至少 3 个点（当前 2）。");
      expect(el.drawingPoints).toHaveLength(2);
    });
  });

  describe("非「选择」工具下已有物件不吞画布点击", () => {
    it("画房间时点在家具上照样落角点，不会把家具选中", async () => {
      const el = await mount();
      stubSvgGeometry(el);
      el.pickTool("room");
      const sofa = el.renderRoot.querySelector('g.fixture[data-kind="furniture"]') as Element;
      const at = el.doc.floors[0].furniture[0].at;
      tap(el, at, sofa);
      expect(el.drawingPoints).toHaveLength(1);
      expect(el.selection).toBeNull();
    });

    it("放门时点在已有窗的位置照样落下新门", async () => {
      const el = await mount();
      stubSvgGeometry(el);
      el.pickTool("door");
      const before = el.doc.floors[0].doors.length;
      const win = el.renderRoot.querySelector('g.fixture[data-kind="window"]') as Element;
      tap(el, [7.5, 0], win);
      expect(el.doc.floors[0].doors.length).toBe(before + 1);
      expect(el.selection).toMatchObject({ kind: "door" });
    });
  });

  describe("已有门窗的拖动", () => {
    it("沿墙拖动后文档标记为未保存", async () => {
      const el = await mount();
      stubSvgGeometry(el);
      el.dirty = false;
      const door = el.renderRoot.querySelector('g.fixture[data-kind="door"]') as Element;
      firePointer(el, "pointerdown", [2.5, 0], door);
      firePointer(el, "pointermove", [3.2, 0.02], door);
      firePointer(el, "pointerup", [3.2, 0.02], door);
      expect(el.doc.floors[0].doors[0].at[0]).toBeCloseTo(3.2, 5);
      expect(el.dirty).toBe(true);
    });

    it("只点一下不拖，不留空的撤销步", async () => {
      const el = await mount();
      stubSvgGeometry(el);
      el.undoStack = [];
      el.canUndo = false;
      const door = el.renderRoot.querySelector('g.fixture[data-kind="door"]') as Element;
      tap(el, [2.5, 0], door);
      expect(el.undoStack).toHaveLength(0);
      expect(el.canUndo).toBe(false);
      expect(el.selection).toMatchObject({ kind: "door" });
    });

    it("顺着墙的方向拖过墙端不会跳到共线的另一面墙上", async () => {
      const el = await mount();
      stubSvgGeometry(el);
      const door = el.renderRoot.querySelector('g.fixture[data-kind="door"]') as Element;
      // 客厅与卧室的上墙共线（y=0，中间隔着 1m）：鼠标停在两间房之间的墙线延长线上，
      // 离哪面墙的墙端都超过半个门宽。以前只看「到这条延长线的垂直距离」，门会被吸走。
      firePointer(el, "pointerdown", [2.5, 0], door);
      firePointer(el, "pointermove", [5.5, 0.05], door);
      firePointer(el, "pointerup", [5.5, 0.05], door);
      expect(el.doc.floors[0].doors[0].at).toEqual([2.5, 0]);
      // 真的挪到卧室那面墙上才跟过去
      firePointer(el, "pointerdown", [2.5, 0], door);
      firePointer(el, "pointermove", [7.5, 0.02], door);
      firePointer(el, "pointerup", [7.5, 0.02], door);
      expect(el.doc.floors[0].doors[0].at[0]).toBeCloseTo(7.5, 5);
    });
  });

  describe("Shift + 点多选房间", () => {
    it("第一间点选后，Shift + 点第二、第三间依次加入多选", async () => {
      const el = await mount();
      stubSvgGeometry(el);
      el.pickTool("select");
      const [first, second, third] = el.doc.floors[0].rooms.map((room: { id: string }) => room.id);
      tap(el, [2, 2], poly(el, first));
      expect(el.selection).toMatchObject({ kind: "room", id: first });
      expect(el.multiSelection).toEqual([]);
      tap(el, [7, 2], poly(el, second), true);
      expect(el.multiSelection.map((item: { id: string }) => item.id)).toEqual([first, second]);
      tap(el, [2, 7], poly(el, third), true);
      expect(el.multiSelection.map((item: { id: string }) => item.id)).toEqual([first, second, third]);
      // 回归：以前按下时先把选择重置成单选，多选永远加不起来，只剩一句提示
      expect(el.selection).toMatchObject({ kind: "room", id: first });
    });
  });

  describe("右键菜单", () => {
    it("选中着房间时右键空白处弹的是画布菜单，选中原样保留", async () => {
      const el = await mount();
      stubSvgGeometry(el);
      el.pickTool("select");
      const first = el.doc.floors[0].rooms[0].id;
      tap(el, [2, 2], poly(el, first));
      expect(el.selection).toMatchObject({ kind: "room", id: first });
      const svg = el.renderRoot.querySelector("svg.floorplan-canvas") as SVGSVGElement;
      svg.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, composed: true, cancelable: true, ...client(el, [12, 8]) }));
      const labels = menuLabels(el);
      expect(labels).toContain("适配视图");
      expect(labels).not.toContain("删除房间");
      expect(labels.indexOf("取消选择")).toBeGreaterThan(-1);
      const clear = el.contextMenu.sections.flatMap((section: { items: Array<{ label: string; disabled?: boolean }> }) => section.items).find((item: { label: string }) => item.label === "取消选择");
      expect(clear.disabled).toBe(false);
      // 回归：以前沿用上一轮选中，只要选着东西就永远弹不出画布菜单
      expect(el.selection).toMatchObject({ kind: "room", id: first });
    });

    it("右键点在另一间房上，这间房成为选中并弹出房间菜单", async () => {
      const el = await mount();
      stubSvgGeometry(el);
      el.pickTool("select");
      const rooms = el.doc.floors[0].rooms.map((room: { id: string }) => room.id);
      tap(el, [2, 2], poly(el, rooms[0]));
      poly(el, rooms[1]).dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, composed: true, cancelable: true, ...client(el, [7, 2]) })
      );
      expect(el.selection).toMatchObject({ kind: "room", id: rooms[1] });
      expect(menuLabels(el)).toContain("删除房间");
      expect(el.contextMenu.target).toMatchObject({ kind: "room", id: rooms[1] });
    });
  });

  describe("键盘与滚轮", () => {
    it("字母快捷键切工具后不再往页面传（HA 把 d 留给了全局搜索栏），输入框里的按键照常放行", async () => {
      const el = await mount();
      const seen: string[] = [];
      const spy = (event: KeyboardEvent) => seen.push(event.key);
      // 模拟 HA 在 document 上的全局快捷键监听
      document.addEventListener("keydown", spy);
      try {
        key(el, "d");
        expect(el.tool).toBe("door");
        key(el, "e");
        expect(seen).toEqual(["e"]);
        el.pickTool("select");
        const first = el.doc.floors[0].rooms[0].id;
        el.selection = { kind: "room", floorId: "f1", id: first };
        await el.updateComplete;
        const input = el.renderRoot.querySelector(".side input.room-name") as HTMLInputElement;
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "d", bubbles: true, composed: true, cancelable: true }));
        expect(el.tool).toBe("select");
        expect(seen).toEqual(["e", "d"]);
      } finally {
        document.removeEventListener("keydown", spy);
      }
    });

    it("Shift + 滚轮横向平移：滚 240px 画布就挪 240px", async () => {
      const el = await mount();
      stubSvgGeometry(el);
      const view0 = el.view;
      const ppm = CANVAS.w / view0.w;
      const svg = el.renderRoot.querySelector("svg.floorplan-canvas") as SVGSVGElement;
      const wheel = new WheelEvent("wheel", { bubbles: true, composed: true, cancelable: true, deltaY: 240, clientX: 100, clientY: 100 });
      // happy-dom 的 WheelEvent 不认 shiftKey 初始化项，手工补上
      Object.defineProperty(wheel, "shiftKey", { value: true });
      svg.dispatchEvent(wheel);
      expect(el.view.w).toBe(view0.w);
      expect(el.view.y).toBe(view0.y);
      // 回归：以前先乘了一次 view.w / 画布宽，panBy 里又换算一遍，240px 只挪了 0.06m
      expect(el.view.x).toBeCloseTo(view0.x - 240 / ppm, 6);
    });
  });

  describe("Esc 与浮层", () => {
    it("侧栏面板开着时，焦点在面板输入框里按 Esc 也能收起", async () => {
      const el = await mount();
      el.sheet = "labels";
      await el.updateComplete;
      const input = el.renderRoot.querySelector(".side .sheet input") as HTMLInputElement | null;
      expect(input).toBeTruthy();
      key(el, "Escape", input!);
      expect(el.sheet).toBeNull();
    });

    it("菜单与面板同时开着时，Esc 只关菜单", async () => {
      const el = await mount();
      el.sheet = "labels";
      el.contextMenu = { x: 10, y: 10, target: null, sections: [] };
      await el.updateComplete;
      key(el, "Escape", document.body);
      expect(el.contextMenu).toBeNull();
      expect(el.sheet).toBe("labels");
    });
  });
});
