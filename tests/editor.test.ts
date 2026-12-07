import { describe, expect, it } from "vitest";

import { EDITOR_TAG, FOLLOW_USER_THEME } from "../src/features/dashboard/config";
import { entity, hass } from "./fixtures";
import "../src/register";

describe("strategy editor", () => {
  it("dispatches HA config-changed events", async () => {
    const editor = document.createElement(EDITOR_TAG) as HTMLElement & {
      setConfig: (config: Record<string, unknown>) => void;
      updateComplete: Promise<boolean>;
      shadowRoot: ShadowRoot;
    };
    editor.setConfig({});
    document.body.append(editor);
    await editor.updateComplete;
    const eventPromise = new Promise<CustomEvent>((resolve) => {
      editor.addEventListener("config-changed", (event) => resolve(event as CustomEvent), { once: true });
    });
    editor.shadowRoot.querySelector("select")!.value = "lighting";
    editor.shadowRoot.querySelector("select")!.dispatchEvent(new Event("change"));
    const event = await eventPromise;
    expect(event.detail.config.profile).toBe("lighting");
    expect(event.detail.config.type).toBe("custom:yeelight-dashboard");
  });

  it("renders localized strategy editor labels", async () => {
    const editor = document.createElement(EDITOR_TAG) as HTMLElement & {
      setConfig: (config: Record<string, unknown>) => void;
      hass: unknown;
      updateComplete: Promise<boolean>;
      shadowRoot: ShadowRoot;
    };
    editor.hass = hass({});
    editor.setConfig({});
    document.body.append(editor);
    await editor.updateComplete;

    expect(editor.shadowRoot.textContent).toContain("模式");
    expect(editor.shadowRoot.textContent).toContain("原生分区");
    expect(editor.shadowRoot.textContent).toContain("场景上限");
    expect(editor.shadowRoot.textContent).not.toContain("Profile");
    expect(editor.shadowRoot.textContent).not.toContain("Scene limit");
  });

  it("applies profile defaults when the HA create dialog switches profile", async () => {
    const editor = document.createElement(EDITOR_TAG) as HTMLElement & {
      setConfig: (config: Record<string, unknown>) => void;
      updateComplete: Promise<boolean>;
      shadowRoot: ShadowRoot;
    };
    editor.setConfig({
      profile: "standard",
      theme: "Yeelight Minimal",
      scope: "yeelight_and_area",
      layout_mode: "sections",
      area_mode: "selected",
      selected_areas: ["living"]
    });
    document.body.append(editor);
    await editor.updateComplete;

    const eventPromise = nextConfigEvent(editor);
    editor.shadowRoot.querySelector("select")!.value = "panel";
    editor.shadowRoot.querySelector("select")!.dispatchEvent(new Event("change"));
    const event = await eventPromise;

    expect(event.detail.config).toMatchObject({
      profile: "panel",
      theme: FOLLOW_USER_THEME,
      scope: "yeelight_and_area",
      layout_mode: "canvas",
      area_mode: "selected",
      selected_areas: ["living"],
      preferences: { density: "compact", scene_limit: 6 },
      views: { health: false, media: false }
    });
  });

  it("offers visual dashboard profile presets that preserve scoped settings", async () => {
    const editor = document.createElement(EDITOR_TAG) as HTMLElement & {
      setConfig: (config: Record<string, unknown>) => void;
      hass: unknown;
      updateComplete: Promise<boolean>;
      shadowRoot: ShadowRoot;
    };
    editor.hass = hass({});
    editor.setConfig({
      profile: "standard",
      area_mode: "selected",
      selected_areas: ["living"],
      layout_overrides: { overview: { "overview.hero": { x: 1, y: 2, w: 12, h: 3 } } }
    });
    document.body.append(editor);
    await editor.updateComplete;

    expect(editor.shadowRoot.textContent).toContain("仪表盘模式预设");
    expect(editor.shadowRoot.textContent).toContain("面向墙面平板和中控屏");
    expect(editor.shadowRoot.textContent).toContain("当前模式");
    expect(editor.shadowRoot.querySelectorAll(".profile-preset").length).toBe(4);

    const eventPromise = nextConfigEvent(editor);
    editor.shadowRoot.querySelector<HTMLButtonElement>("[data-profile='panel']")?.click();
    const event = await eventPromise;

    expect(event.detail.config).toMatchObject({
      profile: "panel",
      theme: FOLLOW_USER_THEME,
      scope: "yeelight_and_area",
      layout_mode: "canvas",
      area_mode: "selected",
      selected_areas: ["living"],
      layout_overrides: { overview: { "overview.hero": { x: 1, y: 2, w: 12, h: 3 } } },
      preferences: { density: "compact", scene_limit: 6 },
      views: { health: false, media: false }
    });
  });

  it("edits views, preferences and selected areas", async () => {
    const editor = document.createElement(EDITOR_TAG) as HTMLElement & {
      setConfig: (config: Record<string, unknown>) => void;
      hass: unknown;
      updateComplete: Promise<boolean>;
      shadowRoot: ShadowRoot;
    };
    editor.hass = hass(
      {},
      {
        areas: [
          { area_id: "living", name: "Living Room" },
          { area_id: "bedroom", name: "Bedroom" }
        ]
      }
    );
    editor.setConfig({ area_mode: "selected" });
    document.body.append(editor);
    await editor.updateComplete;

    const areaEvent = nextConfigEvent(editor);
    checkboxByText(editor.shadowRoot, "Living Room").click();
    expect((await areaEvent).detail.config.selected_areas).toEqual(["living"]);

    const mediaEvent = nextConfigEvent(editor);
    checkboxByText(editor.shadowRoot, "媒体").click();
    expect((await mediaEvent).detail.config.views.media).toBe(false);

    const limitEvent = nextConfigEvent(editor);
    inputByText(editor.shadowRoot, "场景上限").value = "3";
    inputByText(editor.shadowRoot, "场景上限").dispatchEvent(new Event("change"));
    expect((await limitEvent).detail.config.preferences.scene_limit).toBe(3);
  });

  it("edits managed canvas layout overrides as strategy config", async () => {
    const editor = document.createElement(EDITOR_TAG) as HTMLElement & {
      setConfig: (config: Record<string, unknown>) => void;
      hass: unknown;
      updateComplete: Promise<boolean>;
      shadowRoot: ShadowRoot;
    };
    editor.hass = hass(
      { "light.ceiling": entity("light.ceiling", "on") },
      {
        areas: [{ area_id: "living", name: "Living Room" }],
        devices: [{ id: "device-1", area_id: "living", manufacturer: "Yeelight" }],
        entities: [{ entity_id: "light.ceiling", platform: "yeelight_pro", device_id: "device-1" }]
      }
    );
    editor.setConfig({ layout_mode: "canvas", views: { floorplan: false } });
    document.body.append(editor);
    await editor.updateComplete;
    await settlePreview();

    expect(editor.shadowRoot.textContent).toContain("画布布局");
    expect(editor.shadowRoot.textContent).toContain("整页骨架");
    expect(editor.shadowRoot.textContent).toContain("整页预览");
    expect(editor.shadowRoot.textContent).toContain("高级 JSON");
    // 预览里列出这一页真实的卡名，而不是一堆 key。
    expect(editor.shadowRoot.textContent).toContain("家庭概览");
    // 五个骨架都带着各自的说明，_mini 骨架里有真实卡片的占位。
    expect(editor.shadowRoot.querySelectorAll(".layout-preset").length).toBe(5);
    expect(editor.shadowRoot.querySelectorAll(".layout-preset .layout-skeleton > span").length).toBeGreaterThan(5);
    for (const button of editor.shadowRoot.querySelectorAll<HTMLButtonElement>(".layout-preset")) {
      expect(button.disabled).toBe(false);
      expect(button.title).not.toBe("editor.strategy.layout_preset_hint." + button.className);
    }

    // 「主视觉在左」直接落盘：主视觉 8 列、灯卡进右侧 4 列窄栏；只写骨架动到的卡。
    const presetEvent = nextConfigEvent(editor);
    buttonByText(editor.shadowRoot, "主视觉在左").click();
    const presetConfig = (await presetEvent).detail.config as { layout_overrides: Record<string, Record<string, unknown>> };
    expect(Object.keys(presetConfig.layout_overrides.overview).sort()).toEqual(["overview.hero", "overview.lights"]);
    expect(presetConfig.layout_overrides.overview["overview.hero"]).toMatchObject({ x: 0, y: 0, w: 8, h: 5 });
    expect(presetConfig.layout_overrides.overview["overview.lights"]).toMatchObject({ x: 8, y: 0, w: 4, h: 5 });
    await editor.updateComplete;
    await settlePreview();
    expect(editor.shadowRoot.textContent).toContain("整页布局已应用");
    // 落盘后对应骨架按钮高亮（aria-pressed），预览里能看到 8 列的主视觉。
    expect(buttonByText(editor.shadowRoot, "主视觉在左").getAttribute("aria-pressed")).toBe("true");
    expect(buttonByText(editor.shadowRoot, "主视觉在右").getAttribute("aria-pressed")).toBe("false");

    // 单卡微调：草稿里的尺寸回落到这张卡在骨架里的位置（主视觉 8 x 5），而不是一律 12 x 4。
    const formEvent = nextConfigEvent(editor);
    const layoutInputs = layoutNumberInputs(editor.shadowRoot);
    expect(layoutInputs.map((input) => input.value)).toEqual(["0", "0", "8", "5", "0"]);
    changeInput(layoutInputs[0], "1");
    changeInput(layoutInputs[2], "12");
    changeInput(layoutInputs[3], "3");
    buttonByText(editor.shadowRoot, "应用布局").click();
    expect((await formEvent).detail.config.layout_overrides).toEqual({
      overview: {
        "overview.hero": { x: 1, y: 0, w: 12, h: 3, z: 0 },
        "overview.lights": { x: 8, y: 0, w: 4, h: 5, z: 0 }
      }
    });
    await editor.updateComplete;
    await settlePreview();
    expect(editor.shadowRoot.textContent).toContain("布局已应用");
    // 手动改过之后不再等于任何骨架，高亮消失。
    expect(buttonByText(editor.shadowRoot, "主视觉在左").getAttribute("aria-pressed")).toBe("false");
    expect(buttonByText(editor.shadowRoot, "overview · overview.hero")).toBeTruthy();

    // 「移除该卡片布局」只移除当前选中的这一张；之后这一页还有灯卡的覆盖，骨架高亮消失。
    const removeEvent = nextConfigEvent(editor);
    buttonByText(editor.shadowRoot, "移除该卡片布局").click();
    expect((await removeEvent).detail.config.layout_overrides).toEqual({
      overview: { "overview.lights": { x: 8, y: 0, w: 4, h: 5, z: 0 } }
    });
    await editor.updateComplete;
    await settlePreview();
    expect(editor.shadowRoot.textContent).toContain("卡片布局已移除");

    // 「恢复默认布局」清掉这一页的覆盖，与画布里的按钮同一语义；清完按钮自己变灰。
    const resetEvent = nextConfigEvent(editor);
    buttonByText(editor.shadowRoot, "恢复默认布局").click();
    expect((await resetEvent).detail.config.layout_overrides).toBeUndefined();
    await editor.updateComplete;
    await settlePreview();
    expect(editor.shadowRoot.textContent).toContain("布局已重置");
    expect(buttonByText(editor.shadowRoot, "恢复默认布局").disabled).toBe(true);
    // 清完之后表单里显示这张卡真实的默认摆位（主视觉 12 x 5 在左上角），而不是空白的 12 x 4。
    expect(layoutNumberInputs(editor.shadowRoot).map((input) => input.value)).toEqual(["0", "0", "12", "5", "0"]);
    // 用户正在输入的数字不会被迟到的预览重算覆盖。
    changeInput(layoutNumberInputs(editor.shadowRoot)[1], "2");
    editor.hass = hass({ "light.ceiling": entity("light.ceiling", "on") }, { areas: [{ area_id: "living", name: "Living Room" }] });
    await editor.updateComplete;
    await settlePreview();
    expect(layoutNumberInputs(editor.shadowRoot)[1].value).toBe("2");

    const layoutEvent = nextConfigEvent(editor);
    const textarea = editor.shadowRoot.querySelector("textarea");
    if (!textarea) throw new Error("layout overrides textarea not found");
    textarea.value = JSON.stringify({ overview: { "overview.hero": { x: 1, y: 2, w: 12, h: 3 } } });
    textarea.dispatchEvent(new Event("change"));

    expect((await layoutEvent).detail.config.layout_overrides).toEqual({
      overview: {
        "overview.hero": { x: 1, y: 2, w: 12, h: 3 }
      }
    });

    textarea.value = "{";
    textarea.dispatchEvent(new Event("change"));
    await editor.updateComplete;
    expect(editor.shadowRoot.textContent).toContain("JSON 格式无效");
  });

  it("disables page skeletons until the page's cards are known", async () => {
    // 没有 hass 就拿不到这一页的卡：骨架按钮禁用并说明原因，单卡表单仍可用。
    const editor = document.createElement(EDITOR_TAG) as HTMLElement & {
      setConfig: (config: Record<string, unknown>) => void;
      hass: unknown;
      updateComplete: Promise<boolean>;
      shadowRoot: ShadowRoot;
    };
    editor.setConfig({ layout_mode: "canvas" });
    document.body.append(editor);
    await editor.updateComplete;

    expect(editor.shadowRoot.textContent).toContain("还没拿到这一页的卡片");
    for (const button of editor.shadowRoot.querySelectorAll<HTMLButtonElement>(".layout-preset")) expect(button.disabled).toBe(true);
    expect(buttonByText(editor.shadowRoot, "恢复默认布局").disabled).toBe(true);
    // 拿不到卡片的默认尺寸时表单回落到画布的通用兜底 6 x 4。
    expect(layoutNumberInputs(editor.shadowRoot).map((input) => input.value)).toEqual(["0", "0", "6", "4", "0"]);
    // 用户正在输入的数字不会被迟到的预览重算覆盖。
    changeInput(layoutNumberInputs(editor.shadowRoot)[1], "2");
    editor.hass = hass({ "light.ceiling": entity("light.ceiling", "on") }, { areas: [{ area_id: "living", name: "Living Room" }] });
    await editor.updateComplete;
    await settlePreview();
    expect(layoutNumberInputs(editor.shadowRoot)[1].value).toBe("2");
    const applied = nextConfigEvent(editor);
    const inputs = layoutNumberInputs(editor.shadowRoot);
    changeInput(inputs[2], "12");
    changeInput(inputs[3], "4");
    buttonByText(editor.shadowRoot, "应用布局").click();
    // 用户改过的「上 2」原样落盘。
    expect((await applied).detail.config.layout_overrides).toEqual({
      overview: { "overview.hero": { x: 0, y: 2, w: 12, h: 4, z: 0 } }
    });
  });

  it("shows a non-blocking notice when Yeelight themes are missing", async () => {
    const editor = document.createElement(EDITOR_TAG) as HTMLElement & {
      setConfig: (config: Record<string, unknown>) => void;
      hass: unknown;
      updateComplete: Promise<boolean>;
      shadowRoot: ShadowRoot;
    };
    editor.hass = { ...hass({}), themes: { themes: { default: {} } } };
    editor.setConfig({ theme: "Yeelight Panel" });
    document.body.append(editor);
    await editor.updateComplete;

    expect(editor.shadowRoot.textContent).toContain("易来主题还没准备好");
  });

  it("offers follow-user-theme as the first theme option, in the user's words", async () => {
    const editor = document.createElement(EDITOR_TAG) as HTMLElement & {
      setConfig: (config: Record<string, unknown>) => void;
      hass: unknown;
      updateComplete: Promise<boolean>;
      shadowRoot: ShadowRoot;
    };
    // 易来主题一个都没装：跟随用户主题照样能选，选上也不提示主题缺失。
    editor.hass = { ...hass({}), themes: { themes: { default: {} } } };
    editor.setConfig({ theme: "Yeelight Panel" });
    document.body.append(editor);
    await editor.updateComplete;

    const themeSelect = [...editor.shadowRoot.querySelectorAll("label")].find((label) => label.querySelector("span")?.textContent === "主题")!.querySelector("select")!;
    const options = [...themeSelect.querySelectorAll("option")];
    expect(options[0].value).toBe("backend-selected");
    expect(options[0].textContent).toBe("跟随用户主题");
    expect(options.map((option) => option.textContent)).toEqual(expect.arrayContaining(["Yeelight Light", "Yeelight Dark", "Yeelight Panel", "Yeelight Minimal"]));

    const changed = nextConfigEvent(editor);
    themeSelect.value = "backend-selected";
    themeSelect.dispatchEvent(new Event("change"));
    expect((await changed).detail.config).toMatchObject({ theme: "backend-selected" });
    await editor.updateComplete;
    expect(editor.shadowRoot.textContent).not.toContain("易来主题还没准备好");
  });

  it("names follow-user-theme in the profile presets instead of printing its raw value", async () => {
    const editor = document.createElement(EDITOR_TAG) as HTMLElement & {
      setConfig: (config: Record<string, unknown>) => void;
      hass: unknown;
      updateComplete: Promise<boolean>;
      shadowRoot: ShadowRoot;
    };
    editor.hass = hass({});
    editor.setConfig({});
    document.body.append(editor);
    await editor.updateComplete;
    // 标准档 / 进阶档的预设说明里写的是「跟随用户主题」，不是 backend-selected。
    expect(editor.shadowRoot.textContent).toContain("跟随用户主题");
    expect(editor.shadowRoot.textContent).not.toContain("backend-selected");
  });

  it("does not warn when the selected Yeelight theme is exposed by HA", async () => {
    const editor = document.createElement(EDITOR_TAG) as HTMLElement & {
      setConfig: (config: Record<string, unknown>) => void;
      hass: unknown;
      updateComplete: Promise<boolean>;
      shadowRoot: ShadowRoot;
    };
    editor.hass = { ...hass({}), themes: { themes: { "Yeelight Panel": {}, default: {} } } };
    editor.setConfig({ theme: "Yeelight Panel" });
    document.body.append(editor);
    await editor.updateComplete;

    expect(editor.shadowRoot.textContent).not.toContain("Home Assistant 当前未暴露易来主题");
  });
});

