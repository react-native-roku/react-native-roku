import type { LayoutStyle } from "../layout/flexLayout";
import { warnOnce } from "../host/degrade";
import { startupMark } from "./performanceTrace";
import { getFontMeasure } from "@roku-sdk/runtime/font";
import {
  FontResources,
  type FontCancellation,
  type FontResourcesOptions,
} from "../layout/FontResources";
import { RokuHostError, type SceneNodeRef } from "./sceneGraph.types";
import { SdkSystemLabelMetrics } from "./SdkSystemLabelMetrics";
import type { SdkSceneGraph } from "./SdkSceneGraph";
import type { PreparedTextMetrics } from "../layout/preparedTextMetrics";

// Catalog screens measure many distinct titles per font. Keep the most
// recently used widths so revisiting a row does not re-measure it.
const cachedWidthsPerFont = 1024;
const cacheableTextLength = 256;
const unavailableFont =
  /^(?:TypeError:\s*)?(?:(Font (?:is (?:not (?:yet )?loaded|loading|unmeasurable)|has not (?:yet )?loaded))|Invalid Font host object)\b/i;

function fontErrorReason(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  try {
    const { message, stack } = error as { message?: unknown; stack?: unknown };
    const reason = message === "TypeError" ? stack : message;
    return typeof reason === "string" ? reason.trim() : undefined;
  } catch {
    return undefined;
  }
}

function fontNotReady(error: unknown): boolean {
  return unavailableFont.test(fontErrorReason(error) ?? "");
}

function systemFont(style: LayoutStyle) {
  const size = Number(style.fontSize ?? 14);
  if (!(Number.isFinite(size) && size > 0))
    throw new RokuHostError("C04_FONT_SIZE", "Font size must be positive and finite");
  const weight = style.fontWeight === "bold" || Number(style.fontWeight) >= 600 ? "Bold" : "";
  // Use SceneGraph's own named fonts, which cannot reference a retired Font
  // object. Target the nearest size without growing the label's layout box.
  const tier = size < 22 ? "Smallest" : size < 32 ? "Small" : size < 44 ? "Medium" : "Large";
  return { asset: `font:${tier}${weight}SystemFont`, size };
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
      } catch (error) {
        if (!fontNotReady(error)) {
          const reason =
            fontErrorReason(error) ?? (typeof error === "string" ? error : "Unknown error");
          warnOnce(
            "native-font-readiness-probe",
            "C04_FONT_PROBE",
            'Roku font measurement is still pending after the native probe reported "' +
              reason +
              '".',
          );
        }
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
  private readonly systemLabels?: SdkSystemLabelMetrics;
  readonly measureSystemLabels?: SdkSystemLabelMetrics["measure"];
  private useSystem = false;
  private interactive = false;
  private drawInvalidations?: Set<() => void>;

  observeLabelFont(_font: SceneNodeRef, invalidate: () => void): () => void {
    (this.drawInvalidations ??= new Set()).add(invalidate);
    return () => this.drawInvalidations?.delete(invalidate);
  }

  override invalidatePreparedFonts(): void {
    super.invalidatePreparedFonts();
    if (this.drawInvalidations) for (const invalidate of this.drawInvalidations) invalidate();
  }

  /** The first scene has rendered and native text no longer needs the startup allowance. */
  markInteractive(): void {
    this.interactive = true;
  }

  protected override readinessTimeoutMs(): number {
    const normal = super.readinessTimeoutMs();
    return this.interactive ? Math.min(normal, this.interactiveTimeoutMs) : normal;
  }

  override prepare(style: LayoutStyle): void | Promise<void> {
    if (!this.useSystem) return super.prepare(style);
  }

  override metrics(style: LayoutStyle): PreparedTextMetrics {
    if (!this.useSystem) return super.metrics(style);
    const { size } = systemFont(style);
    return { lineHeight: size * 1.25, width: (text) => estimatedWidth(text, size) };
  }

  override fontAsset(style: LayoutStyle): string {
    if (!this.useSystem) return super.fontAsset(style);
    const { asset } = systemFont(style);
    // MultiStyleLabel accepts variable-size system font files in drawingStyles.
    // A fixed system face ignores each run's fontSize.
    if (this.systemLabels)
      return asset.includes("Bold") ? "font:BoldSystemFontFile" : "font:SystemFontFile";
    return asset;
  }

  preparedFieldFont(style: LayoutStyle): SceneNodeRef | undefined {
    return this.useSystem ? undefined : this.readyFont(style);
  }

  nativeLabelFont(style: LayoutStyle): string | undefined {
    return this.useSystem ? systemFont(style).asset : undefined;
  }

  loadingLabelFallback(error: unknown, style: LayoutStyle): string | undefined {
    if (unavailableFont.exec(fontErrorReason(error) ?? "")?.[1]) return systemFont(style).asset;
  }

  /** Retry a lost packaged face, then draw standard Labels without native Font handles. */
  recoverReadiness(error: unknown, fallback = false): boolean {
    const timedOut = error instanceof RokuHostError && error.code === "C04_FONT_TIMEOUT";
    if ((!timedOut && !fontNotReady(error)) || this.useSystem) return false;
    this.invalidatePreparedFonts();
    if (!fallback && !timedOut) return true;
    this.useSystem = true;
    warnOnce(
      "native-font-unavailable",
      "C04_FONT_NOT_READY",
      "A packaged Roku font was unavailable. Text uses a native system font.",
    );
    return true;
  }

  usesSystemFont(): boolean {
    return this.useSystem;
  }

  readRetainedFontLineHeight(font: SceneNodeRef): number {
    return this.useSystem ? NaN : this.retainedLineHeight(font);
  }

  dispose(): void {
    this.systemLabels?.dispose();
    this.useSystem = false;
    this.measurements.widths = new WeakMap();
    super.dispose();
  }

  paintFont(style: LayoutStyle) {
    return this.preparePaintFont(style);
  }

  constructor(
    scene: SdkSceneGraph,
    options: FontResourcesOptions,
    private readonly interactiveTimeoutMs = Infinity,
    readonly displayScale?: number,
    systemLabelComponent?: string,
  ) {
    const measurements = { widths: new WeakMap() as FontWidths };
    super(
      scene,
      {
        isUnavailable: fontNotReady,
        async ready(font, signal) {
          const traced = !fontTraced;
          fontTraced = true;
          if (traced) startupMark("font-ready-start");
          // Roku OS initializes a packaged font when a Label references it.
          // Keep the Label transparent and retire it once the font is measurable.
          const label = scene.create("label");
          let attached = false;
          try {
            scene.batch(() => {
              scene.insert(scene.root, label);
              attached = true;
              scene.set(label, "opacity", 0);
              scene.set(label, "text", "");
              scene.set(label, "font", font);
            });
            await waitForMeasurableFont(scene, font, signal);
            if (traced) startupMark("font-ready-end");
          } finally {
            if (attached) scene.batch(() => scene.remove(scene.root, label));
          }
        },
        metrics(font, paragraphs) {
          const ref = scene.native(font).r,
            api = getFontMeasure();
          // Probe the native font on each metrics request, even for cached widths.
          const lineHeight = api.getOneLineHeight(ref);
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
              const width = api.getOneLineWidth(ref, text, 2_147_483_647);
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
    if (systemLabelComponent) {
      this.systemLabels = new SdkSystemLabelMetrics(scene, systemLabelComponent);
      this.measureSystemLabels = this.systemLabels.measure;
    }
  }
}
