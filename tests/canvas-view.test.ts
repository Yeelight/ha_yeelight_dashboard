import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CANVAS_VIEW_TAG } from "../src/features/dashboard/views/canvas-view";
import { takeHandover } from "../src/shared/view-handover";
import { hass } from "./fixtures";
import "../src/register";

describe("canvas view", () => {
  // 视图交接记录是模块级的：不清掉的话，下一个用例新建的视图会接上一个用例「工作台开着」的状态
  beforeEach(() => {
    let more = takeHandover(HANDOVER_KEY) !== null;
    while (more) more = takeHandover(HANDOVER_KEY) !== null;
  });

  afterEach(() => {
    document.body.replaceChildren();
  });

  it("lays out Home Assistant-created card elements from view_layout", async () => {
    const view = document.createElement(CANVAS_VIEW_TAG) as HTMLElement & {
      setConfig: (config: Record<string, unknown>) => void;
      cards: HTMLElement[];
      updateComplete: Promise<boolean>;
      shadowRoot: ShadowRoot;
    };
    const card = document.createElement("div");
    card.textContent = "Existing HA card";
    view.setConfig({
      title: "Overview",
      path: "overview",
      cards: [{ type: "tile", view_layout: { key: "entity.light.ceiling", x: 2, y: 3, w: 4, h: 2 } }]
    });
    view.cards = [card];
    document.body.append(view);

    await view.updateComplete;

    const slot = view.shadowRoot.querySelector<HTMLElement>(".slot")!;
    expect(slot.textContent).toContain("Existing HA card");
    expect(slot.style.gridColumn).toBe("3 / span 4");
    expect(slot.style.gridRow).toBe("4 / span 2");
  });

  it("does not treat normal card clicks as layout selection outside edit mode", async () => {
    const view = document.createElement(CANVAS_VIEW_TAG) as HTMLElement & {
      setConfig: (config: Record<string, unknown>) => void;
      cards: HTMLElement[];
      updateComplete: Promise<boolean>;
      shadowRoot: ShadowRoot;
    };
    const nativeCard = document.createElement("button");
    nativeCard.textContent = "Native tile";
    let clicked = false;
    nativeCard.addEventListener("click", () => {
      clicked = true;
    });
    view.setConfig({
      title: "Overview",
      path: "overview",
      cards: [{ type: "tile", view_layout: { key: "entity.light.ceiling", x: 0, y: 0, w: 4, h: 2 } }]
    });
    view.cards = [nativeCard];
    document.body.append(view);
    await view.updateComplete;

    nativeCard.click();
    await view.updateComplete;

    expect(clicked).toBe(true);
    expect(view.shadowRoot.querySelector(".slot.active")).toBeNull();
  });

  it("keeps the layout studio for administrators only", async () => {
    const admin = mountCanvasView(hass({}), { editMode: false });
    await admin.updateComplete;
    expect(admin.shadowRoot.querySelector(".studio")).toBeNull();
    expect(admin.shadowRoot.querySelector("[data-studio-open]")?.textContent).toContain("调整布局");

    // HA 自己的编辑模式也只是把工作台直接打开，普通用户照样进不去
    const member = mountCanvasView({ ...hass({}), user: { id: "u1", is_admin: false, is_owner: false } }, { editMode: true });
    await member.updateComplete;
    expect(member.shadowRoot.querySelector(".studio")).toBeNull();
    expect(member.shadowRoot.querySelector("[data-studio-open]")).toBeNull();
  });

  it("saves only the cards that differ from the default layout and keeps other views", async () => {
    const { view, saved } = mountSavingCanvasView({
      strategy: { schema_version: 4, profile: "panel", layout_overrides: { lighting: { "lighting.card": { x: 1 } } } }
    });
    await openStudio(view);

    // 灯卡默认在左下 (0,5)，改成 x=3；主视觉没动
    const select = view.shadowRoot.querySelector<HTMLSelectElement>("select")!;
    select.value = "overview.lights";
    select.dispatchEvent(new Event("change"));
    await view.updateComplete;
    const xInput = [...view.shadowRoot.querySelectorAll("label")].find((label) => label.textContent?.trim().startsWith("左"))?.querySelector("input");
    if (!xInput) throw new Error("x input not found");
    xInput.value = "3";
    xInput.dispatchEvent(new Event("change"));
    await settle(() => saved.length > 0);

    expect(saved).toHaveLength(1);
    expect(saved[0].strategy).toMatchObject({
      schema_version: 4,
      profile: "panel",
      layout_overrides: {
        lighting: { "lighting.card": { x: 1 } },
        overview: { "overview.lights": { x: 3, y: 5, w: 6, h: 5 } }
      }
    });
    await view.updateComplete;
    expect(view.shadowRoot.querySelector(".studio-help")?.textContent).toContain("已保存到仪表盘");
  });

  it("restores the default layout after a second click and drops the view override", async () => {
    // 主视觉被存过的覆盖顶到了第 2 行，灯卡跟着往下让
    const { view, saved } = mountSavingCanvasView(
      { strategy: { schema_version: 4, profile: "panel", layout_overrides: { overview: { "overview.hero": { y: 2 } } } } },
      [
        { ...CARDS[0], view_layout: { key: "overview.hero", x: 0, y: 2, w: 12, h: 5 } },
        { ...CARDS[1], view_layout: { key: "overview.lights", x: 0, y: 7, w: 6, h: 5 } }
      ]
    );
    await openStudio(view);

    const reset = () => view.shadowRoot.querySelector<HTMLButtonElement>("[data-studio-reset]")!.click();
    reset();
    await view.updateComplete;
    expect(saved).toHaveLength(0);
    expect(view.shadowRoot.querySelector("[data-studio-reset]")?.classList.contains("is-armed")).toBe(true);

    reset();
    await settle(() => saved.length > 0);
    // 两张卡都回到默认摆位：没有任何一张与默认不同，这个视图的覆盖整个删掉
    expect((saved[0].strategy as { layout_overrides: unknown }).layout_overrides).toEqual({});
    await view.updateComplete;
    const slots = [...view.shadowRoot.querySelectorAll<HTMLElement>(".slot:not(.floating)")];
    expect(slots.map((slot) => slot.style.gridRow)).toEqual(["1 / span 5", "6 / span 5"]);
  });

  it("stays in the studio and shows the reason when saving fails", async () => {
    const { view } = mountSavingCanvasView({ strategy: { schema_version: 4, profile: "panel" } });
    (view as unknown as { hass: { callWS: (message: Record<string, unknown>) => Promise<unknown> } }).hass.callWS = async (message) => {
      if (message.type === "lovelace/config/save") throw { code: "error", error: { message: "no permission" } };
      return { strategy: { schema_version: 4, profile: "panel" } };
    };
    await openStudio(view);
    const select = view.shadowRoot.querySelector<HTMLSelectElement>("select")!;
    select.value = "overview.lights";
    select.dispatchEvent(new Event("change"));
    await view.updateComplete;
    const xInput = [...view.shadowRoot.querySelectorAll("label")].find((label) => label.textContent?.trim().startsWith("左"))?.querySelector("input");
    if (!xInput) throw new Error("x input not found");
    xInput.value = "1";
    xInput.dispatchEvent(new Event("change"));
    await settle(() => (view.shadowRoot.querySelector(".studio-help")?.textContent ?? "").includes("no permission"));
    expect(view.shadowRoot.querySelector(".studio-help")?.textContent).toContain("保存失败");

    // 改动没存下来：「完成」不能把它悄悄丢掉
    view.shadowRoot.querySelector<HTMLButtonElement>("[data-studio-done]")!.click();
    await settle(() => (view.shadowRoot.querySelector(".studio-help")?.textContent ?? "").includes("no permission"));
    expect(view.shadowRoot.querySelector(".studio")).toBeTruthy();
  });

  it("hands the open studio over to the rebuilt view", async () => {
    const ha = hass({});
    const first = mountCanvasView(ha, { editMode: false }, "overview");
    await openStudio(first);
    const select = first.shadowRoot.querySelector<HTMLSelectElement>("select")!;
    select.value = "overview.lights";
    select.dispatchEvent(new Event("change"));
    await first.updateComplete;
    first.remove();

    // 存盘后 HA 会丢掉旧视图、按同一份配置再建一个
    const second = mountCanvasView(ha, { editMode: false }, "overview");
    await second.updateComplete;
    expect(second.shadowRoot.querySelector(".studio")).toBeTruthy();
    expect(second.shadowRoot.querySelector<HTMLSelectElement>("select")?.value).toBe("overview.lights");

    // 只交给同一个视图：别的视图有自己的记录，不会跟着打开工作台
    const other = mountCanvasView(ha, { editMode: false }, "lighting");
    await other.updateComplete;
    expect(other.shadowRoot.querySelector(".studio")).toBeNull();
  });

  it("names cards in the studio and keeps the toolbar out of the card", async () => {
    const view = mountCanvasView(hass({}), { editMode: true }, "overview", [
      ...CARDS,
      { type: "tile", title: "走廊灯", view_layout: { key: "overview.tile", x: 6, y: 5, w: 6, h: 2 } }
    ]);
    await view.updateComplete;
    const keys = [...view.shadowRoot.querySelectorAll(".slot-key")].map((node) => node.textContent?.trim());
    expect(keys).toEqual(["家庭主视觉", "灯光总览", "走廊灯"]);
    // 布局键仍然查得到：悬停提示和下拉里都带着
    expect(view.shadowRoot.querySelector('.slot-key[title="overview.hero"]')).toBeTruthy();
    const options = [...view.shadowRoot.querySelectorAll("option")].map((option) => option.textContent?.trim());
    expect(options).toEqual(["家庭主视觉 · overview.hero", "灯光总览 · overview.lights", "走廊灯 · overview.tile"]);
    // 工具条排在卡片前面，卡片自己的头部不被拖动柄盖住
    for (const slot of view.shadowRoot.querySelectorAll(".slot.editing")) {
      expect(slot.firstElementChild?.classList.contains("slot-toolbar")).toBe(true);
    }
  });

  it("shows the saved feedback in the rebuilt view when the save response arrives late", async () => {
    const ha = hass({});
    const first = mountCanvasView(ha, { editMode: false }, "overview");
    await openStudio(first);
    // 旧视图还在等存盘应答，HA 已经按新配置重画了
    (first as unknown as { studioSaving: boolean }).studioSaving = true;
    first.requestUpdate();
    first.remove();

    const second = mountCanvasView(ha, { editMode: false }, "overview");
    await second.updateComplete;
    expect(second.shadowRoot.querySelector(".studio")).toBeTruthy();
    expect(second.shadowRoot.querySelector(".studio-help")?.textContent).toContain("已保存到仪表盘");
  });

  it("uses Home Assistant locale in the layout studio", async () => {
    const view = mountCanvasView({ ...hass({}), locale: { language: "en" } }, { editMode: true });
    await view.updateComplete;
    expect(view.shadowRoot.textContent).toContain("Layout Studio");
    expect(view.shadowRoot.textContent).toContain("Drag or resize a card");
    expect(view.shadowRoot.textContent).toContain("Restore default layout");
    expect(view.shadowRoot.querySelector(".drag-handle")?.getAttribute("aria-label")).toBe("Move card");
    expect(view.shadowRoot.querySelector(".resize-handle")?.getAttribute("aria-label")).toBe("Resize card");
  });

  it("supports pointer drag and resize in layout studio", async () => {
    const saved: Array<Record<string, unknown>> = [];
    const view = document.createElement(CANVAS_VIEW_TAG) as HTMLElement & {
      setConfig: (config: Record<string, unknown>) => void;
      cards: HTMLElement[];
      hass: unknown;
      lovelace: unknown;
      updateComplete: Promise<boolean>;
      shadowRoot: ShadowRoot;
    };
    view.setConfig({
      title: "Overview",
      path: "overview",
      style: {
        "--yeelight-canvas-columns": "12",
        "--yeelight-canvas-row-height": "72px",
        "--yeelight-canvas-gap": "12px"
      },
      cards: [{ type: "tile", view_layout: { key: "overview.light", x: 0, y: 0, w: 6, h: 2 } }]
    });
    view.cards = [document.createElement("div")];
    view.hass = {
      ...hass({}),
      callWS: async (message: Record<string, unknown>) => {
        if (message.type === "lovelace/config/save") saved.push(message.config as Record<string, unknown>);
        return { strategy: {} };
      }
    };
    view.lovelace = { editMode: true };
    document.body.append(view);
    await view.updateComplete;

    const canvas = view.shadowRoot.querySelector<HTMLElement>(".canvas")!;
    Object.defineProperty(canvas, "getBoundingClientRect", {
      value: () => ({ width: 1008, height: 400, x: 0, y: 0, top: 0, left: 0, right: 1008, bottom: 400, toJSON: () => ({}) })
    });

    const dragEvent = onceLayoutChange(view);
    view.shadowRoot.querySelector<HTMLElement>(".drag-handle")!.dispatchEvent(pointer("pointerdown", 1, 4, 4));
    window.dispatchEvent(pointer("pointermove", 1, 172, 88));
    window.dispatchEvent(pointer("pointerup", 1, 172, 88));
    expect((await dragEvent).detail.override).toMatchObject({ x: 2, y: 1, w: 6, h: 2 });

    const resizeEvent = onceLayoutChange(view);
    view.shadowRoot.querySelector<HTMLElement>(".resize-handle")!.dispatchEvent(pointer("pointerdown", 2, 172, 88));
    window.dispatchEvent(pointer("pointermove", 2, 256, 172));
    window.dispatchEvent(pointer("pointerup", 2, 256, 172));
    expect((await resizeEvent).detail.override).toMatchObject({ x: 2, y: 1, w: 7, h: 3 });
    // 松手才存盘：一次拖动只对应一次保存
    await settle(() => saved.length >= 2);
    expect(saved).toHaveLength(2);
  });
});

