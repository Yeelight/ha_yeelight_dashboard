import { describe, expect, it } from "vitest";

import { CONFIG_SCHEMA_VERSION, normalizeConfig } from "../src/features/dashboard/config";
import { buildFloorplanGeometryCard } from "../src/features/floorplan/components/geometry-card";
import { WIDGET_LAYER_TAG } from "../src/features/floorplan/components/placed-widget-layer";
import {
  defaultFloorplanWidgets,
  nextWidgetId,
  normalizeFloorplanWidgets,
  widgetTitleKey
} from "../src/domain/floorplan/widgets-model";
import {
  clampToViewport,
  dropAnchor,
  nearestDock,
  resolveWidgetCollisions,
  stackInDock
} from "../src/domain/floorplan/widgets-placement";

const viewport = { w: 1200, h: 700 };

describe("floorplan widget board model", () => {
  it("ships three built-in widgets docked to three different corners", () => {
    const widgets = defaultFloorplanWidgets();
    expect(widgets.map((widget) => [widget.type, widget.anchor.kind, widget.anchor.kind === "dock" ? widget.anchor.dock : ""])).toEqual([
      ["weather", "dock", "top-right"],
      ["scenes", "dock", "bottom-left"],
      ["lights", "dock", "bottom-right"]
    ]);
    expect(widgets.every((widget) => widget.views.length === 2)).toBe(true);
  });

  it("treats a missing list as not configured and an empty list as an empty board", () => {
    expect(normalizeFloorplanWidgets(undefined)).toBeUndefined();
    expect(normalizeFloorplanWidgets("weather")).toBeUndefined();
    expect(normalizeFloorplanWidgets([])).toEqual([]);
  });

  it("drops invalid entries, repairs defaults, keeps only known view modes, dedups ids and caps the count", () => {
    const raw = [
      { id: "a", type: "camera", size: "huge", views: ["2d", "hologram"], anchor: { kind: "screen", x: 0.5, y: 0.5 } },
      { id: "a", type: "nope" },
      null,
      { type: "card", card: { type: "tile", entity: "light.bed" } },
      ...Array.from({ length: 20 }, (_, index) => ({
        id: `w${index}`,
        type: "energy",
        anchor: { kind: "screen", x: 0.1, y: 0.2 }
      }))
    ];
    const widgets = normalizeFloorplanWidgets(raw);
    expect(widgets).toHaveLength(12);
    expect(widgets?.[0]).toMatchObject({ id: "a", type: "camera", size: "m", views: ["2d"] });
    expect(widgets?.[1]).toMatchObject({ id: "card-1", type: "card", card: { type: "tile", entity: "light.bed" } });
    expect(new Set(widgets?.map((widget) => widget.id)).size).toBe(12);
    expect(widgets?.slice(2).map((widget) => widget.id)).toEqual(["w0", "w1", "w2", "w3", "w4", "w5", "w6", "w7", "w8", "w9"]);
    // 两次归一化得到同一个补出来的 id（不随加载变化）
    expect(normalizeFloorplanWidgets([{ type: "card", card: { type: "markdown" } }])?.[0].id).toBe(
      normalizeFloorplanWidgets([{ type: "card", card: { type: "markdown" } }])?.[0].id
    );
  });

  it("keeps a widget pinned to a plan point and sends an incomplete pin back to a corner", () => {
    const [pinned, broken] = normalizeFloorplanWidgets([
      { id: "cam", type: "camera", anchor: { kind: "plan", floor_id: "f1", x: 4.25, y: 6.5 } },
      { id: "bad", type: "camera", anchor: { kind: "plan", x: 1, y: 2 } }
    ]) ?? [];
    expect(pinned.anchor).toEqual({ kind: "plan", floor_id: "f1", x: 4.25, y: 6.5 });
    expect(broken.anchor).toEqual({ kind: "dock", dock: "top-left", order: 0 });
  });

  it("names new widgets by type and skips taken numbers", () => {
    expect(nextWidgetId("card", [{ ...defaultFloorplanWidgets()[0], id: "card", type: "card" }])).toBe("card-2");
    expect(widgetTitleKey("weather")).toBe("floorplan.widget_weather");
    expect(widgetTitleKey("card")).toBeNull();
  });

  it("flows through the dashboard config and the floorplan card config", () => {
    expect(normalizeConfig().schema_version).toBe(CONFIG_SCHEMA_VERSION);
    expect(normalizeConfig().floorplan_widgets).toBeUndefined();
    const widgets = [{ ...defaultFloorplanWidgets()[0], title: "阳台天气" }];
    const config = normalizeConfig({ floorplan_widgets: widgets });
    expect(config.floorplan_widgets).toEqual(widgets);
    const card = buildFloorplanGeometryCard(config.floorplan_widgets);
    expect(card.type).toContain("floorplan-geometry");
    expect(card).toMatchObject({ widgets });
    expect(buildFloorplanGeometryCard()).not.toHaveProperty("widgets");
  });
});

