// 户型图 2D 平面渲染：网格、地面、家具、墙体、门窗、标注、点击热区。
//
// 全部走 Lit 的 svg 模板——html 模板的嵌套表达式会脱离 <svg> 上下文，
// 元素落到 XHTML 命名空间后浏览器不渲染；points 也只能 attribute 绑定。
//
// 一条贯穿全文件的约定：所有线宽与字号都以「屏幕像素」标称，
// 再由 pxToUserUnits 折回米制用户单位。viewBox 是米制坐标，
// 画布越宽 1 米对应的像素越多，直接按米写死会让窄栏里刚好的线铺满后变粗一倍。
import { nothing, svg } from "lit";

import { localize, type TranslationKey } from "../../../shared/i18n/index";
import {
  WALL_THICKNESS_M,
  computeLayerViewBox,
  doorSwingPath,
  edgeSegmentAt,
  formatArea,
  formatMeters,
  gridLines,
  gridStep,
  layerExtent,
  r7,
  roomArea,
  wallRect
} from "../../../domain/floorplan/geometry";
import { furnitureCategory } from "../../../domain/floorplan/catalog";
import { familySymbol } from "./plan-2d-symbols";
import {
  FloorplanFurnitureFixture,
  FloorplanGeometryLayer,
  FloorplanPoint,
  FloorplanRoomGeometry,
  FloorplanWallFixture,
  FloorplanWindowFixture
} from "../../../domain/floorplan/types";
import type { HomeAssistant } from "../../../types";

import type { Renderable, RoomStatsFn } from "./types";

/** 房间短边（米），标签排版用。 */
function roomShortSide(room: FloorplanRoomGeometry): number {
  const w = room.bounds.maxX - room.bounds.minX;
  const h = room.bounds.maxY - room.bounds.minY;
  return Math.min(w, h);
}

/** 房间中心（米）。 */
function roomCenter(room: FloorplanRoomGeometry): [number, number] {
  return [r7((room.bounds.minX + room.bounds.maxX) / 2), r7((room.bounds.minY + room.bounds.maxY) / 2)];
}

/**
 * 把「想要的屏幕像素字号」换算成 viewBox 用户单位。
 *
 * 为什么需要：viewBox 是米制坐标，画布越宽，1 米对应的像素越多。
 * 早先按米定字号（如 0.3 米）在 498px 窄栏里恰好合适，铺满到 1184px 后
 * 同一个 0.3 放大到 46px，房间名比墙还粗。屏幕像素才是真正的可读性单位。
 */
export function pxToUserUnits(px: number, viewBoxWidthMeters: number, renderWidthPx: number): number {
  if (!(viewBoxWidthMeters > 0) || !(renderWidthPx > 0)) return px;
  return r7((px * viewBoxWidthMeters) / renderWidthPx);
}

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

function renderRoomBody(room: FloorplanRoomGeometry, stats: RoomStatsFn): Renderable {
  const lit = stats(room.areaId).on > 0;
  const points = room.polygon.map((point) => point.join(",")).join(" ");
  // 户外区域单独一个 class：填充偏冷的石材色 + 虚线轮廓，一眼看出不是室内房间
  return svg`<polygon class="fp-room ${lit ? "lit" : ""} ${room.outdoor ? "outdoor" : ""}" points=${points}></polygon>`;
}

/** 亮灯房间中心的一团柔光：半径按房间短边收敛，不做成满屋渐变。 */
function renderRoomGlow(room: FloorplanRoomGeometry, glowId: string, stats: RoomStatsFn): Renderable {
  if (stats(room.areaId).on <= 0) return nothing;
  const [cx, cy] = roomCenter(room);
  // 半径收到短边 30%：0.42 时光晕能铺满大半个房间，
  // 看起来不像"灯在发光"而像"房间地面被染黄了"。
  const radius = r7(roomShortSide(room) * 0.3);
  return svg`<circle class="fp-room-glow lit" cx=${cx} cy=${cy} r=${radius} fill="url(#${glowId})"></circle>`;
}

