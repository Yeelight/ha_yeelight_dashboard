import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
// bundle 按职责拆分后，dist/ 是两个入口 + chunks/ 共享分块。
// HACS 走 zip_release 整包分发（base.py 的 download_zip_files → extractall），
// 所以门禁校验的是「产物集合精确匹配」，不再是「只有一个文件」。
const entryFiles = ["ha_yeelight_dashboard.js", "ha_yeelight_floorplan_editor.js"];
const zipFile = "yeelight_dashboard.zip";
const hacs = JSON.parse(readFileSync(join(root, "hacs.json"), "utf8"));
const packageJson = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const readme = readFileSync(join(root, "README.md"), "utf8");
const readmeZh = readFileSync(join(root, "README_zh.md"), "utf8");
const viteConfig = readFileSync(join(root, "vite.config.ts"), "utf8");
// 打包脚本会把 yeelight_dashboard.zip 写在 dist/ 里，它属于发布载体而非产物。
const distFiles = existsSync(join(root, "dist"))
  ? readdirSync(join(root, "dist")).filter((file) => !file.startsWith(".") && file !== zipFile)
  : [];
const failures = [];

expect(hacs.filename === zipFile, "hacs.json filename must be the release zip that carries the whole bundle.");
expect(hacs.content_in_root === false, "hacs.json content_in_root must stay false for dist/ release layout.");
expect(hacs.zip_release === true, "hacs.json must set zip_release: the bundle has chunks HACS can only deliver as one archive.");
expect(!("country" in hacs), "hacs.json must not restrict countries for dashboard plugin publication.");
expect(!existsSync(join(root, "custom_components")), "frontend dashboard plugin must not ship custom_components/.");
expect(packageJson.scripts?.build === "vite build", "package.json build script must run vite build.");
expect(packageJson.scripts?.["test:browser"], "package.json must keep browser smoke validation.");
expect(packageJson.scripts?.["test:live"], "package.json must keep optional live HA smoke validation.");
expect(!viteConfig.includes("codeSplitting: false"), "vite.config.ts must not disable code splitting: the editor entry ships separately.");
expect(
  entryFiles.every((file) => distFiles.includes(file)),
  `dist/ must contain the entry bundles: ${entryFiles.join(", ")}.`,
);
expect(
  distFiles.every((file) => entryFiles.includes(file) || file === "chunks"),
  `dist/ must contain only the entry bundles plus chunks/, got: ${distFiles.join(", ")}.`,
);
expect(
  !existsSync(join(root, "dist"))
    || readdirSync(join(root, "dist/chunks"), { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".js")).length > 0,
  "dist/chunks/ must contain the shared chunks the entries import.",
);
expect(
  entryFiles.some((file) => readFileSync(join(root, "dist", file), "utf8").includes("./chunks/")),
  "entry bundles must reference chunks with relative paths so /local keeps resolving them.",
);
expect(existsSync(join(root, ".github/workflows/validate.yml")), "GitHub Actions validate workflow is required for HACS publication.");
expect(existsSync(join(root, ".github/workflows/release.yml")), "GitHub Actions release workflow is required for repeatable HACS asset publication.");
expect(readFileSync(join(root, ".github/workflows/validate.yml"), "utf8").includes("category: plugin"), "HACS validation workflow must use plugin category.");
expect(readFileSync(join(root, ".github/workflows/validate.yml"), "utf8").includes("playwright install --with-deps chromium"), "Validate workflow must install Playwright Chromium before browser smoke.");
expect(readFileSync(join(root, ".github/workflows/release.yml"), "utf8").includes("playwright install --with-deps chromium"), "Release workflow must install Playwright Chromium before browser smoke.");
expect(existsSync(join(root, "assets/screenshots/dashboard-preview.png")), "README must include a real dashboard screenshot for HACS review.");
expect(readme.includes(`/hacsfiles/ha_yeelight_dashboard/${entryFiles[0]}`), "README.md must document the HACS resource URL.");
expect(readme.includes(`/local/${entryFiles[0]}`), "README.md must document the manual local resource URL.");
expect(readme.includes("hacs_repository/?owner=Yeelight&repository=ha_yeelight_dashboard&category=plugin"), "README.md must include the HACS custom repository badge.");
expect(readme.includes("assets/screenshots/dashboard-preview.png"), "README.md must render the dashboard screenshot.");
expect(readmeZh.includes(`/hacsfiles/ha_yeelight_dashboard/${entryFiles[0]}`), "README_zh.md must document the HACS resource URL.");
expect(readmeZh.includes(`/local/${entryFiles[0]}`), "README_zh.md must document the manual local resource URL.");
expect(readmeZh.includes("hacs_repository/?owner=Yeelight&repository=ha_yeelight_dashboard&category=plugin"), "README_zh.md must include the HACS custom repository badge.");
expect(readmeZh.includes("assets/screenshots/dashboard-preview.png"), "README_zh.md must render the dashboard screenshot.");
expect(readme.includes("does not create a dashboard automatically"), "README.md must state that install does not auto-create dashboards.");
expect(readmeZh.includes("不会自动替用户创建一个仪表盘"), "README_zh.md must state that install does not auto-create dashboards.");
expect(readme.includes("Community dashboards"), "README.md must document the HA Community dashboards creation path.");
expect(readmeZh.includes("Community dashboards"), "README_zh.md must document the HA Community dashboards creation path.");
expect(readme.includes("strategy:") && readme.includes("type: custom:yeelight-dashboard"), "README.md must document the strategy YAML type.");
expect(readmeZh.includes("strategy:") && readmeZh.includes("type: custom:yeelight-dashboard"), "README_zh.md must document the strategy YAML type.");
expect(readme.includes("ha_yeelight_themes") && readme.includes("fall back"), "README.md must document the optional theme package and fallback behavior.");
expect(readmeZh.includes("ha_yeelight_themes") && readmeZh.includes("回落"), "README_zh.md must document the optional theme package and fallback behavior.");
expect(readme.includes("HA_LIVE_DASHBOARD_PATH"), "README.md must document Lovelace dashboard path override for resource smoke.");
expect(readme.includes("HA_LIVE_RESOURCE_TIMEOUT_MS"), "README.md must document resource fetch timeout for live smoke.");
expect(readmeZh.includes("HA_LIVE_DASHBOARD_PATH"), "README_zh.md must document Lovelace dashboard path override for resource smoke.");
expect(readmeZh.includes("HA_LIVE_RESOURCE_TIMEOUT_MS"), "README_zh.md must document resource fetch timeout for live smoke.");

if (failures.length) {
  throw new Error(`release validation failed:\n${failures.map((item) => `- ${item}`).join("\n")}`);
}

console.log(JSON.stringify({ ok: true, entries: entryFiles, zip: zipFile, distFiles }));

function expect(condition, message) {
  if (!condition) failures.push(message);
}
