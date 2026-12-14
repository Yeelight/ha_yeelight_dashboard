/**
 * 户型图 AI 识别通道。
 *
 * 目标能力：用户上传户型图图片 → 多模态视觉模型识别出 FloorplanDocument 草稿 → 编辑器里人工修正。
 * 三条通道，按用户配置二选一：
 *  1. OpenAI 兼容 API（chat/completions + image_url dataURL；官方 API 与绝大多数兼容网关允许浏览器直调）；
 *  2. Anthropic 兼容 API（/v1/messages + base64 image，需 anthropic-dangerous-direct-browser-access 头）；
 *  3. HA 原生 `ai_task.generate_data` 服务（key 由 HA 管理的 AI 对话集成持有，HA 代理转发）。
 *    attachments 走 media_source（media_content_id），图片需先上传到 HA 媒体库再填路径——
 *    这是 HA 原生工作流，板端没有配置 media_dirs 时该通道不可用，UI 层负责引导。
 *
 * Key 安全边界：直调通道的 key 存 localStorage（仅本浏览器、明文），面板上有明确提示；
 * 不做后端代理（那需要自建 integration，属后续增量）。
 *
 * 识别结果必须过 parseFloorplanDocument 校验，定位为「草稿」：允许粗略（房间近似矩形、
 * 缺门窗），由用户在编辑器里修正。
 */

import type { HomeAssistant } from "../../../types";
import { FloorplanDocument } from "../../../domain/floorplan/types";
import { parseFloorplanDocument } from "../../../domain/floorplan/parse";
import { localizeLanguage } from "../../../shared/i18n/index";
import { shrinkImageFile } from "./image-import";

export type AnalyzeProgress = (stage: "upload" | "analyze" | "done") => void;

export type OpenAiCompatibleConfig = {
  mode: "openai";
  baseUrl: string;
  model: string;
  apiKey: string;
};

export type AnthropicCompatibleConfig = {
  mode: "anthropic";
  baseUrl: string;
  model: string;
  apiKey: string;
};

export type AiTaskConfig = {
  mode: "ai_task";
  /** 任务名：传给模型的标签，也用于在 HA 日志里辨认这次调用 */
  taskName: string;
  /**
   * ai_task 实体（task.xxx）。留空走 HA 的"首选实体"（设置 → AI 任务），
   * 但大多数用户没设过首选，所以编辑器把它做成下拉、默认选第一台。
   */
  entityId?: string;
  /** 旧版手动填的 media_content_id；现在图片由编辑器自动上传，字段保留只为兼容旧配置 */
  mediaContentId?: string;
};

/** HA 集成识图通道：extended_openai_conversation 的 query_image 服务，Key 由 HA 持有。 */
export type HaQueryImageConfig = {
  mode: "ha_query_image";
  /** extended_openai_conversation 的 config entry id */
  entryId: string;
  model: string;
};

export type AnalyzeConfig =
  | OpenAiCompatibleConfig
  | AnthropicCompatibleConfig
  | AiTaskConfig
  | HaQueryImageConfig;

const ANALYZE_MODES = ["openai", "anthropic", "ai_task", "ha_query_image"] as const;

export const ANALYZE_CONFIG_STORAGE_KEY = "lucore-floorplan-analyze-config-v1";

/** 没有任何更具体的信息时用的识图模型（只作占位；默认优先取 HA 侧记住的那一个）。 */
export const DEFAULT_QUERY_IMAGE_MODEL = "gpt-5.6-luna";

/** HA 侧识图通道的现状（lucore_floorplan.ai_status 的返回）。 */
export type HaAiStatus = {
  /** 这台 HA 带不带 Extended OpenAI Conversation（定制版随镜像带） */
  available: boolean;
  /** 至少有一个条目已加载（query_image 服务可用） */
  loaded: boolean;
  entries: Array<{ entry_id: string; title: string; loaded: boolean }>;
  /** 编辑器默认用的条目与模型（lucore_floorplan.ai_configure 记下的） */
  default: { entry_id: string; model: string } | null;
};

