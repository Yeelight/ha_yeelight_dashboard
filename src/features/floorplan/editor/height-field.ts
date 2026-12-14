// 编辑器属性面板里的「高度」字段：数值框（步进 0.05m）+「跟随默认」开关。
//
// 门窗的门高 / 窗高 / 窗台高、家具的离地高度 / 自身高度都是这一套交互：
// 开关勾着 = 文档里没有覆盖、按类型默认画；改数值 = 写入覆盖（开关自动弹起）；再勾上 = 清掉覆盖。
// 放在独立模块里，是因为侧栏（side-render）与家具面板（fixture-group）都要用，而两者互相 import 会成环。

import { html, nothing, type TemplateResult } from "lit";
import { localizeLanguage } from "../../../shared/i18n/index";

export type HeightFieldOptions = {
  /** 字段名（"门高" / "离地高度"…） */
  caption: string;
  /** 文档里的覆盖值；null / undefined = 没有覆盖 */
  value: number | null | undefined;
  /** 没有覆盖时按类型默认生效的值（显示在数值框里，开关旁也标出来） */
  fallback: number;
  min: number;
  max: number;
  /** 数值改动（写覆盖）；传 null = 清掉覆盖、跟随默认 */
  apply: (next: number | null) => void;
  /** 悬停说明，可省 */
  tip?: string;
  /** 可选语言代码，缺省中文 */
  language?: string;
};

const STEP_M = 0.05;

/** 数值夹到范围内、保留两位小数；坏值（空串 / NaN）回落到默认值。 */
export function clampHeightInput(raw: string, fallback: number, min: number, max: number): number {
  const parsed = Number(raw);
  const value = Number.isFinite(parsed) ? parsed : fallback;
  return Math.round(Math.min(max, Math.max(min, value)) * 100) / 100;
}

export function heightField(options: HeightFieldOptions): TemplateResult {
  const { caption, value, fallback, min, max, apply } = options;
  const overridden = typeof value === "number" && Number.isFinite(value);
  const shown = overridden ? (value as number) : fallback;
  const onChange = (event: Event) => apply(clampHeightInput((event.target as HTMLInputElement).value, fallback, min, max));
  const onToggle = (event: Event) => {
    const follow = (event.target as HTMLInputElement).checked;
    apply(follow ? null : shown);
  };
  return html`
    <div class="height-row">
      <span class="slider-label">
        ${caption}
        ${options.tip ? html`<span class="height-tip" title=${options.tip}><ha-icon icon="mdi:information-outline"></ha-icon></span>` : nothing}
      </span>
      <input
        class="height-input"
        type="number"
        inputmode="decimal"
        min=${min}
        max=${max}
        step=${STEP_M}
        .value=${shown.toFixed(2)}
        @change=${onChange}
      />
      <span class="unit">${localizeLanguage(options.language, "fp_editor.unit_m")}</span>
      <label class="height-follow" title=${localizeLanguage(options.language, "fp_editor.height_follow_title", { fallback: fallback.toFixed(2) })}>
        <input type="checkbox" ?checked=${!overridden} @change=${onToggle} />
        ${localizeLanguage(options.language, "fp_editor.default")}
      </label>
    </div>
  `;
}
