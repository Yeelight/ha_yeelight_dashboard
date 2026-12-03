/**
 * 户型图的设备控制面板：在卡片内直接控制灯/开关/窗帘，不必跳回设备页。
 *
 * 为什么是卡内浮层而不是原生 more-info 弹窗：
 * 用户在户型图上点一盏灯，预期是"就地把这盏灯调暗"，而不是被一个
 * 全屏设备详情打断上下文。社区方案（NeonPlan、ha_3Dapartment）也都是卡内面板。
 *
 * 这个模块只产模板，不改状态：所有交互都通过回调交回宿主组件，
 * 便于宿主统一处理 requestUpdate 与 3D 场景重绘。
 */
import { html, nothing, type TemplateResult } from "lit";

import {
  isControllable,
  relativeBrightness,
  type BoundEntityState
} from "../../../domain/floorplan/entities";

/** 面板要展示的一台设备。 */
export type PanelDevice = {
  /** 家具 id（用于回传定位） */
  fixtureId: string;
  state: BoundEntityState;
};

/** 用户操作意图：宿主据此调 HA 服务。 */
export type PanelIntent =
  | { kind: "toggle"; fixtureId: string; entityId: string; on: boolean }
  | { kind: "brightness"; fixtureId: string; entityId: string; value: number }
  | { kind: "colorTemp"; fixtureId: string; entityId: string; kelvin: number }
  | { kind: "color"; fixtureId: string; entityId: string; hex: string }
  /** 情景：一次性动作，没有参数 */
  | { kind: "activateScene"; fixtureId: string; entityId: string }
  | { kind: "close" };

/**
 * 色温档位：不做 2000-6500K 连续滑杆。
 *
 * 连续滑杆在触屏上几乎调不准，而家用灯的色温其实只有几个选择；
 * 给 5 个档位既好点又能覆盖真实需求。
 */
const COLOR_TEMP_PRESETS: Array<{ kelvin: number; label: string }> = [
  { kelvin: 2700, label: "暖黄" },
  { kelvin: 3000, label: "暖白" },
  { kelvin: 4000, label: "自然" },
  { kelvin: 5000, label: "冷白" },
  { kelvin: 6500, label: "日光" }
];

/** 常用色板：比取色器快，覆盖氛围灯的主要诉求。 */
const COLOR_SWATCHES = ["#ff3b30", "#ff9500", "#ffcc00", "#34c759", "#00c7be", "#007aff", "#5856d6", "#af52de", "#ff2d55", "#ffffff"];

/** 亮度滑杆的一个档位值 → 百分比文案。 */
function percentText(value: number): string {
  return `${Math.round((value / 255) * 100)}%`;
}

/** 渲染一台设备的控制内容。 */
function renderDeviceControls(device: PanelDevice, onIntent: (intent: PanelIntent) => void): TemplateResult {
  const { state, fixtureId } = device;

  if (!state.available) {
    return html`<p class="fp-panel-note">设备当前不可用（可能在离线或已删除）。</p>`;
  }

  if (!isControllable(state)) {
    return html`<p class="fp-panel-note">这是一台只读设备（${state.domain}），户型图只显示它的状态。</p>`;
  }

  // 情景没有状态也没有可调属性，只给一个"执行"按钮
  if (state.isScene) {
    return html`
      <p class="fp-panel-note">情景没有开关状态，点下面的按钮立即执行。</p>
      <button class="fp-panel-scene" type="button" @click=${() => onIntent({ kind: "activateScene", fixtureId, entityId: state.entityId })}>
        执行「${state.name}」
      </button>
    `;
  }

  const controls: TemplateResult[] = [];

  // 开关：所有可控设备都有
  controls.push(html`
    <div class="fp-panel-row">
      <span class="fp-panel-label">开关</span>
      <button
        class="fp-panel-switch ${state.on ? "on" : ""}"
        type="button"
        aria-pressed=${state.on ? "true" : "false"}
        @click=${() => onIntent({ kind: "toggle", fixtureId, entityId: state.entityId, on: !state.on })}
      >
        <span class="knob"></span>
        <span class="text">${state.on ? "开" : "关"}</span>
      </button>
    </div>
  `);

  // 亮度：只有灯且上报了 brightness 属性
  if (state.canBrightness) {
    const value = state.brightness ?? 0;
    controls.push(html`
      <div class="fp-panel-row">
        <span class="fp-panel-label">亮度</span>
        <input
          class="fp-panel-range"
          type="range"
          min="1"
          max="255"
          .value=${String(value)}
          @input=${(event: Event) => {
            const target = event.currentTarget as HTMLInputElement;
            onIntent({ kind: "brightness", fixtureId, entityId: state.entityId, value: Number(target.value) });
          }}
        />
        <span class="fp-panel-value">${percentText(value)}</span>
      </div>
    `);
  }

  // 色温：只给支持 color_temp 的灯
  if (state.canColorTemp) {
    controls.push(html`
      <div class="fp-panel-row wrap">
        <span class="fp-panel-label">色温</span>
        <div class="fp-panel-chips">
          ${COLOR_TEMP_PRESETS.map(
            (preset) => html`
              <button
                class="fp-panel-chip ${Math.abs((state.colorTempKelvin ?? 0) - preset.kelvin) < 200 ? "on" : ""}"
                type="button"
                @click=${() => onIntent({ kind: "colorTemp", fixtureId, entityId: state.entityId, kelvin: preset.kelvin })}
              >
                ${preset.label}
              </button>
            `
          )}
        </div>
      </div>
    `);
  }

  // 颜色：只给支持 rgb 的灯
  if (state.canColor) {
    controls.push(html`
      <div class="fp-panel-row wrap">
        <span class="fp-panel-label">颜色</span>
        <div class="fp-panel-swatches">
          ${COLOR_SWATCHES.map(
            (hex) => html`
              <button
                class="fp-panel-swatch ${state.hex.toLowerCase() === hex.toLowerCase() ? "on" : ""}"
                type="button"
                style="--swatch: ${hex}"
                aria-label=${hex}
                @click=${() => onIntent({ kind: "color", fixtureId, entityId: state.entityId, hex })}
              ></button>
            `
          )}
        </div>
      </div>
    `);
  }

  return html`${controls}`;
}