/** 在面板里配置识图服务要填的东西；Key 只发给 HA，由 HA 的配置条目保存。 */
export type HaAiSetupInput = { baseUrl?: string; apiKey?: string; model: string; entryId?: string; name?: string };

/** 常用服务商预设：接口地址预填，模型只是示例，以服务商当前在售的为准。 */
export type AiProviderPreset = { id: string; label: string; baseUrl: string; models: string[]; hint: string };
export function aiProviderPresets(language?: string): readonly AiProviderPreset[] {
  return [
    {
      id: "zhipu",
      label: localizeLanguage(language, "fp_editor.preset_zhipu_label"),
      baseUrl: "https://open.bigmodel.cn/api/paas/v4",
      models: ["glm-4.6v", "glm-4.6v-flash"],
      hint: localizeLanguage(language, "fp_editor.preset_zhipu_hint")
    },
    {
      id: "dashscope",
      label: localizeLanguage(language, "fp_editor.preset_dashscope_label"),
      baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      models: ["qwen3-vl-plus", "qwen-vl-max"],
      hint: localizeLanguage(language, "fp_editor.preset_dashscope_hint")
    },
    {
      id: "openai",
      label: "OpenAI",
      baseUrl: "https://api.openai.com/v1",
      models: ["gpt-4.1-mini", "gpt-4o-mini"],
      hint: localizeLanguage(language, "fp_editor.preset_openai_hint")
    },
    {
      id: "custom",
      label: localizeLanguage(language, "fp_editor.preset_custom_label"),
      baseUrl: "",
      models: [],
      hint: localizeLanguage(language, "fp_editor.preset_custom_hint")
    }
  ];
}

/** Anthropic messages API 的固定版本头。 */
const ANTHROPIC_VERSION = "2023-06-01";
/** 视觉识别输出的是完整户型 JSON，给足输出预算。 */
const MAX_TOKENS = 8192;

export class FloorplanAnalyzeUnavailableError extends Error {
  constructor(reason: string, language?: string) {
    super(localizeLanguage(language, "fp_editor.err_analyze_unconfigured", { reason }));
    this.name = "FloorplanAnalyzeUnavailableError";
  }
}

export class FloorplanAnalyzeInvalidError extends Error {
  constructor(reason: string, language?: string) {
    super(localizeLanguage(language, "fp_editor.err_analyze_invalid", { reason }));
    this.name = "FloorplanAnalyzeInvalidError";
  }
}

/** 归一化 base_url：去尾斜杠，空值抛配置错误。 */
function normalizeBaseUrl(baseUrl: string, language?: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, "");
  if (!trimmed) {
    throw new FloorplanAnalyzeUnavailableError(localizeLanguage(language, "fp_editor.err_api_url_empty"), language);
  }
  return trimmed;
}

/** dataURL → {mediaType, base64}；不认识的格式抛配置错误。 */
function dataUrlParts(dataUrl: string, language?: string): { mediaType: string; base64: string } {
  const match = /^data:([^;,]+);base64,(.+)$/.exec(dataUrl);
  if (!match) {
    throw new FloorplanAnalyzeUnavailableError(localizeLanguage(language, "fp_editor.err_not_data_url"), language);
  }
  return { mediaType: match[1], base64: match[2] };
}

/**
 * 识别 prompt：把 v1 契约要点写死在文本里（模型没有别的契约来源），
 * 强约束只输出纯 JSON——多数兼容端点不支持 response_format，靠提示词兜住。
 */
