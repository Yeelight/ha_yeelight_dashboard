/**
 * 编辑器侧栏的"选中设备"面板：给家具/设备/门窗绑定 HA 实体、切换灯具类型。
 *
 * 设计原则（这是整个户型图"像不像一个产品"的关键）：
 * 1. 候选实体按"与当前房间的关系"分层推荐，而不是把全部实体平铺到一个下拉里。
 *    用户在客厅放了一盏灯，最想绑的就是客厅的灯；跨房间的实体要能找到，但排在后面。
 * 2. 品类决定**推荐**域，而不是**允许**域：灯具先推 light/switch，窗帘电机先推 cover。
 *    但任何 HA 实体都能绑——天气、摄像头、能源表、日历，摆进户型图都是合法需求，
 *    白名单永远追不上 HA 的集成数量。所以品类外的域只是排在后面，不被丢弃。
 * 3. 已绑定的实体要"锁定"：同一盏灯绑到两件家具上，在 3D 里会同时点亮两处，
 *    这是真实数据错误，所以候选里标出来并默认不选。
 * 4. 实体多了（真实家庭常有 800+ 实体）就必须能搜、能按域筛：一个装满 800 项的
 *    <select> 既卡又没法用。
 *
 * 单独成文件的原因：这段逻辑要读 hass.states 与 registry 做实体推荐，
 * 与户型几何无关；混在 side-render 里会让那个文件继续膨胀。
 */
import { html, nothing, type TemplateResult } from "lit";

import { LIGHT_CATALOG, furnitureCategory, lightCategory, lightLabel } from "../../../domain/floorplan/catalog";
import { isChineseLanguage, localizeLanguage, type TranslationKey } from "../../../shared/i18n/index";
import { DOMAIN_BY_KIND, kindGroupOf } from "../../../domain/floorplan/entity-kinds";
import {
  FURNITURE_BASE_HEIGHT_MAX_M,
  FURNITURE_BASE_HEIGHT_MIN_M,
  FURNITURE_HEIGHT_MAX_M,
  FURNITURE_HEIGHT_MIN_M
} from "../../../domain/floorplan/parse";
import { defaultFurnitureHeight } from "../../../domain/floorplan/fixture-heights";
import { tip } from "./tip";
import type { FloorplanDocFurniture } from "../../../domain/floorplan/types";
import type { FurnitureHeightPatch } from "./drawing";
import { heightField } from "./height-field";

/** 实体候选项。 */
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
  /** HA 内置集成产出的系统实体（备份状态、日出日落…）：能绑，但排在最后 */
  system: boolean;
};

/**
 * 会产出"非物理设备"传感器的 HA 内置集成。
 *
 * 这些实体不是"摆进客厅的设备"，混进推荐里会把真正的人体传感器淹没。
 * 现在它们仍然可以绑（用户想看日出日落时间也没人拦着），只是排序垫底。
 */
const SYSTEM_SENSOR_PLATFORMS = new Set(["template", "sun", "backup", "demo", "hue", "google", "openai", "met", "nws", "time_date", "workday", "holiday"]);

/**
 * 常见域：只用来给域筛选下拉排序（常见域在前，其余按数量排），不再用来过滤候选。
 * 保留这份名单是因为"灯光 / 开关 / 窗帘"这些域在筛选里应该出现在最上面。
 */
const COMMON_DOMAINS = [
  "light",
  "switch",
  "fan",
  "cover",
  "media_player",
  "scene",
  "script",
  "automation",
  "binary_sensor",
  "sensor",
  "input_boolean",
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
  "button",
  "weather",
  "person",
  "device_tracker"
];

