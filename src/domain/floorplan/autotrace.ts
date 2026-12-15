/**
 * 户型图自动描线（纯算法，不用 AI）：从一张户型图图片里找出「墙线围合出来的房间」，输出每个房间的多边形。
 *
 * 不依赖 DOM / canvas / Node 专有 API，输入是原始 RGBA 像素，输出是纯数据，方便单测与界面接入。
 *
 * 流程：
 *  1. 灰度（透明像素合成到白底）→ 直方图 → 以 Otsu 阈值为锚点取一组候选阈值；门洞宽度也取一组候选；
 *  2. 墨掩膜 → 按行、按列提取「线带」（连续若干条线里彼此重叠的墨段），同一行里间距 ≤ maxDoorGapPx
 *     的墨段先桥接起来（门洞两侧共线的墙接上；接点两侧线厚要相近，家具细线不往墙上接）；
 *  3. 墙线判定：长度 ≥ 图宽/高的 12%、沿线墨覆盖率 ≥ 55%（或有一行实线），且「线宽接近主流墙线」或
 *     「有平行伴线」（双线墙的两条线、三线窗）；再把碰到墙网、线宽/伴线合格的短段补进来（墙垛、短隔墙）；
 *     一串等距平行短线（楼梯踏步、文字行）不当墙；
 *  4. 加厚 1–3 像素封水 → 只留主墙网 → 从图片四边泛洪得到室外 → 其余非墙连通域 = 封闭区域候选，
 *     再做一次开运算剔掉窄于约 2px 的细颈（标注线与墙之间的缝、抗锯齿缝）；
 *  5. 过滤：最大内切半径太小的细长条（双线墙白缝、楼梯踏步格、标注带）、长宽比 ≥ 4 又太薄的条
 *     （尺寸标注线与外墙围出的带；走廊够厚不受影响）、包着 ≥2 个房间大小候选的图面（图纸边框围出的环形空白）、
 *     被房间包住的小格子（家具、柱子）、面积小于「最大房间 × minRoomAreaRatio」的；
 *  6. 把候选紧贴的（加厚时被盖住但原始不是墙的）像素还给候选，沿像素边界描外轮廓（得到直角多边形，
 *     贴着墙线内侧）→ Douglas–Peucker 简化 → 输出。
 *
 * 阈值与门洞宽度先在降采样后的小图上各试一遍，按「围出的面积与房间数」挑，再在全分辨率上算一次；
 * 输出坐标始终是输入图像素坐标。
 */

/** RGBA 像素缓冲，行优先，长度 = width * height * 4 */
export type RgbaImage = { width: number; height: number; data: ArrayLike<number> };

/** 顶点是图片像素坐标（x 向右、y 向下），不重复收尾点，至少 4 个 */
export type TracePoint = [number, number];

export interface TracedRegion {
  points: TracePoint[];
  /** 像素面积（外轮廓围住的像素数；房间内部被墙线围住的小格子——门扇、柱子——一并算进去） */
  areaPx: number;
  bbox: { x: number; y: number; w: number; h: number };
}

export interface AutotraceOptions {
  /** 亮度低于它的像素算「墨」（墙线）。缺省自动估计。0–255 */
  inkThreshold?: number;
  /** 允许桥接的最大门洞宽度（像素）。缺省约取图短边的 11%。 */
  maxDoorGapPx?: number;
  /** 小于「最大房间面积 × 这个比例」的封闭区域不算房间（家具、标注框、双线墙之间的白缝）。缺省 0.02 */
  minRoomAreaRatio?: number;
  /** 多边形简化容差（像素）。缺省 1.5 */
  simplifyTolerancePx?: number;
  /** 可选语言标识（如 "en" / "zh-Hans"），决定失败原因语言，缺省中文 */
  language?: string;
}

export interface AutotraceResult {
  /** 房间候选，按面积从大到小 */
  regions: TracedRegion[];
  /** 实际使用的阈值 */
  inkThreshold: number;
  /** 墨占整图的比例 0–1 */
  inkRatio: number;
  /** 墙体掩膜（width × height，1 = 墙线，已加厚封水），给界面叠加显示用 */
  wallMask: Uint8Array;
  /** 这张图看起来像不像户型线稿 */
  ok: boolean;
  /** ok=false 时的人话原因（中文） */
  reason?: string;
}

/** 候选阈值 = Otsu 阈值 × 这些倍数（从暗到亮：越暗墙线越干净，优先选暗的） */
const THRESHOLD_LADDER = [0.5, 0.65, 0.8, 1, 1.2, 1.4, 1.6];
/** 门洞桥接宽度阶梯（相对缺省值 = 短边 11%，约 0.9m 的门；再宽就会把离墙很近的家具接到墙上） */
const DOOR_GAP_LADDER = [1, 1.6];
/** 选阈值 / 门洞宽度时，降采样后小图的长边上限（太小会让「门洞刚好能桥接」这类边界判断在小图上失真） */
const EVAL_MAX_LONG_EDGE = 640;
/** ok 判定：墨占比范围（1px 细线稿在 2048² 上墨占比只有约 0.5%，下限不能高） */
const MIN_INK_RATIO = 0.003;
const MAX_INK_RATIO = 0.45;
/** 候选阈值的墨占比范围（超出就不值得试） */
const CANDIDATE_INK_MIN = 0.002;
const CANDIDATE_INK_MAX = 0.5;
/** 长线段最短长度 = 图宽（或高）× 这个比例 */
const LONG_RUN_RATIO = 0.12;
/** 桥接后沿线原始墨覆盖率下限 */
const MIN_LINE_COVERAGE = 0.55;
/** 桥接时接点两侧的线厚要相近（细/粗比 ≥ 这个值）：家具细线不往粗墙上接 */
const BRIDGE_THICKNESS_RATIO = 0.4;
/** 线带里有一行实线（覆盖率 ≥ 这个值）时，整条线带的覆盖率不再要求（单线墙的窗洞只剩中间一根细线） */
const SOLID_LINE_COVERAGE = 0.95;
/** 一串平行线的条数达到这个值就当踏步/文字行，不当墙 */
const LADDER_MIN_LINES = 4;
/** 短于它的墨段算「碎片」（文字笔画、门弧、抗锯齿断点），桥接时只做过渡，不当线的一端 */
const HELPER_RUN_PX = 12;
/** 墙网分块后，小于最大块这个比例的块不当墙（孤立的家具轮廓、图签框；阳台栏杆约占 20%，不能再高） */
const MIN_WALL_COMPONENT_RATIO = 0.05;
/** 低分辨率评估时，换更大的门洞宽度：房间数不能少，面积不能明显缩水 */
const GAP_SWITCH_AREA_KEEP = 0.95;
const GAP_SWITCH_GAIN = 1.02;
/** 低分辨率评估时，换更亮的阈值至少要达到最大围出面积的这个比例（越暗越干净，但暗到漏水就不行） */
const THRESHOLD_AREA_KEEP = 0.9;
/** 开运算保留的最小宽度（3-4 倒角距离，3 = 1px）：窄于约 2px 的细颈（标注线与墙之间的缝、抗锯齿缝）从候选里剔掉 */
const OPEN_MIN_DIST = 6;
/** 长宽比 ≥ 这个值的候选按厚度判：2×面积/周长 < 短边 × THIN_BAND_MIN_THICKNESS 就不要（走廊够厚不受影响） */
const THIN_BAND_ASPECT = 4;
const THIN_BAND_MIN_THICKNESS = 0.09;
/** 包着 ≥2 个候选、其中最大的 ≥ 自己面积 × 这个比例的候选是图面（图纸边框围出的环形空白），不是房间 */
const SHEET_INNER_RATIO = 0.25;

const DIR_R = 0;
const DIR_D = 1;
const DIR_L = 2;
const DIR_U = 3;
const DIR_DX = [1, 0, -1, 0];
const DIR_DY = [0, 1, 0, -1];

interface LineRun {
  /** 所在线（行或列） */
  c: number;
  /** 沿线范围 [s, e) */
  s: number;
  e: number;
  /** 这段里的原始墨像素数 */
  ink: number;
  /** 这段中点附近几处采样得到的线厚（垂直于这段线方向的连续墨长度，取中位数） */
  thickness: number;
}

/** 线带：连续若干条线（行或列）里彼此重叠的墨段，即一条有一定宽度的直线 */
interface Band {
  dir: 0 | 1;
  /** 第一条线 */
  c0: number;
  /** 线数（线宽） */
  h: number;
  /** 沿线覆盖范围 [s, e) */
  s: number;
  e: number;
  /** 覆盖范围内的原始墨像素数 */
  ink: number;
  /** 每条线一段 */
  runs: LineRun[];
  /** 桥接后沿线原始墨覆盖率 */
  /** 线的真实粗细（各墨段垂直方向的连续墨长度中位数）。轻微倾斜的线在扫描方向上是阶梯带，h 会虚高，粗细要用它 */
  thickness: number;
  coverage: number;
  /** 是否有一行实线 */
  solid: boolean;
  /** 长线段：长度与覆盖率都过关 */
  seed: boolean;
  /** 可当墙线也可当伴线：长线段，或长度 ≥ 最短补段长度的线段 */
  eligible: boolean;
  /** 一串等距平行短线里的一员（踏步、文字行） */
  ladder: boolean;
  /** 有平行伴线 */
  partner: boolean;
  accepted: boolean;
}

interface PipelineParams {
  k: number;
  lmin2: number;
  dMax: number;
  thicken: number;
}

interface Candidate {
  area: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** 外轮廓（像素角点坐标，扁平 x,y 交替，不收尾） */
  contour: number[];
  perimeter: number;
}