/**
 * 房间标签：名称 + 面积 + 灯数，三行排版。
 *
 * 参考建筑平面图的标注习惯——房名最大最沉，面积次之且偏灰，
 * 灯数作为运行态信息放最后、用暖色。原来只有「房名 + 灯数」两行，
 * 缺了面积这一层，读者无法判断房间大小，图就没有信息密度。
 */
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
  const namePx = Math.min(Math.max(shortSide * 13, 12), 17) * labelScale;
  const metaPx = Math.min(Math.max(shortSide * 9.5, 9.5), 12) * labelScale;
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
  if (labelMode === "name") {
    return svg`<g pointer-events="none">
      <text class="fp-room-name" x=${cx} y=${r7(cy + labelShift + size * 0.34)} style=${`font-size:${size}px`}>${name}</text>
    </g>`;
  }
  return svg`<g pointer-events="none">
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
/** 端点顺序无关的边 key：同一堵墙从哪头数都是同一堵。 */
function edgeKey(a: FloorplanPoint, b: FloorplanPoint): string {
  const round = (v: number): number => Math.round(v * 1000) / 1000;
  const left = `${round(a[0])},${round(a[1])}`;
  const right = `${round(b[0])},${round(b[1])}`;
  return left < right ? `${left}|${right}` : `${right}|${left}`;
}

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
  for (const room of layer.rooms) {
    const poly = room.polygon;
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
      const rect = wallRect(a, b, WALL_THICKNESS_M);
      if (!rect) continue;
      rects.push(
        svg`<rect
          class="fp-wall"
          x=${rect.x} y=${rect.y} width=${rect.width} height=${rect.height}
          transform=${`rotate(${rect.rotation} ${r7((a[0] + b[0]) / 2)} ${r7((a[1] + b[1]) / 2)})`}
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

function renderDoor(layer: FloorplanGeometryLayer, door: FloorplanWallFixture): Renderable {
  const room = layer.rooms.find((candidate) => candidate.roomId === door.roomId);
  if (!room || door.edgeIndex === null || door.offsetRatio === null) return nothing;
  const seg = edgeSegmentAt(room, door.edgeIndex, door.offsetRatio, door.width);
  const swing = doorSwingPath(room, door);
  return svg`
    <line class="fp-door-gap" x1=${seg.x1} y1=${seg.y1} x2=${seg.x2} y2=${seg.y2}></line>
    ${swing
      ? svg`<line class="fp-door-leaf" x1=${swing.leaf[0]} y1=${swing.leaf[1]} x2=${swing.leaf[2]} y2=${swing.leaf[3]}></line>
          <path class="fp-door-arc" d=${swing.arc}></path>`
      : nothing}
  `;
}

/** 窗：洞口两侧各画一条细线，形成双线窗框观感。 */
function renderWindow(layer: FloorplanGeometryLayer, win: FloorplanWindowFixture): Renderable {
  const room = layer.rooms.find((candidate) => candidate.roomId === win.roomId);
  if (!room || win.edgeIndex === null || win.offsetRatio === null) return nothing;
  const seg = edgeSegmentAt(room, win.edgeIndex, win.offsetRatio, win.width);
  const dx = seg.x2 - seg.x1;
  const dy = seg.y2 - seg.y1;
  const len = Math.hypot(dx, dy) || 1;
  const half = WALL_THICKNESS_M / 2;
  const nx = r7((-dy / len) * half);
  const ny = r7((dx / len) * half);
  // 窗洞用地面色抹掉墙体，再压两条与墙同色系的细线，观感是"墙被挖开装了玻璃"。
  return svg`
    <line class="fp-window-gap" x1=${seg.x1} y1=${seg.y1} x2=${seg.x2} y2=${seg.y2}></line>
    <line class="fp-window" x1=${r7(seg.x1 + nx)} y1=${r7(seg.y1 + ny)} x2=${r7(seg.x2 + nx)} y2=${r7(seg.y2 + ny)}></line>
    <line class="fp-window" x1=${r7(seg.x1 - nx)} y1=${r7(seg.y1 - ny)} x2=${r7(seg.x2 - nx)} y2=${r7(seg.y2 - ny)}></line>
  `;
}

/** 家具符号：同一件家具体要能一眼认出是什么，否则平面上就是一排灰色方板。 */
/**
 * 2D 填充分档：与 3D 一样以目录 finish 为准（布艺冷灰 / 深木 / 家电冷白 / 地毯 / 绿植），
 * 目录没标的按"绿植组=叶、结构组=中性、其余=木器"兜底，保证每个 key 都有一档。
 */
function finishClassOf(type: string): string {
  // 目录里每一项都标了 finish；未知品类按木器处理
  return furnitureCategory(type).finish ?? "wood";
}
const PLANT_KINDS = new Set(["tree", "small-plant", "bonsai", "succulent", "hanging-plant", "planter", "outdoor-tree", "shrub", "palm"]);
const ROUND_TABLE_KINDS = new Set(["round-table", "bar-table", "stool", "bar-stool", "ottoman", "pet-bed", "pet-bowl", "trash-bin", "laundry-basket", "beanbag", "kettlebell"]);
const LINE_KINDS = new Set(["railing", "fence", "pet-gate", "pull-up-bar", "towel-warmer", "towel-rack", "radiator", "hedge"]);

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