/** 域 → 中文名。未知域直接显示域名本身（HA 新增的域也不会变成"未翻译"）。 */
const DOMAIN_LABEL: Record<string, string> = {
  light: "灯光",
  switch: "开关",
  fan: "风扇",
  cover: "窗帘",
  media_player: "媒体播放",
  scene: "情景",
  script: "脚本",
  automation: "自动化",
  binary_sensor: "二进制传感器",
  sensor: "传感器",
  input_boolean: "辅助开关",
  input_number: "辅助数值",
  input_select: "辅助下拉",
  input_text: "辅助文本",
  input_datetime: "辅助日期时间",
  climate: "空调",
  water_heater: "热水器",
  humidifier: "加湿器",
  dehumidifier: "除湿机",
  lock: "门锁",
  camera: "摄像头",
  vacuum: "扫地机",
  alarm_control_panel: "安防面板",
  siren: "警报器",
  lawn_mower: "割草机",
  remote: "遥控",
  valve: "阀门",
  button: "按钮",
  weather: "天气",
  person: "人员",
  device_tracker: "设备追踪",
  number: "数值",
  select: "选项",
  text: "文本",
  date: "日期",
  time: "时间",
  datetime: "日期时间",
  calendar: "日历",
  todo: "待办",
  update: "更新",
  zone: "区域",
  sun: "太阳",
  group: "分组",
  event: "事件",
  counter: "计数器",
  timer: "计时器",
  schedule: "日程",
  notify: "通知",
  tts: "语音播报",
  stt: "语音识别",
  conversation: "对话助手",
  ai_task: "AI 任务",
  image: "图片",
  water: "水",
  gas: "燃气",
  energy: "能源",
  assist_satellite: "语音卫星",
  tag: "标签",
  device_automation: "设备自动化"
};

const DOMAIN_LABEL_EN: Record<string, string> = {
  light: "Light",
  switch: "Switch",
  fan: "Fan",
  cover: "Cover",
  media_player: "Media Player",
  scene: "Scene",
  script: "Script",
  automation: "Automation",
  binary_sensor: "Binary Sensor",
  sensor: "Sensor",
  input_boolean: "Input Boolean",
  input_number: "Input Number",
  input_select: "Input Select",
  input_text: "Input Text",
  input_datetime: "Input Datetime",
  climate: "Climate",
  water_heater: "Water Heater",
  humidifier: "Humidifier",
  dehumidifier: "Dehumidifier",
  lock: "Lock",
  camera: "Camera",
  vacuum: "Vacuum",
  alarm_control_panel: "Alarm Panel",
  siren: "Siren",
  lawn_mower: "Lawn Mower",
  remote: "Remote",
  valve: "Valve",
  button: "Button",
  weather: "Weather",
  person: "Person",
  device_tracker: "Device Tracker",
  number: "Number",
  select: "Select",
  text: "Text",
  date: "Date",
  time: "Time",
  datetime: "Date & Time",
  calendar: "Calendar",
  todo: "To-do",
  update: "Update",
  zone: "Zone",
  sun: "Sun",
  group: "Group",
  event: "Event",
  counter: "Counter",
  timer: "Timer",
  schedule: "Schedule",
  notify: "Notify",
  tts: "Text-to-Speech",
  stt: "Speech-to-Text",
  conversation: "Conversation",
  ai_task: "AI Task",
  image: "Image",
  water: "Water",
  gas: "Gas",
  energy: "Energy",
  assist_satellite: "Assist Satellite",
  tag: "Tag",
  device_automation: "Device Automation"
};

export function entityDomainLabel(domain: string, language?: string): string {
  return (isChineseLanguage(language) ? DOMAIN_LABEL[domain] : DOMAIN_LABEL_EN[domain]) ?? domain;
}

/**
 * 从 hass.states 与 registry 里挑出可绑定实体，并带上区域/归属/占用信息。
 *
 * 不做域白名单过滤：HA 支持的每个实体都能绑到户型图上（点开就是 HA 原生详情）。
 * 只跳过 registry 里被禁用 / 隐藏的实体——那些在 HA 界面里本来也看不见。
 */
export function collectEntityOptions(
  hass: { states?: Record<string, { attributes?: Record<string, unknown> }> } | undefined,
  registry?: {
    entities?: Array<{ entity_id: string; area_id?: string | null; device_id?: string | null; platform?: string; disabled_by?: string | null; hidden_by?: string | null }>;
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
    if (!domain) continue;
    const registryEntity = entitiesById.get(entityId);
    if (registryEntity?.disabled_by || registryEntity?.hidden_by) continue;
    const deviceId = registryEntity?.device_id ?? null;
    // 系统传感器：HA 自己会生成几十个（备份状态、日出日落、模板自动化产出的"已启用定时数"…）。
    // 它们仍然可选，但排序垫底，否则会把真正的人体传感器淹没。
    const system =
      (domain === "sensor" || domain === "binary_sensor") &&
      (SYSTEM_SENSOR_PLATFORMS.has(registryEntity?.platform ?? "") || !deviceId);
    const device = devicesById.get(deviceId ?? "");
    const friendly = state?.attributes?.friendly_name;
    const areaId = registryEntity?.area_id || device?.area_id || null;
    const yeelight =
      registryEntity?.platform === "yeelight_pro" ||
      registryEntity?.platform === "lucore_gateway" ||
      /\b(yeelight|lucore)\b/i.test([device?.manufacturer, device?.model, device?.name].filter(Boolean).join(" "));
    options.push({
      entityId,
      name: typeof friendly === "string" && friendly.length > 0 ? friendly : entityId,
      domain,
      areaId,
      yeelight,
      takenBy: boundEntities.get(entityId) ?? null,
      system
    });
  }
  return options;
}

