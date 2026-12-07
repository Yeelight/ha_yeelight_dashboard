/** 挂件层摆位的纯函数：面板角挑选、绕开障碍、挑落点。画布坐标一律相对挂件层左上角。 */
import { describe, expect, it } from "vitest";
import {
  arrangeWidgets,
  choosePaletteCorner,
  dodgeRect,
  paletteCorners,
  placeNear,
  type Obstacle
} from "../src/features/floorplan/components/placed-widget-layer";
import { resolveWidgetCollisions } from "../src/domain/floorplan/widgets-placement";

const DESKTOP = { w: 1152, h: 679 };
const TABLET = { w: 736, h: 547 };
const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
/** 隔着 12px 还碰得到 */
const touches = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) =>
  a.x < b.x + b.w + 12 && a.x + a.w + 12 > b.x && a.y < b.y + b.h + 12 && a.y + a.h + 12 > b.y;
/** 贴着左缘、整列高的「家庭看板」抽屉 */
const drawer = (): Obstacle => ({ rect: box(12, 12, 320, 521), weight: 1 });
/** 收起的编辑面板（一条） */
const paletteBar = (x: number, y: number): Obstacle => ({ rect: box(x, y, 300, 148), weight: 4 });
/** 展开的编辑面板 */
const palettePanel = (x: number, y: number): Obstacle => ({ rect: box(x, y, 300, 481), weight: 4 });

describe("dodgeRect", () => {
  it("不压障碍时原样返回", () => {
    expect(dodgeRect(box(500, 300, 220, 90), box(12, 12, 300, 148), DESKTOP)).toEqual(box(500, 300, 220, 90));
  });

  it("压到面板时取位移最小、整块留在画布内的落点", () => {
    // 300×148 的面板在左上角，挂件在它正下方差 10px：往下让 22px 即可
    expect(dodgeRect(box(12, 150, 280, 159), box(12, 12, 300, 148), DESKTOP)).toEqual(box(12, 172, 280, 159));
  });

  it("最近的落点会叠到已摆好的挂件上时，宁可多走一段也不叠", () => {
    const moved = dodgeRect(box(12, 150, 280, 159), box(12, 12, 300, 148), DESKTOP, 12, [box(12, 172, 280, 83)]);
    expect(moved).toEqual(box(324, 150, 280, 159));
  });

  it("四边都放不下返回 null，由调用方保留原位", () => {
    expect(dodgeRect(box(12, 12, 280, 180), box(12, 12, 300, 148), { w: 300, h: 200 })).toBeNull();
  });
});

describe("placeNear", () => {
  it("自然位置不压任何人时留在原地", () => {
    expect(placeNear(box(500, 300, 220, 90), [paletteBar(12, 12)], [], DESKTOP)).toEqual(box(500, 300, 220, 90));
  });

  it("左右都被占时落到抽屉右侧、面板下方的空位，并与面板左缘对齐", () => {
    // 平板 736×547：抽屉贴左整列高，展开的面板在右上，左下角还压着两块挂件——只剩面板正下方那一块空
    const obstacles = [drawer(), { rect: box(424, 12, 300, 408), weight: 4 }];
    const widgets = [box(12, 212, 220, 90), box(132, 375, 280, 160)];
    expect(placeNear(box(12, 388, 280, 83), obstacles, widgets, TABLET)).toEqual(box(424, 432, 280, 83));
  });

  it("取离自然位置最近的不压人的落点", () => {
    expect(placeNear(box(12, 388, 280, 83), [], [box(12, 212, 220, 90), box(132, 375, 280, 160)], TABLET)).toEqual(box(244, 280, 280, 83));
  });

  it("哪边都放不下时保持原位，不硬挪", () => {
    const full: Obstacle = { rect: box(12, 12, 200, 200), weight: 4 };
    expect(placeNear(box(12, 12, 200, 200), [full], [], { w: 224, h: 224 })).toEqual(box(12, 12, 200, 200));
  });
});

