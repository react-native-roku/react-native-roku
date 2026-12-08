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
export function warnRasterFallback(kind: keyof typeof fallbacks, cause?: unknown): void {
  const [code, message] = fallbacks[kind];
  let detail = "";
  try {
    // Only a bounded SDK-style code belongs in this warning. Providers can
    // put URLs or credentials in error messages or expose throwing getters.
    const reason =
      cause instanceof Error ? Object.getOwnPropertyDescriptor(cause, "code")?.value : undefined;
    if (typeof reason === "string" && /^C[0-9]{2}_[A-Z0-9_]{1,60}$/.test(reason))
      detail = " (" + reason + ")";
  } catch {}
  warnOnce(code, code, message + detail);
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
      warnRasterFallback(kind, error);
      fallback();
    });
  };
  return attempt(true);
}
