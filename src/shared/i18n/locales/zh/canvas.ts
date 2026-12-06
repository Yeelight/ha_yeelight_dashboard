import type { EN_CANVAS } from "../en/canvas";

export const ZH_CANVAS: Record<keyof typeof EN_CANVAS, string> = {
  "canvas.card": "卡片",
  "canvas.empty": "暂未匹配到可展示的卡片。",
  "canvas.layout_controls": "布局控制",
  "canvas.move_card": "移动卡片",
  "canvas.resize_card": "调整卡片尺寸",
  "canvas.studio_title": "布局工作台",
  "canvas.studio_help": "拖动或缩放卡片，改动会保存到仪表盘。",
  "canvas.studio_enter": "调整布局",
  "canvas.studio_done": "完成",
  "canvas.studio_reset": "恢复默认布局",
  "canvas.studio_reset_confirm": "再点一次，确认恢复默认布局",
  "canvas.studio_dirty": "有改动还没保存",
  "canvas.studio_saving": "保存中…",
  "canvas.studio_saved": "已保存到仪表盘",
  "canvas.studio_save_failed": "保存失败：",
  "canvas.studio_offline": "还没有连上 Home Assistant。"
} as const;
