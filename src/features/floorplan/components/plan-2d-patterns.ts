// 房间地面的材质图案层：图案定义（<pattern>）+ 一块引用它的房间轮廓。
// 仪表盘只读卡与编辑器画布共用——图案的尺寸、密度、透明度只在这里定一次，
// 两边只各传自己的 id 前缀、墨色与线宽，材质→图案类型的判定在 domain/floorplan/plan-appearance.ts。
//
// patternUnits 用 userSpaceOnUse（viewBox 是米制）：图案随图纸缩放，放大看得出木纹，缩小后退成纹理，
// 不会像屏幕单位那样在缩放时密度忽疏忽密。
// 图案画在家具、墙与房间名之下，透明度压得很低——它是地面的质感，不是要读的图元。
import { nothing, svg } from "lit";
import { r7 } from "../../../domain/floorplan/geometry";
import type { PlanPattern } from "../../../domain/floorplan/plan-appearance";
import type { FloorplanRoomGeometry } from "../../../domain/floorplan/types";
import type { Renderable } from "./types";

/** 每个房间的图案 id：同一页可能有多张平面图，前缀由渲染根给（仪表盘用 glowId，编辑器用固定前缀）。 */
export function floorPatternId(idPrefix: string, roomId: string): string {
  return `${idPrefix}-pat-${roomId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

/**
 * 木纹方向（度）：顺房间最长的一条边铺。
 * 直线没有方向性，角度折回 (-90, 90]——同一间房不管轮廓从哪个点数起、往哪边走，木纹角度都一样。
 */
export function grainAngleDeg(room: FloorplanRoomGeometry): number {
  let bestLen = 0;
  let bestDeg = 0;
  room.polygon.forEach((point, index) => {
    const next = room.polygon[(index + 1) % room.polygon.length];
    if (!next) return;
    const len = Math.hypot(next[0] - point[0], next[1] - point[1]);
    if (len <= bestLen) return;
    let deg = (Math.atan2(next[1] - point[1], next[0] - point[0]) * 180) / Math.PI;
    if (deg > 90) deg -= 180;
    if (deg <= -90) deg += 180;
    bestLen = len;
    bestDeg = Math.round(deg * 10) / 10;
  });
  return bestDeg;
}

/**
 * 图案定义，写进 <defs>。
 *
 * 线宽与填充用内联 style 而不是展示属性：墨色可能是 var() 表达式，属性值里不解析 CSS 变量。
 * 所有笔画都收在图块之内（图案会裁掉越界部分），贴边的线往里让半个线宽。
 */
export function floorPatternDefs(
  idPrefix: string,
  room: FloorplanRoomGeometry,
  pattern: PlanPattern,
  ink: string,
  hair: number
): Renderable {
  if (pattern === "none") return nothing;
  const id = floorPatternId(idPrefix, room.roomId);
  const inset = r7(hair / 2);
  const line = `stroke:${ink};stroke-width:${hair};fill:none`;
  const dot = `fill:${ink};stroke:none`;
  if (pattern === "wood") {
    // 板宽 15cm、板长 1.2m、上下两排错缝：横线是板缝，短竖线是端头缝
    return svg`<pattern id=${id} patternUnits="userSpaceOnUse" width="1.2" height="0.3" patternTransform=${`rotate(${grainAngleDeg(room)})`}>
      <g opacity="0.5">
        <path d=${`M0 ${inset}H1.2M0 0.15H1.2`} style=${line}></path>
        <path d=${`M0.3 ${inset}V0.15M0.9 0.15V${r7(0.3 - inset)}`} style=${line}></path>
      </g>
    </pattern>`;
  }
  if (pattern === "tile") {
    // 60cm 方砖
    return svg`<pattern id=${id} patternUnits="userSpaceOnUse" width="0.6" height="0.6">
      <g opacity="0.5">
        <path d=${`M${inset} 0V0.6M0 ${inset}H0.6`} style=${line}></path>
      </g>
    </pattern>`;
  }
  if (pattern === "stone") {
    // 石材：淡点阵，大小两种点错开
    return svg`<pattern id=${id} patternUnits="userSpaceOnUse" width="0.45" height="0.45">
      <g opacity="0.5">
        <circle cx="0.11" cy="0.11" r=${r7(hair * 0.9)} style=${dot}></circle>
        <circle cx="0.34" cy="0.34" r=${r7(hair * 0.7)} style=${dot}></circle>
      </g>
    </pattern>`;
  }
  // carpet：细点纹理
  return svg`<pattern id=${id} patternUnits="userSpaceOnUse" width="0.1" height="0.1">
    <g opacity="0.5">
      <circle cx="0.025" cy="0.025" r=${r7(Math.max(hair * 0.45, 0.003))} style=${dot}></circle>
      <circle cx="0.075" cy="0.075" r=${r7(Math.max(hair * 0.45, 0.003))} style=${dot}></circle>
    </g>
  </pattern>`;
}

/** 铺在房间地面之上的图案层（与房间轮廓同一组点）；none = 不出这层。 */
export function floorPatternOverlay(idPrefix: string, room: FloorplanRoomGeometry, pattern: PlanPattern): Renderable {
  if (pattern === "none") return nothing;
  return svg`<polygon
    class="fp-room-pattern"
    points=${room.polygon.map((point) => point.join(",")).join(" ")}
    fill=${`url(#${floorPatternId(idPrefix, room.roomId)})`}
  ></polygon>`;
}