interface PipelineOutput {
  inkRatio: number;
  wallMask: Uint8Array;
  candidates: Candidate[];
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** 灰度：透明像素合成到白底（透明背景的 PNG 当白纸），亮度 = 0.299R + 0.587G + 0.114B。 */
function toGray(image: RgbaImage): Uint8Array {
  const { width, height, data } = image;
  const total = width * height;
  const gray = new Uint8Array(total);
  for (let i = 0, p = 0; i < total; i++, p += 4) {
    if (data[p + 3] === 255) {
      // 不透明像素（绝大多数）直接加权，结果与下面通式完全相同
      gray[i] = (data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8;
      continue;
    }
    const a = clamp(data[p + 3] | 0, 0, 255);
    let r = data[p] | 0;
    let g = data[p + 1] | 0;
    let b = data[p + 2] | 0;
    if (a < 255) {
      const rest = 255 - a;
      r = (r * a + 255 * rest) / 255;
      g = (g * a + 255 * rest) / 255;
      b = (b * a + 255 * rest) / 255;
    }
    gray[i] = (r * 77 + g * 150 + b * 29) >> 8;
  }
  return gray;
}

function histogram(gray: Uint8Array): Uint32Array {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  return hist;
}

/**
 * Otsu：返回「墨」与「纸」两类的分界，亮度 < 返回值的算墨。
 * 两类完全分开时（纯黑白线稿）任何落在两类之间的阈值类间方差都一样大，这时取最靠近两类均值中点的那个，
 * 否则会退化成最暗的 1，带一点抗锯齿灰边的线就全丢了。
 */
function otsuThreshold(hist: Uint32Array): number {
  let total = 0;
  let sum = 0;
  for (let i = 0; i < 256; i++) {
    total += hist[i];
    sum += i * hist[i];
  }
  const between = new Float64Array(256);
  let best = 0;
  let weightBack = 0;
  let sumBack = 0;
  for (let t = 0; t < 256; t++) {
    weightBack += hist[t];
    if (weightBack === 0 || weightBack === total) continue;
    sumBack += t * hist[t];
    const weightFront = total - weightBack;
    const meanBack = sumBack / weightBack;
    const meanFront = (sum - sumBack) / weightFront;
    between[t] = weightBack * weightFront * (meanBack - meanFront) * (meanBack - meanFront);
    if (between[t] > best) best = between[t];
  }
  if (best <= 0) return 127;
  let threshold = 127;
  let bestDist = Infinity;
  for (let t = 0; t < 256; t++) {
    if (between[t] < best * (1 - 1e-9)) continue;
    // 反推这个阈值下两类的均值中点
    let wb = 0;
    let sb = 0;
    for (let i = 0; i <= t; i++) {
      wb += hist[i];
      sb += i * hist[i];
    }
    const midpoint = (sb / wb + (sum - sb) / (total - wb)) / 2;
    const dist = Math.abs(t + 0.5 - midpoint);
    if (dist < bestDist) {
      bestDist = dist;
      threshold = t;
    }
  }
  return clamp(threshold + 1, 1, 255);
}

function inkRatioAt(hist: Uint32Array, threshold: number): number {
  let total = 0;
  let ink = 0;
  for (let i = 0; i < 256; i++) {
    total += hist[i];
    if (i < threshold) ink += hist[i];
  }
  return total > 0 ? ink / total : 0;
}

/**
 * 最小值降采样：每个输出像素取对应块里最暗的值。细线不会被平均成浅灰而消失（面积平均会把 1px 线冲成灰 64，
 * 最暗的一档候选阈值在小图上就什么都看不见），几何比例会有些失真，但只用来给阈值 / 门洞宽度排序足够。
 */
function minPool(gray: Uint8Array, width: number, height: number, factor: number): { data: Uint8Array; width: number; height: number } {
  const outW = Math.ceil(width / factor);
  const outH = Math.ceil(height / factor);
  const out = new Uint8Array(outW * outH).fill(255);
  for (let y = 0; y < height; y++) {
    const outBase = ((y / factor) | 0) * outW;
    const rowBase = y * width;
    for (let x = 0; x < width; x++) {
      const v = gray[rowBase + x];
      const idx = outBase + ((x / factor) | 0);
      if (v < out[idx]) out[idx] = v;
    }
  }
  return { data: out, width: outW, height: outH };
}

function transpose(src: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height);
  // 32×32 分块转置：块内跨行读写都落在同几十条缓存行里，比整行逐像素跨行写快得多
  const tile = 32;
  for (let y0 = 0; y0 < height; y0 += tile) {
    const y1 = Math.min(y0 + tile, height);
    for (let x0 = 0; x0 < width; x0 += tile) {
      const x1 = Math.min(x0 + tile, width);
      for (let y = y0; y < y1; y++) {
        const base = y * width;
        for (let x = x0; x < x1; x++) out[x * height + y] = src[base + x];
      }
    }
  }
  return out;
}

/**
 * 把一条线上的若干墨段挂到「上一条线还开着的线带」上：
 * 与线带上一段的重叠 ≥ 较短者的 50% 且 ≥ 较长者的 25% 才算同一条线
 * （竖墙穿过横墙时只有几像素重叠，不会被并进去；窗洞两侧只剩中间一根细线时，细线与整段墙仍能并成一带）。
 */
function attachRuns(bands: Band[], open: Band[], dir: 0 | 1, c: number, runs: LineRun[]): Band[] {
  const touched: Band[] = [];
  for (const run of runs) {
    let target: Band | null = null;
    let bestRatio = 0;
    for (const band of open) {
      const last = band.runs[band.runs.length - 1];
      if (last.c !== c - 1) continue;
      const overlap = Math.min(run.e, last.e) - Math.max(run.s, last.s);
      if (overlap <= 0) continue;
      const lenA = run.e - run.s;
      const lenB = last.e - last.s;
      if (overlap * 2 >= Math.min(lenA, lenB) && overlap * 4 >= Math.max(lenA, lenB)) {
        const ratio = overlap / Math.max(lenA, lenB);
        if (ratio > bestRatio) {
          bestRatio = ratio;
          target = band;
        }
      }
    }
    if (target) {
      target.runs.push(run);
      target.h++;
      if (run.s < target.s) target.s = run.s;
      if (run.e > target.e) target.e = run.e;
      target.ink += run.ink;
      touched.push(target);
    } else {
      const band: Band = {
        dir,
        c0: c,
        h: 1,
        s: run.s,
        e: run.e,
        ink: run.ink,
        runs: [run],
        thickness: run.thickness,
        coverage: 1,
        solid: true,
        seed: false,
        eligible: false,
        ladder: false,
        partner: false,
        accepted: false
      };
      bands.push(band);
      touched.push(band);
    }
  }
  return touched;
}

function finalizeCoverage(band: Band): void {
  const extent = band.e - band.s;
  if (extent <= 0) return;
  const thick: number[] = [];
  for (const run of band.runs) thick.push(run.thickness);
  thick.sort((a, b) => a - b);
  band.thickness = thick[thick.length >> 1];
  band.coverage = Math.min(1, band.ink / (band.thickness * extent));
  band.solid = false;
  for (const run of band.runs) {
    if (run.ink >= SOLID_LINE_COVERAGE * extent) {
      band.solid = true;
      return;
    }
  }
}

/**
 * 每个像素在竖直方向上所在连续墨段的长度（含自身，非墨为 0）。
 * 线厚 = 采样点向上、向下的连续墨长度之和 + 1；横扫竖墙的横断面时向上/向下会一路走完整条竖墙，
 * 逐像素现场走一遍在 2048² 上要走近两亿步（CI 上识图超 2 秒的根因），所以先两遍线性扫描把它算成表，采样时 O(1) 查。
 */
function verticalInkDepth(ink: Uint8Array, width: number, height: number): Int32Array {
  const out = new Int32Array(width * height);
  for (let x = 0; x < width; x++) out[x] = ink[x];
  for (let y = 1; y < height; y++) {
    const base = y * width;
    const prev = base - width;
    for (let x = 0; x < width; x++) out[base + x] = ink[base + x] ? out[prev + x] + 1 : 0;
  }
  // 自下而上把「向下」的长度并进去；向下的长度只依赖下一行，用两行缓冲就够
  let below = new Int32Array(width);
  let current = new Int32Array(width);
  const last = (height - 1) * width;
  for (let x = 0; x < width; x++) below[x] = ink[last + x];
  for (let y = height - 2; y >= 0; y--) {
    const base = y * width;
    for (let x = 0; x < width; x++) {
      const down = ink[base + x] ? below[x] + 1 : 0;
      current[x] = down;
      out[base + x] = down ? out[base + x] + down - 1 : 0;
    }
    const swap = below;
    below = current;
    current = swap;
  }
  return out;
}

/** 每个像素在水平方向上所在连续墨段的长度（含自身，非墨为 0），给竖扫（转置后）量线厚用。 */
function horizontalInkDepth(ink: Uint8Array, width: number, height: number): Int32Array {
  const out = new Int32Array(width * height);
  for (let y = 0; y < height; y++) {
    const base = y * width;
    let run = 0;
    for (let x = 0; x < width; x++) {
      run = ink[base + x] ? run + 1 : 0;
      out[base + x] = run;
    }
    run = 0;
    for (let x = width - 1; x >= 0; x--) {
      run = ink[base + x] ? run + 1 : 0;
      if (run) out[base + x] += run - 1;
    }
  }
  return out;
}

/**
 * 一段墨的线厚：沿线取几处采样，量垂直于线方向的连续墨长度（查 depth 表），取中位数（采样点正好压在交叉线上时不会被带偏）。
 * buf 是按线方向排好的（竖线已经转置）；dir=0 时线是行、采样点在原图里是 (pos, run.c)，depth 是竖向墨段表；
 * dir=1 时线是列、采样点是 (run.c, pos)，depth 是横向墨段表、行宽是 lineCount。
 */
function measureThickness(depth: Int32Array, lineLen: number, lineCount: number, run: LineRun, dir: 0 | 1): number {
  const samples: number[] = [];
  const span = run.e - run.s;
  const count = Math.min(5, span);
  for (let i = 0; i < count; i++) {
    const pos = run.s + (((i + 0.5) * span) / count) | 0;
    samples.push(dir === 0 ? depth[run.c * lineLen + pos] : depth[pos * lineCount + run.c]);
  }
  samples.sort((a, b) => a - b);
  return samples[samples.length >> 1];
}

/**
 * 按行（或列）扫一遍，得到两组线带：
 *  - raw：原始墨段组成的线带（一段真实画出来的线）；
 *  - bridged：同一行里间距 ≤ k 的墨段桥接后组成的线带（门洞两侧的墙接成一条）。
 *    桥接规则：碎片之间不互接（文字笔画连不成线），两段长线的线厚要相近（贴墙放的家具细线不往粗墙上接），
 *    中间夹的碎片只是过渡（门弧、压在墙线端头上的文字不会把接力断掉）。
 */
function extractBands(buf: Uint8Array, lineLen: number, lineCount: number, dir: 0 | 1, k: number, depth: Int32Array): { bridged: Band[]; raw: Band[] } {
  const bridged: Band[] = [];
  const raw: Band[] = [];
  let openBridged: Band[] = [];
  let openRaw: Band[] = [];
  const lineRuns: LineRun[] = [];
  const merged: LineRun[] = [];
  const helperLimit = HELPER_RUN_PX;
  for (let c = 0; c < lineCount; c++) {
    lineRuns.length = 0;
    const base = c * lineLen;
    let p = 0;
    while (p < lineLen) {
      if (buf[base + p] !== 0) {
        const s = p;
        do p++;
        while (p < lineLen && buf[base + p] !== 0);
        const run: LineRun = { c, s, e: p, ink: p - s, thickness: 1 };
        run.thickness = measureThickness(depth, lineLen, lineCount, run, dir);
        lineRuns.push(run);
      } else p++;
    }
    openRaw = attachRuns(raw, openRaw, dir, c, lineRuns);
    merged.length = 0;
    for (let i = 0; i < lineRuns.length; ) {
      const first = lineRuns[i];
      let j = i;
      // 一组桥接 = 一段段「够长」的线（锚点）+ 夹在长线之间 / 贴在起点前的碎片（文字笔画、门弧、抗锯齿断点）。
      //  - 碎片之间不互接：没有锚点时最多只允许起点前贴一个碎片（文字笔画连不成线）
      //  - 两段长线的间距从锚点末端量起 ≤ k，线厚相近；中间的碎片只是过渡，量距和比厚都不算它们
      //  - 锚点之后的碎片先记为「暂定」，后面接不上长线就丢掉（竖扫穿过横墙线时不会把家具线接到横墙上）
      let anchor: LineRun | null = first.e - first.s >= helperLimit ? first : null;
      let e = first.e;
      let ink = first.ink;
      let pendingInk = 0;
      let pendingEnd = e;
      while (j + 1 < lineRuns.length) {
        const cur = lineRuns[j];
        const next = lineRuns[j + 1];
        const nextIsLine = next.e - next.s >= helperLimit;
        if (nextIsLine) {
          if (anchor) {
            if (next.s - anchor.e > k) break;
            const thin = Math.min(anchor.thickness, next.thickness);
            const thick = Math.max(anchor.thickness, next.thickness);
            if (thin < thick * BRIDGE_THICKNESS_RATIO) break;
          } else if (j > i || next.s - first.e > helperLimit) {
            break;
          }
          ink += pendingInk + next.ink;
          e = next.e;
          pendingInk = 0;
          anchor = next;
        } else {
          if (!anchor) break;
          if (next.s - anchor.e > k) break;
          pendingInk += next.ink;
          pendingEnd = next.e;
        }
        j++;
      }
      merged.push({ c, s: first.s, e, ink, thickness: (anchor ?? first).thickness });
      i = j + 1;
    }
    openBridged = attachRuns(bridged, openBridged, dir, c, merged);
  }
  for (const band of bridged) finalizeCoverage(band);
  for (const band of raw) finalizeCoverage(band);
  return { bridged, raw };
}

function markBand(band: Band, mask: Uint8Array, width: number): void {
  for (const run of band.runs) {
    if (band.dir === 0) {
      const base = run.c * width;
      for (let x = run.s; x < run.e; x++) mask[base + x] = 1;
    } else {
      for (let y = run.s; y < run.e; y++) mask[y * width + run.c] = 1;
    }
  }
}

/** 线带沿线某一端（容忍相邻 1 条线的抗锯齿缝）是否已经贴到墙网上。 */
function endTouchesWall(band: Band, mask: Uint8Array, width: number, height: number, atStart: boolean): boolean {
  const lineCount = band.dir === 0 ? height : width;
  const limit = band.dir === 0 ? width : height;
  for (let c = band.c0 - 1; c <= band.c0 + band.h; c++) {
    if (c < 0 || c >= lineCount) continue;
    for (const run of band.runs) {
      const pos = atStart ? run.s - 1 : run.e;
      if (pos < 0 || pos >= limit) continue;
      if (band.dir === 0 ? mask[c * width + pos] : mask[pos * width + c]) return true;
    }
  }
  return false;
}

/** 线段是否已经被墙网盖住（同一批墨的子段，不必重复补）。 */
function coveredByMask(band: Band, mask: Uint8Array, width: number, height: number): boolean {
  const limit = band.dir === 0 ? width : height;
  const samples = [band.runs[0], band.runs[band.runs.length - 1]];
  for (const run of samples) {
    for (const pos of [run.s, (run.s + run.e) >> 1, run.e - 1]) {
      if (pos < 0 || pos >= limit) continue;
      if (!mask[band.dir === 0 ? run.c * width + pos : pos * width + run.c]) return false;
    }
  }
  return true;
}

/** 种子长线段：长度 ≥ 图宽/高的 12%，且沿线墨覆盖率够（或有一行是实线） */
function markSeeds(bridged: Band[], lineLen: number): void {
  const lmin = Math.max(8, Math.round(LONG_RUN_RATIO * lineLen));
  for (const band of bridged) band.seed = band.e - band.s >= lmin && (band.coverage >= MIN_LINE_COVERAGE || band.solid);
}

/** 主流墙线线宽：两个方向的种子长线段合起来，按总长度加权取众数（一样长时取更粗的：墙比标注线粗） */
function mainWallThickness(seeded: Band[][]): number {
  const weights = new Map<number, number>();
  for (const bands of seeded) {
    for (const band of bands) {
      if (!band.seed) continue;
      weights.set(band.thickness, (weights.get(band.thickness) ?? 0) + (band.e - band.s));
    }
  }
  let wallRef = 0;
  let bestWeight = -1;
  [...weights.entries()].sort((a, b) => a[0] - b[0]).forEach(([h, weight]) => {
    if (weight >= bestWeight) {
      bestWeight = weight;
      wallRef = h;
    }
  });
  return wallRef;
}

/** 一个方向上的墙线判定：种子长线段 → 平行等距细线（踏步/文字行）排除 → 平行伴线 → 补碰到墙网的短段。 */
function acceptDirection(bridged: Band[], raw: Band[], lineLen: number, wallRef: number, mask: Uint8Array, width: number, height: number, params: PipelineParams): void {
  const minThick = Math.max(1, Math.round(0.75 * wallRef));
  for (const band of bridged) band.eligible = band.seed || (band.e - band.s >= params.lmin2 && (band.coverage >= MIN_LINE_COVERAGE || band.solid));
  for (const band of raw) band.eligible = band.e - band.s >= params.lmin2;
  const eligible = bridged.concat(raw).filter((band) => band.eligible).sort((a, b) => a.c0 - b.c0);
  const overlapOf = (a: Band, b: Band) => Math.min(a.e, b.e) - Math.max(a.s, b.s);
  // 粗线（和主流墙线一样粗）是可靠的墙；细线的取舍要看它像不像墙。单线图（墙线 1px）没有粗细可言，谁都不算可靠
  const reliable = wallRef >= 2;
  const wallReliable = (band: Band) => reliable && band.thickness >= minThick;
  // 一串等距平行细线（≥ 4 条、互相重叠）= 楼梯踏步 / 文字行 / 尺寸线，不当墙。
  // 和主流墙线一样粗的不参与（一排等大房间之间 3px 的隔墙、被门洞切开的粗墙碎段都不能被当成踏步；三线窗只有 3 条，不够数）；
  // 重叠的对方至少要有一小段长（竖线在横扫里只有 1–2px 宽，不能算作踏步的同伴）
  for (const band of eligible) {
    if (wallReliable(band)) continue;
    let neighbors = 0;
    for (const other of eligible) {
      if (other === band || wallReliable(other)) continue;
      const gap = other.c0 > band.c0 ? other.c0 - (band.c0 + band.h) : band.c0 - (other.c0 + other.h);
      if (gap < 1 || gap > params.dMax) continue;
      const shorter = Math.min(band.e - band.s, other.e - other.s);
      if (shorter < params.lmin2) continue;
      if (overlapOf(band, other) * 2 >= shorter) neighbors++;
    }
    if (neighbors + 1 >= LADDER_MIN_LINES) band.ladder = true;
  }
  // 平行伴线：间隙 ≥ 1、起点距 ≤ dMax、重叠 ≥ 较长者一半（双线墙的两条线等长；床沿只与枕头短短一截重叠，不算）
  for (let i = 0; i < eligible.length; i++) {
    const a = eligible[i];
    for (let j = i + 1; j < eligible.length; j++) {
      const b = eligible[j];
      if (b.c0 > a.c0 + a.h + params.dMax) break;
      if (b.c0 - (a.c0 + a.h) < 1) continue;
      if (overlapOf(a, b) * 2 >= Math.max(a.e - a.s, b.e - b.s)) {
        a.partner = true;
        b.partner = true;
      }
    }
  }
  const isWallLike = (band: Band) => band.thickness >= minThick || band.partner;
  // 粗线（和主流墙线一样粗）的短段是墙垛、柱，碰到墙就补；细线短段要两端都碰到墙才补，
  // 否则靠墙的家具轮廓（一端碰墙）会被当成隔墙
  for (const band of bridged) {
    if (band.seed && !band.ladder && isWallLike(band)) {
      band.accepted = true;
      markBand(band, mask, width);
    }
  }
  const fill = (bands: Band[]) => {
    let changed = false;
    for (const band of bands) {
      if (band.accepted || !band.eligible || band.ladder || !isWallLike(band)) continue;
      if (coveredByMask(band, mask, width, height)) continue;
      const start = endTouchesWall(band, mask, width, height, true);
      const end = endTouchesWall(band, mask, width, height, false);
      if (!start && !end) continue;
      if (!wallReliable(band) && !(start && end)) continue;
      band.accepted = true;
      markBand(band, mask, width);
      changed = true;
    }
    return changed;
  };
  for (let round = 0; round < 3; round++) {
    const changedBridged = fill(bridged);
    const changedRaw = fill(raw);
    if (!changedBridged && !changedRaw) break;
  }
  sealWindows(eligible.filter((band) => !band.ladder && isWallLike(band)), eligible.filter((band) => !band.ladder && band.thickness < minThick), lineLen, mask, width, params.dMax);
}

/**
 * 窗洞：墙线在窗口处断开，中间留一根贯通的细线（三线窗）。同一轨道上两段像墙的线之间若有这样的细线跨过缺口，
 * 缺口就按墙封上（比门洞宽得多的窗靠门洞宽度是桥接不了的）。断在窗口处的墙段常常因为只有一端碰墙没被判成墙，
 * 所以这里不要求两段已经被接受。
 */
function sealWindows(walls: Band[], thinLines: Band[], lineLen: number, mask: Uint8Array, width: number, dMax: number): void {
  const slack = Math.max(4, 0.02 * lineLen);
  for (let i = 0; i < walls.length; i++) {
    const a = walls[i];
    for (let j = 0; j < walls.length; j++) {
      const b = walls[j];
      if (i === j || b.dir !== a.dir || Math.abs(b.c0 - a.c0) > 1 || Math.abs(b.h - a.h) > 1 || b.s <= a.e) continue;
      if (b.s - a.e > 0.5 * lineLen) continue;
      let covered = false;
      for (const c of thinLines) {
        if (c.dir !== a.dir || c.c0 < a.c0 - dMax || c.c0 > a.c0 + a.h + dMax || c.s > a.e + slack || c.e < b.s - slack) continue;
        covered = true;
        if (!c.accepted) {
          c.accepted = true;
          markBand(c, mask, width);
        }
        break;
      }
      if (!covered) continue;
      // 封上缺口后两段就成了贯通的墙，一并标进掩膜
      for (const piece of [a, b]) {
        if (piece.accepted) continue;
        piece.accepted = true;
        markBand(piece, mask, width);
      }
      if (a.dir === 0) {
        for (let y = a.c0; y < a.c0 + a.h; y++) for (let x = a.e; x < b.s; x++) mask[y * width + x] = 1;
      } else {
        for (let x = a.c0; x < a.c0 + a.h; x++) for (let y = a.e; y < b.s; y++) mask[y * width + x] = 1;
      }
    }
  }
}

function dilate(mask: Uint8Array, width: number, height: number, radius: number, box: Box): Uint8Array {
  if (radius <= 0) return mask;
  const tmp = new Uint8Array(width * height);
  const out = new Uint8Array(width * height);
  // 横向只会把 mask 包围盒里的行往外扩；竖向最多再往外扫 radius 行、radius 列
  const yEnd = Math.min(height - 1, box.y1 + radius);
  const xLo = Math.max(0, box.x0 - radius);
  const xHi = Math.min(width - 1, box.x1 + radius);
  for (let y = box.y0; y <= box.y1; y++) {
    const base = y * width;
    for (let x = box.x0; x <= box.x1; x++) {
      if (!mask[base + x]) continue;
      const from = Math.max(0, x - radius);
      const to = Math.min(width - 1, x + radius);
      for (let i = from; i <= to; i++) tmp[base + i] = 1;
    }
  }
  for (let y = box.y0; y <= yEnd; y++) {
    const base = y * width;
    for (let x = xLo; x <= xHi; x++) {
      if (!tmp[base + x]) continue;
      const from = Math.max(0, y - radius);
      const to = Math.min(height - 1, y + radius);
      for (let i = from; i <= to; i++) out[i * width + x] = 1;
    }
  }
  return out;
}

/** 像素包围盒（含端点） */
interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** 掩膜里为 1 的像素的包围盒；一个都没有返回 null */
function boundsOf(mask: Uint8Array, width: number, height: number): Box | null {
  let y0 = -1;
  let y1 = -1;
  let x0 = width;
  let x1 = -1;
  for (let y = 0; y < height; y++) {
    const base = y * width;
    let first = -1;
    for (let x = 0; x < width; x++) {
      if (mask[base + x]) {
        first = x;
        break;
      }
    }
    if (first < 0) continue;
    let last = width - 1;
    while (!mask[base + last]) last--;
    if (y0 < 0) y0 = y;
    y1 = y;
    if (first < x0) x0 = first;
    if (last > x1) x1 = last;
  }
  return y0 < 0 ? null : { x0, y0, x1, y1 };
}

/** 包围盒四边各外扩 by 像素并裁到图内 */
function expandBox(box: Box, by: number, width: number, height: number): Box {
  return {
    x0: Math.max(0, box.x0 - by),
    y0: Math.max(0, box.y0 - by),
    x1: Math.min(width - 1, box.x1 + by),
    y1: Math.min(height - 1, box.y1 + by)
  };
}

interface Component {
  id: number;
  area: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  maxDist: number;
  seedX: number;
  seedY: number;
}

/** 扫描线泛洪里「已压栈、还没展开」的段首标记；labels 的其他取值是 0（未访问）、-1（室外）、≥1（区域号） */
const QUEUED = -2;

/** 从四边泛洪得室外（label = -1），其余非墙 4 连通域逐个标号（label ≥ 1）；墙像素保持 0。 */
function labelRegions(mask: Uint8Array, width: number, height: number, box: Box | null = null): { labels: Int32Array; components: Component[] } {
  const total = width * height;
  const labels = new Int32Array(total);
  const components: Component[] = [];
  // 给了墨的包围盒就只泛洪盒子里面：盒外的像素只可能是室外，直接标 -1，四边泛洪改成从盒子的四条边起。
  // 盒子的边在墨的外侧至少 1 像素，盒内的室外整片都连得到盒边，所以结果与全图泛洪完全一样
  let x0 = 0;
  let y0 = 0;
  let x1 = width - 1;
  let y1 = height - 1;
  if (box) {
    x0 = box.x0;
    y0 = box.y0;
    x1 = box.x1;
    y1 = box.y1;
    labels.fill(-1, 0, y0 * width);
    labels.fill(-1, (y1 + 1) * width, total);
    for (let y = y0; y <= y1; y++) {
      const base = y * width;
      labels.fill(-1, base, base + x0);
      labels.fill(-1, base + x1 + 1, base + width);
    }
  }
  // 扫描线泛洪：一次填满一整段连续像素，再把上下两行里与这段同列、还没访问的自由像素各压一个段首。
  // 连通关系与逐像素泛洪完全一致，但省掉了每个像素的行列换算和绝大部分压栈。
  const stack = new Int32Array((x1 - x0 + 1) * (y1 - y0 + 1));
  let top = 0;
  const pushRuns = (from: number, to: number) => {
    let inRun = false;
    for (let i = from; i <= to; i++) {
      if (labels[i] === 0 && !mask[i]) {
        if (!inRun) {
          stack[top++] = i;
          labels[i] = QUEUED;
        }
        inRun = true;
      } else {
        inRun = false;
      }
    }
  };
  const flood = (start: number, label: number, comp: Component | null) => {
    top = 0;
    stack[top++] = start;
    labels[start] = QUEUED;
    while (top > 0) {
      const idx = stack[--top];
      // 段首可能已被别的段填掉了
      if (labels[idx] !== QUEUED) continue;
      const rowStart = idx - (idx % width);
      const y = (rowStart / width) | 0;
      const rowEnd = rowStart + width - 1;
      let l = idx;
      while (l > rowStart && !mask[l - 1] && labels[l - 1] === 0) l--;
      let r = idx;
      while (r < rowEnd && !mask[r + 1] && labels[r + 1] === 0) r++;
      labels.fill(label, l, r + 1);
      if (comp) {
        comp.area += r - l + 1;
        if (l - rowStart < comp.minX) comp.minX = l - rowStart;
        if (r - rowStart > comp.maxX) comp.maxX = r - rowStart;
        if (y < comp.minY) comp.minY = y;
        if (y > comp.maxY) comp.maxY = y;
      }
      if (y > 0) pushRuns(l - width, r - width);
      if (y < height - 1) pushRuns(l + width, r + width);
    }
  };
  for (let x = x0; x <= x1; x++) {
    const upper = y0 * width + x;
    if (!mask[upper] && labels[upper] === 0) flood(upper, -1, null);
    const bottom = y1 * width + x;
    if (!mask[bottom] && labels[bottom] === 0) flood(bottom, -1, null);
  }
  for (let y = y0; y <= y1; y++) {
    const left = y * width + x0;
    if (!mask[left] && labels[left] === 0) flood(left, -1, null);
    const right = y * width + x1;
    if (!mask[right] && labels[right] === 0) flood(right, -1, null);
  }
  for (let y = y0; y <= y1; y++) {
    const base = y * width;
    for (let x = x0; x <= x1; x++) {
      const i = base + x;
      if (mask[i] || labels[i] !== 0) continue;
      const id = components.length + 1;
      const comp: Component = { id, area: 0, minX: width, minY: height, maxX: 0, maxY: 0, seedX: x, seedY: y, maxDist: 0 };
      components.push(comp);
      flood(i, id, comp);
    }
  }
  return { labels, components };
}

/** 到最近墙像素的倒角距离（正交 3、对角 4），用于求每个封闭区域的最大内切半径。 */
/**
 * 对候选做一次开运算：离墙距离 < OPEN_MIN_DIST 的像素先剔掉，重新连通标记，再把紧挨着留下来的核心的 1 圈像素还回去。
 * 效果是窄于约 2px 的细颈断开（标注线与墙之间的缝、抗锯齿留下的 1px 缝），否则描出的轮廓带着细长触须、包含关系也判不准；
 * 正常房间只是蜕掉一层再长回来，边界不变。
 */
function openRegions(labels: Int32Array, dist: Int32Array, width: number, height: number, box: Box): { labels: Int32Array; components: Component[]; seeds: number[][] } {
  const total = width * height;
  const blocked = new Uint8Array(total);
  // 只扫墨包围盒盖住的行：盒外全是室外（-1）、离墙又远，不会被蜕层也不会被认领
  for (let y = box.y0; y <= box.y1; y++) {
    const base = y * width;
    for (let x = box.x0; x <= box.x1; x++) {
      const i = base + x;
      if (labels[i] === 0 || dist[i] < OPEN_MIN_DIST) blocked[i] = 1;
    }
  }
  const opened = labelRegions(blocked, width, height, box);
  const out = opened.labels;
  // 蜕掉的那层在 labelRegions 里算「墙」，先记成无主（-1），下一步由紧挨着的核心像素认领
  const shed: number[] = [];
  for (let y = box.y0; y <= box.y1; y++) {
    const base = y * width;
    for (let x = box.x0; x <= box.x1; x++) {
      const i = base + x;
      if (blocked[i] && labels[i] > 0) {
        out[i] = -1;
        shed.push(i);
      }
    }
  }
  // 只看蜕掉的像素自己：认领它的是 8 邻域里行序最靠前、同一个原始区域的那个核心像素，
  // 和逐个核心像素扫邻居「先到先得」的结果一样，但不用把每个房间像素的 8 个邻居都查一遍
  for (const idx of shed) {
    const y = (idx / width) | 0;
    const x = idx - y * width;
    const old = labels[idx];
    let claimer = -1;
    for (let dy = -1; dy <= 1 && claimer < 0; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        if (nx < 0 || nx >= width) continue;
        const n = ny * width + nx;
        if (out[n] > 0 && labels[n] === old) {
          claimer = n;
          break;
        }
      }
    }
    if (claimer < 0) continue;
    const id = out[claimer];
    out[idx] = id;
    const comp = opened.components[id - 1];
    if (x < comp.minX) comp.minX = x;
    if (x > comp.maxX) comp.maxX = x;
    if (y < comp.minY) comp.minY = y;
    if (y > comp.maxY) comp.maxY = y;
  }
  // 面积和最大墙距在这一遍光栅扫描里按区域号累加到定长数组，免得逐像素去改对象字段；封水像素标回 0
  // （labelRegions 把它们和室外一起泛洪成了 -1）。顺便把紧挨封水层的候选像素（dist ≤ 4 ⇔ 自己或 8 邻域里有封水像素）
  // 按区域号、按光栅序收成 seeds，后面描轮廓前的认领只用扫这些像素
  const comps = opened.components;
  const areas = new Int32Array(comps.length);
  const maxDists = new Int32Array(comps.length);
  const seeds: number[][] = comps.map(() => []);
  for (let y = box.y0; y <= box.y1; y++) {
    const base = y * width;
    for (let x = box.x0; x <= box.x1; x++) {
      const i = base + x;
      const d = dist[i];
      if (d === 0) {
        out[i] = 0;
        continue;
      }
      const c = out[i] - 1;
      if (c < 0) continue;
      areas[c]++;
      if (d > maxDists[c]) maxDists[c] = d;
      if (d <= 4) seeds[c].push(i);
    }
  }
  for (let c = 0; c < comps.length; c++) {
    comps[c].area = areas[c];
    comps[c].maxDist = maxDists[c];
  }
  return { labels: out, components: comps, seeds };
}