/**
 * 面板底部的"当前状态"一行。
 *
 * 只对灯有意义，而且必须按能力分情况：
 * onoff 灯没有 brightness 属性，说"当前亮度 100%"是假的——
 * 用户会以为能调，点半天没有滑杆。能调亮度的才报百分比，
 * 能调色温/颜色的顺手把当前光色也报出来。
 */
function renderFoot(devices: PanelDevice[]): TemplateResult | typeof nothing {
  if (devices.length !== 1) return nothing;
  const state = devices[0].state;
  if (state.domain !== "light" || !state.available) return nothing;

  const parts: string[] = [];
  if (!state.on) {
    parts.push("灯已关闭");
  } else {
    if (state.canBrightness) parts.push(`亮度 ${Math.round(relativeBrightness(state) * 100)}%`);
    else parts.push("仅支持开关");
    if (state.canColorTemp && state.colorTempKelvin) parts.push(`${state.colorTempKelvin}K`);
    if (state.canColor && state.hex) parts.push(state.hex.toUpperCase());
  }

  return html`
    <div class="fp-panel-foot">
      <span class="fp-panel-brightness-hint">${parts.join(" · ")}</span>
    </div>
  `;
}

/**
 * 渲染控制面板。
 *
 * devices 为空时返回 nothing：没有绑定实体就不该出现浮层，
 * 否则用户点了房间出现一个空面板，会以为是 bug。
 */
export function renderDevicePanel(
  devices: PanelDevice[],
  onIntent: (intent: PanelIntent) => void
): TemplateResult | typeof nothing {
  if (devices.length === 0) return nothing;

  return html`
    <div class="fp-panel" role="dialog" aria-label="设备控制">
      <div class="fp-panel-head">
        <div class="fp-panel-titles">
          <strong class="fp-panel-title">${devices.length === 1 ? devices[0].state.name : `${devices.length} 台设备`}</strong>
          <span class="fp-panel-sub">${devices.length === 1 ? devices[0].state.entityId : "同一位置的多台设备"}</span>
        </div>
        <button class="fp-panel-close" type="button" aria-label="关闭" @click=${() => onIntent({ kind: "close" })}>
          ✕
        </button>
      </div>
      ${devices.map((device) => renderDeviceControls(device, onIntent))}
      ${renderFoot(devices)}
    </div>
  `;
}

/**
 * 未绑定设备的反馈面板。
 *
 * 用户在户型图上点了一件没绑实体的家具/设备，如果什么都不发生，
 * 他会以为"点击坏了"。这里明确告诉他：这台设备还没绑定，并给出绑定的入口。
 * 绑定本身在编辑器里做（要选实体，放在浮层里会把面板撑得很大）。
 */
export function renderUnboundPanel(kindLabel: string, onClose: () => void): TemplateResult {
  return html`
    <div class="fp-panel fp-panel-unbound" role="dialog" aria-label="设备未绑定">
      <div class="fp-panel-head">
        <div class="fp-panel-titles">
          <strong class="fp-panel-title">${kindLabel}</strong>
          <span class="fp-panel-sub">还没有绑定 HA 设备</span>
        </div>
        <button class="fp-panel-close" type="button" aria-label="关闭" @click=${onClose}>✕</button>
      </div>
      <p class="fp-panel-note">绑定后可以在这里直接控制开关、亮度、色温、颜色。</p>
      <a class="fp-panel-link" href="/lucore-floorplan-editor">去户型编辑器绑定 →</a>
    </div>
  `;
}
