// 户型卡共享类型：渲染返回值与房间灯光统计。
import { nothing, type TemplateResult } from "lit";

/** 渲染函数可能返回“什么都不画”，用 Lit 的 nothing 表达。 */
export type Renderable = TemplateResult | typeof nothing;

/** 房间灯光统计：总数、亮着数、平均亮度。 */
export type RoomStats = { total: number; on: number; brightness: number };

/** 按区域统计灯光；areaId 为空或索引未就绪时返回全零。 */
export type RoomStatsFn = (areaId: string | null) => RoomStats;
