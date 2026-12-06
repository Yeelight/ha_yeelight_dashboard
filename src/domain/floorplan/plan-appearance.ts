/**
 * 2D 平面图的材质派生：把 3D 用的材质色值（appearance.ts）派生成平面图的填充 / 描边 / 图案。
 *
 * 三条原则：
 * 1. 同源：来源色只取 appearance.ts 的默认色表或用户自定义值，2D 不另写一套色表；
 *    取色规则逐条对照 scene-3d.ts（地板 / 墙面 / 门窗 / 家具槽位），两视图对不上就是两个东西。
 * 2. 走主题变量：渲染层并不知道当前是深色还是浅色主题，所以交出去的是「锚色 + 掺入比例」，
 *    样式表用 color-mix 把锚色掺进主题纸面（--fp-room 等），主题切换时一起走，不写死深色。
 * 3. 可读：锚色按比例掺进纸面后，明度（WCAG 相对亮度）与纸面至少差 8%。不够就朝远离纸面的方向推
 *    （浅色纸面压深、深色纸面提亮），够远则原样返回；只有极端色（朝自身方向推到头仍不够）才越过纸面
 *    往反方向推——可读优先。
 *
 * 本文件不依赖渲染层，也不读 DOM：所有结论都能用十六进制算术复算，单测据此验证明度差。
 */
import {
  DEFAULT_FLOOR_COLORS,
  DEFAULT_OPENING_COLORS,
  DEFAULT_WALL_COLORS,
  colorLuminance,
  parseHexColor,
  type FloorMaterial,
  type FurnitureStyle,
  type OpeningMaterial,
  type RoomFloorStyle,
  type RoomWallStyle,
  type SlotStyle,
  type StyleSlot
} from "./appearance";
import { isLightKey, lightCategory } from "./catalog";

/**
 * 派生时参照的纸面：
 * - light / dark：已知主题，按该主题的那组纸面推锚色，描边给出具体色值；
 * - auto：渲染层的常态——主题由 CSS 变量在运行时决定，锚色必须同时离深浅两组纸面都够远，
 *   描边交给 `--fp-ink`（主题墨色）去掺。
 */
export type PlanTheme = "light" | "dark" | "auto";

/** 地面材质在平面图上的图案：木纹 / 瓷砖方格 / 石材点阵 / 地毯细点；none = 只上底色。 */
export type PlanPattern = "wood" | "tile" | "stone" | "carpet" | "none";

export type PlanPalette = {
  /** 锚色（#rrggbb）：按 weight 掺进主题纸面之前的颜色；null = 不改填充，沿用主题纸面 */
  fill: string | null;
  /** 描边：锚色向主题墨色压一档。light / dark 给出十六进制，auto 给出引用 --fp-ink 的 color-mix() */
  stroke: string;
  /** 锚色在与纸面 color-mix 里的占比（%）；100 = 直接用锚色，不再掺纸面 */
  weight: number;
  /** 地面图案类型；非地面恒为 none */
  pattern: PlanPattern;
};

/** 派生来源：与 3D 的四个取色入口一一对应。 */
export type PlanSource =
  | { role: "floor"; style?: RoomFloorStyle | null }
  | { role: "wall"; style?: RoomWallStyle | null }
  | { role: "opening"; kind: "door" | "window"; material?: OpeningMaterial | null; color?: string | null }
  | { role: "slot"; slot: StyleSlot; style?: SlotStyle | null };

/**
 * 派生时参照的纸面（每个主题一组近似值，锚色掺进组里每一张纸面都要够读）。
 * 纸面的真实色值由 HA 主题在运行时决定，这里取的是各主题实际会落到的范围：
 * - light：仪表盘的 --fp-room 是卡面掺 12% 白，纯白卡面对应纯白，浅灰卡面对应 #f4f4f4；
 * - dark：深色卡面掺 12% 白落在 #1f1f1f–#3a3a3a，编辑器画布的 --fp-ground 是 #242932，
 *   悬停 / 选中 / 亮灯态的纸面更亮一档（--fp-ground-selected #333a45）。
 * 墙面色（--fp-wall-solid / --fp-wall-2d）是主题文字色掺进纸面的中间调，所以掺进墙面色的门窗木色 / 烤漆色
 * 也按这两组校验。
 */
