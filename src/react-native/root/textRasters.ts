import type { NestedMaskSpace } from "../../layout/affine";
import type { LayoutRect, LayoutStyle } from "../../layout/flexLayout";
import { inlineTextRuns } from "../../layout/inlineText";
import { layoutText } from "../../layout/textLayout";
import { degraded, warnOnce } from "../../host/degrade";
import { roundedMask } from "../../graphics/surfaces";
import { acquireRaster } from "../../graphics/acquireRaster";
import { traceRasterRequest } from "../../scene/performanceTrace";

declare const __RNR_PERF_TRACE__: boolean;
import type { TextRasterLease } from "../../graphics/textRaster.types";
import type { SceneTreeElement } from "../../renderer/SceneRoot";
import { RokuHostError, type SceneValue } from "../../scene/sceneGraph.types";
import type { DisplayText } from "./displayText";
import type { NativeRootOptions } from "../nativeRoot.types";

/**
 * Bitmap leases for rasterized text and composed rounded masks. Each field
 * preparation owns a generation; only the applied commit keeps its leases,
 * and a newer or failed preparation releases the leases it acquired.
 *
 * Each lease belongs to the node that shows its bitmap. A commit that planned
 * only part of the tree keeps the committed leases of the nodes it did not
 * plan, so an incremental commit never releases a bitmap that is still on
 * screen.
 */
export class RasterLeases {
  generation = 0;
  private committedGeneration = 0;
  private committed = new Map<SceneTreeElement, TextRasterLease>();
  private readonly preparing = new Set<TextRasterLease>();
  private readonly byTree = new WeakMap<readonly SceneTreeElement[], RasterPass>();

  /** No field preparation is pending since the last applied commit. */
  get settled(): boolean {
    return this.generation === this.committedGeneration;
  }

  begin(tree: readonly SceneTreeElement[], retired: () => boolean): RasterPass {
    const generation = ++this.generation;
    for (const lease of [...this.preparing]) this.releasePreparing(lease);
    const pass = new RasterPass(this, generation, retired);
    this.byTree.set(tree, pass);
    return pass;
  }

  /**
   * Keep the applied tree's leases and release the superseded ones. A partial
   * pass replaces the leases of the nodes it planned and keeps the others.
   */
  commit(tree: readonly SceneTreeElement[]): void {
    this.committedGeneration = this.generation;
    const pass = this.byTree.get(tree);
    const previous = this.committed;
    const next = new Map(pass?.partial ? previous : undefined);
    if (pass?.partial) for (const node of pass.planned) next.delete(node);
    for (const [node, lease] of pass?.kept ?? []) next.set(node, lease);
    for (const [node, lease] of pass?.retained ?? []) next.set(node, lease);
    const kept = new Set(next.values());
    // A refused release leaves the committed leases in place for a retry.
    for (const lease of previous.values()) if (!kept.has(lease)) lease.release();
    this.committed = next;
    for (const lease of kept) this.preparing.delete(lease);
  }

  /** The lease the applied commit holds for a node. */
  leaseOf(node: SceneTreeElement): TextRasterLease | undefined {
    return this.committed.get(node);
  }

  /** Make every pending preparation stale, as on unmount. */
  invalidate(): void {
    this.generation++;
  }

  hold(lease: TextRasterLease): void {
    this.preparing.add(lease);
  }

  releasePreparing(lease: TextRasterLease): void {
    try {
      lease.release();
      this.preparing.delete(lease);
    } catch {
      warnOnce(
        "raster-preparation-release",
        "C04_RASTER_RELEASE",
        "A text raster lease could not be released. Roku will retry during preparation or cleanup.",
      );
    }
  }

  /** Release every lease; failed releases stay owned for a later retry. */
  releaseAll(): void {
    const errors: unknown[] = [];
    for (const lease of new Set([...this.committed.values(), ...this.preparing])) {
      try {
        lease.release();
        for (const [node, held] of this.committed) if (held === lease) this.committed.delete(node);
        this.preparing.delete(lease);
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) throw errors[0];
  }
}

/** Leases acquired by one field preparation. */
export class RasterPass {
  /** The new bitmap of each planned node that has one. */
  readonly retained = new Map<SceneTreeElement, TextRasterLease>();
  /** Committed bitmaps this preparation leaves in place; failing does not release them. */
  readonly kept = new Map<SceneTreeElement, TextRasterLease>();
  /** Nodes whose bitmap this preparation decided, with or without a new lease. */
  readonly planned = new Set<SceneTreeElement>();
  /** The preparation planned only part of the tree; the rest keeps its leases. */
  partial = false;
  private failed = false;

  constructor(
    private readonly leases: RasterLeases,
    readonly generation: number,
    private readonly retired: () => boolean,
  ) {}

  /** Whether a lease that resolved now still belongs to the current preparation. */
  get current(): boolean {
    return !this.failed && !this.retired() && this.generation === this.leases.generation;
  }

  /** Release this preparation's leases and rethrow. */
  fail(error: unknown): never {
    this.failed = true;
    for (const lease of this.retained.values()) this.leases.releasePreparing(lease);
    this.retained.clear();
    throw error;
  }

  /** Note that this preparation decides the node's bitmap, even if it has none. */
  plan(node: SceneTreeElement): void {
    this.planned.add(node);
  }

