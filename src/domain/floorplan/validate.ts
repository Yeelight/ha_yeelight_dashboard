import type { FloorplanDocument, FloorplanDocRoom } from "./types";

/**
 * 户型文档的可用性校验。
 *
 * 为什么需要：房间与 HA 区域（area）的关联是隐式契约——`buildFloorplanGeometry`
 * 只有在 `room.area` 填写且能在 area registry 命中时才回填 `areaId`，没有 areaId
 * 的房间在渲染卡上永远显示「0 盏」，用户会以为灯坏了。这份校验把该契约变成
 * 导出时的显式门槛，避免产出「画得对但统计全零」的文档。
 */

export type UnassignedRoom = {
  floorId: string;
  roomId: string;
  roomName: string;
};

/** 列出所有没关联 HA 区域的房间（遍历全部楼层，不只看当前层）。 */
export function findRoomsWithoutArea(doc: FloorplanDocument): UnassignedRoom[] {
  const out: UnassignedRoom[] = [];
  for (const floor of doc.floors) {
    for (const room of floor.rooms) {
      if (hasArea(room)) continue;
      // 阳台/露台在 HA 里多半没有对应区域，不强制关联
      if (room.outdoor === true) continue;
      out.push({
        floorId: floor.id,
        roomId: room.id,
        roomName: room.name || room.id
      });
    }
  }
  return out;
}

/** 文档里是否有任一房间可用于统计灯光（即至少一个房间关联了区域）。 */
export function hasAnyAreaAssignment(doc: FloorplanDocument): boolean {
  return doc.floors.some((floor) => floor.rooms.some(hasArea));
}

function hasArea(room: FloorplanDocRoom): boolean {
  return typeof room.area === "string" && room.area.trim().length > 0;
}
