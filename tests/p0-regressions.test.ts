import { afterEach, describe, expect, it, vi } from "vitest";
import { CanvasTexture, Group, Sprite, SpriteMaterial } from "three";

import "../src/register";
import {
  ONBOARDING_DONE_ENTITY,
  ONBOARDING_TAG,
  homekitBridgeLoaded,
  loadConfigEntries,
  onboardingPending
} from "../src/features/onboarding/onboarding";
import { LucoreFloorplanEditor } from "../src/features/floorplan/editor/panel";
import { addDoor, addFloor, closeRoom, emptyDocument } from "../src/features/floorplan/editor/drawing";
import { buildFloorGroup, disposeObject3D, type ScenePalette } from "../src/features/floorplan/components/scene-3d";
import { parseFloorplanDocument } from "../src/domain/floorplan/parse";
import { buildFloorplanGeometry } from "../src/domain/floorplan/layer";
import { FLOORPLAN_TAG } from "../src/features/floorplan/components/lights-card";
import { entity, hass } from "./fixtures";

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("D-P0-1: onboarding WS command and non-Lucore completion", () => {
  it("calls config_entries/get (not config/config_entries/get) to detect HomeKit", async () => {
    const calls: unknown[] = [];
    const ha = hass({}, {});
    ha.callWS = async <T,>(msg: Record<string, unknown>) => {
      calls.push(msg);
      if (msg.type === "config_entries/get") {
        return [{ entry_id: "hk-1", domain: "homekit", title: "HomeKit", state: "loaded" }] as T;
      }
      throw { code: "unknown_command", message: "Unknown command." };
    };
    const entries = await loadConfigEntries(ha);
    expect(calls).toContainEqual({ type: "config_entries/get" });
    expect(homekitBridgeLoaded(entries)).toBe(true);
  });

  it("records localStorage completion when yl_setup_done entity is absent and stays compatible when present", async () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k)
    });
    // Standard HA (no input_boolean.yl_setup_done): starts pending, can finish locally
    const standardHa = hass({}, { areas: [], devices: [], entities: [] });
    const callService = vi.fn(async () => {});
    standardHa.callService = callService;
    expect(onboardingPending(standardHa)).toBe(true);

    store.set("lucore-onboarding-collapsed-v1", "0");
    const card = document.createElement(ONBOARDING_TAG) as HTMLElement & {
      hass?: unknown;
      updateComplete: Promise<boolean>;
      shadowRoot: ShadowRoot | null;
    };
    document.body.appendChild(card);
    card.hass = standardHa;
    await card.updateComplete;
    const finishBtn = card.shadowRoot?.querySelector(".footer button") as HTMLButtonElement | null;
    expect(finishBtn).not.toBeNull();
    expect(finishBtn?.disabled).toBe(false);
    finishBtn!.click();
    await card.updateComplete;
    expect(onboardingPending(standardHa)).toBe(false);
    expect(callService).not.toHaveBeenCalled();

    // Lucore HA (with input_boolean.yl_setup_done): still obeys entity state over localStorage
    const lucoreOff = hass({ [ONBOARDING_DONE_ENTITY]: entity(ONBOARDING_DONE_ENTITY, "off") }, {});
    const lucoreOn = hass({ [ONBOARDING_DONE_ENTITY]: entity(ONBOARDING_DONE_ENTITY, "on") }, {});
    expect(onboardingPending(lucoreOff)).toBe(true);
    expect(onboardingPending(lucoreOn)).toBe(false);
  });
});

