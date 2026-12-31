import { StrictFallbackError, warnOnce } from "../host/degrade";
import type {
  TextRasterLease,
  InlineRasterRequest,
  TextRasterProvider,
  TextRasterRequest,
} from "./textRaster.types";

// Only a transport that can submit directly to the open SDK transaction
// opts in. External providers retain their normal asynchronous admission.
export const joinRasterBatch = Symbol("joinRasterBatch");

// The host and frontend are bundled separately. Only the renderer's own
// cache can lend a ready image before this transaction closes.
// Identity is scoped to one immutable cache entry. URLs from other
// providers may be reused for different pixels.
export const decodedTextKey = Symbol.for("react-native-roku.decodedTextKey");
export type DecodedTextKey = { readonly bytes: number };
export type CachedText = { readonly [decodedTextKey]?: DecodedTextKey };

export const acquireMaskForCommit = Symbol.for("react-native-roku.acquireMaskForCommit");
export type MaskAcquisition = (
  request: Parameters<NonNullable<TextRasterProvider["acquirePixels"]>>[0],
) => TextRasterLease | Promise<TextRasterLease>;

export const acquireForCommit = Symbol.for("react-native-roku.acquireForCommit");
export type CommittingRasterProvider = TextRasterProvider & {
  [acquireForCommit]?(
    request: TextRasterRequest | InlineRasterRequest,
  ): TextRasterLease | Promise<TextRasterLease>;
};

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
  acquire: () => TextRasterLease | Promise<TextRasterLease>,
  current: () => boolean,
  apply: (lease: TextRasterLease) => void,
  fallback: () => void,
): Promise<void> {
  const attempt = (retry: boolean): Promise<void> => {
    let result: TextRasterLease | Promise<TextRasterLease>;
    try {
      result = acquire();
    } catch (error) {
      result = Promise.reject(error);
    }
    if (!("then" in result)) {
      // A consumer error is not a refused draw. Match the promise path by
      // propagating it without acquiring a second lease.
      try {
        return Promise.resolve(apply(result));
      } catch (error) {
        return Promise.reject(error);
      }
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
