import { html, nothing, type TemplateResult } from "lit";

import { entityStateText, localize, relativeTime } from "../../../shared/i18n/index";
import { actionLabel, callEntityService, fireMoreInfo, type EntityAction } from "../../../domain/actions";
import type { HomeAssistant, NormalizedEntity } from "../types";

export type EntityTileHost = HTMLElement & {
  runEntityAction(entity: NormalizedEntity, action: EntityAction): Promise<void>;
};

export type EntityTileOptions = {
  /** 进阶档：在状态后面用小字带上亮度 / 色温 / 效果读数。 */
  detailed?: boolean;
  /** 设备行：状态后面带上厂商 型号（设备注册表里有才出现）。 */
  showDevice?: boolean;
  /** 行尾的附加动作（自动化启停、更新安装等），点开详情的整行按钮保持不变。 */
  trailing?: (entity: NormalizedEntity) => TemplateResult | typeof nothing;
  /** 调用方算好的第二行读数（上次触发 / 上次激活等），有值时压过亮度与厂商型号。 */
  reading?: string;
  /** 需要留意的行（未锁的门、触发的报警）：状态圆和状态文字走警示色；不传就是普通行。 */
  tone?: "warn" | "danger" | "";
};

/**
 * 实体行 / 磁贴，结构对齐 HA 的 ha-tile：
 * 40px 状态圆 + 名称（14px/500）+ 状态（12px muted），右侧 chevron，整行点开详情。
 * 有可执行动作（灯/开关/风扇的开关、场景的启动…）时状态圆本身就是动作按钮，不再放整宽按钮。
 */
type TileClassName = "entity-tile" | "entity-row" | "device-row";

/** 不带动作（只读列表）时宿主不需要 runEntityAction。 */
export function renderEntityTile(host: HTMLElement, hass: HomeAssistant | undefined, entity: NormalizedEntity, action: "", className: TileClassName, options?: EntityTileOptions): TemplateResult;
export function renderEntityTile(host: EntityTileHost, hass: HomeAssistant | undefined, entity: NormalizedEntity, action: EntityAction | "", className: TileClassName, options?: EntityTileOptions): TemplateResult;
export function renderEntityTile(
  host: EntityTileHost | HTMLElement,
  hass: HomeAssistant | undefined,
  entity: NormalizedEntity,
  action: EntityAction | "",
  className: TileClassName,
  options: EntityTileOptions = {}
): TemplateResult {
  const run = (): void => {
    if (!action || !("runEntityAction" in host)) return;
    void host.runEntityAction(entity, action);
  };
  // 场景、按钮这类没有状态文案的实体，用动作文案告诉用户状态圆按下会发生什么；
  // 调用方已经给了第二行读数（「上次激活 1 小时前」）时不再补动作文案，否则读成「激活 · 上次激活 1 小时前」。
  const stateText = entityStateText(hass, entity) || (action && !options.reading ? actionLabel(hass, entity, action) : "");
  const reading = options.reading ?? (options.detailed ? lightReading(hass, entity) : options.showDevice ? deviceLabel(entity) : "");
  const trailing = options.trailing?.(entity) ?? nothing;
  const icon = html`<ha-icon .icon=${entity.icon}></ha-icon>`;
  return html`
    <div
      class=${`${className} domain-${entity.domain} ${entity.state === "on" ? "active" : ""} ${entity.available ? "" : "muted"}${options.tone ? ` attention ${options.tone}` : ""}${trailing !== nothing ? " has-trailing" : ""}`}
      style=${lightColorStyle(entity) || nothing}
    >
      ${action
        ? html`<button
            class="tile-icon chip-action"
            type="button"
            ?disabled=${!entity.available || entity.readOnly}
            aria-label=${`${entity.name} · ${actionLabel(hass, entity, action)}`}
            @click=${run}
          >
            ${icon}
          </button>`
        : html`<div class="tile-icon">${icon}</div>`}
      <button
        class=${`entity-main ${className === "entity-tile" ? "entity-tile-main" : "entity-row-main"}`}
        type="button"
        aria-label=${`${entity.name} · ${localize(hass, "action.more_info")}`}
        @click=${() => fireMoreInfo(host, entity.entityId)}
      >
        <span>
          <strong>${entity.name}</strong>
          ${stateText || reading
            ? html`<small>
                ${stateText ? html`<span class="tile-state">${stateText}</span>` : nothing}
                ${reading ? html`<em class="tile-reading">${reading}</em>` : nothing}
              </small>`
            : nothing}
        </span>
        <ha-icon class="tile-chevron" .icon=${"mdi:chevron-right"}></ha-icon>
      </button>
      ${trailing}
    </div>
  `;
}

/** 彩色灯亮着时，状态圆直接用灯当前的 RGB 着色（行内变量压过 .active.domain-light 的主题色）。 */
export function lightColorStyle(entity: NormalizedEntity): string {
  if (entity.domain !== "light" || entity.state !== "on") return "";
  const rgb = entity.attributes.rgb_color;
  if (!Array.isArray(rgb) || rgb.length < 3 || !rgb.slice(0, 3).every((value) => typeof value === "number" && Number.isFinite(value))) return "";
  const [r, g, b] = rgb.slice(0, 3) as [number, number, number];
  // 接近白光就不着色：白光行用主题色比灰白圆更好认。
  if (Math.max(r, g, b) - Math.min(r, g, b) <= 24) return "";
  return `--yd-state-color: rgb(${r}, ${g}, ${b}); --yd-state-fill: rgb(${r} ${g} ${b} / 22%); --yd-state-ink: rgb(${r} ${g} ${b});`;
}

