import type { LayoutStyle } from "../layout/flexLayout";
import { warnOnce } from "../host/degrade";
import { startupMark } from "./startupTrace";
import { getFontMeasure } from "@roku-sdk/runtime/font";
import {
  FontResources,
  type FontCancellation,
  type FontResourcesOptions,
} from "../layout/FontResources";
import { RokuHostError, type SceneNodeRef } from "./sceneGraph.types";
import type { SdkSceneGraph } from "./SdkSceneGraph";

// Catalog screens measure many distinct titles per font. Keep the most
// recently used widths so revisiting a row does not re-measure it.
const cachedWidthsPerFont = 1024;
const cacheableTextLength = 256;
const systemFontAsset = "font:SystemFontFile";

function fontNotReady(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  try {
    const { message, stack } = error as { message?: unknown; stack?: unknown };
    return (
      message === "Font is not yet loaded" ||
      (message === "TypeError" && stack === "Font is not yet loaded")
    );
  } catch {
    return false;
  }
}

function estimatedWidth(text: string, size: number): number {
  let units = 0;
  for (const glyph of text)
    units += glyph === " " ? 0.35 : glyph.codePointAt(0)! >= 0x2e80 ? 1 : 0.62;
  return size * units;
}
type FontWidths = WeakMap<SceneNodeRef, Map<string, number>>;

// Some firmware leaves the SDK readiness promise pending after native
// measurements start succeeding. FontResources owns the deadline and cancels
// this poll when a font times out or the host is retired.
function waitForMeasurableFont(scene: SdkSceneGraph, font: SceneNodeRef, signal: FontCancellation) {
  return new Promise<void>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = 16;
    function finish() {
      if (timer !== undefined) clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
    }
    function cancel() {
      finish();
      reject(
        signal.reason ?? new RokuHostError("C04_FONT_DISPOSED", "Font readiness was cancelled"),
      );
    }
    function check() {
      if (signal.aborted) {
        cancel();
        return;
      }
      let height: number | undefined;
      try {
        height = getFontMeasure().getOneLineHeight(scene.native(font).r);
      } catch {
        // The native API can throw until the Label's font is initialized.
      }
      if (height !== undefined && Number.isFinite(height) && height > 0) {
        finish();
        queueMicrotask(resolve);
        return;
      }
      timer = setTimeout(() => {
        timer = undefined;
        check();
      }, delay);
      delay = Math.min(delay * 2, 250);
    }
    signal.addEventListener("abort", cancel);
    check();
  });
}

// RNR_STARTUP_TRACE builds mark the first font's preparation.
let fontTraced = false;

/** Device metrics, measured by Roku from the exact packaged font used by Labels. */
export class SdkTextMetrics extends FontResources {
  private readonly measurements: { widths: FontWidths };
  private usingSystemFont = false;

  preparedFieldFont(style: LayoutStyle): SceneNodeRef | undefined {
    return this.readyFont(style);
  }

  /** Retry a lost native face once, then keep the text and layout on a system face. */
  recoverReadiness(error: unknown, fallback = false): boolean {
    const timedOut = error instanceof RokuHostError && error.code === "C04_FONT_TIMEOUT";
    if (!timedOut && !fontNotReady(error)) return false;
    if (!fallback && !timedOut) {
      this.invalidatePreparedFonts();
      return true;
    }
    if (this.usingSystemFont) return false;
    this.usingSystemFont = true;
    this.useFontAsset(systemFontAsset);
    warnOnce(
      "native-font-unavailable",
      "C04_FONT_NOT_READY",
      "Roku lost a packaged font after retry; using the native system font.",
    );
    return true;
  }

  usesSystemFont(): boolean {
    return this.usingSystemFont;
  }

  readRetainedFontLineHeight(font: SceneNodeRef): number {
    return this.retainedLineHeight(font);
  }

  dispose(): void {
    this.measurements.widths = new WeakMap();
    super.dispose();
  }

  constructor(scene: SdkSceneGraph, options: FontResourcesOptions) {
    const measurements = { widths: new WeakMap() as FontWidths };
    const fontInfo = new WeakMap<
      SceneNodeRef,
      { asset: string; size: number; label?: SceneNodeRef; attached?: boolean }
    >();
    super(
      scene,
      {
        isUnavailable: fontNotReady,
        configure(font, asset, size) {
          fontInfo.set(font, { asset, size });
          // Firmware publishes the native font before paint only after this is set.
          scene.set(font, "preUpdate", true);
        },
        async ready(font, signal) {
          const info = fontInfo.get(font)!;
          const traced = !fontTraced;
          fontTraced = true;
          if (traced) startupMark("font-ready-start");
          // A hidden Label keeps the native font in use between preparation and
          // the commit that first displays it. Retire it with the font ref.
          const label = (info.label = scene.create("label"));
          scene.batch(() => {
            scene.insert(scene.root, label);
            info.attached = true;
            scene.set(label, "opacity", 0);
            scene.set(label, "text", "");
            scene.set(label, "font", font);
          });
          // A system face can use conservative measurements while it publishes.
          if (info.asset !== systemFontAsset) await waitForMeasurableFont(scene, font, signal);
          if (traced) startupMark("font-ready-end");
        },
        release(font) {
          const info = fontInfo.get(font);
          if (info?.label) {
            if (!info.attached) scene.insert(scene.root, info.label);
            scene.remove(scene.root, info.label);
          }
          fontInfo.delete(font);
        },
        metrics(font, paragraphs) {
          const ref = scene.native(font).r,
            api = getFontMeasure();
          // Probe the native font on each metrics request, even for cached widths.
          const { asset, size } = fontInfo.get(font)!;
          const system = asset === systemFontAsset;
          let lineHeight: number;
          try {
            lineHeight = api.getOneLineHeight(ref);
          } catch (error) {
            if (!system || !fontNotReady(error)) throw error;
            lineHeight = 0;
          }
          if (system && !(Number.isFinite(lineHeight) && lineHeight > 0)) lineHeight = size * 1.25;
          const generation = measurements.widths;
          let widths = generation.get(font);
          if (!widths) {
            widths = new Map();
            generation.set(font, widths);
          }
          return {
            lineHeight,
            paragraphs,
            width(text) {
              const cacheable =
                generation === measurements.widths && text.length <= cacheableTextLength;
              const cached = cacheable ? widths.get(text) : undefined;
              if (cached !== undefined) {
                // Map keeps insertion order; moving a hit to the end makes the
                // first key the least recently used one.
                widths.delete(text);
                widths.set(text, cached);
                return cached;
              }
              let width: number;
              try {
                width = api.getOneLineWidth(ref, text, 2_147_483_647);
              } catch (error) {
                if (!system || !fontNotReady(error)) throw error;
                return estimatedWidth(text, size);
              }
              if (!Number.isFinite(width) || width < 0)
                throw new RokuHostError("C04_FONT_METRICS", "Roku returned invalid text width");
              if (cacheable && generation === measurements.widths) {
                if (widths.size >= cachedWidthsPerFont) {
                  const leastRecent = widths.keys().next().value;
                  if (leastRecent !== undefined) widths.delete(leastRecent);
                }
                widths.set(text, width);
              }
              return width;
            },
          };
        },
      },
      options,
    );
    this.measurements = measurements;
  }
}
