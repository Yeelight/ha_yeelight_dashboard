import { describe, expect, it } from "vitest";

import { parseFloorplanDocument } from "../src/domain/floorplan/parse";

/**
 * 老户型里门窗/家具可能没有 id。几何层会给它们派生一个临时 id 供渲染，
 * 但写操作按实体 id 匹配原对象——原对象 id 是 undefined 就永远匹配不上，
 * 用户选中老门点删除毫无反应。解析阶段必须补齐稳定 id。
 */
describe("parseFloorplanDocument：构件 id 补齐", () => {
  const build = (extra: Record<string, unknown>) => ({
    version: 1,
    unit: "m",
    floors: [{ id: "f1", rooms: [{ id: "r1", points: [[0, 0], [4, 0], [4, 3], [0, 3]] }], ...extra }]
  });

  it("给缺 id 的门窗家具补上 id", () => {
    const { doc } = parseFloorplanDocument(
      build({
        doors: [{ at: [2, 0], width: 0.9 }],
        windows: [{ at: [3, 0], width: 1.2 }],
        furniture: [{ type: "bed", at: [1, 1] }]
      })
    );
    expect(doc?.floors[0].doors?.[0].id).toBe("door-1");
    expect(doc?.floors[0].windows?.[0].id).toBe("window-1");
    expect(doc?.floors[0].furniture?.[0].id).toBe("furniture-1");
  });

  it("已有的 id 原样保留，补的 id 不与它冲突", () => {
    const { doc } = parseFloorplanDocument(
      build({
        doors: [
          { id: "door-1", at: [1, 0], width: 0.9 },
          { at: [2, 0], width: 0.9 }
        ]
      })
    );
    expect(doc?.floors[0].doors?.map((door) => door.id)).toEqual(["door-1", "door-2"]);
  });

  it("同一份输入解析两次得到同样的 id", () => {
    const raw = build({ furniture: [{ type: "bed", at: [1, 1] }, { type: "sofa", at: [2, 1] }] });
    const first = parseFloorplanDocument(raw).doc?.floors[0].furniture?.map((item) => item.id);
    const second = parseFloorplanDocument(raw).doc?.floors[0].furniture?.map((item) => item.id);
    expect(first).toEqual(["furniture-1", "furniture-2"]);
    expect(second).toEqual(first);
  });
});
