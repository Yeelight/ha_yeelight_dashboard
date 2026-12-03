// 问号提示：把"第一次看一次就够"的说明收进悬浮气泡。
//
// 侧栏原先每条属性底下都压一两段 11~12px 灰字说明，一屏五六组就是七八段文字，
// 真正要调的参数被挤在中间。说明信息本身不删，只改成 hover 才出现。
import { html, type TemplateResult } from "lit";

export function tip(text: string): TemplateResult {
  return html`<span class="tip" title=${text} aria-label=${text}
    ><ha-icon icon="mdi:help-circle-outline"></ha-icon></span
  >`;
}
