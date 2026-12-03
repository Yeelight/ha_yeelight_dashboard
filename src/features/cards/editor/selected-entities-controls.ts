import type { DashboardCardConfig, HomeAssistant } from "../types";

/**
 * 已选实体的纯操作函数：增删、去失效、按推荐重排。
 * 返回新数组（不改入参），编辑器拿结果直接 commit。
 */

/** 批量追加，跳过已选中的，保持原顺序在前。返回 null 表示无变化。 */
export function appendEntities(current: string[], additions: string[]): string[] | null {
  const selected = new Set(current);
  const next = [...current];
  for (const entityId of additions) {
    if (selected.has(entityId)) continue;
    selected.add(entityId);
    next.push(entityId);
  }
  return next.length === current.length ? null : next;
}

/** 去掉注册表里已不存在的实体。返回 null 表示无变化。 */
export function dropMissingEntities(current: string[], available: string[]): string[] | null {
  const pool = new Set(available);
  const next = current.filter((entityId) => pool.has(entityId));
  return next.length === current.length ? null : next;
}

/** 按推荐顺序重排（推荐列表里靠前的排前面，缺的保持原本相对次序）。 */
export function sortByRecommendation(current: string[], ranked: string[]): string[] | null {
  const order = new Map(ranked.map((entityId, index) => [entityId, index]));
  const next = current
    .map((entityId, index) => ({ entityId, index, rank: order.get(entityId) ?? Number.MAX_SAFE_INTEGER }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((item) => item.entityId);
  const changed = next.some((entityId, index) => entityId !== current[index]);
  return changed ? next : null;
}

/** 把 from 位置的实体移到 to 位置。越界或原地不动返回 null。 */
export function reorderEntities(current: string[], from: number, to: number): string[] | null {
  if (from < 0 || to < 0 || to >= current.length || from === to) return null;
  const next = [...current];
  const [entityId] = next.splice(from, 1);
  next.splice(to, 0, entityId);
  return next;
}

/** 拖拽重排时源 id 可能是空的（跨窗口拖放丢失 dataTransfer）。 */
export function resolveDragSourceId(
  draggingId: string | undefined,
  transferData: string | undefined
): string {
  return draggingId || transferData || "";
}

export type { DashboardCardConfig, HomeAssistant };
