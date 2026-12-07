import { describe, expect, it } from "vitest";

import {
  CONFIG_SCHEMA_VERSION,
  FOLLOW_USER_THEME,
  STRATEGY_CONFIG_TYPE,
  normalizeConfig,
  normalizeTheme,
  THEME_OPTIONS
} from "../src/features/dashboard/config";

describe("strategy config", () => {
  it("keeps the HA strategy YAML type in normalized config", () => {
    expect(normalizeConfig()).toMatchObject({ type: STRATEGY_CONFIG_TYPE });
    expect(normalizeConfig({ type: "wrong", profile: "lighting" } as Parameters<typeof normalizeConfig>[0])).toMatchObject({
      type: STRATEGY_CONFIG_TYPE,
      profile: "lighting"
    });
  });

  it("applies profile defaults without losing explicit overrides", () => {
    expect(normalizeConfig({ profile: "panel" })).toMatchObject({
      theme: FOLLOW_USER_THEME,
      layout_mode: "canvas",
      views: { health: false }
    });
    expect(normalizeConfig({ profile: "lighting" })).toMatchObject({
      // 灯景档与 standard 同一范围规则：易来实体 + 已分配区域的实体，不再钉死「仅易来」把灯全过滤掉。
      scope: "yeelight_and_area",
      preferences: { show_non_yeelight_entities: false, scene_limit: 6 },
      views: { media: false }
    });
    // 已经存过的显式范围照存不误：换档位的默认值不能把用户手选的范围改掉。
    expect(normalizeConfig({ profile: "lighting", scope: "yeelight_only" }).scope).toBe("yeelight_only");
    expect(normalizeConfig({ profile: "panel", layout_mode: "sections", views: { health: true } } as Parameters<typeof normalizeConfig>[0])).toMatchObject({
      layout_mode: "sections",
      views: { health: true }
    });
  });

  it("normalizes selected areas and preference values", () => {
    const config = normalizeConfig({
      selected_areas: ["living", "living", "", 5 as unknown as string],
      preferences: { density: "invalid", show_offline: "yes", scene_limit: 99 }
    } as unknown as Parameters<typeof normalizeConfig>[0]);

    expect(config.selected_areas).toEqual(["living"]);
    expect(config.preferences).toMatchObject({ density: "comfortable", show_offline: true, scene_limit: 24 });
  });

  it("normalizes managed canvas layout overrides", () => {
    const config = normalizeConfig({
      layout_overrides: {
        overview: {
          "overview.hero": { x: 0.4, y: 1.6, w: 12, h: 3, z: "2" },
          empty: {},
          invalid: { x: "nope" }
        },
        unknown: {
          ignored: { x: 1 }
        }
      }
    } as unknown as Parameters<typeof normalizeConfig>[0]);

    expect(config.layout_overrides).toEqual({
      overview: {
        "overview.hero": { x: 0, y: 2, w: 12, h: 3, z: 2 }
      }
    });
  });

  it("moves canvas overrides of retired recipe cards onto the card that replaced them", () => {
    // 配方收敛：lighting.status / routines.quick / health.updates 等卡不再生成，用户摆过的位置要跟着搬到新卡上，
    // 新卡已经有位置时保留新键，不被旧键覆盖。
    const config = normalizeConfig({
      layout_overrides: {
        lighting: {
          "lighting.status": { x: 0, y: 0, w: 6, h: 4 },
          "lighting.native.light": { x: 6, y: 0, w: 6, h: 1 },
          "lighting.rooms": { x: 6, y: 1, w: 6, h: 4 }
        },
        routines: { "routines.quick": { x: 0, y: 0, w: 12, h: 4 }, "routines.scripts": { x: 0, y: 4, w: 6, h: 2 } },
        health: { "health.security_alarm": { x: 0, y: 0, w: 6, h: 3 }, "health.security": { x: 6, y: 0, w: 6, h: 3 } }
      }
    } as unknown as Parameters<typeof normalizeConfig>[0]);

    expect(config.layout_overrides).toEqual({
      lighting: {
        "lighting.overview": { x: 0, y: 0, w: 6, h: 4 },
        "lighting.rooms": { x: 6, y: 1, w: 6, h: 4 }
      },
      routines: { "routines.summary": { x: 0, y: 0, w: 12, h: 4 } },
      health: { "health.security": { x: 6, y: 0, w: 6, h: 3 } }
    });
  });
  it("migrates the legacy Yeelight Minimal default to the profile default theme", () => {
    // schema 1 存下来的 Minimal 是旧默认值而不是用户手选：升级时必须改写，
    // 否则 darkMode=false 时 HA 会套 Minimal 的浅色分支把仪表盘刷成白底。
    expect(normalizeConfig({ theme: "Yeelight Minimal" })).toMatchObject({
      theme: FOLLOW_USER_THEME,
      schema_version: CONFIG_SCHEMA_VERSION
    });
    expect(
      normalizeConfig({ profile: "advanced", theme: "Yeelight Minimal" } as Parameters<typeof normalizeConfig>[0])
    ).toMatchObject({ theme: FOLLOW_USER_THEME, schema_version: CONFIG_SCHEMA_VERSION });
    // 已经是新 schema 的配置里 Minimal 是用户主动选的，必须原样保留。
    expect(
      normalizeConfig({
        theme: "Yeelight Minimal",
        schema_version: CONFIG_SCHEMA_VERSION
      } as Parameters<typeof normalizeConfig>[0])
    ).toMatchObject({ theme: "Yeelight Minimal" });
    // 其它主题从来没做过默认值，一律不动。
    expect(normalizeConfig({ theme: "Yeelight Light" })).toMatchObject({ theme: "Yeelight Light" });
  });

  it("defaults every profile to a theme that survives darkMode=false", () => {
    for (const profile of ["standard", "lighting", "panel", "advanced"] as const) {
      expect(normalizeConfig({ profile }).theme).not.toBe("Yeelight Minimal");
    }
    expect(normalizeConfig({ schema_version: 1 } as Parameters<typeof normalizeConfig>[0])).toMatchObject({
      theme: FOLLOW_USER_THEME,
      schema_version: CONFIG_SCHEMA_VERSION
    });
  });

  it("normalizes follow-user-theme values and their aliases", () => {
    // 不写、空串、大小写与下划线变体、口语化的 follow / user / default 都归到同一个取值。
    for (const value of [undefined, "", "  ", "backend-selected", "Backend-Selected", "backend_selected", "follow", "Follow-User", "user", "default"]) {
      expect(normalizeTheme(value)).toBe(FOLLOW_USER_THEME);
    }
    // 显式主题原样保留（首尾空白去掉）。
    expect(normalizeTheme(" Yeelight Light ")).toBe("Yeelight Light");
    // 空值回落到调用方给的默认主题（纯函数，认调用方传什么）。
    expect(normalizeTheme("", "Yeelight Light")).toBe("Yeelight Light");
    expect(normalizeTheme("backend-selected", "Yeelight Light")).toBe("Yeelight Light");
  });

  it("migrates the hard-coded Yeelight Dark default to follow-user-theme", () => {
    // schema 2 / 3 时期 standard 与 advanced 把 Yeelight Dark 一并写进了 storage：
    // 用户在个人资料里切到浅色后就成了「浅色侧栏 + 深色内容」，升级后改跟随用户。
    for (const profile of ["standard", "advanced"] as const) {
      expect(normalizeConfig({ profile, theme: "Yeelight Dark", schema_version: 3 })).toMatchObject({ theme: FOLLOW_USER_THEME });
      expect(normalizeConfig({ profile, theme: "Yeelight Dark" })).toMatchObject({ theme: FOLLOW_USER_THEME });
    }
    // 已经是新 schema 的配置里 Yeelight Dark 是用户手选的，保留。
    expect(normalizeConfig({ theme: "Yeelight Dark", schema_version: CONFIG_SCHEMA_VERSION })).toMatchObject({ theme: "Yeelight Dark" });
    // 灯景 / 面板档从没把 Yeelight Dark 当默认值，不动。
    expect(normalizeConfig({ profile: "lighting", theme: "Yeelight Dark", schema_version: 3 })).toMatchObject({ theme: "Yeelight Dark" });
  });

  it("migrates the lighting and panel profile themes that older schemas wrote into storage", () => {
    // schema 1–3 时期灯景档写死 Yeelight Light、面板档写死 Yeelight Panel：同样是默认值而不是用户手选，
    // 升级后改跟随用户主题，用户在个人资料里切浅色时整页一起变。
    expect(normalizeConfig({ profile: "lighting", theme: "Yeelight Light", schema_version: 3 })).toMatchObject({ theme: FOLLOW_USER_THEME });
    expect(normalizeConfig({ profile: "lighting", theme: "Yeelight Light" })).toMatchObject({ theme: FOLLOW_USER_THEME });
    expect(normalizeConfig({ profile: "panel", theme: "Yeelight Panel", schema_version: 3 })).toMatchObject({ theme: FOLLOW_USER_THEME });
    // 已经是新 schema 的配置里这两个主题是用户手选的，保留。
    expect(
      normalizeConfig({ profile: "panel", theme: "Yeelight Panel", schema_version: CONFIG_SCHEMA_VERSION })
    ).toMatchObject({ theme: "Yeelight Panel" });
    // 一个档位的旧默认值出现在另一个档位上，说明是手选的，不动。
    expect(normalizeConfig({ profile: "lighting", theme: "Yeelight Panel", schema_version: 3 })).toMatchObject({ theme: "Yeelight Panel" });
  });

  it("defaults every profile to follow-user-theme and offers it first", () => {
    expect(normalizeConfig({ profile: "lighting" }).theme).toBe(FOLLOW_USER_THEME);
    expect(normalizeConfig({ profile: "panel" }).theme).toBe(FOLLOW_USER_THEME);
    expect(normalizeConfig({ profile: "standard" }).theme).toBe(FOLLOW_USER_THEME);
    expect(normalizeConfig({ profile: "advanced" }).theme).toBe(FOLLOW_USER_THEME);
    expect(THEME_OPTIONS[0]).toBe(FOLLOW_USER_THEME);
    expect(THEME_OPTIONS).toEqual(expect.arrayContaining(["Yeelight Light", "Yeelight Dark", "Yeelight Panel"]));
  });
});

