import { warnOnce } from "../host/degrade";

export interface TextureBounds {
  readonly width: number;
  readonly height: number;
}

export const maximumRasterEdge = 2048;
const rasterBounds = Object.freeze({ width: maximumRasterEdge, height: maximumRasterEdge });

/** The raster protocol has its own cap. Constrain it further to the native UI surface. */
export function nativeTextureBounds(value: unknown): TextureBounds | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { width, height } = value as Partial<TextureBounds>;
  if (
    typeof width !== "number" ||
    typeof height !== "number" ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0
  )
    return undefined;
  return {
    width: Math.min(width, rasterBounds.width),
    height: Math.min(height, rasterBounds.height),
  };
}

export function textureScale(width: number, height: number, bounds: TextureBounds = rasterBounds) {
  return Math.min(bounds.width / width, bounds.height / height);
}

/** Decode a logical frame at the UI's pixel density and keep it inside the bitmap budget. */
export function textureDecodeSize(
  frame: TextureBounds,
  viewport: TextureBounds,
  bounds: TextureBounds,
) {
  const scale = Math.min(
    1,
    textureScale(viewport.width, viewport.height, bounds),
    textureScale(frame.width, frame.height, bounds),
  );
  return {
    width: Math.max(1, Math.round(frame.width * scale)),
    height: Math.max(1, Math.round(frame.height * scale)),
  };
}

export function warnTextureReduction(bounds: TextureBounds): void {
  warnOnce(
    "texture-bounds",
    "C03_TEXTURE_BOUNDS",
    `The native UI uses a texture budget of ${bounds.width}×${bounds.height}; larger bitmaps are drawn at a lower resolution.`,
  );
}
