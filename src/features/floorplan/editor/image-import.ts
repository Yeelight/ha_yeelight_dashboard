/** 底图导入：选图 → 压缩 → dataURL 解码。与编辑器状态机无关，独立成模块便于单测。 */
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
