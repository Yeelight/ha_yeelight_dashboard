import type { LovelaceCardConfig, LovelaceSectionConfig } from "../../../types";

/**
 * 让 sections 视图的三列按内容均衡。
 *
 * HA 的 sections 视图是「一个 section 一列」，列高取该列最高一张卡；配方按类型分 section，
 * 环境页一类卡就能把一列拉到 5000px，另两列只剩几百。这里把一个视图的卡按配方顺序
 * 重新分发到固定列数里：每张卡放进当前估算高度最矮的列。另外 HA 在 section 少于三个时
 * 会把列宽封顶 500 并居中，三列才铺满——列数固定下来，卡片左缘也就不再跳动。
 */
export const BALANCED_COLUMNS = 3;

/** 同一视图里同一类 HA 原生卡最多留几张。 */
export const SAME_NATIVE_TYPE_LIMIT = 2;

/**
 * 「把实体状态再铺一遍」的原生卡：实体已经在别的卡里出现过的，不再重复铺。
 * 温控、加湿器这类带行内控件的原生卡、以及仪表 / 曲线这类另一种看法的，不在此列——
 * 它们提供的是自定义卡没有的东西，只受张数限制。
 */
const ENTITY_CARD_TYPES = new Set(["tile", "media-control", "picture-entity"]);

/** 同一视图里同一类自定义卡最多留几张：同类卡铺的是同一批实体的不同切法，第三张起只是在重复。 */
export const SAME_CUSTOM_TYPE_LIMIT = 2;

const CUSTOM_TYPE_PREFIX = "custom:yeelight-dashboard-";

type Placed = { card: LovelaceCardConfig; sectionTitle: string };

export type BalanceOptions = {
  columns?: number;
  /** 是否收敛重复：原生卡按实体去重、同类自定义卡只在第一张上显示指标（按房间铺卡的页面不收敛）。 */
  consolidate?: boolean;
};

/**
 * 卡片高度估算（px，在运行实例上按 1440 宽视口、约 350px 的列宽量出来的经验值）。
 * 只求相对高低：决定一张卡落到哪一列，不需要像素级准确。
 */
const CUSTOM_CARD_HEIGHTS: Record<string, number> = {
  onboarding: 0, // 悬浮层，不占栅格
  hero: 420,
  status: 450,
  notice: 380,
  rooms: 160, // 另按房间摘要的条数加高，见 estimateCardHeight
  room: 520,
  devices: 500,
  routines: 540,
  environment: 700, // 环境总览：分区 + 重点 + 四格读数，和实体条数关系不大
  camera: 520,
  "camera-wall": 500,
  image: 560,
  health: 400,
  note: 300,
  ecosystem: 520,
  "empty-state": 420
};

/** 列表型卡片：卡头 + 指标行 + 重点块打底，再按实体行加高（行数到上限就不再长）。 */
const LIST_CARD_MODEL: Record<string, { base: number; row: number; max: number }> = {
  environment: { base: 300, row: 62, max: 6 },
  climate: { base: 300, row: 62, max: 6 },
  air: { base: 300, row: 62, max: 6 },
  water: { base: 300, row: 62, max: 6 },
  power: { base: 300, row: 62, max: 6 },
  energy: { base: 300, row: 62, max: 6 },
  media: { base: 300, row: 62, max: 6 },
  infrastructure: { base: 300, row: 62, max: 6 },
  presence: { base: 300, row: 62, max: 6 },
  security: { base: 330, row: 66, max: 5 },
  light: { base: 290, row: 55, max: 8 }
};

const NATIVE_CARD_HEIGHTS: Record<string, number> = {
  tile: 72,
  thermostat: 184,
  humidifier: 184,
  gauge: 184,
  sensor: 120,
  "media-control": 190,
  "picture-entity": 200,
  "weather-forecast": 184,
  "history-graph": 248,
  "statistics-graph": 248,
  map: 248,
  logbook: 248,
  "alarm-panel": 184,
  calendar: 248,
  markdown: 160
};