export function furnitureSymbol(type: string, x: number, y: number, w: number, d: number, hair: number): Renderable {
  // 智能设备先走专用符号；不是设备再按家具画
  const device = deviceSymbol(type, x, y, w, d, hair);
  if (device) return device;
  const left = r7(x - w / 2);
  const top = r7(y - d / 2);
  const line = `stroke-width:${hair}px`;
  switch (type) {
    case "bed": {
      // 床：床体 + 枕头分隔线 + 被角折线
      const pillowH = r7(d * 0.18);
      return svg`<rect class="fp-furniture" x=${left} y=${top} width=${r7(w)} height=${r7(d)}></rect>
        <line class="fp-furniture-line" style=${line} x1=${r7(left + w * 0.06)} y1=${r7(top + pillowH)} x2=${r7(left + w * 0.94)} y2=${r7(top + pillowH)}></line>
        <line class="fp-furniture-line" style=${line} x1=${r7(left + w * 0.5)} y1=${top} x2=${r7(left + w * 0.5)} y2=${r7(top + pillowH)}></line>`;
    }
    case "sofa": {
      // 沙发：靠背一条 + 两端扶手 + 座垫分块
      const back = r7(d * 0.22);
      const arm = r7(w * 0.1);
      return svg`<rect class="fp-furniture" x=${left} y=${top} width=${r7(w)} height=${r7(d)}></rect>
        <line class="fp-furniture-line" style=${line} x1=${r7(left + arm)} y1=${r7(top + back)} x2=${r7(left + w - arm)} y2=${r7(top + back)}></line>
        <line class="fp-furniture-line" style=${line} x1=${r7(left + arm)} y1=${top} x2=${r7(left + arm)} y2=${r7(top + d)}></line>
        <line class="fp-furniture-line" style=${line} x1=${r7(left + w - arm)} y1=${top} x2=${r7(left + w - arm)} y2=${r7(top + d)}></line>
        <line class="fp-furniture-line" style=${line} x1=${r7(x)} y1=${r7(top + back)} x2=${r7(x)} y2=${r7(top + d)}></line>`;
    }
    case "cabinet": {
      // 柜：柜体 + 三等分格线
      return svg`<rect class="fp-furniture" x=${left} y=${top} width=${r7(w)} height=${r7(d)}></rect>
        <line class="fp-furniture-line" style=${line} x1=${r7(left + w / 3)} y1=${top} x2=${r7(left + w / 3)} y2=${r7(top + d)}></line>
        <line class="fp-furniture-line" style=${line} x1=${r7(left + (w * 2) / 3)} y1=${top} x2=${r7(left + (w * 2) / 3)} y2=${r7(top + d)}></line>`;
    }
    case "ceiling":
    case "downlight":
    case "spotlight":
    case "pendant":
    case "table-lamp":
    case "floor-lamp":
    case "wall-lamp":
    case "ambient": {
      // 灯具：同心圆 + 十字光芒线。2D 平面图上灯具是"从上看"，所以画圆不看形状，
      // 十字线是让它在满地图家具里一眼可辨的符号。
      // 半径下限 0.16m：筒灯实际只有 7.5cm 半径，按真实尺寸画在整层图里
      // 就是一个点，既看不见也点不中。
      // 十字光芒收到 1.35r：原来 1.7r 加粗线，一盏吸顶灯能盖住半个房间名。
      const r = r7(Math.min(Math.max(Math.min(w, d) / 2, 0.16), 0.26));
      const ray = r7(r * 1.35);
      return svg`<circle class="fp-light-fixture" cx=${x} cy=${y} r=${r}></circle>
        <circle class="fp-light-fixture-core" cx=${x} cy=${y} r=${r7(r * 0.36)}></circle>
        <line class="fp-light-ray" style=${line} x1=${r7(x - ray)} y1=${y} x2=${r7(x + ray)} y2=${y}></line>
        <line class="fp-light-ray" style=${line} x1=${x} y1=${r7(y - ray)} x2=${x} y2=${r7(y + ray)}></line>`;
    }
    case "light-strip": {
      // 灯带：细长条 + 虚线中缝
      const stripH = r7(Math.max(d, w * 0.1));
      return svg`<rect class="fp-light-fixture" x=${left} y=${r7(y - stripH / 2)} width=${r7(w)} height=${stripH} rx=${r7(stripH / 2)}></rect>`;
    }
    case "rug": {
      // 地毯：极淡填充 + 虚线边。画成实心块会和桌子连成一片，
      // 让房间看起来像塞了个大方块——地毯本质是"地上的一块区域"，不是家具。
      return svg`<rect class="fp-rug" x=${left} y=${top} width=${r7(w)} height=${r7(d)} rx=${r7(Math.min(w, d) * 0.08)}></rect>`;
    }
    case "plant": {
      // 绿植：圆盆 + 内圈
      const r = r7(Math.min(w, d) / 2);
      return svg`<circle class="fp-furniture" cx=${x} cy=${y} r=${r}></circle>
        <circle class="fp-furniture-line" style=${line} cx=${x} cy=${y} r=${r7(r * 0.5)}></circle>`;
    }
    case "stairs": {
      // 楼梯：一排踏步线 + 中间一条方向箭头线
      const steps = Math.max(4, Math.round(w / 0.26));
      const cells: Renderable[] = [];
      for (let i = 1; i < steps; i++) {
        const sx = r7(left + (w / steps) * i);
        cells.push(svg`<line class="fp-furniture-line" style=${line} x1=${sx} y1=${top} x2=${sx} y2=${r7(top + d)}></line>`);
      }
      return svg`<rect class="fp-furniture" x=${left} y=${top} width=${r7(w)} height=${r7(d)}></rect>
        ${cells}
        <line class="fp-furniture-line" style=${`stroke-width:${hair * 1.6}px`} x1=${r7(left + w * 0.08)} y1=${y} x2=${r7(left + w * 0.88)} y2=${y}></line>
        <path class="fp-furniture-line" style=${`stroke-width:${hair * 1.6}px`} d="M ${r7(left + w * 0.78)} ${r7(y - d * 0.12)} L ${r7(left + w * 0.88)} ${y} L ${r7(left + w * 0.78)} ${r7(y + d * 0.12)}"></path>`;
    }
    case "spiral-stairs": {
      const r = r7(Math.min(w, d) / 2);
      return svg`<circle class="fp-furniture" cx=${x} cy=${y} r=${r}></circle>
        <path class="fp-furniture-line" style=${line} d="M ${x} ${r7(y - r)} A ${r7(r * 0.5)} ${r7(r * 0.5)} 0 0 1 ${r7(x + r * 0.5)} ${y} A ${r7(r * 0.25)} ${r7(r * 0.25)} 0 0 0 ${x} ${r7(y + r * 0.25)}"></path>
        <circle class="fp-furniture-dot" cx=${x} cy=${y} r="0.06"></circle>`;
    }
    case "car":
    case "motorbike":
    case "scooter": {
      // 车辆：圆角矩形车身 + 前后风挡两条粗线
      const long = Math.max(w, d);
      const narrow = Math.min(w, d);
      const along = d >= w;
      const bw = along ? narrow : long;
      const bh = along ? long : narrow;
      const bx = r7(x - bw / 2);
      const by = r7(y - bh / 2);
      const cells: Renderable[] = [];
      for (const f of [0.3, 0.7]) {
        if (along) cells.push(svg`<line class="fp-furniture-line" style=${`stroke-width:${hair * 2}px`} x1=${r7(bx + bw * 0.15)} y1=${r7(by + bh * f)} x2=${r7(bx + bw * 0.85)} y2=${r7(by + bh * f)}></line>`);
        else cells.push(svg`<line class="fp-furniture-line" style=${`stroke-width:${hair * 2}px`} x1=${r7(bx + bw * f)} y1=${r7(by + bh * 0.15)} x2=${r7(bx + bw * f)} y2=${r7(by + bh * 0.85)}></line>`);
      }
      if (type !== "car") {
        return svg`<rect class="fp-furniture" x=${bx} y=${by} width=${r7(bw)} height=${r7(bh)} rx=${r7(narrow / 2)}></rect>${cells}`;
      }
      return svg`<rect class="fp-furniture" x=${bx} y=${by} width=${r7(bw)} height=${r7(bh)} rx=${r7(narrow * 0.22)}></rect>
        <rect class="fp-furniture-line" style=${line} x=${r7(bx + bw * 0.12)} y=${r7(by + bh * 0.3)} width=${r7(bw * 0.76)} height=${r7(bh * 0.4)} rx=${r7(narrow * 0.12)}></rect>${cells}`;
    }
    case "pool":
    case "hot-tub":
    case "aquarium": {
      if (type === "hot-tub") return svg`<circle class="fp-furniture fp-water" cx=${x} cy=${y} r=${r7(Math.min(w, d) / 2)}></circle>
        <circle class="fp-furniture-line" style=${line} cx=${x} cy=${y} r=${r7(Math.min(w, d) * 0.38)}></circle>`;
      return svg`<rect class="fp-furniture fp-water" x=${left} y=${top} width=${r7(w)} height=${r7(d)} rx=${r7(Math.min(w, d) * 0.12)}></rect>
        <rect class="fp-furniture-line" style=${line} x=${r7(left + w * 0.08)} y=${r7(top + d * 0.08)} width=${r7(w * 0.84)} height=${r7(d * 0.84)} rx=${r7(Math.min(w, d) * 0.1)}></rect>`;
    }
    case "solar-panel": {
      const cols = Math.max(3, Math.round(w / 0.5));
      const rows = Math.max(2, Math.round(d / 0.5));
      const cells: Renderable[] = [];
      for (let i = 1; i < cols; i++) cells.push(svg`<line class="fp-furniture-line" style=${line} x1=${r7(left + (w / cols) * i)} y1=${top} x2=${r7(left + (w / cols) * i)} y2=${r7(top + d)}></line>`);
      for (let i = 1; i < rows; i++) cells.push(svg`<line class="fp-furniture-line" style=${line} x1=${left} y1=${r7(top + (d / rows) * i)} x2=${r7(left + w)} y2=${r7(top + (d / rows) * i)}></line>`);
      return svg`<rect class="fp-furniture" x=${left} y=${top} width=${r7(w)} height=${r7(d)}></rect>${cells}`;
    }
    case "column": {
      const r = r7(Math.min(w, d) / 2);
      return svg`<rect class="fp-furniture" x=${left} y=${top} width=${r7(w)} height=${r7(d)}></rect>
        <circle class="fp-furniture-line" style=${line} cx=${x} cy=${y} r=${r7(r * 0.55)}></circle>`;
    }
    case "wall-shelf":
    case "blind":
    case "shutter":
    case "curtain":
    case "awning":
    case "tapestry":
    case "projector-screen": {
      // 帘幕/薄板类：细长条 + 中缝虚线
      const t = r7(Math.max(d, 0.06));
      return svg`<rect class="fp-furniture" x=${r7(x - w / 2)} y=${r7(y - t / 2)} width=${r7(w)} height=${t}></rect>
        <line class="fp-furniture-line" style=${`stroke-width:${hair}px;stroke-dasharray:${r7(0.08)} ${r7(0.05)}`} x1=${r7(left + 0.04)} y1=${y} x2=${r7(left + w - 0.04)} y2=${y}></line>`;
    }
    default: {
      // 先查家族符号（桌子内缩台面、储物对角叉、洗衣机舱门……），没有再走通用兜底
      const family = familySymbol(type, x, y, w, d, hair);
      if (family) return family;
      if (PLANT_KINDS.has(type)) {
        // 树/灌木：冠是几团圆，盆是中心小圆
        const r = r7(Math.min(w, d) / 2);
        const cells: Renderable[] = [];
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          cells.push(svg`<circle class="fp-furniture-line" style=${line} cx=${r7(x + Math.cos(a) * r * 0.45)} cy=${r7(y + Math.sin(a) * r * 0.45)} r=${r7(r * 0.45)}></circle>`);
        }
        return svg`<circle class="fp-furniture" cx=${x} cy=${y} r=${r}></circle>${cells}<circle class="fp-furniture-dot" cx=${x} cy=${y} r="0.08"></circle>`;
      }
      if (LINE_KINDS.has(type)) {
        // 栏杆/围栏/暖气片这类"一排竖条"：细长底 + 等距竖线
        const along = d >= w;
        const long = along ? d : w;
        const narrow = along ? w : d;
        const t = r7(Math.max(narrow, 0.08));
        const n = Math.max(4, Math.round(long / 0.12));
        const cells: Renderable[] = [];
        for (let i = 1; i < n; i++) {
          const f = -long / 2 + (long / n) * i;
          if (along) cells.push(svg`<line class="fp-furniture-line" style=${line} x1=${x} y1=${r7(y + f)} x2=${x} y2=${r7(y + f + (along ? 0.001 : 0))}></line>`);
          else cells.push(svg`<line class="fp-furniture-line" style=${line} x1=${r7(x + f)} y1=${y} x2=${r7(x + f)} y2=${y}></line>`);
        }
        // 竖线要横跨窄边：用单独的 rect 组合更稳
        const ticks: Renderable[] = [];
        for (let i = 1; i < n; i++) {
          const f = -long / 2 + (long / n) * i;
          if (along) ticks.push(svg`<line class="fp-furniture-line" style=${line} x1=${r7(x - narrow / 2)} y1=${r7(y + f)} x2=${r7(x + narrow / 2)} y2=${r7(y + f)}></line>`);
          else ticks.push(svg`<line class="fp-furniture-line" style=${line} x1=${r7(x + f)} y1=${r7(y - narrow / 2)} x2=${r7(x + f)} y2=${r7(y + narrow / 2)}></line>`);
        }
        void cells;
        if (along) return svg`<rect class="fp-furniture" x=${r7(x - narrow / 2)} y=${r7(y - long / 2)} width=${r7(narrow)} height=${r7(long)}></rect>${ticks}`;
        return svg`<rect class="fp-furniture" x=${r7(x - long / 2)} y=${r7(y - narrow / 2)} width=${r7(long)} height=${r7(narrow)}></rect>${ticks}`;
      }
      if (ROUND_TABLE_KINDS.has(type)) {
        // 圆桌/圆凳/圆筐：圆 + 内圈
        const r = r7(Math.min(w, d) / 2);
        return svg`<circle class="fp-furniture" cx=${x} cy=${y} r=${r}></circle>
          <circle class="fp-furniture-line" style=${line} cx=${x} cy=${y} r=${r7(r * 0.7)}></circle>`;
      }
      if (type === "bed-double" || type === "kids-bed" || type === "folding-bed" || type === "day-bed" || type === "tatami-bed" || type === "mattress") {
        const pillowH = r7(d * 0.18);
        return svg`<rect class="fp-furniture" x=${left} y=${top} width=${r7(w)} height=${r7(d)}></rect>
          <line class="fp-furniture-line" style=${line} x1=${r7(left + w * 0.06)} y1=${r7(top + pillowH)} x2=${r7(left + w * 0.94)} y2=${r7(top + pillowH)}></line>`;
      }
      if (type.endsWith("cabinet") || type.endsWith("shelf") || type === "wardrobe-sliding" || type === "locker" || type === "kitchen-tall" || type === "sideboard") {
        return svg`<rect class="fp-furniture" x=${left} y=${top} width=${r7(w)} height=${r7(d)}></rect>
          <line class="fp-furniture-line" style=${line} x1=${r7(left + w / 3)} y1=${top} x2=${r7(left + w / 3)} y2=${r7(top + d)}></line>
          <line class="fp-furniture-line" style=${line} x1=${r7(left + (w * 2) / 3)} y1=${top} x2=${r7(left + (w * 2) / 3)} y2=${r7(top + d)}></line>`;
      }
      if (type.endsWith("table") || type.endsWith("desk") || type === "workbench") {
        return svg`<rect class="fp-furniture" x=${left} y=${top} width=${r7(w)} height=${r7(d)} rx=${r7(Math.min(w, d) * 0.12)}></rect>`;
      }
      if (type.endsWith("chair") || type === "high-chair") {
        const back = r7(d * 0.22);
        return svg`<rect class="fp-furniture" x=${left} y=${top} width=${r7(w)} height=${r7(d)}></rect>
          <line class="fp-furniture-line" style=${line} x1=${r7(left + w * 0.08)} y1=${r7(top + back)} x2=${r7(left + w * 0.92)} y2=${r7(top + back)}></line>`;
      }
      return svg`<rect class="fp-furniture" x=${left} y=${top} width=${r7(w)} height=${r7(d)}></rect>`;
    }
  }
}

