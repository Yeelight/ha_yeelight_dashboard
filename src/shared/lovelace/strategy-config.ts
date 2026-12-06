/**
 * 仪表盘策略配置的写入通道。
 *
 * 我们的卡片把设置存在 lovelace 配置的 strategy 里（floorplan_widgets、floorplan_environment、
 * layout_overrides）。存盘永远是「读出当前配置 → 只改自己的字段 → 存回」：strategy 里还有很多
 * 别的设置，不能拿一份旧快照整个覆盖。
 */

import type { HomeAssistant } from "../../types";

type HassLike = Pick<HomeAssistant, "callWS" | "panelUrl">;

export class StrategyConfigWriter {
  /** 读—改—写必须串行：两次保存并发时，后一次会拿旧配置当底，把前一次刚写的字段盖掉。 */
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    /** 排到队首时宿主可能已经被卸载，所以每次用时再取 hass。 */
    private readonly hass: () => HassLike | undefined,
    /** 存盘前的一次回调：例如把视图交接记录续期，重建出来的卡片才接得上当前视图。 */
    private readonly beforeSave?: () => void
  ) {}

  /**
   * 把若干字段写回仪表盘配置的 strategy。
   * 传函数时，函数拿到的是队列里刚读到的最新 strategy（用来合并嵌套字段）。
   *
   * 只认 {"strategy": {...}} 这种包裹形式。卡片若是手工加在普通仪表盘里，没有 strategy 可写——
   * 这时宁可抛错让界面提示保存失败，也不能拿一份 strategy 配置把人家整个仪表盘覆盖掉。
   */
  save(fields: Record<string, unknown> | ((strategy: Record<string, unknown>) => Record<string, unknown>)): Promise<void> {
    const run = this.chain.then(async () => {
      const hass = this.hass();
      if (!hass?.callWS) return;
      const urlPath = hass.panelUrl || "yeelight";
      // 这条命令直接返回配置本体（{"strategy": {...}}）；兼容包了一层 config 的形态
      const current = await hass.callWS<Record<string, unknown> | null | undefined>({ type: "lovelace/config", url_path: urlPath });
      const config = (current?.config ?? current) as Record<string, unknown> | null | undefined;
      const strategy = config?.strategy;
      if (!strategy || typeof strategy !== "object" || Array.isArray(strategy)) throw new Error("no strategy config");
      this.beforeSave?.();
      const patch = typeof fields === "function" ? fields(strategy as Record<string, unknown>) : fields;
      await hass.callWS({
        type: "lovelace/config/save",
        url_path: urlPath,
        config: { strategy: { ...(strategy as Record<string, unknown>), ...patch } }
      });
    });
    // 一次失败不能把后面的保存一起带死
    this.chain = run.catch(() => undefined);
    return run;
  }
}
