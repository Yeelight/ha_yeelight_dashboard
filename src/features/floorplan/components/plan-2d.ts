// 户型图 2D 平面渲染：网格、地面、家具、墙体、门窗、标注、点击热区、绑定状态标记。
//
// 全部走 Lit 的 svg 模板——html 模板的嵌套表达式会脱离 <svg> 上下文，
// 元素落到 XHTML 命名空间后浏览器不渲染；points 也只能 attribute 绑定。
//
// 一条贯穿全文件的约定：所有线宽与字号都以「屏幕像素」标称，
// 再由 pxToUserUnits 折回米制用户单位。viewBox 是米制坐标，
// 画布越宽 1 米对应的像素越多，直接按米写死会让窄栏里刚好的线铺满后变粗一倍。
// 缩放时 viewBox 一起变，所以这条约定同时保证了"放大后线不糊、字不糊"。
import { nothing, svg } from "lit";

import { localize, type TranslationKey } from "../../../shared/i18n/index";
import {
  computeLayerViewBox,
  doorPlanSymbol,
  edgeInwardNormal,
  edgeSegmentAt,
  formatArea,
  formatMeters,
  gridLines,
  gridStep,
  layerWallThickness,
  layerExtent,
  openRatioFromPosition,
  r7,
  roomArea,
  windowSymbol
} from "../../../domain/floorplan/geometry";
import { fixtureFootprint, furnitureCategory } from "../../../domain/floorplan/catalog";
import { COVER_FURNITURE_TYPES, fixtureQuickAction } from "../../../domain/floorplan/fixture-state";
import { clamp, rectT, renderSymbol, type SymbolDraw } from "./plan-symbols-kit";
import { LIVING_SYMBOLS } from "./plan-symbols-living";
import { BEDROOM_SYMBOLS } from "./plan-symbols-bedroom";
import { KITCHEN_SYMBOLS } from "./plan-symbols-kitchen";
import { BATH_SYMBOLS } from "./plan-symbols-bath";
import { MISC_SYMBOLS } from "./plan-symbols-misc";
import { lightSymbol } from "./plan-symbols-light";
import {
  FloorplanFurnitureFixture,
  FloorplanGeometryLayer,
  FloorplanPoint,
  FloorplanDoorFixture,
  FloorplanRoomGeometry,
  FloorplanWallFixture,
  FloorplanWindowFixture
} from "../../../domain/floorplan/types";
import type { HomeAssistant } from "../../../types";

import type { Renderable, RoomStatsFn } from "./types";

/** 点击处的屏幕坐标（CSS 像素）。浮层靠它决定贴在哪一侧。 */
export type ScreenPoint = { x: number; y: number };

/**
 * 一次点选交给宿主的位置信息：指针落点 + 被点元素在屏幕上的包围盒。
 * 浮层贴着物件摆（绕开包围盒、箭头指向落点），两个都给到才摆得准。
 * 键盘触发没有落点（point = null），宿主改用包围盒中心。
 */
export type PickTarget = { point: ScreenPoint | null; rect: DOMRect | null };

/** 键盘触发的点击没有可用坐标：返回 null，宿主退回默认位置。 */
function pointerPoint(event: Event): ScreenPoint | null {
  const mouse = event as MouseEvent;
  return typeof mouse.clientX === "number" && typeof mouse.clientY === "number" && (mouse.clientX !== 0 || mouse.clientY !== 0)
    ? { x: mouse.clientX, y: mouse.clientY }
    : null;
}

function pointerTarget(event: Event): PickTarget {
  const element = event.currentTarget;
  return {
    point: pointerPoint(event),
    rect: element instanceof Element ? element.getBoundingClientRect() : null
  };
}

import { pointInPolygon } from "../../../domain/floorplan/geometry";
import { isElevatedFixture, isHighWindow, planPaletteFor, type PlanPalette } from "../../../domain/floorplan/plan-appearance";
import type { FloorplanOpeningMaterial } from "../../../domain/floorplan/types";
import { floorPatternDefs, floorPatternOverlay } from "./plan-2d-patterns";
import {
  edgeKey,
  furnitureStyleVars,
  planFillCss,
  planPaletteVars,
  planStrokeVars,
  planStrokeVarsCss,
  pxToUserUnits,
  renderOpeningGap,
  roomCenter,
  roomGlowCoverRadiusM,
  roomShortSide,
  splitWallEdges,
  wallBand,
  type OpeningGapStroke
} from "./plan-2d-common";

/**
 * 平面图上的外观只往元素上挂 CSS 变量，具体颜色由样式表决定。
 * 用变量而不是内联 fill / stroke：悬停、选中的高亮靠 class 换色，内联会把它们压掉。
 *
 * 颜色怎么来见 domain/floorplan/plan-appearance.ts：3D 用的材质色值经纯函数派生成「锚色 + 掺入比例」，
 * 这里只负责写进变量，样式表用 color-mix 把锚色掺进主题纸面——深色主题下是"带色相的深地面"，
 * 浅色主题下是带色相的浅地面，房名与状态徽标在任何主题下都读得出来。
 *
 * 地板只输出 --fx-floor：地板色只属于房间自己，不往别处下发。
 * 门窗洞口的抹墙线例外——它抹掉的是墙，露出来的就该是两侧的地面，所以拆成两半各取所在房间的地面色
 * （见 plan-2d-common 的 renderOpeningGap），不在图上留一条通色的门槛。
 */
const ROOM_PAPER_VAR = "--fp-room";
const WALL_PAPER_VAR = "--fp-wall-solid";

/** 房间地面；户外区域单独一个 class（石材色 + 虚线轮廓），不吃室内地板外观。 */
function floorPalette(room: FloorplanRoomGeometry): PlanPalette | null {
  return room.outdoor ? null : planPaletteFor({ role: "floor", style: room.floor });
}

function floorVars(palette: PlanPalette | null): string | null {
  return planPaletteVars("floor", palette, ROOM_PAPER_VAR);
}

/** 洞口抹墙线用的地面色（挂成 --fx-gap，由样式表取用）；房间没自定义地板时为 null，走样式表的主题地面色。 */
function floorGapVars(room: FloorplanRoomGeometry): string | null {
  const palette = floorPalette(room);
  const fill = palette ? planFillCss(palette, ROOM_PAPER_VAR) : null;
  return fill ? `--fx-gap:${fill}` : null;
}

const gapStroke: OpeningGapStroke = { floor: floorGapVars, outside: "--fx-gap: var(--fp-canvas)" };

/** 房间墙面；没碰过墙面设置时为 null，墙体走主题墙色。 */
function wallPalette(room: FloorplanRoomGeometry): PlanPalette | null {
  return planPaletteFor({ role: "wall", style: room.wall });
}

function wallVars(room: FloorplanRoomGeometry): string | null {
  return planPaletteVars("wall", wallPalette(room), WALL_PAPER_VAR, false);
}

/** 门扇 / 窗框：自定义色直接用，木色 / 烤漆掺墙面色，没碰过材质与颜色的保持主题默认。 */
function partVars(kind: "door" | "window", material: FloorplanOpeningMaterial, color: string | null): string | null {
  return planPaletteVars("part", planPaletteFor({ role: "opening", kind, material, color }), WALL_PAPER_VAR, false);
}

// 换算与尺寸计算的实现在 plan-2d-common：编辑器画布要用同一份，
// 两边各写一份的话，迟早出现编辑器里墙厚 12cm、仪表盘里 9cm 这种查不出原因的不一致。
// 这里保留同名导出，调用方（plan-3d.ts、编辑器的对照测试）不需要改 import。
export { pxToUserUnits };

/**
 * 图上要画的绑定实体状态子集。
 * BoundEntityState 可以直接传进来；这里只声明渲染真正读的字段，
 * 不把 domain 层的完整类型拖进 2D 绘制里。
 */
export type PlanBoundState = {
  on: boolean;
  hex: string;
  available: boolean;
  domain?: string;
  isScene?: boolean;
  valueText?: string | null;
  name?: string;
  /** 开合位置 0–100（100 = 全开）：有它时门窗扇、帘布按比例画，null = 没有实时数据、按文档静态画 */
  position?: number | null;
  /** 亮度 0–255：灯具未绑定时本地亮度也走这里，光晕深浅与绑定灯一致 */
  brightness?: number | null;
};

/** 当前视口（米制 viewBox）。缩放、平移只改这四个数，重绘即可。 */
export type Plan2dView = { x: number; y: number; w: number; h: number };

/** 米制网格：细网格 + 每 5 格加粗，给平面图一个"图纸"的底子。 */
function renderGrid(
  layer: FloorplanGeometryLayer,
  unit: (px: number) => number
): Renderable {
  const extent = layerExtent(layer);
  if (!extent) return nothing;
  const step = gridStep(Math.max(extent.maxX - extent.minX, extent.maxY - extent.minY), 8);
  const xs = gridLines(extent.minX, extent.maxX, step);
  const ys = gridLines(extent.minY, extent.maxY, step);
  // 网格向外延伸一格，让墙体不与画布边缘贴住
  const x0 = r7(extent.minX - step);
  const x1 = r7(extent.maxX + step);
  const y0 = r7(extent.minY - step);
  const y1 = r7(extent.maxY + step);
  return svg`<g class="fp-grid" pointer-events="none">
    ${xs.map(
      (x, index) =>
        svg`<line
          class="fp-grid-line ${index % 5 === 0 ? "major" : ""}"
          x1=${x} y1=${y0} x2=${x} y2=${y1}
          style=${`stroke-width:${unit(index % 5 === 0 ? 1 : 0.6)}px`}
        ></line>`
    )}
    ${ys.map(
      (y, index) =>
        svg`<line
          class="fp-grid-line ${index % 5 === 0 ? "major" : ""}"
          x1=${x0} y1=${y} x2=${x1} y2=${y}
          style=${`stroke-width:${unit(index % 5 === 0 ? 1 : 0.6)}px`}
        ></line>`
    )}
  </g>`;
}

