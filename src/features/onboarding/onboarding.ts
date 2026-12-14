import { LitElement, html, nothing, type PropertyValues, type TemplateResult } from "lit";

import { navigateToNativePath } from "../../domain/actions";
import { onboardingCardStyles } from "./onboarding.styles";
import { cancelColorSchemeSync, scheduleColorSchemeSync } from "../../shared/styles/scheme";
import { localize, type TranslationKey } from "../../shared/i18n/index";
import { loadRegistry, buildRegistryIndex } from "../../domain/home/registry";
import type { HomeAssistant, LovelaceCardConfig } from "../../types";

export const ONBOARDING_TAG = "yeelight-dashboard-onboarding-card";
export const ONBOARDING_DONE_ENTITY = "input_boolean.yl_setup_done";

type OnboardingStepId = "areas" | "lights" | "assign" | "homekit" | "done";

type OnboardingStep = {
  id: OnboardingStepId;
  path?: string;
  /** 实时从 HA 状态推导；undefined = 无法判断，按"未完成"显示。entries 为 config entry 快照，只有第 4 步用。 */
  done: (hass: HomeAssistant, index: ReturnType<typeof buildRegistryIndex>, entries?: ConfigEntrySnapshot[]) => boolean;
};

const STEPS: OnboardingStep[] = [
  {
    id: "areas",
    path: "/config/areas",
    done: (_hass, index) => index.areas.length > 0
  },
  {
    id: "lights",
    path: "/config/integrations/dashboard/add",
    done: (hass, index) =>
      index.entitiesByDomain.get("light")?.some((entityId) => hass.states[entityId] !== undefined) === true
  },
  {
    id: "assign",
    path: "/config/devices",
    // 至少一盏灯已经归入某个区域
    done: (hass, index) =>
      [...index.entitiesByArea.values()]
        .flat()
        .some((entityId) => entityId.startsWith("light.") && hass.states[entityId] !== undefined)
  },
  {
    id: "homekit",
    path: "/config/integrations/integration/homekit",
    // 配对成功的真实信号：homekit config entry 进入 loaded 态（loadConfigEntries 快照）。
    // 快照拉不到时为 undefined，退回"待完成"，用户点完成后由 yl_setup_done 收口。
    done: (_hass, _index, entries) => homekitBridgeLoaded(entries)
  }
];

const TOTAL_STEPS = STEPS.length;

type LovelaceCardElement = HTMLElement & {
  hass?: HomeAssistant;
  setConfig(config: LovelaceCardConfig): void;
  getCardSize(): number;
};

const DONE_STORAGE_KEY = "lucore-onboarding-done-v1";

