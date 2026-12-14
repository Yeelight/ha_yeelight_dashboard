/**
 * 户型的外观样式：材质与颜色的词表、默认色板、校验。
 *
 * 这里只放「与渲染引擎无关」的那一半：有哪些材质、叫什么中文名、
 * 默认大概是什么色、文档里的值合不合法。3D 怎么把「亮面」变成反光度
 * 在 scene-3d.ts，编辑器怎么排版在 editor/appearance-fields.ts。
 *
 * 默认值不带进文档：没有自定义时渲染层照旧走主题调色板（换主题跟着变），
 * 用户选了颜色才落一个绝对色值。DEFAULT_* 只用来在侧栏色板上告诉用户
 * 「默认大概长这样」。
 */
import type { MaterialSlot } from "../../features/floorplan/components/furniture-models";
import type { FloorplanGeometryLayer } from "./types";

/** 部件槽：一件家具里可以分别上色的部件类别（与模型层的 MaterialSlot 同一套）。 */
export type StyleSlot = "body" | "soft" | "accent" | "glass" | "leaf" | "metal" | "water";

// 模型层改了槽清单而这里没跟上时，让编译先红
type _SlotsInSync = MaterialSlot extends StyleSlot ? (StyleSlot extends MaterialSlot ? true : never) : never;
const _slotsInSync: _SlotsInSync = true;
void _slotsInSync;

/** 材质预设：决定 3D 里的反光度、金属度、透明度与贴图。 */
export type SurfaceMaterial = "matte" | "gloss" | "metal" | "fabric" | "wood" | "glass";

export type SlotStyle = { color?: string; material?: SurfaceMaterial };

/** 一件家具的外观：按部件槽各给一组颜色 + 材质；没写的槽走默认。 */
export type FurnitureStyle = Partial<Record<StyleSlot, SlotStyle>>;

export type FloorMaterial = "wood" | "tile" | "stone" | "carpet" | "concrete";
export type WallMaterial = "paint" | "wallpaper" | "tile" | "wood" | "concrete";
export type RoomFloorStyle = { material?: FloorMaterial; color?: string };
export type RoomWallStyle = { material?: WallMaterial; color?: string };

/** 门扇的开启状态：只影响立体视图，平面图按制图习惯始终画开启线。 */
export type DoorState = "closed" | "ajar" | "open";
/** 门窗材质：门作用在门板，窗作用在窗框。 */
export type OpeningMaterial = "wood" | "paint" | "glass" | "metal";

export const STYLE_SLOTS: readonly StyleSlot[] = ["body", "soft", "accent", "glass", "leaf", "metal", "water"];
export const STYLE_SLOT_LABEL: Record<StyleSlot, string> = {
  body: "主体",
  soft: "软包",
  accent: "点缀",
  glass: "玻璃",
  leaf: "绿植",
  metal: "金属",
  water: "水体"
};

export const SURFACE_MATERIALS: readonly SurfaceMaterial[] = ["matte", "gloss", "metal", "fabric", "wood", "glass"];
export const SURFACE_MATERIAL_LABEL: Record<SurfaceMaterial, string> = {
  matte: "哑光",
  gloss: "亮面",
  metal: "金属",
  fabric: "布艺",
  wood: "木质",
  glass: "透明"
};

export const FLOOR_MATERIALS: readonly FloorMaterial[] = ["wood", "tile", "stone", "carpet", "concrete"];
export const FLOOR_MATERIAL_LABEL: Record<FloorMaterial, string> = {
  wood: "木地板",
  tile: "瓷砖",
  stone: "石材",
  carpet: "地毯",
  concrete: "水泥"
};

export const WALL_MATERIALS: readonly WallMaterial[] = ["paint", "wallpaper", "tile", "wood", "concrete"];
export const WALL_MATERIAL_LABEL: Record<WallMaterial, string> = {
  paint: "乳胶漆",
  wallpaper: "壁纸",
  tile: "墙砖",
  wood: "木饰面",
  concrete: "水泥"
};

export const OPENING_MATERIALS: readonly OpeningMaterial[] = ["wood", "paint", "glass", "metal"];
export const OPENING_MATERIAL_LABEL: Record<OpeningMaterial, string> = {
  wood: "木质",
  paint: "烤漆",
  glass: "玻璃",
  metal: "金属"
};

export const DOOR_STATES: readonly DoorState[] = ["closed", "ajar", "open"];
export const DOOR_STATE_LABEL: Record<DoorState, string> = { closed: "关闭", ajar: "半开", open: "全开" };

export const STYLE_SLOT_LABEL_EN: Record<StyleSlot, string> = {
  body: "Body",
  soft: "Upholstery",
  accent: "Accent",
  glass: "Glass",
  leaf: "Foliage",
  metal: "Metal",
  water: "Water"
};