/** 实体选择器的搜索/筛选状态（按选中对象分别存，切到另一个对象不会带着上一个的搜索词）。 */
export type EntityFilter = {
  query: string;
  domain: string;
};

export const EMPTY_ENTITY_FILTER: EntityFilter = { query: "", domain: "" };

/** 候选分层的结果：推荐（品类域 ∧ 本房间/易来）、其它（全部剩余）、过滤后的总数。 */
export type RankedEntities = {
  recommended: EntityOption[];
  others: EntityOption[];
  /** 通过搜索/域筛选的条数 */
  matched: number;
  /** 候选总数 */
  total: number;
};

function normalizeText(value: string): string {
  return value.trim().toLocaleLowerCase();
}

/**
 * 候选分层 + 过滤。
 *
 * 排序规则（分数越低越靠前）：
 * - 品类外的域 +100：能选，但永远不会进"推荐胶囊"；
 * - 品类内的域：light/cover/scene 不加，其余 +1；
 * - 同房间 −10、易来 −3、系统实体 +5。
 * 分数 < 0 归入 recommended（胶囊区），其余归 others（下拉区）。
 *
 * 阈值为什么必须是 < 0：胶囊区的标题是「本房间的设备」。放宽到"品类内即可"会
 * 把别的房间的灯也塞进来，标题就成了假话；家里没给实体分区域时推荐区为空是
 * 如实的——那种情况下用户本来就该用搜索框和类型筛选。
 *
 * 易来的 −3 只在**同区域或没分区域**时才生效：易来设备在别的房间时照样不该
 * 出现在"本房间的设备"里（否则绑上去点的是另一间房的灯）。所以它是一个
 * 「本房间的易来设备优先」的加分，不是"易来一律进胶囊"。
 */
export function rankEntityOptions(
  entities: EntityOption[],
  options: {
    /** 该品类推荐的域（DOMAIN_BY_KIND 的一个值） */
    domains: string[];
    /** 物件所在房间的 HA 区域 id */
    roomAreaId: string | null;
    /** 当前已绑定的实体 id（它即使被别的物件占用也要留在候选里） */
    current?: string;
    filter?: EntityFilter;
    areaNames?: Map<string, string>;
  }
): RankedEntities {
  const filter = options.filter ?? EMPTY_ENTITY_FILTER;
  const query = normalizeText(filter.query);
  const matched = entities.filter((option) => {
    if (option.takenBy !== null && option.entityId !== options.current) return false;
    if (filter.domain && option.domain !== filter.domain) return false;
    if (!query) return true;
    const area = option.areaId ? options.areaNames?.get(option.areaId) ?? "" : "";
    // 域的中文名也算搜索目标：实体名常是英文（Demo Weather South），
    // 用户搜「天气」时不该因为 friendly_name 是英文就搜不到。
    const domainZh = DOMAIN_LABEL[option.domain] ?? option.domain;
    const domainEn = DOMAIN_LABEL_EN[option.domain] ?? option.domain;
    return normalizeText(`${option.name} ${option.entityId} ${area} ${domainZh} ${domainEn}`).includes(query);
  });
  const scored = matched
    .map((option) => {
      let score = 0;
      if (!options.domains.includes(option.domain)) score += 100;
      else if (option.domain !== "light" && option.domain !== "cover" && option.domain !== "scene") score += 1;
      const sameRoom = option.areaId !== null && option.areaId === options.roomAreaId;
      if (sameRoom) score -= 10;
      // 易来加分只在"不违背本房间"的前提下给：分在别的房间里的易来设备不给。
      if (option.yeelight && (sameRoom || option.areaId === null)) score -= 3;
      if (option.system) score += 5;
      return { option, score };
    })
    .sort((a, b) => a.score - b.score || a.option.name.localeCompare(b.option.name, "zh-CN"));
  return {
    recommended: scored.filter((item) => item.score < 0).map((item) => item.option),
    others: scored.filter((item) => item.score >= 0).map((item) => item.option),
    matched: matched.length,
    total: entities.length
  };
}

