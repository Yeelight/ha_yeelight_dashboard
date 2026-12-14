import { afterEach, describe, expect, it, vi } from "vitest";

import { applyColorScheme, colorSchemeOf, relativeLuminance, themeChanged, themeSignature } from "../src/shared/styles/scheme";
import { colorTextTokens, dashboardColorTokens } from "../src/shared/styles/tokens";

/** WCAG 对比度：两段 #hex / rgb() 文本。 */
function contrast(foreground: string, background: string): number {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  if (a === undefined || b === undefined) throw new Error(`无法解析颜色：${foreground} / ${background}`);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/** 把不透明前景按 alpha 压在背景上，得到实际呈现在屏幕上的颜色。 */
function over(foreground: string, background: string, alpha: number): string {
  const parse = (color: string) => {
    const digits = color.replace("#", "");
    return [0, 2, 4].map((offset) => parseInt(digits.slice(offset, offset + 2), 16));
  };
  const [r, g, b] = parse(foreground).map((channel, index) => Math.round(channel * alpha + parse(background)[index] * (1 - alpha)));
  return `rgb(${r}, ${g}, ${b})`;
}

/** 易来浅色那一组令牌的定值（主题以后若自己给了 --yl-primary-text，以主题为准，这里只读兜底值）。 */
const lightTokens = /\[data-scheme="light"\]\)\s*\{([^}]*)\}/.exec(colorTextTokens.cssText)?.[1] || "";
const token = (name: string): string => {
  const match = new RegExp(`${name}:\\s*(?:var\\(--yl-primary-text,\\s*)?(#[0-9a-f]{6})`, "i").exec(lightTokens);
  if (!match) throw new Error(`令牌 ${name} 没有定值`);
  return match[1];
};

afterEach(() => vi.restoreAllMocks());

describe("color scheme detection", () => {
  it("computes WCAG relative luminance for the color formats browsers hand back", () => {
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 5);
    expect(relativeLuminance("rgb(27, 30, 37)")).toBeCloseTo(0.0127, 3);
    expect(relativeLuminance("rgba(27, 30, 37, 1)")).toBeCloseTo(0.0127, 3);
    // 透明、空串、还没算出来的值都不算数。
    expect(relativeLuminance("transparent")).toBeUndefined();
    expect(relativeLuminance("")).toBeUndefined();
    expect(relativeLuminance("var(--yl-surface)")).toBeUndefined();
  });

  it("tells a light surface from a dark one", () => {
    expect(colorSchemeOf("rgb(255, 255, 255)")).toBe("light");
    expect(colorSchemeOf("rgb(247, 243, 236)")).toBe("light");
    expect(colorSchemeOf("rgb(36, 40, 50)")).toBe("dark");
    expect(colorSchemeOf("rgba(0, 0, 0, 0)")).toBeUndefined();
  });

  it("marks the card by the real surface color and only brands Yeelight themes", () => {
    const host = document.createElement("div");
    host.attachShadow({ mode: "open" });
    host.shadowRoot!.innerHTML = "<ha-card></ha-card>";
    let surface = "rgb(255, 255, 255)";
    let surfaceToken = "";
    let brandAccent = "#c87e00";
    vi.spyOn(window, "getComputedStyle").mockImplementation((element: Element) => {
      return {
        backgroundColor: element.tagName === "HA-CARD" ? surface : "",
        getPropertyValue: (name: string) => (name === "--yl-accent" ? brandAccent : element.tagName === "HA-CARD" ? surfaceToken : "")
      } as unknown as CSSStyleDeclaration;
    });

    expect(applyColorScheme(host)).toBe("light");
    expect(host.getAttribute("data-scheme")).toBe("light");
    expect(host.getAttribute("data-brand")).toBe("yeelight");

    // 易来深色：卡面变深，令牌跟着换一组。
    surface = "rgb(27, 30, 37)";
    expect(applyColorScheme(host)).toBe("dark");
    expect(host.getAttribute("data-scheme")).toBe("dark");

    // 切到浅色的那一瞬间：背景色还在从深到浅过渡，--yd-surface 已经是新值，以它为准。
    surfaceToken = "#ffffff";
    expect(applyColorScheme(host)).toBe("light");
    expect(host.getAttribute("data-scheme")).toBe("light");
    // --yd-surface 读不出来（通用主题）才退回背景色。
    surfaceToken = "";
    expect(applyColorScheme(host)).toBe("dark");

    // 别的主题没有 --yl-accent：不标品牌，文字级令牌走通用算法。
    brandAccent = "";
    applyColorScheme(host);
    expect(host.hasAttribute("data-brand")).toBe(false);

    // 读不到背景（jsdom、还没挂上）就退回 HA 的深色开关。
    surface = "";
    expect(applyColorScheme(host, { darkMode: true })).toBe("dark");
    expect(applyColorScheme(host, { darkMode: false })).toBe("light");
    expect(applyColorScheme(host)).toBeUndefined();
    expect(host.hasAttribute("data-scheme")).toBe(false);
  });

  it("re-checks the scheme only when the theme actually changes", () => {
    const themes = { darkMode: false, theme: "Yeelight Light" };
    const first = themeSignature({ themes });
    expect(themeChanged(undefined, first)).toBe(true);
    expect(themeChanged(first, themeSignature({ themes }))).toBe(false);
    // 个人资料里换了主题：themes 对象没换，主题名换了也要重新判断。
    expect(themeChanged(first, themeSignature({ themes: { ...themes, theme: "Yeelight Dark" } }))).toBe(true);
    expect(themeChanged(first, themeSignature({ themes, selectedTheme: { theme: "Yeelight Dark", dark: true } }))).toBe(true);
  });
});

