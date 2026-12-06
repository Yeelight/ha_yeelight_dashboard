import type { EN_SECTION } from "../en/section";

export const ZH_SECTION: Record<keyof typeof EN_SECTION, string> = {
  "section.cameras":           "摄像头",
  "section.control":           "常用控制",
  "section.devices":           "设备与房间",
  "section.environment":       "环境",
  "section.health":            "设备健康",
  "section.home":              "家庭",
  "section.lighting":          "灯光",
  "section.media":             "媒体",
  "section.native_controls":   "更多控制",
  "section.notes":             "便签",
  "section.operations":        "场景与提醒",
  "section.quick_actions":     "快捷执行",
  "section.routines":          "场景",
  "section.security_presence": "安防与人员",
} as const;
