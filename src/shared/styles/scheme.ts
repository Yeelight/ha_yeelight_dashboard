/**
 * 卡片到底处在浅色还是深色。
 *
 * HA 给 <html> 设的 color-scheme 取自「用户资料里的深色开关 / 系统偏好」，不带 modes 的静态主题
 * （Yeelight Light / Panel / Classic）会被 HA 一律当成浅色处理——所以不能靠 light-dark()，
 * 得看卡面背景的真实亮度。判断结果写在 data-scheme 上，令牌在 tokens.ts 里按它取值。
 */

/** 卡面亮度高于这个值算浅色（白 1.0、米白 0.9、易来深色卡面 0.01～0.03）。 */
const LIGHT_SURFACE_LUMINANCE = 0.4;

export type ColorScheme = "light" | "dark";

function parseRgb(color: string): [number, number, number] | undefined {
  const value = color.trim();
  let rgb: [number, number, number] | undefined;
  const hex = /^#([0-9a-f]{3,8})$/i.exec(value);
  if (hex) {
    let digits = hex[1];
    if (digits.length === 3 || digits.length === 4) digits = [...digits].map((digit) => digit + digit).join("");
    if (digits.length >= 6) rgb = [0, 2, 4].map((offset) => parseInt(digits.slice(offset, offset + 2), 16)) as [number, number, number];
  } else {
    // 全透明的背景等于没有背景，不算数。
    const functional = /^rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(value);
    if (functional && functional[4] !== "0") rgb = [Number(functional[1]), Number(functional[2]), Number(functional[3])];
  }
  if (!rgb || rgb.some((channel) => !Number.isFinite(channel))) return undefined;
  return rgb;
}

/** 只有暖琥珀色系的易来主题需要覆写 --yd-primary-text 琥珀文字兜底；蓝色系（如 Yeelight Classic）保持走主色混色，不强制落回琥珀。 */
function isWarmBrandAccent(color: string): boolean {
  const rgb = parseRgb(color);
  if (!rgb) return true;
  return rgb[0] > rgb[2];
}

/** WCAG 相对亮度。透明、空串、还没算出来的值（jsdom、var()）返回 undefined。 */
export function relativeLuminance(color: string): number | undefined {
  const rgb = parseRgb(color);
  if (!rgb) return undefined;
  const linear = rgb.map((channel) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

export function colorSchemeOf(background: string): ColorScheme | undefined {
  const luminance = relativeLuminance(background);
  if (luminance === undefined) return undefined;
  return luminance > LIGHT_SURFACE_LUMINANCE ? "light" : "dark";
}

/**
 * 在元素上标出 data-scheme（浅 / 深色）和 data-brand="yeelight"（根上带 --yl-accent 的易来主题）。
 * 背景取自 probe（默认是影子树里的 ha-card）；读不出背景时退回 HA 的深色开关，再不行就不标，令牌走默认值。
 */
export function applyColorScheme(host: HTMLElement, options: { probe?: Element | null; darkMode?: boolean } = {}): ColorScheme | undefined {
  const probe = options.probe === undefined ? host.shadowRoot?.querySelector("ha-card") : options.probe;
  const background = probe ? surfaceColor(probe) : "";
  const scheme = colorSchemeOf(background) ?? (typeof options.darkMode === "boolean" ? (options.darkMode ? "dark" : "light") : undefined);
  if (scheme) host.setAttribute("data-scheme", scheme);
  else host.removeAttribute("data-scheme");
  const brandAccent = getComputedStyle(host).getPropertyValue("--yl-accent").trim();
  if (brandAccent && !brandAccent.includes("var(") && isWarmBrandAccent(brandAccent)) host.setAttribute("data-brand", "yeelight");
  else host.removeAttribute("data-brand");
  return scheme;
}

/**
 * 卡面用的背景色。先读 --yd-surface：自定义属性不算进 CSS 过渡，主题一换立刻就是新值；
 * 读不到（通用主题、jsdom）再退回 ha-card 的 background-color——它可能正在过渡中途，
 * 所以调度方会在过渡结束后再核对一次（见 scheduleColorSchemeSync）。
 */
function surfaceColor(probe: Element): string {
  const style = getComputedStyle(probe);
  return style.getPropertyValue("--yd-surface").trim() || style.backgroundColor;
}

/** HA 给卡面背景做的过渡大约 300ms；过渡结束后再读一次，免得读到过渡中途的旧底色。 */
const TRANSITION_SETTLE_MS = 400;

type SchemeHost = HTMLElement & { __colorSchemeFrame?: number; __colorSchemeTimer?: ReturnType<typeof setTimeout> };

/**
 * 主题切换后等一帧再判断：HA 是先把变量刷到 <html> 上、再把新的 hass 发下来，
 * 同一帧里立刻去读会读到旧值。多次触发合并到同一帧；过渡结束后再核对一次。
 */
export function scheduleColorSchemeSync(host: HTMLElement, options: { probe?: Element; darkMode?: boolean } = {}): void {
  const state = host as SchemeHost;
  cancelColorSchemeSync(host);
  const run = () => {
    state.__colorSchemeFrame = undefined;
    applyColorScheme(host, options);
    if (typeof setTimeout === "function") state.__colorSchemeTimer = setTimeout(() => {
      state.__colorSchemeTimer = undefined;
      applyColorScheme(host, options);
    }, TRANSITION_SETTLE_MS);
  };
  if (typeof requestAnimationFrame === "function") state.__colorSchemeFrame = requestAnimationFrame(run);
  else run();
}

export function cancelColorSchemeSync(host: HTMLElement): void {
  const state = host as SchemeHost;
  if (state.__colorSchemeFrame && typeof cancelAnimationFrame === "function") cancelAnimationFrame(state.__colorSchemeFrame);
  if (state.__colorSchemeTimer) clearTimeout(state.__colorSchemeTimer);
  state.__colorSchemeFrame = undefined;
  state.__colorSchemeTimer = undefined;
}

/** hass.themes 里和明暗有关的三个值：换了才需要重新判断卡片是浅是深。 */
export type ThemeSignature = { themes: unknown; theme: string; darkMode: boolean | undefined };

export function themeSignature(hass: { themes?: unknown; selectedTheme?: { theme?: string; dark?: boolean } } | undefined): ThemeSignature {
  const themes = hass?.themes as { darkMode?: boolean; theme?: string } | undefined;
  // 个人资料里选的主题（selectedTheme）优先于全体默认主题；两者都没换才不用重新判断。
  return { themes, theme: hass?.selectedTheme?.theme || themes?.theme || "", darkMode: hass?.selectedTheme?.dark ?? themes?.darkMode };
}

export function themeChanged(previous: ThemeSignature | undefined, next: ThemeSignature): boolean {
  return !previous || previous.themes !== next.themes || previous.theme !== next.theme || previous.darkMode !== next.darkMode;
}
