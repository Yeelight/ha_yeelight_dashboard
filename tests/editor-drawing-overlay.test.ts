import { describe, expect, it } from "vitest";

import { renderEditorCanvas, type CanvasHandlers, type CanvasState } from "../src/features/floorplan/editor/canvas-render";
import { floorplanEditorStyles } from "../src/features/floorplan/editor/panel.styles";

/**
 * 画房间时的边长标注。
 *
 * 画布 svg 的 viewBox 是米制（1 个用户单位 = 1 米），样式表里写 `3px` 的描边就是 3 米。
 * `.edge-length` 的光晕描边曾漏掉 vector-effect: non-scaling-stroke：画房间点到第二个点，
 * 字形尖角甩出米级长刺，画布右侧糊出一整块实心楔形（用户截图里的「白色箭头」）。
 */

/** 把模板连同嵌套的子模板拼成纯文本（事件处理函数、nothing 都跳过）。 */
function flatten(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(flatten).join("");
  if (typeof value === "object") {
    const template = value as { strings?: readonly string[]; values?: readonly unknown[] };
    if (Array.isArray(template.strings) && Array.isArray(template.values)) {
      return template.strings.reduce((text, chunk, index) => text + chunk + flatten(template.values?.[index]), "");
    }
  }
  return "";
}

type CssRule = { selector: string; declarations: string };

/** 把样式表拆成规则；@media 之类的嵌套块按块内规则展开，注释先剥掉。 */
function rulesOf(css: string): CssRule[] {
  const rules: CssRule[] = [];
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const walk = (block: string): void => {
    let index = 0;
    while (index < block.length) {
      const open = block.indexOf("{", index);
      if (open < 0) break;
      const prelude = block.slice(index, open).trim();
      let depth = 1;
      let cursor = open + 1;
      while (cursor < block.length && depth > 0) {
        if (block[cursor] === "{") depth += 1;
        else if (block[cursor] === "}") depth -= 1;
        cursor += 1;
      }
      const body = block.slice(open + 1, cursor - 1);
      if (prelude.startsWith("@")) walk(body);
      else rules.push({ selector: prelude, declarations: body });
      index = cursor;
    }
  };
  walk(text);
  return rules;
}

