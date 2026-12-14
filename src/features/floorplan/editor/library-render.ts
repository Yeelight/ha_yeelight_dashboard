// 家具素材库：可搜索、带平面符号图标的分类面板（酷家乐 / Sweet Home 3D 式的「素材栏」）。
//
// 为什么不再用下拉：目录有 322 件家具 + 19 种灯，<select> 里是 340 行纯文字，
// 既搜不了也没有图形——用户只能靠中文名一个个猜「双人沙发」和「三人沙发」长什么样。
// 这里把同一份目录摊开成图标网格：左侧分类、右侧磁贴、顶部搜索，
// 磁贴上的图形就是它在平面图上的符号（plan-2d 的 furnitureSymbol），所见即所得。
//
// 纯模板 + 纯数据函数，状态与回调都由 panel 传入，方便直接断言。
import { html, nothing, svg, type TemplateResult } from "lit";

import {
  furnitureByGroup,
  furnitureLabel,
  furnitureLibrary,
  lightCategory,
  lightLabel,
  LIGHT_CATALOG,
  type FurnitureCategory
} from "../../../domain/floorplan/catalog";
import { localizeLanguage, type TranslationKey } from "../../../shared/i18n/index";
import { furnitureSymbol } from "../components/plan-2d";

export type LibraryItem = {
  key: string;
  label: string;
  /** 默认落地尺寸 [宽, 深]，米 */
  size: [number, number];
  group: string;
  light: boolean;
};

export type LibraryCategory = {
  id: string;
  label: string;
  /** 分类栏里的短名（竖排窄栏放不下「客厅视听」以外的长词时用） */
  short: string;
  items: LibraryItem[];
  /** 分类图标用的代表品类 key */
  icon: string;
};

export type LibraryState = {
  /** UI 语言（"en" / "zh-Hans"…），缺省中文 */
  language?: string;
  /** 当前要放置的类型（对应磁贴高亮） */
  furnitureType: string;
  /** 选中房间（或选中家具所在房间）的名字：决定「适合」分类推什么 */
  roomName: string | null;
  /** 用户手选的分类 id；"" = 自动（适合 → 最近使用 → 当前类型所在分类） */
  category: string;
  query: string;
  /** 最近使用过的类型 key，新的在前 */
  recent: string[];
  /** 正被拖出素材库的类型（拖拽放置时画跟随指针的幽灵图标） */
  dragging: string | null;
};

export type LibraryHandlers = {
  /** 选中一个类型（画布上出现放置虚框） */
  onPick: (type: string) => void;
  onCategory: (id: string) => void;
  onSearch: (query: string) => void;
  /** 退出放置工具 */
  onClose: () => void;
  /** 磁贴上按下：素材库拖拽放置的起点 */
  onTilePointerDown: (type: string, event: PointerEvent) => void;
};

function toLibraryItem(item: FurnitureCategory, group: string, language?: string): LibraryItem {
  return { key: item.key, label: furnitureLabel(item, language), size: item.size, group, light: false };
}

const FURNITURE_ITEMS: LibraryItem[] = furnitureByGroup().flatMap((bucket) =>
  bucket.items.map((item) => toLibraryItem(item, bucket.group))
);
const LIGHT_ITEMS: LibraryItem[] = LIGHT_CATALOG.map((item) => ({
  key: item.key,
  label: item.label,
  size: item.size,
  group: "light",
  light: true
}));
const ALL_ITEMS: LibraryItem[] = [...FURNITURE_ITEMS, ...LIGHT_ITEMS];
const BY_KEY = new Map(ALL_ITEMS.map((item) => [item.key, item]));

/** 语言态的条目表：磁贴与页脚用本地化后的名字；搜索同时匹配中英文。 */
function localizedItems(language?: string): { furniture: LibraryItem[]; lights: LibraryItem[] } {
  if (!language || /^zh(?:$|[-_])/i.test(language)) return { furniture: FURNITURE_ITEMS, lights: LIGHT_ITEMS };
  const furniture = furnitureByGroup(language).flatMap((bucket) => bucket.items.map((item) => toLibraryItem(item, bucket.group, language)));
  const lights = LIGHT_CATALOG.map((item) => ({
    key: item.key,
    label: lightLabel(item, language),
    size: item.size,
    group: "light",
    light: true
  }));
  return { furniture, lights };
}