describe("floorplan widget board placement", () => {
  it("stacks widgets docked to the same corner along the wall without overlap", () => {
    const [first, second] = stackInDock("top-right", [{ x: 0, y: 0, w: 220, h: 120 }, { x: 0, y: 0, w: 280, h: 90 }], viewport);
    expect(first).toEqual({ x: viewport.w - 12 - 220, y: 12 });
    expect(second).toEqual({ x: viewport.w - 12 - 280, y: 12 + 120 + 12 });
    const [upper] = stackInDock("bottom-left", [{ x: 0, y: 0, w: 220, h: 120 }], viewport);
    expect(upper).toEqual({ x: 12, y: viewport.h - 12 - 120 });
  });

  it("snaps a drop near a corner to that dock and appends after the widgets already there", () => {
    // 上一条已经停靠在右上角：这次再放一块到同一个角，order 排到它后面
    // 正好停在角落里的那块（边缘离两面墙各 12px）必须吸得住
    expect(nearestDock({ x: viewport.w - 12 - 220, y: 12, w: 220, h: 120 }, viewport)).toBe("top-right");
    expect(nearestDock({ x: 900, y: 40, w: 220, h: 120 }, viewport)).toBe("top-right");
    expect(nearestDock({ x: 490, y: 290, w: 220, h: 120 }, viewport)).toBeNull();
    const existing = defaultFloorplanWidgets().filter((widget) => widget.anchor.kind === "dock" && widget.anchor.dock === "top-right");
    expect(dropAnchor({ x: viewport.w - 12 - 220, y: 12, w: 220, h: 120 }, viewport, existing)).toEqual({
      kind: "dock",
      dock: "top-right",
      order: 1
    });
  });

  it("records a free drop as the ratio of the widget centre", () => {
    expect(dropAnchor({ x: 490, y: 290, w: 220, h: 120 }, viewport, [])).toEqual({ kind: "screen", x: 0.5, y: 0.5 });
    expect(dropAnchor({ x: 300, y: 200, w: 220, h: 120 }, viewport, [])).toEqual({ kind: "screen", x: 0.342, y: 0.371 });
    // 贴着左上角放的：边缘离两面墙都不到 100px，算停靠，不算自由位置
    expect(dropAnchor({ x: 10, y: 20, w: 220, h: 120 }, viewport, [])).toEqual({ kind: "dock", dock: "top-left", order: 0 });
  });

  it("keeps the whole widget inside the viewport while dragging", () => {
    expect(clampToViewport({ x: -400, y: 900, w: 220, h: 120 }, viewport)).toEqual({
      x: 12,
      y: viewport.h - 12 - 120,
      w: 220,
      h: 120
    });
  });
});

describe("widget layer click guard", () => {
  const fire = (target: Element, type: string, x: number, y: number): void => {
    const event = new Event(type, { bubbles: true, composed: true });
    Object.defineProperty(event, "clientX", { value: x });
    Object.defineProperty(event, "clientY", { value: y });
    target.dispatchEvent(event);
  };

  const mountHead = async (): Promise<{ layer: HTMLElement; head: Element }> => {
    const layer = document.createElement(WIDGET_LAYER_TAG) as HTMLElement & { widgets: ReturnType<typeof defaultFloorplanWidgets> };
    layer.widgets = defaultFloorplanWidgets();
    document.body.appendChild(layer);
    await Promise.resolve();
    const head = (layer.shadowRoot as ShadowRoot).querySelector(".fw-head");
    if (!head) throw new Error("widget head did not render");
    return { layer, head };
  };

  it("drops the click of a pointer that was pressed on a widget and released far away", async () => {
    const { layer, head } = await mountHead();
    const detail: unknown[] = [];
    layer.addEventListener("board-detail", (event) => detail.push((event as CustomEvent).detail));

    fire(head, "pointerdown", 10, 10);
    fire(head, "click", 90, 40);
    expect(detail).toEqual([]);

    fire(head, "pointerdown", 10, 10);
    fire(head, "click", 12, 11);
    expect(detail).toHaveLength(1);
  });
});

describe("resolveWidgetCollisions", () => {
  const viewport = { w: 358, h: 473 };

  it("pushes a top-right widget below a top-left one when the row is too narrow", () => {
    const lights = { x: 12, y: 12, w: 280, h: 160 };
    const weather = { x: 126, y: 12, w: 220, h: 96 };
    expect(resolveWidgetCollisions([lights, weather], viewport)).toEqual([
      lights,
      { x: 126, y: 184, w: 220, h: 96 }
    ]);
  });

  it("pushes a bottom-half widget upward before trying downward", () => {
    const middle = { x: 40, y: 200, w: 280, h: 100 };
    const bottomRight = { x: 126, y: 260, w: 220, h: 94 };
    expect(resolveWidgetCollisions([middle, bottomRight], viewport)).toEqual([
      middle,
      { x: 126, y: 94, w: 220, h: 94 }
    ]);
  });

  it("keeps the overlap when neither direction has room", () => {
    const left = { x: 12, y: 12, w: 280, h: 160 };
    const right = { x: 126, y: 12, w: 220, h: 160 };
    expect(resolveWidgetCollisions([left, right], { w: 358, h: 300 })).toEqual([left, right]);
  });

  it("leaves widgets alone when they only touch across the gap", () => {
    const left = { x: 12, y: 12, w: 161, h: 160 };
    const right = { x: 185, y: 12, w: 161, h: 160 };
    expect(resolveWidgetCollisions([left, right], viewport)).toEqual([left, right]);
  });

  it("walks past several stacked widgets in one direction", () => {
    const first = { x: 12, y: 12, w: 280, h: 120 };
    const second = { x: 12, y: 144, w: 280, h: 120 };
    const third = { x: 126, y: 12, w: 220, h: 94 };
    expect(resolveWidgetCollisions([first, second, third], viewport)).toEqual([
      first,
      second,
      { x: 126, y: 276, w: 220, h: 94 }
    ]);
  });
});
