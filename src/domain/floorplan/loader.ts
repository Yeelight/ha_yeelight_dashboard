/**
 * 户型文档获取层。
 *
 * 渲染卡与编辑器都不直接 fetch，统一走这里：查找顺序、缓存、降级策略只此一处，
 * 避免两边各自维护一套 URL 与超时逻辑后出现「编辑器读得到、仪表盘读不到」。
 */

const DOC_CACHE_TTL_MS = 30_000;

let docCache: { at: number; raw: unknown | null } | null = null;

/**
 * 户型文档查找顺序：
 *  1. `/local/floorplan.json` —— www 目录（Lucore 文件面板上传，旧通道）；
 *  2. `/media/local/floorplan.json` —— HA 媒体库（设置 → 媒体上传，无需 integration）。
 * 首个返回合法 JSON 对象的路径生效；全部失败按 null 降级。30s 模块级缓存（缓存命中期间不重复请求）。
 */
export const FLOORPLAN_DOC_PATHS = ["/local/floorplan.json", "/media/local/floorplan.json"] as const;

/** 清空文档缓存（测试与真机调试用）。 */
export function resetFloorplanDocumentCache(): void {
  docCache = null;
}

type FloorplanFetchHass = {
  auth?: unknown;
  fetchWithAuth?: (path: string, auth: unknown) => Promise<Response>;
};

function getAccessToken(auth: unknown): string | null {
  if (!auth || typeof auth !== "object") return null;
  const record = auth as Record<string, unknown>;
  if (typeof record.accessToken === "string" && record.accessToken) return record.accessToken;
  const data = record.data as Record<string, unknown> | undefined;
  if (data && typeof data.access_token === "string" && data.access_token) return data.access_token;
  return null;
}

async function fetchFloorplanPath(path: string, hass?: FloorplanFetchHass | null): Promise<Response | null> {
  // /local/ 是 31 天 max-age，且 HA 的 Service Worker（workbox）对同源 GET 走缓存优先：
  // 只靠 cache:"no-store" 挡不住，编辑器刚保存的户型会被旧缓存顶掉（真机探针实证），
  // 所以每次加载都带唯一查询串，让 HTTP 缓存与 SW 缓存都认不出这个 URL。
  const url = `${path}?t=${Date.now()}`;
  if (!path.startsWith("/media/")) {
    return fetch(url, { cache: "no-store" });
  }
  // HA 对 /media/local/* 强制鉴权：未带认证的裸 fetch 会返回 401 并触发 homeassistant.components.http.ban 告警，
  // 因此仅在具备 HA 认证上下文时才尝试读取媒体库路径。
  if (typeof hass?.fetchWithAuth === "function" && hass.auth) {
    return hass.fetchWithAuth(url, hass.auth);
  }
  const token = getAccessToken(hass?.auth);
  if (token) {
    return fetch(url, {
      cache: "no-store",
      headers: { Authorization: `Bearer ${token}` },
    });
  }
  return null;
}

export async function loadFloorplanDocument(hass?: FloorplanFetchHass | null): Promise<unknown | null> {
  if (docCache && Date.now() - docCache.at < DOC_CACHE_TTL_MS) return docCache.raw;
  let raw: unknown | null = null;
  for (const path of FLOORPLAN_DOC_PATHS) {
    try {
      const response = await fetchFloorplanPath(path, hass);
      if (!response || !response.ok) continue;
      const parsed: unknown = await response.json();
      if (parsed && typeof parsed === "object") {
        raw = parsed;
        break;
      }
    } catch (_error) {
      // 404/网络错误/JSON 解析失败都视为「该路径没有文档」，继续下一个
    }
  }
  docCache = { at: Date.now(), raw };
  return raw;
}