/** 最近使用最多留这么多项：再多就不是「最近」，而是第二个全量列表。 */
export const LIBRARY_RECENT_LIMIT = 12;
/** 搜索结果上限：超出说明词太泛，逼用户多打一个字比翻 100 个结果快。 */
const SEARCH_LIMIT = 60;

/** 分类图标用的代表品类：挑每个分组里最有辨识度的一件。 */
const GROUP_ICON: Record<string, string> = {
  smart: "smart-switch",
  seating: "sofa",
  sleeping: "bed",
  surface: "table",
  storage: "wardrobe",
  living: "tv",
  kitchen: "fridge",
  appliance: "washer",
  bathroom: "toilet",
  climate: "radiator",
  energy: "solar-panel",
  office: "desk",
  decor: "painting",
  plants: "plant",
  household: "clothes-rack",
  outdoor: "outdoor-tree",
  structure: "stairs",
  kids: "crib",
  fitness: "treadmill",
  pets: "pet-bed"
};

export function normalizeQuery(text: string): string {
  return text.trim().toLowerCase().replace(/[-_]+/g, " ");
}

/** 按名称或 key 搜索：多个词用空格分开，全部命中才算。 */
export function searchLibrary(query: string, limit = SEARCH_LIMIT, language?: string): LibraryItem[] {
  const terms = normalizeQuery(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];
  const { furniture, lights } = localizedItems(language);
  const localizedByKey = new Map(furniture.concat(lights).map((item) => [item.key, item]));
  return ALL_ITEMS.filter((item) => {
    const localized = localizedByKey.get(item.key);
    const haystack = `${normalizeQuery(item.label)} ${normalizeQuery(item.key)}${
      localized && localized.label !== item.label ? ` ${normalizeQuery(localized.label)}` : ""
    }`;
    return terms.every((term) => haystack.includes(term));
  })
    .map((item) => localizedByKey.get(item.key) ?? item)
    .slice(0, limit);
}

/** 素材库的分类栏：最近使用、适合当前房间、灯具、再是全部家具分组。 */
export function libraryCategories(
  state: Pick<LibraryState, "recent" | "roomName" | "language">,
  language = state.language
): LibraryCategory[] {
  const categories: LibraryCategory[] = [];
  const t = (key: TranslationKey, values?: Record<string, string | number>) => localizeLanguage(language, key, values);
  const { furniture, lights } = localizedItems(language);

  const byKey = new Map(furniture.concat(lights).map((item) => [item.key, item]));
  const recent = state.recent.map((key) => byKey.get(key)).filter((item): item is LibraryItem => Boolean(item));
  if (recent.length > 0) {
    categories.push({ id: "recent", label: t("fp_editor.cat_recent"), short: t("fp_editor.cat_recent_short"), items: recent, icon: recent[0].key });
  }

  // 「适合」沿用家具库既有的按房间推荐（furnitureLibrary）：同一个房间两次算出来是同一批
  const { hint, sections } = furnitureLibrary(state.roomName, { onlyRecommended: true, language });
  if (hint) {
    const items = sections.flatMap((section) =>
      section.items.map((item) => byKey.get(item.key) ?? toLibraryItem(item, section.group, language))
    );
    if (items.length > 0) {
      categories.push({
        id: "fit",
        label: t("fp_editor.cat_fit", { label: hint.label }),
        short: t("fp_editor.cat_fit_short", { label: hint.label }),
        items,
        icon: items[0].key
      });
    }
  }

  categories.push({ id: "light", label: t("fp_editor.cat_light"), short: t("fp_editor.cat_light"), items: lights, icon: "ceiling" });

  for (const bucket of furnitureByGroup(language)) {
    const items = furniture.filter((item) => item.group === bucket.group);
    if (items.length === 0) continue;
    categories.push({
      id: bucket.group,
      label: bucket.label,
      short: bucket.label,
      items,
      icon: GROUP_ICON[bucket.group] ?? items[0].key
    });
  }
  return categories;
}

/**
 * 当前生效的分类：用户手选的优先；手选的分类此刻不存在（换了间认不出的房间、
 * 最近使用被清空）时回落到「适合 → 最近使用 → 当前类型所在分类 → 第一栏」。
 */
export function resolveCategory(categories: LibraryCategory[], preferred: string, currentType: string): LibraryCategory | null {
  const explicit = categories.find((category) => category.id === preferred);
  if (explicit) return explicit;
  return (
    categories.find((category) => category.id === "fit") ??
    categories.find((category) => category.id === "recent") ??
    categories.find((category) => category.items.some((item) => item.key === currentType)) ??
    categories[0] ??
    null
  );
}

