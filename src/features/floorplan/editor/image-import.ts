/** 底图导入：选图 → 压缩 → dataURL 解码。与编辑器状态机无关，独立成模块便于单测。 */
import type { RgbaImage } from "../../../domain/floorplan/autotrace";

export const MAX_IMAGE_EDGE_PX = 2048;

/** 纯函数：是否需要压缩（最长边超上限）。 */
export function needsResize(width: number, height: number): boolean {
  return Math.max(width, height) > MAX_IMAGE_EDGE_PX;
}

/** canvas 等比缩到最长边 MAX_IMAGE_EDGE_PX，JPEG 0.85（底图用途可接受丢透明）。 */
export async function shrinkDataUrl(dataUrl: string, size: { width: number; height: number }): Promise<string> {
  const scale = MAX_IMAGE_EDGE_PX / Math.max(size.width, size.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(size.width * scale);
  canvas.height = Math.round(size.height * scale);
  const context = canvas.getContext("2d");
  if (!context) return dataUrl;
  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("decode failed"));
    image.src = dataUrl;
  });
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

/** 发给识别模型 / 上传到媒体库的图片体积上限：超过就重新编码（最长边 already 压到 MAX_IMAGE_EDGE_PX）。 */
export const MAX_ANALYSIS_IMAGE_BYTES = 2 * 1024 * 1024;

/** 纯函数：识别前是否需要压缩（边长超上限，或文件本身太大——手机原图常见 4000px、十几 MB）。 */
export function needsShrink(width: number, height: number, bytes: number): boolean {
  return needsResize(width, height) || bytes > MAX_ANALYSIS_IMAGE_BYTES;
}

/**
 * 识别前把过大的图压到最长边 MAX_IMAGE_EDGE_PX（JPEG 0.85）。模型看 2048px 足够认墙线，
 * 直连模型会撞请求体上限，走媒体库也白占板端空间。
 * *
 * 读不出尺寸（SVG / 损坏文件）或压完反而更大时原样返回，让后面的流程照常报错。
 */
export async function shrinkImageFile(file: File): Promise<File> {
  try {
    const dataUrl = await fileToDataUrl(file);
    const size = await imageNaturalSize(dataUrl);
    if (!needsShrink(size.width, size.height, file.size)) return file;
    const scale = Math.min(1, MAX_IMAGE_EDGE_PX / Math.max(size.width, size.height));
    const width = Math.max(1, Math.round(size.width * scale));
    const height = Math.max(1, Math.round(size.height * scale));
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("decode failed"));
      image.src = dataUrl;
    });
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(image, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob || blob.size >= file.size) return file;
    const base = (file.name || "floorplan").replace(/\.[^.]+$/, "");
    return new File([blob], `${base}.jpg`, { type: "image/jpeg" });
  } catch {
    return file;
  }
}

export async function fileToDataUrl(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function imageNaturalSize(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error("image decode failed"));
    img.src = dataUrl;
  });
}

/** 把 dataURL 解码成像素矩阵，供程序识别（不走 AI）在浏览器里直接读图。 */
export async function rgbaImageFromDataUrl(dataUrl: string): Promise<RgbaImage> {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image();
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error("image decode failed"));
    element.src = dataUrl;
  });
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("canvas 2d unavailable");
  context.drawImage(image, 0, 0);
  return {
    width: canvas.width,
    height: canvas.height,
    data: context.getImageData(0, 0, canvas.width, canvas.height).data
  };
}
