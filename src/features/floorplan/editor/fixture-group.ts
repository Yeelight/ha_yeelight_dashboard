/**
 * 编辑器侧栏的"选中设备"面板：给家具/设备绑定 HA 实体、切换灯具类型。
 *
 * 设计原则（这是整个户型图"像不像一个产品"的关键）：
 * 1. 候选实体按"与当前房间的关系"分层推荐，而不是把全部实体平铺到一个下拉里。
 *    用户在客厅放了一盏灯，最想绑的就是客厅的灯；跨房间的实体要能找到，但排在后面。
 * 2. 品类决定候选域：灯具只推荐 light/switch，窗帘电机只推荐 cover，
 *    传感器只推荐 sensor/binary_sensor。放一个传感器却看见一堆灯，就是"撕裂感"的来源。
 * 3. 已绑定的实体要"锁定"：同一盏灯绑到两件家具上，在 3D 里会同时点亮两处，
 *    这是真实数据错误，所以候选里标出来并默认不选。
 *
 * 单独成文件的原因：这段逻辑要读 hass.states 与 registry 做实体推荐，
 * 与户型几何无关；混在 side-render 里会让那个文件继续膨胀。
 */
import { html, nothing, type TemplateResult } from "lit";

import { LIGHT_CATALOG, lightCategory } from "../../../domain/floorplan/catalog";
import { tip } from "./tip";
import type { FloorplanDocFurniture } from "../../../domain/floorplan/types";

/** 实体候选项：只取"能被控制"的域，避免列表里塞满 sensor。 */
export type EntityOption = {
  entityId: string;
  name: string;
  domain: string;
  /** 实体所属 HA 区域 id（来自 entity/device registry） */
  areaId: string | null;
  /** 是否易来设备（platform=yeelight_pro 或厂商名含 yeelight/lucore） */
  yeelight: boolean;
  /** 已被户型里另一件家具绑定 */
  takenBy: string | null;
};

/**
 * 会产出"非物理设备"传感器的 HA 内置集成。
 * 这些实体会进 registry、也可能挂 device，但用户不会把"备份管理器状态"摆进客厅。
 */
const SYSTEM_SENSOR_PLATFORMS = new Set(["template", "sun", "backup", "demo", "hue", "google", "openai", "met", "nws", "time_date", "workday", "holiday"]);

/** 可绑定的域。传感器也能绑，但只用来显示（比如温度），不控制。 */
const BINDABLE_DOMAINS = [
  "light",
  "switch",
  "fan",
  "cover",
  "media_player",
  "scene",
  "binary_sensor",
  "sensor",
  "input_boolean",
  // 2026-12 模型库扩到 HA 全部设备品类后补进来的域
  "climate",
  "lock",
  "camera",
  "vacuum",
  "alarm_control_panel",
  "siren",
  "lawn_mower",
  "remote",
  "valve",
  "humidifier",
  "water_heater",
  "button"
];

/** 品类 → 推荐域。候选列表先按这个过滤，再按房间关系排序。 */
const DOMAIN_BY_KIND: Record<string, string[]> = {
  light: ["light", "switch", "scene"],
  cover: ["cover"],
  sensor: ["binary_sensor", "sensor"],
  media: ["media_player"],
  climate: ["climate", "water_heater", "humidifier", "switch"],
  switch: ["switch", "light", "input_boolean", "scene"],
  lock: ["lock"],
  camera: ["camera"],
  vacuum: ["vacuum"],
  alarm: ["alarm_control_panel"],
  siren: ["siren", "switch"],
  mower: ["lawn_mower"],
  valve: ["valve"],
  remote: ["remote", "button"],
  button: ["button", "sensor", "binary_sensor"]
};

/**
 * 品类键 → 推荐域分组的映射键。
 * 覆盖 HA 全部设备品类：窗帘/卷帘/百叶/车库→cover，门锁→lock，摄像头→camera，
 * 扫地机→vacuum，安防面板→alarm，警报器→siren，割草机→lawn_mower，水/气阀→valve，红外→remote。
 */
function kindGroupOf(type: string, isLight: boolean): string {
  if (isLight) return "light";
  if (type === "curtain" || type === "curtain-motor" || type === "curtain-track" || type === "curtain-bot" || type === "blind" || type === "shutter" || type === "garage-opener") return "cover";
  if (type.endsWith("-sensor") || type === "smoke-alarm" || type === "gas-alarm" || type === "energy-monitor" || type === "irrigation-controller") return "sensor";
  if (type === "tv" || type === "speaker" || type === "projector" || type === "smart-panel" || type === "full-screen-panel" || type === "smart-speaker" || type === "smart-display") return "media";
  if (type === "air-conditioner" || type === "ac-companion" || type === "water-heater" || type === "thermostat" || type === "boiler" || type === "radiator" || type === "electric-heater" || type === "oil-heater" || type === "heat-pump" || type === "ac-outdoor" || type === "fan-coil" || type === "bathroom-heater") return "climate";
  if (type === "smart-lock") return "lock";
  if (type === "camera") return "camera";
  if (type === "vacuum" || type === "vacuum-dock") return "vacuum";
  if (type === "alarm-panel") return "alarm";
  if (type === "siren") return "siren";
  if (type === "robot-mower") return "mower";
  if (type === "water-valve" || type === "gas-valve") return "valve";
  if (type === "ir-hub" || type === "intercom") return "remote";
  if (type === "emergency-button" || type === "wireless-switch" || type === "cube-controller" || type === "knob-controller") return "button";
  return "switch";
}