/**
 * 渲染一件家具/灯具。
 *
 * lit 决定灯具是否点亮、clickable 决定是否给点击反馈：
 * 绑了实体才可点，纯装饰件不该让用户点了没反应。
 */
function renderFurniture(
  item: FloorplanFurnitureFixture,
  hair: number,
  lit: boolean,
  clickable: boolean,
  onPick: (fixtureId: string) => void
): Renderable {
  const [x, y] = item.at;
  const size = item.size;
  if (!size) {
    return svg`<circle class="fp-furniture-dot" cx=${x} cy=${y} r="0.1"></circle>`;
  }
  const [w, d] = size;
  // 材质分档：木器暖、布艺冷、其余中性。
  //
  // 2D 全是同一档灰时，整层图看起来像一张线稿；3D 里木器是暖棕、布艺是冷灰，
  // 两视图对不上会让用户觉得是两个东西。用 class 让 CSS 决定具体颜色，
  // 这样主题切换时两边的色调仍然一起走。
  const body = svg`<g transform="rotate(${item.rotation} ${x} ${y})" class="${lit ? "is-lit" : ""} fp-finish-${finishClassOf(item.type)}">
    ${furnitureSymbol(item.type, x, y, w, d, hair)}
  </g>`;
  if (!clickable) return body;

  // 热区比图形略大一圈：灯具在图上只有十几厘米，按真实尺寸做热区根本点不中
  const hit = r7(Math.max(w, d) * 0.9 + 0.3);
  return svg`<g class="fp-fixture ${clickable ? "is-clickable" : ""}"
      tabindex="0"
      role="button"
      aria-label=${item.entityId ?? ""}
      @click=${(event: Event) => {
        event.stopPropagation();
        onPick(item.id);
      }}
      @keydown=${(event: KeyboardEvent) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          event.stopPropagation();
          onPick(item.id);
        }
      }}>
    ${body}
    <circle class="fp-fixture-hit" cx=${x} cy=${y} r=${hit}></circle>
  </g>`;
}

