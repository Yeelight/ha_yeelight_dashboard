// 编辑器的 3D 预览面板：当前楼层的挤出渲染 + 观察角控制。
// 边画边看——doc、楼层、视角任一变化都会让面板重渲染这一块。
import { html, nothing, svg, type TemplateResult } from "lit";

import { FloorplanGeometryLayer } from "../../../domain/floorplan/types";
import { ISO_PRESET, buildIsoScene, isoSceneViewBox, type IsoViewPreset } from "../../../domain/floorplan/projection";

export type Preview3dState = {
  enabled: boolean;
  yaw: number;
  pitch: number;
  layer: FloorplanGeometryLayer | null;
};

export type Preview3dHandlers = {
  onToggle: (enabled: boolean) => void;
  onYaw: (yaw: number) => void;
  onPitch: (pitch: number) => void;
  onPreset: (preset: IsoViewPreset) => void;
};

const PRESETS: Array<{ key: IsoViewPreset; label: string }> = [
  { key: "iso", label: "等轴测" },
  { key: "top", label: "正俯视" },
  { key: "elevation", label: "立面" }
];

export function renderPreview3d(state: Preview3dState, handlers: Preview3dHandlers): TemplateResult {
  const scene = state.layer ? buildIsoScene(state.layer, state.yaw, state.pitch) : null;
  const box = scene ? isoSceneViewBox(scene) : null;
  return html`
    <div class="preview3d">
      <div class="pv3d-head">
        <label class="pv3d-toggle">
          <input
            type="checkbox"
            .checked=${state.enabled}
            @change=${(event: Event) => handlers.onToggle((event.target as HTMLInputElement).checked)}
          />
          3D 预览（当前楼层，边画边看）
        </label>
        ${state.enabled
          ? html`
              <label class="pv3d-slider">视角
                <input
                  type="range"
                  min="0"
                  max="359"
                  .value=${String(state.yaw)}
                  @input=${(event: Event) => handlers.onYaw(Number((event.target as HTMLInputElement).value))}
                />
              </label>
              <label class="pv3d-slider">俯仰
                <input
                  type="range"
                  min=${ISO_PRESET.minPitch}
                  max=${ISO_PRESET.maxPitch}
                  .value=${String(state.pitch)}
                  @input=${(event: Event) => handlers.onPitch(Number((event.target as HTMLInputElement).value))}
                />
              </label>
              <div class="pv3d-presets">
                ${PRESETS.map(
                  (item) => html`<button @click=${() => handlers.onPreset(item.key)}>${item.label}</button>`
                )}
              </div>
            `
          : nothing}
      </div>
      ${state.enabled && scene && box
        ? svg`<svg viewBox="${box.minX} ${box.minY} ${box.width} ${box.height}">
            ${scene.faces.map(
              (face) => svg`<polygon
                class="pv3d-face ${face.kind}"
                points=${face.points.map((point) => `${point.sx},${point.sy}`).join(" ")}
              ></polygon>`
            )}
            ${scene.doorLines.map(
              (line) => svg`<line class="pv3d-door" x1=${line.a.sx} y1=${line.a.sy} x2=${line.b.sx} y2=${line.b.sy}></line>`
            )}
            ${scene.windowLines.map(
              (line) => svg`<line class="pv3d-window" x1=${line.a.sx} y1=${line.a.sy} x2=${line.b.sx} y2=${line.b.sy}></line>`
            )}
            ${scene.labels.map(
              (label) => svg`<text class="pv3d-label" x=${label.at.sx} y=${label.at.sy}>${label.text}</text>`
            )}
          </svg>`
        : state.enabled
          ? html`<p class="pv3d-empty">画至少一个房间后可以看到 3D 预览。</p>`
          : nothing}
    </div>
  `;
}
