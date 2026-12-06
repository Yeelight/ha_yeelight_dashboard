import { dashboardCardBaseStyles } from "../../../shared/styles/base";

import {
  floorplanDeviceSymbolStyles,
  floorplanFixtureStyles,
  floorplanLabelPlateStyles,
  floorplanRugStyles
} from "./geometry-canvas.styles";
import { floorplanGeometryStyles } from "./geometry-card.styles";
import { floorplan3dStyles } from "./geometry-3d.styles";
import { floorplanLightsStyles } from "./lights-card.styles";

/**
 * 户型相关卡片的样式汇总。
 * 基础卡样式必须排最前：两张卡都靠它拿到 .card / 标题 / 按钮的统一观感。
 * 画布图层（floorplanCanvasStyles）与画布上的浮层（floorplanSheetStyles）已经并进
 * floorplanGeometryStyles，这里不要再列一遍。
 */
export const floorplanCardStyles = [
  dashboardCardBaseStyles,
  floorplanLightsStyles,
  floorplanGeometryStyles,
  floorplan3dStyles,
  floorplanDeviceSymbolStyles,
  floorplanFixtureStyles,
  floorplanRugStyles,
  floorplanLabelPlateStyles
];
