declare const __RNR_PERF_TRACE__: boolean;
import { degraded } from "../host/degrade";
import { RokuHostError, type SceneGraphPort, type SceneNodeRef } from "../scene/sceneGraph.types";
import type { LayoutStyle } from "./flexLayout";
import {
  usableFontFace,
  usableFontSize,
  type PaintFont,
  type TextMetricProvider,
} from "./textLayout";
import type { PreparedTextMetrics } from "./preparedTextMetrics";
import { ParagraphLayoutCache } from "./paragraphCache";
import { fontVariantFamily } from "./fontVariants.mjs";
import { prepareFontFamilies, fontFaceFamily, type FontFamilyGroups } from "./fontFaces.mjs";
export { fontVariantFamily } from "./fontVariants.mjs";

export interface FontCancellation {
  readonly aborted: boolean;
  readonly reason?: unknown;
  addEventListener(type: "abort", listener: () => void): void;
  removeEventListener(type: "abort", listener: () => void): void;
}
export interface FontEngine {
  isUnavailable?(error: unknown): boolean;
  ready(font: SceneNodeRef, signal: FontCancellation): Promise<void>;
  /**
   * `paragraphs`, when given, is the font's layout cache. An engine that
   * builds a fresh metrics object per call may return it as `paragraphs`.
   */
  metrics(font: SceneNodeRef, paragraphs?: ParagraphLayoutCache): PreparedTextMetrics;
}
export interface FontResourcesOptions {
  readonly assets: Readonly<Record<string, string>>;
  readonly defaultFamily: string;
  readonly families?: FontFamilyGroups;
  readonly timeoutMs?: number;
  readonly maximumFonts?: number;
}
interface Entry {
  ref: SceneNodeRef;
  pending: Promise<void>;
  readiness: "loading" | "ready" | "stale";
  retained: boolean;
  attached: boolean;
  releasing: boolean;
  /** Layouts made with this font. Emptied when the font becomes stale and retired on release. */
  paragraphs: ParagraphLayoutCache;
  cancel?: (reason: unknown) => void;
}

/** Owns packaged font lifetimes. Metrics are supplied by the host's font engine. */
export class FontResources implements TextMetricProvider {
  private readonly entries = new Map<string, Entry>();
  private readonly loadedFaces = new Map<string, string>();
  /** The entry that created each font ref, for checks that only have the ref. */
  private readonly owners = new WeakMap<SceneNodeRef, Entry>();
  private disposed?: RokuHostError;
  private paintFonts?: FontResources;
  private readonly families: FontFamilyGroups;
  constructor(
    private readonly scene: SceneGraphPort,
    private readonly engine: FontEngine,
    private readonly options: FontResourcesOptions,
  ) {
    this.options = { ...options, assets: Object.freeze({ ...options.assets }) };
    RNR_DIRECT: {
      const preview = scene as SceneGraphPort & {
        bindDrawingFontEngine?(
          source: TextMetricProvider,
          engine: FontEngine,
          assets: Readonly<Record<string, string>>,
        ): void;
      };
      preview.bindDrawingFontEngine?.(this, engine, this.options.assets);
    }
    this.families = prepareFontFamilies(this.options.assets, this.options.families);
    this.identity({});
    if (!(
      Number.isFinite(this.options.timeoutMs ?? 15_000) && (this.options.timeoutMs ?? 15_000) > 0
    ))
      throw new RokuHostError("C04_FONT_TIMEOUT", "Font timeout must be positive and finite");
    if (
      !Number.isInteger(this.options.maximumFonts ?? 128) ||
      (this.options.maximumFonts ?? 128) < 1
    )
      throw new RokuHostError("C04_FONT_LIMIT", "Font resource limit must be a positive integer");
  }
  protected readinessTimeoutMs(): number {
    return this.options.timeoutMs ?? 15_000;
  }