describe("D-P0-2: editor saveToDashboard response unwrap & error handling", () => {
  function validDoc() {
    const [d1] = addFloor(emptyDocument(), { id: "f1", level: 1 });
    const [d2] = closeRoom(d1, "f1", [[0, 0], [4, 0], [4, 3], [0, 3]], "Living");
    return {
      ...d2,
      floors: d2.floors.map((f) => ({
        ...f,
        rooms: f.rooms.map((r) => ({ ...r, area: "living" }))
      }))
    };
  }

  async function mountEditor(onSave: (msg: Record<string, unknown>) => Promise<unknown>) {
    const el = new LucoreFloorplanEditor() as unknown as Record<string, any>;
    const ha = hass({}, { areas: [{ area_id: "living", name: "Living" }], devices: [], entities: [] });
    const origCallWS = ha.callWS!.bind(ha);
    ha.callWS = (async (msg: Record<string, unknown>) => {
      if (msg.type === "call_service" && msg.service === "save_floorplan") return onSave(msg);
      return origCallWS(msg);
    }) as any;
    el.hass = ha;
    el.doc = validDoc();
    el.activeFloorId = "f1";
    document.body.appendChild(el as unknown as Node);
    await el.updateComplete;
    return el;
  }

  it("unwraps HA 2026.10 { response: { path } } envelope on save", async () => {
    const el = await mountEditor(async () => ({
      context: { id: "ctx" },
      response: { path: "/config/www/floorplan.json" }
    }));
    await el.saveToDashboard();
    expect(el.message).toContain("/config/www/floorplan.json");
  });

  it("exports and preserves accurate non-Lucore guidance on service_not_found WS object", async () => {
    const createUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
    const revokeUrl = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const el = await mountEditor(async () => {
      throw { code: "service_not_found", message: "Action lucore_floorplan.save_floorplan not found" };
    });
    await el.saveToDashboard();
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(revokeUrl).toHaveBeenCalledTimes(1);
    expect(el.message).toContain("/config/www/floorplan.json");
    expect(el.message).not.toContain("[object Object]");
    expect(el.message).not.toContain("设置 → 文件管理");
  });

  it("shows real error message without exporting on permission/validation errors", async () => {
    const createUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
    const el = await mountEditor(async () => {
      throw { code: "unauthorized", message: "Only administrators can save floorplan" };
    });
    await el.saveToDashboard();
    expect(createUrl).not.toHaveBeenCalled();
    expect(el.message).toContain("Only administrators can save floorplan");
    expect(el.message).not.toContain("[object Object]");
  });
});

