// 未绑定 HA 实体的物件，在仪表盘上的「本地快捷状态」。
//
// 没绑设备的门、窗、灯、风扇点了不该只得到一句"去绑定"：用户想先在图上把玩一下效果。
// 这里把这类物件的状态做成与绑定实体同一个形状（BoundEntityState），
// 2D / 3D 渲染就不用再分"绑定的"和"本地的"两套分支——它们读的是同一张状态表。
//
// 状态只活在宿主组件的内存里：刷新页面即恢复默认，不写回户型文档。
// 纯函数、无副作用，便于单测。

import { furnitureCategory, isLightKey } from "./catalog";
import type { ControlDescriptor, ServiceCallSpec } from "./controls";
import type { BoundEntityState } from "./entities";
import type { FloorplanFurnitureGeometry } from "./types";

/** 本地快捷控件的 id：也是浮层回传操作时的 controlId。 */
export const LOCAL_CONTROL_POWER = "power";
export const LOCAL_CONTROL_BRIGHTNESS = "brightness";
export const LOCAL_CONTROL_POSITION = "position";

/**
 * 本地控件的一次"调用"：不发 HA 服务，只是把新值带回宿主。
 * 借 ServiceCallSpec 这个壳（浮层的控件渲染只认它），domain 填控件 id、value 是滑杆新值。
 */
function localCall(controlId: string, value?: number): ServiceCallSpec {
  return { domain: controlId, service: "local", ...(value === undefined ? {} : { data: { value } }) };
}

/** 读回本地控件调用里的值（没有就是开关翻转）。 */
export function localCallValue(spec: ServiceCallSpec): number | undefined {
  const data = spec.data as { value?: unknown } | undefined;
  return typeof data?.value === "number" ? data.value : undefined;
}

/**
 * 一件未绑定物件的本地状态。
 * - `open`：开合程度 0–100（门 / 窗 / 帘轨；100 = 全开）
 * - `on`：开关（灯具、电器）
 * - `brightness`：亮度 0–100（仅灯具）
 */
export type LocalFixtureState = {
  open?: number;
  on?: boolean;
  brightness?: number;
};

/** 未绑定物件点开后给哪组快捷控件。 */
export type FixtureQuickAction = "opening" | "light" | "power" | "none";

/** 开合类家具：给「开合程度」滑杆，2D / 3D 按比例收放。 */
export const COVER_FURNITURE_TYPES: ReadonlySet<string> = new Set([
  "curtain",
  "curtain-track",
  "curtain-bot",
  "curtain-motor",
  "blind",
  "shutter",
  "awning"
]);

/** 屏幕类电器：开着时 3D 屏幕自发光、2D 屏幕填亮色。 */
export const SCREEN_FURNITURE_TYPES: ReadonlySet<string> = new Set([
  "tv",
  "monitor",
  "smart-panel",
  "full-screen-panel",
  "smart-display",
  "microwave"
]);

/**
 * 整组都是"可开关电器"的目录分组，以及组里例外（没有开关语义的从属设备）。
 * 显式清单之外再按分组兜一层，目录新增同类设备时不必回来改这里。
 */
const POWER_GROUPS: ReadonlySet<string> = new Set(["appliance", "climate", "living"]);
const POWER_GROUP_EXCLUSIONS: ReadonlySet<string> = new Set(["ac-outdoor", "buffer-tank", "water-softener"]);
const POWER_TYPES: ReadonlySet<string> = new Set([
  // 智能设备
  "camera",
  "smart-display",
  "smart-speaker",
  "smart-panel",
  "full-screen-panel",
  "smart-plug",
  "smart-socket",
  "smart-switch",
  "smart-switch-2",
  "smart-switch-3",
  "wireless-switch",
  "siren",
  "garage-opener",
  "smart-lock",
  "doorbell",
  "intercom",
  "ir-hub",
  "scent-diffuser",
  "pet-feeder",
  "irrigation-controller",
  "ac-companion",
  "robot-mower",
  // 屏幕：显示器、投影仪这类不在电器分组里的"会亮的东西"
  "monitor",
  "projector",
  "water-valve",
  "gas-valve",
  "thermostat",
  // 厨房电器
  "microwave",
  "oven",
  "dishwasher",
  "range-hood",
  "coffee-machine",
  "kettle",
  "rice-cooker",
  "toaster",
  "air-fryer",
  "water-dispenser",
  "fridge",
  "chest-freezer",
  // 卫浴 / 办公 / 健身 / 其它
  "bathroom-heater",
  "towel-warmer",
  "computer-tower",
  "laptop",
  "printer",
  "shredder",
  "treadmill",
  "elliptical",
  "exercise-bike",
  "rowing-machine",
  "massage-chair",
  "diffuser",
  "handheld-vacuum",
  "sprinkler",
  "gate",
  "home-battery",
  "inverter",
  "ups",
  "wallbox"
]);