/** 把一个类型记到最近使用的前面，去重并截断。 */
export function pushRecent(recent: string[], type: string, limit = LIBRARY_RECENT_LIMIT): string[] {
  return [type, ...recent.filter((key) => key !== type)].slice(0, limit);
}

function lightGlyph(item: LibraryItem): TemplateResult {
  // 灯具图标按品类逐个画：台灯 / 落地灯 / 壁灯以前共用同一张「灯罩 + 光线」，
  // 磁贴上三张一样的图，只能靠底下的字分辨。
  const line = (x1: number, y1: number, x2: number, y2: number, extra = ""): TemplateResult =>
    svg`<line class=${`lib-line${extra ? ` ${extra}` : ""}`} x1=${x1} y1=${y1} x2=${x2} y2=${y2}></line>`;
  const ray = (x1: number, y1: number, x2: number, y2: number): TemplateResult =>
    svg`<line class="fp-light-ray" x1=${x1} y1=${y1} x2=${x2} y2=${y2}></line>`;
  const rays = (radius: number): TemplateResult => svg`
    ${ray(0, -radius, 0, -radius - 0.2)}
    ${ray(radius, 0, radius + 0.2, 0)}
    ${ray(0, radius, 0, radius + 0.2)}
    ${ray(-radius, 0, -radius - 0.2, 0)}`;
  // 从 (cx, y) 往下打的三道光
  const beam = (y: number, cx = 0, spread = 0.3, reach = 0.34): TemplateResult => svg`
    ${ray(cx - spread, y, cx - spread - 0.14, y + reach)}
    ${ray(cx, y, cx, y + reach + 0.06)}
    ${ray(cx + spread, y, cx + spread + 0.14, y + reach)}`;
  // 台灯 / 落地灯：灯罩 + 灯杆 + 底座，落地灯个子高、台灯矮
  const standLamp = (shadeTop: number, shadeBottom: number, half: number): TemplateResult => svg`
    <path class="fp-light-fixture" d=${`M ${-half} ${shadeTop} L ${half} ${shadeTop} L ${half * 0.42} ${shadeBottom} L ${-half * 0.42} ${shadeBottom} Z`}></path>
    ${beam(shadeBottom + 0.06, 0, half * 0.5, 0.18)}
    ${line(0, shadeBottom, 0, 0.8)}
    <rect class="lib-solid" x="-0.26" y="0.8" width="0.52" height="0.1" rx="0.05"></rect>`;
  switch (item.key) {
    case "pendant":
      return svg`
        ${line(0, -0.96, 0, -0.34)}
        <path class="fp-light-fixture" d="M -0.34 -0.34 L 0.34 -0.34 L 0.5 0.14 L -0.5 0.14 Z"></path>
        <circle class="fp-light-fixture-core" cx="0" cy="0.3" r="0.13"></circle>
        ${beam(0.36, 0, 0.26, 0.36)}`;
    case "table-lamp":
      return standLamp(-0.26, 0.12, 0.46);
    case "floor-lamp":
      return standLamp(-0.86, -0.46, 0.46);
    case "wall-lamp":
      return svg`
        ${line(-0.72, -0.9, -0.72, 0.9, "lib-thick")}
        ${line(-0.72, -0.3, -0.1, -0.3)}
        <path class="fp-light-fixture" d="M -0.36 -0.3 L 0.16 -0.3 L 0.28 0.12 L -0.48 0.12 Z"></path>
        ${beam(0.2, -0.1, 0.16, 0.34)}`;
    case "grille-lamp":
      return svg`
        <rect class="fp-light-fixture" x="-0.72" y="-0.24" width="1.44" height="0.48" rx="0.08"></rect>
        ${[-0.47, -0.17, 0.13, 0.43].map((x) => svg`<rect class="lib-hole" x=${x} y="-0.16" width="0.06" height="0.32"></rect>`)}
        ${ray(-0.5, 0.36, -0.62, 0.62)}
        ${ray(0, 0.36, 0, 0.66)}
        ${ray(0.5, 0.36, 0.62, 0.62)}`;
    case "ceiling-fan-lamp":
      return svg`
        ${line(0, 0, -0.62, -0.62, "lib-blade")}
        ${line(0, 0, 0.62, -0.62, "lib-blade")}
        ${line(0, 0, 0.62, 0.62, "lib-blade")}
        ${line(0, 0, -0.62, 0.62, "lib-blade")}
        <circle class="fp-light-fixture" r="0.27"></circle>
        <circle class="fp-light-fixture-core" r="0.11"></circle>`;
    case "magnetic-track":
      return svg`
        ${line(-0.82, -0.6, 0.82, -0.6, "lib-thick")}
        ${[-0.5, 0, 0.5].map((x) => svg`
          ${line(x, -0.6, x, -0.3)}
          <circle class="fp-light-fixture" cx=${x} cy="-0.15" r="0.15"></circle>
          ${beam(0.08, x, 0.1, 0.4)}`)}`;
    case "linear-lamp":
      return svg`
        <rect class="fp-light-fixture" x="-0.8" y="-0.1" width="1.6" height="0.2" rx="0.1"></rect>
        <rect class="fp-light-fixture-core" x="-0.66" y="-0.03" width="1.32" height="0.06" rx="0.03"></rect>
        ${line(-0.86, -0.24, -0.86, 0.24)}
        ${line(0.86, -0.24, 0.86, 0.24)}`;
    case "mirror-lamp":
      return svg`
        <rect class="lib-frame" x="-0.56" y="-0.26" width="1.12" height="1.12" rx="0.1"></rect>
        <rect class="fp-light-fixture" x="-0.66" y="-0.62" width="1.32" height="0.16" rx="0.08"></rect>
        ${[-0.36, 0, 0.36].map((x) => ray(x, -0.4, x, -0.12))}`;
    case "cabinet-lamp":
      return svg`
        ${line(-0.82, -0.52, 0.82, -0.52, "lib-thick")}
        <rect class="fp-light-fixture" x="-0.6" y="-0.42" width="1.2" height="0.14" rx="0.07"></rect>
        ${beam(-0.2, -0.32, 0.02, 0.5)}
        ${beam(-0.2, 0.32, 0.02, 0.5)}`;
    case "floor-guide":
      return svg`
        ${line(-0.36, -0.9, -0.36, 0.9, "lib-thick")}
        <rect class="fp-light-fixture" x="-0.3" y="0.34" width="0.18" height="0.22" rx="0.05"></rect>
        ${ray(-0.06, 0.4, 0.82, 0.14)}
        ${ray(-0.06, 0.47, 0.9, 0.5)}
        ${ray(-0.06, 0.54, 0.64, 0.86)}`;
    case "garden-lamp":
      return svg`
        ${line(0, 0.9, 0, 0.08)}
        ${line(-0.34, 0.9, 0.34, 0.9, "lib-thick")}
        <path class="fp-light-fixture" d="M -0.4 0.12 L 0.4 0.12 L 0.24 -0.36 L -0.24 -0.36 Z"></path>
        <rect class="fp-light-fixture-core" x="-0.14" y="-0.24" width="0.28" height="0.22" rx="0.06"></rect>
        ${ray(-0.5, -0.02, -0.86, -0.14)}
        ${ray(0.5, -0.02, 0.86, -0.14)}`;
    case "monitor-light":
      return svg`
        <rect class="lib-frame" x="-0.7" y="-0.16" width="1.4" height="0.8" rx="0.08"></rect>
        ${line(0, 0.64, 0, 0.84)}
        ${line(-0.3, 0.86, 0.3, 0.86, "lib-thick")}
        <rect class="fp-light-fixture" x="-0.56" y="-0.46" width="1.12" height="0.14" rx="0.07"></rect>
        ${[-0.32, 0, 0.32].map((x) => ray(x, -0.26, x, 0.06))}`;
    case "projection-lamp":
      return svg`
        <rect class="lib-frame" x="-0.72" y="-0.34" width="1.0" height="0.68" rx="0.1"></rect>
        <circle class="fp-light-fixture" cx="0.34" cy="0" r="0.2"></circle>
        <circle class="fp-light-fixture-core" cx="0.34" cy="0" r="0.08"></circle>
        <path class="lib-cone" d="M 0.58 -0.16 L 0.94 -0.52 L 0.94 0.52 L 0.58 0.16 Z"></path>`;
    default:
      break;
  }
  const shape = lightCategory(item.key)?.shape ?? "bulb";
  if (shape === "strip") {
    return svg`<rect class="fp-light-fixture" x="-0.72" y="-0.13" width="1.44" height="0.26" rx="0.13"></rect>
      <rect class="fp-light-fixture-core" x="-0.56" y="-0.035" width="1.12" height="0.07" rx="0.035"></rect>`;
  }
  if (shape === "ring") {
    return svg`<circle class="fp-light-fixture" r="0.44"></circle><circle class="lib-hole" r="0.26"></circle>${rays(0.5)}`;
  }
  if (shape === "panel") {
    return svg`<rect class="fp-light-fixture" x="-0.52" y="-0.42" width="1.04" height="0.84" rx="0.16"></rect>
      <rect class="fp-light-fixture-core" x="-0.36" y="-0.2" width="0.72" height="0.4" rx="0.1"></rect>${rays(0.62)}`;
  }
  if (shape === "bulb") {
    return svg`<path class="fp-light-fixture" d="M 0 -0.66 A 0.4 0.4 0 1 1 -0.28 0.02 L -0.28 0.3 L 0.28 0.3 L 0.28 0.02 A 0.4 0.4 0 1 1 0 -0.66 Z"></path>
      <rect class="fp-light-fixture-core" x="-0.18" y="0.34" width="0.36" height="0.26" rx="0.06"></rect>
      ${rays(0.76)}`;
  }
  if (shape === "spot") {
    return svg`<circle class="fp-light-fixture" r="0.34"></circle><circle class="fp-light-fixture-core" r="0.13"></circle>
      ${beam(0.44, 0, 0.3, 0.38)}`;
  }
  return svg`<circle class="fp-light-fixture" r="0.4"></circle><circle class="fp-light-fixture-core" r="0.15"></circle>${rays(0.46)}`;
}

