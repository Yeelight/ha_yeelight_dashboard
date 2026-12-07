#!/usr/bin/env node
/**
 * autotraceFloorplan 演示：把 tests/fixtures/floorplan-samples/*.svg 用 Playwright 的 chromium 栅格化成 RGBA 像素，
 * 在 Node 里跑算法，再把识别出的多边形叠回原图，导出到 tmp/t110-autotrace-out/：
 *   <样例名>-overlay.svg / -overlay.png   原图 + 半透明房间多边形
 *   <样例名>-mask.png                     墙体掩膜（白 = 墙）
 *   <样例名>.json                         regions 与统计
 *
 * 用法：node scripts/dev-autotrace-demo.mjs            # 默认输出到 <仓库>/tmp/t110-autotrace-out
 *       AUTOTRACE_OUT=/some/dir node scripts/dev-autotrace-demo.mjs
 *       AUTOTRACE_LONG_EDGE=1200 node scripts/dev-autotrace-demo.mjs   # 调用方一般先把长边缩到 1200 左右
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { autotraceFloorplan } from "../src/domain/floorplan/autotrace.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const samplesDir = path.join(root, "tests", "fixtures", "floorplan-samples");
const outDir = process.env.AUTOTRACE_OUT || path.resolve(root, "..", "..", "t110-autotrace-out");
const longEdge = Number(process.env.AUTOTRACE_LONG_EDGE || 1200);
mkdirSync(outDir, { recursive: true });

const PALETTE = ["#e63946", "#f4a261", "#2a9d8f", "#8e44ad", "#1d6fb8", "#d6336c", "#5c940d", "#b08900"];

function viewBoxOf(svgText) {
  const vb = /viewBox="\s*([-\d.]+)[ ,]+([-\d.]+)[ ,]+([-\d.]+)[ ,]+([-\d.]+)\s*"/.exec(svgText);
  if (vb) return { x: Number(vb[1]), y: Number(vb[2]), w: Number(vb[3]), h: Number(vb[4]) };
  const w = /\bwidth="([\d.]+)"/.exec(svgText);
  const h = /\bheight="([\d.]+)"/.exec(svgText);
  return { x: 0, y: 0, w: Number(w ? w[1] : 1000), h: Number(h ? h[1] : 760) };
}

/** 页面内：把 SVG 画到 canvas，返回 { width, height, rgba(base64) } */
async function rasterize(page, svgText, targetLongEdge) {
  return page.evaluate(
    async ({ svg, target }) => {
      const blob = new Blob([svg], { type: "image/svg+xml" });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error("SVG 解码失败"));
        img.src = url;
      });
      const scale = target / Math.max(img.naturalWidth, img.naturalHeight);
      const width = Math.round(img.naturalWidth * scale);
      const height = Math.round(img.naturalHeight * scale);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      const data = ctx.getImageData(0, 0, width, height).data;
      let bin = "";
      for (let i = 0; i < data.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, data.subarray(i, i + 0x8000));
      }
      URL.revokeObjectURL(url);
      return { width, height, rgba: btoa(bin) };
    },
    { svg: svgText, target: targetLongEdge }
  );
}

