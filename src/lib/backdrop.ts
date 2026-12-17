export type BackdropPixelFormat = 'bgra' | 'rgba';

/** Metadata emitted by Rust with `radial://open` (pixels are fetched separately as raw binary). */
export interface BackdropMeta {
  id: number;
  width: number;
  height: number;
  format: BackdropPixelFormat;
  captureMs: number;
}

/**
 * A backdrop texture for the optical glass. Either raw pixels (from the Rust BitBlt capture)
 * or a canvas source (browser preview sticker scene).
 */
export interface BackdropTexture {
  id: number;
  width: number;
  height: number;
  format: BackdropPixelFormat;
  pixels?: Uint8Array;
  source?: HTMLCanvasElement;
}

/** Converts a backdrop into a `blob:` URL (used only by the SVG feDisplacementMap fallback). */
export async function backdropToObjectUrl(backdrop: BackdropTexture): Promise<string | null> {
  const canvas = document.createElement('canvas');
  canvas.width = backdrop.width;
  canvas.height = backdrop.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  if (backdrop.source) {
    ctx.drawImage(backdrop.source, 0, 0, backdrop.width, backdrop.height);
  } else if (backdrop.pixels && backdrop.pixels.length >= backdrop.width * backdrop.height * 4) {
    const img = ctx.createImageData(backdrop.width, backdrop.height);
    const src = backdrop.pixels;
    const dst = img.data;
    const swap = backdrop.format === 'bgra';
    for (let i = 0; i < dst.length; i += 4) {
      dst[i] = swap ? src[i + 2] : src[i];
      dst[i + 1] = src[i + 1];
      dst[i + 2] = swap ? src[i] : src[i + 2];
      dst[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  } else {
    return null;
  }

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  return blob ? URL.createObjectURL(blob) : null;
}
