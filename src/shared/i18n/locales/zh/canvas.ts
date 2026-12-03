import type { EN_CANVAS } from "../en/canvas";

export const ZH_CANVAS: Record<keyof typeof EN_CANVAS, string> = {
  "canvas.card":                        "卡片",
  "canvas.copied_layout":                        "布局 JSON 已复制。请打开策略编辑器并导入已复制的画布布局。",
  "canvas.copy_failed":                        "无法访问剪贴板。请展开覆盖 JSON 后手动复制。",
  "canvas.copy_layout":                        "复制布局 JSON",
  "canvas.empty":                        "暂未匹配到可展示的卡片。",
  "canvas.layout_controls":                        "布局控制",
  "canvas.move_card":                        "移动卡片",
  "canvas.overrides":                        "覆盖 JSON",
  "canvas.resize_card":                        "调整卡片尺寸",
  "canvas.studio_help":                        "在这里拖拽或缩放卡片，复制布局后到仪表盘策略编辑器中导入。",
  "canvas.studio_title":                        "布局工作台",
} as const;
