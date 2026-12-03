/**
 * 平面图上的家具符号库（按"家族"而不是逐个品类）。
 *
 * 建筑平面图有一套通用约定：桌子画内缩的台面、储物画对角叉、
 * 洗衣机画圆形舱门、灶台画四个火圈、沙发画靠背和座垫分块……
 * 读者靠这些约定一眼认出物件，而不是靠读文字。
 *
 * 这里按家族分发：同一个家族里的品类共用一个符号骨架，
 * 尺寸都从物件本身的 w/d 推导，不写死像素。
 * 图例线用 hair（与墙线同一套 px 换算），所以放大缩小都清晰。
 */
import { svg, type TemplateResult } from "lit";
import { furnitureCategory } from "../../../domain/floorplan/catalog";
import { r7 } from "../../../domain/floorplan/geometry";

type Ctx = { x: number; y: number; w: number; d: number; hair: number; l: number; t: number };
type Detail = TemplateResult | null;

const ctx = (x: number, y: number, w: number, d: number, hair: number): Ctx => ({
  x,
  y,
  w,
  d,
  hair,
  l: r7(x - w / 2),
  t: r7(y - d / 2)
});

const sw = (c: Ctx): string => `stroke-width:${c.hair}px`;
const ln = (c: Ctx, x1: number, y1: number, x2: number, y2: number): TemplateResult =>
  svg`<line class="fp-furniture-line" style=${sw(c)} x1=${r7(x1)} y1=${r7(y1)} x2=${r7(x2)} y2=${r7(y2)}></line>`;
const circ = (c: Ctx, cx: number, cy: number, r: number): TemplateResult =>
  svg`<circle class="fp-furniture-line" style=${sw(c)} cx=${r7(cx)} cy=${r7(cy)} r=${r7(r)}></circle>`;
const dot = (cx: number, cy: number, r = 0.05): TemplateResult =>
  svg`<circle class="fp-furniture-dot" cx=${r7(cx)} cy=${r7(cy)} r=${r7(r)}></circle>`;
const body = (c: Ctx, rx = 0): TemplateResult =>
  svg`<rect class="fp-furniture" x=${c.l} y=${c.t} width=${r7(c.w)} height=${r7(c.d)} rx=${r7(rx)}></rect>`;
/** 内缩的矩形线框：台面 / 舱门 / 门板，平面图里最常用的一个记号 */
const inset = (c: Ctx, mx: number, my = mx): TemplateResult =>
  svg`<rect class="fp-furniture-line" style=${sw(c)} x=${r7(c.l + mx)} y=${r7(c.t + my)} width=${r7(Math.max(c.w - 2 * mx, 0.02))}
    height=${r7(Math.max(c.d - 2 * my, 0.02))}></rect>`;
/** 等距刻线：n 格就画 n-1 条；along 为 true 表示沿长边方向排布 */
const ticks = (c: Ctx, n: number, alongX: boolean): TemplateResult => {
  const cells: TemplateResult[] = [];
  for (let i = 1; i < n; i += 1) {
    const f = i / n;
    if (alongX) {
      const px = c.l + c.w * f;
      cells.push(ln(c, px, c.t, px, c.t + c.d));
    } else {
      const py = c.t + c.d * f;
      cells.push(ln(c, c.l, py, c.l + c.w, py));
    }
  }
  return svg`${cells}`;
};
const cross = (c: Ctx, m = 0): TemplateResult =>
  svg`${ln(c, c.l + m, c.t + m, c.l + c.w - m, c.t + c.d - m)}${ln(c, c.l + c.w - m, c.t + m, c.l + m, c.t + c.d - m)}`;
const ring = (c: Ctx, ratio = 0.62): TemplateResult => circ(c, c.x, c.y, (Math.min(c.w, c.d) / 2) * ratio);

