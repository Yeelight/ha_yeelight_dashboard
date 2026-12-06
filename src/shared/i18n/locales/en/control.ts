/**
 * 户型图设备快捷操作浮层里的控件文案。
 *
 * 键名与 domain/floorplan/controls.ts 产出的 control.id / action.label 一一对应：
 * 新增控件时在这里补一条，浮层按 `control.<id>` 查，查不到就显示原键名（见 device-sheet.ts）。
 */
export const EN_CONTROL = {
  "control.power": "Power",
  "control.lock": "Door lock",
  "control.brightness": "Brightness",
  "control.color_temp": "Color temperature",
  "control.color": "Color",
  "control.speed": "Speed",
  "control.cover": "Curtain",
  "control.open": "Open",
  "control.close": "Close",
  "control.stop": "Stop",
  "control.position": "Position",
  "control.mode": "Mode",
  "control.target_temp": "Target temperature",
  "control.now_playing": "Now playing",
  "control.transport": "Playback",
  "control.previous": "Previous",
  "control.next": "Next",
  "control.play": "Play",
  "control.pause": "Pause",
  "control.turn_on": "Turn on",
  "control.turn_off": "Turn off",
  "control.volume": "Volume",
  "control.activate": "Activate",
  "control.press": "Press",
  "control.run": "Run",
  "control.snapshot": "Snapshot",
  "control.weather": "Weather",
  "control.state": "State",
  "control.humidity": "Target humidity",
  "control.valve": "Valve",
  "control.vacuum": "Robot vacuum",
  "control.start": "Start",
  "control.return": "Return to dock",
  "control.more_info": "More settings",
  "control.unavailable": "This device is no longer available. Link it again to control it here.",
  "control.call_failed": "The action failed. Try again."
} as const;
