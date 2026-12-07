// 家具高度的两个覆盖值怎么生效：纯函数，3D 建模、2D 画布与编辑器属性面板共用同一套答案。
//
// - 离地高度（baseHeightM）：物件底边离地多高（顶部悬挂件是顶边）。
//   覆盖优先于旧字段 mountHeight（灯具用的"安装高度"），再退回目录默认。
// - 自身高度（heightM）：物件自己多高，覆盖优先于目录默认。
//   窗帘轨道是例外：它的自身高度指帘布高度（轨道顶边跟着离地高度走，轨道粗细固定），
//   目录里的 0.06 是轨道粗细，不能当帘布高。
// - 灯具（lightKind）没有目录高度：自身高度指灯体高度——落地灯 / 台灯是底座到灯罩顶的整灯高度，
//   其余是灯罩的竖向尺寸；离地高度仍是安装高度（落地式灯具是底座所在面的高度，默认落地）。
//   旧字段 mountHeight 在落地式灯具上记的是灯罩离地高，渲染时折算成整灯高度。

import { furnitureCategory, lightCategory } from "./catalog";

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

/** 窗帘轨道：帘布的默认自身高度（米）。轨道顶默认 2.55，帘布离地 0.10。 */
export const CURTAIN_TRACK_CLOTH_HEIGHT_M = 2.45;
/**
 * 窗帘轨道：旧文档把「自身高度」填成轨道粗细（目录默认 0.06）。
 * 帘布不可能短过这个数，所以不超过它的值一律当作"没填"，按默认帘布高画。
 */
export const CURTAIN_TRACK_CLOTH_MIN_M = 0.3;

/** 物件自身高度（米）：文档覆盖 → 目录默认。 */
export function effectiveFurnitureHeight(item: { type: string; heightM?: number | null }): number {
  const override = finite(item.heightM);
  if (item.type === "curtain-track") {
    return override !== null && override > CURTAIN_TRACK_CLOTH_MIN_M ? override : CURTAIN_TRACK_CLOTH_HEIGHT_M;
  }
  return override ?? furnitureCategory(item.type).height;
}

/** 类型默认的自身高度（米）：「跟随类型默认」时用它。 */
export function defaultFurnitureHeight(type: string): number {
  if (type === "curtain-track") return CURTAIN_TRACK_CLOTH_HEIGHT_M;
  const light = lightCategory(type);
  return light ? standingLightDefaults(light.key)?.height ?? defaultLightShadeHeight(light.shape, light.size) : furnitureCategory(type).height;
}

/** 类型默认的离地高度（米）：目录 mountHeight，没标就是落地 0。 */
export function defaultFurnitureBaseHeight(item: { type: string }): number {
  return finite(furnitureCategory(item.type).mountHeight) ?? 0;
}

/** 物件离地高度（米）：文档 baseHeightM → 旧字段 mountHeight → 目录默认 0。 */
export function effectiveFurnitureBaseHeight(item: FurnitureHeightInput): number {
  return finite(item.baseHeightM) ?? finite(item.mountHeight) ?? defaultFurnitureBaseHeight(item);
}

/**
 * 落地式灯具：底座立在地面或台面上，其余灯具都是装在墙 / 顶上的。
 * 默认值 = 离地高度（底座所在面）与整灯高度（底座到灯罩顶）。落地灯与草坪灯立在地面上；
 * 台灯按定义是放在桌柜上的，默认立在床头柜面（0.5m）上、整灯 0.45m——立在地板上的「台灯」不符合常理，
 * 放到书桌（0.75m）上时把离地高度填桌面高即可。
 */
const STANDING_LIGHTS: Record<string, { base: number; height: number }> = {
  "floor-lamp": { base: 0, height: 1.58 },
  "table-lamp": { base: 0.5, height: 0.45 },
  "garden-lamp": { base: 0, height: 0.9 }
};

/** 落地式灯具的默认离地高度与整灯高度；不是落地式（吸顶 / 吊灯 / 壁灯…）返回 null。 */
export function standingLightDefaults(lightKey: string): { base: number; height: number } | null {
  return STANDING_LIGHTS[lightKey] ?? null;
}

/**
 * 灯罩的默认竖向尺寸（米）：按灯具形状和落地尺寸推。
 * furniture-models 的 lightShadeGeometry 按同一个数建几何，属性面板的「默认」也显示它。
 */
export function defaultLightShadeHeight(shape: string, size: readonly [number, number]): number {
  const r = Math.min(size[0], size[1]) / 2;
  switch (shape) {
    case "panel":
      return Math.max(0.04, r * 0.22);
    case "ring":
      return Math.max(0.01, r * 0.18) * 2;
    case "strip":
      return 0.02;
    case "spot":
      return Math.max(0.05, r * 0.9);
    case "cone":
      return Math.max(0.08, r * 0.9);
    case "sphere":
      return r * 2;
    case "bulb":
    default:
      return r * 1.4;
  }
}