function declaration(declarations: string, property: string): string | undefined {
  return new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`).exec(declarations)?.[1]?.trim();
}

/** 字面 Npx（不是 var()/calc()）且 N ≥ 1：作者把它当屏幕像素用，米制画布上必须声明屏幕恒定。 */
function screenPxStrokeWidth(declarations: string): number | null {
  const value = declaration(declarations, "stroke-width");
  const match = value ? /^(\d+(?:\.\d+)?)px$/.exec(value) : null;
  return match && Number(match[1]) >= 1 ? Number(match[1]) : null;
}

const NON_SCALING = "vector-effect: non-scaling-stroke";

function canvasState(drawingPoints: CanvasState["drawingPoints"], snapPoint: CanvasState["snapPoint"] = null): CanvasState {
  return {
    layer: null,
    image: null,
    imageOpacity: 1,
    drawingPoints,
    calibrationPts: null,
    selectedRoomId: null,
    selectedFixture: null,
    labelScale: 1,
    labelMode: "full",
    litRooms: new Set<string>(),
    labelScales: { room: 1, furniture: 1, fixture: 1 },
    view: { x: -0.46, y: -1.47, w: 14.09, h: 13.49 },
    zoomPercent: 100,
    panning: false,
    spaceHeld: false,
    pxPerMeter: 63,
    snapPoint,
    hint: null,
    empty: false,
    analyzeReady: false,
    tool: "room",
    multiSelection: [],
    marquee: null,
    alignGuide: null,
    sceneBounds: null,
    placePreview: null
  };
}

const NOOP_HANDLERS = new Proxy({} as Record<string, unknown>, { get: () => () => {} }) as unknown as CanvasHandlers;

const EDGE_LENGTH = /<text class="edge-length" x=([\d.-]+) y=([\d.-]+)\s+style=font-size:([\d.]+)px>([^<]+)<\/text>/g;

function edgeLabels(drawingPoints: CanvasState["drawingPoints"], snapPoint: CanvasState["snapPoint"] = null) {
  const html = flatten(renderEditorCanvas(canvasState(drawingPoints, snapPoint), NOOP_HANDLERS));
  return {
    html,
    labels: [...html.matchAll(EDGE_LENGTH)].map((match) => ({ x: Number(match[1]), y: Number(match[2]), fontSize: Number(match[3]), text: match[4] }))
  };
}

describe("画房间的边长标注（图 4：点第二个点后画布糊出一大块实心楔形）", () => {
  it(".edge-length 的光晕描边是屏幕恒定的：米制画布上 3px 就是 3 米", () => {
    const rule = rulesOf(floorplanEditorStyles.cssText).find((item) => item.selector === ".edge-length");
    expect(rule, "样式表里必须有 .edge-length 规则").toBeDefined();
    // 字号由渲染层换算成米制（约 11 屏幕像素），光晕却写成 3px：没有 non-scaling-stroke 就是 3 米宽的白描边。
    expect(rule!.declarations).toContain(NON_SCALING);
    // 默认 miter 拼接会在字形尖角甩出尖刺，与 .fixture-label / .room-label 同样用圆角拼接。
    expect(declaration(rule!.declarations, "stroke-linejoin")).toBe("round");
  });

  it("样式表里凡按屏幕像素写的描边宽度（≥1px 字面值）都声明了 non-scaling-stroke", () => {
    const rules = rulesOf(floorplanEditorStyles.cssText);
    // 复合选择器（如 .room-poly.selected）的描边落在同一元素上，基类规则已声明的屏幕恒定会一起生效。
    const nonScalingClasses = new Set(
      rules.filter((rule) => /^\.[\w-]+$/.test(rule.selector) && rule.declarations.includes(NON_SCALING))
        .map((rule) => rule.selector.slice(1))
    );
    const offenders: string[] = [];
    for (const rule of rules) {
      if (screenPxStrokeWidth(rule.declarations) === null || rule.declarations.includes(NON_SCALING)) continue;
      const covered = rule.selector.split(",").every((alternative) =>
        alternative.split(/[>+~\s]+/).some((compound) => [...compound.matchAll(/\.([\w-]+)/g)].some((match) => nonScalingClasses.has(match[1])))
      );
      if (!covered) offenders.push(`${rule.selector} { ${declaration(rule.declarations, "stroke-width")} }`);
    }
    expect(offenders, "画布 viewBox 是米制：≥1px 的字面描边宽度不带 vector-effect: non-scaling-stroke 就是几米宽").toEqual([]);
  });

  it("点第二个点才出第一条边长，每条边一条，标在边的中点且字号是米制", () => {
    expect(edgeLabels([[13.45, 3]]).labels).toEqual([]);
    expect(edgeLabels([]).html).not.toContain("drawing-line");

    const two = edgeLabels([
      [13.45, 3],
      [13.45, 9]
    ]);
    expect(two.labels).toEqual([{ x: 13.45, y: 6 - (11 / 63) * 0.9, fontSize: 11 / 63, text: "6 m" }]);
    expect(two.html).toContain('<polyline class="drawing-line" points=13.45,3 13.45,9></polyline>');
    // 字号按每米像素数换算成米制（63 px/m 时约 0.17 米 = 11 屏幕像素），不能是 CSS 默认的 16 米。
    expect(two.labels[0].fontSize).toBeGreaterThan(0.1);
    expect(two.labels[0].fontSize * 63).toBeCloseTo(11, 5);

    const three = edgeLabels([
      [0, 0],
      [3, 0],
      [3, 4]
    ]);
    expect(three.labels.map((label) => label.text)).toEqual(["3 m", "4 m"]);
    expect(three.labels.map((label) => label.x)).toEqual([1.5, 3]);

    const snapped = edgeLabels(
      [
        [0, 0],
        [3, 0]
      ],
      [3, 2]
    );
    expect(snapped.html).toMatch(/<line class="snap-line" x1=3 y1=0 x2=3 y2=2><\/line>/);
  });
});
