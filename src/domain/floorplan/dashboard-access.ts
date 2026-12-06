/**
 * 能不能把设置写进仪表盘配置（`lovelace/config/save`）：Home Assistant 只放行管理员，所有者也算管理员。
 * 看板摆位与自然光设置都写在这份配置里，所以非管理员没有「自定义看板」入口，环境面板只做预览。
 * 没拿到用户资料时按可写处理：真存不上会有失败提示，不至于把管理员也拦掉。
 */
export function canWriteDashboardConfig(user: unknown): boolean {
  if (!user || typeof user !== "object") return true;
  const current = user as { is_admin?: unknown; is_owner?: unknown };
  return current.is_admin !== false || current.is_owner === true;
}