/** 这件家具有没有"开 / 关"语义（电器）。 */
export function isPowerFurniture(type: string): boolean {
  if (POWER_GROUP_EXCLUSIONS.has(type)) return false;
  if (POWER_TYPES.has(type)) return true;
  return POWER_GROUPS.has(furnitureCategory(type).group);
}

/**
 * 未绑定物件点开后给哪组控件：
 * 灯具 → 开关 + 亮度；帘轨类 → 开合程度；电器 → 开关；纯陈设 → 只有一句说明。
 */
export function fixtureQuickAction(item: { type: string; lightKind: string | null }): FixtureQuickAction {
  if (item.lightKind !== null || isLightKey(item.type)) return "light";
  if (COVER_FURNITURE_TYPES.has(item.type)) return "opening";
  if (isPowerFurniture(item.type)) return "power";
  return "none";
}

/** 门 / 窗给哪组控件：纯门洞没有扇，没有开合可言。 */
export function openingQuickAction(kind: string): FixtureQuickAction {
  return kind === "opening" ? "none" : "opening";
}

const LOCAL_HEX = "#c8c8c8";

function clampPercent(value: number | undefined, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/** 开合程度 0–100 的读数：全开 / 全关不叠字（与绑定 cover 的徽标口径一致）。 */
export function openingValueText(open: number): string | null {
  return open > 0 && open < 100 ? `${open}%` : null;
}

/** 本地状态合成的域：决定 2D / 3D 按哪套视觉语言表达（灯发光、cover 转扇、switch 亮点）。 */
function localDomain(action: FixtureQuickAction): string {
  switch (action) {
    case "light":
      return "light";
    case "opening":
      return "cover";
    case "power":
      return "switch";
    default:
      return "other";
  }
}

/**
 * 把一件未绑定物件的本地状态折成与绑定实体同形状的快照。
 * 没设置过的字段按默认：门窗默认关、灯默认灭。
 */
export function localFixtureState(
  action: FixtureQuickAction,
  local: LocalFixtureState | undefined
): BoundEntityState {
  const open = clampPercent(local?.open, 0);
  const on = action === "opening" ? open > 0 : action !== "none" && local?.on === true;
  const level = clampPercent(local?.brightness, 100);
  const brightness = action === "light" && on ? Math.round((level / 100) * 255) : null;
  return {
    entityId: "",
    available: true,
    domain: localDomain(action),
    on,
    brightness,
    colorTempKelvin: null,
    rgb: null,
    hex: LOCAL_HEX,
    canBrightness: action === "light",
    canColorTemp: false,
    canColor: false,
    colorMode: null,
    isScene: false,
    name: "",
    state: action === "opening" ? (open > 0 ? "open" : "closed") : on ? "on" : "off",
    valueText: action === "opening" ? openingValueText(open) : null,
    position: action === "opening" ? open : null
  };
}

/**
 * 把本地状态并进绑定状态表：已绑定的物件以 HA 为准（本地状态对它无效），
 * 没绑定、又有快捷控件、且用户动过的物件补一条合成状态。不修改入参。
 */
/** 写过至少一个键才算"有本地状态"：空对象不该让一件从没碰过的物件凭空进状态表。 */
function hasLocalState(local: LocalFixtureState | undefined): boolean {
  return Boolean(local) && Object.keys(local ?? {}).length > 0;
}

export function mergeLocalFixtureStates(
  bound: Map<string, BoundEntityState>,
  furniture: readonly FloorplanFurnitureGeometry[],
  locals: Readonly<Record<string, LocalFixtureState>>
): Map<string, BoundEntityState> {
  const entries: Array<[string, BoundEntityState]> = [];
  let changed = false;
  for (const item of furniture) {
    const live = bound.get(item.id);
    if (live) {
      entries.push([item.id, live]);
      continue;
    }
    if (item.entityId) continue;
    const local = locals[item.id];
    if (!hasLocalState(local)) continue;
    const action = fixtureQuickAction(item);
    if (action === "none") continue;
    entries.push([item.id, localFixtureState(action, local)]);
    changed = true;
  }
  // 没有任何本地状态：原表原样返回，宿主的缓存键不必白变一次
  if (!changed) return bound;
  return new Map(entries);
}

/**
 * 门 / 窗的本地开合并进绑定状态表。
 * 纯门洞 / 纯窗洞没有开合，不给本地状态；没绑定且没拖过滑杆的门窗不占位。
 * 绑了非 cover 实体（门锁 / 传感器）且拖过滑杆的门窗：开合取本地值，其余状态仍是实体的。
 */
export function mergeLocalOpeningStates(
  bound: Map<string, BoundEntityState>,
  openings: ReadonlyArray<{ id: string; entityId: string | null; kind: string }>,
  locals: Readonly<Record<string, LocalFixtureState>>
): Map<string, BoundEntityState> {
  const entries: Array<[string, BoundEntityState]> = [];
  let changed = false;
  for (const opening of openings) {
    const live = bound.get(opening.id);
    if (live) {
      // 绑的是窗帘电机这类 cover：开合以 HA 为准。
      // 绑的是门锁 / 传感器这类没有"开合位置"的实体：门扇的开合只是图上的预览，
      // 取本地拖出来的值；实体的状态（上没上锁、在不在线）照旧保留。
      const local = locals[opening.id];
      if (live.domain === "cover" || !hasLocalState(local)) {
        entries.push([opening.id, live]);
        continue;
      }
      entries.push([opening.id, { ...live, position: localFixtureState("opening", local).position }]);
      changed = true;
      continue;
    }
    if (opening.entityId || !hasLocalState(locals[opening.id]) || openingQuickAction(opening.kind) === "none") continue;
    entries.push([opening.id, localFixtureState("opening", locals[opening.id])]);
    changed = true;
  }
  if (!changed) return bound;
  return new Map(entries);
}

const percentText = (value: number): string => `${Math.round(value)}%`;

/**
 * 未绑定物件浮层里的控件，按快捷操作类型给：
 * - 灯具：开关 + 亮度（亮度只在开着时有意义，关着时置灰）；
 * - 帘轨类：开合程度 0–100；
 * - 电器：开关；
 * - 纯陈设：没有控件（浮层只给一句说明 + 去绑定）。
 * 控件外观复用设备浮层那套（同一个渲染函数），只是"调用"落到本地状态。
 */
export function describeFixtureControls(action: FixtureQuickAction, local: LocalFixtureState | undefined): ControlDescriptor[] {
  const open = clampPercent(local?.open, 0);
  switch (action) {
    case "opening":
      return [
        {
          kind: "slider",
          id: LOCAL_CONTROL_POSITION,
          icon: "mdi:curtains",
          label: "position",
          value: open,
          min: 0,
          max: 100,
          step: 1,
          format: percentText,
          call: (value) => localCall(LOCAL_CONTROL_POSITION, value)
        }
      ];
    case "light": {
      const on = local?.on === true;
      return [
        {
          kind: "toggle",
          id: LOCAL_CONTROL_POWER,
          icon: "mdi:power",
          label: "power",
          on,
          call: localCall(LOCAL_CONTROL_POWER)
        },
        {
          kind: "slider",
          id: LOCAL_CONTROL_BRIGHTNESS,
          icon: "mdi:brightness-6",
          label: "brightness",
          value: clampPercent(local?.brightness, 100),
          min: 1,
          max: 100,
          step: 1,
          format: percentText,
          call: (value) => localCall(LOCAL_CONTROL_BRIGHTNESS, value),
          ...(on ? {} : { inactive: true })
        }
      ];
    }
    case "power":
      return [
        {
          kind: "toggle",
          id: LOCAL_CONTROL_POWER,
          icon: "mdi:power",
          label: "power",
          on: local?.on === true,
          call: localCall(LOCAL_CONTROL_POWER)
        }
      ];
    default:
      return [];
  }
}

/**
 * 一次本地操作落回本地状态（返回新对象，不改入参）：
 * 开关翻转 `on`；亮度 / 开合程度直接取值（0–100 夹紧）。
 */
export function applyLocalControl(
  action: FixtureQuickAction,
  local: LocalFixtureState | undefined,
  controlId: string,
  value?: number
): LocalFixtureState | null {
  if (action === "none") return null;
  const next: LocalFixtureState = { ...local };
  if (controlId === LOCAL_CONTROL_POWER) {
    next.on = !local?.on;
    // 开灯时亮度没设过就按全亮；关灯不动亮度，下次开还是原来的亮度
    if (action === "light" && next.on && next.brightness === undefined) next.brightness = 100;
    return next;
  }
  if (controlId === LOCAL_CONTROL_POSITION) {
    next.open = clampPercent(value, 0);
    return next;
  }
  if (controlId === LOCAL_CONTROL_BRIGHTNESS) {
    next.brightness = clampPercent(value, 100);
    if (!local?.on) next.on = true;
    return next;
  }
  return null;
}
