import { render } from "lit";
import { describe, expect, it } from "vitest";

import "../src/register";
import { entity, hass, type ServiceCall } from "./fixtures";
import { excludeConfigEntities, normalizeEntity, summarizeEntities } from "../src/domain/entities";
import { lightColorStyle, lightReading, routineReading, routineTrailing, updateTrailing } from "../src/features/cards/boards/entity-tile";
import type { NormalizedEntity } from "../src/features/cards/types";
import { relativeTime } from "../src/shared/i18n/index";
import type { HomeAssistant } from "../src/types";

type TestDashboardCard = HTMLElement & {
  setConfig: (config: Record<string, unknown>) => void;
  hass: unknown;
  updateComplete: Promise<boolean>;
  shadowRoot: ShadowRoot;
};

/** HA 前端自带的注册表快照（hass.devices / hass.entities）与 HA 自己的本地化（hass.localize）。 */
function withRegistry(
  states: Parameters<typeof hass>[0],
  options: {
    devices?: Record<string, { id: string; manufacturer?: string; model?: string }>;
    entities?: Record<string, { entity_id: string; device_id?: string; entity_category?: string }>;
    localize?: (key: string) => string;
    calls?: ServiceCall[];
  } = {}
): HomeAssistant {
  return {
    ...hass(states, {}, options.calls),
    ...(options.devices ? { devices: options.devices } : {}),
    ...(options.entities ? { entities: options.entities } : {}),
    ...(options.localize ? { localize: options.localize } : {})
  };
}

function normalized(env: HomeAssistant, entityId: string): NormalizedEntity {
  return normalizeEntity(env, entityId)!;
}

/** 把一个 lit 模板渲染成纯文本，便于断言行尾按钮的文字。 */
function textOf(template: unknown): string {
  const container = document.createElement("div");
  render(template as Parameters<typeof render>[0], container);
  return container.textContent?.trim() ?? "";
}

