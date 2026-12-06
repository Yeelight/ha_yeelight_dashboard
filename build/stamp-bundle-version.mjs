import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";

/**
 * 产物文件名固定，缓存靠「引用上的内容指纹」破。
 *
 * `/local` 的静态资源缓存 31 天。以前靠 `chunks/[name]-[hash].js` 让改过的 chunk 换名，
 * 代价是版本库里每次构建都是「删一批旧文件、加一批新文件」，没法按文件追改动。
 * 现在 chunk 落盘名固定为 `chunks/<模块>.js`，hash 挪到引用参数上：
 * `import "./shared.js?v=9f2c1c0b7d0e"`。
 *
 * 指纹与原来 `[hash]` 的语义一致——一个 chunk 的指纹由它**盖好依赖指纹之后的最终内容**
 * 决定，所以依赖变了，引用它的文件跟着变。没变的叶子（three.js、vendor）地址不变，
 * 浏览器缓存继续有效。
 */

/** 包内相对引用：入口 → `./chunks/…`，chunk → 同级/上层的 chunk，以及动态 import 的预加载表。 */
export const BUNDLE_IMPORT_RE = /(["'])(\.{1,2}\/[^"'\n]+?\.js)\1/g;
/** 已盖指纹的引用（与上面同一个字面量，只是 `.js` 后多了 `?v=`）。 */
export const STAMPED_IMPORT_RE = /(["'])(\.{1,2}\/[^"'\n]+?\.js)\?v=([0-9a-f]{12})\1/g;
/** 指纹里允许出现的值：仅十六进制，杜绝版本串里混进引号、空白把字面量截断。 */
export const CONTENT_ID_LENGTH = 12;

export function resolveBundleSpecifier(root, file, specifier) {
  return relative(root, resolve(root, dirname(file), specifier)).split(sep).join("/");
}

function contentId(text) {
  return createHash("sha256").update(text).digest("hex").slice(0, CONTENT_ID_LENGTH);
}

/**
 * 给 dist 里所有包内引用盖指纹，返回 `文件 → 指纹`。
 *
 * 必须按依赖顺序定稿：文件 X 引用 Y，X 的指纹要等 Y 的指纹盖进 X 之后才能算。
 * 循环依赖（A 引 B、B 引 A）没有先后，这一环共用一个指纹，否则永远定不下来。
 */
export function stampBundleFiles(root, files) {
  const sources = new Map();
  const dependencies = new Map();
  for (const file of files) {
    if (!file.endsWith(".js")) continue;
    const code = readFileSync(resolve(root, file), "utf8");
    sources.set(file, code);
    const targets = new Set();
    for (const match of code.matchAll(BUNDLE_IMPORT_RE)) {
      targets.add(resolveBundleSpecifier(root, file, match[2]));
    }
    dependencies.set(file, targets);
  }

  const ids = new Map();
  const stamp = (file) => {
    sources.set(
      file,
      sources.get(file).replace(BUNDLE_IMPORT_RE, (match, quote, specifier) => {
        const target = resolveBundleSpecifier(root, file, specifier);
        if (!ids.has(target)) return match;
        return `${quote}${specifier}?v=${ids.get(target)}${quote}`;
      })
    );
  };

  let pending = [...dependencies.keys()];
  for (;;) {
    const ready = pending.filter((file) => [...dependencies.get(file)].every((target) => ids.has(target)));
    if (ready.length === 0) {
      if (pending.length === 0) break;
      const cycleId = contentId(pending.map((file) => `${file}\0${sources.get(file)}`).join("\0"));
      for (const file of pending) ids.set(file, cycleId);
      pending.forEach(stamp);
      break;
    }
    for (const file of ready) {
      stamp(file);
      ids.set(file, contentId(sources.get(file)));
    }
    pending = pending.filter((file) => !ids.has(file));
  }

  for (const [file, code] of sources) writeFileSync(resolve(root, file), code);
  return ids;
}

/**
 * 通读产物，核对每条包内引用都盖了指纹、指向的文件都在。
 * 返回没盖指纹的引用清单；空数组即通过。
 */
export function findUnstampedReferences(root, files) {
  const known = new Set(files);
  const unstamped = [];
  for (const file of files) {
    if (!file.endsWith(".js")) continue;
    const code = readFileSync(resolve(root, file), "utf8");
    for (const match of code.matchAll(BUNDLE_IMPORT_RE)) {
      const target = resolveBundleSpecifier(root, file, match[2]);
      if (known.has(target)) unstamped.push(`${file} -> ${match[2]}`);
    }
    for (const match of code.matchAll(STAMPED_IMPORT_RE)) {
      if (!known.has(resolveBundleSpecifier(root, file, match[2]))) {
        unstamped.push(`${file} -> ${match[2]}?v=${match[3]} (missing file)`);
      }
    }
  }
  return unstamped;
}

/**
 * 入口里一条静态 import 都不许有。
 *
 * 仪表盘入口必须在「被浏览器执行的那一刻」就把 strategy 元素注册上（HA 只等 5 秒），
 * 任何静态 import 都会把注册时刻拖到那个依赖下载、解析完之后。`import type` 编译后不存在，不算。
 */
const STATIC_IMPORT_RE = /^\s*(?:import(?!\s+type\b)|export)\s[^;]*?\sfrom\s+["'][^"']+["'];?/mg;

/**
 * Vite 给带动态 import 的模块套的预加载助手。多个入口共用时，打包器会把它单独放进某个
 * 共享 chunk，再让入口静态 import 它——仪表盘入口因此依赖一个带着整套编辑器代码的 chunk。
 * 这里把助手原样内联回入口（逻辑与 Vite 的 preload-helper 一致，ES 产物不需要 __VITE_IS_MODERN__ 判断）。
 */
const PRELOAD_HELPER_SOURCE = `const __vitePreload = (() => {
  const scriptRel = "modulepreload";
  const assetsURL = (dep, importerUrl) => new URL(dep, importerUrl).href;
  const seen = {};
  const handlePreloadError = (err) => {
    const event = new Event("vite:preloadError", { cancelable: true });
    event.payload = err;
    window.dispatchEvent(event);
    if (!event.defaultPrevented) throw err;
  };
  return (baseModule, deps, importerUrl) => {
    let promise = Promise.resolve();
    if (deps && deps.length > 0) {
      const links = document.getElementsByTagName("link");
      promise = Promise.allSettled(
        deps.map((dep) => {
          dep = assetsURL(dep, importerUrl);
          if (dep in seen) return;
          seen[dep] = true;
          const isCss = dep.endsWith(".css");
          const cssSelector = isCss ? '[rel="stylesheet"]' : "";
          for (let i = links.length - 1; i >= 0; i -= 1) {
            const link = links[i];
            if (link.href === dep && (!isCss || link.rel === "stylesheet")) return;
          }
          if (document.querySelector(\`link[href="\${dep}"]\${cssSelector}\`)) return;
          const link = document.createElement("link");
          link.rel = isCss ? "stylesheet" : scriptRel;
          if (!isCss) link.as = "script";
          link.crossOrigin = "";
          link.href = dep;
          document.head.appendChild(link);
          if (isCss) {
            return new Promise((resolvePromise, reject) => {
              link.addEventListener("load", resolvePromise);
              link.addEventListener("error", () => reject(new Error(\`Unable to preload CSS for \${dep}\`)));
            });
          }
          return undefined;
        })
      );
    }
    return promise.then((results) => {
      for (const item of results || []) {
        if (item.status !== "rejected") continue;
        handlePreloadError(item.reason);
      }
      return baseModule().catch(handlePreloadError);
    });
  };
})();
`;

/** 入口对预加载助手的静态 import：`import { v as __vitePreload } from "./chunks/…";` */
const PRELOAD_HELPER_IMPORT_RE = /^import \{ \w+ as __vitePreload \} from "[^"\n]+";\n/m;

/**
 * 把指定入口对预加载助手的静态 import 换成内联实现，然后确认入口再无静态 import。
 * 返回被改写的入口清单；入口仍有别的静态 import 时直接抛错（这是发布闸门，不许静默放过）。
 */
export function inlineEntryPreload(root, files, entries) {
  const rewritten = [];
  for (const entry of entries) {
    if (!files.includes(entry)) throw new Error(`[stamp-bundle-version] entry not found in the bundle: ${entry}`);
    const file = resolve(root, entry);
    let code = readFileSync(file, "utf8");
    if (PRELOAD_HELPER_IMPORT_RE.test(code)) {
      code = `${PRELOAD_HELPER_SOURCE}${code.replace(PRELOAD_HELPER_IMPORT_RE, "")}`;
      writeFileSync(file, code);
      rewritten.push(entry);
    }
    const remaining = code.match(STATIC_IMPORT_RE) ?? [];
    if (remaining.length > 0) {
      throw new Error(
        `[stamp-bundle-version] ${entry} must not have static imports (HA waits only 5s for the strategy element):\n  ${remaining.map((line) => line.trim()).join("\n  ")}`
      );
    }
  }
  return rewritten;
}

/** Vite 插件：产物落盘后立刻盖指纹，dist/ 与发布 zip、config/www 拿到的都是同一份。 */
export function stampBundleVersionPlugin(options = {}) {
  let outputRoot = "";
  const entryFiles = options.entryFiles ?? [];
  return {
    name: "yeelight:stamp-bundle-version",
    apply: "build",
    configResolved(config) {
      outputRoot = resolve(config.root, config.build.outDir);
    },
    writeBundle(_options, bundle) {
      const files = Object.keys(bundle).sort();
      const inlined = inlineEntryPreload(outputRoot, files, entryFiles);
      if (inlined.length > 0) console.log(`[stamp-bundle-version] inlined preload helper into ${inlined.join(", ")}`);
      const ids = stampBundleFiles(outputRoot, files);
      const unstamped = findUnstampedReferences(outputRoot, files);
      if (unstamped.length > 0) {
        throw new Error(`[stamp-bundle-version] references left without a content id:\n  ${unstamped.join("\n  ")}`);
      }
      console.log(`[stamp-bundle-version] stamped ${ids.size} file(s) with content ids`);
    }
  };
}
