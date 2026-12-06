import { describe, expect, it } from "vitest";

import { MAX_ANALYSIS_IMAGE_BYTES, needsShrink } from "../src/features/floorplan/editor/image-import";

describe("AI 识别前的图片压缩判定", () => {
  it("边长和体积都不超的图原样送去识别", () => {
    expect(needsShrink(1200, 900, 300_000)).toBe(false);
    expect(needsShrink(2048, 1536, MAX_ANALYSIS_IMAGE_BYTES)).toBe(false);
  });

  it("最长边超过 2048 就要压（手机原图常见 4000px）", () => {
    expect(needsShrink(4000, 3000, 300_000)).toBe(true);
    expect(needsShrink(3000, 4000, 300_000)).toBe(true);
  });

  it("边长没超但文件太大（无损 PNG）也要重新编码", () => {
    expect(needsShrink(2000, 1500, MAX_ANALYSIS_IMAGE_BYTES + 1)).toBe(true);
  });
});
