import type { PreparedTextMetrics } from "../layout/preparedTextMetrics";
import { warnOnce } from "../host/degrade";
import type { LayoutStyle } from "../layout/flexLayout";
import { measurePackagedFace, type PackagedFontFace } from "../layout/packagedFontMetrics";
import type { TextMetricProvider, TextMetrics } from "../layout/textLayout";
import type { SceneGraphPort, SceneNodeRef } from "../scene/sceneGraph.types";
import type { Element } from "./node";

interface SharedFont {
  readonly key: string;
  readonly uri: string;
  readonly size: number;
  ref?: SceneNodeRef;
  attached?: boolean;
  configured?: boolean;
  labels: Set<Element>;
  releaseObservation?: () => void;
  retries?: number;
  retryTimer?: ReturnType<typeof setTimeout>;
  loadingFallback?: string;
}

const drawingFontRetryDelay = [16, 32, 64, 128];
// Reuse drawing faces across screen mounts. Active faces do not count toward the idle limit.
const maximumIdleDrawingFonts = 24;

// The SDK keeps this observer as long as the shared font is in use.
function drawingFontInvalidation(shared: Map<string, SharedFont>, font: SharedFont) {
  return () => {
    if (shared.get(font.key) !== font) return;
    shared.delete(font.key);
    for (const label of font.labels) label.scene.invalidateDrawingFont(label);
  };
}

function estimated(size: number): TextMetrics {
  return {
    lineHeight: size * 1.25,
    width(text) {
      let units = 0;
      for (const glyph of text)
        units += glyph === " " ? 0.35 : glyph.codePointAt(0)! >= 0x2e80 ? 1 : 0.62;
      return units * size;
    },
  };
}

// Third-party providers may originate in a different JS realm.
function unavailable(error: unknown) {
  if (
    !error ||
    typeof error !== "object" ||
    !("code" in error) ||
    error.code !== "C04_FONT_PENDING"
  )
    throw error;
}

export class DirectFonts implements TextMetricProvider {
  private readonly sizes = new Map<string, PreparedTextMetrics>();
  private readonly shared = new Map<string, SharedFont>();
  private readonly unused = new Set<SharedFont>();

  constructor(
    private readonly source: TextMetricProvider,
    private readonly port: SceneGraphPort,
    private readonly faces?: Readonly<Record<string, PackagedFontFace>>,
  ) {}

  prepare() {}

  metrics(style: LayoutStyle): TextMetrics {
    const { source } = this;
    if (!source.fontAsset || source.usesSystemFont?.()) {
      try {
        return source.metrics(style);
      } catch (error) {
        unavailable(error);
      }
    }
    const size = Number(style.fontSize ?? 14);
    const family = source.fontFamily?.(style) ?? String(style.fontFamily ?? "");
    const key = family + "\0" + size;
    const cached = this.sizes.get(key);
    if (cached) return cached;
    const face = this.faces && Object.hasOwn(this.faces, family) ? this.faces[family] : undefined;
    if (!face)
      warnOnce(
        "direct-font-estimate:" + family,
        "C04_FONT_ESTIMATE",
        "No packaged advances for " + (family || "this font") + ". Using estimated text widths.",
      );
    const result = face ? measurePackagedFace(face, size) : estimated(size);
    if (this.sizes.size >= 128) {
      const oldest = this.sizes.keys().next().value!;
      this.sizes.get(oldest)?.paragraphs?.retire();
      this.sizes.delete(oldest);
    }
    this.sizes.set(key, result);
    return result;
  }

  /** Select the field and its owner during computation. Allocate only inside issue(). */
  labelFont(node: Element, style: LayoutStyle = node.style): SceneNodeRef | string | undefined {
    const { source } = this;
    node.wantedFont = undefined;
    try {
      const system = source.nativeLabelFont?.(style);
      if (system || this.drawingFallback) return system ?? "font:MediumSystemFont";
      if (!source.fontAsset) return source.font?.(style);
    } catch (error) {
      unavailable(error);
      return undefined;
    }
    const uri = source.fontAsset(style);
    const size = source.fontSize?.(style) ?? Number(style.fontSize ?? 14);
    const key = uri + "\0" + size;
    let font = this.shared.get(key);
    if (!font) {
      font = { key, uri, size, labels: new Set() };
      this.shared.set(key, font);
      this.unused.add(font);
    }
    node.wantedFont = font;
    // Resolve an idle face at issue time, like a new face. The field diff
    // does not need a cached native reference until a label owns it again.
    return font.loadingFallback ?? (this.unused.has(font) ? undefined : font.ref);
  }

