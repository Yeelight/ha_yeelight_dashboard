import type { EN_VIEW } from "../en/view";

export const ZH_VIEW: Record<keyof typeof EN_VIEW, string> = {
  "view.areas":                  "设备",
  "view.environment":                  "环境",
  "view.floorplan":                  "户型图",
  "view.health":                  "健康",
  "view.lighting":                  "灯光",
  "view.media":                  "媒体",
  "view.overview":                  "总览",
  "view.routines":                  "场景",
} as const;