/** 对角叉：储物箱 / 管井 / 笼子，平面图里"里面装东西"的通用记号 */
const BOX_KINDS = new Set(["storage-box", "trunk", "toy-box", "recycle-bin", "pet-crate", "litter-box", "terrarium", "garden-shed", "dog-house", "playhouse"]);
/** 圆 + 内圈：从上看是圆柱或圆盘的物件 */
const ROUND_KINDS = new Set(["nightstand", "vase", "sculpture", "candle", "diffuser", "decorative-bowl", "clock", "vacuum", "vacuum-dock", "handheld-vacuum", "water-heater", "boiler", "buffer-tank", "water-softener", "cat-tree", "sprinkler", "hose-reel", "rain-barrel", "fire-pit", "patio-umbrella", "kettlebell", "punching-bag", "changing-table"]);
/** 内缩台面：桌子一类 */
const TABLE_KINDS = new Set(["table", "desk", "coffee-table", "side-table", "sofa-table", "console-table", "dressing-table", "meeting-table", "patio-table", "study-desk"]);
/** 圆形舱门 / 大圆盘：家电的门 */
const DOOR_ROUND_KINDS = new Set(["washer", "dryer", "heat-pump", "exhaust-fan", "fan", "turntable"]);
/** 内缩矩形 + 圆点：带旋钮/风口的小家电 */
const KNOB_KINDS = new Set(["coffee-machine", "kettle", "toaster", "rice-cooker", "air-fryer", "water-dispenser", "purifier", "humidifier", "dehumidifier", "water-purifier", "scale", "bathroom-heater", "receiver", "game-console", "printer", "shredder", "sewing-machine", "mailbox", "inverter", "home-battery", "wallbox", "energy-meter", "distribution-box", "ups", "medicine-cabinet", "bathroom-cabinet", "photo-frame", "book-stack", "cushion", "partition", "sandbox", "litter-box"]);
/** 竖条刻线：一排鳍片 / 百叶 / 挂杆 */
const FIN_KINDS = new Set(["electric-heater", "oil-heater", "air-conditioner", "ac-outdoor", "bathroom-heater", "shoe-rack", "shoe-bench", "weight-rack", "dumbbell-rack", "clothes-rack", "drying-rack", "steps", "pergola", "dish-rack", "speaker", "speaker-tower", "subwoofer", "monitor", "laptop", "computer-tower", "treadmill", "tv-stand", "drawer-unit", "filing-cabinet", "wardrobe", "wardrobe-sliding", "locker", "kitchen-tall", "range-hood", "counter", "island", "bar-counter", "kitchen-cart", "fan-coil", "steps"]);