function distanceToWall(mask: Uint8Array, width: number, height: number, box: Box | null): Int32Array {
  const total = width * height;
  const INF = 1 << 28;
  const dist = new Int32Array(total).fill(INF);
  // 只在调用方给的包围盒（墙线外包盒外扩过）外扩 1 像素的带里算：带外的像素只属于室外、离墙至少 2 格，它们的距离值没人读；
  // 带内任意像素到最近墙线的 3-4 chamfer 传播路径不会出带，所以带内的值与全图计算完全相同
  if (!box) return dist;
  const top = box.y0;
  const bottom = box.y1;
  const left = box.x0;
  const right = box.x1;
  for (let y = top; y <= bottom; y++) {
    const base = y * width;
    for (let x = left; x <= right; x++) if (mask[base + x]) dist[base + x] = 0;
  }
  if (top < 0) return dist;
  const y0 = Math.max(0, top - 1);
  const y1 = Math.min(height - 1, bottom + 1);
  const x0 = Math.max(0, left - 1);
  const x1 = Math.min(width - 1, right + 1);
  for (let y = y0; y <= y1; y++) {
    const base = y * width;
    for (let x = x0; x <= x1; x++) {
      const idx = base + x;
      let d = dist[idx];
      if (d === 0) continue;
      if (x > 0) {
        const v = dist[idx - 1] + 3;
        if (v < d) d = v;
      }
      if (y > 0) {
        const up = idx - width;
        let v = dist[up] + 3;
        if (v < d) d = v;
        if (x > 0) {
          v = dist[up - 1] + 4;
          if (v < d) d = v;
        }
        if (x < width - 1) {
          v = dist[up + 1] + 4;
          if (v < d) d = v;
        }
      }
      dist[idx] = d;
    }
  }
  for (let y = y1; y >= y0; y--) {
    const base = y * width;
    for (let x = x1; x >= x0; x--) {
      const idx = base + x;
      let d = dist[idx];
      if (d === 0) continue;
      if (x < width - 1) {
        const v = dist[idx + 1] + 3;
        if (v < d) d = v;
      }
      if (y < height - 1) {
        const down = idx + width;
        let v = dist[down] + 3;
        if (v < d) d = v;
        if (x < width - 1) {
          v = dist[down + 1] + 4;
          if (v < d) d = v;
        }
        if (x > 0) {
          v = dist[down - 1] + 4;
          if (v < d) d = v;
        }
      }
      dist[idx] = d;
    }
  }
  return dist;
}