function nextConfigEvent(element: HTMLElement): Promise<CustomEvent> {
  return new Promise((resolve) => element.addEventListener("config-changed", (event) => resolve(event as CustomEvent), { once: true }));
}

function checkboxByText(root: ShadowRoot, text: string): HTMLInputElement {
  const label = [...root.querySelectorAll("label")].find((item) => item.textContent?.includes(text));
  const input = label?.querySelector<HTMLInputElement>("input[type='checkbox']");
  if (!input) throw new Error(`checkbox not found: ${text}`);
  return input;
}

function inputByText(root: ShadowRoot, text: string): HTMLInputElement {
  const label = [...root.querySelectorAll("label")].find((item) => item.querySelector("span")?.textContent?.trim() === text || item.textContent?.includes(text));
  const input = label?.querySelector<HTMLInputElement>("input");
  if (!input) throw new Error(`input not found: ${text}`);
  return input;
}

function layoutNumberInputs(root: ShadowRoot): HTMLInputElement[] {
  const inputs = [...root.querySelectorAll<HTMLInputElement>(".layout-grid input[type='number']")];
  if (inputs.length < 5) throw new Error("layout number inputs not found");
  return inputs;
}

function changeInput(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("change"));
}

function buttonByText(root: ShadowRoot, text: string): HTMLButtonElement {
  const button = [...root.querySelectorAll("button")].find((item) => item.textContent?.trim() === text || item.querySelector(".layout-preset-label")?.textContent?.trim() === text);
  if (!button) throw new Error(`button not found: ${text}`);
  return button;
}

/** 预览的卡是异步从策略取的：等它落定（最多 1s），否则断言会抢在 requestUpdate 之前。 */
async function settlePreview(): Promise<void> {
  for (let i = 0; i < 50; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    await Promise.resolve();
  }
}
