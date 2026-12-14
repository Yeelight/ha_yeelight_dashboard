// 画布右键菜单：数据模型 + 渲染。
//
// 设计参照 Figma / excalidraw / Sweet Home 3D 的右键习惯，固定三段结构：
//   ① 针对当前对象的直接操作（最多 5 项，最常用）
//   ② 属性与关联（需要展开/输入的动作）
//   ③ 编辑器级动作（撤销、视图、标注设置）
// 分段的目的是让"看得见就能改"的东西留在画布上，右栏只放需要持续调整的
// 长表单，避免右栏越堆越长（用户明确要求降低右栏负担）。
import { html, nothing, type TemplateResult } from "lit";

import { doorStateLabel, type DoorState } from "../../../domain/floorplan/appearance";
import { localizeLanguage, type TranslationKey } from "../../../shared/i18n/index";

export type ContextMenuTarget =
  | { kind: "room"; id: string }
  | { kind: "door"; id: string }
  | { kind: "window"; id: string }
  | { kind: "furniture"; id: string }
  | null;

export type ContextMenuItem = {
  label: string;
  /** mdi 图标名；HA 前端已全局注册 ha-icon。 */
  icon?: string;
  /** 菜单项动作 id，panel 侧用 switch 分发。 */
  action: string;
  /** 传给动作的参数（例如区域 id、实体 id）。 */
  value?: string;
  disabled?: boolean;
  danger?: boolean;
  /** 右侧显示的快捷键提示。 */
  hint?: string;
};

export type ContextMenuSection = { title?: string; items: ContextMenuItem[] };

export type ContextMenuState = {
  /** 相对编辑器容器的像素坐标。 */
  x: number;
  y: number;
  target: ContextMenuTarget;
  sections: ContextMenuSection[];
};

/** 菜单项渲染：图标 + 文案 + 快捷键提示；危险项用 error 色。 */
function renderItem(item: ContextMenuItem, onPick: (item: ContextMenuItem) => void): TemplateResult {
  return html`
    <button
      class="context-item${item.danger ? " danger" : ""}"
      ?disabled=${Boolean(item.disabled)}
      @click=${(event: Event) => {
        event.stopPropagation();
        if (!item.disabled) onPick(item);
      }}
    >
      <span class="context-icon">
        ${item.icon ? html`<ha-icon icon=${item.icon}></ha-icon>` : nothing}
      </span>
      <span class="context-label">${item.label}</span>
      ${item.hint ? html`<span class="context-hint">${item.hint}</span>` : nothing}
    </button>
  `;
}

/**
 * 渲染右键菜单。
 *
 * 绝对定位，基准是 `.editor-shell`（它带 position: relative）。坐标由调用方
 * 用 clientX − shellRect.left 折算成容器内坐标，这样侧栏宽度变化、画布滚动都
 * 不会让菜单跑偏；夹边也按容器尺寸算（见 panel 的 openContextMenu）。
 */
export function renderContextMenu(state: ContextMenuState, onPick: (item: ContextMenuItem) => void): TemplateResult {
  return html`
    <div class="context-menu" style=${`left:${state.x}px; top:${state.y}px`} @pointerdown=${(event: PointerEvent) => event.stopPropagation()}>
      ${state.sections
        .filter((section) => section.items.length > 0)
        .map(
          (section, index) => html`
            ${index > 0 ? html`<div class="context-sep"></div>` : nothing}
            ${section.title ? html`<div class="context-title">${section.title}</div>` : nothing}
            ${section.items.map((item) => renderItem(item, onPick))}
          `
        )}
    </div>
  `;
}

