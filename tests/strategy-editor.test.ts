import { afterEach, describe, expect, it } from "vitest";

import { YeelightDashboardStrategyEditor } from "../src/features/dashboard/options/editor";
import { hass } from "./fixtures";

const TAG = "yeelight-dashboard-strategy-editor-for-test";

type Editor = HTMLElement & { hass?: unknown; setConfig(config: Record<string, unknown>): void; updateComplete: Promise<boolean> };

if (!customElements.get(TAG)) customElements.define(TAG, YeelightDashboardStrategyEditor);
const create = () => document.createElement(TAG) as Editor;

afterEach(() => {
  document.body.innerHTML = "";
});

describe("dashboard strategy editor", () => {
  it("keeps the number input and the saved preference in sync when the typed value is out of range or cleared", async () => {
    const editor = create();
    editor.hass = hass({});
    editor.setConfig({ type: "custom:yeelight-dashboard-strategy", profile: "standard", preferences: { scene_limit: 8 } });
    document.body.append(editor);
    await editor.updateComplete;
    const events: Array<Record<string, unknown>> = [];
    editor.addEventListener("config-changed", (event) => events.push((event as CustomEvent).detail.config));

    const input = editor.shadowRoot!.querySelector<HTMLInputElement>('input[type="number"]')!;
    expect(input.value).toBe("8");

    // 超出上限：保存的是收回到 24 的值，输入框也写成 24，不会停在 99。
    input.value = "99";
    input.dispatchEvent(new Event("change"));
    await editor.updateComplete;
    expect((events.at(-1)!.preferences as Record<string, unknown>).scene_limit).toBe(24);
    expect(input.value).toBe("24");

    // 清空：保留原来的值并写回输入框，不会悄悄存成下限 1。
    input.value = "";
    input.dispatchEvent(new Event("change"));
    await editor.updateComplete;
    expect((events.at(-1)!.preferences as Record<string, unknown>).scene_limit).toBe(24);
    expect(input.value).toBe("24");

    // 正常范围：按输入保存。
    input.value = "5";
    input.dispatchEvent(new Event("change"));
    await editor.updateComplete;
    expect((events.at(-1)!.preferences as Record<string, unknown>).scene_limit).toBe(5);
    expect(input.value).toBe("5");
  });
});