export function buildFloorplanPrompt(): string {
  return [
    "你是户型图识别助手。分析这张住宅户型图，输出户型文档 JSON 草稿（契约 version 1）。",
    "严格遵守：",
    '- 只输出一个 JSON 对象，以 { 开头以 } 结尾，不要任何解释文字、不要 Markdown 围栏。',
    '- 顶层结构：{"version": 1, "unit": "m", "floors": [...]}。',
    '- 每层：{"id": "f1", "name": "1F", "level": 0, "rooms": [...], "doors": [...], "windows": [...], "furniture": [...]}；单层户型 floors 只有一个元素。',
    '- 房间：{"id": "r1", "name": "客厅", "points": [[x, y], ...]}，points 是多边形顶点（至少 3 个），',
    "  坐标单位为米（按图中比例估算真实尺寸），每层局部坐标系，原点在该层左上角，y 轴向下。",
    '- 门：{"id": "d1", "at": [x, y], "width": 0.9}，at 是门洞中心的墙线坐标；窗户加 "height" 与 "sill"（米）。',
    '- 家具（识别得出才画，宁缺毋滥）：{"id": "c1", "type": "bed/sofa/table/tv/cabinet/plant", "at": [x, y], "rotation": 0, "size": [宽, 深]}。',
    "- 房间名称用图中文字；识别不出的字段宁可省略，不要编造。"
  ].join("\n");
}

/**
 * 从模型输出里提取 JSON 对象：剥 Markdown 围栏、再从 prose 里截第一个配平的
 * `{...}`；两步都失败返回 null。
 */
export function extractJsonPayload(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const candidate = (fenced ? fenced[1] : text).trim();
  const start = candidate.indexOf("{");
  if (start < 0) {
    return tryParse(candidate);
  }
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < candidate.length; i += 1) {
    const ch = candidate[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return tryParse(candidate.slice(start, i + 1));
      }
    }
  }
  return tryParse(candidate.slice(start));
}

function tryParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function postJson(url: string, headers: Record<string, string>, body: unknown, language?: string): Promise<unknown> {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body)
  }).catch(() => {
    throw new FloorplanAnalyzeUnavailableError(localizeLanguage(language, "fp_editor.err_cors_direct"), language);
  }).then(async (response) => {
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const detail =
        payload && typeof payload === "object" && "error" in payload
          ? JSON.stringify((payload as Record<string, unknown>).error)
          : `HTTP ${response.status}`;
      throw new FloorplanAnalyzeUnavailableError(
        localizeLanguage(language, "fp_editor.err_model_http", { detail }),
        language
      );
    }
    return payload;
  });
}

/** OpenAI 兼容通道：POST {baseUrl}/chat/completions，返回首条文本。 */
export async function analyzeViaOpenAi(
  config: OpenAiCompatibleConfig,
  imageDataUrl: string,
  language?: string
): Promise<string> {
  const base = normalizeBaseUrl(config.baseUrl, language);
  const payload = (await postJson(
    `${base}/chat/completions`,
    { Authorization: `Bearer ${config.apiKey}` },
    {
      model: config.model,
      max_tokens: MAX_TOKENS,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: buildFloorplanPrompt() },
            { type: "image_url", image_url: { url: imageDataUrl } }
          ]
        }
      ]
    },
    language
  )) as { choices?: Array<{ message?: { content?: unknown } }> } | null;
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => (part && typeof part === "object" && "text" in part ? String(part.text) : ""))
      .join("");
  }
  throw new FloorplanAnalyzeUnavailableError(localizeLanguage(language, "fp_editor.err_missing_choices"), language);
}

/** Anthropic 兼容通道：POST {baseUrl}/v1/messages，base64 图片。 */
export async function analyzeViaAnthropic(
  config: AnthropicCompatibleConfig,
  imageDataUrl: string,
  language?: string
): Promise<string> {
  const base = normalizeBaseUrl(config.baseUrl, language);
  const { mediaType, base64 } = dataUrlParts(imageDataUrl, language);
  const payload = (await postJson(
    `${base}/v1/messages`,
    {
      "x-api-key": config.apiKey,
      "anthropic-version": ANTHROPIC_VERSION,
      // Anthropic 官方要求显式声明才允许浏览器直调
      "anthropic-dangerous-direct-browser-access": "true"
    },
    {
      model: config.model,
      max_tokens: MAX_TOKENS,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: mediaType, data: base64 } },
            { type: "text", text: buildFloorplanPrompt() }
          ]
        }
      ]
    },
    language
  )) as { content?: Array<{ type?: string; text?: string }> } | null;
  const text = (payload?.content ?? [])
    .filter((part) => part?.type === "text" && typeof part.text === "string")
    .map((part) => part.text as string)
    .join("");
  if (!text) {
    throw new FloorplanAnalyzeUnavailableError(localizeLanguage(language, "fp_editor.err_missing_content"), language);
  }
  return text;
}

