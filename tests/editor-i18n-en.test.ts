import { afterEach, describe, expect, it, vi } from "vitest";

import { autotraceFloorplan } from "../src/domain/floorplan/autotrace";
import { FloorplanGeometryCard } from "../src/features/floorplan/components/geometry-card";
import { aiProviderPresets, missingAnalyzeFields } from "../src/features/floorplan/editor/analyze";
import { canvasMenu, fixtureMenu, furnitureMenu, roomMenu } from "../src/features/floorplan/editor/context-menu";
import {
  addDoor,
  addFixtureFurniture,
  addFloor,
  addWindow,
  closeRoom,
  emptyDocument
} from "../src/features/floorplan/editor/drawing";
import { LucoreFloorplanEditor } from "../src/features/floorplan/editor/panel";
import type { HomeAssistant } from "../src/types";

type Panel = Record<string, any>;

const HAN_RE = /[\u4e00-\u9fff]/;

function collectVisibleStrings(root: ParentNode): string[] {
  const out: string[] = [];
  const text = (root.textContent ?? "").trim();
  if (text) out.push(text);
  for (const el of Array.from(root.querySelectorAll("*"))) {
    for (const attr of ["title", "aria-label", "placeholder"]) {
      const val = el.getAttribute(attr);
      if (val) out.push(`${attr}=${val}`);
    }
  }
  return out;
}

function assertNoChinese(root: ParentNode, context: string): void {
  const strings = collectVisibleStrings(root);
  const offending = strings.filter((s) => HAN_RE.test(s));
  expect(offending, `Unexpected Chinese UI text in ${context}`).toEqual([]);
}

function enDoc() {
  const base = addFloor(emptyDocument(), { id: "f1", level: 0, name: "1F" })[0];
  const [a] = closeRoom(base, "f1", [[0, 0], [5, 0], [5, 4], [0, 4]], "Living Room");
  const [b] = closeRoom(a, "f1", [[6, 0], [9, 0], [9, 4], [6, 4]], "Bedroom");
  const withDoor = addDoor(b, "f1", [2.5, 0]);
  const withWin = addWindow(withDoor, "f1", [7.5, 0]);
  const withSofa = addFixtureFurniture(withWin, "f1", "sofa", [1.5, 2]);
  return addFixtureFurniture(withSofa, "f1", "ceiling-light", [3.0, 2]);
}

