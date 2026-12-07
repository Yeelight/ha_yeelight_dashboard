/**
 * autotraceFloorplan 单测：happy-dom 没有 canvas，所有像素都用代码直接生成。
 * 覆盖：双线墙 + 共线门洞、单线墙、家具 / 文字块、双线墙白缝、门弧 / 三线窗 / L 形客厅、
 * 纯白 / 纯噪声 / 稀疏噪声、透明底与彩色线、选项生效、非法输入、输出多边形合法性、2048² 性能。
 */
import { describe, expect, it } from "vitest";
import { autotraceFloorplan, type AutotraceResult, type RgbaImage, type TracePoint } from "../src/domain/floorplan/autotrace";

const WHITE = [255, 255, 255, 255];
const INK = [0, 0, 0, 255];

/** 测试里生成的像素缓冲（可写），传给算法时结构上兼容 RgbaImage */
type WritableImage = RgbaImage & { data: Uint8ClampedArray };

function makeImage(width: number, height: number, bg: number[] = WHITE): WritableImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = bg[0];
    data[i * 4 + 1] = bg[1];
    data[i * 4 + 2] = bg[2];
    data[i * 4 + 3] = bg[3];
  }
  return { width, height, data };
}

function fillRect(img: WritableImage, x: number, y: number, w: number, h: number, c: number[] = INK): void {
  for (let yy = Math.max(0, y); yy < Math.min(img.height, y + h); yy++) {
    for (let xx = Math.max(0, x); xx < Math.min(img.width, x + w); xx++) {
      const p = (yy * img.width + xx) * 4;
      img.data[p] = c[0];
      img.data[p + 1] = c[1];
      img.data[p + 2] = c[2];
      img.data[p + 3] = c[3];
    }
  }
}

const hLine = (img: WritableImage, x0: number, x1: number, y: number, t = 1, c = INK) => fillRect(img, x0, y, x1 - x0, t, c);
const vLine = (img: WritableImage, x: number, y0: number, y1: number, t = 1, c = INK) => fillRect(img, x, y0, t, y1 - y0, c);

function strokeRect(img: WritableImage, x: number, y: number, w: number, h: number, t = 1, c: number[] = INK): void {
  hLine(img, x, x + w, y, t, c);
  hLine(img, x, x + w, y + h - t, t, c);
  vLine(img, x, y, y + h, t, c);
  vLine(img, x + w - t, y, y + h, t, c);
}

/** 双线墙：外框线 + 内框线各厚 t，中间留 gap */
function doubleWallRect(img: WritableImage, x: number, y: number, w: number, h: number, t = 6, gap = 4, c: number[] = INK): void {
  strokeRect(img, x, y, w, h, t, c);
  strokeRect(img, x + t + gap, y + t + gap, w - 2 * (t + gap), h - 2 * (t + gap), t, c);
}

function doubleWallH(img: WritableImage, x0: number, x1: number, y: number, t = 6, gap = 4, c: number[] = INK): void {
  hLine(img, x0, x1, y, t, c);
  hLine(img, x0, x1, y + t + gap, t, c);
}

function doubleWallV(img: WritableImage, x: number, y0: number, y1: number, t = 6, gap = 4, c: number[] = INK): void {
  vLine(img, x, y0, y1, t, c);
  vLine(img, x + t + gap, y0, y1, t, c);
}

/** 门洞：擦掉一段双线墙（含两条线） */
const doorH = (img: WritableImage, x: number, y: number, w: number, t = 6, gap = 4) => fillRect(img, x, y - 1, w, 2 * t + gap + 2, WHITE);
const doorV = (img: WritableImage, x: number, y: number, h: number, t = 6, gap = 4) => fillRect(img, x - 1, y, 2 * t + gap + 2, h, WHITE);

/** 假文字：一块区域里的随机短横道（像文字笔画），固定种子可复现 */
function fakeText(img: WritableImage, x: number, y: number, w: number, h: number, seed = 1, c: number[] = INK): void {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  let yy = y;
  while (yy < y + h - 2) {
    const lineH = 2 + Math.floor(rnd() * 2);
    let xx = x;
    while (xx < x + w - 3) {
      const run = 2 + Math.floor(rnd() * 6);
      if (rnd() < 0.55) fillRect(img, xx, yy, run, lineH, c);
      xx += run + 1 + Math.floor(rnd() * 3);
    }
    yy += lineH + 3 + Math.floor(rnd() * 2);
  }
}