export const SURFACE_MATERIAL_LABEL_EN: Record<SurfaceMaterial, string> = {
  matte: "Matte",
  gloss: "Gloss",
  metal: "Metal",
  fabric: "Fabric",
  wood: "Wood",
  glass: "Glass"
};

export const FLOOR_MATERIAL_LABEL_EN: Record<FloorMaterial, string> = {
  wood: "Wood",
  tile: "Tile",
  stone: "Stone",
  carpet: "Carpet",
  concrete: "Concrete"
};

export const WALL_MATERIAL_LABEL_EN: Record<WallMaterial, string> = {
  paint: "Paint",
  wallpaper: "Wallpaper",
  tile: "Tile",
  wood: "Wood Panel",
  concrete: "Concrete"
};

export const OPENING_MATERIAL_LABEL_EN: Record<OpeningMaterial, string> = {
  wood: "Wood",
  paint: "Painted",
  glass: "Glass",
  metal: "Metal"
};

export const DOOR_STATE_LABEL_EN: Record<DoorState, string> = {
  closed: "Closed",
  ajar: "Ajar",
  open: "Open"
};

function isZhLang(language: string | undefined): boolean {
  return !language || /^zh(?:$|[-_])/i.test(language);
}

export function styleSlotLabel(slot: StyleSlot, language?: string): string {
  return isZhLang(language) ? STYLE_SLOT_LABEL[slot] : STYLE_SLOT_LABEL_EN[slot];
}

export function surfaceMaterialLabel(material: SurfaceMaterial, language?: string): string {
  return isZhLang(language) ? SURFACE_MATERIAL_LABEL[material] : SURFACE_MATERIAL_LABEL_EN[material];
}

export function floorMaterialLabel(material: FloorMaterial, language?: string): string {
  return isZhLang(language) ? FLOOR_MATERIAL_LABEL[material] : FLOOR_MATERIAL_LABEL_EN[material];
}

export function wallMaterialLabel(material: WallMaterial, language?: string): string {
  return isZhLang(language) ? WALL_MATERIAL_LABEL[material] : WALL_MATERIAL_LABEL_EN[material];
}

export function openingMaterialLabel(material: OpeningMaterial, language?: string): string {
  return isZhLang(language) ? OPENING_MATERIAL_LABEL[material] : OPENING_MATERIAL_LABEL_EN[material];
}

export function doorStateLabel(state: DoorState, language?: string): string {
  return isZhLang(language) ? DOOR_STATE_LABEL[state] : DOOR_STATE_LABEL_EN[state];
}

/** 窗框可选的材质（玻璃对窗框没有意义，不列出）。 */
export const WINDOW_FRAME_MATERIALS: readonly OpeningMaterial[] = ["paint", "wood", "metal"];

/** 各部件槽的默认色（近似值，仅用于侧栏色板显示「默认」）。 */
export const DEFAULT_SLOT_COLORS: Record<StyleSlot, string> = {
  body: "#b08c66",
  soft: "#9aa3ae",
  accent: "#d9a441",
  glass: "#3a4049",
  leaf: "#5f8b4a",
  metal: "#9aa0a6",
  water: "#5b93b8"
};

export const DEFAULT_FLOOR_COLORS: Record<FloorMaterial, string> = {
  wood: "#d9bd96",
  tile: "#e6e4df",
  stone: "#d6d2cc",
  carpet: "#c9bfae",
  concrete: "#bdbdb8"
};

export const DEFAULT_WALL_COLORS: Record<WallMaterial, string> = {
  paint: "#efe9df",
  wallpaper: "#eadfcb",
  tile: "#eef0ef",
  wood: "#d3b891",
  concrete: "#c9c7c2"
};

export const DEFAULT_OPENING_COLORS: Record<OpeningMaterial, string> = {
  wood: "#c9a97c",
  paint: "#f1ede6",
  glass: "#a9c7d8",
  metal: "#6f767e"
};

/** 常用色板：白与灰阶、黑、木色、常见软装色，覆盖绝大多数家装选择。 */
export const STYLE_SWATCHES: readonly string[] = [
  "#f4f1ea",
  "#e6e1d7",
  "#c9c7c2",
  "#9aa0a6",
  "#5c6470",
  "#2b2f36",
  "#d9bd96",
  "#c9a97c",
  "#b08c66",
  "#8b6f4e",
  "#6f767e",
  "#a9c7d8",
  "#8fb39a",
  "#d9a441",
  "#c9564a",
  "#7a6a94"
];

/** 层高（米）的合理区间与默认值。 */
export const CEILING_HEIGHT_DEFAULT_M = 2.7;
export const CEILING_HEIGHT_MIN_M = 2.2;
export const CEILING_HEIGHT_MAX_M = 4.5;