function renderRoomBody(room: FloorplanRoomGeometry, stats: RoomStatsFn, glowId: string): Renderable {
  const lit = stats(room.areaId).on > 0;
  const points = room.polygon.map((point) => point.join(",")).join(" ");
  // 户外区域单独一个 class：填充偏冷的石材色 + 虚线轮廓，一眼看出不是室内房间
  const palette = floorPalette(room);
  return svg`
    <polygon
      class="fp-room ${lit ? "lit" : ""} ${room.outdoor ? "outdoor" : ""}"
      points=${points}
      style=${floorVars(palette) ?? nothing}
    ></polygon>
    ${floorPatternOverlay(glowId, room, palette?.pattern ?? "none")}
  `;
}

/** 单盏灯在地上的光斑半径（米）：铺得到走道对面，又不至于把整间房刷成一块暖色。 */
const LAMP_POOL_RADIUS_M = 1.6;

/**
 * 亮灯房间的地面柔光，两层：
 * 1. 整间房一层很淡的暖意（铺到墙边，用房间轮廓裁掉溢出）；
 * 2. 每盏亮着的灯各一团光斑——光是从灯上落下来的，不是从房间正中。
 *
 * 以前光团半径只到短边的 30%，中心一团暖色、四周还是原本的地面色，
 * 在深色主题里就是一圈"黑环"；只把光团放大到盖住整间房，又会糊成一块棕色。
 */
function renderRoomGlow(
  layer: FloorplanGeometryLayer,
  room: FloorplanRoomGeometry,
  glowId: string,
  clipId: string,
  stats: RoomStatsFn,
  furnitureStates: Plan2dInput["furnitureStates"]
): Renderable {
  if (stats(room.areaId).on <= 0) return nothing;
  const [cx, cy] = roomCenter(room);
  const clip = `url(#${clipId})`;
  // 家具不记房间：落点在哪个房间轮廓里，光斑就归哪个房间
  const pools = layer.furniture.filter(
    (item) =>
      item.entityId?.startsWith("light.") && pointInPolygon(item.at, room.polygon) && furnitureStates?.get(item.id)?.on === true
  );
  return svg`<circle
      class="fp-room-glow lit"
      cx=${cx}
      cy=${cy}
      r=${roomGlowCoverRadiusM(room)}
      fill="url(#${glowId})"
      clip-path=${clip}
    ></circle>${pools.map(
      (item) => svg`<circle
        class="fp-room-pool lit"
        cx=${item.at[0]}
        cy=${item.at[1]}
        r=${LAMP_POOL_RADIUS_M}
        fill="url(#${glowId}-pool)"
        clip-path=${clip}
      ></circle>`
    )}`;
}