/** HA 的 sections 里分区标题占一行，卡片之间留 12px。 */
const COLUMN_TITLE_HEIGHT = 26;
const CARD_GAP = 12;

function customCardKind(card: LovelaceCardConfig): string | undefined {
  const type = String(card.type || "");
  return type.startsWith(CUSTOM_TYPE_PREFIX) ? type.slice(CUSTOM_TYPE_PREFIX.length).replace(/-card$/, "") : undefined;
}

export function estimateCardHeight(card: LovelaceCardConfig): number {
  const type = String(card.type || "");
  const kind = customCardKind(card);
  if (kind) {
    if (kind === "rooms") {
      const areas = Array.isArray(card.area_summaries) ? card.area_summaries.length : 0;
      return CUSTOM_CARD_HEIGHTS.rooms + 30 * Math.min(areas, 6);
    }
    // 环境总览不按实体行加高；其余列表卡按实体条数加高。
    const list = LIST_CARD_MODEL[kind];
    if (list && !(kind === "environment" && card.subtype === "overview")) return list.base + list.row * Math.min(cardEntityIds(card).length, list.max);
    return CUSTOM_CARD_HEIGHTS[kind] ?? 480;
  }
  if (type === "grid") return 320;
  return NATIVE_CARD_HEIGHTS[type] ?? 300;
}

function cardColumns(card: LovelaceCardConfig): number {
  const columns = (card.grid_options as { columns?: unknown } | undefined)?.columns;
  return typeof columns === "number" && columns > 0 ? Math.min(columns, 12) : 12;
}

/**
 * 一列的估算高度。不满 12 列的原生卡（温控 / 仪表占 6 列，曲线占 3 列）在 HA 里并排成一行，
 * 按行取最高的那张，不按张数累加。
 */
export function estimateColumnHeight(cards: LovelaceCardConfig[], titled = false): number {
  const rows: number[] = [];
  let used = 12;
  for (const card of cards) {
    const height = estimateCardHeight(card);
    if (height === 0) continue;
    const columns = cardColumns(card);
    if (used + columns > 12) {
      rows.push(0);
      used = 0;
    }
    rows[rows.length - 1] = Math.max(rows[rows.length - 1], height);
    used += columns;
  }
  if (!rows.length) return 0;
  return rows.reduce((total, height) => total + height, 0) + CARD_GAP * rows.length + (titled ? COLUMN_TITLE_HEIGHT + CARD_GAP : 0);
}

function isCustomCard(card: LovelaceCardConfig): boolean {
  return String(card.type || "").startsWith(CUSTOM_TYPE_PREFIX);
}

function cardEntityIds(card: LovelaceCardConfig): string[] {
  const own = typeof card.entity === "string" ? [card.entity] : [];
  const list = Array.isArray(card.entities) ? card.entities.filter((entity): entity is string => typeof entity === "string") : [];
  return [...own, ...list];
}

/**
 * 一个视图里同一个实体只出现一次：
 * 自定义卡先占住自己的实体，原生卡（tile / media-control / thermostat …）再按实体去重，
 * 实体已经被别的卡用掉的就不再出一张。同类原生卡另外限制张数（见 SAME_NATIVE_TYPE_LIMIT）。
 */
export function dedupeCards(cards: LovelaceCardConfig[], sameNativeTypeLimit = SAME_NATIVE_TYPE_LIMIT): LovelaceCardConfig[] {
  const used = new Set<string>();
  for (const card of cards) {
    if (isCustomCard(card)) for (const entity of cardEntityIds(card)) used.add(entity);
  }
  const nativeCounts = new Map<string, number>();
  const kept: LovelaceCardConfig[] = [];
  for (const card of cards) {
    if (isCustomCard(card)) {
      kept.push(card);
      continue;
    }
    const type = String(card.type || "");
    const count = nativeCounts.get(type) ?? 0;
    const entities = cardEntityIds(card);
    // 不带实体的原生卡（markdown 之类）不占名额，也谈不上重复。
    if (entities.length && count >= sameNativeTypeLimit) continue;
    // 只对「把实体状态再铺一遍」的原生卡按实体去重；
    // 日志簿、地图、历史曲线是另一种看法（时间线 / 图表），不算同一个实体重复出现。
    if (entities.length === 1 && ENTITY_CARD_TYPES.has(type) && used.has(entities[0])) continue;
    nativeCounts.set(type, count + 1);
    for (const entity of entities) used.add(entity);
    kept.push(card);
  }
  return kept;
}