/** 页面内：原图 + 多边形 → PNG（base64） */
async function overlayPng(page, svgText, width, height, regions) {
  return page.evaluate(
    async ({ svg, width, height, regions, palette }) => {
      const blob = new Blob([svg], { type: "image/svg+xml" });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      await new Promise((resolve) => {
        img.onload = resolve;
        img.src = url;
      });
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      ctx.lineWidth = 2.5;
      ctx.font = "bold 16px sans-serif";
      regions.forEach((r, i) => {
        const color = palette[i % palette.length];
        ctx.beginPath();
        r.points.forEach(([x, y], j) => (j ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        ctx.fillStyle = color + "33";
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.fillText(`${i + 1}  ${Math.round(r.areaPx)}`, r.bbox.x + 6, r.bbox.y + 18);
      });
      URL.revokeObjectURL(url);
      return canvas.toDataURL("image/png").split(",")[1];
    },
    { svg: svgText, width, height, regions, palette: PALETTE }
  );
}

async function maskPng(page, width, height, mask) {
  return page.evaluate(
    ({ width, height, bytes }) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      const image = ctx.createImageData(width, height);
      for (let i = 0; i < width * height; i++) {
        const v = bytes[i] ? 40 : 255;
        image.data[i * 4] = v;
        image.data[i * 4 + 1] = v;
        image.data[i * 4 + 2] = v;
        image.data[i * 4 + 3] = 255;
      }
      ctx.putImageData(image, 0, 0);
      return canvas.toDataURL("image/png").split(",")[1];
    },
    { width, height, bytes: Array.from(mask) }
  );
}

/** 原图 SVG + 多边形（换算回 viewBox 坐标）→ 叠图 SVG */
function overlaySvg(svgText, viewBox, rasterWidth, rasterHeight, regions) {
  const sx = viewBox.w / rasterWidth;
  const sy = viewBox.h / rasterHeight;
  const inner = svgText
    .replace(/^<\?xml[^>]*>\s*/i, "")
    .replace(/<svg[^>]*>/i, "")
    .replace(/<\/svg>\s*$/i, "");
  const polys = regions
    .map((r, i) => {
      const pts = r.points.map(([x, y]) => `${(x * sx).toFixed(1)},${(y * sy).toFixed(1)}`).join(" ");
      const color = PALETTE[i % PALETTE.length];
      return `<polygon points="${pts}" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="1.6"/>` +
        `<text x="${(r.bbox.x * sx + 6).toFixed(0)}" y="${(r.bbox.y * sy + 17).toFixed(0)}" font-size="12" font-weight="bold" fill="${color}">${i + 1} ${Math.round(r.areaPx)}</text>`;
    })
    .join("\n    ");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}" width="${viewBox.w}" height="${viewBox.h}">
  <g id="original">
    ${inner}
  </g>
  <g id="regions" font-family="sans-serif">
    ${polys}
  </g>
</svg>
`;
}

function fmt(ms) {
  return `${ms.toFixed(0).padStart(5)}ms`;
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent("<!doctype html><html><body></body></html>");
  const files = readdirSync(samplesDir).filter((f) => f.endsWith(".svg")).sort();
  const rows = [];
  for (const file of files) {
    const name = file.replace(/\.svg$/, "");
    const svgText = readFileSync(path.join(samplesDir, file), "utf8");
    const viewBox = viewBoxOf(svgText);
    const { width, height, rgba } = await rasterize(page, svgText, longEdge);
    const data = Uint8ClampedArray.from(atob(rgba), (c) => c.charCodeAt(0));
    const t0 = performance.now();
    const result = autotraceFloorplan({ width, height, data });
    const ms = performance.now() - t0;
    const overlay = overlaySvg(svgText, viewBox, width, height, result.regions);
    writeFileSync(path.join(outDir, `${name}-overlay.svg`), overlay);
    writeFileSync(path.join(outDir, `${name}-overlay.png`), Buffer.from(await overlayPng(page, svgText, width, height, result.regions), "base64"));
    writeFileSync(path.join(outDir, `${name}-mask.png`), Buffer.from(await maskPng(page, width, height, result.wallMask), "base64"));
    const totalArea = result.regions.reduce((s, r) => s + r.areaPx, 0);
    writeFileSync(
      path.join(outDir, `${name}.json`),
      JSON.stringify(
        {
          file,
          raster: { width, height },
          ms: Math.round(ms),
          ok: result.ok,
          reason: result.reason,
          inkThreshold: result.inkThreshold,
          inkRatio: Number(result.inkRatio.toFixed(4)),
          regions: result.regions.map((r) => ({
            areaPx: r.areaPx,
            areaRatio: Number((r.areaPx / (width * height)).toFixed(4)),
            bbox: r.bbox,
            vertices: r.points.length,
            points: r.points
          }))
        },
        null,
        2
      )
    );
    rows.push({
      file,
      size: `${width}x${height}`,
      ms: fmt(ms),
      ok: result.ok,
      thr: result.inkThreshold,
      ink: `${(result.inkRatio * 100).toFixed(1)}%`,
      rooms: result.regions.length,
      totalArea: Math.round(totalArea),
      coverage: `${((totalArea / (width * height)) * 100).toFixed(1)}%`
    });
    console.log(
      `${name}: ${result.ok ? "ok" : `NOT OK (${result.reason})`} ${width}x${height} ${ms.toFixed(0)}ms` +
        ` 阈值 ${result.inkThreshold} 墨 ${(result.inkRatio * 100).toFixed(1)}% 房间 ${result.regions.length}` +
        ` 面积合计 ${Math.round(totalArea)}px² (${((totalArea / (width * height)) * 100).toFixed(1)}%)`
    );
    result.regions.forEach((r, i) => {
      console.log(`  ${i + 1}. area=${Math.round(r.areaPx)}px² bbox=${r.bbox.x},${r.bbox.y} ${r.bbox.w}x${r.bbox.h} 顶点 ${r.points.length}`);
    });
  }
  console.log(`\n输出目录：${outDir}`);
  console.table(rows);
} finally {
  await browser.close();
}