/**
 * HA 服务调用：带 return_response 的 WS call_service。
 * hass.callService 的第四参是 target 而非 needsResponse，且前端服务元数据不带
 * supports_response（query_image 又是 SupportsResponse.ONLY 注册），必须显式
 * return_response: true 才拿得到服务返回值。
 */
function hassLanguage(hass: HomeAssistant | undefined, explicit?: string): string | undefined {
  return explicit ?? hass?.locale?.language ?? hass?.language;
}

async function haCallWithResponse(
  hass: HomeAssistant,
  domain: string,
  service: string,
  serviceData: Record<string, unknown>,
  language?: string
): Promise<unknown> {
  const lang = hassLanguage(hass, language);
  const callWS = hass.callWS;
  if (!callWS) {
    throw new FloorplanAnalyzeUnavailableError(localizeLanguage(lang, "fp_editor.err_no_ws"), lang);
  }
  let response: unknown;
  try {
    const message = (await callWS.call(hass, {
      type: "call_service",
      domain,
      service,
      service_data: serviceData,
      return_response: true
    })) as { response?: unknown } | null;
    response = message?.response ?? null;
  } catch (error) {
    throw new FloorplanAnalyzeUnavailableError(
      localizeLanguage(lang, "fp_editor.err_service_failed", {
        domain,
        service,
        detail: error instanceof Error ? error.message : String(error)
      }),
      lang
    );
  }
  return response;
}

/** HA 原生 ai_task 通道：attachments 走 media_content_id，key 由 HA 侧集成持有。 */
export async function analyzeViaAiTask(
  hass: HomeAssistant,
  config: AiTaskConfig,
  mediaContentId: string,
  language?: string
): Promise<string> {
  const lang = hassLanguage(hass, language);
  const entityId = config.entityId?.trim();
  const serviceData: Record<string, unknown> = {
    task_name: config.taskName.trim() || localizeLanguage(lang, "fp_editor.ai_task_default_name"),
    instructions: buildFloorplanPrompt(),
    structure: { text: { selector: { text: { multiline: true } } } },
    attachments: [{ media_content_id: mediaContentId }]
  };
  if (entityId) serviceData.entity_id = entityId;
  const response = (await haCallWithResponse(hass, "ai_task", "generate_data", serviceData, lang)) as {
    text?: unknown;
    data?: unknown;
  } | null;
  if (response && typeof response.text === "string" && response.text) {
    return response.text;
  }
  if (response && response.data && typeof response.data === "object") {
    const inner = (response.data as Record<string, unknown>).text;
    if (typeof inner === "string" && inner) return inner;
  }
  throw new FloorplanAnalyzeUnavailableError(localizeLanguage(lang, "fp_editor.err_ai_task_empty"), lang);
}

/**
 * HA 集成识图：query_image 走本地媒体路径。
 * allowlist 默认放行 media_dirs（Docker 是 /media，普通安装是 /config/media），
 * 前端无法探测落盘目录，所以依次试两个候选路径：服务端报"路径不存在/无权限"
 * 时换下一个；其它错误（模型、Key、网络）直接抛。
 */
export async function analyzeViaQueryImage(
  hass: HomeAssistant,
  config: HaQueryImageConfig,
  imagePaths: string[],
  language?: string
): Promise<string> {
  const lang = hassLanguage(hass, language);
  if (!config.entryId.trim() || !config.model.trim()) {
    throw new FloorplanAnalyzeUnavailableError(localizeLanguage(lang, "fp_editor.err_select_entry_model"), lang);
  }
  if (imagePaths.length === 0) {
    throw new FloorplanAnalyzeUnavailableError(localizeLanguage(lang, "fp_editor.err_missing_image_path"), lang);
  }
  let lastError: FloorplanAnalyzeUnavailableError | null = null;
  for (const imagePath of imagePaths) {
    try {
      return await queryImageOnce(hass, config, imagePath, lang);
    } catch (error) {
      lastError = error instanceof FloorplanAnalyzeUnavailableError
        ? error
        : new FloorplanAnalyzeUnavailableError(String(error), lang);
      const retriable = /does not exist|no access to path|is not an image/i.test(lastError.message);
      if (!retriable) {
        throw lastError;
      }
    }
  }
  throw lastError ?? new FloorplanAnalyzeUnavailableError(localizeLanguage(lang, "fp_editor.err_query_image_empty"), lang);
}

