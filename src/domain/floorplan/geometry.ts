import type { FloorplanPoint, FloorplanGeometryLayer, FloorplanRoomGeometry, FloorplanWallFixture } from "./types";

/**
 * 户型纯几何计算层。
 *
 * 只处理米制坐标与数值，不依赖 Lit、不碰 DOM、不含任何渲染模板：
 * 渲染卡（2D 画布）与户型编辑器（施工画布）共用同一套计算结果，
 * 保证「编辑时看到的门朝向」与「仪表盘渲染出来的门朝向」永远一致。
 */

/** 视窗四周留白（米）：让墙体外侧描边不被 SVG 边界裁掉。 */
export const VIEWBOX_PAD_M = 0.5;

/** 保留 7 位小数消除二进制浮点尾差，保证 SVG 输出与测试断言稳定。 */
export function r7(value: number): number {
  return Math.round(value * 1e7) / 1e7;
}

/**
 * 墙段上的开口线段（门洞/窗）：以 offsetRatio 为中心沿边展开 width，
 * 两端 clamp 到墙端内，洞宽不足时收缩不越界。
 */
export function edgeSegmentAt(
  room: FloorplanRoomGeometry,
  edgeIndex: number,
  offsetRatio: number,
  width: number
): { x1: number; y1: number; x2: number; y2: number } {
  const polygon = room.polygon;
  const a = polygon[edgeIndex % polygon.length];
  const b = polygon[(edgeIndex + 1) % polygon.length];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len === 0) return { x1: r7(a[0]), y1: r7(a[1]), x2: r7(a[0]), y2: r7(a[1]) };
  const center = offsetRatio * len;
  const half = width / 2;
  const start = Math.min(Math.max(center - half, 0), len);
  const end = Math.min(Math.max(center + half, 0), len);
  return {
    x1: r7(a[0] + (start / len) * dx),
    y1: r7(a[1] + (start / len) * dy),
    x2: r7(a[0] + (end / len) * dx),
    y2: r7(a[1] + (end / len) * dy)
  };
}

/** 楼层可渲染视窗：房间 bounds 并集四周留 0.5m；无房间返回 null。 */
export function computeLayerViewBox(
  layer: FloorplanGeometryLayer
): { minX: number; minY: number; width: number; height: number } | null {
  if (layer.rooms.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const room of layer.rooms) {
    minX = Math.min(minX, room.bounds.minX);
    minY = Math.min(minY, room.bounds.minY);
    maxX = Math.max(maxX, room.bounds.maxX);
    maxY = Math.max(maxY, room.bounds.maxY);
  }
  return {
    minX: r7(minX - VIEWBOX_PAD_M),
    minY: r7(minY - VIEWBOX_PAD_M),
    width: r7(maxX - minX + VIEWBOX_PAD_M * 2),
    height: r7(maxY - minY + VIEWBOX_PAD_M * 2)
  };
}

/** 门扇（朝房间内侧开 90°）+ 四分之一圆弧；未吸附门返回 null。 */
export function doorSwingPath(
  room: FloorplanRoomGeometry,
  door: FloorplanWallFixture
): { leaf: [number, number, number, number]; arc: string } | null {
  if (door.roomId === null || door.edgeIndex === null || door.offsetRatio === null || door.roomId !== room.roomId) {
    return null;
  }
  const polygon = room.polygon;
  const a = polygon[door.edgeIndex % polygon.length];
  const b = polygon[(door.edgeIndex + 1) % polygon.length];
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len === 0) return null;
  // 内法向 = 边向量旋转 90° 后朝房间质心的一侧
  const cx = room.bounds.minX + (room.bounds.maxX - room.bounds.minX) / 2;
  const cy = room.bounds.minY + (room.bounds.maxY - room.bounds.minY) / 2;
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  let nx = -dy / len;
  let ny = dx / len;
  if (nx * (cx - mx) + ny * (cy - my) < 0) {
    nx = -nx;
    ny = -ny;
  }
  const seg = edgeSegmentAt(room, door.edgeIndex, door.offsetRatio, door.width);
  const leafWidth = Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1);
  if (leafWidth === 0) return null;
  const leafX = r7(seg.x1 + nx * leafWidth);
  const leafY = r7(seg.y1 + ny * leafWidth);
  // SVG y 向下坐标系：从洞终点扫到门扇端，叉积 > 0 即顺时针 sweep=1
  const cross = (dx / len) * ny - (dy / len) * nx;
  const sweep = cross > 0 ? 1 : 0;
  return {
    leaf: [seg.x1, seg.y1, leafX, leafY],
    arc: `M ${seg.x2} ${seg.y2} A ${r7(leafWidth)} ${r7(leafWidth)} 0 0 ${sweep} ${leafX} ${leafY}`
  };
}