  fontFamily(style: LayoutStyle): string {
    return this.identity(style).family;
  }
  prepare(style: LayoutStyle): void | Promise<void> {
    this.assertActive();
    const { key, family, size } = this.identity(style);
    const existing = this.entries.get(key);
    if (existing) {
      if (existing.readiness === "ready") return;
      if (existing.readiness === "loading") return existing.pending;
      // Roku can leave the old font permanently unmeasurable after resume.
      // Replace it on demand when the next layout actually needs this face.
      this.release(existing);
      this.entries.delete(key);
    }
    if (this.entries.size >= (this.options.maximumFonts ?? 128))
      throw new RokuHostError("C04_FONT_LIMIT", "The font resource budget was exceeded");
    const ref = this.scene.create("font");
    const entry: Entry = {
      ref,
      readiness: "loading",
      retained: true,
      attached: false,
      releasing: false,
      paragraphs: new ParagraphLayoutCache(),
      pending: Promise.resolve(),
    };
    this.entries.set(key, entry);
    this.owners.set(ref, entry);
    try {
      this.assertCurrent(entry);
      this.scene.batch(() => {
        // Attach the nonvisual resource before configuring it, so a failed
        // field write still has a confirmed parent for release/disposal.
        this.scene.insert(this.scene.root, ref);
        entry.attached = true;
        this.scene.set(ref, "uri", this.options.assets[family]);
        this.scene.set(ref, "size", size);
      });
      this.assertCurrent(entry);
    } catch (error) {
      entry.pending = Promise.reject(error);
      void entry.pending.catch(() => undefined);
      try {
        this.release(entry);
      } finally {
        // A failed cleanup remains retained for disposal to retry. It cannot
        // replace the initialization error or leave a resolved placeholder.
        throw error;
      }
    }
    return this.waitUntilReady(entry, family, size);
  }

  protected preparePaintFont(style: LayoutStyle): PaintFont | Promise<PaintFont> {
    this.assertActive();
    const face = typeof style.fontFamily === "string" && this.loadedFaces.get(style.fontFamily);
    if (face) style = { ...style, fontFamily: face };
    const read = (fonts: FontResources) => ({
      font: fonts.font(style),
      metrics: fonts.metrics(style),
    });
    if (this.entries.get(this.identity(style).key)?.readiness === "ready") return read(this);
    // A paint-only size must never consume the budget needed for measuring normal text.
    const fonts = (this.paintFonts ??= new FontResources(this.scene, this.engine, {
      ...this.options,
      maximumFonts: 16,
    }));
    const pending = fonts.prepare(style);
    return pending ? pending.then(() => read(fonts)) : read(fonts);
  }

  /**
   * Mark every ready font for replacement. A host can lose native font
   * readiness when its graphics context suspends; the next prepare() for each
   * style replaces the font instead of trusting the old one.
   */
  invalidatePreparedFonts(): void {
    this.paintFonts?.invalidatePreparedFonts();
    for (const entry of this.entries.values()) {
      if (entry.readiness === "ready") entry.readiness = "stale";
      // Widths of a font that may be lost are not trusted again.
      entry.paragraphs.clear();
    }
  }