/**
 * 磁贴上的图形：按目录默认尺寸等比缩放进 -1..1 的视图框，长条形的灯带看起来就是长条形。
 * 分类栏里的图标只有 24~28px，线要更粗一点（bold）才看得清。
 */
export function libraryGlyph(type: string, bold = false): TemplateResult | typeof nothing {
  const item = BY_KEY.get(type);
  if (!item) return nothing;
  if (item.light) {
    return svg`<svg class="lib-symbol" viewBox="-1 -1 2 2" aria-hidden="true">${lightGlyph(item)}</svg>`;
  }
  const [w, d] = item.size;
  const scale = 1.5 / Math.max(w, d, 0.05);
  return svg`<svg class="lib-symbol" viewBox="-1 -1 2 2" aria-hidden="true">${furnitureSymbol(type, 0, 0, w * scale, d * scale, bold ? 0.085 : 0.055)}</svg>`;
}

function formatSize(size: [number, number]): string {
  return `${size[0].toFixed(2).replace(/\.?0+$/, "")} × ${size[1].toFixed(2).replace(/\.?0+$/, "")} m`;
}

function renderTile(item: LibraryItem, active: boolean, handlers: LibraryHandlers): TemplateResult {
  return html`<button
    class=${`lib-tile${active ? " active" : ""}`}
    type="button"
    role="option"
    aria-selected=${active ? "true" : "false"}
    data-type=${item.key}
    title=${`${item.label} · ${formatSize(item.size)}`}
    @click=${() => handlers.onPick(item.key)}
    @pointerdown=${(event: PointerEvent) => handlers.onTilePointerDown(item.key, event)}
  >
    <span class="lib-tile-icon">${libraryGlyph(item.key)}</span>
    <span class="lib-tile-label">${item.label}</span>
  </button>`;
}

