import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { inlineEntryPreload } from "../build/stamp-bundle-version.mjs";

const ENTRY = "ha_yeelight_dashboard.js";
const HELPER_IMPORT = 'import { v as __vitePreload } from "./chunks/floorplan/editor.js?v=0123456789ab";\n';
const LOADER = 'var real = __vitePreload(() => import("./chunks/register.js?v=660bd02a9674"), __vite__mapDeps([0]), import.meta.url);\n';

const roots: string[] = [];

function bundle(entrySource: string): string {
  const root = mkdtempSync(join(tmpdir(), "yeelight-dashboard-entry-"));
  roots.push(root);
  writeFileSync(join(root, ENTRY), entrySource);
  return root;
}

afterEach(() => {
  while (roots.length > 0) rmSync(roots.pop() as string, { recursive: true, force: true });
});

describe("dashboard resource entry", () => {
  it("inlines Vite's preload helper so the entry has no static import left", () => {
    const root = bundle(`${HELPER_IMPORT}${LOADER}customElements.define("ll-strategy-dashboard-yeelight-dashboard", class extends HTMLElement {});\n`);
    expect(inlineEntryPreload(root, [ENTRY], [ENTRY])).toEqual([ENTRY]);
    const code = readFileSync(join(root, ENTRY), "utf8");
    expect(code.startsWith("const __vitePreload =")).toBe(true);
    expect(code).not.toMatch(/^\s*import\s/m);
    // 动态 import 原样保留：chunk 地址与内容指纹仍由打包器决定
    expect(code).toContain('import("./chunks/register.js?v=660bd02a9674")');
    expect(code).toContain("modulepreload");
    expect(code).toContain('customElements.define("ll-strategy-dashboard-yeelight-dashboard"');
  });

  it("fails the build when the entry keeps any other static import", () => {
    const root = bundle(`${HELPER_IMPORT}import { value } from "./chunks/shared.js";\n${LOADER}`);
    expect(() => inlineEntryPreload(root, [ENTRY], [ENTRY])).toThrow(/must not have static imports[\s\S]*import \{ value \} from "\.\/chunks\/shared\.js"/);
  });

  it("leaves an entry that never needed the helper untouched", () => {
    const root = bundle("customElements.define('x', class extends HTMLElement {});\n");
    expect(inlineEntryPreload(root, [ENTRY], [ENTRY])).toEqual([]);
    expect(readFileSync(join(root, ENTRY), "utf8")).not.toContain("__vitePreload");
  });

  it("fails when the guarded entry is missing from the bundle", () => {
    const root = bundle("export {};\n");
    expect(() => inlineEntryPreload(root, ["other.js"], [ENTRY])).toThrow(/entry not found in the bundle/);
  });
});