function makeEnHass(overrides: Partial<HomeAssistant> = {}): HomeAssistant {
  return {
    language: "en",
    locale: { language: "en" },
    states: {
      "light.living_main": {
        entity_id: "light.living_main",
        state: "on",
        attributes: { friendly_name: "Living Main Light", brightness: 200 }
      }
    },
    areas: { living: { area_id: "living", name: "Living Room" } },
    entities: { "light.living_main": { entity_id: "light.living_main", area_id: "living" } },
    ...overrides
  } as unknown as HomeAssistant;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("LucoreFloorplanEditor English i18n (D-P1-3b)", () => {
  it("renders zero Chinese strings across empty canvas, library, selections, sheets, and modals in en locale", async () => {
    const el = new LucoreFloorplanEditor() as unknown as Panel;
    el.hass = makeEnHass();
    document.body.append(el as unknown as Node);
    await el.updateComplete;
    el.doc = addFloor(emptyDocument(), { id: "f1", level: 0, name: "1F" })[0];
    el.activeFloorId = "f1";
    el.dirty = true;
    await el.updateComplete;
    assertNoChinese(el.renderRoot, "empty landing state");
    expect(el.renderRoot.textContent).toContain("Floorplan Editor");
    expect(el.renderRoot.textContent).toContain("Unsaved");

    // Loaded document with rooms/door/window/furniture
    const doc = enDoc();
    el.doc = doc;
    el.areas = [{ id: "living", name: "Living Room" }];
    await el.updateComplete;
    assertNoChinese(el.renderRoot, "loaded canvas");

    // Library drawer (furniture + light catalog)
    el.tool = "furniture";
    el.libraryCollapsed = false;
    await el.updateComplete;
    assertNoChinese(el.renderRoot, "furniture library");
    expect(el.renderRoot.textContent).toContain("Library");

    // Room selection
    const floor = doc.floors[0];
    el.tool = "select";
    el.selection = { kind: "room", id: floor.rooms[0].id };
    await el.updateComplete;
    assertNoChinese(el.renderRoot, "room selection");

    // Door selection
    el.selection = { kind: "door", id: floor.doors![0].id };
    await el.updateComplete;
    assertNoChinese(el.renderRoot, "door selection");

    // Window selection
    el.selection = { kind: "window", id: floor.windows![0].id };
    await el.updateComplete;
    assertNoChinese(el.renderRoot, "window selection");

    // Furniture & light selection
    for (const item of floor.furniture ?? []) {
      el.selection = { kind: "furniture", id: item.id };
      await el.updateComplete;
      assertNoChinese(el.renderRoot, `furniture selection (${item.type})`);
    }

    // Bottom sheets: base, labels, data
    for (const sheet of ["base", "labels", "data"] as const) {
      el.sheet = sheet;
      await el.updateComplete;
      assertNoChinese(el.renderRoot, `sheet=${sheet}`);
    }
    el.sheet = null;

    // Rename dialog
    el.renameDialog = { kind: "room", id: floor.rooms[0].id, value: "Living Room" };
    await el.updateComplete;
    assertNoChinese(el.renderRoot, "rename dialog");
    el.renameDialog = null;

    // 3D preview modal
    el.preview3d = true;
    await el.updateComplete;
    assertNoChinese(el.renderRoot, "3D preview modal");
  });

  it("localizes context menus, analyze presets/errors, and autotrace reasons in en", () => {
    const menus = [
      ...roomMenu({ areaNames: [{ id: "living", name: "Living" }], currentArea: "living", hasCopy: true }, "en"),
      ...fixtureMenu("door", { hasEntity: false, doorState: "closed", openingKind: "single" }, "en"),
      ...fixtureMenu("window", { hasEntity: true, openingKind: "sliding" }, "en"),
      ...furnitureMenu({ hasEntity: false, hasCustomSize: true }, "en"),
      ...canvasMenu({ canUndo: true, canRedo: true, hasSelection: true, hasRooms: true }, "en")
    ];
    for (const section of menus) {
      if (section.title) expect(HAN_RE.test(section.title)).toBe(false);
      for (const item of section.items) expect(HAN_RE.test(item.label)).toBe(false);
    }
    for (const preset of aiProviderPresets("en")) {
      expect(HAN_RE.test(preset.label)).toBe(false);
      expect(HAN_RE.test(preset.hint)).toBe(false);
    }
    const missing = missingAnalyzeFields({ mode: "openai", baseUrl: "", model: "", apiKey: "" }, "en");
    expect(missing).toBeTruthy();
    expect(HAN_RE.test(missing!)).toBe(false);
    const trace = autotraceFloorplan({ width: 0, height: 0, data: new Uint8ClampedArray(0) }, { language: "en" });
    expect(trace.ok).toBe(false);
    expect(trace.reason && HAN_RE.test(trace.reason)).toBe(false);
  });
});

describe("panel_custom editor guide dialog (D-P1-3a)", () => {
  it("renders bilingual copy with require_admin: true in YAML", async () => {
    if (!customElements.get("lucore-floorplan-geometry-card")) {
      customElements.define("lucore-floorplan-geometry-card", FloorplanGeometryCard);
    }
    const card = document.createElement("lucore-floorplan-geometry-card") as unknown as Record<string, any>;
    card.setConfig({});
    card.hass = { language: "en", locale: { language: "en" }, panels: {}, states: {} };
    document.body.append(card as unknown as Node);
    card.openEditor();
    await card.updateComplete;
    const dialog = card.renderRoot.querySelector("[role=dialog]");
    expect(dialog).not.toBeNull();
    expect(dialog!.textContent).toContain("require_admin: true");
    expect(dialog!.textContent).toContain("Enable Floorplan Editor in Standard Home Assistant");
    expect(HAN_RE.test(dialog!.textContent ?? "")).toBe(false);

    card.hass = { language: "zh-Hans", locale: { language: "zh-Hans" }, panels: {}, states: {} };
    await card.updateComplete;
    const zhDialog = card.renderRoot.querySelector("[role=dialog]");
    expect(zhDialog!.textContent).toContain("require_admin: true");
    expect(zhDialog!.textContent).toContain("在标准 Home Assistant 中启用户型编辑器");
  });
});

describe("saveToDashboard error classification and callWS guard", () => {
  it("falls back cleanly when hass.callWS is absent", async () => {
    const el = new LucoreFloorplanEditor() as unknown as Panel;
    const doc = enDoc();
    doc.floors[0].rooms[0].area = "living";
    el.hass = makeEnHass({ callWS: undefined });
    el.doc = doc;
    el.activeFloorId = "f1";
    el.exportJson = vi.fn();
    await el.saveToDashboard();
    expect(el.exportJson).toHaveBeenCalledWith({ silent: true });
    expect(el.message).toContain("One-click save service is not enabled");
  });

  it("does not misclassify HTTP 503 service unavailable as missing save service", async () => {
    const el = new LucoreFloorplanEditor() as unknown as Panel;
    const doc = enDoc();
    doc.floors[0].rooms[0].area = "living";
    el.hass = makeEnHass({
      callWS: vi.fn().mockRejectedValue({ code: "unknown_error", message: "503 Service Unavailable" })
    });
    el.doc = doc;
    el.activeFloorId = "f1";
    el.exportJson = vi.fn();
    await el.saveToDashboard();
    expect(el.exportJson).not.toHaveBeenCalled();
    expect(el.message).toContain("503 Service Unavailable");
  });

  it("falls back to export only on service_not_found errors", async () => {
    const el = new LucoreFloorplanEditor() as unknown as Panel;
    const doc = enDoc();
    doc.floors[0].rooms[0].area = "living";
    el.hass = makeEnHass({
      callWS: vi.fn().mockRejectedValue({ code: "service_not_found", message: "Unable to find service lucore.save_floorplan" })
    });
    el.doc = doc;
    el.activeFloorId = "f1";
    el.exportJson = vi.fn();
    await el.saveToDashboard();
    expect(el.exportJson).toHaveBeenCalledWith({ silent: true });
    expect(el.message).toContain("One-click save service is not enabled");
  });
});