/** 从 hass.states 与 registry 里挑出可绑定实体，并带上区域/归属/占用信息。 */
export function collectEntityOptions(
  hass: { states?: Record<string, { attributes?: Record<string, unknown> }> } | undefined,
  registry?: {
    entities?: Array<{ entity_id: string; area_id?: string | null; device_id?: string | null; platform?: string; disabled_by?: string | null }>;
    devices?: Array<{ id: string; area_id?: string | null; manufacturer?: string | null; model?: string | null; name?: string | null }>;
  },
  /** 当前文档里已被绑定的实体 → 家具 id */
  boundEntities: Map<string, string> = new Map()
): EntityOption[] {
  const states = hass?.states ?? {};
  const entitiesById = new Map((registry?.entities ?? []).map((entity) => [entity.entity_id, entity]));
  const devicesById = new Map((registry?.devices ?? []).map((device) => [device.id, device]));
  const options: EntityOption[] = [];
  for (const [entityId, state] of Object.entries(states)) {
    const domain = entityId.split(".")[0];
    if (!BINDABLE_DOMAINS.includes(domain)) continue;
    const registryEntity = entitiesById.get(entityId);
    if (registryEntity?.disabled_by) continue;
    // 传感器/二进制传感器只收"物理设备"的实体。
    // HA 自己会生成几十个系统 sensor（备份状态、日出日落、模板自动化产出的
    // "已启用定时数"…），它们不是用户能摆进房间的设备；混进来会把真正的
    // 人体传感器淹没，用户要翻三十项才找到想绑的那个。
    // 判据两条：platform 不在系统名单里，且挂在某个设备下。
    // 不能只看 device_id：HA 的 backup 集成也会给自己建 device。
    const deviceId = registryEntity?.device_id ?? null;
    if ((domain === "sensor" || domain === "binary_sensor") && (SYSTEM_SENSOR_PLATFORMS.has(registryEntity?.platform ?? "") || !deviceId)) continue;
    const device = devicesById.get(registryEntity?.device_id ?? "");
    const friendly = state?.attributes?.friendly_name;
    const areaId = registryEntity?.area_id || device?.area_id || null;
    const yeelight =
      registryEntity?.platform === "yeelight_pro" ||
      /\b(yeelight|lucore)\b/i.test([device?.manufacturer, device?.model, device?.name].filter(Boolean).join(" "));
    options.push({
      entityId,
      name: typeof friendly === "string" && friendly.length > 0 ? friendly : entityId,
      domain,
      areaId,
      yeelight,
      takenBy: boundEntities.get(entityId) ?? null
    });
  }
  return options;
}

export type FixtureGroupState = {
  furniture: FloorplanDocFurniture;
  entities: EntityOption[];
  /** 当前楼层里，这件家具所在房间的 HA 区域 id；用于"推荐本房间的实体" */
  roomAreaId: string | null;
  /** 区域名映射，用于显示"客厅 · "前缀 */
  areaNames: Map<string, string>;
  /** 类别级标注字号：家具自己没设时用它做滑杆的起点 */
  labelScale: number;
};

export type FixtureGroupHandlers = {
  onBindEntity: (furnitureId: string, entityId: string) => void;
  onPickLightKind: (furnitureId: string, lightKind: string) => void;
  onDelete: () => void;
  onRename: (name: string) => void;
  onLabelScale: (scale: number) => void;
  onResetSize: () => void;
};

/** 把候选实体分成三档：本房间推荐 / 易来其它 / 其它。同档内按名称排。 */
function rankEntities(state: FixtureGroupState, isLight: boolean): { recommended: EntityOption[]; others: EntityOption[] } {
  const group = kindGroupOf(state.furniture.type, isLight);
  const domains = DOMAIN_BY_KIND[group] ?? BINDABLE_DOMAINS;
  const current = state.furniture.entity;
  const scored = state.entities
    .filter((option) => option.takenBy === null || option.entityId === current)
    .filter((option) => domains.includes(option.domain))
    .map((option) => {
      let score = 0;
      if (option.domain === "light" || option.domain === "cover" || option.domain === "scene") score += 0;
      else score += 1;
      if (option.areaId && option.areaId === state.roomAreaId) score -= 10;
      if (option.yeelight) score -= 3;
      return { option, score };
    })
    .sort((a, b) => a.score - b.score || a.option.name.localeCompare(b.option.name, "zh-CN"));
  const recommended = scored.filter((item) => item.score < 0).map((item) => item.option);
  const others = scored.filter((item) => item.score >= 0).map((item) => item.option);
  return { recommended, others };
}

