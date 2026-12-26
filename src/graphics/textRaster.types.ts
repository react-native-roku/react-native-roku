import type { LayoutStyle } from "../layout/flexLayout";
import type { TextLayout, TextMetrics } from "../layout/textLayout";
interface RasterDisplay {
  readonly scale: number;
  readonly width: number;
  readonly height: number;
}
/** Whether a queued bitmap has an owner that can use it now. */
export type RasterPriority = () => "visible" | "covered" | "obsolete";

export interface TextRasterRequest {
  readonly priority?: RasterPriority;
  readonly style: LayoutStyle;
  readonly layout: TextLayout;
  readonly display?: RasterDisplay;
  readonly metrics: TextMetrics;
  readonly width: number;
  readonly height: number;
}
export interface TextRasterImage {
  readonly uri: string;
  readonly width: number;
  readonly height: number;
  readonly inset: number;
  /** Logical distance from the layout box origin to the cropped text box. */
  readonly offsetX?: number;
}
export interface TextRasterLease {
  readonly image: TextRasterImage;
  release(): void;
}
export interface InlineRasterRequest {
  readonly priority?: RasterPriority;
  readonly display?: RasterDisplay;
  readonly runs: readonly {
    text: string;
    style: LayoutStyle;
    metrics: TextMetrics;
  }[];
  readonly width: number;
  readonly height: number;
}
export interface TextRasterProvider {
  acquire(request: TextRasterRequest): Promise<TextRasterLease>;
  acquireInline?(request: InlineRasterRequest): Promise<TextRasterLease>;
  /** Present when the provider defers queued work owned only by covered screens. */
  resumeQueued?(): void;
  /** Portable RGBA graphics share the same bounded native bitmap/file owner. */
  acquirePixels?(request: {
    key: string;
    /** A composed clip can reveal several cards with one bitmap. */
    kind?: "mask";
    priority?: RasterPriority;
    width: number;
    height: number;
    pixels: Uint8Array | (() => Uint8Array);
  }): Promise<TextRasterLease>;
  dispose(): void;
}
export interface TextDrawCommand {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  /** The measured width in bitmap pixels. The native raster draws the run's
   * lines at a smaller font size if one of them is wider than this. */
  readonly width?: number;
}
export interface TextRasterSpec {
  readonly width: number;
  readonly height: number;
  readonly inset: number;
  /** Logical distance from the layout box origin to the cropped text box. */
  readonly offsetX?: number;
  readonly scale: number;
  readonly fontFamily: string;
  readonly fontSize: number;
  readonly layoutSize: number;
  readonly layoutLineHeight: number;
  readonly commands: readonly TextDrawCommand[];
  readonly color: string;
  readonly shadowColor: string;
  readonly shadowX: number;
  readonly shadowY: number;
  readonly shadowRadius: number;
}
