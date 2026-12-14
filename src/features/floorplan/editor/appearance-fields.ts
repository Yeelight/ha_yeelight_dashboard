// 编辑器侧栏的外观字段：材质下拉、颜色选择、家具分部件样式。
// 纯模板；所有写操作都通过回调走，渲染期不改状态。
//
// 取色器用 change 而不是 input 提交：系统取色面板拖动时 input 每帧都触发，
// 一次调色会往撤销栈里塞几十步，Ctrl+Z 要按到手酸才退回到调色之前。
import { html, nothing, type TemplateResult } from "lit";
import {
  DEFAULT_SLOT_COLORS,
  STYLE_SWATCHES,
  SURFACE_MATERIALS,
  styleSlotLabel,
  surfaceMaterialLabel,
  type FurnitureStyle,
  type SlotStyle,
  type StyleSlot,
  type SurfaceMaterial
} from "../../../domain/floorplan/appearance";
import { furnitureCategory } from "../../../domain/floorplan/catalog";
import { styleSlotsOf } from "../../../domain/floorplan/style-slots";
import { localizeLanguage } from "../../../shared/i18n/index";
import { tip } from "./tip";

/** `[值, 文案]` 的有序选项表。 */
export type ChoiceOption = readonly [value: string, label: string];

/** 枚举下拉（材质 / 开启状态）。 */
export function choiceField(
  label: string,
  value: string,
  options: ReadonlyArray<ChoiceOption>,
  onPick: (value: string) => void,
  defaultLabel?: string,
  language?: string
): TemplateResult {
  const fallbackLabel = defaultLabel ?? localizeLanguage(language, "fp_editor.default");
  return html`
    <label class="field-label">${label}
      <select .value=${value} @change=${(event: Event) => onPick((event.target as HTMLSelectElement).value)}>
        ${options.map(
          ([optionValue, optionLabel]) =>
            html`<option value=${optionValue} ?selected=${optionValue === value}>${optionValue === "" ? fallbackLabel : optionLabel}</option>`
        )}
      </select>
    </label>
  `;
}

/**
 * 某个部件「没自定义」时实际用的材质。
 */
export function defaultSurfaceLabel(type: string, slot: StyleSlot, language?: string): string {
  const surface = (m: SurfaceMaterial) => surfaceMaterialLabel(m, language);
  if (slot === "glass") return surface("glass");
  if (slot === "metal") return surface("metal");
  if (slot === "water") return surface("gloss");
  if (slot === "soft") return surface("fabric");
  if (slot === "accent") return surface("matte");
  const finish = furnitureCategory(type).finish ?? "wood";
  if (finish === "wood" || finish === "dark") return surface("wood");
  if (finish === "soft" || finish === "rug") return surface("fabric");
  if (finish === "appliance") return surface("gloss");
  return surface("matte");
}

/**
 * 颜色：取色器 + 常用色快选 + 恢复默认。
 */
export function colorField(
  label: string,
  value: string | undefined,
  fallback: string,
  onPick: (color: string | null) => void,
  language?: string
): TemplateResult {
  const t = (key: Parameters<typeof localizeLanguage>[1], vals?: Record<string, string | number>) =>
    localizeLanguage(language, key, vals);
  const current = value ?? fallback;
  return html`
    <div class="style-part">
      <div class="style-part-title">${label}</div>
      <div class="appearance-row">
        <input
          class="color-well"
          type="color"
          .value=${current}
          title=${t("fp_editor.custom_color")}
          @change=${(event: Event) => onPick((event.target as HTMLInputElement).value.toLowerCase())}
        />
        <span class="color-value">${value ? value.toUpperCase() : t("fp_editor.default_color_val", { color: fallback.toUpperCase() })}</span>
        ${value
          ? html`<button class="link-btn" title=${t("fp_editor.reset_color_title")} @click=${() => onPick(null)}>
              ${t("fp_editor.reset_default")}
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
              aria-label=${t("fp_editor.pick_color_aria", { color: swatch.toUpperCase() })}
              @click=${() => onPick(swatch)}
            ></button>
          `
        )}
      </div>
    </div>
  `;
}

function materialOptions(language?: string): ReadonlyArray<ChoiceOption> {
  return [
    ["", localizeLanguage(language, "fp_editor.default")],
    ...SURFACE_MATERIALS.map((material) => [material, surfaceMaterialLabel(material, language)] as const)
  ];
}

/**
 * 家具 / 灯具的分部件外观。
 */
export function furnitureStyleEditor(
  type: string,
  style: FurnitureStyle | null | undefined,
  isLight: boolean,
  onChange: (next: FurnitureStyle | null) => void,
  language?: string
): TemplateResult {
  const t = (key: Parameters<typeof localizeLanguage>[1], vals?: Record<string, string | number>) =>
    localizeLanguage(language, key, vals);
  const slots: readonly StyleSlot[] = isLight ? ["body"] : styleSlotsOf(type);
  const current = style ?? {};
  const customized = slots.some((slot) => current[slot]);
  const options = materialOptions(language);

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
        ${t("fp_editor.appearance")}
        ${tip(t("fp_editor.appearance_tip"))}
      </div>
      ${slots.map((slot) => {
        const name = isLight ? t("fp_editor.lampshade") : styleSlotLabel(slot, language);
        return html`
          ${colorField(
            isLight ? t("fp_editor.lampshade_color") : t("fp_editor.slot_color", { slot: name }),
            current[slot]?.color,
            DEFAULT_SLOT_COLORS[slot],
            setColor(slot),
            language
          )}
          ${isLight
            ? nothing
            : choiceField(
                t("fp_editor.slot_material", { slot: name }),
                current[slot]?.material ?? "",
                options,
                setMaterial(slot),
                t("fp_editor.default_with_val", { value: defaultSurfaceLabel(type, slot, language) }),
                language
              )}
        `;
      })}
      ${customized
        ? html`<button class="subtle wide" @click=${() => onChange(null)}>${t("fp_editor.reset_appearance")}</button>`
        : nothing}
    </section>
  `;
}