function renderEntityOption(option: EntityOption, state: FixtureGroupState, current: string | undefined): TemplateResult {
  const prefix = option.areaId && state.areaNames.get(option.areaId) ? `${state.areaNames.get(option.areaId)} · ` : "";
  return html`<option value=${option.entityId} ?selected=${current === option.entityId}>
    ${prefix}${option.name}${option.yeelight ? " ⚡" : ""}（${option.entityId}）
  </option>`;
}

/**
 * 渲染家具/设备的属性面板。
 *
 * 布局：
 * - 顶部一句话说明"这是什么、能绑什么"
 * - 推荐区：本房间的实体（有则显示），直接是几个胶囊按钮，点一下就绑
 * - 全部实体：下拉，按推荐分组用 optgroup 隔开
 * - 灯具类型：只对灯具显示
 */
export function renderFixtureGroup(state: FixtureGroupState, handlers: FixtureGroupHandlers): TemplateResult {
  const { furniture } = state;
  const currentLight = lightCategory(furniture.light ?? (furniture.type.startsWith("light") ? furniture.type : null));
  const isLight = currentLight !== null || Boolean(furniture.light);
  const { recommended, others } = rankEntities(state, isLight);
  const current = state.entities.find((option) => option.entityId === furniture.entity);
  const labelScale = furniture.labelScale ?? state.labelScale;

  return html`
    <section class="group fixture-group">
      <div class="group-title">
        设备
        ${tip(isLight
          ? "绑定的灯会在这里直接控制：开关、亮度、色温、颜色；情景也可以绑，点一下就触发。灯具类型决定 3D 里的外形与安装高度。"
          : "绑定后可以在户型图上直接控制这台设备；不绑定则只作装饰。")}
      </div>

      ${furniture.entity
        ? html`
            <div class="bound-card">
              <div class="bound-name">${current?.name ?? furniture.entity}</div>
              <div class="bound-meta">
                ${current?.areaId && state.areaNames.get(current.areaId) ? state.areaNames.get(current.areaId) : "未分配区域"}
                ${current?.yeelight ? " · 易来" : ""}
              </div>
              <button class="danger" @click=${() => handlers.onBindEntity(furniture.id ?? "", "")}>解除绑定</button>
            </div>
          `
        : recommended.length
          ? html`
              <div class="recommend-label">本房间的设备</div>
              <div class="chips">
                ${recommended.map(
                  (option) => html`
                    <button class="chip" title=${option.entityId} @click=${() => handlers.onBindEntity(furniture.id ?? "", option.entityId)}>
                      ${option.yeelight ? "⚡ " : ""}${option.name}
                    </button>
                  `
                )}
              </div>
            `
          : nothing}

      <label class="field-label">${furniture.entity ? "换一个实体" : "全部实体"}
        <select
          class="entity-picker"
          data-entity-picker
          .value=${furniture.entity ?? ""}
          @change=${(event: Event) => handlers.onBindEntity(furniture.id ?? "", (event.target as HTMLSelectElement).value)}
        >
          <option value="">（不绑定）</option>
          ${recommended.length
            ? html`<optgroup label="本房间 / 易来">${recommended.map((option) => renderEntityOption(option, state, furniture.entity))}</optgroup>`
            : nothing}
          ${others.length
            ? html`<optgroup label="其它">${others.map((option) => renderEntityOption(option, state, furniture.entity))}</optgroup>`
            : nothing}
        </select>
      </label>
      ${!recommended.length && !others.length ? html`<p class="hint">没有可绑定的实体：这个品类对应 HA 里还没有设备。</p>` : nothing}

      <label class="field-label">灯具类型
        <select
          .value=${furniture.light ?? ""}
          @change=${(event: Event) => handlers.onPickLightKind(furniture.id ?? "", (event.target as HTMLSelectElement).value)}
        >
          <option value="">（不是灯具）</option>
          ${LIGHT_CATALOG.map(
            (item) => html`<option value=${item.key} ?selected=${furniture.light === item.key}>${item.label}</option>`
          )}
        </select>
      </label>

      <label class="field-label">名称
        <input
          class="furniture-name"
          .value=${furniture.name ?? ""}
          placeholder="例如：主灯 / 沙发"
          @change=${(event: Event) => handlers.onRename((event.target as HTMLInputElement).value)}
        />
      </label>

      <div class="slider-row">
        <span class="slider-label">标注字号</span>
        <input
          type="range"
          min="0.5"
          max="2.5"
          step="0.05"
          .value=${String(labelScale)}
          @change=${(event: Event) => handlers.onLabelScale(Number((event.target as HTMLInputElement).value))}
        />
        <span class="slider-value">${Math.round(labelScale * 100)}%</span>
      </div>

      <div class="actions-row">
        <button class="subtle grow" @click=${() => handlers.onResetSize()}>恢复默认尺寸${furniture.size ? "" : "（已是默认）"}</button>
        <button class="danger" @click=${() => handlers.onDelete()}>
          <ha-icon icon="mdi:trash-can-outline"></ha-icon>删除
        </button>
      </div>
    </section>
  `;
}