function drawFamily(type: string, c: Ctx): Detail {
  const m = Math.min(c.w, c.d);
  // 储物 / 笼子：对角叉
  if (BOX_KINDS.has(type)) return svg`${body(c)}${cross(c, m * 0.08)}`;
  if (type === "kitchen-sink")
    return svg`${body(c)}${svg`<rect class="fp-furniture-line" style=${sw(c)} x=${r7(c.l + m * 0.18)} y=${r7(c.t + m * 0.18)} width=${r7(Math.max(c.w - m * 0.36, 0.02))} height=${r7(Math.max(c.d - m * 0.36, 0.02))} rx=${r7(m * 0.12)}></rect>`}${dot(c.x, c.t + m * 0.12, m * 0.05)}`;
  if (type === "stove") {
    const q = m * 0.2;
    return svg`${body(c)}${circ(c, c.x - c.w * 0.25, c.y - c.d * 0.25, q)}${circ(c, c.x + c.w * 0.25, c.y - c.d * 0.25, q)}${circ(c, c.x - c.w * 0.25, c.y + c.d * 0.25, q)}${circ(c, c.x + c.w * 0.25, c.y + c.d * 0.25, q)}`;
  }
  if (type === "fridge" || type === "chest-freezer") {
    const split = c.t + c.d * (type === "fridge" ? 0.62 : 0.5);
    return svg`${body(c)}${ln(c, c.l, split, c.l + c.w, split)}${ln(c, c.l + c.w * 0.12, c.t + c.d * 0.2, c.l + c.w * 0.12, c.t + c.d * 0.45)}${ln(c, c.l + c.w * 0.12, split + c.d * 0.06, c.l + c.w * 0.12, c.t + c.d - c.d * 0.06)}`;
  }
  if (type === "oven" || type === "microwave") {
    const strip = c.w * 0.22;
    return svg`${body(c)}${inset(c, m * 0.14, m * 0.14)}${ln(c, c.l + strip, c.t, c.l + strip, c.t + c.d)}${dot(c.l + strip / 2, c.y, m * 0.06)}`;
  }
  if (type === "dishwasher") return svg`${body(c)}${ln(c, c.l, c.t + c.d * 0.16, c.l + c.w, c.t + c.d * 0.16)}${dot(c.x, c.t + c.d * 0.08, m * 0.04)}`;
  if (DOOR_ROUND_KINDS.has(type)) {
    if (type === "fan" || type === "exhaust-fan" || type === "heat-pump") {
      const blades: TemplateResult[] = [];
      for (let i = 0; i < 3; i += 1) {
        const a = (i / 3) * Math.PI * 2;
        blades.push(ln(c, c.x, c.y, c.x + Math.cos(a) * m * 0.34, c.y + Math.sin(a) * m * 0.34));
      }
      return svg`${body(c, m * 0.12)}${ring(c, 0.7)}${blades}`;
    }
    return svg`${body(c, m * 0.08)}${ring(c, 0.66)}${dot(c.x, c.y, m * 0.07)}`;
  }
  if (type === "tower-fan") return svg`${body(c, m * 0.4)}${ln(c, c.x, c.t + c.d * 0.12, c.x, c.t + c.d * 0.88)}`;
  if (KNOB_KINDS.has(type)) return svg`${body(c, m * 0.08)}${inset(c, m * 0.16, m * 0.16)}${dot(c.x, c.y, m * 0.07)}`;
  if (TABLE_KINDS.has(type)) {
    if (type === "dressing-table") return svg`${body(c, m * 0.06)}${inset(c, m * 0.1, m * 0.1)}${circ(c, c.x, c.t + c.d + m * 0.0, m * 0.1)}`;
    return svg`${body(c, m * 0.08)}${inset(c, m * 0.1, m * 0.1)}`;
  }
  if (type === "dining-set") {
    const cw = m * 0.14;
    return svg`${body(c, m * 0.08)}${inset(c, m * 0.2, m * 0.2)}
      ${svg`<rect class="fp-furniture-line" style=${sw(c)} x=${r7(c.x - cw / 2)} y=${r7(c.t + m * 0.02)} width=${r7(cw)} height=${r7(cw)}></rect>`}
      ${svg`<rect class="fp-furniture-line" style=${sw(c)} x=${r7(c.x - cw / 2)} y=${r7(c.t + c.d - m * 0.02 - cw)} width=${r7(cw)} height=${r7(cw)}></rect>`}
      ${svg`<rect class="fp-furniture-line" style=${sw(c)} x=${r7(c.l + m * 0.02)} y=${r7(c.y - cw / 2)} width=${r7(cw)} height=${r7(cw)}></rect>`}
      ${svg`<rect class="fp-furniture-line" style=${sw(c)} x=${r7(c.l + c.w - m * 0.02 - cw)} y=${r7(c.y - cw / 2)} width=${r7(cw)} height=${r7(cw)}></rect>`}`;
  }
  if (type === "workbench") return svg`${body(c)}${inset(c, m * 0.08, m * 0.12)}${ln(c, c.l + c.w * 0.08, c.t, c.l + c.w * 0.08, c.t + c.d)}${ln(c, c.l + c.w * 0.92, c.t, c.l + c.w * 0.92, c.t + c.d)}`;
  if (FIN_KINDS.has(type)) {
    if (type === "laptop") return svg`${body(c, m * 0.06)}${ln(c, c.l, c.t + c.d * 0.55, c.l + c.w, c.t + c.d * 0.55)}${ticks(c, 4, true)}`;
    if (type === "monitor" || type === "tv-stand") return svg`${body(c, m * 0.04)}${svg`<rect class="fp-furniture-line" style=${sw(c)} x=${r7(c.x - c.w * 0.1)} y=${r7(c.t + c.d * 0.3)} width=${r7(c.w * 0.2)} height=${r7(c.d * 0.4)}></rect>`}`;
    if (type === "wardrobe" || type === "wardrobe-sliding" || type === "locker" || type === "kitchen-tall") return svg`${body(c)}${ticks(c, 3, c.w >= c.d)}${ln(c, c.l, c.y, c.l + c.w, c.y)}`;
    if (type === "drawer-unit" || type === "filing-cabinet") return svg`${body(c)}${ticks(c, 3, false)}`;
    if (type === "clothes-rack" || type === "drying-rack") return svg`${body(c)}${ln(c, c.l, c.y, c.l + c.w, c.y)}${ticks(c, 6, true)}`;
    return svg`${body(c)}${ticks(c, 4, c.w >= c.d)}`;
  }
  // 床：枕头线（双层床画两条）
  if (/bed|mattress|crib/.test(type) && type !== "bedside" && type !== "sofa-bed") {
    const pillow = c.d * 0.18;
    return svg`${body(c)}${ln(c, c.l + c.w * 0.06, c.t + pillow, c.l + c.w * 0.94, c.t + pillow)}${
      type === "bunk-bed" ? ln(c, c.l + c.w * 0.06, c.t + c.d - pillow, c.l + c.w * 0.94, c.t + c.d - pillow) : null
    }${type === "crib" ? inset(c, c.w * 0.1, pillow + 0.02) : null}`;
  }
  // 沙发：靠背 + 扶手 + 座垫分块
  if (/(sofa|loveseat|recliner|chaise|lounger)/.test(type)) {
    const back = c.d * 0.22;
    const arm = c.w * 0.1;
    const seats = type === "loveseat" ? 1 : type === "sectional-sofa" ? 2 : 1;
    const arms = svg`${ln(c, c.l + arm, c.t + back, c.l + c.w - arm, c.t + back)}${ln(c, c.l + arm, c.t, c.l + arm, c.t + c.d)}${ln(c, c.l + c.w - arm, c.t, c.l + c.w - arm, c.t + c.d)}`;
    if (type === "sectional-sofa") return svg`${body(c)}${arms}${ticks(c, 3, true)}`;
    return svg`${body(c)}${arms}${ticks(c, seats + 1, true)}`;
  }
  if (type === "bench") return svg`${body(c, m * 0.1)}${ticks(c, 4, true)}`;
  if (type === "coat-rack") return svg`${circ(c, c.x, c.y, m / 2)}${ticks(c, 5, true)}`;
  if (ROUND_KINDS.has(type)) {
    if (type === "patio-umbrella") return svg`${circ(c, c.x, c.y, m / 2)}${ticks(c, 8, true)}`;
    if (type === "clock") return svg`${circ(c, c.x, c.y, m / 2)}${ln(c, c.x, c.y, c.x, c.y - m * 0.3)}${ln(c, c.x, c.y, c.x + m * 0.22, c.y)}`;
    return svg`${circ(c, c.x, c.y, m / 2)}${ring(c, 0.6)}${type === "nightstand" || type === "changing-table" ? dot(c.x, c.y, m * 0.1) : null}`;
  }
  // 视听：音箱画单元、声霸画三只小圆、电视画薄屏
  if (type === "tv" || type === "projector") {
    const h = c.d * 0.36;
    return svg`${svg`<rect class="fp-furniture" x=${c.l} y=${r7(c.y - h / 2)} width=${r7(c.w)} height=${r7(h)}></rect>`}${ln(c, c.x, c.y + h / 2, c.x, c.t + c.d)}`;
  }
  if (type === "soundbar") return svg`${body(c, m * 0.4)}${circ(c, c.x - c.w * 0.3, c.y, m * 0.2)}${circ(c, c.x, c.y, m * 0.2)}${circ(c, c.x + c.w * 0.3, c.y, m * 0.2)}`;
  // 卫浴
  if (type === "toilet") {
    const bowl = m * 0.34;
    return svg`${svg`<rect class="fp-furniture" x=${r7(c.x - bowl)} y=${c.t} width=${r7(bowl * 2)} height=${r7(c.d * 0.3)}></rect>`}<ellipse class="fp-furniture" cx=${c.x} cy=${r7(c.t + c.d * 0.65)} rx=${r7(bowl)} ry=${r7(c.d * 0.35)}></ellipse>`;
  }
  if (type === "urinal") return svg`${body(c, m * 0.2)}${svg`<ellipse class="fp-furniture-line" style=${sw(c)} cx=${c.x} cy=${c.y} rx=${r7(m * 0.25)} ry=${r7(c.d * 0.3)}></ellipse>`}`;
  if (type === "bathtub") return svg`${body(c, m * 0.08)}${svg`<rect class="fp-furniture-line" style=${sw(c)} x=${r7(c.l + m * 0.12)} y=${r7(c.t + m * 0.12)} width=${r7(Math.max(c.w - m * 0.24, 0.02))} height=${r7(Math.max(c.d - m * 0.24, 0.02))} rx=${r7(m * 0.3)}></rect>`}${dot(c.l + c.w * 0.12, c.y, m * 0.05)}`;
  if (type === "shower") return svg`${body(c)}${inset(c, m * 0.1, m * 0.1)}${cross(c, m * 0.1)}${dot(c.x, c.y, m * 0.05)}`;
  if (type === "sink") return svg`${body(c, m * 0.1)}${svg`<ellipse class="fp-furniture-line" style=${sw(c)} cx=${c.x} cy=${r7(c.y + c.d * 0.06)} rx=${r7(c.w * 0.32)} ry=${r7(c.d * 0.28)}></ellipse>`}${dot(c.x, c.t + c.d * 0.14, m * 0.05)}`;
  if (type === "mirror" || type === "floor-mirror" || type === "mirror-cabinet") return svg`${body(c, m * 0.06)}${inset(c, m * 0.12, m * 0.12)}${ln(c, c.l + m * 0.2, c.t + c.d - m * 0.2, c.l + c.w - m * 0.2, c.t + m * 0.2)}`;
  // 办公
  if (type === "whiteboard" || type === "photo-wall") return svg`${body(c, m * 0.2)}${ln(c, c.l, c.y, c.l + c.w, c.y)}`;
  if (type === "painting") return svg`${body(c)}${ln(c, c.l, c.y, c.l + c.w, c.y)}`;
  // 绿植 / 户外
  if (type === "plant-stand") return svg`${circ(c, c.x, c.y, m / 2)}${dot(c.x - m * 0.25, c.y, m * 0.12)}${dot(c.x + m * 0.25, c.y, m * 0.12)}`;
  if (type === "flower-box" || type === "flowerbed") return svg`${body(c, m * 0.12)}${circ(c, c.x - c.w * 0.28, c.y, m * 0.18)}${circ(c, c.x, c.y, m * 0.18)}${circ(c, c.x + c.w * 0.28, c.y, m * 0.18)}`;
  if (type === "bicycle") return svg`${circ(c, c.x - c.w * 0.32, c.y, m * 0.3)}${circ(c, c.x + c.w * 0.32, c.y, m * 0.3)}${ln(c, c.x - c.w * 0.32, c.y, c.x, c.y - m * 0.25)}${ln(c, c.x, c.y - m * 0.25, c.x + c.w * 0.32, c.y)}`;
  if (type === "bbq") return svg`${circ(c, c.x, c.y, m / 2)}${ticks(c, 4, true)}`;
  if (type === "deck" || type === "lawn" || type === "play-mat" || type === "yoga-mat" || type === "bath-mat") return null;
  if (type === "gate") return svg`${ln(c, c.l, c.y, c.l + c.w, c.y)}${ln(c, c.l, c.t, c.l + c.w * 0.4, c.t + c.d)}`;
  if (type === "pergola") return svg`${body(c)}${ticks(c, 5, true)}`;
  if (type === "arch") return svg`${svg`<rect class="fp-furniture" x=${c.l} y=${c.t} width=${r7(c.w)} height=${r7(m * 0.12)}></rect>`}${svg`<rect class="fp-furniture" x=${c.l} y=${r7(c.t + c.d - m * 0.12)} width=${r7(c.w)} height=${r7(m * 0.12)}></rect>`}`;
  if (type === "fireplace") return svg`${body(c)}${inset(c, c.w * 0.2, c.d * 0.3)}`;
  if (type === "screen-divider" || type === "partition" || type === "ironing-board") return svg`${body(c, m * 0.4)}${ln(c, c.l, c.y, c.l + c.w, c.y)}`;
  if (type === "ventilation") return svg`${body(c, m * 0.06)}${inset(c, m * 0.16, m * 0.16)}${circ(c, c.x, c.y, m * 0.22)}`;
  if (type === "rocking-horse" || type === "swing") return svg`${body(c, m * 0.4)}${ln(c, c.l + c.w * 0.2, c.t, c.l + c.w * 0.5, c.t + c.d)}${ln(c, c.l + c.w * 0.8, c.t, c.l + c.w * 0.5, c.t + c.d)}`;
  if (type === "slide") return svg`${body(c, m * 0.3)}${ln(c, c.l + c.w * 0.2, c.t + c.d * 0.3, c.l + c.w * 0.5, c.y)}${ln(c, c.l + c.w * 0.5, c.y, c.l + c.w * 0.2, c.t + c.d * 0.7)}`;
  if (type === "trampoline") return svg`${body(c, m * 0.3)}${ring(c, 0.7)}`;
  if (type === "treadmill") return svg`${body(c, m * 0.3)}${inset(c, c.w * 0.15, c.d * 0.1)}${ln(c, c.l + c.w * 0.12, c.t, c.l + c.w * 0.12, c.t + c.d)}`;
  if (type === "exercise-bike" || type === "elliptical" || type === "rowing-machine") return svg`${body(c, m * 0.3)}${circ(c, c.x - c.w * 0.2, c.y, m * 0.25)}${ln(c, c.x - c.w * 0.1, c.y, c.l + c.w * 0.9, c.y)}`;
  if (type === "bird-cage") return svg`${circ(c, c.x, c.y, m / 2)}${ticks(c, 6, true)}`;
  if (type === "broom" || type === "mop") return svg`${ln(c, c.l, c.t, c.l + c.w * 0.75, c.t + c.d * 0.75)}${svg`<rect class="fp-furniture" x=${r7(c.l + c.w * 0.7)} y=${r7(c.t + c.d * 0.7)} width=${r7(c.w * 0.3)} height=${r7(c.d * 0.3)}></rect>`}`;
  if (type === "step-ladder") return svg`${body(c)}${ticks(c, 3, false)}`;
  return null;
}

/**
 * 按家族画家具符号；没有对应家族的品类返回 null，由调用方走通用兜底。
 * 平铺件（地毯/地垫/草皮/木平台）也返回 null：它们本来就该是一个色块。
 */
export function familySymbol(type: string, x: number, y: number, w: number, d: number, hair: number): Detail {
  const category = furnitureCategory(type);
  if (category.group === "plants" || category.group === "outdoor" || category.group === "structure") {
    if (!OUTDOOR_EXTRAS.has(type)) return null;
  }
  return drawFamily(type, ctx(x, y, w, d, hair));
}

const OUTDOOR_EXTRAS = new Set([
  "plant-stand", "flower-box", "flowerbed", "bicycle", "bbq", "gate", "pergola", "arch", "fireplace", "screen-divider", "partition", "steps", "deck", "lawn",
  "fire-pit", "patio-umbrella", "sprinkler", "hose-reel", "rain-barrel", "patio-table", "outdoor-sofa", "sun-lounger", "mailbox", "garden-shed"
]);
