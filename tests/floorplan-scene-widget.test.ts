import { describe, expect, it } from "vitest";

import "../src/register";
import { WIDGET_LAYER_TAG, widgetLayerStyles } from "../src/features/floorplan/components/placed-widget-layer";
import { entity, hass } from "./fixtures";

type Layer = HTMLElement & {
  hass: unknown;
  widgets: unknown[];
  updateComplete: Promise<boolean>;
};

const SCENES_WIDGET = {
  id: "scenes",
  type: "scenes",
  size: "m",
  views: ["2d", "3d"],
  anchor: { kind: "dock", dock: "bottom-left", order: 0 }
};

async function mountScenes(names: string[]): Promise<Layer> {
  const states = Object.fromEntries(
    names.map((name, index) => [`scene.s${index}`, entity(`scene.s${index}`, "unknown", { friendly_name: name })])
  );
  const layer = document.createElement(WIDGET_LAYER_TAG) as Layer;
  layer.hass = hass(states);
  layer.widgets = [SCENES_WIDGET];
  document.body.append(layer);
  await layer.updateComplete;
  return layer;
}

describe("scene widget on the floorplan", () => {
  it("lays the chips out in a grid of their own instead of on the widget shell", async () => {
    const layer = await mountScenes(["观影模式", "回家模式", "睡眠模式", "晚安"]);
    const style = widgetLayerStyles.cssText;
    // 挂件外壳带着类型标记 fw-scenes：两列栅格的规则一旦也落在它身上，标题和内容就被排成左右两列，
    // 按钮被挤成只剩图标的圆点，场景名一个字都看不见。
    expect(style).toMatch(/\.fw-chips\s*\{[^}]*grid-template-columns/);
    // 手机竖屏：挂件层整体排到画布下方、单列铺满（卡内仍是两列按钮），不再给按钮阵列单独改单列
    expect(style).toMatch(/:host\(\[data-compact\]\)\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
    expect(style).not.toMatch(/:host\(\[data-compact\]\) \.fw-chips/);
    expect(style).not.toMatch(/\.fw-scenes\s*\{/);

    const shell = layer.shadowRoot?.querySelector("section.fw");
    expect(shell?.classList.contains("fw-scenes")).toBe(true);
    const chips = [...(shell?.querySelectorAll(".fw-body > .fw-chips > .fw-chip") ?? [])];
    expect(chips.map((chip) => chip.textContent?.trim())).toEqual(["观影模式", "回家模式", "睡眠模式", "晚安"]);
    layer.remove();
  });

  it("keeps the base placement rules that a batch style rewrite once deleted", () => {
    const css = widgetLayerStyles.cssText.replace(/\s+/g, " ");
    // 2026-12-06 的回归：改窄屏规则时把基础 `.fw { … }` 整段删掉了，桌面与平板上挂件全塌在画布左上角，点不了也拖不了。
    const base = css.slice(css.indexOf(".fw {"), css.indexOf(".fw[data-placed]"));
    expect(base).toContain("position: absolute");
    expect(base).toContain("pointer-events: auto");
    expect(base).toContain("visibility: hidden");
    expect(css).toContain(".fw[data-placed] { visibility: visible; }");
    expect(css).toContain("position: relative");
  });

  it("lets the weather line wrap instead of spilling out of the widget", () => {
    const css = widgetLayerStyles.cssText.replace(/\s+/g, " ");
    // 温度带上单位、再加「示例」标记以后一行放不下（实测内容 262px、挂件内容区 190px），
    // 最高 / 最低那一截从挂件卡片里溢出去。允许换行后它掉到第二行。
    const now = css.slice(css.indexOf(".fw-now {"), css.indexOf(".fw-now > ha-icon"));
    expect(now).toContain("flex-wrap: wrap");
  });
});
