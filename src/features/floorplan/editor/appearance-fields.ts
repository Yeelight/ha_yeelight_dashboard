// 编辑器侧栏的外观字段：材质下拉、颜色选择、家具分部件样式。
// 纯模板；所有写操作都通过回调走，渲染期不改状态。
//
// 取色器用 change 而不是 input 提交：系统取色面板拖动时 input 每帧都触发，
// 一次调色会往撤销栈里塞几十步，Ctrl+Z 要按到手酸才退回到调色之前。
import { html, nothing, type TemplateResult } from "lit";
import {
  DEFAULT_SLOT_COLORS,
  STYLE_SLOT_LABEL,
  STYLE_SWATCHES,
  SURFACE_MATERIALS,
  SURFACE_MATERIAL_LABEL,
  type FurnitureStyle,
  type SlotStyle,
  type StyleSlot,
  type SurfaceMaterial
} from "../../../domain/floorplan/appearance";
import { furnitureCategory } from "../../../domain/floorplan/catalog";
import { styleSlotsOf } from "../../../domain/floorplan/style-slots";
import { tip } from "./tip";

/** `[值, 文案]` 的有序选项表。 */
export type ChoiceOption = readonly [value: string, label: string];

/** 枚举下拉（材质 / 开启状态）。 */
/** `defaultLabel` 是「没自定义」那一项的说明；不传就只写「默认」。 */
export function choiceField(
  label: string,
  value: string,
  options: ReadonlyArray<ChoiceOption>,
  onPick: (value: string) => void,
  defaultLabel = "默认"
): TemplateResult {
  return html`
    <label class="field-label">${label}
      <select .value=${value} @change=${(event: Event) => onPick((event.target as HTMLSelectElement).value)}>
        ${options.map(
          ([optionValue, optionLabel]) =>
            html`<option value=${optionValue} ?selected=${optionValue === value}>${optionValue === "" ? defaultLabel : optionLabel}</option>`
        )}
      </select>
    </label>
  `;
}

/**
 * 某个部件「没自定义」时实际用的材质：玻璃 / 金属 / 水体跟着槽走，
 * 主体跟着品类目录的 finish 走。只用于下拉里的说明文字，渲染层另有自己的判断。
 */
export function defaultSurfaceLabel(type: string, slot: StyleSlot): string {
  if (slot === "glass") return "透明";
  if (slot === "metal") return "金属";
  if (slot === "water") return "亮面";
  if (slot === "soft") return "布艺";
  if (slot === "accent") return "哑光";
  const finish = furnitureCategory(type).finish ?? "wood";
  if (finish === "wood" || finish === "dark") return "木质";
  if (finish === "soft" || finish === "rug") return "布艺";
  if (finish === "appliance") return "亮面";
  return "哑光";
}

/**
 * 颜色：取色器 + 常用色快选 + 恢复默认。
 *
 * `value` 是文档里的自定义色（没配过是 undefined）；`fallback` 是「默认」实际显示的颜色，
 * 只用于色块与说明文字，不写进文档。
 */
export function colorField(
  label: string,
  value: string | undefined,
  fallback: string,
  onPick: (color: string | null) => void
): TemplateResult {
  const current = value ?? fallback;
  return html`
    <div class="style-part">
      <div class="style-part-title">${label}</div>
      <div class="appearance-row">
        <input
          class="color-well"
          type="color"
          .value=${current}
          title="自定义颜色"
          @change=${(event: Event) => onPick((event.target as HTMLInputElement).value.toLowerCase())}
        />
        <span class="color-value">${value ? value.toUpperCase() : `默认 ${fallback.toUpperCase()}`}</span>
        ${value
          ? html`<button class="link-btn" title="清掉自定义色，回到这种材质的默认色" @click=${() => onPick(null)}>
              恢复默认
            </button>`
          : nothing}
      </div>
      <div class="swatches">
        ${STYLE_SWATCHES.map(
          (swatch) => html`
            <button
              class="swatch${swatch === current ? " on" : ""}"
              style=${`background:${swatch}`}
              title=${swatch.toUpperCase()}
              aria-label=${`选 ${swatch.toUpperCase()}`}
              @click=${() => onPick(swatch)}
            ></button>
          `
        )}
      </div>
    </div>
  `;
}

/** 家具材质下拉的选项：第一项「默认」= 沿用目录给这类家具的表面质感。 */
const MATERIAL_OPTIONS: ReadonlyArray<ChoiceOption> = [
  ["", "默认"],
  ...SURFACE_MATERIALS.map((material) => [material, SURFACE_MATERIAL_LABEL[material]] as const)
];

/**
 * 家具 / 灯具的分部件外观。
 *
 * 只列出这件东西在立体模型里真正用到的材质槽（style-slots.ts）：
 * 沙发给「主体 / 软包」，不摆一个它根本用不上的「水体」。灯具只有一个「灯罩颜色」。
 * 每个部件 = 颜色 + 材质；颜色在平面图和立体图里都生效，材质只是立体图里的表面质感。
 */
export function furnitureStyleEditor(
  type: string,
  style: FurnitureStyle | null | undefined,
  isLight: boolean,
  onChange: (next: FurnitureStyle | null) => void
): TemplateResult {
  const slots: readonly StyleSlot[] = isLight ? ["body"] : styleSlotsOf(type);
  const current = style ?? {};
  const customized = slots.some((slot) => current[slot]);

  /** 改一个部件：传 null 删掉整个部件，传对象只合并给到的键（空值表示删该键）。 */
  const setPart = (slot: StyleSlot, part: SlotStyle | null): void => {
    const next: FurnitureStyle = { ...current };
    if (part && (part.color || part.material)) next[slot] = part;
    else delete next[slot];
    onChange(Object.keys(next).length > 0 ? next : null);
  };
  const setColor = (slot: StyleSlot) => (color: string | null) =>
    setPart(slot, { ...current[slot], color: color ?? undefined });
  const setMaterial = (slot: StyleSlot) => (material: string) =>
    setPart(slot, { ...current[slot], material: (material || undefined) as SurfaceMaterial | undefined });

  return html`
    <section class="group appearance-group" data-appearance>
      <div class="group-title">
        外观
        ${tip("颜色在平面图和立体图里都生效；材质是立体图里的表面质感。不填就是这类家具的默认搭配。")}
      </div>
      ${slots.map((slot) => {
        const name = isLight ? "灯罩" : STYLE_SLOT_LABEL[slot];
        return html`
          ${colorField(`${isLight ? "灯罩颜色" : `${name}颜色`}`, current[slot]?.color, DEFAULT_SLOT_COLORS[slot], setColor(slot))}
          ${isLight
            ? nothing
            : choiceField(
                `${name}材质`,
                current[slot]?.material ?? "",
                MATERIAL_OPTIONS,
                setMaterial(slot),
                `默认（${defaultSurfaceLabel(type, slot)}）`
              )}
        `;
      })}
      ${customized
        ? html`<button class="subtle wide" @click=${() => onChange(null)}>恢复默认外观</button>`
        : nothing}
    </section>
  `;
}