function pick<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}

/** `#rgb` / `#rrggbb`（大小写均可）→ 小写 `#rrggbb`；其它一律视为没填。 */
export function parseHexColor(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim().toLowerCase();
  const short = /^#([0-9a-f]{3})$/.exec(text);
  if (short) return `#${short[1][0]}${short[1][0]}${short[1][1]}${short[1][1]}${short[1][2]}${short[1][2]}`;
  return /^#[0-9a-f]{6}$/.test(text) ? text : undefined;
}

export function parseSurfaceMaterial(value: unknown): SurfaceMaterial | undefined {
  return pick(value, SURFACE_MATERIALS);
}

export function parseDoorState(value: unknown): DoorState | undefined {
  return pick(value, DOOR_STATES);
}

export function parseOpeningMaterial(value: unknown): OpeningMaterial | undefined {
  return pick(value, OPENING_MATERIALS);
}

/** 窗框材质：玻璃是门窗扇的选项，不是窗框的。 */
export function parseWindowFrameMaterial(value: unknown): OpeningMaterial | undefined {
  return pick(value, WINDOW_FRAME_MATERIALS);
}

function cleanStyle<T extends { color?: string; material?: SurfaceMaterial }>(raw: T): T | undefined {
  const color = parseHexColor(raw.color);
  const material = raw.material;
  if (!color && !material) return undefined;
  return { ...(color ? { color } : {}), ...(material ? { material } : {}) } as T;
}

/** 解析一件家具的 style：坏值丢弃、空槽丢弃，全空返回 undefined。 */
export function parseFurnitureStyle(value: unknown): FurnitureStyle | undefined {
  if (!value || typeof value !== "object") return undefined;
  const source = value as Record<string, unknown>;
  const style: FurnitureStyle = {};
  for (const slot of STYLE_SLOTS) {
    const raw = source[slot];
    if (!raw || typeof raw !== "object") continue;
    const { color, material } = raw as Record<string, unknown>;
    const clean = cleanStyle({ color: parseHexColor(color), material: parseSurfaceMaterial(material) });
    if (clean) style[slot] = clean;
  }
  return Object.keys(style).length > 0 ? style : undefined;
}

export function parseRoomFloorStyle(value: unknown): RoomFloorStyle | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const color = parseHexColor(raw.color);
  const material = pick(raw.material, FLOOR_MATERIALS);
  if (!color && !material) return undefined;
  return { ...(material ? { material } : {}), ...(color ? { color } : {}) };
}

export function parseRoomWallStyle(value: unknown): RoomWallStyle | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const color = parseHexColor(raw.color);
  const material = pick(raw.material, WALL_MATERIALS);
  if (!color && !material) return undefined;
  return { ...(material ? { material } : {}), ...(color ? { color } : {}) };
}

/**
 * 一层的外观 + 几何指纹：进立体视图的缓存键。
 *
 * 以前缓存键只数「几间房、几樘门」，改门的开启状态、换地板材质、挪一件家具，
 * 数量都没变，已建好的 3D 就一直不重建。这里把会影响建几何的字段全部序列化进去，
 * 任何一处改动都会让键变化。只管渲染需要的字段，顺序稳定，值相同则字符串相同。
 */
export function appearanceSignature(layer: FloorplanGeometryLayer): string {
  return JSON.stringify({
    ceiling: layer.ceilingHeight,
    // 墙厚决定墙体、门窗套的几何与并线容差，改了就得重建
    wall: layer.wallThickness ?? null,
    rooms: layer.rooms.map((room) => [room.roomId, room.name, room.polygon, room.floor, room.wall]),
    doors: layer.doors.map((door) => [
      door.id, door.kind, door.state, door.hinge, door.swing, door.material, door.color,
      door.edgeIndex, door.offsetRatio, door.width, door.height, door.roomId
    ]),
    windows: layer.windows.map((win) => [
      win.id, win.kind, win.material, win.color, win.edgeIndex, win.offsetRatio, win.width, win.height, win.sill, win.roomId
    ]),
    furniture: layer.furniture.map((item) => [
      item.id, item.type, item.at, item.rotation, item.size, item.lightKind, item.mountHeight, item.style,
      // 高度覆盖也参与建几何（抬升 / 缩放），改了就得重建
      item.baseHeightM, item.heightM
    ])
  });
}

/** 颜色相对亮度（WCAG 口径），给「这块色上该压深字还是浅字」用。 */
export function colorLuminance(hex: string): number {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) return 1;
  const channel = (raw: string): number => {
    const v = parseInt(raw, 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(match[1].slice(0, 2)) + 0.7152 * channel(match[1].slice(2, 4)) + 0.0722 * channel(match[1].slice(4, 6));
}
