import type { EN_ACTION } from "../en/action";

export const ZH_ACTION: Record<keyof typeof EN_ACTION, string> = {
  "action.activate":                     "激活",
  "action.more_info":                     "详情",
  "action.open_view":                     "打开页面",
  "action.press":                     "按下",
  "action.turn_off":                     "关闭",
  "action.turn_off_all":                     "关闭全部灯光",
  "action.turn_on":                     "打开",
  "action.install":                     "安装更新",
  "action.enable":                      "启用",
  "action.disable":                     "停用",
  "action.stop":                        "停止",
} as const;