/** 域筛选下拉的选项：常见域按固定顺序在前，其余按数量降序。 */
export function entityDomainOptions(
  entities: EntityOption[],
  language?: string
): Array<{ domain: string; label: string; count: number }> {
  const counts = new Map<string, number>();
  for (const option of entities) counts.set(option.domain, (counts.get(option.domain) ?? 0) + 1);
  const rank = (domain: string): number => {
    const index = COMMON_DOMAINS.indexOf(domain);
    return index === -1 ? COMMON_DOMAINS.length : index;
  };
  return [...counts.entries()]
    .map(([domain, count]) => ({ domain, label: entityDomainLabel(domain, language), count }))
    .sort((a, b) => rank(a.domain) - rank(b.domain) || b.count - a.count || a.domain.localeCompare(b.domain));
}

/** 下拉里最多放多少项：真实家庭 800+ 实体全塞进 <select> 会明显卡顿，超出部分靠搜索/域筛选找。 */
const PICKER_LIMIT = 300;
/** 推荐胶囊最多显示多少个：再多就成了一堵墙。 */
const CHIP_LIMIT = 12;

export type EntityPickerState = {
  /** 当前已绑定的实体 id（未绑为 undefined / 空串） */
  current?: string;
  ranked: RankedEntities;
  /** 全部候选（用来算域筛选项与解析当前绑定的名字） */
  entities: EntityOption[];
  filter: EntityFilter;
  areaNames: Map<string, string>;
  language?: string;
};

export type EntityPickerHandlers = {
  onBind: (entityId: string) => void;
  onFilter: (patch: Partial<EntityFilter>) => void;
};

function renderOption(
  option: EntityOption,
  areaNames: Map<string, string>,
  current: string | undefined,
  language?: string
): TemplateResult {
  const prefix = option.areaId && areaNames.get(option.areaId) ? `${areaNames.get(option.areaId)} · ` : "";
  const idText = isChineseLanguage(language) ? `（${option.entityId}）` : ` (${option.entityId})`;
  return html`<option value=${option.entityId} ?selected=${current === option.entityId}>
    ${prefix}${option.name}${option.yeelight ? " ⚡" : ""}${idText}
  </option>`;
}

/**
 * 通用实体选择器：搜索框 + 域筛选 + 分组下拉。
 *
 * 家具面板与门窗面板共用。`<select class="entity-picker" data-entity-picker>` 这个类名与
 * 属性被编辑器的右键菜单「绑定设备」动作依赖（它按选择器滚到这里），不要改。
 */
