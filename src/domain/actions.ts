import type { HomeAssistant } from "../types";
import { localize } from "../shared/i18n/index";
import { normalizeEntity } from "./entities";
import type { NormalizedEntity } from "../features/cards/types";

export type EntityAction = "toggle" | "activate" | "press";
export type NavigationTarget = {
  viewPath: string;
  nativePath?: string;
};

const TOGGLE_DOMAINS = new Set(["light", "switch", "fan"]);
const DASHBOARD_VIEW_PATHS = new Set(["overview", "lighting", "areas", "scenes", "environment", "media", "health", "floorplan"]);

export function fireMoreInfo(host: HTMLElement, entityId: string): void {
  host.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
}

export function navigateToDashboardView(viewPath: string): void {
  const target = new URL(window.location.href);
  const segments = target.pathname.split("/").filter(Boolean);
  if (segments.length > 1 || DASHBOARD_VIEW_PATHS.has(segments[segments.length - 1])) {
    segments[segments.length - 1] = viewPath;
  } else {
    segments.push(viewPath);
  }
  target.pathname = `/${segments.join("/")}`;
  window.history.pushState(null, "", `${target.pathname}${target.search}${target.hash}`);
  window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
}

export function navigateToTarget(target: NavigationTarget): void {
  const current = currentDashboardViewPath();
  // 不在本仪表盘的视图里（比如卡片被放进别的仪表盘）：目标路径在这个仪表盘里不存在，只能去原生页面。
  if (current === undefined) {
    if (target.nativePath) navigateToNativePath(target.nativePath);
    else navigateToDashboardView(target.viewPath);
    return;
  }
  // 已经在目标视图上：再点一次就往下一层，打开对应的 HA 原生页面。
  if (current === target.viewPath) {
    if (target.nativePath) navigateToNativePath(target.nativePath);
    return;
  }
  // 在本仪表盘的其他视图：留在仪表盘里切视图，不要把用户甩去设置页。
  navigateToDashboardView(target.viewPath);
}

/** 当前地址是否停在本仪表盘的某个视图上；是就返回视图路径，否则 undefined。 */
export function currentDashboardViewPath(): string | undefined {
  const last = window.location.pathname.split("/").filter(Boolean).pop();
  return last && DASHBOARD_VIEW_PATHS.has(last) ? last : undefined;
}

export function navigateToNativePath(path: string): void {
  const target = new URL(path, window.location.origin);
  window.history.pushState(null, "", `${target.pathname}${target.search}${target.hash}`);
  window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
}

export function areaNativePath(areaId: string): string {
  return `/home/areas-${encodeURIComponent(areaId)}?historyBack=1`;
}

export async function executeEntityAction(
  hass: HomeAssistant | undefined,
  entityId: string,
  action: EntityAction
): Promise<void> {
  const entity = ensureWritable(hass, entityId);
  if (action === "toggle") {
    if (!TOGGLE_DOMAINS.has(entity.domain)) throw new Error(localize(hass, "error.unsupported_action"));
    return call(hass, entity.domain, entity.state === "on" ? "turn_off" : "turn_on", entity.entityId);
  }
  if (action === "activate" && (entity.domain === "scene" || entity.domain === "script" || entity.domain === "automation")) {
    return call(hass, entity.domain, entity.domain === "automation" ? "trigger" : "turn_on", entity.entityId);
  }
  if (action === "press" && entity.domain === "button") return call(hass, "button", "press", entity.entityId);
  throw new Error(localize(hass, "error.unsupported_action"));
}

/**
 * 直接按描述发一次服务调用（户型图的快捷操作面板用）。
 *
 * 与 executeEntityAction 的区别：那个按"实体 + 动作名"推断该调什么，
 * 这里调用方已经把 domain / service / data 算好了（见 domain/floorplan/controls.ts）。
 * entity_id 始终带 target，避免多实体同名服务时作用范围不明。
 */
export async function callEntityService(
  hass: HomeAssistant | undefined,
  entityId: string,
  spec: { domain: string; service: string; data?: Record<string, unknown> }
): Promise<void> {
  if (!hass || hass.connected === false) throw new Error(localize(hass, "error.not_connected"));
  const state = hass.states?.[entityId];
  if (!state) throw new Error(localize(hass, "error.entity_missing"));
  if (state.state === "unavailable") throw new Error(localize(hass, "error.entity_unavailable"));
  if (!hass.callService) throw new Error(localize(hass, "error.not_connected"));
  await hass.callService(spec.domain, spec.service, spec.data ?? {}, { entity_id: entityId });
}

export async function turnOffLights(hass: HomeAssistant | undefined, entityIds: string[]): Promise<number> {
  const writableLights = entityIds
    .map((entityId) => normalizeEntity(hass, entityId))
    .filter((entity): entity is NormalizedEntity => !!entity && entity.domain === "light" && entity.available && !entity.readOnly && entity.state === "on");
  for (const entity of writableLights) {
    await call(hass, "light", "turn_off", entity.entityId);
  }
  return writableLights.length;
}

export function actionFor(entity: NormalizedEntity): EntityAction | "" {
  if (["light", "switch", "fan"].includes(entity.domain)) return "toggle";
  if (["scene", "script", "automation"].includes(entity.domain)) return "activate";
  if (entity.domain === "button") return "press";
  return "";
}

export function actionLabel(hass: HomeAssistant | undefined, entity: NormalizedEntity, action: EntityAction): string {
  if (action === "activate") return localize(hass, "action.activate");
  if (action === "press") return localize(hass, "action.press");
  return entity.state === "on" ? localize(hass, "action.turn_off") : localize(hass, "action.turn_on");
}

function ensureWritable(hass: HomeAssistant | undefined, entityId: string): NormalizedEntity {
  if (!hass || hass.connected === false) throw new Error(localize(hass, "error.not_connected"));
  const entity = normalizeEntity(hass, entityId);
  if (!entity) throw new Error(localize(hass, "error.entity_missing"));
  if (!entity.available || entity.readOnly) throw new Error(localize(hass, "error.entity_unavailable"));
  return entity;
}

async function call(hass: HomeAssistant | undefined, domain: string, service: string, entityId: string): Promise<void> {
  if (!hass?.callService) throw new Error(localize(hass, "error.not_connected"));
  await hass.callService(domain, service, { entity_id: entityId });
}
