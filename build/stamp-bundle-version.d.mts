import type { Plugin } from "vite";

/** 包内相对引用（未带指纹）：`"./shared.js"`。 */
export declare const BUNDLE_IMPORT_RE: RegExp;
/** 已带指纹的包内相对引用：`"./shared.js?v=0123456789ab"`。 */
export declare const STAMPED_IMPORT_RE: RegExp;
export declare const CONTENT_ID_LENGTH: number;

/** 把 `file` 里的相对说明符解析成相对产物根目录的路径（分隔符统一为 `/`）。 */
export declare function resolveBundleSpecifier(root: string, file: string, specifier: string): string;

/**
 * 给产物目录里所有包内引用盖上被引用文件的内容指纹，原地写回。
 * 返回「文件 → 指纹」。
 */
export declare function stampBundleFiles(root: string, files: readonly string[]): Map<string, string>;

/** 返回没盖指纹的包内引用、以及指向不存在文件的引用；空数组即通过。 */
export declare function findUnstampedReferences(root: string, files: readonly string[]): string[];

/** 把指定入口对 Vite 预加载助手的静态 import 换成内联实现；入口仍有别的静态 import 时抛错。返回被改写的入口。 */
export declare function inlineEntryPreload(
  root: string,
  files: readonly string[],
  entries: readonly string[]
): string[];

/** 发布闸门只盯 `entryFiles` 里的入口（其余入口允许静态 import）。 */
export declare function stampBundleVersionPlugin(options?: { entryFiles?: readonly string[] }): Plugin;