/** 四分之一圆弧（门扇），1px 折线 */
function quarterArc(img: WritableImage, cx: number, cy: number, r: number, sx: number, sy: number): void {
  let px = cx + sx * r;
  let py = cy;
  for (let a = 1; a <= 32; a++) {
    const t = (a / 32) * (Math.PI / 2);
    const x = Math.round(cx + sx * r * Math.cos(t));
    const y = Math.round(cy + sy * r * Math.sin(t));
    const n = Math.max(Math.abs(x - px), Math.abs(y - py));
    for (let i = 0; i <= n; i++) fillRect(img, Math.round(px + ((x - px) * i) / n), Math.round(py + ((y - py) * i) / n), 1, 1);
    px = x;
    py = y;
  }
}

/** 家具：床（细线矩形 + 两个枕头）、沙发（细线双线）、餐桌、四块文字 */
function addFurniture(img: WritableImage): void {
  strokeRect(img, 80, 80, 120, 160, 1);
  strokeRect(img, 86, 86, 48, 24, 1);
  strokeRect(img, 86, 116, 48, 24, 1);
  strokeRect(img, 450, 420, 180, 60, 1);
  strokeRect(img, 440, 410, 10, 80, 1);
  strokeRect(img, 640, 100, 80, 50, 1);
  fakeText(img, 180, 170, 80, 30, 3);
  fakeText(img, 560, 300, 80, 30, 4);
  fakeText(img, 120, 400, 80, 30, 5);
  fakeText(img, 300, 400, 80, 30, 6);
}

/**
 * 双线墙 + 共线门洞 的三室一厅（800×600），期望 5 个房间：
 * 客厅 416..744 × 216..544、主卧 56..400 × 56..300、次卧 416..744 × 56..216、书房 56..250 × 316..544、卫生间 266..400 × 316..544
 */
function buildDoubleWallPlan(): WritableImage {
  const img = makeImage(800, 600);
  const T = 6;
  const G = 4;
  doubleWallRect(img, 40, 40, 720, 520, T, G);
  doorH(img, 560, 544, 40); // 入户门：客厅下墙
  doubleWallV(img, 400, 50, 550, T, G);
  doorV(img, 400, 100, 36);
  doorV(img, 400, 480, 36);
  doubleWallH(img, 50, 400, 300, T, G);
  doorH(img, 300, 300, 36);
  doubleWallH(img, 416, 750, 200, T, G);
  doorH(img, 600, 200, 36);
  doubleWallV(img, 250, 316, 550, T, G);
  doorV(img, 250, 500, 36);
  return img;
}

/** 单线墙 的两室一厅（800×600），期望 4 个房间 */
function buildSingleWallPlan(): WritableImage {
  const img = makeImage(800, 600);
  strokeRect(img, 40, 40, 720, 520, 1);
  vLine(img, 400, 40, 560);
  fillRect(img, 399, 280, 3, 36, WHITE);
  hLine(img, 40, 400, 300);
  fillRect(img, 200, 299, 36, 3, WHITE);
  hLine(img, 400, 760, 200);
  fillRect(img, 600, 199, 36, 3, WHITE);
  fillRect(img, 100, 559, 36, 2, WHITE);
  vLine(img, 150, 36, 44); // 窗：墙线上两个短竖道
  vLine(img, 250, 36, 44);
  return img;
}

function polygonArea(points: TracePoint[]): number {
  let sum = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    sum += points[j][0] * points[i][1] - points[i][0] * points[j][1];
  }
  return Math.abs(sum) / 2;
}

/** 输出契约：每个多边形 ≥ 4 点、不重复收尾、点在图内、多边形面积 ≈ areaPx、面积降序 */
function expectValidRegions(result: AutotraceResult, image: RgbaImage, tolerance = 0.03): void {
  for (let i = 0; i < result.regions.length; i++) {
    const r = result.regions[i];
    expect(r.points.length).toBeGreaterThanOrEqual(4);
    expect(r.points.some((p) => p[0] < 0 || p[1] < 0 || p[0] > image.width || p[1] > image.height)).toBe(false);
    const [lx, ly] = r.points[0];
    const [fx, fy] = r.points[r.points.length - 1];
    expect(lx === fx && ly === fy).toBe(false);
    expect(Math.abs(polygonArea(r.points) - r.areaPx)).toBeLessThan(tolerance * r.areaPx);
    expect(r.bbox.w).toBeGreaterThan(0);
    expect(r.bbox.h).toBeGreaterThan(0);
    if (i > 0) expect(r.areaPx).toBeLessThanOrEqual(result.regions[i - 1].areaPx);
  }
}