/** 摄像头的三种展示（图片轮播、摄像头、摄像头墙）铺的是同一批摄像头，头部指标算同一组。 */
const METRIC_GROUPS: Record<string, string> = { image: "camera", camera: "camera", "camera-wall": "camera" };

/**
 * 同一视图里同类自定义卡的头部指标只在第一张上显示。
 * 同类卡铺的是同一批实体的不同切法，各算各的会得出「8 个播放器」和「5 个播放器」这种互相打架的数字；
 * 卡本身照常保留（细分视图各有用处），只是不再各报一遍数。配方已经写过 metrics 的卡不动。
 */
export function consolidateCustomMetrics(cards: LovelaceCardConfig[]): LovelaceCardConfig[] {
  const seen = new Set<string>();
  return cards.map((card) => {
    if (!isCustomCard(card) || card.show_metrics === false || Array.isArray(card.metrics)) return card;
    const type = String(card.type || "");
    const group = METRIC_GROUPS[customCardKind(card) ?? ""] ?? type;
    if (!seen.has(group)) {
      seen.add(group);
      seen.add(type);
      return card;
    }
    return { ...card, metrics: [] };
  });
}

/** 同一类自定义卡只留前面的几张（哪张更有代表性由配方顺序决定）。 */
export function limitCustomCardTypes(cards: LovelaceCardConfig[], limit = SAME_CUSTOM_TYPE_LIMIT): LovelaceCardConfig[] {
  const countsByType = new Map<string, number>();
  return dropCoveredCards(cards).filter((card) => {
    if (!isCustomCard(card)) return true;
    const type = String(card.type || "");
    const count = countsByType.get(type) ?? 0;
    countsByType.set(type, count + 1);
    return count < limit;
  });
}

/**
 * 自定义卡里，实体全都被前面同类卡列过的那一张不再出卡：
 * 进阶档的配方会把同一批实体切好几种切法（「用电」⊂「插座与用电」、「能耗趋势」⊂「能源」），
 * 单独成卡只是把同样的读数再铺一遍。只比同类的卡——别的类型（房间、环境总览、摄像头三种展示）
 * 虽然也带着这些实体，但讲的是另一件事，不算覆盖。不带实体配置的卡（便签、图片）不受影响。
 */
export function dropCoveredCards(cards: LovelaceCardConfig[]): LovelaceCardConfig[] {
  const shown = new Map<string, Set<string>>();
  return cards.filter((card) => {
    if (!isCustomCard(card)) return true;
    const group = customCardKind(card) ?? "";
    const entities = cardEntityIds(card);
    const seen = shown.get(group) ?? new Set<string>();
    if (!shown.has(group)) shown.set(group, seen);
    // 没有实体的卡（向导、便签）谈不上被覆盖。
    if (entities.length && entities.every((entity) => seen.has(entity))) return false;
    for (const entity of entities) seen.add(entity);
    return true;
  });
}

/** 一个视图「收敛」一遍：同类自定义卡限两张且指标只留第一张，原生卡按实体去重并限制同类张数。 */
export function consolidateCards(cards: LovelaceCardConfig[]): LovelaceCardConfig[] {
  return consolidateCustomMetrics(dedupeCards(limitCustomCardTypes(cards)));
}

