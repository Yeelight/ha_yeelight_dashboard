/**
 * 卡片重建时的视图交接。
 *
 * 保存 dashboard 配置后 HA 会广播 lovelace_updated 并把整张仪表盘重画，卡片都回到默认状态：
 * 用户在立体图里调完自然光点「保存」，视图却跳回了平面；在画布上拖完卡片点「完成」，布局工作台却收起了。
 * 旧卡片在内存里留下"读我当前视图状态"的方法，30 秒内建出来的新卡片原样接上。
 * 每个调用方用自己的状态类型（户型图卡、画布视图各一种）。
 *
 * 不进 localStorage：真离开页面过一阵再回来，还是从默认视图开始。
 * 观察角（yaw / pitch）本来就走 saveIsoViewConfig 持久化，不在这里管。
 */

/** 户型图卡的临时视图状态。 */
export type TransientViewState = {
  viewMode: "2d" | "3d";
  /** 3D 模式当前楼层索引 */
  activeFloor: number;
  /** 立体视图的「视角控制」面板 */
  showControls: boolean;
  /** 立体视图的「环境」面板 */
  showEnvironment: boolean;
  /** 平面图视口；null = 整层刚好入画 */
  view2d: { x: number; y: number; w: number; h: number } | null;
  /** 3D 缩放（1 = 整层刚好入画）与拖动距离（占画面宽 / 高的比例） */
  zoom3d: number;
  pan3d: { x: number; y: number };
};

/** 重建通常在保存后一两秒内完成。超过这个时限没再刷新的记录不再认，免得隔了半天回来还跳成立体图。 */
export const VIEW_HANDOVER_TTL_MS = 30_000;

type Handover = {
  /** 调用方给的键（仪表盘路径 + 卡片 / 视图）：别的仪表盘、别的卡片不接这份状态 */
  key: string;
  read: () => unknown;
  touchedAt: number;
};

/**
 * 按创建顺序排队：同一张仪表盘放两张户型图卡时，重建后各接各的那一份。
 * 只保留同一路径下最近的一轮。
 */
let handovers: Handover[] = [];

/**
 * 新卡片建出来时调用：取走同一路径上最早的一份、且还在时限内的状态。
 * 没有就返回 null（首次打开、或者离开太久）。
 */
export function takeHandover<T = TransientViewState>(key: string, now: number = Date.now()): T | null {
  const fresh = handovers.filter((entry) => now - entry.touchedAt <= VIEW_HANDOVER_TTL_MS);
  handovers = fresh.length === handovers.length ? handovers : fresh;
  const index = handovers.findIndex((entry) => entry.key === key);
  return index < 0 ? null : (handovers.splice(index, 1)[0].read() as T);
}

/**
 * 登记为"在屏卡片"。返回续期函数：在屏期间每次重渲染调一下，
 * 让记录一直在时限内；卡片被卸载后不再续期，到期自动作废。
 */
export function claimHandover<T = TransientViewState>(key: string, read: () => T, now: number = Date.now()): () => void {
  const entry: Handover = { key, read, touchedAt: now };
  handovers.push(entry);
  return () => {
    entry.touchedAt = Date.now();
  };
}