/** 户型默认墙厚（米）：建筑图里墙体是有厚度的双线，不是一条细线。 */
export const WALL_THICKNESS_M = 0.12;

/** 多边形面积（平方米，鞋带公式取绝对值）。 */
export function polygonArea(polygon: FloorplanGeometryLayer["rooms"][number]["polygon"]): number {
  let sum = 0;
  for (let index = 0; index < polygon.length; index += 1) {
    const a = polygon[index];
    const b = polygon[(index + 1) % polygon.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(sum) / 2;
}

/**
 * 点是否在多边形内（射线法，边界算在内）。
 * 用途：判断一件家具落在哪个房间，从而知道它该推荐哪个 HA 区域的实体。
 */
export function pointInPolygon(point: FloorplanPoint, polygon: FloorplanPoint[]): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const [xi, yi] = polygon[index];
    const [xj, yj] = polygon[previous];
    const intersects = yi > point[1] !== yj > point[1] && point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/** 房间面积（平方米，保留 1 位小数）。 */
export function roomArea(room: FloorplanRoomGeometry): number {
  return Math.round(polygonArea(room.polygon) * 10) / 10;
}

/**
 * 带厚度的墙：把房间多边形的每条边扩成矩形。
 *
 * 用「两侧各推出半厚」而不是 stroke——stroke 会在转角处出现缺口，
 * 而且墙与墙交叠时描边叠色。矩形填充能保证转角是实心的。
 */
export function wallRect(
  a: [number, number],
  b: [number, number],
  thickness: number
): { x: number; y: number; width: number; height: number; rotation: number } | null {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len === 0) return null;
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  const half = thickness / 2;
  // 以边中点为矩形中心，沿边方向长 len、垂直方向厚 thickness
  return {
    x: r7((a[0] + b[0]) / 2 - len / 2),
    y: r7((a[1] + b[1]) / 2 - half),
    width: r7(len),
    height: r7(thickness),
    rotation: r7(angle)
  };
}

/** 楼层整体外框（无留白），尺寸标注与网格用。 */
export function layerExtent(
  layer: FloorplanGeometryLayer
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (layer.rooms.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const room of layer.rooms) {
    minX = Math.min(minX, room.bounds.minX);
    minY = Math.min(minY, room.bounds.minY);
    maxX = Math.max(maxX, room.bounds.maxX);
    maxY = Math.max(maxY, room.bounds.maxY);
  }
  return { minX, minY, maxX, maxY };
}

/**
 * 网格刻度线：按「好看的」步长取整（1/2/5 × 10^n），
 * 保证 3 米宽的户型不会画出 0.1 米一根的密集网格。
 */
export function gridStep(spanMeters: number, targetLines = 8): number {
  if (!(spanMeters > 0)) return 1;
  const raw = spanMeters / Math.max(1, targetLines);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  const step = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return r7(step * magnitude);
}

/** 网格线坐标（从 floor 到 ceil，覆盖整个 extent）。 */
export function gridLines(min: number, max: number, step: number): number[] {
  if (!(step > 0) || !(max > min)) return [];
  const lines: number[] = [];
  const start = Math.ceil(min / step) * step;
  for (let value = start; value <= max + 1e-9; value += step) {
    lines.push(r7(value));
  }
  return lines;
}

/**
 * 尺寸标注文字：整米不带小数，其余保留 1 位（6 m / 4.6 m）。
 * 建筑图纸的惯例，也让标注不会变成 "4.599999 m"。
 */
export function formatMeters(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded} m` : `${rounded.toFixed(1)} m`;
}

/** 面积标注文字：统一 1 位小数（16.0 m² / 9.4 m²）。 */
export function formatArea(value: number): string {
  return `${value.toFixed(1)} m²`;
}