describe("arrangeWidgets", () => {
  // 四块默认挂件的自然位置，顺序同挂件层：天气（屏幕锚点）、日程（屏幕锚点）在前，场景（左下停靠）、灯光（右下停靠）在后
  const tabletWidgets = [box(504, 12, 220, 90), box(12, 388, 280, 83), box(12, 376, 280, 159), box(444, 375, 280, 160)];
  const desktopWidgets = [box(920, 12, 220, 90), box(12, 492, 280, 83), box(12, 508, 280, 159), box(860, 507, 280, 160)];
  const expectMutuallyClear = (arranged: ReturnType<typeof box>[]) => {
    for (let i = 0; i < arranged.length; i += 1) {
      for (let j = 0; j < i; j += 1) expect(touches(arranged[i], arranged[j])).toBe(false);
    }
  };

  it("没有障碍时沿用 resolveWidgetCollisions，推得开就不改", () => {
    const rects = [box(12, 12, 280, 160), box(126, 12, 220, 96)];
    expect(arrangeWidgets(rects, [], { w: 358, h: 473 })).toEqual(resolveWidgetCollisions(rects, { w: 358, h: 473 }));
  });

  it("展开的面板在左上角时，只挪被压到的两块：贴着面板下沿与右下角放，天气和灯光原地不动", () => {
    const arranged = arrangeWidgets(desktopWidgets, [palettePanel(12, 12)], DESKTOP);
    expect(arranged).toEqual([box(920, 12, 220, 90), box(12, 505, 280, 83), box(304, 508, 280, 159), box(860, 507, 280, 160)]);
    expectMutuallyClear(arranged);
    for (const rect of arranged.slice(1, 3)) expect(touches(rect, box(12, 12, 300, 481))).toBe(false);
  });

  it("抽屉贴左整列高时，压到的两块全部让到抽屉右侧", () => {
    const obstacles: Obstacle[] = [{ rect: box(12, 12, 320, 653), weight: 1 }];
    const arranged = arrangeWidgets(desktopWidgets, obstacles, DESKTOP);
    expect(arranged).toEqual([box(920, 12, 220, 90), box(344, 492, 280, 83), box(344, 321, 280, 159), box(860, 507, 280, 160)]);
    expectMutuallyClear(arranged);
  });

  it("桌面：抽屉贴左、展开的面板落到右上，四块全部让开", () => {
    const obstacles: Obstacle[] = [{ rect: box(12, 12, 320, 653), weight: 1 }, palettePanel(840, 12)];
    const arranged = arrangeWidgets(desktopWidgets, obstacles, DESKTOP);
    expect(arranged).toEqual([box(608, 12, 220, 90), box(344, 492, 280, 83), box(344, 321, 280, 159), box(860, 507, 280, 160)]);
    expectMutuallyClear(arranged);
    for (const rect of arranged) {
      expect(touches(rect, obstacles[0].rect)).toBe(false);
      expect(touches(rect, obstacles[1].rect)).toBe(false);
    }
  });

  it("平板：抽屉和收起的面板同时开，三块完全让开，塞不下的场景宁肯被抽屉压住一截也不和别的挂件互压", () => {
    const obstacles = [drawer(), paletteBar(424, 12)];
    const arranged = arrangeWidgets(tabletWidgets, obstacles, TABLET);
    expect(arranged).toEqual([box(504, 172, 220, 90), box(344, 280, 280, 83), box(152, 376, 280, 159), box(444, 375, 280, 160)]);
    expectMutuallyClear(arranged);
    // 天气、日程、灯光完全让开抽屉与面板；灯光本来谁都不碰，原地不动
    for (const index of [0, 1, 3]) {
      expect(touches(arranged[index], obstacles[0].rect)).toBe(false);
      expect(touches(arranged[index], obstacles[1].rect)).toBe(false);
    }
    expect(arranged[3]).toEqual(box(444, 375, 280, 160));
    // 场景（280×159）右列塞不下：贴着抽屉右边放，右侧露出 100px，比整个藏在抽屉底下强
    expect(arranged[2].x + arranged[2].w).toBeGreaterThanOrEqual(obstacles[0].rect.x + obstacles[0].rect.w + 100);
  });

  it("平板：天气被拖到中间压着抽屉时，它和日程在右列上下错开，没有谁去盖面板", () => {
    const dragged = [box(244, 212, 220, 90), box(12, 388, 280, 83), box(12, 376, 280, 159), box(444, 375, 280, 160)];
    const obstacles = [drawer(), paletteBar(424, 12)];
    const arranged = arrangeWidgets(dragged, obstacles, TABLET);
    expect(arranged).toEqual([box(344, 178, 220, 90), box(344, 280, 280, 83), box(152, 376, 280, 159), box(444, 375, 280, 160)]);
    expectMutuallyClear(arranged);
    for (const index of [0, 1]) {
      expect(touches(arranged[index], obstacles[0].rect)).toBe(false);
      expect(touches(arranged[index], obstacles[1].rect)).toBe(false);
    }
  });
});

describe("choosePaletteCorner / paletteCorners", () => {
  const size = { w: 300, h: 148 };

  it("四个角各给一个贴边的候选", () => {
    expect(paletteCorners(size, DESKTOP)).toEqual([box(12, 12, 300, 148), box(840, 12, 300, 148), box(12, 519, 300, 148), box(840, 519, 300, 148)]);
  });

  it("取压到面积最小的角；并列时先试的优先", () => {
    const avoid = [
      { rect: box(12, 376, 280, 159), weight: 1 },
      { rect: box(12, 508, 280, 160), weight: 1 }
    ];
    expect(choosePaletteCorner(size, DESKTOP, avoid)).toEqual(box(12, 12, 300, 148));
    expect(choosePaletteCorner(size, DESKTOP, [{ rect: box(12, 12, 280, 159), weight: 1 }, ...avoid])).toEqual(box(840, 12, 300, 148));
  });

  it("已开的抽屉权重更高：宁可压挂件也不压抽屉", () => {
    const avoid = [
      { rect: box(12, 12, 320, 653), weight: 4 },
      { rect: box(920, 12, 220, 90), weight: 1 },
      { rect: box(860, 507, 280, 160), weight: 1 }
    ];
    expect(choosePaletteCorner({ w: 300, h: 481 }, DESKTOP, avoid)).toEqual(box(840, 12, 300, 481));
  });
});