/** 设备行的副标题：厂商 型号（设备注册表里有才出现）。 */
function deviceLabel(entity: NormalizedEntity): string {
  return [entity.manufacturer, entity.model].filter(Boolean).join(" ");
}

/** 进阶档的行内读数：亮度百分比 / 色温 K / 效果名；只在灯亮着且有值时出现。 */
export function lightReading(_hass: HomeAssistant | undefined, entity: NormalizedEntity): string {
  if (entity.domain !== "light" || entity.state !== "on") return "";
  const brightness = entity.attributes.brightness;
  const colorTemp = entity.attributes.color_temp_kelvin ?? entity.attributes.color_temp;
  const parts: string[] = [];
  if (typeof brightness === "number" && Number.isFinite(brightness)) {
    parts.push(`${Math.round((brightness / 255) * 100)}%`);
  }
  if (typeof colorTemp === "number" && Number.isFinite(colorTemp)) {
    const kelvin = entity.attributes.color_temp_kelvin === undefined ? Math.round(1000000 / colorTemp) : Math.round(colorTemp);
    // 色温模式下才报色温；RGB 灯也会带 color_temp 字段，但那不是当前用的值。
    if (kelvin > 0 && isColorTempMode(entity)) parts.push(`${kelvin} K`);
  }
  const effect = entity.attributes.effect;
  if (typeof effect === "string" && effect && effect !== "none" && effect !== "no_effect") parts.push(effect);
  return parts.join(" · ");
}

function isColorTempMode(entity: NormalizedEntity): boolean {
  const mode = entity.attributes.color_mode;
  return mode === undefined || mode === "color_temp" || mode === "xy";
}

/** 实体行渲染器：卡内各分区把行交给宿主渲染（宿主决定动作与样式），附加选项由分区自己补。 */
export type EntityRowRenderer = (entity: NormalizedEntity, options?: EntityTileOptions) => TemplateResult;

/**
 * 例程行的第二行读数：自动化 / 脚本报「上次触发」，场景报设备数与「上次激活」。
 * last_triggered 为空（从没跑过）就不显示这一段，不写「从未」。
 */
export function routineReading(hass: HomeAssistant | undefined, entity: NormalizedEntity): string {
  const parts: string[] = [];
  if (entity.domain === "scene") {
    const devices = Array.isArray(entity.attributes.entity_id_list) ? entity.attributes.entity_id_list.length : 0;
    if (devices) parts.push(localize(hass, "label.scene_device_count", { count: devices }));
    const activated = relativeTime(hass, entity.lastChanged);
    if (activated) parts.push(localize(hass, "label.last_activated", { time: activated }));
    return parts.join(" · ");
  }
  if (entity.domain !== "automation" && entity.domain !== "script") return "";
  const triggered = relativeTime(hass, typeof entity.attributes.last_triggered === "string" ? entity.attributes.last_triggered : undefined);
  return triggered ? localize(hass, "label.last_triggered", { time: triggered }) : "";
}

/**
 * 例程行的行尾动作：自动化给「停用 / 启用」开关，脚本运行中给「停止」。
 * 点整行仍然是打开详情；这里只做一键启停。
 */
export function routineTrailing(host: HTMLElement, hass: HomeAssistant | undefined): (entity: NormalizedEntity) => TemplateResult | typeof nothing {
  return (entity) => {
    if (entity.domain === "automation" && entity.available) {
      const enabled = entity.state !== "off";
      return tileAction(host, hass, entity, { domain: "automation", service: enabled ? "turn_off" : "turn_on" }, localize(hass, enabled ? "action.disable" : "action.enable"));
    }
    if (entity.domain === "script" && entity.state === "on") {
      return tileAction(host, hass, entity, { domain: "script", service: "turn_off" }, localize(hass, "action.stop"));
    }
    return nothing;
  };
}

/** 更新行的行尾动作：有可用更新且支持安装时给「安装更新」；正在安装时显示「安装中…」并禁用。 */
export function updateTrailing(host: HTMLElement, hass: HomeAssistant | undefined): (entity: NormalizedEntity) => TemplateResult | typeof nothing {
  return (entity) => {
    if (entity.domain !== "update" || entity.state !== "on") return nothing;
    if (entity.attributes.in_progress) return html`<span class="tile-action tile-action-state">${localize(hass, "label.update_installing")}</span>`;
    const features = Number(entity.attributes.supported_features);
    if (!(features & 1)) return nothing;
    return tileAction(host, hass, entity, { domain: "update", service: "install" }, localize(hass, "action.install"));
  };
}

function tileAction(host: HTMLElement, hass: HomeAssistant | undefined, entity: NormalizedEntity, spec: { domain: string; service: string }, label: string): TemplateResult {
  const run = async (): Promise<void> => {
    try {
      await callEntityService(hass, entity.entityId, spec);
    } catch {
      // 服务调用失败（不在线、实体不可用）就退回 HA 自己的详情弹框，让用户在那里看到原因。
      fireMoreInfo(host, entity.entityId);
    }
  };
  return html`<button class="tile-action" type="button" aria-label=${`${entity.name} · ${label}`} @click=${run}>${label}</button>`;
}