/** 方向键在磁贴之间移动焦点：左右一格，上下按首行的列数跳一行。 */
function moveTileFocus(event: KeyboardEvent, horizontal: number, vertical: number): void {
  const grid = (event.currentTarget as HTMLElement);
  const tiles = Array.from(grid.querySelectorAll<HTMLButtonElement>(".lib-tile"));
  const index = tiles.findIndex((tile) => tile === (event.target as HTMLElement).closest(".lib-tile"));
  if (index < 0) return;
  // 列数 = 首行磁贴数（同一 offsetTop）。只在上下移动时数，左右移动用不上。
  const columns = vertical === 0 ? 1 : tiles.filter((tile) => Math.abs(tile.offsetTop - tiles[0].offsetTop) < 2).length || 1;
  const next = tiles[index + horizontal + vertical * columns];
  if (next) {
    event.preventDefault();
    next.focus();
  }
}

export function renderLibrary(state: LibraryState, handlers: LibraryHandlers): TemplateResult {
  const t = (key: TranslationKey, values?: Record<string, string | number>) => localizeLanguage(state.language, key, values);
  const categories = libraryCategories(state);
  const category = resolveCategory(categories, state.category, state.furnitureType);
  const results = searchLibrary(state.query, undefined, state.language);
  const searching = normalizeQuery(state.query).length > 0;
  const items = searching ? results : category?.items ?? [];
  const current = categories.flatMap((entry) => entry.items).find((item) => item.key === state.furnitureType);

  return html`<aside class="library" aria-label=${t("fp_editor.library")}>
    <header class="library-head">
      <span class="library-title">${t("fp_editor.library")}</span>
      <button class="icon-btn" type="button" title=${t("fp_editor.library_exit_title")} aria-label=${t("fp_editor.library_exit_aria")} @click=${() => handlers.onClose()}>
        <ha-icon icon="mdi:close"></ha-icon>
      </button>
    </header>
    <label class="library-search">
      <ha-icon icon="mdi:magnify"></ha-icon>
      <input
        type="text"
        placeholder=${t("fp_editor.library_search_placeholder")}
        aria-label=${t("fp_editor.library_search_aria")}
        autocomplete="off"
        spellcheck="false"
        .value=${state.query}
        @input=${(event: Event) => handlers.onSearch((event.target as HTMLInputElement).value)}
      />
      ${searching
        ? html`<span class="library-count">${t("fp_editor.library_count", { count: items.length })}</span>
            <button class="icon-btn" type="button" title=${t("fp_editor.library_clear_search")} aria-label=${t("fp_editor.library_clear_search")} @click=${() => handlers.onSearch("")}>
              <ha-icon icon="mdi:close"></ha-icon>
            </button>`
        : nothing}
      <button class="icon-btn library-close-inline" type="button" title=${t("fp_editor.library_collapse_title")} aria-label=${t("fp_editor.library_collapse_aria")} @click=${() => handlers.onClose()}>
        <ha-icon icon="mdi:chevron-down"></ha-icon>
      </button>
    </label>
    <div class="library-body">
      <nav class="library-rail" aria-label=${t("fp_editor.library_categories_aria")}>
        ${categories.map((entry) => html`<button
          class=${`lib-cat${category?.id === entry.id && !searching ? " active" : ""}`}
          type="button"
          data-cat=${entry.id}
          title=${entry.label}
          aria-pressed=${category?.id === entry.id && !searching ? "true" : "false"}
          @click=${() => handlers.onCategory(entry.id)}
        >
          <span class="lib-cat-icon">${libraryGlyph(entry.icon, true)}</span>
          <span class="lib-cat-label">${entry.short}</span>
        </button>`)}
      </nav>
      <div
        class="library-grid"
        role="listbox"
        aria-label=${searching ? t("fp_editor.library_results_aria", { count: items.length }) : category?.label ?? t("fp_editor.library_items_fallback")}
        @keydown=${(event: KeyboardEvent) => {
          if (event.key === "ArrowRight") moveTileFocus(event, 1, 0);
          else if (event.key === "ArrowLeft") moveTileFocus(event, -1, 0);
          else if (event.key === "ArrowDown") moveTileFocus(event, 0, 1);
          else if (event.key === "ArrowUp") moveTileFocus(event, 0, -1);
        }}
      >
        ${items.map((item) => renderTile(item, item.key === state.furnitureType, handlers))}
        ${items.length === 0
          ? html`<div class="library-empty">
              ${t("fp_editor.library_empty", { query: state.query.trim() })}<br />
              <span>${t("fp_editor.library_empty_hint")}</span>
            </div>`
          : nothing}
      </div>
    </div>
    <footer class="library-foot">
      ${current
        ? html`<span class="library-current">
            <span class="library-current-icon">${libraryGlyph(current.key)}</span>
            ${current.label}
            <span class="library-current-size">${formatSize(current.size)}</span>
          </span>`
        : nothing}
      <span class="library-tip">${t("fp_editor.library_tip")}</span>
    </footer>
    ${state.dragging
      ? html`<span class="library-ghost" aria-hidden="true"><span class="library-ghost-icon">${libraryGlyph(state.dragging)}</span></span>`
      : nothing}
  </aside>`;
}