async function queryImageOnce(
  hass: HomeAssistant,
  config: HaQueryImageConfig,
  imagePath: string,
  language?: string
): Promise<string> {
  const lang = hassLanguage(hass, language);
  const response = (await haCallWithResponse(hass, "extended_openai_conversation", "query_image", {
    config_entry: config.entryId,
    model: config.model,
    prompt: buildFloorplanPrompt(),
    images: [{ url: imagePath }],
    max_tokens: MAX_TOKENS
  }, lang)) as { choices?: Array<{ message?: { content?: unknown } }> } | null;
  const content = response?.choices?.[0]?.message?.content;
  const text =
    typeof content === "string"
      ? content
      : Array.isArray(content)
        ? content
            .map((part) => (part && typeof part === "object" && "text" in part ? String(part.text) : ""))
            .join("")
        : "";
  if (!text) {
    throw new FloorplanAnalyzeUnavailableError(localizeLanguage(lang, "fp_editor.err_query_image_empty"), lang);
  }
  return text;
}

/**
 * 把图片文件上传到 HA 本地媒体库。
 * 上传目标的 media_content_id 必须写 media-source://media_source/local：
 * 本版 HA 里本地媒体的 source id 是 media_source 域本身，local 是它的子目录，
 * 写 media-source://local 会在视图的 domain 校验处被静默拒绝（HTTP 400）。
 * 落盘目录是 media_dirs["local"]（Docker 环境为 /media，普通安装为 /config/media）。
 */
export async function uploadFloorplanMedia(
  hass: HomeAssistant,
  file: File,
  filename: string,
  language?: string
): Promise<{ mediaContentId: string; localPaths: string[] }> {
  const lang = hassLanguage(hass, language);
  const auth = hass.auth as {
    accessToken?: string;
    data?: { access_token?: string };
    expired?: boolean;
    refreshAccessToken?: () => Promise<void>;
  } | undefined;
  if (auth?.expired && typeof auth.refreshAccessToken === "function") {
    try {
      await auth.refreshAccessToken();
    } catch {
      // 刷新失败时继续尝试现有 token，让下方明确报出认证错误
    }
  }
  const accessToken = auth?.accessToken || auth?.data?.access_token;
  if (!accessToken) {
    throw new FloorplanAnalyzeUnavailableError(localizeLanguage(lang, "fp_editor.err_no_media_upload"), lang);
  }
  const form = new FormData();
  form.append("media_content_id", "media-source://media_source/local");
  form.append("file", file, filename);
  // 不能用 hass.fetchWithAuth：运行时签名只有 (path, auth)，忽略第三参 init，
  // POST+FormData 会被降级成无 body 的 GET，上传端点因此回 405。
  // 同源场景直接 fetch + Bearer（accessToken 同样来自 hass.auth）。
  let response: Response;
  try {
    response = await fetch("/api/media_source/local_source/upload", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: form
    });
  } catch {
    throw new FloorplanAnalyzeUnavailableError(localizeLanguage(lang, "fp_editor.err_media_upload_net"), lang);
  }
  const payload = (await response.json().catch(() => null)) as { media_content_id?: unknown } | null;
  if (!response.ok) {
    throw new FloorplanAnalyzeUnavailableError(
      localizeLanguage(lang, "fp_editor.err_media_upload_http", { status: response.status }),
      lang
    );
  }
  const mediaContentId = payload?.media_content_id;
  if (typeof mediaContentId !== "string" || !mediaContentId) {
    throw new FloorplanAnalyzeUnavailableError(localizeLanguage(lang, "fp_editor.err_missing_media_id"), lang);
  }
  return { mediaContentId, localPaths: [`/media/${filename}`, `/config/media/${filename}`] };
}