describe("D-P0-3: 3D room label CanvasTexture disposal", () => {
  it("disposes day and night labelMaps textures without double-disposing shared maps", () => {
    const day = new CanvasTexture(document.createElement("canvas"));
    const night = new CanvasTexture(document.createElement("canvas"));
    const shared = new CanvasTexture(document.createElement("canvas"));
    const daySpy = vi.spyOn(day, "dispose");
    const nightSpy = vi.spyOn(night, "dispose");
    const sharedSpy = vi.spyOn(shared, "dispose");

    const s1 = new Sprite(new SpriteMaterial({ map: day }));
    s1.userData.labelMaps = { day, night };
    const s2 = new Sprite(new SpriteMaterial({ map: shared }));
    s2.userData.labelMaps = { day: shared, night: shared };

    const root = new Group();
    root.add(s1, s2);
    disposeObject3D(root);

    expect(daySpy).toHaveBeenCalledTimes(1);
    expect(nightSpy).toHaveBeenCalledTimes(1);
    expect(sharedSpy).toHaveBeenCalledTimes(1);
  });

  it("leaves zero undisposed label CanvasTextures across repeated buildFloorGroup + disposeObject3D cycles", () => {
    const fakeCtx = {
      font: "",
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      textAlign: "center",
      textBaseline: "middle",
      globalAlpha: 1,
      measureText: (t: string) => ({ width: t.length * 16 }),
      clearRect: () => {},
      fillRect: () => {},
      fillText: () => {},
      strokeText: () => {},
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      closePath: () => {},
      stroke: () => {},
      fill: () => {},
      arc: () => {},
      roundRect: () => {},
      bezierCurveTo: () => {},
      quadraticCurveTo: () => {},
      getImageData: () => ({ data: new Uint8ClampedArray(4) }),
      putImageData: () => {},
      createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
      createLinearGradient: () => ({ addColorStop: () => {} }),
      createRadialGradient: () => ({ addColorStop: () => {} }),
      save: () => {},
      restore: () => {},
      translate: () => {},
      scale: () => {},
      rotate: () => {}
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(fakeCtx as unknown as CanvasRenderingContext2D);
    const parsed = parseFloorplanDocument({
      version: 1,
      unit: "m",
      floors: [
        {
          id: "f1",
          rooms: [
            { id: "r1", name: "Living", points: [[0, 0], [5, 0], [5, 4], [0, 4]] },
            { id: "r2", name: "Bedroom", points: [[5, 0], [9, 0], [9, 4], [5, 4]] }
          ]
        }
      ]
    });
    const layer = buildFloorplanGeometry(parsed.doc!, [], [])[0];
    const palette: ScenePalette = {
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
    const trackedTextures: Set<CanvasTexture> = new Set();
    const disposed = new Set<CanvasTexture>();
    const origDispose = CanvasTexture.prototype.dispose;
    vi.spyOn(CanvasTexture.prototype, "dispose").mockImplementation(function (this: CanvasTexture) {
      disposed.add(this);
      return origDispose.call(this);
    });
    for (let cycle = 0; cycle < 4; cycle += 1) {
      const lit = cycle % 2 === 0 ? new Set(["r1"]) : new Set<string>();
      const group = buildFloorGroup(layer, palette, lit, new Map([["r1", "Living"], ["r2", "Bedroom"]]), 30, null, 45, 1.6);
      group.traverse((node) => {
        const maps = (node.userData as { labelMaps?: { day?: CanvasTexture; night?: CanvasTexture } }).labelMaps;
        if (maps?.day) trackedTextures.add(maps.day);
        if (maps?.night) trackedTextures.add(maps.night);
      });
      disposeObject3D(group);
    }
    expect(trackedTextures.size).toBeGreaterThan(0);
    for (const tex of trackedTextures) {
      expect(disposed.has(tex)).toBe(true);
    }
  });
});

describe("D-P0-4: editor next-step guide progression", () => {
  async function mountWith(doc: ReturnType<typeof emptyDocument>, hasImage: boolean, dirty = true) {
    const el = new LucoreFloorplanEditor() as unknown as Record<string, any>;
    el.hass = hass({}, {});
    el.doc = doc;
    el.activeFloorId = doc.floors[0]?.id ?? null;
    el.image = hasImage ? { dataUrl: "data:image/png;base64,AA", width: 100, height: 100, metersPerPixel: 0.01 } : null;
    el.dirty = dirty;
    document.body.appendChild(el as unknown as Node);
    await el.updateComplete;
    return el;
  }

  it("still guides drawing first room after background image is uploaded", async () => {
    const [d1] = addFloor(emptyDocument(), { id: "f1", level: 1 });
    const el = await mountWith(d1, true);
    const btn = el.renderRoot.querySelector("button.next-step") as HTMLButtonElement | null;
    expect(btn).not.toBeNull();
    btn!.click();
    await el.updateComplete;
    expect(el.tool).toBe("room");
  });

  it("guides placing doors/windows/furniture after drawing rooms, then binding area", async () => {
    const [d1] = addFloor(emptyDocument(), { id: "f1", level: 1 });
    const [d2] = closeRoom(d1, "f1", [[0, 0], [4, 0], [4, 3], [0, 3]], "Living");
    const roomId = d2.floors[0].rooms[0].id;
    const el = await mountWith(d2, true);
    const btn1 = el.renderRoot.querySelector("button.next-step") as HTMLButtonElement | null;
    expect(btn1).not.toBeNull();
    btn1!.click();
    await el.updateComplete;
    expect(el.tool).toBe("furniture");

    // After placing a door, next step should advance to area binding (selects the room)
    el.doc = addDoor(d2, "f1", [2, 0]);
    el.selection = null;
    el.tool = "select";
    await el.updateComplete;
    const btn2 = el.renderRoot.querySelector("button.next-step") as HTMLButtonElement | null;
    expect(btn2).not.toBeNull();
    btn2!.click();
    await el.updateComplete;
    expect(el.selection).toEqual({ kind: "room", floorId: "f1", id: roomId });
  });
});

describe("D-P0-5: lights-card fallback renders areas on first hass", () => {
  it("renders area blocks on initial hass without requiring a second hass assignment", async () => {
    const ha = hass(
      { "light.living": entity("light.living", "on", { brightness: 200 }) },
      {
        areas: [{ area_id: "living", name: "Living Room" }],
        devices: [{ id: "d1", area_id: "living", manufacturer: "Yeelight" }],
        entities: [{ entity_id: "light.living", platform: "yeelight_pro", device_id: "d1" }]
      }
    );
    const card = document.createElement(FLOORPLAN_TAG) as HTMLElement & {
      hass?: unknown;
      updateComplete: Promise<boolean>;
      shadowRoot: ShadowRoot | null;
    };
    document.body.appendChild(card);
    card.hass = ha;
    await card.updateComplete;
    for (let i = 0; i < 10; i += 1) await new Promise((r) => setTimeout(r, 0));
    await card.updateComplete;
    expect(card.shadowRoot?.querySelectorAll(".area-block").length).toBe(1);
    expect(card.shadowRoot?.querySelector(".empty")).toBeNull();
  });
});