describe("autotraceFloorplan", () => {
  it("双线墙 + 共线门洞的三室一厅识别出 5 个房间，面积从大到小", () => {
    const img = buildDoubleWallPlan();
    const result = autotraceFloorplan(img);
    expect(result.ok).toBe(true);
    expect(result.regions).toHaveLength(5);
    expectValidRegions(result, img);
    const [living, master, bedroom, study, bath] = result.regions;
    // 期望面积（像素）：客厅 328×328、主卧 344×244、次卧 328×144、书房 194×228、卫生间 134×228
    const expected = [107584, 83936, 47232, 44232, 30552];
    [living, master, bedroom, study, bath].forEach((r, i) => {
      expect(Math.abs(r.areaPx - expected[i]) / expected[i]).toBeLessThan(0.03);
    });
    // 房间框贴着墙内侧：客厅左上角 = 竖隔墙右边线内侧 / 横隔墙下边线内侧
    expect(living.points).toContainEqual([416, 216]);
    expect(master.points).toContainEqual([56, 56]);
    expect(master.points).toContainEqual([400, 300]);
    expect(result.wallMask).toHaveLength(800 * 600);
    expect(result.inkRatio).toBeGreaterThan(0.05);
    expect(result.inkRatio).toBeLessThan(0.15);
  });

  it("门洞被桥接：门洞处墙体掩膜为 1", () => {
    const img = buildDoubleWallPlan();
    const result = autotraceFloorplan(img);
    // 主卧门：x=400 竖墙 y 100..136，两条线 x 400..405 / 410..415
    for (let y = 104; y < 132; y += 4) {
      expect(result.wallMask[y * 800 + 402]).toBe(1);
      expect(result.wallMask[y * 800 + 412]).toBe(1);
    }
  });

  it("单线墙户型识别出 4 个房间", () => {
    const img = buildSingleWallPlan();
    const result = autotraceFloorplan(img);
    expect(result.ok).toBe(true);
    expect(result.regions).toHaveLength(4);
    expectValidRegions(result, img);
    const [living, tl, bl, tr] = result.regions;
    expect(living.points).toContainEqual([401, 201]);
    expect(tl.points).toContainEqual([41, 41]);
    expect(bl.bbox.y).toBe(301);
    expect(tr.bbox.h).toBe(159);
  });

  it("带家具矩形与文字块的图不会把家具当房间（双线墙）", () => {
    const plain = autotraceFloorplan(buildDoubleWallPlan());
    const img = buildDoubleWallPlan();
    addFurniture(img);
    const result = autotraceFloorplan(img);
    expect(result.ok).toBe(true);
    expect(result.regions).toHaveLength(plain.regions.length);
    // 床沿、沙发、餐桌都没有被当成墙
    for (let x = 90; x < 170; x += 10) {
      expect(result.wallMask[80 * 800 + x]).toBe(0);
      expect(result.wallMask[239 * 800 + x]).toBe(0);
      expect(result.wallMask[420 * 800 + x + 400]).toBe(0);
    }
    expect(result.wallMask[150 * 800 + 80]).toBe(0);
    expect(result.wallMask[150 * 800 + 199]).toBe(0);
    expectValidRegions(result, img);
    const [living, master] = result.regions;
    expect(Math.abs(living.areaPx - plain.regions[0].areaPx) / living.areaPx).toBeLessThan(0.01);
    expect(Math.abs(master.areaPx - plain.regions[1].areaPx) / master.areaPx).toBeLessThan(0.01);
  });

  it("单线墙里离墙有距离的家具轮廓（自成一体、不在主墙网上）不会被当成房间", () => {
    const img = buildSingleWallPlan();
    addFurniture(img);
    const result = autotraceFloorplan(img);
    expect(result.regions).toHaveLength(4);
    expectValidRegions(result, img);
  });

  it("双线墙之间的白缝、图纸边框围出的图面都不算房间", () => {
    const img = makeImage(1000, 760);
    strokeRect(img, 20, 20, 960, 720, 1); // 图纸边框
    doubleWallRect(img, 120, 100, 760, 560, 6, 4);
    doubleWallV(img, 500, 110, 650, 6, 4);
    doorV(img, 500, 300, 36);
    const result = autotraceFloorplan(img);
    expect(result.ok).toBe(true);
    expect(result.regions).toHaveLength(2);
    expectValidRegions(result, img);
    for (const r of result.regions) {
      expect(r.bbox.w).toBeGreaterThan(100);
      expect(r.bbox.h).toBeGreaterThan(100);
    }
  });

  it("门扇四分之一圆弧与三线窗不会破坏房间", () => {
    const img = buildDoubleWallPlan();
    // 主卧门扇：铰链在 (406, 136)，往左上开
    quarterArc(img, 406, 136, 36, -1, -1);
    // 次卧的窗：外墙顶边 x 500..620 两条线都断开，中间三根细线
    fillRect(img, 500, 40, 120, 16, WHITE);
    hLine(img, 500, 620, 42, 1);
    hLine(img, 500, 620, 47, 1);
    hLine(img, 500, 620, 53, 1);
    const result = autotraceFloorplan(img);
    expect(result.ok).toBe(true);
    expect(result.regions).toHaveLength(5);
    expectValidRegions(result, img);
    // 窗洞两侧共线的外墙线被接上：窗中间墙体掩膜为 1
    expect(result.wallMask[42 * 800 + 560]).toBe(1);
  });

  it("L 形客厅输出 6 个顶点的多边形", () => {
    const img = makeImage(800, 600);
    doubleWallRect(img, 40, 40, 720, 520, 6, 4);
    // 左上角切出一个 240×200 的房间，客厅变成 L 形
    doubleWallH(img, 50, 280, 200, 6, 4);
    doubleWallV(img, 280, 50, 216, 6, 4);
    doorH(img, 150, 200, 36);
    const result = autotraceFloorplan(img);
    expect(result.ok).toBe(true);
    expect(result.regions).toHaveLength(2);
    expectValidRegions(result, img);
    const lShape = result.regions.find((r) => r.points.length === 6);
    expect(lShape).toBeDefined();
    // 内侧直角在竖隔墙右边线（290..295）与横隔墙下边线（210..215）的内侧交点
    expect(lShape!.points).toContainEqual([296, 216]);
    expect(lShape!.points).toContainEqual([56, 216]);
    expect(lShape!.points).toContainEqual([56, 544]);
  });

  it("纯白图 ok=false 并给出原因", () => {
    const result = autotraceFloorplan(makeImage(400, 300));
    expect(result.ok).toBe(false);
    expect(result.regions).toHaveLength(0);
    expect(result.reason).toMatch(/空白/);
    expect(result.inkRatio).toBe(0);
    expect(result.wallMask).toHaveLength(400 * 300);
  });

  it("纯噪声图 ok=false", () => {
    const img = makeImage(400, 300);
    let s = 7;
    for (let i = 0; i < img.data.length; i += 4) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      const v = s & 255;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    const result = autotraceFloorplan(img);
    expect(result.ok).toBe(false);
    expect(result.reason).toBeTruthy();
    expect(result.regions.length).toBeLessThan(2);
  });

  it("稀疏噪点（没有线）ok=false", () => {
    const img = makeImage(400, 300);
    let s = 11;
    for (let i = 0; i < 400 * 300; i++) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      if (s / 0x7fffffff < 0.03) fillRect(img, i % 400, (i / 400) | 0, 1, 1);
    }
    const result = autotraceFloorplan(img);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/封闭区域/);
  });

  it("照片类深色画面 ok=false", () => {
    const img = makeImage(400, 300, [60, 60, 60, 255]);
    const result = autotraceFloorplan(img);
    expect(result.ok).toBe(false);
    expect(result.inkRatio).toBeGreaterThan(0.45);
    expect(result.reason).toMatch(/过深/);
  });

  it("透明背景的 PNG 当白纸、彩色墙线也能识别", () => {
    const img = makeImage(800, 600, [0, 0, 0, 0]);
    const img2 = buildDoubleWallPlan();
    // 把黑色线稿搬到透明底上，墙线换成深蓝、家具换浅蓝
    for (let i = 0; i < 800 * 600; i++) {
      const p = i * 4;
      if (img2.data[p] === 0) {
        img.data[p] = 0;
        img.data[p + 1] = 0;
        img.data[p + 2] = 139;
      }
      img.data[p + 3] = img2.data[p] === 0 ? 255 : 0;
    }
    const result = autotraceFloorplan(img);
    expect(result.ok).toBe(true);
    expect(result.regions).toHaveLength(5);
    expectValidRegions(result, img, 0.05);
  });

  it("浅灰纸底 + 噪点的扫描风也能识别（阈值自动估计）", () => {
    const img = buildDoubleWallPlan();
    let s = 13;
    for (let i = 0; i < 800 * 600; i++) {
      const p = i * 4;
      if (img.data[p] === 255) {
        s = (s * 1103515245 + 12345) & 0x7fffffff;
        const paper = 225 + (s % 20);
        img.data[p] = paper;
        img.data[p + 1] = paper;
        img.data[p + 2] = paper;
      }
    }
    const result = autotraceFloorplan(img);
    expect(result.ok).toBe(true);
    expect(result.regions).toHaveLength(5);
    expect(result.inkThreshold).toBeGreaterThan(40);
    expect(result.inkThreshold).toBeLessThan(220);
    expectValidRegions(result, img);
  });

  it("浅灰底的家具（比墙线浅）不会被当成墙", () => {
    const img = buildDoubleWallPlan();
    const light = [150, 150, 150, 255];
    strokeRect(img, 80, 80, 120, 160, 1, light);
    fakeText(img, 450, 420, 120, 40, 9, light);
    const result = autotraceFloorplan(img);
    expect(result.regions).toHaveLength(5);
    expect(result.wallMask[80 * 800 + 120]).toBe(0);
  });

  it("选项生效：固定阈值 / 门洞宽度 / 最小房间比例 / 简化容差", () => {
    const img = buildDoubleWallPlan();
    const fixed = autotraceFloorplan(img, { inkThreshold: 200, maxDoorGapPx: 40 });
    expect(fixed.inkThreshold).toBe(200);
    expect(fixed.regions).toHaveLength(5);
    // 门洞 36px，允许桥接的宽度小于门洞 → 围不出房间
    const tooNarrow = autotraceFloorplan(img, { inkThreshold: 200, maxDoorGapPx: 20 });
    expect(tooNarrow.regions.length).toBeLessThan(5);
    // 最小房间比例调到 0.42：书房（0.41）和卫生间（0.28）被滤掉，只剩客厅、主卧、次卧
    const filtered = autotraceFloorplan(img, { inkThreshold: 200, maxDoorGapPx: 66, minRoomAreaRatio: 0.42 });
    expect(filtered.regions.length).toBe(3);
    // 简化容差 0：直角多边形的顶点数不多于容差 1.5 的结果 + 少量锯齿
    const sharp = autotraceFloorplan(img, { inkThreshold: 200, maxDoorGapPx: 66, simplifyTolerancePx: 0 });
    expect(sharp.regions).toHaveLength(5);
    expectValidRegions(sharp, img, 0.001);
  });

  it("非法输入：尺寸为 0 / 数据长度不符", () => {
    const zero = autotraceFloorplan({ width: 0, height: 0, data: new Uint8ClampedArray(0) });
    expect(zero.ok).toBe(false);
    expect(zero.reason).toMatch(/尺寸/);
    const short = autotraceFloorplan({ width: 10, height: 10, data: new Uint8ClampedArray(10) });
    expect(short.ok).toBe(false);
    expect(short.reason).toMatch(/长度/);
  });

  it("2048×2048 在 1 秒内算完", () => {
    const S = 2.56;
    const sc = (v: number) => Math.round(v * S);
    const img = makeImage(2048, 2048);
    const T = Math.round(6 * S);
    const G = Math.round(4 * S);
    const K = Math.round(36 * S);
    doubleWallRect(img, sc(40), sc(40), sc(720), sc(520), T, G);
    doubleWallV(img, sc(400), sc(50), sc(550), T, G);
    doorV(img, sc(400), sc(100), K, T, G);
    doorV(img, sc(400), sc(480), K, T, G);
    doubleWallH(img, sc(50), sc(400), sc(300), T, G);
    doorH(img, sc(300), sc(300), K, T, G);
    doubleWallH(img, sc(416), sc(750), sc(200), T, G);
    doorH(img, sc(600), sc(200), K, T, G);
    doubleWallV(img, sc(250), sc(316), sc(550), T, G);
    doorV(img, sc(250), sc(500), K, T, G);
    for (let i = 0; i < 12; i++) {
      strokeRect(img, sc(80 + i * 20), sc(80 + i * 10), sc(120), sc(60), Math.round(S));
      fakeText(img, sc(100 + i * 50), sc(380 + i * 8), sc(80), sc(30), i + 1);
    }
    const t0 = performance.now();
    const result = autotraceFloorplan(img);
    const elapsed = performance.now() - t0;
    expect(result.ok).toBe(true);
    expect(result.regions).toHaveLength(5);
    expectValidRegions(result, img);
    expect(elapsed).toBeLessThan(1000);
  });
});