export const PLAN_PAPERS: Readonly<Record<Exclude<PlanTheme, "auto">, readonly string[]>> = {
  light: ["#ffffff", "#f4f4f4"],
  dark: ["#1f1f1f", "#242932", "#3a3a3a"]
};

/** 锚色掺进纸面后，与纸面的最小明度差（WCAG 相对亮度，0–1）。 */
export const PLAN_MIN_LIGHTNESS_DELTA = 0.08;

/**
 * 家具锚色掺进主题纸面的比例（%）：仪表盘样式表按它 color-mix（--fx-body / --fx-soft / …），
 * 派生时也按它校验明度差，改一处要同时改另一处（tests/floorplan-plan-appearance.test.ts 两头都对）。
 * 编辑器画布刻意再压暗一些（见 panel.styles.ts），不在这个比例上。
 */
export const PLAN_SLOT_PAPER_WEIGHT = 78;

/** 各处与纸面的掺入比例（%）。地面 / 墙面 / 门窗的比例只在本文件里，随 palette.weight 交给样式表。 */
const MIX_WEIGHT = { floor: 64, wall: 72, slot: PLAN_SLOT_PAPER_WEIGHT } as const;
/** 门窗木色 / 烤漆色掺进墙面色的比例，沿用 3D openingColor 的 0.62 / 0.55。 */
const OPENING_WALL_MIX = { wood: 62, paint: 55 } as const;
/** 3D openingColor 给玻璃等其余材质的深灰（见 scene-3d.ts openingColor）。 */
const OPENING_GLASS_FALLBACK = "#3f444c";

/** 描边：锚色里掺多少比例的主题墨色。 */
const STROKE_WEIGHT = 55;
const PLAN_INK = { light: "#17191d", dark: "#e8eaed" } as const;
const AUTO_INK_VAR = "var(--fp-ink, var(--primary-text-color, #212121))";

const FLOOR_PATTERN: Record<FloorMaterial, PlanPattern> = {
  wood: "wood",
  tile: "tile",
  stone: "stone",
  carpet: "carpet",
  concrete: "none"
};

/**
 * 与 CSS `color-mix(in srgb, a weight%, b)` 同一套算法：sRGB 各通道按比例插值后取整。
 * 两个不透明色相混没有预乘 alpha 的问题。单测靠它把「锚色掺进纸面」的结果算出来验明度差。
 */
export function mixPlanHex(a: string, b: string, weight: number): string {
  const wa = Math.min(Math.max(weight, 0), 100) / 100;
  let out = "#";
  for (let index = 0; index < 3; index += 1) {
    const ca = parseInt(a.slice(1 + index * 2, 3 + index * 2), 16);
    const cb = parseInt(b.slice(1 + index * 2, 3 + index * 2), 16);
    out += Math.round(ca * wa + cb * (1 - wa)).toString(16).padStart(2, "0");
  }
  return out;
}

/** 锚色按 weight 掺进某张纸面后，与纸面的明度差（带符号：正 = 比纸面亮）。 */
export function planPaperDelta(fill: string, paper: string, weight: number): number {
  return colorLuminance(mixPlanHex(fill, paper, weight)) - colorLuminance(paper);
}

function papersFor(theme: PlanTheme): readonly string[] {
  return theme === "auto" ? [...PLAN_PAPERS.light, ...PLAN_PAPERS.dark] : PLAN_PAPERS[theme];
}

function farEnough(fill: string, papers: readonly string[], weight: number): boolean {
  return papers.every((paper) => Math.abs(planPaperDelta(fill, paper, weight)) >= PLAN_MIN_LIGHTNESS_DELTA);
}

