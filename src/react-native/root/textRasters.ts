import type { LayoutRect, LayoutStyle } from "../../layout/flexLayout";
import { inlineTextRuns } from "../../layout/inlineText";
import { layoutText } from "../../layout/textLayout";
import { roundedMask } from "../../graphics/surfaces";
import type { TextRasterLease } from "../../graphics/textRaster.types";
import type { SceneTreeElement } from "../../renderer/SceneRoot";
import { RokuHostError, type SceneValue } from "../../scene/sceneGraph.types";
import type { NativeRootOptions } from "../nativeRoot.types";

/**
 * Bitmap leases for rasterized text and composed rounded masks. Each field
 * preparation owns a generation; only the applied commit keeps its leases,
 * and a newer or failed preparation releases the leases it acquired.
 */
export class RasterLeases {
  generation = 0;
  private committedGeneration = 0;
  private committed = new Set<TextRasterLease>();
  private preparing = new Set<TextRasterLease>();
  private readonly byTree = new WeakMap<readonly SceneTreeElement[], Set<TextRasterLease>>();

  /** No field preparation is pending since the last applied commit. */
  get settled(): boolean {
    return this.generation === this.committedGeneration;
  }

  begin(tree: readonly SceneTreeElement[], retired: () => boolean): RasterPass {
    const generation = ++this.generation;
    for (const lease of this.preparing) lease.release();
    this.preparing = new Set();
    const pass = new RasterPass(this, generation, retired);
    this.byTree.set(tree, pass.retained);
    return pass;
  }

  /** Keep the applied tree's leases and release the previous commit's. */
  commit(tree: readonly SceneTreeElement[]): void {
    this.committedGeneration = this.generation;
    const retained = this.byTree.get(tree) ?? new Set<TextRasterLease>();
    for (const lease of this.committed) lease.release();
    this.committed = retained;
    for (const lease of retained) this.preparing.delete(lease);
  }

  /** Make every pending preparation stale, as on unmount. */
  invalidate(): void {
    this.generation++;
  }

  hold(lease: TextRasterLease): void {
    this.preparing.add(lease);
  }

  drop(lease: TextRasterLease): void {
    this.preparing.delete(lease);
  }

  /** Release every lease; failed releases stay owned for a later retry. */
  releaseAll(): void {
    const errors: unknown[] = [];
    for (const lease of new Set([...this.committed, ...this.preparing])) {
      try {
        lease.release();
        this.committed.delete(lease);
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
  readonly retained = new Set<TextRasterLease>();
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
    for (const lease of this.retained) {
      this.leases.drop(lease);
      lease.release();
    }
    this.retained.clear();
    throw error;
  }

  /** Keep a resolved lease, or release it when the preparation is stale. */
  accept(lease: TextRasterLease): boolean {
    if (!this.current) {
      lease.release();
      return false;
    }
    this.retained.add(lease);
    this.leases.hold(lease);
    return true;
  }
}

/** Acquire tracked or shadowed text as a bitmap and point the node's fields at it. */
export function acquireTextRaster(
  options: NativeRootOptions,
  pass: RasterPass,
  entry: SceneTreeElement,
  style: LayoutStyle,
  text: string,
  rect: LayoutRect,
  native: Record<string, SceneValue>,
): Promise<void> {
  if (!options.textRaster)
    throw new RokuHostError(
      "C04_TEXT_RASTER",
      "Tracked/shadowed text requires an installed raster provider",
    );
  const metrics = options.text.metrics(style);
  const value = layoutText(
    text,
    style,
    metrics,
    rect.width,
    Number(entry.props.layout?.numberOfLines ?? 0),
    entry.props.layout?.ellipsizeMode,
  );
  return (
    entry.props.layout?.inlineRaster
      ? (() => {
          if (!options.textRaster!.acquireInline)
            throw new RokuHostError(
              "C04_INLINE_RASTER",
              "Mixed tracking requires the inline raster port",
            );
          return options.textRaster!.acquireInline({
            width: rect.width,
            height: rect.height,
            runs: inlineTextRuns(entry).map((run) => ({
              ...run,
              style: {
                ...run.style,
                fontFamily:
                  options.text.fontFamily?.(run.style) ?? run.style.fontFamily ?? "RokuDefault",
              },
              metrics: options.text.metrics(run.style),
            })),
          });
        })()
      : options.textRaster.acquire({
          style: {
            ...style,
            fontFamily: options.text.fontFamily?.(style) ?? style.fontFamily ?? "RokuDefault",
          },
          metrics,
          layout: value,
          width: rect.width,
          height: rect.height,
        })
  ).then((lease) => {
    if (!pass.accept(lease)) return;
    native.uri = lease.image.uri;
    native.loadDisplayMode = "scaleToFill";
    native.width = lease.image.width;
    native.height = lease.image.height;
    const translation = native.translation as number[];
    native.translation = [translation[0] - lease.image.inset, translation[1] - lease.image.inset];
    if (native.scaleRotateCenter)
      native.scaleRotateCenter = (native.scaleRotateCenter as number[]).map(
        (value) => value + lease.image.inset,
      );
    if (native.clippingRect)
      native.clippingRect = [lease.image.inset, lease.image.inset, rect.width, rect.height];
  });
}

/** Acquire a composed rounded-corner mask bitmap for a mask group. */
export function acquireMask(
  options: NativeRootOptions,
  pass: RasterPass,
  radiusStyle: LayoutStyle,
  rect: LayoutRect,
  native: Record<string, SceneValue>,
): Promise<void> {
  const provider = options.textRaster;
  if (!provider?.acquirePixels)
    throw new RokuHostError(
      "C03_ROUNDED_CLIP",
      "Rounded clipping requires a native bitmap provider",
    );
  const mask = roundedMask(radiusStyle, rect.width, rect.height);
  return provider.acquirePixels(mask).then((lease) => {
    if (!pass.accept(lease)) return;
    native.maskUri = lease.image.uri;
    native.maskSize = [rect.width, rect.height];
  });
}