/**
 * 列标题优先用该列第一张卡原属 section 的标题；这个标题已经被前面的列用了，
 * 就退而取这一列里其它出现过的标题（出现得多的优先），都没有就不给标题——
 * 整页的卡都来自同一个 section 时（环境页），只有第一列带标题，免得三列都写着「环境」。
 * 标题正好就是这一列第一张卡自己的标题时（section「环境」压在「环境」卡上面）也不再重复一遍：
 * 这个标题算用过，后面的列不会反过来拿它当标题，这一列也不改借别的 section 标题。
 */
function columnTitle(bucket: Placed[], seenTitles: Set<string>): string {
  const counts = new Map<string, number>();
  for (const entry of bucket) if (entry.sectionTitle) counts.set(entry.sectionTitle, (counts.get(entry.sectionTitle) ?? 0) + 1);
  const leadTitle = typeof bucket[0].card.title === "string" ? bucket[0].card.title.trim() : "";
  const candidates = [bucket[0].sectionTitle, ...[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([title]) => title)];
  for (const title of candidates) {
    if (!title || seenTitles.has(title)) continue;
    seenTitles.add(title);
    if (title.trim() !== leadTitle) return title;
    // 第一张卡自己的标题就是这个：不借本列其它 section 的标题（「更多」）压到环境卡上面，这一列干脆不给标题。
    return "";
  }
  return "";
}

type ColumnStats = { max: number; spread: number };

function columnStats(buckets: Placed[][]): ColumnStats {
  const heights = buckets.map((bucket) => estimateColumnHeight(bucket.map((entry) => entry.card)));
  const occupied = heights.filter((height) => height > 0);
  if (occupied.length < 2) return { max: Math.max(...heights), spread: 0 };
  return { max: Math.max(...occupied), spread: Math.max(...occupied) - Math.min(...occupied) };
}

/**
 * 开头卡不动，其余的卡在列之间挪 / 换，只要最高的一列能变矮（或一样高但摊得更匀）就动。
 * 只按「最矮列」贪心放会卡在局部：{英雄+提醒+例程 | 灯光+人员 | 房间} 已经没有哪张卡单独挪过去能让最高列变矮，
 * 把灯光和英雄对调才解得开，所以除了单卡挪动还要试两列之间一换一。
 */
function rebalance(buckets: Placed[][], heights: number[], anchored: Set<Placed>): void {
  const movable = (entry: Placed) => !anchored.has(entry) && estimateCardHeight(entry.card) > 0;
  for (let round = 0; round < 64; round++) {
    const before = columnStats(buckets);
    let best: { score: ColumnStats; apply: () => void } | undefined;
    const consider = (score: ColumnStats, apply: () => void) => {
      if (score.max > before.max || (score.max === before.max && score.spread >= before.spread)) return;
      // 先看最高列矮了多少，一样多时看整页摊得匀不匀。
      if (best && (best.score.max < score.max || (best.score.max === score.max && best.score.spread <= score.spread))) return;
      best = { score, apply };
    };
    for (let from = 0; from < buckets.length; from++) {
      // 每一列都往外试：只从最高列挪，会漏掉「次高列先让一张给最矮列、最高列再补过去」这种走法。
      buckets[from].forEach((entry, index) => {
        if (!movable(entry)) return;
        for (let to = 0; to < buckets.length; to++) {
          if (to === from) continue;
          consider(simulate(buckets, (next) => next[to].push(...next[from].splice(index, 1))), () => buckets[to].push(...buckets[from].splice(index, 1)));
          buckets[to].forEach((other, otherIndex) => {
            if (!movable(other)) return;
            consider(
              simulate(buckets, (next) => void ([next[from][index], next[to][otherIndex]] = [next[to][otherIndex], next[from][index]])),
              () => void ([buckets[from][index], buckets[to][otherIndex]] = [buckets[to][otherIndex], buckets[from][index]])
            );
          });
        }
      });
    }
    if (!best) return;
    best.apply();
    buckets.forEach((bucket, index) => {
      heights[index] = estimateColumnHeight(bucket.map((entry) => entry.card));
    });
  }
}