const HANDOVER_KEY = "yeelight#canvas:overview";

const CARDS = [
  {
    type: "custom:yeelight-dashboard-hero-card",
    grid_options: { columns: 12, rows: 5 },
    view_layout: { key: "overview.hero", x: 0, y: 0, w: 12, h: 5 }
  },
  {
    type: "custom:yeelight-dashboard-light-card",
    grid_options: { columns: 6, rows: 5 },
    view_layout: { key: "overview.lights", x: 0, y: 5, w: 6, h: 5 }
  }
];

type CanvasView = HTMLElement & {
  setConfig: (config: Record<string, unknown>) => void;
  cards: HTMLElement[];
  hass: unknown;
  lovelace: unknown;
  updateComplete: Promise<boolean>;
  requestUpdate: () => void;
  shadowRoot: ShadowRoot;
};

function mountCanvasView(ha: unknown, lovelace: unknown, path = "overview", cards: Record<string, unknown>[] = CARDS): CanvasView {
  const view = document.createElement(CANVAS_VIEW_TAG) as CanvasView;
  view.setConfig({ title: "Overview", path, cards });
  view.cards = cards.map(() => document.createElement("div"));
  view.hass = ha;
  view.lovelace = lovelace;
  document.body.append(view);
  return view;
}

/** 带存盘桩的画布：`lovelace/config` 回 strategy，`lovelace/config/save` 记下写了什么。 */
function mountSavingCanvasView(options: { strategy: Record<string, unknown> }, cards?: Record<string, unknown>[]) {
  const saved: Array<Record<string, unknown>> = [];
  const ha = hass({}) as unknown as { callWS: (message: Record<string, unknown>) => Promise<unknown> };
  ha.callWS = async (message) => {
    if (message.type === "lovelace/config/save") {
      saved.push(message.config as Record<string, unknown>);
      return null;
    }
    return { strategy: options.strategy };
  };
  const view = mountCanvasView(ha, { editMode: false }, "overview", cards);
  return { view, saved };
}

async function openStudio(view: CanvasView): Promise<void> {
  await view.updateComplete;
  view.shadowRoot.querySelector<HTMLButtonElement>("[data-studio-open]")!.click();
  await view.updateComplete;
}

async function settle(done: () => boolean): Promise<void> {
  for (let i = 0; i < 50 && !done(); i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  expect(done()).toBe(true);
}

function onceLayoutChange(element: HTMLElement): Promise<CustomEvent> {
  return new Promise<CustomEvent>((resolve) =>
    element.addEventListener("yeelight-layout-overrides-changed", (event) => resolve(event as CustomEvent), { once: true })
  );
}

function pointer(type: string, pointerId: number, clientX: number, clientY: number): PointerEvent {
  return new PointerEvent(type, { bubbles: true, composed: true, button: 0, pointerId, clientX, clientY });
}