  fitDrawingLabel(node: Element, value: string, logicalWidth: number, physicalWidth: number) {
    const fallback = node.wantedFont!;
    const style = Object.assign({}, node.style, { fontSize: fallback.size });
    const family = this.source.fontFamily?.(style) ?? String(style.fontFamily ?? "");
    if (!this.faces || !Object.hasOwn(this.faces, family)) return;
    const metrics = this.metrics(style);
    const measure = metrics.labelWidth ?? metrics.width;
    const advance = measure(value);
    if (advance <= physicalWidth) return;

    const fallbackMetrics = { lineHeight: metrics.lineHeight, width: measure };
    const fittedSize = Math.floor((fallback.size * physicalWidth) / advance);
    if (
      fittedSize <= Number(node.style.fontSize ?? 14) ||
      fittedSize >= fallback.size ||
      this.metrics(node.style).width(value) > logicalWidth
    )
      return { fallbackMetrics };
    style.fontSize = fittedSize;
    const fitted = this.metrics(style);
    if ((fitted.labelWidth?.(value) ?? fitted.width(value)) > physicalWidth)
      return { fallbackMetrics };
    this.labelFont(node, style);
    const font = node.wantedFont;
    if (font?.size === fittedSize) return { fallbackMetrics, font };
    node.wantedFont = fallback;
    return { fallbackMetrics };
  }

  private drawingFallback = false;
  writeDrawingFont(
    node: Element,
    font: SharedFont,
    fallbackFont?: SharedFont,
  ): SceneNodeRef | string {
    if (!this.drawingFallback) {
      if (font.loadingFallback) {
        if (fallbackFont) {
          node.wantedFont = fallbackFont;
          return this.writeDrawingFont(node, fallbackFont);
        }
        this.port.set(node.ref!, "font", font.loadingFallback);
        return font.loadingFallback;
      }
      try {
        const { port } = this;
        const ref = (font.ref ??= port.create("font"));
        if (!font.attached) {
          port.insert(port.root, ref);
          font.attached = true;
        }
        if (!font.configured) {
          port.set(ref, "uri", font.uri);
          port.set(ref, "size", font.size);
          font.releaseObservation = this.source.observeLabelFont?.(
            ref,
            drawingFontInvalidation(this.shared, font),
          );
          font.configured = true;
        }
        this.port.set(node.ref!, "font", ref);
        if (font.retries) font.retries = 0;
        return ref;
      } catch (error) {
        if (
          fallbackFont &&
          this.source.loadingLabelFallback?.(
            error,
            Object.assign({}, node.style, { fontSize: font.size }),
          )
        ) {
          node.wantedFont = fallbackFont;
          return this.writeDrawingFont(node, fallbackFont);
        }
        const temporary = this.retryLoadingFont(node, font, error);
        if (temporary) return temporary;
        // Only the provider can classify a stale or unavailable drawing handle.
        // Transport and ordinary commit failures still reach the root barrier.
        if (!this.source.recoverReadiness?.(error, true)) throw error;
        this.drawingFallback = true;
      }
    }
    const fallback = this.source.nativeLabelFont?.(node.style) ?? "font:MediumSystemFont";
    this.port.set(node.ref!, "font", fallback);
    node.wantedFont = undefined;
    node.scene.invalidateDrawingFont(node);
    return fallback;
  }

  private retryLoadingFont(node: Element, font: SharedFont, error: unknown) {
    const { source } = this;
    const attempt = font.retries ?? 0;
    if (!source.loadingLabelFallback || attempt >= drawingFontRetryDelay.length) return;
    const fallback = source.loadingLabelFallback(
      error,
      Object.assign({}, node.style, { fontSize: font.size }),
    );
    if (!fallback) return;
    this.port.set(node.ref!, "font", fallback);
    font.retries = attempt + 1;
    font.loadingFallback = fallback;
    // Keep the face owned by its existing labels. Retry this resource only,
    // without calling native measurement or delaying the current commit.
    font.retryTimer = setTimeout(() => {
      font.retryTimer = undefined;
      font.loadingFallback = undefined;
      for (const label of font.labels) label.scene.invalidateDrawingFont(label);
    }, drawingFontRetryDelay[attempt]);
    return fallback;
  }

  own(node: Element, font?: SharedFont) {
    const old = node.ownedFont;
    if (old === font) return;
    if (font) {
      font.labels.add(node);
      this.unused.delete(font);
    }
    node.ownedFont = font;
    if (old) {
      old.labels.delete(node);
      if (!old.labels.size) this.unused.add(old);
    }
  }

  releaseUnused(dispose = false) {
    for (const font of this.unused) {
      if (
        !dispose &&
        !this.drawingFallback &&
        this.unused.size <= maximumIdleDrawingFonts &&
        font.attached &&
        font.configured &&
        !font.loadingFallback &&
        font.retryTimer === undefined &&
        this.shared.get(font.key) === font
      )
        continue;
      if (font.ref) {
        if (!font.attached) this.port.insert(this.port.root, font.ref);
        this.port.remove(this.port.root, font.ref);
        font.ref = undefined;
      }
      if (font.retryTimer !== undefined) clearTimeout(font.retryTimer);
      font.releaseObservation?.();
      if (this.shared.get(font.key) === font) this.shared.delete(font.key);
      this.unused.delete(font);
    }
  }

  dispose() {
    // Only packaged and estimated metrics belong to this root. External
    // providers manage their own caches.
    for (const metrics of this.sizes.values()) metrics.paragraphs?.retire();
    this.sizes.clear();
    if (!this.shared.size && !this.unused.size) return;
    for (const font of this.shared.values()) this.unused.add(font);
    this.port.batch(() => this.releaseUnused(true));
  }
}
export type { SharedFont };