/** 从 color 出发朝 target 一档一档推（每档 1%），取第一档让所有纸面都达标的；推到头仍不达标返回 null。 */
function pushUntilFarEnough(color: string, target: string, papers: readonly string[], weight: number): string | null {
  for (let push = 1; push <= 100; push += 1) {
    const candidate = mixPlanHex(color, target, 100 - push);
    if (farEnough(candidate, papers, weight)) return candidate;
  }
  return null;
}

/**
 * 把来源色推到离纸面够远的位置。
 *
 * 已经够远就原样返回（不越过来源色）；不够时先朝「远离纸面」的方向推——混合结果比纸面亮就继续提亮，
 * 比纸面暗就继续压深，正好落在纸面上（白纸上的纯白）时朝纸面的反方向推。
 * 推力从 1% 起一档一档加，取第一档让所有纸面都达标的，保证动得最少。
 * 方向由差得最多的那张纸面定，逐档校验的仍是全部纸面：同时参照深浅两组时（auto），两组约束之间是
 * 一段足够宽的明度带，过最差那张时另一组通常还离得远。
 *
 * 极端色（比深色纸面还暗的纯黑、比浅色纸面还亮的纯白）朝自身方向推到头也不够：可读优先，
 * 这时越过纸面朝反方向推到达标——深色主题下的黑地板会画成一层灰，总好过整间房融进背景。
 */
function separateFromPapers(color: string, papers: readonly string[], weight: number): string {
  if (farEnough(color, papers, weight)) return color;
  let worst = -1;
  let towardWhite = false;
  for (const paper of papers) {
    const delta = planPaperDelta(color, paper, weight);
    const shortfall = PLAN_MIN_LIGHTNESS_DELTA - Math.abs(delta);
    if (shortfall <= worst) continue;
    worst = shortfall;
    towardWhite = delta > 0 || (delta === 0 && colorLuminance(paper) < 0.5);
  }
  const target = towardWhite ? "#ffffff" : "#000000";
  return (
    pushUntilFarEnough(color, target, papers, weight) ??
    pushUntilFarEnough(color, towardWhite ? "#000000" : "#ffffff", papers, weight) ??
    (towardWhite ? "#000000" : "#ffffff")
  );
}

function planStrokeFor(fill: string | null, theme: PlanTheme): string {
  if (!fill) return AUTO_INK_VAR;
  if (theme === "light") return mixPlanHex(fill, PLAN_INK.light, STROKE_WEIGHT);
  if (theme === "dark") return mixPlanHex(fill, PLAN_INK.dark, STROKE_WEIGHT);
  return `color-mix(in srgb, ${fill} ${STROKE_WEIGHT}%, ${AUTO_INK_VAR})`;
}

function build(
  color: string | null,
  weight: number,
  sepWeight: number,
  pattern: PlanPattern,
  theme: PlanTheme
): PlanPalette {
  const fill = color ? separateFromPapers(color, papersFor(theme), sepWeight) : null;
  return { fill, stroke: planStrokeFor(fill, theme), weight, pattern };
}

/**
 * 把一处外观派生成 2D 调色。返回 null = 这一处没有会落到平面图上的改动，渲染层保持中性线稿。
 *
 * - floor：没碰过地板设置 → null（与 3D 默认观感一致，不出图案）。木地板不指定颜色只出木纹、不改地面色，
 *   其余材质取默认色；自定义色优先。图案类型跟材质走。
 * - wall：烤漆不指定颜色 = 默认墙面 → null；其余材质取默认色，自定义色优先。
 * - opening：与 3D 的两个例外一致——木质门、烤漆窗框不指定颜色 = 保持默认门窗色 → null；
 *   其余按 openingColor：木 / 烤漆掺墙面色；金属与玻璃等用本色、自定义色用原色（都不掺纸面）。
 * - slot：只认设了颜色的槽位（与 3D styledMaterials 一致）。只改材质不改颜色时平面图不动——
 *   材质是反光度与贴图，线稿上没有对应的笔画。
 */