/** 房间的右键菜单：改名 / 关联区域 / 地板与墙面 / 复制 / 标注字号 / 删除。 */
export function roomMenu(
  options: {
    areaNames: Array<{ id: string; name: string }>;
    currentArea: string | null;
    hasCopy: boolean;
  },
  language?: string
): ContextMenuSection[] {
  const t = (key: TranslationKey) => localizeLanguage(language, key);
  return [
    {
      title: t("fp_editor.ctx_room"),
      items: [
        { label: t("fp_editor.ctx_rename"), icon: "mdi:rename-box", action: "rename-room" },
        { label: t("fp_editor.ctx_duplicate_room"), icon: "mdi:content-duplicate", action: "duplicate-room", disabled: !options.hasCopy },
        { label: t("fp_editor.ctx_delete_room"), icon: "mdi:delete-outline", action: "delete", danger: true, hint: "Del" }
      ]
    },
    {
      title: t("fp_editor.ctx_link_area"),
      items:
        options.areaNames.length > 0
          ? options.areaNames.slice(0, 8).map((area) => ({
              label: area.name,
              icon: area.id === options.currentArea ? "mdi:check" : "mdi:home-outline",
              action: "assign-area",
              value: area.id
            }))
          : [{ label: t("fp_editor.ctx_no_areas"), action: "noop", disabled: true }]
    },
    {
      title: t("fp_editor.appearance"),
      items: [{ label: t("fp_editor.ctx_floor_wall"), icon: "mdi:texture-box", action: "style-room" }]
    },
    {
      title: t("fp_editor.ctx_label"),
      items: [
        { label: t("fp_editor.ctx_label_bigger"), icon: "mdi:format-size", action: "label-bigger" },
        { label: t("fp_editor.ctx_label_smaller"), icon: "mdi:format-size", action: "label-smaller" },
        { label: t("fp_editor.ctx_label_reset"), icon: "mdi:restore", action: "label-reset" }
      ]
    }
  ];
}

const DOOR_KIND_CYCLE = ["single", "double", "sliding", "opening"] as const;
const DOOR_STATES_ORDER: readonly DoorState[] = ["closed", "ajar", "open"];

function doorStateItems(language?: string): ReadonlyArray<{ value: string; label: string }> {
  return DOOR_STATES_ORDER.map((state) => ({ value: state, label: doorStateLabel(state, language) }));
}

/**
 * 门窗菜单。
 * 门：换门型 / 铰链与开向 / 宽度 / 开启状态 / 颜色与材质 / 绑设备 / 删除。
 * 窗：换窗型 / 宽度 / 颜色与材质 / 绑设备 / 删除。
 */
export function fixtureMenu(
  kind: "door" | "window",
  options: { hasEntity: boolean; doorState?: string; openingKind?: string },
  language?: string
): ContextMenuSection[] {
  const t = (key: TranslationKey) => localizeLanguage(language, key);
  const widthPlus = { label: t("fp_editor.ctx_width_plus"), icon: "mdi:arrow-expand-horizontal", action: "width-plus" };
  const widthMinus = { label: t("fp_editor.ctx_width_minus"), icon: "mdi:arrow-collapse-horizontal", action: "width-minus" };
  const subtype = options.openingKind ?? (kind === "door" ? "single" : "fixed");
  // 门洞不装扇、窗洞不装框：铰链、开向、开启状态、材质颜色都无从谈起
  const bare = subtype === "opening";
  const first =
    kind === "door"
      ? [
          { label: t("fp_editor.ctx_cycle_door"), icon: "mdi:door-closed", action: "cycle-kind" },
          ...(bare
            ? []
            : [
                { label: subtype === "sliding" ? t("fp_editor.ctx_flip_slide") : t("fp_editor.ctx_flip_hinge"), icon: "mdi:swap-horizontal", action: "flip-hinge" },
                // 推拉门沿轨道平移，没有"内开 / 外开"可言
                ...(subtype === "sliding"
                  ? []
                  : [{ label: t("fp_editor.ctx_flip_swing"), icon: "mdi:rotate-left", action: "flip-swing" }])
              ])
        ]
      : [{ label: t("fp_editor.ctx_cycle_window"), icon: "mdi:window-closed-variant", action: "cycle-kind" }];
  const doorState =
    kind === "door" && !bare
      ? [
          {
            title: t("fp_editor.ctx_open_state"),
            items: doorStateItems(language).map((state) => ({
              label: state.label,
              icon: (options.doorState ?? "closed") === state.value ? "mdi:check" : "mdi:circle-small",
              action: "set-door-state",
              value: state.value
            }))
          }
        ]
      : [];
  return [
    {
      title: kind === "door" ? t("fp_editor.tool_door") : t("fp_editor.tool_window"),
      items: [
        ...first,
        widthPlus,
        widthMinus,
        { label: t("fp_editor.ctx_delete"), icon: "mdi:delete-outline", action: "delete", danger: true, hint: "Del" }
      ]
    },
    ...doorState,
    {
      title: t("fp_editor.ctx_props"),
      items: [
        { label: t(options.hasEntity ? "fp_editor.ctx_change_entity" : "fp_editor.ctx_bind_entity"), icon: "mdi:devices", action: "bind-entity" },
        ...(bare ? [] : [{ label: t("fp_editor.ctx_style_fixture"), icon: "mdi:palette-outline", action: "style-fixture" }]),
        { label: t("fp_editor.ctx_label_bigger"), icon: "mdi:format-size", action: "label-bigger" },
        { label: t("fp_editor.ctx_label_smaller"), icon: "mdi:format-size", action: "label-smaller" }
      ]
    }
  ];
}