export function renderEntityPicker(state: EntityPickerState, handlers: EntityPickerHandlers): TemplateResult {
  const t = (key: TranslationKey, values?: Record<string, string | number>) => localizeLanguage(state.language, key, values);
  const { ranked, filter, current } = state;
  const domains = entityDomainOptions(state.entities, state.language);
  const chips = ranked.recommended.slice(0, CHIP_LIMIT);
  const others = ranked.others.slice(0, PICKER_LIMIT);
  const truncated = ranked.others.length - others.length;
  const currentOption = current ? state.entities.find((option) => option.entityId === current) : undefined;
  const rendered = new Set([...ranked.recommended.slice(0, PICKER_LIMIT), ...others].map((option) => option.entityId));
  const currentHidden = Boolean(current) && !rendered.has(current ?? "");
  const isZh = isChineseLanguage(state.language);

  return html`
    ${chips.length
      ? html`
          <div class="recommend-label">${ranked.recommended.length > chips.length
            ? t("fp_editor.room_devices_count", { count: ranked.recommended.length })
            : t("fp_editor.room_devices")}</div>
          <div class="chips">
            ${chips.map(
              (option) => html`
                <button class="chip" title=${option.entityId} @click=${() => handlers.onBind(option.entityId)}>
                  ${option.yeelight ? "⚡ " : ""}${option.name}
                </button>
              `
            )}
          </div>
        `
      : nothing}

    <div class="row entity-filter-row">
      <input
        class="entity-search"
        type="search"
        placeholder=${t("fp_editor.search_entity_placeholder")}
        .value=${filter.query}
        @input=${(event: Event) => handlers.onFilter({ query: (event.target as HTMLInputElement).value })}
      />
      <select
        class="entity-domain"
        .value=${filter.domain}
        @change=${(event: Event) => handlers.onFilter({ domain: (event.target as HTMLSelectElement).value })}
      >
        <option value="">${t("fp_editor.all_domains", { count: ranked.total })}</option>
        ${domains.map(
          (item) => html`<option value=${item.domain} ?selected=${filter.domain === item.domain}>${item.label}${isZh ? `（${item.count}）` : ` (${item.count})`}</option>`
        )}
      </select>
    </div>

    <select
      class="entity-picker"
      data-entity-picker
      .value=${current ?? ""}
      @change=${(event: Event) => handlers.onBind((event.target as HTMLSelectElement).value)}
    >
      <option value="">${t("fp_editor.unbound_option")}</option>
      ${currentHidden
        ? html`<option value=${current} selected>${t("fp_editor.current_filtered_out", { name: currentOption?.name ?? current ?? "" })}</option>`
        : nothing}
      ${ranked.recommended.length
        ? html`<optgroup label=${t("fp_editor.group_recommended")}>${ranked.recommended
            .slice(0, PICKER_LIMIT)
            .map((option) => renderOption(option, state.areaNames, current, state.language))}</optgroup>`
        : nothing}
      ${others.length
        ? html`<optgroup label=${t("fp_editor.group_others")}>${others.map((option) => renderOption(option, state.areaNames, current, state.language))}</optgroup>`
        : nothing}
      ${truncated > 0
        ? html`<option value="" disabled>${t("fp_editor.more_entities", { count: truncated })}</option>`
        : nothing}
    </select>

    ${ranked.matched === 0
      ? html`<p class="hint">
          ${filter.query || filter.domain ? t("fp_editor.no_matching_entities") : t("fp_editor.no_bindable_entities")}
        </p>`
      : nothing}
  `;
}

/**
 * 已绑定实体的摘要卡片：名字、区域、域、「解除绑定」。
 *
 * 家具与门窗面板共用。哪怕实体被搜索/域筛选挡在外面，这张卡也始终显示——
 * 否则用户会以为绑定丢了。
 */
export function renderBoundCard(
  entityId: string,
  option: EntityOption | undefined,
  areaNames: Map<string, string>,
  onUnbind: () => void,
  language?: string
): TemplateResult {
  const t = (key: TranslationKey) => localizeLanguage(language, key);
  const area = option?.areaId ? areaNames.get(option.areaId) : null;
  return html`
    <div class="bound-card">
      <div class="bound-name">${option?.name ?? entityId}</div>
      <div class="bound-meta">
        ${area ?? t("fp_editor.unassigned_area")}${option?.yeelight ? t("fp_editor.yeelight_tag") : ""}${option ? ` · ${entityDomainLabel(option.domain, language)}` : ""}
      </div>
      <button class="danger" @click=${() => onUnbind()}>${t("fp_editor.unbind")}</button>
    </div>
  `;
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
  /** 这个物件的搜索/域筛选状态（按物件分别存） */
  filter: EntityFilter;
  language?: string;
};

export type FixtureGroupHandlers = {
  onBindEntity: (furnitureId: string, entityId: string) => void;
  onPickLightKind: (furnitureId: string, lightKind: string) => void;
  onDelete: () => void;
  onRename: (name: string) => void;
  onLabelScale: (scale: number) => void;
  onResetSize: () => void;
  onFilter: (patch: Partial<EntityFilter>) => void;
  /** 改离地高度 / 自身高度覆盖（null = 清掉、跟随类型默认），未给的键不动 */
  onSetHeight: (patch: FurnitureHeightPatch) => void;
};

/**
 * 渲染家具/设备的属性面板。
 *
 * 布局：
 * - 顶部一句话说明"这是什么、能绑什么"
 * - 设备区：已绑卡片 / 推荐胶囊 + 搜索 + 域筛选 + 分组下拉
 * - 灯具类型：只对灯具显示
 */
/** 没有离地高度覆盖时按什么值画：灯具沿用「安装高度」（mountHeight），其余按品类目录。 */
function defaultBaseHeight(furniture: FloorplanDocFurniture): number {
  const catalog = furnitureCategory(furniture.type);
  const mount = typeof furniture.mountHeight === "number" ? furniture.mountHeight : catalog.mountHeight;
  return typeof mount === "number" && Number.isFinite(mount) ? mount : 0;
}

