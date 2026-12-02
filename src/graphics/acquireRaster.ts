import { StrictFallbackError, warnOnce } from "../host/degrade";
import type { TextRasterLease } from "./textRaster.types";

const fallbacks = {
  text: ["C04_TEXT_RASTER", "The text bitmap could not be drawn; using a plain native label."],
  mask: [
    "C03_ROUNDED_CLIP",
    "The clipping bitmap could not be drawn; showing the children without rounded clipping.",
  ],
  graphic: ["C09_RASTER_PORT", "The graphic bitmap could not be drawn; leaving its space empty."],
} as const;

/** Report the visual fallback once whether generation or native decoding refused it. */
export function warnRasterFallback(kind: keyof typeof fallbacks): void {
  const [code, message] = fallbacks[kind];
  warnOnce(code, code, message);
}

/** Retry a refused draw once while it is still wanted. The caller owns every delivered lease. */
export function acquireRaster(
  kind: keyof typeof fallbacks,
  acquire: () => Promise<TextRasterLease>,
  current: () => boolean,
  apply: (lease: TextRasterLease) => void,
  fallback: () => void,
): Promise<void> {
  const attempt = (retry: boolean): Promise<void> => {
    let result: Promise<TextRasterLease>;
    try {
      result = acquire();
    } catch (error) {
      result = Promise.reject(error);
    }
    return result.then(apply, (error) => {
      if (!current()) return;
      if (error instanceof StrictFallbackError) throw error;
      if (retry) return attempt(false);
      warnRasterFallback(kind);
      fallback();
    });
  };
  return attempt(true);
}