  private waitUntilReady(entry: Entry, family: string, size: number): Promise<void> {
    const { ref } = entry;
    entry.readiness = "loading";
    let started!: number;
    RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
      started = Date.now();
    const owner = this;
    const listeners = new Set<() => void>();
    let aborted = false,
      reason: unknown;
    const signal: FontCancellation = {
      get aborted() {
        return aborted || owner.disposed !== undefined;
      },
      get reason() {
        return reason ?? owner.disposed;
      },
      addEventListener(_type, listener) {
        listeners.add(listener);
      },
      removeEventListener(_type, listener) {
        listeners.delete(listener);
      },
    };
    const cancel = (value: unknown) => {
      if (aborted) return;
      aborted = true;
      reason = value;
      for (const listener of [...listeners]) listener();
      listeners.clear();
    };
    entry.cancel = cancel;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason));
      timer = setTimeout(() => {
        // Roku can deliver native timer callbacks in one batch before running
        // their promise reactions. Let readiness from that batch settle first.
        timer = setTimeout(
          () =>
            cancel(
              new RokuHostError(
                "C04_FONT_TIMEOUT",
                `Font ${family} at ${size}px did not become measurable`,
              ),
            ),
          0,
        );
      }, this.readinessTimeoutMs());
    });
    entry.pending = Promise.race([
      Promise.resolve().then(() => {
        this.assertCurrent(entry, signal);
        return this.engine.ready(ref, signal);
      }),
      deadline,
    ])
      .then(() => {
        this.assertCurrent(entry, signal);
        const metrics = this.engine.metrics(ref);
        this.assertCurrent(entry, signal);
        if (!(Number.isFinite(metrics.lineHeight) && metrics.lineHeight > 0))
          throw new RokuHostError("C04_FONT_METRICS", "The font engine returned invalid metrics");
        RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
          console.log("RNR_COST font " + started + " " + Date.now());
        entry.readiness = "ready";
      })
      .catch((error) => {
        try {
          this.release(entry);
          if (
            (error instanceof RokuHostError && error.code === "C04_FONT_TIMEOUT") ||
            this.engine.isUnavailable?.(error)
          ) {
            const key = `${family}\u0000${size}`;
            if (this.entries.get(key) === entry) this.entries.delete(key);
          }
        } finally {
          throw error;
        }
      })
      .finally(() => {
        clearTimeout(timer);
        listeners.clear();
        if (entry.cancel === cancel) entry.cancel = undefined;
      });
    // The render preparation owns error delivery, including disposal while it is pending.
    void entry.pending.catch(() => undefined);
    return entry.pending;
  }
  metrics(style: LayoutStyle): PreparedTextMetrics {
    const entry = this.readyEntry(style);
    // Each call still asks the engine, which probes the native font. Only
    // the cached layouts are shared, and they belong to this font entry.
    const metrics = this.engine.metrics(entry.ref, entry.paragraphs);
    return metrics.paragraphs === entry.paragraphs
      ? metrics
      : {
          lineHeight: metrics.lineHeight,
          width: (text) => metrics.width(text),
          paragraphs: entry.paragraphs,
        };
  }
  /**
   * Line height of a font ref recorded by an earlier layout. A font that was
   * invalidated or replaced since then reports NaN, which never matches a
   * recorded height, so the caller lays the text out again.
   */
  protected retainedLineHeight(font: SceneNodeRef): number {
    this.assertActive();
    const entry = this.owners.get(font);
    if (!entry?.retained || entry.readiness !== "ready") return NaN;
    return this.engine.metrics(font).lineHeight;
  }
  /**
   * The ready font for a style, or undefined after invalidatePreparedFonts()
   * until the next prepare() replaces it.
   */
  protected readyFont(style: LayoutStyle): SceneNodeRef | undefined {
    this.assertActive();
    if (this.entries.get(this.identity(style).key)?.readiness === "stale") return undefined;
    return this.font(style);
  }
  font(style: LayoutStyle): SceneNodeRef {
    return this.readyEntry(style).ref;
  }
  private readyEntry(style: LayoutStyle): Entry {
    this.assertActive();
    const entry = this.entries.get(this.identity(style).key);
    if (entry?.readiness !== "ready")
      throw new RokuHostError("C04_FONT_PENDING", "Font metrics were requested before readiness");
    return entry;
  }
  fontAsset(style: LayoutStyle): string {
    return this.options.assets[this.identity(style).family];
  }
  dispose(): void {
    if (this.disposed && this.entries.size === 0 && !this.paintFonts) return;
    this.disposed ??= new RokuHostError("C04_FONT_DISPOSED", "Font resources were disposed");
    const failures: unknown[] = [];
    if (this.paintFonts) {
      try {
        this.paintFonts.dispose();
        this.paintFonts = undefined;
      } catch (error) {
        failures.push(error);
      }
    }
    for (const [key, entry] of this.entries) {
      try {
        entry.cancel?.(this.disposed);
      } catch (error) {
        failures.push(error);
      }
      try {
        this.release(entry);
      } catch (error) {
        failures.push(error);
      }
      if (!entry.retained) this.entries.delete(key);
    }
    // Preserve the first failure while retaining only cleanup that still owns
    // a native ref. Further disposal calls can retry it; prepare stays retired.
    if (failures.length) throw failures[0];
  }
  /** Whether the channel packaged a font face or a family declared over faces with this name. */
  isItalicFace(face: string): boolean {
    for (const group of Object.values(this.families))
      for (const italic of Object.values(group.italic ?? {}))
        if (face === italic || face === fontVariantFamily(italic, ["tabular-nums"])) return true;
    return false;
  }

  hasFont(family: string): boolean {
    return (
      Object.hasOwn(this.options.assets, family) ||
      Object.hasOwn(this.families, family) ||
      this.loadedFaces.has(family)
    );
  }

  registerPackagedFont(family: string, face: string): void {
    if (!this.hasFont(family) && Object.hasOwn(this.options.assets, face))
      this.loadedFaces.set(family, face);
  }
  /** A fontVariant Roku has no face for (anything but tabular-nums) draws the plain face. */
  private variantFamily(baseFamily: string, variant: unknown): string {
    try {
      // React Native's processFontVariant also accepts space-separated names.
      const names = typeof variant === "string" ? variant.split(" ").filter(Boolean) : variant;
      return fontVariantFamily(baseFamily, names);
    } catch {
      degraded(
        "C04_FONT_VARIANT",
        `Only tabular-nums is supported. Using "${baseFamily}" for this fontVariant.`,
      );
      return baseFamily;
    }
  }
  private identity(style: LayoutStyle) {
    style = usableFontFace(style);
    const requestedFamily = String(style.fontFamily ?? this.options.defaultFamily);
    const baseFamily = fontFaceFamily(
        this.loadedFaces.get(requestedFamily) ?? requestedFamily,
        { fontWeight: style.fontWeight, fontStyle: style.fontStyle },
        this.options.assets,
        this.families,
        this.options.defaultFamily,
      ),
      variant = this.variantFamily(baseFamily, style.fontVariant),
      size = usableFontSize(style.fontSize);
    // A variant (tabular digits) whose file the build did not package draws
    // in the plain face; React Native also ignores a variant a font lacks.
    if (variant !== baseFamily && !this.options.assets[variant])
      degraded(
        "C04_FONT_VARIANT_ASSET",
        `The tabular face "${variant}" is missing. Using the plain face "${baseFamily}".`,
      );
    const family = this.options.assets[variant] ? variant : baseFamily;
    if (!this.options.assets[family])
      throw new RokuHostError("C04_FONT_ASSET", `No packaged font asset for ${family}`);
    return { key: `${family}\u0000${size}`, family, size };
  }
  private assertCurrent(entry: Entry, signal?: FontCancellation): void {
    if (this.disposed || signal?.aborted || !entry.retained)
      throw (
        signal?.reason ?? new RokuHostError("C04_FONT_DISPOSED", "Font resources were disposed")
      );
  }
  private assertActive() {
    if (this.disposed) throw new RokuHostError("C04_FONT_DISPOSED", "Font resources were disposed");
  }
  private release(entry: Entry) {
    if (!entry.retained || entry.releasing) return;
    // A replaced, failed or disposed font never serves another layout.
    entry.paragraphs.retire();
    entry.releasing = true;
    try {
      this.scene.batch(() => {
        // An insertion may fail before or after attaching. Explicitly move
        // the retained ref to this root before removal when no attachment was
        // acknowledged; insert supports both unattached and already owned refs.
        if (!entry.attached) {
          this.scene.insert(this.scene.root, entry.ref);
          entry.attached = true;
        }
        this.scene.remove(this.scene.root, entry.ref);
      });
      entry.retained = false;
    } finally {
      entry.releasing = false;
    }
  }
}
