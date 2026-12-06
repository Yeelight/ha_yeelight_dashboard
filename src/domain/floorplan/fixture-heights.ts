// 家具高度的两个覆盖值怎么生效：纯函数，3D 建模、2D 画布与编辑器属性面板共用同一套答案。
//
// - 离地高度（baseHeightM）：物件底边离地多高（顶部悬挂件是顶边）。
//   覆盖优先于旧字段 mountHeight（灯具用的"安装高度"），再退回目录默认。
// - 自身高度（heightM）：物件自己多高，覆盖优先于目录默认。

import { furnitureCategory } from "./catalog";

/** 覆盖值的输入子集：文档项与几何项都满足。 */
export type FurnitureHeightInput = {
  type: string;
  lightKind?: string | null;
  mountHeight?: number | null;
  baseHeightM?: number | null;
  heightM?: number | null;
};

function finite(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** 物件自身高度（米）：文档覆盖 → 目录默认。 */
export function effectiveFurnitureHeight(item: { type: string; heightM?: number | null }): number {
  return finite(item.heightM) ?? furnitureCategory(item.type).height;
}

/** 类型默认的自身高度（米）：「跟随类型默认」时用它。 */
export function defaultFurnitureHeight(type: string): number {
  return furnitureCategory(type).height;
}

/** 类型默认的离地高度（米）：目录 mountHeight，没标就是落地 0。 */
export function defaultFurnitureBaseHeight(item: { type: string }): number {
  return finite(furnitureCategory(item.type).mountHeight) ?? 0;
}

/** 物件离地高度（米）：文档 baseHeightM → 旧字段 mountHeight → 目录默认 0。 */
export function effectiveFurnitureBaseHeight(item: FurnitureHeightInput): number {
  return finite(item.baseHeightM) ?? finite(item.mountHeight) ?? defaultFurnitureBaseHeight(item);
}
