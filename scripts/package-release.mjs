#!/usr/bin/env node

// 把 dist/ 打成 HACS 用的发布包。HACS 的 zip_release 会整包 extractall 到
// 仓库目录下，所以压缩包内必须是「入口 + chunks/」，不能再套一层 dist/。
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const dist = join(root, "dist");
const archiveName = "yeelight_dashboard.zip";
const archive = join(dist, archiveName);
const entryFiles = ["ha_yeelight_dashboard.js", "ha_yeelight_floorplan_editor.js"];

if (!existsSync(dist)) {
  throw new Error("dist/ is missing: run npm run build first.");
}

const files = [];
const walk = (dir, prefix = "") => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      walk(join(dir, entry.name), rel);
      continue;
    }
    if (entry.name === archiveName) continue;
    files.push(rel);
  }
};
walk(dist);
files.sort();

for (const required of entryFiles) {
  if (!files.includes(required)) {
    throw new Error(`dist/ is missing ${required}.`);
  }
}
if (!files.some((file) => file.startsWith("chunks/"))) {
  throw new Error("dist/chunks/ is missing: the split build must emit shared chunks.");
}

rmSync(archive, { force: true });
execFileSync("zip", ["-q", "-r", "-9", archiveName, ...files], { cwd: dist, stdio: "inherit" });

const payload = readFileSync(archive);
console.log(
  JSON.stringify(
    {
      ok: true,
      archive: relative(root, archive),
      bytes: payload.length,
      files,
      sha256: createHash("sha256").update(payload).digest("hex"),
    },
    null,
    2,
  ),
);