/**
 * 从 (startX, startY) 出发沿像素边界描一圈：每一步都让区域保持在行进方向的右侧，
 * 在对角 pinch 点（两条出边）优先左转，保证描出来的是一整圈外轮廓；只在拐弯处记顶点。
 */
function traceOuterContour(labels: Int32Array, width: number, height: number, id: number, startX: number, startY: number, maxSteps: number): { points: number[]; perimeter: number } {
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && labels[y * width + x] === id;
  const points: number[] = [startX, startY];
  let vx = startX;
  let vy = startY;
  let dir = DIR_R;
  let steps = 0;
  do {
    const nw = inside(vx - 1, vy - 1);
    const ne = inside(vx, vy - 1);
    const se = inside(vx, vy);
    const sw = inside(vx - 1, vy);
    // 四个方向的出边：区域在这条边的行进方向右侧
    const openOut = [se && !ne, sw && !se, nw && !sw, ne && !nw];
    const left = (dir + 3) & 3;
    const right = (dir + 1) & 3;
    let next = -1;
    if (openOut[left]) next = left;
    else if (openOut[dir]) next = dir;
    else if (openOut[right]) next = right;
    else break;
    if (next !== dir) {
      points.push(vx, vy);
      dir = next;
    }
    vx += DIR_DX[dir];
    vy += DIR_DY[dir];
    steps++;
    if (steps > maxSteps) break;
  } while (vx !== startX || vy !== startY);
  return { points, perimeter: steps };
}

