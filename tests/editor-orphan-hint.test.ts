import { describe, expect, it } from "vitest";

import { renderSidePanel, type SideHandlers, type SideState } from "../src/features/floorplan/editor/side-render";

const ROOM = { id: "r1", name: "客厅", points: [
  [0, 0],
  [4, 0],
  [4, 3],
  [0, 3]
] };
const DOC = {
  version: 1,
  unit: "m",
  floors: [
    {
      id: "f1",
      name: "1 层",
      rooms: [ROOM],
      doors: [{ id: "d-1", at: [2, 0], width: 0.9 }],
      windows: [{ id: "w-1", at: [4, 1.5], width: 1.2 }]
    }
  ]
};

function sideState(selection: SideState["selection"], orphaned: boolean): SideState {
  return {
    doc: DOC,
    activeFloorId: "f1",
    floorRooms: DOC.floors[0].rooms,
    selection,
    multiSelection: [],
    entities: [],
    entityFilters: new Map(),
    areaNames: new Map(),
    roomAreaId: null,
    labelScales: { room: 1, furniture: 1, fixture: 1 },
    orphaned
  } as unknown as SideState;
}

const handlers = {} as unknown as SideHandlers;
/** 把模板连同嵌套的子模板拼成纯文本（事件处理函数、nothing 都跳过）。 */
function text(template: unknown): string {
  if (typeof template === "string") return template;
  if (Array.isArray(template)) return template.map(text).join("");
  if (template && typeof template === "object" && "strings" in template && "values" in template) {
    const { strings, values } = template as { strings: ReadonlyArray<string>; values: unknown[] };
    return strings.reduce((out, chunk, index) => out + chunk + (index < values.length ? text(values[index]) : ""), "");
  }
  return "";
}

describe("编辑器侧栏：离墙的门窗", () => {
  it("选中的门不在墙上时，面板第一段说明原因和补救办法", () => {
    const panel = renderSidePanel(sideState({ kind: "door", floorId: "f1", id: "d-1" }, true), handlers);
    const strings = text(panel);
    expect(strings).toContain("这扇门不在任何墙上，仪表盘上不会显示");
    expect(strings).toContain("拖到墙边会自动吸附回去");
  });

  it("窗用同一段提示，只是量词跟着变", () => {
    const panel = renderSidePanel(sideState({ kind: "window", floorId: "f1", id: "w-1" }, true), handlers);
    expect(text(panel)).toContain("这扇窗不在任何墙上");
  });

  it("门窗好好地在墙上时不出现这段提示", () => {
    const panel = renderSidePanel(sideState({ kind: "door", floorId: "f1", id: "d-1" }, false), handlers);
    expect(text(panel)).not.toContain("不在任何墙上");
  });
});
