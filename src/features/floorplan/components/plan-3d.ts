// 户型图 3D 轴测渲染：面片按深度排序后逐层画出，近墙虚化形成娃娃屋剖切。
import { svg } from "lit";

import { FloorplanGeometryLayer } from "../../../domain/floorplan/types";
import { buildIsoScene, isoSceneViewBox, type IsoFace } from "../../../domain/floorplan/projection";
import { r7 } from "../../../domain/floorplan/geometry";

import { pxToUserUnits } from "./plan-2d";

import type { Renderable } from "./types";

/**
 * 面片明暗：tone 由 buildIsoScene 按法向给出（1=远墙可视内表面，0=近墙挡住视线）。
 * 近墙压到近乎透明并加虚线，形成娃娃屋剖切；远墙实色，室内家具始终可见。
 */
/**
 * 面片明暗。
 *
 * 一律用**实色**分档，不用 fill-opacity：轴测图里所有墙都压在同一个深度平面上，
 * 用透明度会跟画布底色互相稀释，最后墙、地、背景三白糊成一片。
 * 明度阶梯（从亮到暗）：地面 > 顶面 > 近墙 > 远墙 > 侧面。
 */
export function faceStyle(face: IsoFace): string {
  if (face.kind === "ground") return "";
  if (face.kind === "wall") {
    // 近墙挡视线：压浅 + 虚线，让人越过它看进室内（娃娃屋剖面）。
    if (face.tone < 0.4) return "stroke-dasharray:5px 3px;";
    return "";
  }
  return "";
}

export type Plan3dInput = {
  layer: FloorplanGeometryLayer;
  yaw: number;
  pitch: number;
  /** 亮着灯的房间 roomId 集合，用于给地面和标签加点亮态 */
  litRooms: Set<string>;
  /** 画布渲染宽度（px），用于把屏幕像素字号换算成米制用户单位；0 表示未知 */
  renderWidthPx: number;
};

/** 渲染单层 3D 轴测图；无房间时返回 null 让调用方降级。 */
export function renderFloorplan3d(input: Plan3dInput): Renderable | null {
  const { layer, yaw, pitch, litRooms, renderWidthPx } = input;
  const scene = buildIsoScene(layer, yaw, pitch);
  if (!scene) return null;
  const box = isoSceneViewBox(scene);
  // 3D 标签同样按屏幕像素定字号：轴测图的 viewBox 跨度与 2D 不同，米制字号会飘
  const labelSize = pxToUserUnits(13, box.width, renderWidthPx);
  return svg`<svg
    class="fp-svg"
    part="canvas"
    viewBox="${box.minX} ${box.minY} ${box.width} ${box.height}"
    preserveAspectRatio="xMidYMid meet"
    role="img"
    aria-label=${layer.haFloorName || layer.docFloorId}
  >
    ${svg`<style>
      /* 3D 面片与门窗线同样用 non-scaling-stroke，避免满宽时墙体变粗框。 */
      .fp3-face.wall, .fp3-face.side, .fp3-face.top,
      .fp3-door line, .fp3-window line { vector-effect: non-scaling-stroke; }
    </style>`}
    ${scene.faces.map(
      (item) => svg`<polygon
        class="fp3-face ${item.kind} ${item.kind === "ground" && litRooms.has(item.roomId) ? "lit" : ""} ${wallShadeClass(item)}"
        points=${item.points.map((p) => `${p.sx},${p.sy}`).join(" ")}
        style=${faceStyle(item)}
      ></polygon>`
    )}
    ${scene.doorLines.map(
      (line) =>
        svg`<g class="fp3-door"><line x1=${line.a.sx} y1=${line.a.sy} x2=${line.b.sx} y2=${line.b.sy}></line></g>`
    )}
    ${scene.windowLines.map(
      (line) =>
        svg`<g class="fp3-window"><line x1=${line.a.sx} y1=${line.a.sy} x2=${line.b.sx} y2=${line.b.sy}></line></g>`
    )}
    ${scene.labels.map(
      (label) => svg`<text
        class="fp3-label ${litRooms.has(roomIdOfLabel(layer, label.text)) ? "lit" : ""}"
        x=${label.at.sx}
        y=${label.at.sy}
        style=${`font-size:${labelSize}px`}
      >${label.text}</text>`
    )}
  </svg>`;
}

/** 墙体按朝向分三档明度，用 class 表达，比在 style 里拼颜色更好维护。 */
function wallShadeClass(face: IsoFace): string {
  if (face.kind !== "wall") return "";
  if (face.tone < 0.4) return "shade-near";
  if (face.tone > 0.7) return "shade-far";
  return "shade-mid";
}

/** 3D 标签只有房间名，回查 roomId 用于点亮态（重名房间按首个命中处理）。 */
function roomIdOfLabel(layer: FloorplanGeometryLayer, text: string): string {
  return layer.rooms.find((room) => room.name === text)?.roomId ?? "";
}
