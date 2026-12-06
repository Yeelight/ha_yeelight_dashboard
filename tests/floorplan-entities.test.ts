import { describe, expect, it } from "vitest";

import {
  isLightEntity,
  kelvinToRgb,
  relativeBrightness,
  resolveBoundEntity,
  rgbToHex
} from "../src/domain/floorplan/entities";
import { furnitureCategory, furnitureByGroup, isLightKey, lightCategory } from "../src/domain/floorplan/catalog";
import { buildFurnitureParts } from "../src/features/floorplan/components/furniture-models";

/**
 * 实体状态推断的测试。
 *
 * 这一层是"户型图能不能真的控制灯"的地基：推断错了，UI 会显示一堆
 * 调了没反应的控件。所有用例都基于真实 HA 的属性结构来构造，
 * 因为不同的灯集成给的字段差别很大（rgb 灯 vs 只有色温的灯 vs 只有开关的灯）。
 */
describe("resolveBoundEntity", () => {
  const hass = {
    states: {
      "light.ceiling": {
        state: "on",
        attributes: {
          friendly_name: "客厅吸顶灯",
          brightness: 180,
          color_mode: "color_temp",
          color_temp_kelvin: 3000,
          supported_color_modes: ["color_temp"]
        }
      },
      "light.rgb_strip": {
        state: "on",
        attributes: {
          friendly_name: "氛围灯带",
          brightness: 255,
          color_mode: "rgb",
          rgb_color: [255, 87, 34],
          supported_color_modes: ["rgb"]
        }
      },
      "switch.fan": { state: "off", attributes: { friendly_name: "浴霸" } },
      "light.off_lamp": { state: "off", attributes: { friendly_name: "台灯", supported_color_modes: ["brightness"] } },
      "light.unavailable_one": { state: "unavailable", attributes: {} },
      "sensor.temp": { state: "23.5", attributes: { friendly_name: "温度" } }
    }
  };

  it("reads brightness and color temperature from a color-temp light", () => {
    const state = resolveBoundEntity(hass, "light.ceiling")!;
    expect(state.on).toBe(true);
    expect(state.brightness).toBe(180);
    expect(state.colorTempKelvin).toBe(3000);
    expect(state.canColorTemp).toBe(true);
    expect(state.canColor).toBe(false);
    expect(state.name).toBe("客厅吸顶灯");
  });

  it("converts mired color_temp to kelvin for older integrations", () => {
    const state = resolveBoundEntity(
      { states: { "light.old": { state: "on", attributes: { color_temp: 333 } } } },
      "light.old"
    )!;
    // 1_000_000 / 333 ≈ 3003K
    expect(state.colorTempKelvin).toBeGreaterThan(2990);
    expect(state.colorTempKelvin).toBeLessThan(3020);
  });

  it("exposes rgb when the light reports it", () => {
    const state = resolveBoundEntity(hass, "light.rgb_strip")!;
    expect(state.canColor).toBe(true);
    expect(state.rgb).toBe("255,87,34");
    expect(state.hex).toBe("#ff5722");
  });

  it("derives a warm hex from color temperature when rgb is absent", () => {
    const state = resolveBoundEntity(hass, "light.ceiling")!;
    // 3000K 落在暖白区间，红分量必须明显高于蓝分量
    const r = Number.parseInt(state.hex.slice(1, 3), 16);
    const b = Number.parseInt(state.hex.slice(5, 7), 16);
    expect(r).toBeGreaterThan(b);
  });

  it("marks unavailable entities as not available", () => {
    const state = resolveBoundEntity(hass, "light.unavailable_one")!;
    expect(state.available).toBe(false);
    expect(state.state).toBe("unavailable");
  });

  it("returns an unavailable snapshot for a missing entity instead of null", () => {
    const state = resolveBoundEntity(hass, "light.ghost")!;
    // 不能返回 null：渲染层要靠它画出"这台设备不见了"，返回 null 会让它凭空消失
    expect(state.available).toBe(false);
    expect(state.entityId).toBe("light.ghost");
  });

  it("returns null when no entity is bound", () => {
    expect(resolveBoundEntity(hass, null)).toBeNull();
  });

  it("handles switches without light capabilities", () => {
    const state = resolveBoundEntity(hass, "switch.fan")!;
    expect(state.domain).toBe("switch");
    expect(state.on).toBe(false);
    expect(state.canBrightness).toBe(false);
    expect(isLightEntity(state)).toBe(false);
  });

  it("exposes sensor readings for the on-plan badge", () => {
    const state = resolveBoundEntity(hass, "sensor.temp")!;
    expect(state.name).toBe("温度");
    expect(state.state).toBe("23.5");
    // 夹具里没给单位：原样给读数，不凭空补单位
    expect(state.valueText).toBe("23.5");
    const humid = resolveBoundEntity(
      { states: { "sensor.hum": { state: "45", attributes: { unit_of_measurement: "%" } } } },
      "sensor.hum"
    )!;
    expect(humid.valueText).toBe("45 %");
  });

  it("reads the current room temperature for climate entities", () => {
    const state = resolveBoundEntity(
      { states: { "climate.ac": { state: "heat", attributes: { current_temperature: 21.5, temperature: 26 } } } },
      "climate.ac"
    )!;
    expect(state.on).toBe(true);
    expect(state.valueText).toBe("21.5°");
  });

  it("only prints a cover position while it is part-way", () => {
    const part = resolveBoundEntity(
      { states: { "cover.curtain": { state: "open", attributes: { current_position: 40 } } } },
      "cover.curtain"
    )!;
    expect(part.on).toBe(true);
    expect(part.valueText).toBe("40%");
    const closed = resolveBoundEntity(
      { states: { "cover.curtain": { state: "closed", attributes: { current_position: 0 } } } },
      "cover.curtain"
    )!;
    expect(closed.on).toBe(false);
    expect(closed.valueText).toBeNull();
  });

  it("interprets on/off per domain instead of comparing the literal string", () => {
    const resolve = (entityId: string, state: string): boolean => resolveBoundEntity({ states: { [entityId]: { state, attributes: {} } } }, entityId)!.on;
    // 上锁的门是"安全态"，按字面比较会被画成"关"
    expect(resolve("lock.front", "locked")).toBe(true);
    expect(resolve("lock.front", "unlocked")).toBe(false);
    expect(resolve("person.alex", "home")).toBe(true);
    expect(resolve("person.alex", "not_home")).toBe(false);
    expect(resolve("binary_sensor.door", "on")).toBe(true);
  });
});