/** 裁剪路径 id：同一页可能有多张户型图卡，沿用渐变 id 的前缀保证不撞。 */
function roomClipId(glowId: string, roomId: string): string {
  return `${glowId}-clip-${roomId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

/**
 * 房间标签：名称 + 面积 + 灯数，三行排版。
 *
 * 参考建筑平面图的标注习惯——房名最大最沉，面积次之且偏灰，
 * 灯数作为运行态信息放最后、用暖色。原来只有「房名 + 灯数」两行，
 * 缺了面积这一层，读者无法判断房间大小，图就没有信息密度。
 */
/** 粗估一段文字占多少个 em：汉字/全角算 1，其余拉丁字符与数字约 0.56，空格 0.3。 */
function estimateEm(text: string): number {
  let em = 0;
  for (const char of text) {
    if (/\s/.test(char)) em += 0.3;
    else if (/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/u.test(char)) em += 1;
    else em += 0.56;
  }
  return em || 1;
}

/** 在期望字号与可用宽度之间取小，但不小于最小字号（再小就读不出来了）。 */
function fitLabelPx(text: string, wantedPx: number, availablePx: number, minPx: number): number {
  const fit = availablePx / estimateEm(text);
  return Math.max(minPx, Math.min(wantedPx, fit));
}

function renderRoomLabel(
  room: FloorplanRoomGeometry,
  hass: HomeAssistant | undefined,
  stats: RoomStatsFn,
  scale: { viewBoxWidthMeters: number; renderWidthPx: number },
  labelScale = 1,
  labelMode: "full" | "name" | "hidden" = "full"
): Renderable {
  if (labelMode === "hidden") return nothing;
  if (!room.name && room.areaId === null) return nothing;
  const info = stats(room.areaId);
  const [cx] = roomCenter(room);
  const [, cy] = roomCenter(room);
  const name = room.name || localize(hass, "floorplan.unassigned_room" as TranslationKey);
  const shortSide = roomShortSide(room);
  // 房名按房间短边收着放：步入式衣柜这种窄房间，17px 的五个字会压到墙外。
  // 标签是屏幕像素恒定的，所以用当前缩放下的"每米多少像素"来量可用宽度。
  const pxPerMeter = scale.renderWidthPx / scale.viewBoxWidthMeters;
  const roomPx = shortSide * pxPerMeter * 0.9;
  const namePx = fitLabelPx(name, Math.min(Math.max(shortSide * 13, 12), 17) * labelScale, roomPx, 10);
  const metaPx = fitLabelPx(
    formatArea(roomArea(room)),
    Math.min(Math.max(shortSide * 9.5, 9.5), 12) * labelScale,
    roomPx,
    9.5
  );
  const size = pxToUserUnits(namePx, scale.viewBoxWidthMeters, scale.renderWidthPx);
  const metaSize = pxToUserUnits(metaPx, scale.viewBoxWidthMeters, scale.renderWidthPx);
  const showCount = info.total > 0;
  // 三行整体垂直居中：总高 = 房名 + 面积 + 灯数 的行距和
  const rows = showCount ? 3 : 2;
  const lineHeight = size * 0.92 + metaSize * 0.62;
  // 标签整体上移，把房间中心让给吸顶灯。
  //
  // 原来往下挪 9% 短边，结果是标签压到沙发上、而灯仍在正中央——
  // 两者还是叠着的。吸顶灯永远在房间几何中心附近，所以让标签走开才是对的：
  // 上移到短边 22% 处，灯留在中心，标签落在靠墙一侧的空白区。
  const labelShift = -shortSide * 0.22;
  const nameY = r7(cy + labelShift - ((rows - 1) * lineHeight) / 2 + size * 0.34);
  const areaY = r7(nameY + size * 0.52 + metaSize * 0.72);
  const countY = r7(areaY + metaSize * 1.34);
  const area = roomArea(room);

  // 吸顶灯几乎总装在房间正中，正好压在房名上。
  // 不用估算一整个底衬矩形（文字宽度/行高估算必然偏，实测会飘到文字下面），
  // 改用 SVG 的 paint-order: stroke —— 给文字描一圈与地面同色的粗边，
  // 效果是文字自带背景光晕，压在灯具上也清晰，且自动贴合字形。
  const labelClass = `fp-room-label${info.on > 0 ? " lit" : ""}`;
  if (labelMode === "name") {
    return svg`<g class=${labelClass} pointer-events="none">
      <text class="fp-room-name" x=${cx} y=${r7(cy + labelShift + size * 0.34)} style=${`font-size:${size}px`}>${name}</text>
    </g>`;
  }
  return svg`<g class=${labelClass} pointer-events="none">
    <text class="fp-room-name" x=${cx} y=${nameY} style=${`font-size:${size}px`}>${name}</text>
    <text class="fp-room-area" x=${cx} y=${areaY} style=${`font-size:${metaSize}px`}
      >${room.outdoor ? localize(hass, "floorplan.outdoor_tag" as TranslationKey) + " · " : ""}${formatArea(area)}</text
    >
    ${showCount
      ? svg`<text class="fp-room-count ${info.on > 0 ? "lit" : ""}" x=${cx} y=${countY} style=${`font-size:${metaSize}px`}
          >${localize(hass, "floorplan.lights_on_summary" as TranslationKey, { on: info.on, total: info.total })}</text>`
      : nothing}
  </g>`;
}

/**
 * 墙体：按真实墙厚画成矩形带。
 *
 * 原来是「一条粗线 + 一条亮线」的双层描边，观感是一条线而不是一堵墙；
 * 矩形填充在转角处是实心的，而且能承载门窗洞口的挖空。
 */
/**
 * 墙体：按真实墙厚画成矩形带。
 *
 * 户外区域（阳台/露台）只有与室内共用的那面是墙，其余外边是栏杆：
 * 画成一条细线，和 12cm 的墙带在图上明确区分开。
 */
function renderWalls(layer: FloorplanGeometryLayer): Renderable {
  const indoorEdges = new Set<string>();
  for (const room of layer.rooms) {
    if (room.outdoor) continue;
    const poly = room.polygon;
    for (let index = 0; index < poly.length; index += 1) {
      const a = poly[index];
      const b = poly[(index + 1) % poly.length];
      if (a && b) indoorEdges.add(edgeKey(a, b));
    }
  }
  const rects: Renderable[] = [];
  const rails: Renderable[] = [];
  const drawnRails = new Set<string>();
  // 两侧房间墙色不同的共用墙各画半幅，各自的墙面各自的颜色
  const split = splitWallEdges(layer, (room) => wallPalette(room)?.fill ?? null);
  for (const room of layer.rooms) {
    const poly = room.polygon;
    const wall = wallVars(room);
    for (let index = 0; index < poly.length; index += 1) {
      const a = poly[index];
      const b = poly[(index + 1) % poly.length];
      if (!a || !b) continue;
      if (room.outdoor) {
        // 与室内共用的边由室内那侧画成墙；外边的栏杆相邻两个户外区域共用时只画一次
        if (indoorEdges.has(edgeKey(a, b))) continue;
        const key = edgeKey(a, b);
        if (drawnRails.has(key)) continue;
        drawnRails.add(key);
        rails.push(svg`<line class="fp-railing" x1=${r7(a[0])} y1=${r7(a[1])} x2=${r7(b[0])} y2=${r7(b[1])}></line>`);
        continue;
      }
      const band = wallBand(room, a, b, split.has(edgeKey(a, b)), layerWallThickness(layer));
      if (!band) continue;
      rects.push(
        svg`<rect
          class="fp-wall"
          x=${band.x} y=${band.y} width=${band.width} height=${band.height}
          transform=${`rotate(${band.rotation} ${band.cx} ${band.cy})`}
          style=${wall ?? nothing}
        ></rect>`
      );
    }
  }
  return svg`<g class="fp-walls">${rects}${rails}</g>`;
}

/**
 * 尺寸标注：沿楼层外框的上下两条边标注总宽，左右两条边标注总高。
 *
 * 建筑图纸不标尺寸就只是一张示意图。这里只标总尺寸——
 * 逐段标注需要知道哪两面墙共线，属于编辑器职责，仪表盘上过密也无用。
 */
function renderDimensions(
  layer: FloorplanGeometryLayer,
  unit: (px: number) => number,
  fontSize: { value: number; scale: { viewBoxWidthMeters: number; renderWidthPx: number } }
): Renderable {
  const extent = layerExtent(layer);
  if (!extent) return nothing;
  const width = extent.maxX - extent.minX;
  const height = extent.maxY - extent.minY;
  if (!(width > 0) || !(height > 0)) return nothing;
  const gap = unit(22);
  const tick = unit(4);
  const text = pxToUserUnits(fontSize.value, fontSize.scale.viewBoxWidthMeters, fontSize.scale.renderWidthPx);
  const cx = r7((extent.minX + extent.maxX) / 2);
  const cy = r7((extent.minY + extent.maxY) / 2);
  const topY = r7(extent.minY - gap);
  const leftX = r7(extent.minX - gap);
  return svg`<g class="fp-dimensions" pointer-events="none">
    <line x1=${extent.minX} y1=${topY} x2=${extent.maxX} y2=${topY} style=${`stroke-width:${unit(1)}px`}></line>
    <line x1=${extent.minX} y1=${r7(topY - tick)} x2=${extent.minX} y2=${r7(topY + tick)} style=${`stroke-width:${unit(1)}px`}></line>
    <line x1=${extent.maxX} y1=${r7(topY - tick)} x2=${extent.maxX} y2=${r7(topY + tick)} style=${`stroke-width:${unit(1)}px`}></line>
    <text class="fp-dim-text" x=${cx} y=${r7(topY - text * 0.45)} style=${`font-size:${text}px`}>${formatMeters(width)}</text>
    <line x1=${leftX} y1=${extent.minY} x2=${leftX} y2=${extent.maxY} style=${`stroke-width:${unit(1)}px`}></line>
    <line x1=${r7(leftX - tick)} y1=${extent.minY} x2=${r7(leftX + tick)} y2=${extent.minY} style=${`stroke-width:${unit(1)}px`}></line>
    <line x1=${r7(leftX - tick)} y1=${extent.maxY} x2=${r7(leftX + tick)} y2=${extent.maxY} style=${`stroke-width:${unit(1)}px`}></line>
    <text
      class="fp-dim-text" x=${leftX} y=${cy}
      transform=${`rotate(-90 ${leftX} ${cy})`}
      style=${`font-size:${text}px`}
    >${formatMeters(height)}</text>
  </g>`;
}

/**
 * 门：门扇按开合画。没有实时数据时按文档里的静态状态（关 / 半开 / 全开）；
 * `state.position`（绑了报位置的 cover，或未绑定时的本地滑杆）有值时门扇按比例转、推拉门按比例滑。
 */
function renderDoor(
  layer: FloorplanGeometryLayer,
  door: FloorplanDoorFixture,
  state?: PlanBoundState | null
): Renderable {
  const room = layer.rooms.find((candidate) => candidate.roomId === door.roomId);
  if (!room || door.edgeIndex === null || door.offsetRatio === null) return nothing;
  const ratio = openRatioFromPosition(state?.position);
  const symbol = doorPlanSymbol(room, door, ratio);
  if (!symbol) return nothing;
  const part = partVars("door", door.material, door.color);
  const open = ratio === null ? door.state !== "closed" : ratio > 0;
  return svg`
    <g class="fp-door-g${open ? " is-open" : ""}">
      ${renderOpeningGap(layer, room, symbol.cut, door.edgeIndex, "fp-door-gap", gapStroke)}
      ${symbol.leaves.map(
        ([x1, y1, x2, y2]) =>
          svg`<line class="fp-door-leaf" x1=${x1} y1=${y1} x2=${x2} y2=${y2} style=${part ?? nothing}></line>`
      )}
      ${symbol.arcs.map((d) => svg`<path class="fp-door-arc" d=${d}></path>`)}
    </g>
  `;
}

/** 窗台 ≤ 这个高度的窗在平面图上加粗（落地窗 / 飘窗），与普通台高窗分开。 */
export const WINDOW_SILL_FLOOR_M = 0.1;

/** 按窗台高给窗的线型 class：高窗 is-high（剖切面之上，虚线）、落地窗 is-floor（加粗）、普通窗空串。 */
export function windowSillClass(win: { sill?: number | null }): string {
  if (isHighWindow(win)) return "is-high";
  if ((win.sill ?? 0.9) <= WINDOW_SILL_FLOOR_M) return "is-floor";
  return "";
}

/**
 * 窗：洞口两侧各画一条细线，形成双线窗框观感；窗台高决定线型（见 windowSillClass）。
 * 有实时开合数据时：推拉窗两扇按比例滑、平开窗扇按比例转，并在房间内侧画一条开启刻度——
 * 淡线是窗的全长，实线是已经推开的部分，一眼读出开了多少。
 */
function renderWindow(
  layer: FloorplanGeometryLayer,
  win: FloorplanWindowFixture,
  state?: PlanBoundState | null
): Renderable {
  const room = layer.rooms.find((candidate) => candidate.roomId === win.roomId);
  if (!room || win.edgeIndex === null || win.offsetRatio === null) return nothing;
  const seg = edgeSegmentAt(room, win.edgeIndex, win.offsetRatio, win.width);
  const dx = seg.x2 - seg.x1;
  const dy = seg.y2 - seg.y1;
  const len = Math.hypot(dx, dy) || 1;
  const thickness = layerWallThickness(layer);
  const half = thickness / 2;
  const nx = r7((-dy / len) * half);
  const ny = r7((dx / len) * half);
  // 窗洞抹掉墙体（露出两侧的地面），再压两条细线，观感是"墙被挖开装了玻璃"；线的颜色随窗的材质与自定义色。
  const part = partVars("window", win.material, win.color);
  const kind = win.kind ?? "fixed";
  const ratio = openRatioFromPosition(state?.position);
  const live = ratio !== null && kind !== "opening";
  // 推拉 / 平开窗有实时数据时，扇的位置直接取自 windowSymbol（与立体图同一个答案）
  const symbol = live && (kind === "sliding" || kind === "casement") ? windowSymbol(room, win, ratio, thickness) : null;
  const arcs = symbol?.arcs ?? [];
  // 推拉窗：两扇就是那两条"窗线"，按比例滑，不再另画固定的双线；
  // 平开窗：第一条是贴墙玻璃线（与双线重合，不画），第二条才是扇，双线照画
  const slidingLeaves = kind === "sliding" ? symbol?.leaves ?? [] : [];
  const casementLeaves = kind === "casement" ? (symbol?.leaves ?? []).slice(1) : [];
  const frameLines =
    slidingLeaves.length > 0
      ? nothing
      : svg`
        <line class="fp-window" x1=${r7(seg.x1 + nx)} y1=${r7(seg.y1 + ny)} x2=${r7(seg.x2 + nx)} y2=${r7(seg.y2 + ny)} style=${part ?? nothing}></line>
        <line class="fp-window" x1=${r7(seg.x1 - nx)} y1=${r7(seg.y1 - ny)} x2=${r7(seg.x2 - nx)} y2=${r7(seg.y2 - ny)} style=${part ?? nothing}></line>
      `;
  const leafLines = [...slidingLeaves, ...casementLeaves];
  // 开启刻度画在房间内侧，离墙中线一个墙厚多一点，不压在窗线上
  const inward = edgeInwardNormal(room, win.edgeIndex) ?? [0, 0];
  const inx = inward[0];
  const iny = inward[1];
  const scaleOff = half + thickness * 0.55;
  const sx1 = r7(seg.x1 + inx * scaleOff);
  const sy1 = r7(seg.y1 + iny * scaleOff);
  const sx2 = r7(seg.x2 + inx * scaleOff);
  const sy2 = r7(seg.y2 + iny * scaleOff);
  const openX = r7(seg.x1 + dx * (ratio ?? 0) + inx * scaleOff);
  const openY = r7(seg.y1 + dy * (ratio ?? 0) + iny * scaleOff);
  const sillClass = windowSillClass(win);
  const classes = ["fp-window-g", sillClass, live && ratio !== null && ratio > 0 ? "is-open" : ""]
    .filter(Boolean)
    .join(" ");
  return svg`
    <g class=${classes}>
      ${renderOpeningGap(layer, room, seg, win.edgeIndex, "fp-window-gap", gapStroke)}
      ${frameLines}
      ${leafLines.map(
        ([x1, y1, x2, y2]) =>
          svg`<line class="fp-window fp-window-leaf" x1=${x1} y1=${y1} x2=${x2} y2=${y2} style=${part ?? nothing}></line>`
      )}
      ${arcs.map((d) => svg`<path class="fp-window-arc" d=${d}></path>`)}
      ${
        live
          ? svg`
            <line class="fp-window-scale" x1=${sx1} y1=${sy1} x2=${sx2} y2=${sy2}></line>
            ${ratio !== null && ratio > 0
              ? svg`<line class="fp-window-open" x1=${sx1} y1=${sy1} x2=${openX} y2=${openY}></line>`
              : nothing}
          `
          : nothing
      }
    </g>
  `;
}

function finishClassOf(type: string): string {
  // 目录里每一项都标了 finish；未知品类按木器处理
  return furnitureCategory(type).finish ?? "wood";
}

/**
 * 智能设备在平面图上的符号。
 *
 * 设备在俯视图上几乎都是一个几厘米的小点，按真实尺寸画根本看不见。
 * 这里统一用一个可见的最小尺寸（约 0.26m），用"形状 + 内部特征"区分：
 * - 开关/面板：方框 + 按键格（几键画几格）
 * - 智慧屏/全面屏：竖长方框 + 内嵌屏幕
 * - 传感器：圆 + 同心波纹（检测范围的可视化暗示）
 * - 窗帘电机/轨道：沿墙细长条
 * - 网关/摄像头/门锁等：圆 + 一个特征点
 * 贴墙件在平面图上按"贴边"画：深度方向压扁到接近墙厚。
 */
function deviceSymbol(type: string, x: number, y: number, w: number, d: number, hair: number): Renderable | null {
  const line = `stroke-width:${hair}px`;
  // 保证符号在整层图上可见：最小 0.26m（吸顶灯的下限，再小看不见也点不中）
  const size = r7(Math.max(Math.min(w, d), 0.26));
  const half = r7(size / 2);
  const left = r7(x - half);
  const top = r7(y - half);
  // 几键画几格；0 键表示全面屏（屏幕几乎占满）
  const panelKeys = (keys: number): Renderable => {
    if (keys === 0) {
      return svg`<rect class="fp-device-screen" x=${r7(left + size * 0.12)} y=${r7(top + size * 0.12)} width=${r7(size * 0.76)} height=${r7(size * 0.76)} rx=${r7(size * 0.06)}></rect>`;
    }
    const cells: Renderable[] = [];
    for (let index = 0; index < keys; index += 1) {
      const cx = r7(x + (index - (keys - 1) / 2) * size * 0.3);
      cells.push(svg`<rect class="fp-device-key" x=${r7(cx - size * 0.11)} y=${r7(y - size * 0.14)} width=${r7(size * 0.22)} height=${r7(size * 0.28)} rx=${r7(size * 0.03)}></rect>`);
    }
    return svg`${cells}`;
  };
  switch (type) {
    case "smart-switch":
    case "wireless-switch":
      return svg`<rect class="fp-device" x=${left} y=${top} width=${size} height=${size} rx=${r7(size * 0.12)}></rect>${panelKeys(1)}`;
    case "smart-switch-2":
      return svg`<rect class="fp-device" x=${left} y=${top} width=${size} height=${size} rx=${r7(size * 0.12)}></rect>${panelKeys(2)}`;
    case "smart-switch-3":
      return svg`<rect class="fp-device" x=${left} y=${top} width=${size} height=${size} rx=${r7(size * 0.12)}></rect>${panelKeys(3)}`;
    case "emergency-button":
      return svg`<rect class="fp-device" x=${left} y=${top} width=${size} height=${size} rx=${r7(size * 0.5)}></rect>${panelKeys(1)}`;
    case "scene-panel":
      return svg`<rect class="fp-device" x=${left} y=${top} width=${size} height=${size} rx=${r7(size * 0.12)}></rect>${panelKeys(4)}`;
    case "smart-panel":
    case "full-screen-panel": {
      // 智慧屏/全面屏在俯视图上是"贴墙的竖薄板"：宽按屏幕宽（约 0.16m 可见）、深按面板厚度。
      // 画成方块会和开关分不开——用户分辨屏与开关靠的就是比例。
      const panelW = r7(Math.max(w, size * 0.62));
      const panelD = r7(Math.max(size * 0.26, Math.min(d, size * 0.3)));
      return svg`<rect class="fp-device" x=${r7(x - panelW / 2)} y=${r7(y - panelD / 2)} width=${panelW} height=${panelD} rx=${r7(panelD * 0.3)}></rect>
        <rect class="fp-device-screen" x=${r7(x - panelW * 0.4)} y=${r7(y - panelD * 0.3)} width=${r7(panelW * 0.8)} height=${r7(panelD * 0.6)} rx=${r7(panelD * 0.15)}></rect>`;
    }
    case "motion-sensor":
    case "presence-sensor":
    case "temp-sensor":
    case "light-sensor":
    case "water-sensor":
    case "smoke-alarm":
    case "gas-alarm":
    case "vibration-sensor":
    case "co2-sensor":
    case "air-sensor":
      return svg`<circle class="fp-device" cx=${x} cy=${y} r=${r7(half * 0.72)}></circle>
        <circle class="fp-device-wave" style=${line} cx=${x} cy=${y} r=${half}></circle>
        <circle class="fp-device-wave" style=${line} cx=${x} cy=${y} r=${r7(half * 1.35)}></circle>`;
    case "door-sensor":
      return svg`<rect class="fp-device" x=${left} y=${top} width=${size} height=${r7(size * 0.45)} rx=${r7(size * 0.1)}></rect>`;
    case "curtain-motor":
    case "curtain-track":
    case "curtain-bot":
      return svg`<rect class="fp-device" x=${r7(x - w / 2)} y=${r7(y - size * 0.2)} width=${r7(w)} height=${r7(size * 0.4)} rx=${r7(size * 0.08)}></rect>`;
    case "camera":
      return svg`<circle class="fp-device" cx=${x} cy=${y} r=${r7(half * 0.7)}></circle><circle class="fp-device-dot" cx=${x} cy=${y} r=${r7(half * 0.22)}></circle>`;
    case "smart-lock":
      return svg`<rect class="fp-device" x=${left} y=${top} width=${r7(size * 0.5)} height=${size} rx=${r7(size * 0.1)}></rect><line class="fp-device-line" style=${line} x1=${r7(x - size * 0.3)} y1=${y} x2=${r7(x + size * 0.3)} y2=${y}></line>`;
    case "smart-socket":
    case "smart-plug":
      return svg`<circle class="fp-device" cx=${x} cy=${y} r=${r7(half * 0.6)}></circle><circle class="fp-device-dot" cx=${r7(x - size * 0.1)} cy=${y} r=${r7(half * 0.12)}></circle><circle class="fp-device-dot" cx=${r7(x + size * 0.1)} cy=${y} r=${r7(half * 0.12)}></circle>`;
    case "water-valve":
    case "gas-valve":
      return svg`<circle class="fp-device" cx=${x} cy=${y} r=${r7(half * 0.6)}></circle><circle class="fp-device-dot" cx=${x} cy=${y} r=${r7(half * 0.22)}></circle><line class="fp-device-line" style=${line} x1=${r7(x - size * 0.45)} y1=${y} x2=${r7(x + size * 0.45)} y2=${y}></line>`;
    case "gateway":
    case "router":
    case "ac-companion":
    case "cube-controller":
    case "knob-controller":
    case "doorbell":
    case "siren":
    case "robot-mower":
    case "wifi-ap":
    case "nas":
    case "server-rack":
    case "ups":
    case "energy-monitor":
    case "irrigation-controller":
    case "smart-speaker":
    case "smart-display":
    case "pet-feeder":
    case "scent-diffuser":
      return svg`<circle class="fp-device" cx=${x} cy=${y} r=${r7(half * 0.78)}></circle><circle class="fp-device-dot" cx=${x} cy=${y} r=${r7(half * 0.2)}></circle>`;
    case "thermostat":
      return svg`<circle class="fp-device" cx=${x} cy=${y} r=${r7(half * 0.72)}></circle><circle class="fp-device-dot" cx=${x} cy=${y} r=${r7(half * 0.3)}></circle>`;
    default: {
      // 新加进智能组但没单独画过的品类不能掉成裸矩形：
      // 贴墙的画面板 + 一个按键，落地/吸顶的画圆 + 中心点，和已有设备同一套语言
      const category = furnitureCategory(type);
      if (category.group !== "smart") return null;
      if (category.mount === "wall") {
        return svg`<rect class="fp-device" x=${left} y=${top} width=${size} height=${size} rx=${r7(size * 0.12)}></rect>${panelKeys(1)}`;
      }
      return svg`<circle class="fp-device" cx=${x} cy=${y} r=${r7(half * 0.78)}></circle><circle class="fp-device-dot" cx=${x} cy=${y} r=${r7(half * 0.2)}></circle>`;
    }
  }
}

/** 目录里每一个家具类型对应的平面符号（按分组拆在 plan-symbols-*.ts 里） */
const PLAN_SYMBOLS: ReadonlyMap<string, SymbolDraw> = new Map<string, SymbolDraw>([
  ...Object.entries(LIVING_SYMBOLS),
  ...Object.entries(BEDROOM_SYMBOLS),
  ...Object.entries(KITCHEN_SYMBOLS),
  ...Object.entries(BATH_SYMBOLS),
  ...Object.entries(MISC_SYMBOLS)
]);

/** 目录外的灯具键（旧文档里自定义的名字）一律按落地灯的画法处理 */
const genericLight: SymbolDraw = (p) => lightSymbol("floor-lamp", p.w, p.d);

/** 目录之外、只凭名字猜品类的兜底：匹配到哪个就借用哪个符号 */
const GENERIC_BY_SUFFIX: readonly (readonly [RegExp, string])[] = [
  [/lamp$|light$/i, "floor-lamp"],
  [/curtain$|blind$|shutter$|drape$/i, "curtain"],
  [/rug$|carpet$|mat$/i, "rug"],
  [/sofa$|couch$|seat$/i, "sofa"],
  [/bed$/i, "bed"],
  [/chair$|stool$/i, "chair"],
  [/table$|desk$/i, "table"],
  [/cabinet$|wardrobe$|shelf$|rack$|locker$|cupboard$|dresser$|drawer$/i, "cabinet"],
  [/plant$|tree$|flower$/i, "plant"]
];

/** 目录外的类型退回一个朴素的圆角矩形，至少能看出占地 */
const genericSymbol: SymbolDraw = (p) => svg`${p.body(rectT(0, 0, p.w, p.d, Math.min(p.w, p.d) * 0.08))}`;

function symbolFor(type: string): SymbolDraw {
  const own = PLAN_SYMBOLS.get(type);
  if (own) return own;
  for (const [pattern, key] of GENERIC_BY_SUFFIX) {
    if (!pattern.test(type)) continue;
    return PLAN_SYMBOLS.get(key) ?? genericLight;
  }
  return genericSymbol;
}

/**
 * 家具/灯具在平面图上的符号（建筑平面图的惯用画法）。
 *
 * 智能设备先走设备符号（deviceSymbol），灯具按灯具键画，其余按目录类型分发到
 * plan-symbols-*.ts；目录外的类型按名字猜品类，猜不出就画圆角矩形。
 * lightKind 是绑在旧文档上的灯具键（type 写成 "light" 的历史数据）。
 * elevated：灯具装在剖切面之上（见 isElevatedFixture）时在符号外加一圈虚线——高度用制图惯例表达，不写数字。
 */
export function furnitureSymbol(
  type: string,
  x: number,
  y: number,
  w: number,
  d: number,
  hair: number,
  lightKind: string | null = null,
  elevated = false
): Renderable {
  // 尺寸先清洗：NaN / Infinity / 0 / 负数都钳到 1cm，任何输入都画得出东西、属性里不出现非法数字
  const fw = Number.isFinite(w) && w > 0 ? w : 0.01;
  const fd = Number.isFinite(d) && d > 0 ? d : 0.01;
  // 智能设备先走专用符号；不是设备再按家具画
  const device = deviceSymbol(type, x, y, fw, fd, hair);
  if (device) return device;

  const box = { x, y, w: fw, d: fd, hair };
  // 灯具：type 本身就是灯具键，或者旧文档里 type 写成 "light"、灯具键挂在 lightKind 上
  const light = lightSymbol(type, fw, fd) !== nothing ? lightSymbol(type, fw, fd) : lightKind ? lightSymbol(lightKind, fw, fd) : nothing;
  if (light !== nothing) {
    return svg`${elevated ? mountMark(x, y, fw, fd, hair) : nothing}${renderSymbol(box, () => light)}`;
  }
  return renderSymbol(box, symbolFor(type));
}

/** 屏幕类里真正"有块屏可亮"的：电视 / 显示器 / 智慧屏开着时 2D 屏幕填亮色（微波炉只是门上一块玻璃，不铺）。 */
const SCREEN_GLOW_TYPES: ReadonlySet<string> = new Set([
  "tv",
  "monitor",
  "smart-panel",
  "full-screen-panel",
  "smart-display"
]);

/**
 * 家具的实时状态在 2D 上的额外表达（点开浮层拖滑杆后图上要看得见）：
 * - 帘轨类：帘布按开合比例收向两端（对开的两片布盖在符号上），下方一条开合比例条；
 * - 屏幕类开着：屏幕铺一层亮色；
 * 返回 null = 没有可表达的状态（静态）。
 */
function renderFixtureLiveState(
  item: FloorplanFurnitureFixture,
  x: number,
  y: number,
  w: number,
  d: number,
  state: PlanBoundState | null
): Renderable {
  if (!state) return nothing;
  if (COVER_FURNITURE_TYPES.has(item.type)) {
    const ratio = openRatioFromPosition(state.position);
    if (ratio === null) return nothing;
    // 对开帘：左右两片各收向自己那一端，收起的宽度 = 半幅 × 比例
    const half = w / 2;
    const panelW = r7(half * (1 - ratio));
    const gaugeY = r7(y + d / 2 + Math.max(0.06, d * 0.25));
    return svg`
      ${panelW > 0
        ? svg`
          <rect class="fp-cloth-panel" x=${r7(x - half)} y=${r7(y - d / 2)} width=${panelW} height=${d} rx=${r7(Math.min(w, d) * 0.08)}></rect>
          <rect class="fp-cloth-panel" x=${r7(x + half - panelW)} y=${r7(y - d / 2)} width=${panelW} height=${d} rx=${r7(Math.min(w, d) * 0.08)}></rect>
        `
        : nothing}
      <line class="fp-cloth-track" x1=${r7(x - half)} y1=${gaugeY} x2=${r7(x + half)} y2=${gaugeY}></line>
      <line class="fp-cloth-fill" x1=${r7(x - half)} y1=${gaugeY} x2=${r7(x - half + w * ratio)} y2=${gaugeY}></line>
    `;
  }
  if (state.on && state.available && SCREEN_GLOW_TYPES.has(item.type)) {
    // 屏幕亮：沿轮廓铺一层亮色，薄边留出外壳
    const padX = Math.min(w * 0.08, 0.06);
    const padY = Math.min(d * 0.18, 0.03);
    return svg`<rect class="fp-screen-glow" x=${r7(x - w / 2 + padX)} y=${r7(y - d / 2 + padY)} width=${r7(w - padX * 2)} height=${r7(d - padY * 2)} rx=${r7(Math.min(w, d) * 0.06)}></rect>`;
  }
  return nothing;
}

/**
 * 吊装标记：符号外留几倍发丝线宽的一圈虚线。
 * 圆形灯具加虚线圆；细长灯具（灯带、轨道、线型灯）加虚线圆，圆会从整条灯带中间穿过去，改成贴着外形的虚线圆角框。
 */
function mountMark(x: number, y: number, w: number, d: number, hair: number): Renderable {
  const pad = Math.max(hair * 4, 0.04);
  const long = Math.max(w, d);
  const short = Math.min(w, d);
  if (long > short * 1.6) {
    return svg`<rect
      class="fp-mount-ring"
      x=${r7(x - w / 2 - pad)}
      y=${r7(y - d / 2 - pad)}
      width=${r7(w + pad * 2)}
      height=${r7(d + pad * 2)}
      rx=${r7(short / 2 + pad)}
    ></rect>`;
  }
  // 灯具符号的圆最小画到 16cm（见 plan-symbols-light.ts lightPen），标记圈要把它整个围住
  const r = r7(Math.max(clamp(short / 2, 0.16, 0.26), long / 2) + pad);
  return svg`<circle class="fp-mount-ring" cx=${x} cy=${y} r=${r}></circle>`;
}

/**
 * 渲染一件家具/灯具。
 *
 * state 是这件的实时状态（绑定实体或未绑定时的本地状态，折成同一形状）：
 * 灯具 on 时点亮光晕，帘轨 / 屏幕按 renderFixtureLiveState 加料。
 * clickable 决定是否给点击反馈：绑了实体、或是有快捷操作的未绑定物件才可点，纯装饰件不该让用户点了没反应。
 * label 是无障碍名称：读屏与鼠标悬停看到的是"客厅吸顶灯"而不是 entity_id。
 */
function renderFurniture(
  item: FloorplanFurnitureFixture,
  hair: number,
  state: PlanBoundState | null,
  clickable: boolean,
  label: string,
  hitPad: number,
  hitMin: number,
  onPick: (fixtureId: string, target: PickTarget) => void,
  selected: boolean
): Renderable {
  const [x, y] = item.at;
  // 没写尺寸的家具按品类默认尺寸画，和编辑器、3D 是同一个答案
  const [w, d] = fixtureFootprint(item);
  const lit = state?.on === true;
  // 材质分档：木器暖、布艺冷、其余中性。
  //
  // 2D 全是同一档灰时，整层图看起来像一张线稿；3D 里木器是暖棕、布艺是冷灰，
  // 两视图对不上会让用户觉得是两个东西。用 class 让 CSS 决定具体颜色，
  // 这样主题切换时两边的色调仍然一起走。
  //
  // 用户在各槽位（主体 / 软装 / 玻璃 / 点缀 / 叶冠 / 水面）设了颜色时，平面图跟着换色：
  // 每个槽位一个 class（主体是 has-style，其余是 has-<slot>）；没设颜色的槽位保持中性线稿。
  const style = furnitureStyleVars(item.style);
  const body = svg`<g
    transform="rotate(${item.rotation} ${x} ${y})"
    class="${lit ? "is-lit" : ""}${state?.on ? " is-on" : ""} fp-finish-${finishClassOf(item.type)}${style.classes}"
    style=${style.vars ?? nothing}
  >
    ${furnitureSymbol(item.type, x, y, w, d, hair, item.lightKind, isElevatedFixture(item))}
    ${renderFixtureLiveState(item, x, y, w, d, state)}
  </g>`;
  if (!clickable) return body;

  // 热区比图形大一圈：面板、传感器在图上只有十几厘米，按真实尺寸做热区根本点不中。
  // 小件用圆（各向同性的点击容差），最小 hitMin（换算成米的 28px）；
  // 大件（空调、窗帘轨道）沿用自己的外形——之前统一用"长边 × 0.9 + 0.3"的圆，
  // 一台 0.9m 宽的空调热区半径超过 1 米，把旁边的灯整个盖住，点灯打开的却是空调。
  const long = Math.max(w, d);
  const hit =
    long <= 0.6
      ? svg`<circle class="fp-fixture-hit" cx=${x} cy=${y} r=${r7(Math.max(long / 2, hitMin / 2) + hitPad)}></circle>`
      : svg`<rect
          class="fp-fixture-hit"
          x=${r7(x - w / 2 - hitPad)}
          y=${r7(y - d / 2 - hitPad)}
          width=${r7(w + hitPad * 2)}
          height=${r7(d + hitPad * 2)}
          rx=${r7(hitPad)}
          transform="rotate(${item.rotation} ${x} ${y})"
        ></rect>`;
  // 被选中的设备（设备浮层正指着它）加一圈选中环；data-fixture-id 让宿主能在切视图后找回它
  return svg`<g class="fp-fixture${clickable ? " is-clickable" : ""}${selected ? " is-selected" : ""}"
      data-fixture-id=${item.id}
      tabindex="0"
      role="button"
      aria-label=${label}
      @click=${(event: Event) => {
        event.stopPropagation();
        onPick(item.id, pointerTarget(event));
      }}
      @keydown=${(event: KeyboardEvent) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.stopPropagation();
          onPick(item.id, pointerTarget(event));
        }
      }}>
    ${body}
    ${hit}
  </g>`;
}

/**
 * 点击热区：透明多边形覆盖房间，负责整块可点与 hover 反馈。
 *
 * 没关联 HA 区域的房间也给热区：点了要告诉用户"这个房间还没关联区域、怎么关联"，
 * 比热区凭空消失、一半房间点得动一半点不动强（areaId 交给宿主判断）。
 */
function renderRoomHit(
  room: FloorplanRoomGeometry,
  onOpen: (room: FloorplanRoomGeometry, target: PickTarget) => void,
  selected: boolean
): Renderable {
  const points = room.polygon.map((point) => point.join(",")).join(" ");
  return svg`<polygon
    class="fp-hit${selected ? " is-selected" : ""}"
    points=${points}
    tabindex="0"
    role="button"
    aria-label=${room.name ?? ""}
    @click=${(event: Event) => onOpen(room, pointerTarget(event))}
    @keydown=${(event: KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onOpen(room, pointerTarget(event));
      }
    }}
  ></polygon>`;
}

/**
 * 这件家具算不算"该响应点击的设备"：灯具、带设备符号的智能设备、有本地快捷操作的电器 / 帘轨，或绑了实体的任意家具。
 *
 * 2D 热区与 3D 拾取共用这一条判断——否则平面里点不动的装饰柜，立体里却能点出提示。
 * 纯装饰家具（沙发、地毯、绿植）不响应：整张图到处都是手型光标反而找不到真正能点的。
 */
/**
 * 这件家具在平面图上该不该响应点击。
 *
 * 绑了实体、是灯具 / 智能设备、或自带快捷操作（帘轨 / 电器）的都能点；
 * 普通陈设也能点——点了就地告诉用户"这是装饰物件、去哪绑"，比点了没反应强。
 * 唯一例外是地毯 / 地垫这类平铺件：它们铺满整间房，拦截点击等于房间点不中，继续放行给房间。
 */
export function isInteractiveFixture(item: FloorplanFurnitureFixture, bound: boolean): boolean {
  if (furnitureCategory(item.type).finish === "rug" && !bound) return false;
  return (
    item.lightKind !== null ||
    bound ||
    deviceSymbol(item.type, 0, 0, 0, 0, 0) !== null ||
    fixtureQuickAction(item) !== "none" ||
    furnitureCategory(item.type).finish !== "rug"
  );
}

/**
 * 家具按"该不该被别的物件压住"分层。
 *
 * 地毯/地垫必须是地面装饰，最先画；其余家具按原顺序。
 * 之前按数组顺序画，地毯排在沙发后面就把沙发盖住了——
 * 用户看到的是"地毯浮在沙发上"。
 *
 * 不可点的家具一律 pointer-events:none：房间热区压在家具图层下面，
 * 沙发、餐桌如果不放行点击，点在它们上面就落不到房间热区，"点房间"会在一半面积上失灵。
 */
function renderFixtures(
  layer: FloorplanGeometryLayer,
  hair: number,
  boundStates: Map<string, PlanBoundState> | undefined,
  hitPad: number,
  hitMin: number,
  onPickFixture: ((fixtureId: string, target: PickTarget) => void) | undefined,
  selectedId: string | null
): Renderable {
  const draw = (item: FloorplanFurnitureFixture, floorLevel: boolean): Renderable => {
    const bound = boundStates?.get(item.id) ?? null;
    // 可点条件：是智能设备 / 灯具 / 有快捷操作的电器与帘轨（无论绑没绑），或绑了实体的家具。
    // 未绑定的点开后给本地快捷浮层（灯具开关亮度、电器开关、帘轨开合），而不是静默无反应——
    // 纯装饰家具（沙发/地毯）仍然不响应，避免整张图到处都是手型光标。
    const interactive = isInteractiveFixture(item, Boolean(bound));
    const clickable = interactive && typeof onPickFixture === "function";
    const label = item.name || bound?.name || item.entityId || "";
    const rendered = renderFurniture(
      item,
      hair,
      bound,
      clickable,
      label,
      hitPad,
      hitMin,
      onPickFixture ?? (() => undefined),
      item.id === selectedId
    );
    // 地垫类永远不接点击（它只是地面装饰），包一层 pointer-events:none
    return floorLevel || !clickable ? svg`<g pointer-events="none">${rendered}</g>` : rendered;
  };
  // 三层顺序：地毯 → 普通家具 → 灯具。
  //
  // 灯具必须画在最上层：吸顶灯常装在茶几/餐桌正上方，按数组顺序画时
  // 后出现的家具会盖住灯，用户看到"房间里有个盘子"却不知道那是什么。
  const isFloorDecor = (item: FloorplanFurnitureFixture): boolean => furnitureCategory(item.type).finish === "rug";
  const isLight = (item: FloorplanFurnitureFixture): boolean => item.lightKind !== null;
  return svg`
    ${layer.furniture.filter(isFloorDecor).map((item) => draw(item, true))}
    ${layer.furniture.filter((item) => !isFloorDecor(item) && !isLight(item)).map((item) => draw(item, false))}
    ${layer.furniture.filter((item) => !isFloorDecor(item) && isLight(item)).map((item) => draw(item, false))}
  `;
}

/**
 * 已绑定实体的门 / 窗的可点热区。
 *
 * 门扇、窗线只有一两像素粗，按真实图形根本点不中；这里沿洞口铺一条 18px 宽的
 * 透明粗线专门接事件。没绑实体的门窗不出热区——点了没反应比不可点更让人困惑。
 * 实体已经不存在时仍然可点：点开能看到"设备不可用"，比静默无反应诚实。
 */
function renderOpeningHits(
  layer: FloorplanGeometryLayer,
  doorStates: Map<string, PlanBoundState> | undefined,
  windowStates: Map<string, PlanBoundState> | undefined,
  unit: (px: number) => number,
  onPick: ((fixtureId: string, target: PickTarget) => void) | undefined
): Renderable {
  if (!onPick || (!doorStates?.size && !windowStates?.size)) return nothing;
  const hit = (
    opening: FloorplanWallFixture,
    states: Map<string, PlanBoundState> | undefined
  ): Renderable => {
    const state = states?.get(opening.id);
    if (!state) return nothing;
    const room = layer.rooms.find((candidate) => candidate.roomId === opening.roomId);
    if (!room || opening.edgeIndex === null || opening.offsetRatio === null) return nothing;
    const seg = edgeSegmentAt(room, opening.edgeIndex, opening.offsetRatio, opening.width);
    const label = opening.name || state.name || opening.entityId || "";
    return svg`<g
      class="fp-opening ${state.available ? "" : "is-missing"}"
      data-fixture-id=${opening.id}
      tabindex="0"
      role="button"
      aria-label=${label}
      @click=${(event: Event) => {
        event.stopPropagation();
        onPick(opening.id, pointerTarget(event));
      }}
      @keydown=${(event: KeyboardEvent) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.stopPropagation();
          onPick(opening.id, pointerTarget(event));
        }
      }}
    >
      <line class="fp-opening-halo" x1=${seg.x1} y1=${seg.y1} x2=${seg.x2} y2=${seg.y2}></line>
      <line
        class="fp-opening-hit"
        x1=${seg.x1} y1=${seg.y1} x2=${seg.x2} y2=${seg.y2}
        style=${`stroke-width:${unit(18)}px`}
      ></line>
    </g>`;
  };
  return svg`<g class="fp-openings">
    ${layer.doors.map((door) => hit(door, doorStates))}
    ${layer.windows.map((win) => hit(win, windowStates))}
  </g>`;
}

/**
 * 绑定实体的当前状态标记，画在家具 / 门窗旁边——"图上直接看到它现在是什么状态"。
 *
 * - 数值读数（"23.5°"、"45 %"、"40%"）→ 物件上方的小徽标；
 * - 开关型已打开（插座通电、门已上锁、有人在家）→ 实心强调色圆点，关闭时空心圆；
 * - 情景 → 带播放三角的圆点，示意"点了会执行"；
 * - 实体不存在 / 不可用 → 红色警示环，提醒"这个绑定已经失效"。
 *
 * 灯具不在此列：亮灭已由灯罩变暖（is-lit）表达，再叠一个点就重复了。
 */
/** 标记的包围盒（用户单位，x/y 是中心）：给避让用。 */
export type MarkBox = { x: number; y: number; w: number; h: number };

const BOX_EPS = 1e-6;

function boxesOverlap(a: MarkBox, b: MarkBox, gap: number): boolean {
  // 减一个极小量：刚好挪开"自身高度 + 间隙"时浮点会算成 2.6000000000000005 < 2.6，被当成还撞着
  return (
    Math.abs(a.x - b.x) * 2 < a.w + b.w + gap * 2 - BOX_EPS &&
    Math.abs(a.y - b.y) * 2 < a.h + b.h + gap * 2 - BOX_EPS
  );
}

/**
 * 读数胶囊的智能避让：和已放下的标记撞了就往上挪一格（自身高度 + 间隙），最多 4 次。
 * 只做纵向：横向挪会把读数挪到隔壁房间去，比重叠更误导。返回新的中心 y。
 */
export function declutterY(box: MarkBox, placed: MarkBox[], gap: number, maxTries = 4): number {
  let y = box.y;
  for (let i = 0; i < maxTries; i += 1) {
    const hit = placed.some((other) => boxesOverlap({ ...box, y }, other, gap));
    if (!hit) break;
    y -= box.h + gap;
  }
  return y;
}

/**
 * 2D 状态标记：失联「!」、情景 ▶、读数胶囊、开关圆点。
 * 值胶囊放正上方（要读），其余放右上角（扫一眼）；两枚读数挤在一处时靠 declutterY 错开。
 */
function renderBoundMarks(
  layer: FloorplanGeometryLayer,
  furnitureStates: Map<string, PlanBoundState> | undefined,
  doorStates: Map<string, PlanBoundState> | undefined,
  windowStates: Map<string, PlanBoundState> | undefined,
  unit: (px: number) => number,
  selectedId: string | null
): Renderable {
  if (!furnitureStates?.size && !doorStates?.size && !windowStates?.size) return nothing;
  const font = unit(10.5);
  const padX = unit(5);
  const boxH = font * 1.65;
  const marks: Renderable[] = [];
  const placed: MarkBox[] = [];

  // 被选中的标记（设备浮层正指着它）加 is-selected：CSS 给一圈强调色光晕，与 3D 徽标同一语义
  const sel = (selected: boolean): string => (selected ? " is-selected" : "");
  const place = (state: PlanBoundState | undefined, x: number, y: number, selected = false): void => {
    if (!state) return;
    if (!state.available) {
      const r = unit(6);
      marks.push(svg`<g class="fp-mark is-missing${sel(selected)}" transform=${`translate(${r7(x)} ${r7(y)})`}>
        <circle r=${r}></circle>
        <text y=${r7(r * 0.36)} style=${`font-size:${unit(9)}px`}>!</text>
      </g>`);
      placed.push({ x, y, w: r * 2, h: r * 2 });
      return;
    }
    if (state.domain === "light") return;
    if (state.isScene) {
      const r = unit(5.5);
      marks.push(svg`<g class="fp-mark is-scene${sel(selected)}" transform=${`translate(${r7(x)} ${r7(y)})`}>
        <circle r=${r}></circle>
        <path d=${`M ${r7(-unit(1.4))} ${r7(-unit(2))} L ${r7(unit(2.2))} 0 L ${r7(-unit(1.4))} ${r7(unit(2))} Z`}></path>
      </g>`);
      placed.push({ x, y, w: r * 2, h: r * 2 });
      return;
    }
    if (state.valueText) {
      const w = r7(state.valueText.length * font * 0.62 + padX * 2);
      const top = declutterY({ x, y, w, h: boxH }, placed, unit(3));
      placed.push({ x, y: top, w, h: boxH });
      marks.push(svg`<g class="fp-mark is-value${sel(selected)}" transform=${`translate(${r7(x)} ${r7(top)})`}>
        <rect x=${r7(-w / 2)} y=${r7(-boxH / 2)} width=${w} height=${r7(boxH)} rx=${r7(boxH / 2)}></rect>
        <text y=${r7(font * 0.36)} style=${`font-size:${font}px`}>${state.valueText}</text>
      </g>`);
      return;
    }
    const r = unit(3.5);
    marks.push(svg`<circle class="fp-mark ${state.on ? "is-on" : "is-off"}${sel(selected)}" cx=${r7(x)} cy=${r7(y)} r=${r}></circle>`);
    placed.push({ x, y, w: r * 2, h: r * 2 });
  };

  for (const item of layer.furniture) {
    const state = furnitureStates?.get(item.id);
    if (!state) continue;
    const [x, y] = item.at;
    const [w, d] = fixtureFootprint(item);
    // 有读数的放正上方（要读），其余放右上角（扫一眼）
    const selected = item.id === selectedId;
    if (state.available && state.domain !== "light" && !state.isScene && state.valueText) {
      place(state, x, r7(y - d / 2 - unit(11)), selected);
    } else {
      place(state, r7(x + w / 2), r7(y - d / 2), selected);
    }
  }

  const opening = (
    list: FloorplanWallFixture[],
    states: Map<string, PlanBoundState> | undefined
  ): void => {
    for (const item of list) {
      const state = states?.get(item.id);
      if (!state) continue;
      const room = layer.rooms.find((candidate) => candidate.roomId === item.roomId);
      if (!room || item.edgeIndex === null || item.offsetRatio === null) continue;
      const seg = edgeSegmentAt(room, item.edgeIndex, item.offsetRatio, item.width);
      const dx = seg.x2 - seg.x1;
      const dy = seg.y2 - seg.y1;
      const len = Math.hypot(dx, dy) || 1;
      // 标记贴在洞口线段的中点、沿法线偏出去：不压门扇弧线和窗框
      place(
        state,
        r7((seg.x1 + seg.x2) / 2 + (-dy / len) * unit(10)),
        r7((seg.y1 + seg.y2) / 2 + (dx / len) * unit(10)),
        item.id === selectedId
      );
    }
  };
  opening(layer.doors, doorStates);
  opening(layer.windows, windowStates);

  return marks.length === 0 ? nothing : svg`<g class="fp-marks" pointer-events="none">${marks}</g>`;
}

export type Plan2dInput = {
  layer: FloorplanGeometryLayer;
  glowId: string;
  hass?: HomeAssistant;
  /** 画布渲染宽度（px），用于把屏幕像素字号换算成米制用户单位；0 表示未知 */
  renderWidthPx: number;
  /** 当前视口（米制 viewBox）；缺省 = 整层适配。缩放、平移只改它。 */
  view?: Plan2dView;
  /**
   * 适配视图的宽度（米）。放大时房名跟着适度变大（最多 1.6 倍），
   * 不然放大两倍后房间占满半屏、房名还是 17px，像地图软件没做层级字号。
   */
  fitWidthMeters?: number;
  stats: RoomStatsFn;
  /** 房间标签字号缩放（来自文档 labelScale，缺省 1） */
  labelScale?: number;
  /** 标签内容档位（来自文档 labelMode，缺省 full） */
  labelMode?: "full" | "name" | "hidden";
  /** 点房间：就地展开这个区域的设备清单（贴着点击处的浮层），而不是跳走 */
  onOpenRoom: (room: FloorplanRoomGeometry, target: PickTarget) => void;
  /** 家具 / 灯具 id → 绑定实体状态；没有绑定的不传 */
  furnitureStates?: Map<string, PlanBoundState>;
  doorStates?: Map<string, PlanBoundState>;
  windowStates?: Map<string, PlanBoundState>;
  /** 点击某件设备（家具 / 灯 / 门 / 窗的 id）；target 带落点与包围盒（键盘触发时落点为 null） */
  onPickFixture?: (fixtureId: string, target: PickTarget) => void;
  /** 当前被选中的设备 id（设备浮层正指着它）：2D 画选中环，与 3D 的选中标识是同一个 */
  selectedId?: string | null;
  /** 当前被选中的房间 id（房间清单浮层正指着它）：热区描一圈选中线 */
  selectedRoomId?: string | null;
};

/**
 * 渲染单层 2D 平面图（含 svg 根）。
 *
 * 绘制顺序即图层顺序：网格 → 地面 → 光晕 → 房间热区 → 家具 → 墙 → 门窗 → 门窗热区 → 标注 → 标签 → 状态标记。
 * 墙必须压在家具上方：家具贴墙摆放时视觉上应该被墙"挡住"一半，
 * 反过来会让房间看起来没有边界。
 *
 * 房间热区压在家具下面：设备比房间更具体，点一盏灯应该开这盏灯，
 * 而不是开它所在房间的清单；落在沙发、地面上的点击才归房间。
 */
export function renderFloorplan2d(input: Plan2dInput): Renderable {
  const {
    layer,
    glowId,
    hass,
    renderWidthPx,
    stats,
    labelScale,
    labelMode,
    onOpenRoom,
    furnitureStates,
    doorStates,
    windowStates,
    onPickFixture,
    selectedId,
    selectedRoomId
  } = input;
  const fit = computeLayerViewBox(layer);
  if (!fit) return nothing;
  const view: Plan2dView = input.view ?? { x: fit.minX, y: fit.minY, w: fit.width, h: fit.height };
  const scale = { viewBoxWidthMeters: view.w, renderWidthPx };
  const unit = (px: number) => pxToUserUnits(px, view.w, renderWidthPx);
  const hair = unit(1);
  // 线宽按"屏幕像素"标称，再折回米制用户单位；画布变宽时线宽保持恒定观感。
  // 洞口宽度必须挖穿墙体：早先按固定 5px 给，墙有 16px 厚时缺口根本穿不过去，
  // 观感是"墙上贴了一张白纸"而不是"墙被挖开一个洞"。
  // 换算与变量名和编辑器画布共用（plan-2d-common），两处观感才可能一致。
  const strokeVars = planStrokeVarsCss(planStrokeVars(unit, layerWallThickness(layer)));
  // 放大时房名适度变大：基准是适配视图下的 px 字号，最多放大 1.6 倍
  const zoom = (input.fitWidthMeters ?? view.w) / view.w;
  const effectiveLabelScale = (labelScale ?? 1) * Math.min(Math.max(zoom, 1), 1.6);
  return svg`<svg
    class="fp-svg"
    part="canvas"
    viewBox="${r7(view.x)} ${r7(view.y)} ${r7(view.w)} ${r7(view.h)}"
    preserveAspectRatio="xMidYMid meet"
    role="img"
    aria-label=${layer.haFloorName || layer.docFloorId}
    style=${strokeVars}
  >
    ${svg`<style>
      /* viewBox 是米制坐标，1 用户单位 = 1 米，画布越宽线就越粗。
         vector-effect: non-scaling-stroke 在本项目的 SVG 里实测不生效（计算样式恒为 none），
         所以这里改用换算：把"想要的屏幕像素"按当前渲染宽度折回用户单位，
         由 svg 根上的变量下发，样式表只引用变量。 */
      .fp-door-gap, .fp-window-gap { stroke-width: var(--fp-w-gap, 0.04); }
      .fp-door-leaf, .fp-door-arc { stroke-width: var(--fp-w-thin, 0.01); }
      .fp-door-arc { stroke-dasharray: var(--fp-dash, 0.04 0.03); }
      .fp-window { stroke-width: var(--fp-w-mid, 0.015); }
      .fp-door-gap.is-near, .fp-door-gap.is-far, .fp-window-gap.is-near, .fp-window-gap.is-far { stroke-width: var(--fp-w-gap-half, 0.02); }
      /* 落地窗加粗、高窗虚线：class 挂在窗那一组上，组里所有框线 / 扇线一起变 */
      .fp-window-g.is-floor .fp-window { stroke-width: calc(var(--fp-w-mid, 0.015) * 1.5); }
      .fp-window-g.is-high .fp-window { stroke-dasharray: var(--fp-dash, 0.04 0.03); }
      .fp-window-leaf { stroke-width: var(--fp-w-thin, 0.01); }
      .fp-window-arc { stroke-width: var(--fp-w-thin, 0.01); stroke-dasharray: var(--fp-dash, 0.04 0.03); }
      .fp-window-scale { stroke-width: var(--fp-w-hair, 0.008); }
      .fp-window-open { stroke-width: var(--fp-w-thin, 0.01); }
      .fp-cloth-panel { stroke-width: var(--fp-w-hair, 0.008); }
      .fp-cloth-track { stroke-width: var(--fp-w-hair, 0.008); }
      .fp-cloth-fill { stroke-width: var(--fp-w-mid, 0.015); }
      .fp-screen-glow { stroke-width: var(--fp-w-hair, 0.008); }
      .fp-mount-ring {
        stroke-width: var(--fp-w-hair, 0.008);
        stroke-dasharray: calc(var(--fp-w-thin, 0.01) * 4) calc(var(--fp-w-thin, 0.01) * 2.5);
      }
      .fp-furniture, .fp-furniture-dot { stroke-width: var(--fp-w-hair, 0.008); }
      .fp-furniture-line { stroke-width: var(--fp-w-hair, 0.008); }
      .fp-opening-halo { stroke-width: ${unit(8)}px; }
    </style>`}
    <defs>
      <!-- stop-color 必须走 style：作为 SVG 展示属性时 var() 不参与渲染，
            会退化成默认黑色，在半透明下就成了压在房间上的暗斑。 -->
      <!-- 房间整体的暖意铺到墙边（半径盖住整间房，外圈由房间轮廓裁掉），只负责把"亮着"说清楚；
            每盏灯自己的光斑用 -pool 渐变。以前这里 30% 起，整间房糊成一块棕色。 -->
      <radialGradient id=${glowId} cx="50%" cy="50%" r="50%">
        <stop offset="0%" style="stop-color:var(--fp-lit);stop-opacity:0.13"></stop>
        <stop offset="60%" style="stop-color:var(--fp-lit);stop-opacity:0.10"></stop>
        <stop offset="100%" style="stop-color:var(--fp-lit);stop-opacity:0.06"></stop>
      </radialGradient>
      <!-- 单盏灯的光斑：灯下最亮，到 1.6 米处淡出到没有 -->
      <radialGradient id=${`${glowId}-pool`} cx="50%" cy="50%" r="50%">
        <stop offset="0%" style="stop-color:var(--fp-lit);stop-opacity:0.36"></stop>
        <stop offset="55%" style="stop-color:var(--fp-lit);stop-opacity:0.14"></stop>
        <stop offset="100%" style="stop-color:var(--fp-lit);stop-opacity:0"></stop>
      </radialGradient>
      ${layer.rooms.map((room) => {
        // 地面材质的图案定义（木纹 / 方格 / 点阵）；墨色与线宽和这张图的其它细线一致
        const palette = floorPalette(room);
        return palette ? floorPatternDefs(glowId, room, palette.pattern, palette.stroke, hair) : nothing;
      })}
      ${layer.rooms.map(
        (room) =>
          svg`<clipPath id=${roomClipId(glowId, room.roomId)}><polygon points=${room.polygon
            .map((point) => point.join(","))
            .join(" ")}></polygon></clipPath>`
      )}
    </defs>
    ${renderGrid(layer, unit)}
    <g pointer-events="none">
      ${layer.rooms.map((room) => renderRoomBody(room, stats, glowId))}
      <!-- 房间地面上再压一层同样的网格：地面是不透明填充，会把底层网格whole盖掉，
           只留下房间外面那一圈，平面图就失去了"图纸"的连续感。 -->
      <g class="fp-grid-on-floor" pointer-events="none">${renderGrid(layer, unit)}</g>
      ${layer.rooms.map((room) => renderRoomGlow(layer, room, glowId, roomClipId(glowId, room.roomId), stats, furnitureStates))}
    </g>
    ${layer.rooms.map((room) => renderRoomHit(room, onOpenRoom, room.roomId === (selectedRoomId ?? null)))}
    ${renderFixtures(layer, hair, furnitureStates, unit(6), unit(28), onPickFixture, selectedId ?? null)}
    <g pointer-events="none">
      ${renderWalls(layer)}
      ${layer.doors.map((door) => renderDoor(layer, door, doorStates?.get(door.id)))}
      ${layer.windows.map((win) => renderWindow(layer, win, windowStates?.get(win.id)))}
    </g>
    ${renderOpeningHits(layer, doorStates, windowStates, unit, onPickFixture)}
    ${renderDimensions(layer, unit, { value: 11, scale })}
    ${layer.rooms.map((room) => renderRoomLabel(room, hass, stats, scale, effectiveLabelScale, labelMode))}
    ${renderBoundMarks(layer, furnitureStates, doorStates, windowStates, unit, selectedId ?? null)}
  </svg>`;
}
