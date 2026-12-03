// 户型编辑器共享的领域类型：工具、选中项、底图、构件类别。
// 各渲染模块都从 import type 这里拿，避免相互引用。
import { FloorplanPoint } from "../../../domain/floorplan/types";

/** 当前工具：选择、画房间、放门、放窗、放家具。 */
export type Tool = "select" | "room" | "door" | "window" | "furniture";

/** 当前选中项。楼层 id 一并记下，跨楼层切换时才能判断归属。 */
export type Selection =
  | { kind: "room" | "door" | "window" | "furniture"; floorId: string; id: string }
  | null;

/** 构件类别：门窗家具的落点都要吸附到墙，取值决定吸附规则。 */
export type FixtureKind = "door" | "window" | "furniture";

/** 支撑画布坐标系的底图：像素尺寸 + 每米像素数（ppm）。 */
export type EditorImage = {
  dataUrl: string;
  widthPx: number;
  heightPx: number;
  ppm: number;
} | null;

/** 画房间时已落下的顶点。 */
export type DrawingPoints = FloorplanPoint[];
