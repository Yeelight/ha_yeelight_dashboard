// 画布右键菜单：数据模型 + 渲染。
//
// 设计参照 Figma / excalidraw / Sweet Home 3D 的右键习惯，固定三段结构：
//   ① 针对当前对象的直接操作（最多 5 项，最常用）
//   ② 属性与关联（需要展开/输入的动作）
//   ③ 编辑器级动作（撤销、视图、标注设置）
// 分段的目的是让"看得见就能改"的东西留在画布上，右栏只放需要持续调整的
// 长表单，避免右栏越堆越长（用户明确要求降低右栏负担）。
import { html, nothing, type TemplateResult } from "lit";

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
export function roomMenu(options: {
  areaNames: Array<{ id: string; name: string }>;
  currentArea: string | null;
  hasCopy: boolean;
}): ContextMenuSection[] {
  return [
    {
      title: "房间",
      items: [
        { label: "重命名", icon: "mdi:rename-box", action: "rename-room" },
        { label: "复制一间", icon: "mdi:content-duplicate", action: "duplicate-room", disabled: !options.hasCopy },
        { label: "删除房间", icon: "mdi:delete-outline", action: "delete", danger: true, hint: "Del" }
      ]
    },
    {
      title: "关联 区域",
      items:
        options.areaNames.length > 0
          ? options.areaNames.slice(0, 8).map((area) => ({
              label: area.name,
              icon: area.id === options.currentArea ? "mdi:check" : "mdi:home-outline",
              action: "assign-area",
              value: area.id
            }))
          : [{ label: "还没有 区域", action: "noop", disabled: true }]
    },
    {
      title: "外观",
      items: [{ label: "地板与墙面…", icon: "mdi:texture-box", action: "style-room" }]
    },
    {
      title: "标注",
      items: [
        { label: "标注字号 +", icon: "mdi:format-size", action: "label-bigger" },
        { label: "标注字号 −", icon: "mdi:format-size", action: "label-smaller" },
        { label: "重置标注字号", icon: "mdi:restore", action: "label-reset" }
      ]
    }
  ];
}

const DOOR_KIND_CYCLE = ["single", "double", "sliding", "opening"] as const;
const DOOR_STATE_ITEMS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "closed", label: "关闭" },
  { value: "ajar", label: "半开" },
  { value: "open", label: "全开" }
];

/**
 * 门窗菜单。
 * 门：换门型 / 铰链与开向 / 宽度 / 开启状态 / 颜色与材质 / 绑设备 / 删除。
 * 窗：换窗型 / 宽度 / 颜色与材质 / 绑设备 / 删除。
 */
export function fixtureMenu(
  kind: "door" | "window",
  options: { hasEntity: boolean; doorState?: string; openingKind?: string }
): ContextMenuSection[] {
  const widthPlus = { label: "宽度 +10cm", icon: "mdi:arrow-expand-horizontal", action: "width-plus" };
  const widthMinus = { label: "宽度 −10cm", icon: "mdi:arrow-collapse-horizontal", action: "width-minus" };
  const subtype = options.openingKind ?? (kind === "door" ? "single" : "fixed");
  // 门洞不装扇、窗洞不装框：铰链、开向、开启状态、材质颜色都无从谈起
  const bare = subtype === "opening";
  const first =
    kind === "door"
      ? [
          { label: "换门型", icon: "mdi:door-closed", action: "cycle-kind" },
          ...(bare
            ? []
            : [
                { label: subtype === "sliding" ? "停靠端换边" : "铰链换边", icon: "mdi:swap-horizontal", action: "flip-hinge" },
                // 推拉门沿轨道平移，没有"内开 / 外开"可言
                ...(subtype === "sliding"
                  ? []
                  : [{ label: "开向翻转（内/外开）", icon: "mdi:rotate-left", action: "flip-swing" }])
              ])
        ]
      : [{ label: "换窗型", icon: "mdi:window-closed-variant", action: "cycle-kind" }];
  const doorState =
    kind === "door" && !bare
      ? [
          {
            title: "开启",
            items: DOOR_STATE_ITEMS.map((state) => ({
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
      title: kind === "door" ? "门" : "窗",
      items: [
        ...first,
        widthPlus,
        widthMinus,
        { label: "删除", icon: "mdi:delete-outline", action: "delete", danger: true, hint: "Del" }
      ]
    },
    ...doorState,
    {
      title: "属性",
      items: [
        { label: options.hasEntity ? "更换绑定设备…" : "绑定设备…", icon: "mdi:devices", action: "bind-entity" },
        ...(bare ? [] : [{ label: "颜色与材质…", icon: "mdi:palette-outline", action: "style-fixture" }]),
        { label: "标注字号 +", icon: "mdi:format-size", action: "label-bigger" },
        { label: "标注字号 −", icon: "mdi:format-size", action: "label-smaller" }
      ]
    }
  ];
}

/** 家具菜单：旋转 / 翻转 / 尺寸复位 / 绑设备 / 删除。 */
export function furnitureMenu(options: { hasEntity: boolean; hasCustomSize: boolean }): ContextMenuSection[] {
  return [
    {
      title: "家具",
      items: [
        { label: "旋转 90°", icon: "mdi:rotate-right", action: "rotate-90" },
        { label: "旋转 15°", icon: "mdi:rotate-right", action: "rotate-15" },
        { label: "翻转朝向", icon: "mdi:flip-horizontal", action: "flip-180" },
        { label: "尺寸复位", icon: "mdi:restore", action: "size-reset", disabled: !options.hasCustomSize },
        { label: "删除", icon: "mdi:delete-outline", action: "delete", danger: true, hint: "Del" }
      ]
    },
    {
      title: "属性",
      items: [
        { label: options.hasEntity ? "更换绑定设备…" : "绑定设备…", icon: "mdi:devices", action: "bind-entity" },
        { label: "颜色与材质…", icon: "mdi:palette-outline", action: "style-fixture" },
        { label: "重命名", icon: "mdi:rename-box", action: "rename-furniture" },
        { label: "标注字号 +", icon: "mdi:format-size", action: "label-bigger" },
        { label: "标注字号 −", icon: "mdi:format-size", action: "label-smaller" }
      ]
    }
  ];
}

/** 空白处菜单：视图与文档级动作。 */
export function canvasMenu(options: {
  canUndo: boolean;
  canRedo: boolean;
  hasSelection: boolean;
  hasRooms: boolean;
}): ContextMenuSection[] {
  return [
    {
      title: "视图",
      items: [
        { label: "适配视图", icon: "mdi:fit-to-screen-outline", action: "fit-view", hint: "0" },
        { label: "放大", icon: "mdi:magnify-plus-outline", action: "zoom-in", hint: "+" },
        { label: "缩小", icon: "mdi:magnify-minus-outline", action: "zoom-out", hint: "−" }
      ]
    },
    {
      title: "编辑",
      items: [
        { label: "撤销", icon: "mdi:undo", action: "undo", disabled: !options.canUndo, hint: "Ctrl+Z" },
        { label: "重做", icon: "mdi:redo", action: "redo", disabled: !options.canRedo, hint: "Ctrl+Shift+Z" },
        { label: "全选", icon: "mdi:select-all", action: "select-all", disabled: !options.hasRooms },
        { label: "取消选择", icon: "mdi:close-circle-outline", action: "clear-selection", disabled: !options.hasSelection, hint: "Esc" }
      ]
    }
  ];
}