describe("relativeBrightness", () => {
  it("is zero when the light is off", () => {
    const state = resolveBoundEntity(
      { states: { "light.a": { state: "off", attributes: { brightness: 200 } } } },
      "light.a"
    )!;
    expect(relativeBrightness(state)).toBe(0);
  });

  it("is full when on but brightness is unreported", () => {
    const state = resolveBoundEntity({ states: { "light.b": { state: "on", attributes: {} } } }, "light.b")!;
    // 开关型灯具没有 brightness 属性，按满亮度算
    expect(relativeBrightness(state)).toBe(1);
  });

  it("scales 0-255 into 0-1", () => {
    const state = resolveBoundEntity(
      { states: { "light.c": { state: "on", attributes: { brightness: 128 } } } },
      "light.c"
    )!;
    expect(relativeBrightness(state)).toBeCloseTo(0.502, 2);
  });
});

describe("color helpers", () => {
  it("maps low kelvin to warm and high kelvin to cool", () => {
    const warm = kelvinToRgb(2700);
    const cool = kelvinToRgb(6500);
    expect(warm[0]).toBeGreaterThan(warm[2]);

    // 6500K 是中性白（R≈255、G≈B≈250），蓝分量并不超过红分量——
    // 要蓝超过红得 10000K 以上，真实灯具不存在。
    // 所以这里验证的是"冷白的蓝红比高于暖白"这个单调性，而不是绝对大小。
    const warmth = (rgb: number[]): number => rgb[0] - rgb[2];
    expect(warmth(cool)).toBeLessThan(warmth(warm));
  });

  it("formats rgb as hex with padding", () => {
    expect(rgbToHex([255, 0, 10])).toBe("#ff000a");
  });

  it("clamps out-of-range values instead of emitting junk", () => {
    const rgb = kelvinToRgb(999999);
    expect(rgb.every((value) => value >= 0 && value <= 255)).toBe(true);
  });
});