function simulate(buckets: Placed[][], mutate: (next: Placed[][]) => void): ColumnStats {
  const next = buckets.map((bucket) => bucket.slice());
  mutate(next);
  return columnStats(next);
}

function hasHeight(bucket: Placed[]): boolean {
  return bucket.some((entry) => estimateCardHeight(entry.card) > 0);
}

/**
 * 不重排、只去重：设备页按房间分 section，不能打乱。
 * 这里只挑掉「同一种原生卡把同一个实体铺了两遍」（比如窗帘既算窗帘又算通用设备，各出一张 tile）；
 * 实体同时在易来卡和原生 tile 里是这一页的刻意设计（tile 给的是整行全名），不算重复。
 */
export function dedupeSectionCards(sections: LovelaceSectionConfig[]): LovelaceSectionConfig[] {
  const seen = new Set<string>();
  const kept = new Set<LovelaceCardConfig>();
  for (const card of sections.flatMap((section) => section.cards || [])) {
    const entity = typeof card.entity === "string" ? card.entity : "";
    const key = `${String(card.type || "")}:${entity}`;
    if (!entity || !seen.has(key)) {
      seen.add(key);
      kept.add(card);
    }
  }
  return sections
    .map((section) => ({ ...section, cards: (section.cards || []).filter((card) => kept.has(card)) }))
    .filter((section) => (section.cards || []).length > 0);
}

/**
 * 把视图里的卡按配方顺序分发到 columns 列里（先各占一列开头，之后放进当前最矮的一列，再在列之间挪换找更匀的分法），每列成为一个 section。
 */
export function balanceSections(sections: LovelaceSectionConfig[], options: BalanceOptions = {}): LovelaceSectionConfig[] {
  const columns = Math.max(1, options.columns ?? BALANCED_COLUMNS);
  const flattened = sections.flatMap((section) =>
    (section.cards || []).map((card) => ({ card, sectionTitle: typeof section.title === "string" ? section.title : "" }))
  );
  // 收敛不换顺序：去重按对象身份挑回各自的 section 标题，改指标的那一步长度不变，按 下标 对回去。
  let entries = flattened;
  if (options.consolidate) {
    const kept = new Set(dedupeCards(limitCustomCardTypes(flattened.map((entry) => entry.card))));
    entries = entries.filter((entry) => kept.has(entry.card));
    const cards = consolidateCustomMetrics(entries.map((entry) => entry.card));
    entries = entries.map((entry, index) => ({ ...entry, card: cards[index] }));
  }
  const buckets: Placed[][] = Array.from({ length: columns }, () => []);
  const heights = new Array<number>(columns).fill(0);
  // 每列第一张有高度的卡是「开头」：总览的英雄卡仍在左上、灯光卡仍在第二列顶上，均衡时不动它们。
  const anchored = new Set<Placed>();
  for (const entry of entries) {
    const height = estimateCardHeight(entry.card);
    // 不占高度的卡（悬浮的向导卡）直接挂到第一列，不占「开头」的位置。
    const empty = buckets.findIndex((bucket) => !hasHeight(bucket));
    const target = height === 0 ? 0 : empty >= 0 ? empty : heights.indexOf(Math.min(...heights));
    buckets[target].push(entry);
    heights[target] = estimateColumnHeight(buckets[target].map((placed) => placed.card));
    if (height > 0 && buckets[target].findIndex((placed) => estimateCardHeight(placed.card) > 0) === buckets[target].length - 1) anchored.add(entry);
  }
  rebalance(buckets, heights, anchored);
  const seenTitles = new Set<string>();
  return buckets
    .filter((bucket) => bucket.length)
    .map((bucket) => {
      const title = columnTitle(bucket, seenTitles);
      return { type: "grid", ...(title ? { title } : {}), cards: bucket.map((entry) => entry.card) };
    });
}