function polygonAreaSq(points: number[]): number {
  const n = points.length / 2;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    sum += points[j * 2] * points[i * 2 + 1] - points[i * 2] * points[j * 2 + 1];
  }
  return Math.abs(sum) / 2;
}

/**
 * 候选 small 是否被候选 big 的外轮廓整个包住：把 big 的轮廓边画成阻挡，从 big 的范围外泛洪，
 * 够不到 small 的任意像素就算包住。不能用射线法：环形的图面在斜角处轮廓会把内圈也串进来，
 * 房间在内圈里相交偶数次；L 形客厅缺口里的房间相交也会是两次。
 */
function contourEncloses(big: Candidate, small: Candidate, width: number, height: number, scratch: Uint8Array, stack: number[]): boolean {
  scratch.fill(0);
  const pts = big.contour;
  const n = pts.length / 2;
  // 轮廓边都在像素边界上，把边两侧的像素都标成阻挡
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const x0 = pts[j * 2];
    const y0 = pts[j * 2 + 1];
    const x1 = pts[i * 2];
    const y1 = pts[i * 2 + 1];
    if (y0 === y1) {
      const lo = Math.min(x0, x1);
      const hi = Math.max(x0, x1);
      for (let x = lo; x < hi; x++) {
        if (y0 > 0) scratch[(y0 - 1) * width + x] = 1;
        if (y0 < height) scratch[y0 * width + x] = 1;
      }
    } else {
      const lo = Math.min(y0, y1);
      const hi = Math.max(y0, y1);
      for (let y = lo; y < hi; y++) {
        if (x0 > 0) scratch[y * width + x0 - 1] = 1;
        if (x0 < width) scratch[y * width + x0] = 1;
      }
    }
  }
  // 从 big 范围外一圈泛洪（范围贴着图片边时从边上的像素出发）
  stack.length = 0;
  const x0 = Math.max(0, big.minX - 1);
  const y0 = Math.max(0, big.minY - 1);
  const x1 = Math.min(width - 1, big.maxX + 1);
  const y1 = Math.min(height - 1, big.maxY + 1);
  for (let x = x0; x <= x1; x++) {
    stack.push(y0 * width + x, y1 * width + x);
  }
  for (let y = y0; y <= y1; y++) {
    stack.push(y * width + x0, y * width + x1);
  }
  while (stack.length > 0) {
    const idx = stack.pop() as number;
    if (idx < 0 || idx >= scratch.length || scratch[idx] !== 0) continue;
    scratch[idx] = 2;
    const x = idx % width;
    const y = (idx / width) | 0;
    if (x > x0) stack.push(idx - 1);
    if (x < x1) stack.push(idx + 1);
    if (y > y0) stack.push(idx - width);
    if (y < y1) stack.push(idx + width);
  }
  // small 的像素只要有一处够得到（值仍为 0 的不是泛洪到的），就没被包住；这里查它的四个角和中心附近的范围边
  for (let x = small.minX; x <= small.maxX; x += Math.max(1, ((small.maxX - small.minX) / 8) | 0)) {
    if (scratch[small.minY * width + x] === 0 && scratch[small.maxY * width + x] === 0) return true;
  }
  return false;
}