/** 识别完清理上传的临时媒体；失败不影响结果。 */
async function cleanupMedia(hass: HomeAssistant, mediaContentId: string): Promise<void> {
  try {
    await hass.callWS?.({ type: "media_source/local_source/remove", media_content_id: mediaContentId });
  } catch {
    // 清理失败不影响识别结果
  }
}

function fileToDataUrl(file: File, language?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new FloorplanAnalyzeUnavailableError(localizeLanguage(language, "fp_editor.err_image_read"), language));
    reader.readAsDataURL(file);
  });
}

/** 识别并解析成文档草稿；解析失败抛 FloorplanAnalyzeInvalidError。 */
export async function analyzeFloorplanImage(
  hass: HomeAssistant,
  file: File,
  config: AnalyzeConfig,
  language?: string
): Promise<FloorplanDocument> {
  const lang = hassLanguage(hass, language);
  const source = await shrinkImageFile(file);
  let raw: string;
  if (config.mode === "ha_query_image" || config.mode === "ai_task") {
    const { mediaContentId, localPaths } = await uploadFloorplanMedia(hass, source, source.name || "floorplan.jpg", lang);
    try {
      raw =
        config.mode === "ha_query_image"
          ? await analyzeViaQueryImage(hass, config, localPaths, lang)
          : await analyzeViaAiTask(hass, config, mediaContentId, lang);
    } finally {
      void cleanupMedia(hass, mediaContentId);
    }
  } else {
    const imageDataUrl = await fileToDataUrl(source, lang);
    raw =
      config.mode === "openai"
        ? await analyzeViaOpenAi(config, imageDataUrl, lang)
        : await analyzeViaAnthropic(config, imageDataUrl, lang);
  }
  const payload = extractJsonPayload(raw);
  if (!payload || typeof payload !== "object") {
    throw new FloorplanAnalyzeInvalidError(localizeLanguage(lang, "fp_editor.err_no_json"), lang);
  }
  const parsed = parseFloorplanDocument(payload);
  if (!parsed.doc) {
    throw new FloorplanAnalyzeInvalidError(parsed.warnings[0] || localizeLanguage(lang, "fp_editor.err_v1_contract"), lang);
  }
  return parsed.doc;
}

/**
 * 校验配置完整性，返回缺什么的人话提示；null = 可以调用。
 * 放在模型层是为了让编辑器与测试共用同一口径。
 */
export function missingAnalyzeFields(config: AnalyzeConfig, language?: string): string | null {
  if (config.mode === "ha_query_image") {
    if (!config.entryId.trim()) {
      return localizeLanguage(language, "fp_editor.missing_ha_entry");
    }
    if (!config.model.trim()) {
      return localizeLanguage(language, "fp_editor.missing_model");
    }
    return null;
  }
  if (config.mode === "ai_task") {
    // task_name 只是标签（留空走默认）；实体留空走 HA 的首选实体。两者都不卡。
    return null;
  }
  if (!config.baseUrl.trim() || !config.model.trim() || !config.apiKey.trim()) {
    return localizeLanguage(language, "fp_editor.missing_direct_fields");
  }
  return null;
}

/** 读本地存储的识别配置；坏数据静默回 null（编辑器当作未配置处理）。 */
export function loadAnalyzeConfig(): AnalyzeConfig | null {
  try {
    const raw = localStorage.getItem(ANALYZE_CONFIG_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") {
      return null;
    }
    const mode = (value as Record<string, unknown>).mode;
    return ANALYZE_MODES.includes(mode as (typeof ANALYZE_MODES)[number])
      ? (value as AnalyzeConfig)
      : null;
  } catch {
    return null;
  }
}