export function planPaletteFor(source: PlanSource, theme: PlanTheme = "auto"): PlanPalette | null {
  switch (source.role) {
    case "floor": {
      const style = source.style;
      if (!style || typeof style !== "object") return null;
      const kind: FloorMaterial = style.material ?? "wood";
      const color = parseHexColor(style.color);
      // 材质与颜色都没给 = 没碰过地板设置；类型之外的值（旧测试夹具 / 脏数据）同样视为没设置
      if (!style.material && !color) return null;
      return build(color ?? (kind === "wood" ? null : DEFAULT_FLOOR_COLORS[kind]), MIX_WEIGHT.floor, MIX_WEIGHT.floor, FLOOR_PATTERN[kind], theme);
    }
    case "wall": {
      const style = source.style;
      if (!style || typeof style !== "object") return null;
      const kind = style.material ?? "paint";
      const color = parseHexColor(style.color);
      if (!color && kind === "paint") return null;
      return build(color ?? DEFAULT_WALL_COLORS[kind], MIX_WEIGHT.wall, MIX_WEIGHT.wall, "none", theme);
    }
    case "opening": {
      const material = source.material ?? (source.kind === "door" ? "wood" : "paint");
      const color = parseHexColor(source.color);
      const defaultLook = material === (source.kind === "door" ? "wood" : "paint");
      if (!color && defaultLook) return null;
      if (!color && material === "wood") {
        return build(DEFAULT_OPENING_COLORS.wood, OPENING_WALL_MIX.wood, OPENING_WALL_MIX.wood, "none", theme);
      }
      if (!color && material === "paint") {
        return build(DEFAULT_OPENING_COLORS.paint, OPENING_WALL_MIX.paint, OPENING_WALL_MIX.paint, "none", theme);
      }
      return build(color ?? (material === "metal" ? DEFAULT_OPENING_COLORS.metal : OPENING_GLASS_FALLBACK), 100, 100, "none", theme);
    }
    case "slot": {
      const color = parseHexColor(source.style?.color);
      if (!color) return null;
      // 变量里给的是锚色本身，掺纸面由样式表完成（PLAN_SLOT_PAPER_WEIGHT），这里只负责把锚色推到够远
      return build(color, 100, MIX_WEIGHT.slot, "none", theme);
    }
  }
}

/**
 * 高窗：窗台高超过 1.2m 的窗，窗台以下没有实体，平面图上画成细双线（普通窗是中线宽的双线）。
 * 没填窗台高的窗不做判断，保持普通画法。
 */
export const HIGH_WINDOW_SILL_M = 1.2;

export function isHighWindow(win: { sill?: number | null }): boolean {
  return typeof win.sill === "number" && Number.isFinite(win.sill) && win.sill > HIGH_WINDOW_SILL_M;
}

/**
 * 吊装标记：灯具离地不低于这个高度（吸顶灯、灯带、轨道灯；用户改过安装高度也算），符号外加虚线圆。
 * 这是平面图的剖切面惯例——剖切面以上的东西用虚线示意。台灯、落地灯、壁灯、吊灯都在线以下，不标。
 * 高度取值与 3D 一致：用户填的优先，其次灯具目录的默认安装高度。
 */
export const ELEVATED_MOUNT_M = 2.2;

export function isElevatedFixture(item: { type?: string; mountHeight?: number | null; lightKind?: string | null }): boolean {
  const key = lightKeyOf(item);
  if (!key) return false;
  const height = item.mountHeight ?? lightCategory(key)?.mountHeight ?? 0;
  return height >= ELEVATED_MOUNT_M;
}

/** 灯具键优先取 lightKind（旧文档），其次看 type 本身是不是灯具键；都不是灯具返回 null。 */
export function lightKeyOf(item: { type?: string; lightKind?: string | null }): string | null {
  const key = item.lightKind ?? item.type ?? null;
  return key && isLightKey(key) ? key : null;
}

/** 家具各槽位里设了颜色的键（顺序固定）。给渲染层决定挂哪些变量、加哪些 class。 */
export function styledSlots(style: FurnitureStyle | null | undefined): StyleSlot[] {
  if (!style) return [];
  return (Object.keys(style) as StyleSlot[]).filter((slot) => Boolean(parseHexColor(style[slot]?.color)));
}
