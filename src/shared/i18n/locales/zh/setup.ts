import type { EN_SETUP } from "../en/setup";

export const ZH_SETUP: Record<keyof typeof EN_SETUP, string> = {
  "setup.areas":                        "设置区域并分配设备",
  "setup.discovered":                        "查看已发现的局域网设备",
  "setup.gateway":                        "添加 Lucore Gateway",
  "setup.intro":                        "完成下面的步骤后，仪表盘会自动填充真实设备和状态。",
  "setup.section_title":                        "开始使用",
  "setup.title":                        "还没有可显示的设备",
  "setup.why_empty":                        "为什么是空的？",
  "setup.why_empty_detail":                        "此仪表盘默认只显示易来设备或已分配到区域的实体。添加网关或分配区域后，这里会自动出现设备。",
} as const;