/** 写本地存储；传 null 即清除。 */
/**
 * 旧版浏览器直调配置（openai/anthropic）自动迁移到 HA 集成识图：
 * 绝大多数网关不允许跨域，直调通道已从设置里隐藏；装了 Extended OpenAI
 * Conversation 时旧配置直接切过去，用户无需手动改。返回 null 表示无需迁移。
 */
export function migrateLegacyAnalyze(
  config: AnalyzeConfig,
  hasQueryImage: boolean,
  firstEntryId: string | null,
  model: string = DEFAULT_QUERY_IMAGE_MODEL
): AnalyzeConfig | null {
  if (config.mode !== "openai" && config.mode !== "anthropic") return null;
  if (!hasQueryImage) return null;
  return { mode: "ha_query_image", entryId: firstEntryId ?? "", model };
}

export function saveAnalyzeConfig(config: AnalyzeConfig | null): void {
  if (config === null) {
    localStorage.removeItem(ANALYZE_CONFIG_STORAGE_KEY);
    return;
  }
  localStorage.setItem(ANALYZE_CONFIG_STORAGE_KEY, JSON.stringify(config));
}

/** 调 lucore_floorplan 的带响应服务。HA 把响应包在 "<domain>.<service>" 键下，老版本直接返回。 */
async function callFloorplanService<T>(hass: HomeAssistant, service: string, data: Record<string, unknown> = {}): Promise<T> {
  const key = `lucore_floorplan.${service}`;
  const result = await hass.callWS?.<Record<string, unknown>>({
    type: "call_service",
    domain: "lucore_floorplan",
    service,
    service_data: data,
    return_response: true
  });
  if (!result || typeof result !== "object") return {} as T;
  // HA 2026.10 的 WebSocket 带响应服务返回 { context, response }；更早的版本把返回值挂在「域名.服务名」下。两种都认。
  const record = result as Record<string, unknown>;
  const enveloped = record.response;
  if (enveloped && typeof enveloped === "object" && !Array.isArray(enveloped)) return enveloped as T;
  const keyed = record[key];
  return (keyed && typeof keyed === "object" ? keyed : result) as T;
}

/** 读识图通道在 HA 侧的现状；读不到（老后端、非管理员、断线）返回 null。 */
export async function fetchHaAiStatus(hass: HomeAssistant): Promise<HaAiStatus | null> {
  try {
    const status = await callFloorplanService<Partial<HaAiStatus>>(hass, "ai_status");
    return typeof status.available === "boolean" ? (status as HaAiStatus) : null;
  } catch {
    return null;
  }
}

/** 替用户在 HA 里建好（或选定）识图条目并记住默认模型；失败原样抛出 HA 给的原因。 */
export async function configureHaAi(
  hass: HomeAssistant,
  input: HaAiSetupInput & { name?: string }
): Promise<HaAiStatus & { configured_entry_id?: string }> {
  // 服务的字段名是 snake_case（services.yaml 里定义的就是 base_url / api_key / entry_id）；HA 对多余字段会直接拒绝。
  const data: Record<string, unknown> = { model: input.model };
  if (input.entryId?.trim()) data.entry_id = input.entryId.trim();
  if (input.apiKey?.trim()) data.api_key = input.apiKey.trim();
  if (input.baseUrl?.trim()) data.base_url = input.baseUrl.trim();
  if (input.name?.trim()) data.name = input.name.trim();
  return callFloorplanService<HaAiStatus & { configured_entry_id?: string }>(hass, "ai_configure", data);
}

/** HA 集成识图的默认配置：优先 HA 侧记住的条目与模型，其次第一个已加载的条目。 */
export function defaultHaQueryImageConfig(status: HaAiStatus | null, fallbackModel: string = DEFAULT_QUERY_IMAGE_MODEL): HaQueryImageConfig {
  const firstLoaded = status?.entries.find((entry) => entry.loaded)?.entry_id;
  const entryId = status?.default?.entry_id ?? firstLoaded ?? status?.entries[0]?.entry_id ?? "";
  const model = status?.default?.model ?? fallbackModel;
  return { mode: "ha_query_image", entryId, model };
}