/** 点击热区：透明多边形覆盖房间，负责整块可点与 hover 反馈。 */
function renderRoomHit(room: FloorplanRoomGeometry, onOpen: (areaId: string) => void): Renderable {
  if (room.areaId === null) return nothing;
  const points = room.polygon.map((point) => point.join(",")).join(" ");
  return svg`<polygon
    class="fp-hit"
    points=${points}
    tabindex="0"
    role="button"
    aria-label=${room.name ?? ""}
    @click=${() => onOpen(room.areaId as string)}
    @keydown=${(event: KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onOpen(room.areaId as string);
      }
    }}
  ></polygon>`;
}

/**
 * 家具按"该不该被别的物件压住"分层。
 *
 * 地毯/地垫必须是地面装饰，最先画；其余家具按原顺序。
 * 之前按数组顺序画，地毯排在沙发后面就把沙发盖住了——
 * 用户看到的是"地毯浮在沙发上"。
 */
function renderFixtures(
  layer: FloorplanGeometryLayer,
  hair: number,
  boundStates: Map<string, { on: boolean; hex: string; available: boolean }> | undefined,
  onPickFixture: ((fixtureId: string) => void) | undefined
): Renderable {
  const draw = (item: FloorplanFurnitureFixture, floorLevel: boolean): Renderable => {
    const bound = boundStates?.get(item.id) ?? null;
    const lit = bound?.on === true;
    // 可点条件：是智能设备或灯具（无论绑没绑），或绑了实体的家具。
    // 未绑定的设备点了弹"去绑定"反馈面板，而不是静默无反应——
    // 纯装饰家具（沙发/地毯）仍然不响应，避免整张图到处都是手型光标。
    const interactive = item.lightKind !== null || deviceSymbol(item.type, 0, 0, 0, 0, 0) !== null || Boolean(bound);
    const clickable = interactive && typeof onPickFixture === "function";
    const rendered = renderFurniture(item, hair, lit, clickable, onPickFixture ?? (() => undefined));
    // 地垫类永远不接点击（它只是地面装饰），包一层 pointer-events:none
    return floorLevel ? svg`<g pointer-events="none">${rendered}</g>` : rendered;
  };
  // 三层顺序：地毯 → 普通家具 → 灯具。
  //
  // 灯具必须画在最上层：吸顶灯常装在茶几/餐桌正上方，按数组顺序画时
  // 后出现的家具会盖住灯，用户看到"房间里有个盘子"却不知道那是什么。
  const isFloorDecor = (item: FloorplanFurnitureFixture): boolean => item.type === "rug";
  const isLight = (item: FloorplanFurnitureFixture): boolean => item.lightKind !== null;
  return svg`
    ${layer.furniture.filter(isFloorDecor).map((item) => draw(item, true))}
    ${layer.furniture.filter((item) => !isFloorDecor(item) && !isLight(item)).map((item) => draw(item, false))}
    ${layer.furniture.filter((item) => !isFloorDecor(item) && isLight(item)).map((item) => draw(item, false))}
  `;
}