describe("text-level color tokens", () => {
  // Yeelight Light / Yeelight Dark 主题里的卡面与内层面。
  const surfaces = { light: ["#ffffff", "#fff7ea", "#f7f3ec"], dark: ["#1b1e25", "#242832"] };

  it("keeps every Yeelight Light text token at 4.5:1 or better on cards and page background", () => {
    const tokens = { primary: token("--yd-primary-text"), good: token("--yd-good-text"), warn: token("--yd-warn-text"), danger: token("--yd-danger-text") };
    for (const [name, color] of Object.entries(tokens)) {
      for (const surface of surfaces.light) {
        expect(contrast(color, surface), `${name} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("keeps every Yeelight Dark text token at 4.5:1 or better on cards and inner surfaces", () => {
    // 深色组：主色 #FFC56D，警告 #FF9A5C，危险 #FF8E8E（易来主题深色那组的定值）。
    const tokens = { primary: "#ffc56d", warn: "#ff9a5c", danger: "#ff8e8e" };
    for (const [name, color] of Object.entries(tokens)) {
      for (const surface of surfaces.dark) {
        expect(contrast(color, surface), `${name} on ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("draws outlines (focus ring, button edge, selected ring) at 3:1 or better in Yeelight Light", () => {
    const edgeAlpha = Number(/--yd-edge:\s*color-mix\(in srgb, var\(--yd-primary-text\) (\d+)%/.exec(colorTextTokens.cssText)?.[1]);
    expect(edgeAlpha).toBeGreaterThan(0);
    for (const surface of surfaces.light) {
      // 描边压在卡面上：按钮底是淡琥珀，选中环贴着卡面。
      expect(contrast(over("#8f5800", surface, edgeAlpha / 100), surface), `edge on ${surface}`).toBeGreaterThanOrEqual(3);
      expect(contrast(over("#8f5800", "#fdf3e4", edgeAlpha / 100), "#fdf3e4"), "edge on the pill fill").toBeGreaterThanOrEqual(3);
    }
    // 实心琥珀底上的字用 --yd-on-accent（深字），不是白字。
    expect(contrast("#1d1b18", "#c87e00")).toBeGreaterThanOrEqual(4.5);
    expect(contrast("#ffffff", "#c87e00")).toBeLessThan(4.5);
  });

  it("splits the selected state (accent) from the lit state (warm)", () => {
    expect(colorTextTokens.cssText).toContain("--yd-selected-color: var(--yd-accent);");
    expect(colorTextTokens.cssText).toContain("--yd-lit-color: var(--yl-warm, var(--yd-accent));");
    expect(dashboardColorTokens.cssText).toContain("--yd-radius-card: var(--ha-card-border-radius, 12px);");
    expect(dashboardColorTokens.cssText).toContain("--yd-radius-panel: 20px;");
  });
});
