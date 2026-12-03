/**
 * 户型设备与 HA 实体的自动匹配。
 *
 * 用户导入户型文档后往往有二三十件设备要绑，一个个点太慢。
 * 这里给一个"一键匹配"：对每件未绑定的设备，按下面三条规则打分，
 * 只在"足够确定"时才建议绑定，拿不准的留给用户手选。
 *
 * 为什么不做得更激进：错绑一盏灯比不绑更糟——3D 里会在错误的位置亮灯，
 * 用户会以为设备坏了。所以匹配阈值偏严，宁可少匹配几个。
 *
 * 纯函数、无副作用，便于单测。
 */
import { furnitureCategory } from "./catalog";
import type { FloorplanDocFurniture } from "./types";

/** 候选实体的最小描述（与编辑器的 EntityOption 兼容）。 */
export type MatchCandidate = {
  entityId: string;
  name: string;
  domain: string;
  areaId: string | null;
};

/** 一条匹配建议。 */
export type MatchSuggestion = {
  furnitureId: string;
  entityId: string;
  /** 匹配依据：area（同房间）/ name（名称相似）/ both */
  reason: "area" | "name" | "both";
  score: number;
};

/** 品类 → 可接受的实体域。与 fixture-group 的推荐域保持一致。 */
const DOMAINS_BY_KIND: Record<string, string[]> = {
  light: ["light", "switch"],
  cover: ["cover"],
  sensor: ["binary_sensor", "sensor"],
  media: ["media_player"],
  climate: ["climate", "switch"],
  switch: ["switch", "light", "input_boolean", "scene"]
};

function kindOf(item: Pick<FloorplanDocFurniture, "type" | "light">): keyof typeof DOMAINS_BY_KIND {
  if (item.light) return "light";
  const type = item.type;
  if (type === "curtain" || type === "curtain-motor" || type === "curtain-track") return "cover";
  if (type.endsWith("-sensor") || type === "smoke-alarm" || type === "gas-alarm") return "sensor";
  if (type === "tv" || type === "speaker" || type === "projector" || type === "smart-panel" || type === "full-screen-panel") return "media";
  if (type === "air-conditioner" || type === "ac-companion" || type === "water-heater") return "climate";
  return "switch";
}

/** 名称相似度：去掉品类词后比较包含关系。0 = 无关，1 = 完全一致。 */
export function nameSimilarity(a: string, b: string): number {
  const norm = (value: string): string =>
    value
      .toLowerCase()
      // 去掉品类词（吊灯/灯带/传感器…）与口水词，保留"是哪一盏"的信息（客厅/床头…）
      .replace(/(吸顶灯|吊灯|灯带|筒灯|射灯|台灯|落地灯|壁灯|灯条|灯具|面板|开关|传感器|电机|智能|易来|yeelight|的|\s+)/g, "");
  const left = norm(a);
  const right = norm(b);
  // 一方去掉品类词后空了（"吊灯" vs "客厅吊灯"）：品类词相同就算像。
  // 这是用户没给家具起名、只能用品类中文名当线索时的主要匹配路径。
  const kindA = a.replace(/\s+/g, "");
  const kindB = b.replace(/\s+/g, "");
  if (!left || !right) return kindA === kindB ? 1 : containsKind(kindA, kindB) ? 0.7 : 0;
  if (left === right) return 1;
  if (left.includes(right) || right.includes(left)) return 0.7;
  return 0;
}

/** 两个名字是否共享同一个品类词（"吊灯" 与 "客厅吊灯" 共享"吊灯"）。 */
function containsKind(a: string, b: string): boolean {
  const KINDS = ["吸顶灯", "吊灯", "灯带", "筒灯", "射灯", "台灯", "落地灯", "壁灯", "灯条", "灯具", "面板", "开关", "传感器", "电机"];
  return KINDS.some((kind) => a.includes(kind) && b.includes(kind));
}

/**
 * 计算自动匹配建议。
 *
 * @param items 当前楼层的家具/设备
 * @param roomAreaOf 某件家具所在房间的 HA 区域 id（由调用方按几何判定）
 * @param candidates HA 里的候选实体
 * @param taken 已被其它家具绑定的实体 id 集合（这些实体不再建议）
 */
export function suggestBindings(
  items: FloorplanDocFurniture[],
  roomAreaOf: (item: FloorplanDocFurniture) => string | null,
  candidates: MatchCandidate[],
  taken: Set<string>
): MatchSuggestion[] {
  const used = new Set<string>(taken);
  const suggestions: MatchSuggestion[] = [];
  for (const item of items) {
    if (!item.id || item.entity) continue;
    const domains = DOMAINS_BY_KIND[kindOf(item)];
    const areaId = roomAreaOf(item);
    const scored = candidates
      .filter((candidate) => !used.has(candidate.entityId) && domains.includes(candidate.domain))
      .map((candidate) => {
        let score = 0;
        let byArea = false;
        let byName = false;
        if (areaId && candidate.areaId === areaId) {
          score += 1;
          byArea = true;
        }
        // 名称线索优先用用户给的名字；没写名字时用品类中文名（"吊灯"/"窗帘电机"），
        // 它与 HA 的 friendly_name 往往共享品类词，足以在同一房间的多个候选里分出高下。
        const label = item.name?.trim() || furnitureCategory(item.type).label;
        const similarity = nameSimilarity(label, candidate.name);
        if (similarity > 0) {
          score += similarity * 2;
          byName = true;
        }
        return { candidate, score, byArea, byName };
      })
      .filter((entry) => entry.score >= 1)
      .sort((a, b) => b.score - a.score || a.candidate.name.localeCompare(b.candidate.name, "zh-CN"));

    // 只在"最优解明显"时才建议：第一名分数要比第二名高出一截，否则几盏灯抢一个实体
    const best = scored[0];
    const second = scored[1];
    if (!best) continue;
    if (second && best.score - second.score < 0.5) continue;
    // 只靠同房间不够：房间里有两盏灯时不知道该绑哪盏；必须名称也对上，或房间内只有这一个候选
    if (best.byArea && !best.byName && scored.filter((entry) => entry.byArea).length > 1) continue;
    // 纯靠区域匹配时，必须房间内只有这一个该域的实体
    if (!best.byName && scored.length > 1) continue;

    used.add(best.candidate.entityId);
    suggestions.push({
      furnitureId: item.id,
      entityId: best.candidate.entityId,
      reason: best.byArea && best.byName ? "both" : best.byArea ? "area" : "name",
      score: r2(best.score)
    });
  }
  return suggestions;
}

function r2(value: number): number {
  return Math.round(value * 100) / 100;
}