export type Plan2dInput = {
  layer: FloorplanGeometryLayer;
  glowId: string;
  hass?: HomeAssistant;
  /** 画布渲染宽度（px），用于把屏幕像素字号换算成米制用户单位；0 表示未知 */
  renderWidthPx: number;
  stats: RoomStatsFn;
  /** 房间标签字号缩放（来自文档 labelScale，缺省 1） */
  labelScale?: number;
  /** 标签内容档位（来自文档 labelMode，缺省 full） */
  labelMode?: "full" | "name" | "hidden";
  onOpenArea: (areaId: string) => void;
  /** 家具/灯具 id → 绑定实体状态；没有绑定的不传 */
  boundStates?: Map<string, { on: boolean; hex: string; available: boolean }>;
  /** 点击某件绑定设备（家具 id） */
  onPickFixture?: (fixtureId: string) => void;
};

/**
 * 渲染单层 2D 平面图（含 svg 根）。
 *
 * 绘制顺序即图层顺序：网格 → 地面 → 光晕 → 家具 → 墙 → 门窗 → 标注 → 热区。
 * 墙必须压在家具上方：家具贴墙摆放时视觉上应该被墙"挡住"一半，
 * 反过来会让房间看起来没有边界。
 */
export function renderFloorplan2d(input: Plan2dInput): Renderable {
  const { layer, glowId, hass, renderWidthPx, stats, labelScale, labelMode, onOpenArea, boundStates, onPickFixture } = input;
  const viewBox = computeLayerViewBox(layer);
  if (!viewBox) return nothing;
  const scale = { viewBoxWidthMeters: viewBox.width, renderWidthPx };
  const unit = (px: number) => pxToUserUnits(px, viewBox.width, renderWidthPx);
  const hair = unit(1);
  // 线宽按"屏幕像素"标称，再折回米制用户单位；画布变宽时线宽保持恒定观感。
  // 洞口必须挖穿墙体：墙厚 0.12m，缺口只需比它略宽一点。
  // 早先按固定 5px 给，墙有 16px 厚时缺口根本穿不过去，
  // 观感是"墙上贴了一张白纸"而不是"墙被挖开一个洞"。
  const gapWidth = r7(WALL_THICKNESS_M * 1.15);
  const strokeVars = [
    // 文字光晕宽度：跟字号同一量纲（用户单位），随画布缩放一起缩放
    `--fp-label-halo:${r7(unit(3.2))}`,
    `--fp-w-gap:${gapWidth}`,
    `--fp-w-thin:${unit(1.2)}`,
    `--fp-w-mid:${unit(2)}`,
    `--fp-w-hair:${hair}`,
    `--fp-w-edge:${unit(0.8)}`,
    `--fp-dash:${unit(4)} ${unit(3)}`
  ].join(";");
  return svg`<svg
    class="fp-svg"
    part="canvas"
    viewBox="${viewBox.minX} ${viewBox.minY} ${viewBox.width} ${viewBox.height}"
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
      .fp-furniture, .fp-furniture-dot { stroke-width: var(--fp-w-hair, 0.008); }
      .fp-furniture-line { stroke-width: var(--fp-w-hair, 0.008); }
    </style>`}
    <defs>
      <!-- stop-color 必须走 style：作为 SVG 展示属性时 var() 不参与渲染，
           会退化成默认黑色，在半透明下就成了压在房间上的暗斑。 -->
      <radialGradient id=${glowId} cx="50%" cy="50%" r="50%">
        <stop offset="0%" style="stop-color:var(--fp-lit);stop-opacity:0.30"></stop>
        <stop offset="55%" style="stop-color:var(--fp-lit);stop-opacity:0.055"></stop>
        <stop offset="100%" style="stop-color:var(--fp-lit);stop-opacity:0"></stop>
      </radialGradient>
    </defs>
    ${renderGrid(layer, unit)}
    ${layer.rooms.map((room) => renderRoomBody(room, stats))}
    <!-- 房间地面上再压一层同样的网格：地面是不透明填充，会把底层网格whole盖掉，
         只留下房间外面那一圈，平面图就失去了"图纸"的连续感。 -->
    <g class="fp-grid-on-floor" pointer-events="none">${renderGrid(layer, unit)}</g>
    ${layer.rooms.map((room) => renderRoomGlow(room, glowId, stats))}
    ${renderFixtures(layer, hair, boundStates, onPickFixture)}
    ${renderWalls(layer)}
    ${layer.doors.map((door) => renderDoor(layer, door))}
    ${layer.windows.map((win) => renderWindow(layer, win))}
    ${renderDimensions(layer, unit, { value: 11, scale })}
    ${layer.rooms.map((room) => renderRoomLabel(room, hass, stats, scale, labelScale, labelMode))}
    ${layer.rooms.map((room) => renderRoomHit(room, onOpenArea))}
  </svg>`;
}