/** 家具菜单：旋转 / 翻转 / 尺寸复位 / 绑设备 / 删除。 */
export function furnitureMenu(
  options: { hasEntity: boolean; hasCustomSize: boolean },
  language?: string
): ContextMenuSection[] {
  const t = (key: TranslationKey) => localizeLanguage(language, key);
  return [
    {
      title: t("fp_editor.tool_furniture"),
      items: [
        { label: t("fp_editor.ctx_rotate_90"), icon: "mdi:rotate-right", action: "rotate-90" },
        { label: t("fp_editor.ctx_rotate_15"), icon: "mdi:rotate-right", action: "rotate-15" },
        { label: t("fp_editor.ctx_flip_180"), icon: "mdi:flip-horizontal", action: "flip-180" },
        { label: t("fp_editor.ctx_size_reset"), icon: "mdi:restore", action: "size-reset", disabled: !options.hasCustomSize },
        { label: t("fp_editor.ctx_delete"), icon: "mdi:delete-outline", action: "delete", danger: true, hint: "Del" }
      ]
    },
    {
      title: t("fp_editor.ctx_props"),
      items: [
        { label: t(options.hasEntity ? "fp_editor.ctx_change_entity" : "fp_editor.ctx_bind_entity"), icon: "mdi:devices", action: "bind-entity" },
        { label: t("fp_editor.ctx_style_fixture"), icon: "mdi:palette-outline", action: "style-fixture" },
        { label: t("fp_editor.ctx_rename"), icon: "mdi:rename-box", action: "rename-furniture" },
        { label: t("fp_editor.ctx_label_bigger"), icon: "mdi:format-size", action: "label-bigger" },
        { label: t("fp_editor.ctx_label_smaller"), icon: "mdi:format-size", action: "label-smaller" }
      ]
    }
  ];
}

/** 空白处菜单：视图与文档级动作。 */
export function canvasMenu(
  options: {
    canUndo: boolean;
    canRedo: boolean;
    hasSelection: boolean;
    hasRooms: boolean;
  },
  language?: string
): ContextMenuSection[] {
  const t = (key: TranslationKey) => localizeLanguage(language, key);
  return [
    {
      title: t("fp_editor.ctx_view"),
      items: [
        { label: t("fp_editor.ctx_fit_view"), icon: "mdi:fit-to-screen-outline", action: "fit-view", hint: "0" },
        { label: t("fp_editor.ctx_zoom_in"), icon: "mdi:magnify-plus-outline", action: "zoom-in", hint: "+" },
        { label: t("fp_editor.ctx_zoom_out"), icon: "mdi:magnify-minus-outline", action: "zoom-out", hint: "−" }
      ]
    },
    {
      title: t("fp_editor.ctx_edit"),
      items: [
        { label: t("fp_editor.undo"), icon: "mdi:undo", action: "undo", disabled: !options.canUndo, hint: "Ctrl+Z" },
        { label: t("fp_editor.redo"), icon: "mdi:redo", action: "redo", disabled: !options.canRedo, hint: "Ctrl+Shift+Z" },
        { label: t("fp_editor.ctx_select_all"), icon: "mdi:select-all", action: "select-all", disabled: !options.hasRooms },
        { label: t("fp_editor.ctx_clear_selection"), icon: "mdi:close-circle-outline", action: "clear-selection", disabled: !options.hasSelection, hint: "Esc" }
      ]
    }
  ];
}