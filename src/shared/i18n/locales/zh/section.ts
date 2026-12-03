import type { EN_SECTION } from "../en/section";

export const ZH_SECTION: Record<keyof typeof EN_SECTION, string> = {
  "section.cameras":                           "摄像与看护",
  "section.control":                           "控制",
  "section.devices":                           "设备与房间",
  "section.environment":                           "环境",
  "section.health":                           "健康",
  "section.home":                           "家庭",
  "section.lighting":                           "灯光",
  "section.media":                           "媒体",
  "section.native_controls":                           "HA 标准卡片",
  "section.notes":                           "便签与提醒",
  "section.operations":                           "运营",
  "section.quick_actions":                           "快捷执行",
  "section.routines":                           "场景与例程",
  "section.security_presence":                           "安防与在家",
} as const;