describe("entity data integration", () => {
  it("reads entity category and device manufacturer / model from the registries", () => {
    const env = withRegistry(
      { "sensor.cpu": entity("sensor.cpu", "42"), "light.desk": entity("light.desk", "on") },
      {
        devices: { dev1: { id: "dev1", manufacturer: "Yeelight", model: "YLDP004" } },
        entities: {
          "sensor.cpu": { entity_id: "sensor.cpu", device_id: "dev1", entity_category: "diagnostic" },
          "light.desk": { entity_id: "light.desk", device_id: "dev1" }
        }
      }
    );
    const cpu = normalized(env, "sensor.cpu");
    const desk = normalized(env, "light.desk");
    expect(cpu.category).toBe("diagnostic");
    expect(cpu.manufacturer).toBe("Yeelight");
    expect(cpu.model).toBe("YLDP004");
    expect(desk.category).toBeUndefined();
    expect(desk.manufacturer).toBe("Yeelight");
    // 旧版 HA 没有注册表快照：这些字段不出现，也不抛错。
    const legacy = normalized(hass({ "sensor.cpu": entity("sensor.cpu", "42") }), "sensor.cpu");
    expect(legacy.category).toBeUndefined();
    expect(legacy.manufacturer).toBeUndefined();
    expect(legacy.lastChanged).toBeUndefined();
  });

  it("keeps config / diagnostic entities out of health summaries", () => {
    const env = withRegistry(
      {
        "sensor.cpu": entity("sensor.cpu", "unavailable"),
        "update.gateway": entity("update.gateway", "on"),
        "light.desk": entity("light.desk", "off")
      },
      { entities: { "sensor.cpu": { entity_id: "sensor.cpu", entity_category: "config" } } }
    );
    const summary = summarizeEntities(env, ["sensor.cpu", "update.gateway", "light.desk"]);
    expect(summary.issues.map((item) => item.entityId)).toEqual(["sensor.cpu", "update.gateway"]);
    const visible = excludeConfigEntities(summary);
    expect(visible.entities.map((item) => item.entityId)).toEqual(["update.gateway", "light.desk"]);
    expect(visible.issues.map((item) => item.entityId)).toEqual(["update.gateway"]);
    expect(visible.unavailable).toHaveLength(0);
    // 没有设置项时原样返回，不白算一遍。
    expect(excludeConfigEntities(visible)).toBe(visible);
  });

  it("hides config entities in the health card and installs updates from the row", async () => {
    const calls: ServiceCall[] = [];
    const env = withRegistry(
      {
        "sensor.cpu": entity("sensor.cpu", "unavailable", { friendly_name: "Config Sensor" }),
        "update.gateway": entity("update.gateway", "on", { friendly_name: "Gateway Update", supported_features: 1 })
      },
      { entities: { "sensor.cpu": { entity_id: "sensor.cpu", entity_category: "config" } }, calls }
    );
    const card = document.createElement("yeelight-dashboard-health-card") as TestDashboardCard;
    card.setConfig({ type: "custom:yeelight-dashboard-health-card", entities: ["sensor.cpu", "update.gateway"] });
    card.hass = env;
    document.body.append(card);
    await card.updateComplete;
    expect(card.shadowRoot.textContent).not.toContain("Config Sensor");
    expect(card.shadowRoot.textContent).toContain("Gateway Update");
    const install = card.shadowRoot.querySelector<HTMLButtonElement>(".tile-action");
    expect(install?.textContent).toContain("安装更新");
    install?.click();
    await Promise.resolve();
    expect(calls).toEqual([{ domain: "update", service: "install", data: {} }]);
    card.remove();
  });

  it("does not list routines whose unknown state is normal under issues", async () => {
    const env = hass({
      "scene.movie": entity("scene.movie", "unknown", { friendly_name: "Movie" }),
      "button.push": entity("button.push", "unknown", { friendly_name: "Push" }),
      "sensor.power": entity("sensor.power", "unknown", { friendly_name: "Power Meter" })
    });
    const card = document.createElement("yeelight-dashboard-health-card") as TestDashboardCard;
    card.setConfig({ type: "custom:yeelight-dashboard-health-card", entities: ["scene.movie", "button.push", "sensor.power"] });
    card.hass = env;
    document.body.append(card);
    await card.updateComplete;
    const text = card.shadowRoot.textContent ?? "";
    expect(text).toContain("Power Meter");
    expect(text).not.toContain("Movie");
    expect(text).not.toContain("Push");
    card.remove();
  });

  it("colors light rows with the current RGB and only reports color temp in color temp mode", () => {
    const env = hass({
      "light.rgb": entity("light.rgb", "on", { rgb_color: [255, 40, 10] }),
      "light.white": entity("light.white", "on", { rgb_color: [252, 250, 246] }),
      "light.off": entity("light.off", "off", { rgb_color: [255, 0, 0] }),
      "switch.plug": entity("switch.plug", "on", { rgb_color: [255, 0, 0] }),
      "light.warm": entity("light.warm", "on", { brightness: 128, color_temp_kelvin: 3200, color_mode: "color_temp" }),
      "light.rgbmode": entity("light.rgbmode", "on", { brightness: 255, color_temp_kelvin: 3200, color_mode: "rgb", effect: "Sunset" }),
      "light.noffect": entity("light.noffect", "on", { brightness: 255, effect: "none" })
    });
    expect(lightColorStyle(normalized(env, "light.rgb"))).toContain("rgb(255, 40, 10)");
    expect(lightColorStyle(normalized(env, "light.white"))).toBe("");
    expect(lightColorStyle(normalized(env, "light.off"))).toBe("");
    expect(lightColorStyle(normalized(env, "switch.plug"))).toBe("");
    expect(lightReading(env, normalized(env, "light.warm"))).toBe("50% · 3200 K");
    expect(lightReading(env, normalized(env, "light.rgbmode"))).toBe("100% · Sunset");
    expect(lightReading(env, normalized(env, "light.noffect"))).toBe("100%");
  });

  it("shows last run time and enable / stop controls on routine rows", async () => {
    const calls: ServiceCall[] = [];
    const env = hass(
      {
        "automation.away": entity("automation.away", "on", { friendly_name: "Away", last_triggered: new Date(Date.now() - 5 * 60_000).toISOString() }),
        "script.goodnight": entity("script.goodnight", "on", { friendly_name: "Goodnight" }),
        "scene.movie": {
          ...entity("scene.movie", "unknown", { friendly_name: "Movie", entity_id_list: ["light.a", "light.b", "light.c"] }),
          // HA 在场景激活时更新 last_changed，场景面板用它表示「上次激活」。
          last_changed: new Date(Date.now() - 2 * 3_600_000).toISOString()
        }
      },
      {},
      calls
    );
    const trailing = routineTrailing(document.createElement("div"), env);
    // 自动化开着 → 「停用」；脚本运行中 → 「停止」；场景 → 没有行尾动作。
    expect(textOf(trailing(normalized(env, "automation.away")))).toBe("停用");
    expect(textOf(trailing(normalized(env, "script.goodnight")))).toBe("停止");
    expect(textOf(trailing(normalized(env, "scene.movie")))).toBe("");
    expect(routineReading(env, normalized(env, "automation.away"))).toBe("上次触发 5分钟前");
    expect(routineReading(env, normalized(env, "script.goodnight"))).toBe("");
    expect(routineReading(env, normalized(env, "scene.movie"))).toMatch(/^3 个设备 · 上次激活 /);

    const card = document.createElement("yeelight-dashboard-routines-card") as TestDashboardCard;
    card.setConfig({ type: "custom:yeelight-dashboard-routines-card", subtype: "overview", entities: ["automation.away", "script.goodnight", "scene.movie"] });
    card.hass = env;
    document.body.append(card);
    await card.updateComplete;
    expect(card.shadowRoot.textContent).toContain("上次触发 5分钟前");
    // 场景行第二行已经是「上次激活 …」，不再拿动作文案充当状态叠成「激活 · 上次激活 …」。
    const sceneRow = card.shadowRoot.querySelector(".entity-row.domain-scene")!;
    expect(sceneRow.querySelector(".tile-state")).toBeNull();
    expect(sceneRow.querySelector(".tile-reading")?.textContent).toMatch(/^\d+ 个设备 · 上次激活 /);
    // 分区顺序是 场景 → 脚本 → 自动化，所以行尾按钮先出现「停止」再出现「停用」。
    const buttons = Array.from(card.shadowRoot.querySelectorAll<HTMLButtonElement>(".tile-action"));
    expect(buttons.map((button) => button.textContent?.trim())).toEqual(["停止", "停用"]);
    buttons[1]?.click();
    await Promise.resolve();
    expect(calls).toEqual([{ domain: "automation", service: "turn_off", data: {} }]);
    card.remove();
  });

  it("renders an installing state instead of a second install button", () => {
    const env = hass({
      "update.gateway": entity("update.gateway", "on", { friendly_name: "Gateway Update", supported_features: 1, in_progress: true }),
      "update.plain": entity("update.plain", "on", { supported_features: 0 })
    });
    const trailing = updateTrailing(document.createElement("div"), env);
    expect(textOf(trailing(normalized(env, "update.gateway")))).toBe("安装中…");
    expect(textOf(trailing(normalized(env, "update.plain")))).toBe("");
  });

  it("adds hvac action and preset to the climate subtitle when HA provides their labels", async () => {
    const labels: Record<string, string> = {
      "state.climate.hvac_action.heating": "Heating",
      "state.climate.preset_mode.eco": "Eco"
    };
    const env = withRegistry(
      {
        "climate.living": entity("climate.living", "heat", {
          friendly_name: "Living Climate",
          temperature: 24,
          temperature_unit: "°C",
          hvac_action: "heating",
          preset_mode: "eco"
        })
      },
      { localize: (key) => labels[key] ?? key }
    );
    const card = document.createElement("yeelight-dashboard-climate-card") as TestDashboardCard;
    card.setConfig({ type: "custom:yeelight-dashboard-climate-card", entities: ["climate.living"] });
    card.hass = env;
    document.body.append(card);
    await card.updateComplete;
    expect(card.shadowRoot.textContent).toContain("目标 24°C · Heating · Eco");
    card.remove();
  });

  it("formats relative times in the HA language", () => {
    const now = Date.now();
    const zh = hass({});
    expect(relativeTime(zh, new Date(now - 30_000).toISOString())).toBe("现在");
    expect(relativeTime(zh, new Date(now - 5 * 60_000).toISOString())).toBe("5分钟前");
    expect(relativeTime(zh, new Date(now - 3 * 3_600_000).toISOString())).toBe("3小时前");
    expect(relativeTime(zh, new Date(now - 3 * 86_400_000).toISOString())).toMatch(/^\d{1,2}月\d{1,2}日 \d{2}:\d{2}$/);
    expect(relativeTime({ ...zh, locale: { language: "en" } }, new Date(now - 5 * 60_000).toISOString())).toBe("5 minutes ago");
    expect(relativeTime(zh, "not a date")).toBe("");
  });
});
