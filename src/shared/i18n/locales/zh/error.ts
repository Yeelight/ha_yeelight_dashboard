import type { EN_ERROR } from "../en/error";

export const ZH_ERROR: Record<keyof typeof EN_ERROR, string> = {
  "error.entity_missing":                          "实体不存在。",
  "error.entity_unavailable":                          "实体当前不可写。",
  "error.not_connected":                          "Home Assistant 未连接。",
  "error.unsupported_action":                          "该实体不支持此操作。",
} as const;