describe("furniture and light catalog", () => {
  it("treats a never-triggered scene as usable", () => {
    // 新建情景的 state 是 unknown（= 上次触发时间的空值），这不该算"设备不可用"，
    // 否则用户在户型图上永远点不动自己的情景。
    const state = resolveBoundEntity(
      { states: { "scene.movie": { state: "unknown", attributes: { friendly_name: "观影模式" } } } },
      "scene.movie"
    );
    expect(state?.isScene).toBe(true);
    expect(state?.available).toBe(true);
  });

  it("still hides an unavailable scene", () => {
    const state = resolveBoundEntity(
      { states: { "scene.movie": { state: "unavailable", attributes: {} } } },
      "scene.movie"
    );
    expect(state?.available).toBe(false);
  });

  it("falls back unknown furniture to the other entry", () => {
    const item = furnitureCategory("space-elevator");
    expect(item.key).toBe("other");
  });

  it("groups furniture for the editor picker without dropping any entry", () => {
    const groups = furnitureByGroup();
    const total = groups.reduce((sum, group) => sum + group.items.length, 0);
    expect(total).toBeGreaterThan(25);
    // 每个分组都要有中文标签，编辑器靠它分栏
    expect(groups.every((group) => group.label.length > 0)).toBe(true);
  });

  it("recognises light keys and returns their mount height", () => {
    expect(isLightKey("ceiling")).toBe(true);
    expect(isLightKey("sofa")).toBe(false);
    expect(lightCategory("ceiling")?.mountHeight).toBeGreaterThan(2.5);
    expect(lightCategory("table-lamp")?.mountHeight).toBeLessThan(1);
  });

  it("returns null light category for non-lights", () => {
    expect(lightCategory("sofa")).toBeNull();
    expect(lightCategory(null)).toBeNull();
  });
});

describe("furniture models", () => {
  /**
   * 建模产出必须"多零件"：单个盒子的家具在 3D 里认不出是什么，
   * 这正是之前"像玩具"的根因。这里用零件数量守住该约束。
   */
  it("builds multi-part geometry for real furniture", () => {
    const bed = buildFurnitureParts("bed", { width: 1.5, depth: 2, height: 0.5 });
    const sofa = buildFurnitureParts("sofa", { width: 2.1, depth: 0.9, height: 0.75 });
    const fridge = buildFurnitureParts("fridge", { width: 0.7, depth: 0.7, height: 1.8 });

    expect(bed.length).toBeGreaterThan(4);
    expect(sofa.length).toBeGreaterThan(4);
    expect(fridge.length).toBeGreaterThan(2);
  });

  it("gives every part a non-negative height and a material slot", () => {
    const parts = buildFurnitureParts("table", { width: 1.4, depth: 0.85, height: 0.75 });
    for (const part of parts) {
      expect(part.position[1]).toBeGreaterThanOrEqual(0);
      expect(["body", "soft", "accent", "glass"]).toContain(part.slot);
    }
  });

  it("falls back to a single box for unknown types", () => {
    const parts = buildFurnitureParts("weird-thing", { width: 1, depth: 1, height: 1 });
    expect(parts).toHaveLength(1);
    expect(parts[0].slot).toBe("body");
  });

  it("keeps the toilet and bathtub recognisable by part count", () => {
    // 卫浴件最容易退化成盒子，单独守一道
    expect(buildFurnitureParts("toilet", { width: 0.4, depth: 0.7, height: 0.75 }).length).toBeGreaterThan(3);
    expect(buildFurnitureParts("bathtub", { width: 1.6, depth: 0.75, height: 0.55 }).length).toBeGreaterThan(4);
  });
});