function readLocalOnboardingDone(): boolean {
  try {
    return window.localStorage.getItem(DONE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeLocalOnboardingDone(done: boolean): void {
  try {
    if (done) window.localStorage.setItem(DONE_STORAGE_KEY, "1");
    else window.localStorage.removeItem(DONE_STORAGE_KEY);
  } catch {
    // 隐私模式下忽略 localStorage 失败，本次会话仍靠组件内存态隐藏。
  }
}

/**
 * 向导是否仍在进行中。
 * - Lucore 环境存在 `input_boolean.yl_setup_done` 时优先以实体状态为准；
 * - 标准 HA 无该实体时以浏览器 localStorage 完成态兜底，避免向导永久无法关闭。
 * 实体数、区域数都不是信号——网关同步进来几十个实体不代表用户做过向导。
 */
export function onboardingPending(hass: HomeAssistant | undefined): boolean {
  const helper = hass?.states?.[ONBOARDING_DONE_ENTITY];
  if (helper !== undefined) return helper.state !== "on";
  return !readLocalOnboardingDone();
}

export type ConfigEntrySnapshot = { domain: string; state: string };

let entriesCache: ConfigEntrySnapshot[] | undefined;
let entriesHass: HomeAssistant | undefined;
let entriesAt = 0;
const ENTRIES_CACHE_TTL_MS = 30_000;

/** 拉 config entry 列表（30s 缓存）；WS 失败按空数组降级，第 4 步退回"待完成"。 */
export async function loadConfigEntries(hass?: HomeAssistant): Promise<ConfigEntrySnapshot[]> {
  if (!hass?.callWS) return [];
  const now = Date.now();
  if (entriesCache && entriesHass === hass && now - entriesAt < ENTRIES_CACHE_TTL_MS) return entriesCache;
  entriesHass = hass;
  entriesAt = now;
  try {
    const entries = await hass.callWS<Array<{ domain?: string; state?: string }>>({ type: "config_entries/get" });
    entriesCache = (Array.isArray(entries) ? entries : []).map((entry) => ({
      domain: String(entry?.domain ?? ""),
      state: String(entry?.state ?? "")
    }));
  } catch {
    entriesCache = [];
  }
  return entriesCache;
}

/** HomeKit bridge 配对成功的真实信号：config entry 已进入 loaded 态。 */
export function homekitBridgeLoaded(entries?: ConfigEntrySnapshot[]): boolean {
  return entries?.some((entry) => entry.domain === "homekit" && entry.state === "loaded") === true;
}

const COLLAPSED_STORAGE_KEY = "lucore-onboarding-collapsed-v1";

/** 本地存储可能被禁用（隐私模式），读写都按"没有记忆"降级，不能让它抛到渲染里。 */
function readCollapsed(): boolean {
  try {
    const stored = window.localStorage.getItem(COLLAPSED_STORAGE_KEY);
    // 默认收起：向导是常驻浮层，展开态会盖住右下角第三列的卡片内容。
    // 收起后只留一枚进度胶囊，既能看见进度，也不挡任何东西。
    if (stored === null) return true;
    return stored === "1";
  } catch {
    // 隐私模式下 localStorage 会抛错，此时按收起处理，同样是为了别挡内容。
    return true;
  }
}

function writeCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(COLLAPSED_STORAGE_KEY, collapsed ? "1" : "0");
  } catch {
    // 忽略：记不住折叠态不影响引导本身。
  }
}

export function buildOnboardingCard(): LovelaceCardConfig {
  // 不带 entities：通用卡片管线靠 entities 决定渲染/编辑，向导卡不走那套。
  // floating：向导卡悬浮在右下角，画布布局不为它留格子。
  return { type: `custom:${ONBOARDING_TAG}`, view_layout: { key: "overview.onboarding", floating: true } };
}

export class YeelightDashboardOnboardingCard extends LitElement implements LovelaceCardElement {
  static override properties = {
    hass: { attribute: false }
  };

  static override styles = onboardingCardStyles;

  hass?: HomeAssistant;
  private index?: ReturnType<typeof buildRegistryIndex>;
  private entries?: ConfigEntrySnapshot[];
  /** 上次渲染依据的步骤结论快照；只有结论变了才 requestUpdate。 */
  private signature = "";
  /** 折叠态记在本地：用户收起来之后不该每次进页面都再展开一遍。 */
  private collapsed = readCollapsed();
  /** 无 yl_setup_done 实体时点完成后的当次会话关闭态（localStorage 不可用时也生效）。 */
  private dismissed = false;

  setConfig(): void {
    // 向导卡没有可配置项；步骤完成态实时推导，不烘焙进 config。
  }


  getCardSize(): number {
    return 4;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // 首帧之前就要有 is-collapsed，否则会先铺开完整面板再收成胶囊，闪一下。
    this.classList.toggle("is-collapsed", this.collapsed);
  }

  protected override updated(): void {
    // 悬浮面板跟着卡面判断浅 / 深色，文字级令牌才用对那一组。
    scheduleColorSchemeSync(this, { darkMode: this.hass?.themes?.darkMode });
  }

  override disconnectedCallback(): void {
    cancelColorSchemeSync(this);
    super.disconnectedCallback();
  }

  protected override willUpdate(changed: PropertyValues): void {
    // 只在 hass 变化时重算。原来每次 willUpdate 都重算并按对象引用比较，而
    // buildRegistryIndex 每次都返回新对象，引用永远不等 → requestUpdate → willUpdate
    // → 再重算……缓存命中时整条链全在微任务里跑，事件循环被饿死，整个仪表盘
    // 卡到只有 30s 缓存过期那次真实网络请求才能喘口气。
    if (changed.has("hass") || !this.index) void this.refreshIndex();
  }

  private async refreshIndex(): Promise<void> {
    const hass = this.hass;
    if (!hass) return;
    const registry = await loadRegistry(hass);
    const index = buildRegistryIndex(hass, registry);
    const entries = await loadConfigEntries(hass);
    if (hass !== this.hass) return;
    // 结论签名：各步是否完成 + config entry 快照。中间对象换了不算变化。
    const signature = JSON.stringify([
      STEPS.map((step) => step.done(hass, index, entries)),
      entries.map((entry) => `${entry.domain}:${entry.state}`)
    ]);
    this.index = index;
    this.entries = entries;
    if (signature !== this.signature) {
      this.signature = signature;
      this.requestUpdate();
    }
  }

  protected override render(): TemplateResult {
    const hass = this.hass;
    if (!hass || this.dismissed || !onboardingPending(hass)) return html`${nothing}`;
    const index = this.index ?? buildRegistryIndex(hass, { areas: [], devices: [], entities: [], floors: [], labels: [] });
    const doneCount = STEPS.filter((step) => step.done(hass, index, this.entries)).length;
    const allDone = doneCount >= TOTAL_STEPS;

    // 收起态与展开态是两套结构：收起态只留一枚胶囊按钮，
    // 展开态才是完整清单。用同一套 DOM 靠 CSS 隐藏会让胶囊里残留标题与进度条。
    if (this.collapsed) {
      return html`
        <div class="sheet">
          <ha-card>
            <button class="pill" type="button" aria-expanded="false" @click=${this.toggleCollapsed}>
              <ha-icon icon=${allDone ? "mdi:check-circle-outline" : "mdi:progress-wrench"}></ha-icon>
              <span class="pill-text">
                <strong>${localize(hass, "onboarding.title")}</strong>
                <small>${localize(hass, "onboarding.progress", { done: doneCount, total: TOTAL_STEPS })}</small>
              </span>
              <ha-icon class="pill-chevron" icon="mdi:chevron-up"></ha-icon>
            </button>
          </ha-card>
        </div>
      `;
    }
    return html`
      <div class="sheet">
        <ha-card>
          <div class="card onboarding">
            <div class="header">
              <div class="header-top">
                <div class="eyebrow">${localize(hass, "onboarding.title")}</div>
                <button
                  class="collapse"
                  type="button"
                  aria-expanded="true"
                  @click=${this.toggleCollapsed}
                >
                  ${localize(hass, "onboarding.collapse")}
                </button>
              </div>
              <div class="intro">${localize(hass, "onboarding.intro")}</div>
              <div class="progress">
                <div class="progress-bar" style="width:${Math.round((doneCount / TOTAL_STEPS) * 100)}%"></div>
              </div>
              <div class="progress-text">
                ${localize(hass, "onboarding.progress", { done: doneCount, total: TOTAL_STEPS })}
              </div>
            </div>
            <ol class="steps">
              ${STEPS.map((step, position) => this.renderStep(step, position, index))}
            </ol>
            <div class="footer">
              <button
                type="button"
                ?disabled=${hass.states?.[ONBOARDING_DONE_ENTITY] !== undefined && !allDone}
                @click=${this.finishSetup}
              >
                ${localize(hass, "onboarding.step.done.action")}
              </button>
            </div>
          </div>
        </ha-card>
      </div>
    `;
  }

  private renderStep(
    step: OnboardingStep,
    position: number,
    index: ReturnType<typeof buildRegistryIndex>
  ): TemplateResult {
    const hass = this.hass!;
    // index 必须由调用方传入：它可能还是兜底空索引（异步 registry 未落地），
    // 用 this.index! 会在首帧抛错并中断整个仪表盘渲染。
    const isDone = step.done(hass, index, this.entries);
    const isCurrent = !isDone && STEPS.slice(0, position).every((s) => s.done(hass, index, this.entries));
    const titleKey = `onboarding.step.${step.id}.title` as TranslationKey;
    const detailKey = `onboarding.step.${step.id}.detail` as TranslationKey;
    const actionKey = `onboarding.step.${step.id}.action` as TranslationKey;

    return html`
      <li class="step ${isDone ? "done" : ""} ${isCurrent ? "current" : ""}" data-step=${step.id}>
        <div class="marker">${isDone ? "✓" : position + 1}</div>
        <div class="body">
          <div class="step-title">${localize(hass, titleKey)}</div>
          <div class="step-detail">${localize(hass, detailKey)}</div>
          <div class="step-status">
            ${localize(hass, isDone ? "onboarding.status.done" : "onboarding.status.todo")}
          </div>
        </div>
        ${step.path && !isDone
          ? html`
              <button class="action" type="button" @click=${() => navigateToNativePath(step.path!)}>
                ${localize(hass, actionKey)}
              </button>
            `
          : nothing}
      </li>
    `;
  }

  private toggleCollapsed = (): void => {
    this.setCollapsed(!this.collapsed);
  };

  private setCollapsed(collapsed: boolean): void {
    if (this.collapsed === collapsed) return;
    this.collapsed = collapsed;
    // 样式表按 :host(.is-collapsed) 切换遮罩与胶囊形态，宿主类名必须一起更新。
    this.classList.toggle("is-collapsed", collapsed);
    writeCollapsed(collapsed);
    this.requestUpdate();
  }

  private async finishSetup(): Promise<void> {
    const hass = this.hass;
    if (!hass) return;
    if (hass.states?.[ONBOARDING_DONE_ENTITY] !== undefined) {
      if (!hass.callService) return;
      await hass.callService("input_boolean", "turn_on", { entity_id: ONBOARDING_DONE_ENTITY });
      return;
    }
    writeLocalOnboardingDone(true);
    this.dismissed = true;
    this.requestUpdate();
  }
}

declare global {
  interface HTMLElementTagNameMap {
    [ONBOARDING_TAG]: YeelightDashboardOnboardingCard;
  }
}