  /** The node's committed bitmap stays as it is: nothing about it is planned. */
  keep(node: SceneTreeElement): void {
    const lease = this.leases.leaseOf(node);
    if (lease && !this.planned.has(node)) this.kept.set(node, lease);
  }

  /** Keep a resolved lease, or release it when the preparation is stale. */
  accept(node: SceneTreeElement, lease: TextRasterLease): boolean {
    if (!this.current) {
      lease.release();
      return false;
    }
    this.retained.set(node, lease);
    this.leases.hold(lease);
    return true;
  }
}

/** Acquire tracked or shadowed text as a bitmap and point the node's fields at it. */
export async function acquireTextRaster(
  options: NativeRootOptions,
  pass: RasterPass,
  entry: SceneTreeElement,
  style: LayoutStyle,
  text: string,
  rect: LayoutRect,
  native: Record<string, SceneValue>,
  displayFont?: DisplayText,
): Promise<void> {
  if (options.text.usesSystemFont?.()) {
    entry.props.layout?.onRasterFailure?.();
    return Promise.resolve();
  }
  const provider = options.textRaster;
  if (!provider)
    throw new RokuHostError(
      "C04_TEXT_RASTER",
      "Tracked/shadowed text requires an installed raster provider",
    );
  const textMetrics = displayFont ?? options.text;
  const metrics = textMetrics.metrics(style);
  const display = options.uiResolution &&
    displayFont && {
      ...options.uiResolution,
      scale: displayFont.density,
    };
  const value = layoutText(
    text,
    style,
    metrics,
    rect.width,
    Number(entry.props.layout?.numberOfLines ?? 0),
    entry.props.layout?.ellipsizeMode,
  );
  return acquireRaster(
    "text",
    () => {
      if (entry.props.layout?.inlineRaster) {
        if (!provider.acquireInline)
          throw new RokuHostError(
            "C04_INLINE_RASTER",
            "Mixed tracking requires the inline raster port",
          );
        const request = {
          width: rect.width,
          height: rect.height,
          display,
          runs: inlineTextRuns(entry).map((run) => ({
            ...run,
            style: {
              ...run.style,
              fontFamily:
                options.text.fontFamily?.(run.style) ?? run.style.fontFamily ?? "RokuDefault",
            },
            metrics: textMetrics.metrics(run.style),
          })),
        };
        RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
          traceRasterRequest(request, entry);
        return provider.acquireInline(request);
      }
      const request = {
        style: {
          ...style,
          fontFamily: options.text.fontFamily?.(style) ?? style.fontFamily ?? "RokuDefault",
        },
        metrics,
        display,
        layout: value,
        width: rect.width,
        height: rect.height,
      };
      RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
        traceRasterRequest(request, entry);
      return provider.acquire(request);
    },
    () => pass.current,
    (lease) => {
      if (!pass.accept(entry, lease)) return;
      native.uri = lease.image.uri;
      entry.props.layout?.onRasterSource?.(lease.image.uri);
      native.loadDisplayMode = "scaleToFill";
      native.width = lease.image.width;
      native.height = lease.image.height;
      const translation = native.translation as number[];
      const left = lease.image.inset - (lease.image.offsetX ?? 0);
      const top = lease.image.inset;
      native.translation = [translation[0] - left, translation[1] - top];
      if (native.scaleRotateCenter) {
        const [x, y] = native.scaleRotateCenter as number[];
        native.scaleRotateCenter = [x + left, y + top];
      }
      if (native.clippingRect) native.clippingRect = [left, top, rect.width, rect.height];
    },
    () => entry.props.layout?.onRasterFailure?.(),
  );
}

/** Acquire a composed rounded-corner mask bitmap for a mask group. */
export async function acquireMask(
  options: NativeRootOptions,
  pass: RasterPass,
  entry: SceneTreeElement,
  radiusStyle: LayoutStyle,
  rect: LayoutRect,
  native: Record<string, SceneValue>,
  nested?: NestedMaskSpace,
  density?: number,
): Promise<void> {
  const provider = options.textRaster;
  if (!provider?.acquirePixels) {
    degraded(
      "C03_ROUNDED_CLIP",
      "Rounded clipping needs a native bitmap provider, which this root lacks; children are not clipped to the rounded corners.",
    );
    entry.props.layout?.onRasterFailure?.();
    return Promise.resolve();
  }
  const resolution = options.uiResolution;
  const mask = roundedMask(
    radiusStyle,
    rect.width,
    rect.height,
    resolution && density ? { ...resolution, scale: density } : undefined,
  );
  RNR_PERF: if (typeof __RNR_PERF_TRACE__ !== "undefined" && __RNR_PERF_TRACE__)
    traceRasterRequest(mask, entry);
  return acquireRaster(
    "mask",
    () => provider.acquirePixels!(mask),
    () => pass.current,
    (lease) => {
      if (!pass.accept(entry, lease)) return;
      native.maskUri = lease.image.uri;
      entry.props.layout?.onMaskBitmap?.(lease.image.width, lease.image.height);
      // A nested mask is placed in the outermost mask's space (see fieldWalk).
      native.maskSize = nested
        ? [rect.width * nested.scaleX, rect.height * nested.scaleY]
        : [rect.width, rect.height];
      if (nested) native.maskOffset = [nested.x, nested.y];
    },
    () => entry.props.layout?.onRasterFailure?.(),
  );
}