function segmentDistanceSq(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq > 0 ? ((px - ax) * dx + (py - ay) * dy) / lenSq : 0;
  t = clamp(t, 0, 1);
  const ex = ax + t * dx - px;
  const ey = ay + t * dy - py;
  return ex * ex + ey * ey;
}

/** Douglas–Peucker（迭代版）：标记 [from, to] 之间要保留的顶点下标，下标按 n 取模环绕。 */
function simplifyRange(points: number[], n: number, from: number, to: number, tolerance: number, keep: Uint8Array): void {
  const stack: number[] = [from, to];
  while (stack.length > 0) {
    const b = stack.pop() as number;
    const a = stack.pop() as number;
    const length = (b - a + n) % n;
    if (length <= 1) continue;
    const ax = points[a * 2];
    const ay = points[a * 2 + 1];
    const bx = points[b * 2];
    const by = points[b * 2 + 1];
    let best = -1;
    let bestDist = tolerance * tolerance;
    for (let i = 1; i < length; i++) {
      const idx = (a + i) % n;
      const d = segmentDistanceSq(points[idx * 2], points[idx * 2 + 1], ax, ay, bx, by);
      if (d > bestDist) {
        bestDist = d;
        best = idx;
      }
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push(a, best, best, b);
    }
  }
}