export function renderFixtureGroup(state: FixtureGroupState, handlers: FixtureGroupHandlers): TemplateResult {
  const t = (key: TranslationKey) => localizeLanguage(state.language, key);
  const { furniture } = state;
  const currentLight = lightCategory(furniture.light ?? (furniture.type.startsWith("light") ? furniture.type : null));
  const isLight = currentLight !== null || Boolean(furniture.light);
  const domains = DOMAIN_BY_KIND[kindGroupOf(furniture.type, isLight)] ?? COMMON_DOMAINS;
  const ranked = rankEntityOptions(state.entities, {
    domains,
    roomAreaId: state.roomAreaId,
    current: furniture.entity,
    filter: state.filter,
    areaNames: state.areaNames
  });
  const current = state.entities.find((option) => option.entityId === furniture.entity);
  const labelScale = furniture.labelScale ?? state.labelScale;

  return html`
    <section class="group fixture-group">
      <div class="group-title">
        ${t("fp_editor.device")}
        ${tip(isLight ? t("fp_editor.device_tip_light") : t("fp_editor.device_tip_other"))}
      </div>

      ${furniture.entity ? renderBoundCard(furniture.entity, current, state.areaNames, () => handlers.onBindEntity(furniture.id ?? "", ""), state.language) : nothing}

      ${renderEntityPicker(
        { current: furniture.entity, ranked, entities: state.entities, filter: state.filter, areaNames: state.areaNames, language: state.language },
        {
          onBind: (entityId) => handlers.onBindEntity(furniture.id ?? "", entityId),
          onFilter: handlers.onFilter
        }
      )}

      <label class="field-label">${t("fp_editor.light_kind")}
        <select
          .value=${furniture.light ?? ""}
          @change=${(event: Event) => handlers.onPickLightKind(furniture.id ?? "", (event.target as HTMLSelectElement).value)}
        >
          <option value="">${t("fp_editor.not_a_light")}</option>
          ${LIGHT_CATALOG.map(
            (item) => html`<option value=${item.key} ?selected=${furniture.light === item.key}>${lightLabel(item, state.language)}</option>`
          )}
        </select>
      </label>

      <label class="field-label">${t("fp_editor.name")}
        <input
          class="furniture-name"
          .value=${furniture.name ?? ""}
          placeholder=${t("fp_editor.fixture_name_placeholder")}
          @change=${(event: Event) => handlers.onRename((event.target as HTMLInputElement).value)}
        />
      </label>

      <div class="slider-row">
        <span class="slider-label">${t("fp_editor.label_scale")}</span>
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

      <!-- 高度：离地高度决定立体图里物件底边（悬挂件是顶边）离地多高；自身高度决定它多高。
           两个都"默认"时按品类目录画（沙发 0.75m 高、开关 1.3m 高…）。 -->
      <div class="group-subtitle">${t("fp_editor.height_section")}</div>
      ${heightField({
        caption: t("fp_editor.base_height"),
        value: furniture.baseHeightM,
        fallback: defaultBaseHeight(furniture),
        min: FURNITURE_BASE_HEIGHT_MIN_M,
        max: FURNITURE_BASE_HEIGHT_MAX_M,
        apply: (next) => handlers.onSetHeight({ baseHeightM: next }),
        tip: t("fp_editor.base_height_tip"),
        language: state.language
      })}
      ${heightField({
        caption: t("fp_editor.item_height"),
        value: furniture.heightM,
        fallback: defaultFurnitureHeight(furniture.type),
        min: FURNITURE_HEIGHT_MIN_M,
        max: FURNITURE_HEIGHT_MAX_M,
        apply: (next) => handlers.onSetHeight({ heightM: next }),
        tip: t("fp_editor.item_height_tip"),
        language: state.language
      })}

      <div class="actions-row">
        <button class="subtle grow" @click=${() => handlers.onResetSize()}>${furniture.size ? t("fp_editor.reset_size") : t("fp_editor.reset_size_already")}</button>
        <button class="danger" @click=${() => handlers.onDelete()}>
          <ha-icon icon="mdi:trash-can-outline"></ha-icon>${t("fp_editor.ctx_delete")}
        </button>
      </div>
    </section>
  `;
}