function simplifyClosed(points: number[], tolerance: number): TracePoint[] {
  const n = points.length / 2;
  if (n <= 4) return Array.from({ length: n }, (_, i) => [points[i * 2], points[i * 2 + 1]] as TracePoint);
  // 闭合多边形没有天然端点：先固定离起点最远的顶点，再分两段做
  let far = 1;
  let best = -1;
  for (let i = 1; i < n; i++) {
    const dx = points[i * 2] - points[0];
    const dy = points[i * 2 + 1] - points[1];
    const d = dx * dx + dy * dy;
    if (d > best) {
      best = d;
      far = i;
    }
  }
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[far] = 1;
  simplifyRange(points, n, 0, far, tolerance, keep);
  simplifyRange(points, n, far, 0, tolerance, keep);
  const out: TracePoint[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push([points[i * 2], points[i * 2 + 1]]);
  // 再扫几遍：去掉离「前后两点的连线」不到容差的顶点（分两段递归时接缝处会漏掉 1px 的小台阶）
  for (let pass = 0; pass < 3; pass++) {
    let removed = false;
    for (let i = out.length - 1; i >= 0 && out.length > 4; i--) {
      const a = out[(i + out.length - 1) % out.length];
      const b = out[(i + 1) % out.length];
      if (segmentDistanceSq(out[i][0], out[i][1], a[0], a[1], b[0], b[1]) < tolerance * tolerance) {
        out.splice(i, 1);
        removed = true;
      }
    }
    if (!removed) break;
  }
  return out;
}

/** 由门洞宽度推出其余几何参数（都相对图片尺寸）。 */
function deriveParams(width: number, height: number, k: number): PipelineParams {
  const short = Math.min(width, height);
  return {
    k,
    lmin2: Math.max(8, Math.round(0.02 * short)),
    dMax: Math.max(6, Math.round(0.04 * short)),
    thicken: clamp(Math.round(0.003 * short), 1, 3)
  };
}

/** 加厚后的墙体掩膜按 4 连通分块，只留最大块以及不小于它 25% 的块：孤立的家具轮廓、图签框不在主墙网上。 */
/** 加厚后的墙体掩膜按 4 连通分块，只留最大块以及不小于它 25% 的块：孤立的家具轮廓、图签框不在主墙网上。 */
function keepMainWallNetwork(sealed: Uint8Array, width: number, height: number, box: Box | null): void {
  const total = width * height;
  const x0 = box ? box.x0 : 0;
  const y0 = box ? box.y0 : 0;
  const x1 = box ? box.x1 : width - 1;
  const y1 = box ? box.y1 : height - 1;
  // 每个封水像素记所属墙网编号（1 起），只记每个墙网的像素数，不存像素列表；封水像素都在包围盒里，只扫盒子
  const compId = new Int32Array(total);
  const stack = new Int32Array(total);
  const sizes: number[] = [];
  for (let y = y0; y <= y1; y++) {
    const base = y * width;
    for (let x = x0; x <= x1; x++) {
      const i = base + x;
      if (!sealed[i] || compId[i]) continue;
      const id = sizes.length + 1;
      let size = 0;
      let top = 0;
      stack[top++] = i;
      compId[i] = id;
      while (top > 0) {
        const idx = stack[--top];
        size++;
        const x = idx % width;
        const y = (idx / width) | 0;
        if (x > 0 && sealed[idx - 1] && !compId[idx - 1]) {
          compId[idx - 1] = id;
          stack[top++] = idx - 1;
        }
        if (x < width - 1 && sealed[idx + 1] && !compId[idx + 1]) {
          compId[idx + 1] = id;
          stack[top++] = idx + 1;
        }
        if (y > 0 && sealed[idx - width] && !compId[idx - width]) {
          compId[idx - width] = id;
          stack[top++] = idx - width;
        }
        if (y < height - 1 && sealed[idx + width] && !compId[idx + width]) {
          compId[idx + width] = id;
          stack[top++] = idx + width;
        }
      }
      sizes.push(size);
    }
  }
  if (sizes.length < 2) return;
  let largest = 0;
  for (const s of sizes) if (s > largest) largest = s;
  const keep = new Uint8Array(sizes.length);
  for (let c = 0; c < sizes.length; c++) if (sizes[c] >= MIN_WALL_COMPONENT_RATIO * largest) keep[c] = 1;
  for (let y = y0; y <= y1; y++) {
    const base = y * width;
    for (let x = x0; x <= x1; x++) {
      const id = compId[base + x];
      if (id && !keep[id - 1]) sealed[base + x] = 0;
    }
  }
}

/**
 * 一次完整识别（给定阈值与门洞宽度）：墨掩膜 → 线带 → 墙线 → 加厚封水 → 连通域 → 过滤 → 外轮廓。
 */
function runPipeline(gray: Uint8Array, width: number, height: number, threshold: number, params: PipelineParams, minRoomAreaRatio: number): PipelineOutput {
  const total = width * height;
  const ink = new Uint8Array(total);
  let inkCount = 0;
  for (let i = 0; i < total; i++) {
    if (gray[i] < threshold) {
      ink[i] = 1;
      inkCount++;
    }
  }
  const inkRatio = total > 0 ? inkCount / total : 0;
  const inkT = transpose(ink, width, height);
  const horizontal = extractBands(ink, width, height, 0, params.k, verticalInkDepth(ink, width, height));
  const vertical = extractBands(inkT, height, width, 1, params.k, horizontalInkDepth(ink, width, height));
  const mask = new Uint8Array(total);
  markSeeds(horizontal.bridged, width);
  markSeeds(vertical.bridged, height);
  const wallRef = mainWallThickness([horizontal.bridged, vertical.bridged]);
  acceptDirection(horizontal.bridged, horizontal.raw, width, wallRef, mask, width, height, params);
  acceptDirection(vertical.bridged, vertical.raw, height, wallRef, mask, width, height, params);
  // 后面几步只在墨的包围盒外扩几像素的范围内有意义：封水层不会超出墨包围盒外扩 thicken，蜕层/认领再往外 1 格，
  // 所以各步拿到的盒子边都在墨的外侧，结果与全图计算完全一致
  const maskBox = boundsOf(mask, width, height);
  const full: Box = { x0: 0, y0: 0, x1: width - 1, y1: height - 1 };
  const box = maskBox ? expandBox(maskBox, params.thicken + 2, width, height) : full;
  const sealed = dilate(mask, width, height, params.thicken, maskBox ?? full);
  keepMainWallNetwork(sealed, width, height, box);
  const dist = distanceToWall(sealed, width, height, box);
  const { labels, components, seeds } = openRegions(labelRegions(sealed, width, height, box).labels, dist, width, height, box);
  const short = Math.min(width, height);
  let maxRadius = 0;
  const radiusOf = new Float64Array(components.length);
  for (let ci = 0; ci < components.length; ci++) {
    const radius = components[ci].maxDist / 3;
    radiusOf[ci] = radius;
    if (radius > maxRadius) maxRadius = radius;
  }
  // 细长条：双线墙白缝、楼梯踏步格、标注带——最大内切半径太小
  const minRadius = Math.max(3, Math.min(0.03 * short, 0.3 * maxRadius));
  const candidates: Candidate[] = [];
  // 描轮廓前把候选紧贴的、加厚时被盖住但原始不是墙的像素还给候选：从候选边界出发在封水层里向外泛洪，最多走 thicken 步
  // （8 邻域，所以直角不会被啃成斜角），碰到原始墙线就停。轮廓因此贴着墙线内侧而不是加厚后的边；
  // 双线墙之间被封水盖住的白缝只在洞口处被还回来两三个像素，不会被整条划进房间。两个候选夹着的封水像素先到先得。
  const grown = labels.slice();
  const depthOf = new Int16Array(width * height);
  const frontier: number[] = [];
  const claim = (idx: number, id: number, depth: number) => {
    if (!sealed[idx] || mask[idx] || grown[idx] !== 0) return;
    grown[idx] = id;
    depthOf[idx] = depth;
    frontier.push(idx);
  };
  const spread = (idx: number, id: number) => {
    const x = idx % width;
    const y = (idx / width) | 0;
    const depth = depthOf[idx] + 1;
    if (depth > params.thicken) return;
    const left = x > 0;
    const right = x < width - 1;
    const up = y > 0;
    const down = y < height - 1;
    if (left) claim(idx - 1, id, depth);
    if (right) claim(idx + 1, id, depth);
    if (up) claim(idx - width, id, depth);
    if (down) claim(idx + width, id, depth);
    if (left && up) claim(idx - width - 1, id, depth);
    if (right && up) claim(idx - width + 1, id, depth);
    if (left && down) claim(idx + width - 1, id, depth);
    if (right && down) claim(idx + width + 1, id, depth);
  };
  // 只有紧挨着封水层的候选像素才 claim 得到东西；seeds 是 openRegions 按区域、按光栅序收好的这些像素，
  // 逐候选按表扫描和逐像素扫包围盒的认领顺序完全一致；多出来的 spread 调用（封水邻居已被认领）在 claim 里直接返回
  for (let ci = 0; ci < components.length; ci++) {
    if (radiusOf[ci] < minRadius) continue;
    frontier.length = 0;
    const comp = components[ci];
    for (const idx of seeds[ci]) spread(idx, comp.id);
    while (frontier.length > 0) spread(frontier.pop() as number, comp.id);
  }
  for (let ci = 0; ci < components.length; ci++) {
    const comp = components[ci];
    if (radiusOf[ci] < minRadius) continue;
    // 起点取还完像素后最上面一行最左边的像素：它的上方、左方都不属于候选，第一步往右走是合法的边界边
    let startX = -1;
    let startY = -1;
    for (let y = Math.max(0, comp.minY - params.thicken); y <= comp.maxY && startX < 0; y++) {
      const base = y * width;
      for (let x = Math.max(0, comp.minX - params.thicken); x <= comp.maxX; x++) {
        if (grown[base + x] === comp.id) {
          startX = x;
          startY = y;
          break;
        }
      }
    }
    if (startX < 0) continue;
    const traced = traceOuterContour(grown, width, height, comp.id, startX, startY, 8 * comp.area + 1024);
    if (traced.points.length < 8) continue;
    // 范围取自轮廓（贴墙内侧之后的多边形范围），而不是封水前的像素范围，这样 bbox 与 points 一致
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < traced.points.length; i += 2) {
      if (traced.points[i] < minX) minX = traced.points[i];
      if (traced.points[i] > maxX) maxX = traced.points[i];
      if (traced.points[i + 1] < minY) minY = traced.points[i + 1];
      if (traced.points[i + 1] > maxY) maxY = traced.points[i + 1];
    }
    candidates.push({
      area: polygonAreaSq(traced.points),
      minX,
      minY,
      maxX,
      maxY,
      contour: traced.points,
      perimeter: traced.perimeter
    });
  }
  candidates.sort((a, b) => b.area - a.area);
  // 包含关系（按面积从大到小，容器取最大的那个 = 图面或大房间）
  const containers: number[] = new Array(candidates.length).fill(-1);
  const contained: number[][] = candidates.map(() => []);
  const scratch = new Uint8Array(width * height);
  const stack: number[] = [];
  for (let i = 0; i < candidates.length; i++) {
    const big = candidates[i];
    for (let j = i + 1; j < candidates.length; j++) {
      const small = candidates[j];
      if (small.minX < big.minX || small.minY < big.minY || small.maxX > big.maxX || small.maxY > big.maxY) continue;
      if (!contourEncloses(big, small, width, height, scratch, stack)) continue;
      contained[i].push(j);
      // 容器取最小的那个（循环按面积从大到小，最后一次赋值最小）：家具格子算给它所在的房间，而不是包着一切的图面
      containers[j] = i;
    }
  }
  const dropReason = new Uint8Array(candidates.length);
  const sheetLike = new Uint8Array(candidates.length);
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const bboxW = c.maxX - c.minX + 1;
    const bboxH = c.maxY - c.minY + 1;
    // 长宽比 ≥ 4 的条按厚度判：2×面积/周长 ≈ 短边；尺寸标注带太薄，走廊够厚
    if (Math.max(bboxW, bboxH) >= THIN_BAND_ASPECT * Math.min(bboxW, bboxH) && (2 * c.area) / c.perimeter < THIN_BAND_MIN_THICKNESS * short) {
      dropReason[i] = 3;
      continue;
    }
    if (contained[i].length < 2) continue;
    // 包着 ≥2 个候选、其中最大的又有自己 1/4 大的是图面（图纸边框与外墙之间围出的环形空白），不是房间：
    // 房间里被整个包住的只是家具 / 柱子的小格子，远没有房间大
    let biggest = 0;
    for (const j of contained[i]) biggest = Math.max(biggest, candidates[j].area);
    if (biggest >= SHEET_INNER_RATIO * c.area) {
      sheetLike[i] = 1;
      dropReason[i] = 1;
    }
  }
  for (let j = 0; j < candidates.length; j++) {
    const container = containers[j];
    // 被房间整个包住的是家具 / 柱子的轮廓，不是房间（房间之间隔着墙，谁也包不住谁）；被图面包住的照常保留
    if (container >= 0 && !sheetLike[container] && dropReason[container] === 0) dropReason[j] = 2;
  }
  const kept = candidates.filter((_, i) => dropReason[i] === 0);
  const maxArea = kept.length > 0 ? kept[0].area : 0;
  return { inkRatio, wallMask: sealed, candidates: kept.filter((c) => c.area >= minRoomAreaRatio * maxArea) };
}

interface EvalEntry {
  threshold: number;
  k: number;
  rooms: number;
  area: number;
}

/**
 * 按低分辨率评估结果排序：先选阈值（有房间且围出面积接近最大的最暗阈值），再选门洞宽度
 * （从小到大，房间数不能少、面积不能明显缩水才换大的）。其余按「有房间 > 围出面积 > 更暗 > 门洞更小」排在后面当备选。
 */
function orderCandidates(entries: EvalEntry[]): EvalEntry[] {
  const anyRooms = entries.some((e) => e.rooms >= 2);
  // 面积基准只取「围出 ≥2 个房间」的条目：只围出一个大块（图面、漏成一片的开放空间）的阈值不能当基准
  const maxArea = entries.reduce((m, e) => (e.rooms >= 2 ? Math.max(m, e.area) : m), 0);
  const thresholds = Array.from(new Set(entries.map((e) => e.threshold))).sort((a, b) => a - b);
  const bestOf = (t: number) => {
    let best = entries.find((e) => e.threshold === t) as EvalEntry;
    for (const e of entries) {
      if (e.threshold !== t) continue;
      const eGood = e.rooms >= 2 ? 1 : 0;
      const bestGood = best.rooms >= 2 ? 1 : 0;
      if (eGood > bestGood || (eGood === bestGood && e.area > best.area)) best = e;
    }
    return best;
  };
  const byThreshold = thresholds.map(bestOf);
  let chosen = byThreshold.find((e) => (!anyRooms || e.rooms >= 2) && e.area >= THRESHOLD_AREA_KEEP * maxArea);
  if (!chosen) chosen = byThreshold.slice().sort((a, b) => b.area - a.area || a.threshold - b.threshold)[0];
  const sameThreshold = entries.filter((e) => e.threshold === chosen.threshold).sort((a, b) => a.k - b.k);
  let current = sameThreshold[0];
  for (let i = 1; i < sameThreshold.length; i++) {
    const e = sameThreshold[i];
    const moreRooms = e.rooms > current.rooms && e.area >= GAP_SWITCH_AREA_KEEP * current.area;
    const sameRoomsMoreArea = e.rooms === current.rooms && e.area > 0 && e.area >= GAP_SWITCH_GAIN * current.area;
    if ((current.rooms < 2 && e.rooms >= 2) || moreRooms || sameRoomsMoreArea) current = e;
  }
  const rest = entries
    .filter((e) => e !== current)
    .sort((a, b) => (b.rooms >= 2 ? 1 : 0) - (a.rooms >= 2 ? 1 : 0) || b.area - a.area || a.threshold - b.threshold || a.k - b.k);
  return [current, ...rest];
}

export function autotraceFloorplan(image: RgbaImage, options: AutotraceOptions = {}): AutotraceResult {
  const isZh = !options.language || /^zh(?:$|[-_])/i.test(options.language);
  const width = Math.floor(Number(image && image.width) || 0);
  const height = Math.floor(Number(image && image.height) || 0);
  const total = Math.max(0, width * height);
  if (!image || !image.data || width <= 0 || height <= 0 || image.data.length < width * height * 4) {
    return {
      regions: [],
      inkThreshold: 0,
      inkRatio: 0,
      wallMask: new Uint8Array(total),
      ok: false,
      reason: width <= 0 || height <= 0
        ? (isZh ? "图片尺寸无效，无法识别" : "Invalid image dimensions.")
        : (isZh ? "像素数据长度与尺寸不符，无法识别" : "Pixel buffer length does not match image dimensions.")
    };
  }
  const minRoomAreaRatio = clamp(Number(options.minRoomAreaRatio ?? 0.02), 0, 1);
  const simplifyTolerance = Math.max(0, Number(options.simplifyTolerancePx ?? 1.5));
  const gray = toGray(image);
  const hist = histogram(gray);
  const otsu = otsuThreshold(hist);
  const fixedThreshold = options.inkThreshold != null && Number.isFinite(options.inkThreshold);
  const fixedGap = options.maxDoorGapPx != null && Number.isFinite(options.maxDoorGapPx);
  const gapDefault = Math.max(4, Math.round(0.11 * Math.min(width, height)));
  const gaps = fixedGap ? [Math.max(2, Math.round(options.maxDoorGapPx as number))] : DOOR_GAP_LADDER.map((m) => Math.max(4, Math.round(gapDefault * m)));
  let tried: number[];
  if (fixedThreshold) {
    tried = [clamp(Math.round(options.inkThreshold as number), 0, 255)];
  } else {
    const ladder: number[] = [];
    for (const ratio of THRESHOLD_LADDER) {
      const t = clamp(Math.round(otsu * ratio), 1, 254);
      if (!ladder.includes(t)) ladder.push(t);
    }
    // 真正试的阈值：墨占比要在合理范围里，否则围不出房间还白算
    tried = ladder.filter((t) => {
      const r = inkRatioAt(hist, t);
      return r >= CANDIDATE_INK_MIN && r <= CANDIDATE_INK_MAX;
    });
    if (tried.length === 0) tried = [clamp(otsu, 1, 254)];
    // 墨像素数相同的阈值得到的是同一张墨掩膜（纯黑白线稿上 7 档阈值全是同一张图），只保留最暗的那档：结果完全一样，低分辨率评估少算几遍
    const seenInkCounts = new Set<number>();
    tried = tried.filter((t) => {
      let count = 0;
      for (let i = 0; i < t; i++) count += hist[i];
      if (seenInkCounts.has(count)) return false;
      seenInkCounts.add(count);
      return true;
    });
  }
  const pairs: Array<{ threshold: number; k: number }> = [];
  for (const t of tried) for (const k of gaps) pairs.push({ threshold: t, k });
  // 所有候选阈值下墨都太多 / 太少：不用再算了
  const blank = (reason: string): AutotraceResult => ({
    regions: [],
    inkThreshold: tried[0],
    inkRatio: inkRatioAt(hist, tried[0]),
    wallMask: new Uint8Array(total),
    ok: false,
    reason
  });
  if (tried.every((t) => inkRatioAt(hist, t) > MAX_INK_RATIO)) {
    const pct = (inkRatioAt(hist, tried[tried.length - 1]) * 100).toFixed(0);
    return blank(isZh
      ? `墨占至少 ${pct}%，超过 45%：画面过深（照片或大片深色填充），不像户型线稿`
      : `Ink covers at least ${pct}% (>45%): image is too dark (photo or solid fill) to be a floorplan line drawing.`);
  }
  if (tried.every((t) => inkRatioAt(hist, t) < MIN_INK_RATIO)) {
    const pct = (inkRatioAt(hist, tried[0]) * 100).toFixed(2);
    const minPct = (MIN_INK_RATIO * 100).toFixed(1);
    return blank(isZh
      ? `墨只占 ${pct}%，低于 ${minPct}%：几乎是空白图，不像户型线稿`
      : `Ink covers only ${pct}% (<${minPct}%): image is nearly blank, not a floorplan line drawing.`);
  }
  let order = pairs;
  if (pairs.length > 1) {
    // 先在降采样后的小图上把每种组合都跑一遍，按「围出的面积」挑
    const factor = Math.max(1, Math.ceil(Math.max(width, height) / EVAL_MAX_LONG_EDGE));
    const small = factor > 1 ? minPool(gray, width, height, factor) : { data: gray, width, height };
    const evals: EvalEntry[] = pairs.map((pair) => {
      // 小图上的门洞宽度向上取整再多给 1px：块边界取整会让小图上的洞偏大，别让「刚好能桥接」变成「差一点」
      const smallK = Math.max(2, Math.ceil(pair.k / factor) + 1);
      const out = runPipeline(small.data, small.width, small.height, pair.threshold, deriveParams(small.width, small.height, smallK), minRoomAreaRatio);
      return {
        threshold: pair.threshold,
        k: pair.k,
        rooms: out.candidates.length,
        area: out.candidates.reduce((s, c) => s + c.area, 0)
      };
    });
    order = orderCandidates(evals);
    if (evals.every((e) => e.area === 0)) {
      // 小图上什么都没围出来（极端线稿）：退回「Otsu 阈值 + 缺省门洞宽度」优先，其余按原顺序备选
      const preferred = pairs.findIndex((p) => p.threshold === clamp(otsu, 1, 254) && p.k === gaps[0]);
      if (preferred > 0) order = [pairs[preferred], ...pairs.filter((_, i) => i !== preferred)];
    }
  }
  let chosen = order[0];
  let output = runPipeline(gray, width, height, chosen.threshold, deriveParams(width, height, chosen.k), minRoomAreaRatio);
  for (let i = 1; i < order.length && i < 3 && output.candidates.length < 2; i++) {
    chosen = order[i];
    output = runPipeline(gray, width, height, chosen.threshold, deriveParams(width, height, chosen.k), minRoomAreaRatio);
  }
  const inkRatio = inkRatioAt(hist, chosen.threshold);
  const regions: TracedRegion[] = output.candidates.map((c) => {
    let points = simplifyClosed(c.contour, simplifyTolerance);
    if (points.length < 4) {
      points = [
        [c.minX, c.minY],
        [c.maxX, c.minY],
        [c.maxX, c.maxY],
        [c.minX, c.maxY]
      ];
    }
    return { points, areaPx: c.area, bbox: { x: c.minX, y: c.minY, w: c.maxX - c.minX, h: c.maxY - c.minY } };
  });
  // ok=false 时不返回房间候选，只给原因和墙体掩膜
  let reason: string | undefined;
  if (inkRatio < MIN_INK_RATIO) {
    regions.length = 0;
    const pct = (inkRatio * 100).toFixed(2);
    const minPct = (MIN_INK_RATIO * 100).toFixed(1);
    reason = isZh
      ? `墨只占 ${pct}%，低于 ${minPct}%：几乎是空白图，不像户型线稿`
      : `Ink covers only ${pct}% (<${minPct}%): image is nearly blank, not a floorplan line drawing.`;
  } else if (inkRatio > MAX_INK_RATIO) {
    regions.length = 0;
    const pct = (inkRatio * 100).toFixed(0);
    reason = isZh
      ? `墨占 ${pct}%，超过 45%：画面过深（照片或大片深色填充），不像线稿`
      : `Ink covers ${pct}% (>45%): image is too dark (photo or solid fill) to be a line drawing.`;
  } else if (regions.length < 2) {
    regions.length = 0;
    reason = isZh
      ? `只围出 ${output.candidates.length} 个封闭区域（阈值 ${chosen.threshold}）：门洞太大或墙线太浅，无法确认房间`
      : `Only ${output.candidates.length} closed region(s) found (threshold ${chosen.threshold}): doorways are too wide or wall lines too faint to confirm rooms.`;
  }
  return {
    regions,
    inkThreshold: chosen.threshold,
    inkRatio,
    wallMask: output.wallMask,
    ok: reason === undefined,
    reason
  };
}
