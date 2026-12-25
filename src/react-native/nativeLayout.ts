import type { EllipsizeMode } from "../layout/textLayout";
import type { LayoutRect, LayoutStyle } from "../layout/flexLayout";
import type { GradientSpec } from "../graphics/gradient";
import type { AccessibilitySemantics } from "./accessibility";
import type { NativeFocusBinding } from "./focusEvents";
import type {
  NativePlacement,
  TVFocusPresentation,
  TVFocusScrollTarget,
} from "./nativeHostContext";
import type { NativeViewHandle } from "./nativeViewHandle";

import type { ScrollBounds } from "./focusScrollGeometry";

/** A scroll content layer that lets the render thread align a focus move. */
export interface FocusScrollSource {
  readonly horizontal: boolean;
  /** An explicit app offset or the offsets that reveal this target. */
  readonly plan: (target: TVFocusScrollTarget) => number | ScrollBounds | undefined;
  /** A snap declares an offset. Visibility bounds can narrow to one offset at an edge. */
  readonly inferred: false | "visibility" | "snap";
  /** The visible and content extents along the axis, once measured. */
  readonly extents: () => { readonly viewport: number; readonly content: number } | undefined;
}

// A fixed collection viewport can consume its dimensions while preparing
// a covered screen. The public onLayout callback still waits for visibility.
export const coveredCollectionLayouts = /* @__PURE__ */ new WeakMap<
  (event: unknown) => void,
  (rect: LayoutRect) => void
>();

export const layoutOnlyCollectionCell = Symbol("layoutOnlyCollectionCell");
export const nativeImage = Symbol("nativeImage");
/** On the two spacers around a list's mounted items. Its value is the list's
 * `CollectionSpace`; the spacer before the items comes first. */
export const collectionSpace = Symbol("collectionSpace");
/** What a list says about itself to a directional key, as of its last commit. */
export interface CollectionSpace {
  readonly horizontal: boolean;
  /** The length of the visible part along the scrolling axis. */
  viewport: number;
  /** Items are not mounted on this side: the list wants no more there for now,
   * or `"filling"` when it has yet to mount some that it wants. */
  before: false | "unmounted" | "filling";
  after: false | "unmounted" | "filling";
}

/** Semantic view: identity, focus, accessibility and layout callbacks. */
export interface NativeViewLayout {
  readonly id?: string;
  readonly nativeTag?: number | null;
  readonly view?: NativeViewHandle;
  /** Flattened authored style; Yoga reads its layout keys. */
  readonly style?: LayoutStyle;
  readonly onLayout?: (event: unknown) => void;
  readonly focusable?: boolean;
  readonly focusEvents?: NativeFocusBinding;
  readonly focusTargets?: NativePlacement["focusTargets"];
  readonly focusPresentation?: TVFocusPresentation;
  readonly accessibilityLabel?: string;
  readonly accessibility?: AccessibilitySemantics;
  readonly importantForAccessibility?: string;
  readonly accessibilityElementsHidden?: boolean;
  readonly accessible?: boolean;
  readonly pointerEvents?: string;
  readonly testID?: string;
  /** Scroll content offset, applied after layout. */
  readonly scrollTranslation?: readonly [number, number];
  /** Present on a scroll content layer that can reveal a focused descendant. */
  readonly focusScroll?: FocusScrollSource;
  /** An internal cell that measures in Yoga and has no paint of its own. */
  readonly layoutOnlyCell?: boolean;
  /** Unobserved padding around a single Text view. */
  readonly layoutOnlyPadding?: true;
  /** The composed mask and its paint carry this View's rectangular clip. */
  readonly layoutOnlyRoundedClip?: true;
}

/** Text views: measured labels, inline runs and rasterized text. */
export interface NativeTextLayout {
  readonly numberOfLines?: number;
  /** Non-tail React Native ellipsizeMode; tail is the default and is omitted. */
  readonly ellipsizeMode?: EllipsizeMode;
  /** Text of a label with a single string child. */
  readonly scalarText?: string;
  /** Tracked or shadowed text drawn as a bitmap. */
  readonly textRaster?: boolean;
  /** Rasterized text with nested runs. */
  readonly inlineRaster?: boolean;
  /** Draw nested runs in one native label after a bitmap failure. */
  readonly plainInlineText?: boolean;
}

/** Renderer-owned native resources of a direct rounded paint input. */
export type CompactPaint =
  | { readonly kind: "border"; readonly color: string }
  | { readonly kind: "surface"; readonly color: string; readonly fill: string }
  | {
      readonly kind: "corners";
      readonly corners: readonly [string, string, string, string];
      readonly enabled: boolean;
      readonly ready: boolean;
      readonly observe: (corner: number, axis: "width" | "height", value: unknown) => void;
    };

/** Paint that follows its parent's rectangle instead of taking part in layout. */
export interface NativeDecorationLayout {
  readonly compactPaint?: CompactPaint;
  /** One noninteractive rounded surface painted by its own native Rectangle. */
  readonly roundedSurfaceRect?: true;
  /** Bound a fitted image decode to its layout box and the root viewport. */
  readonly limitImageDecode?: boolean;
  /** A background or surface fills the parent, an edge draws one side, and vector paint has fixed SVG coordinates. */
  readonly decoration?: "background" | "vector" | "surface" | "Top" | "Bottom" | "Left" | "Right";
  /** A fixed rectilinear SVG shape measured in its parent viewport. */
  readonly vectorRect?: LayoutRect;
  /** Width of a border side. */
  readonly thickness?: number;
  /** Uniform border inset of a rounded surface. */
  readonly border?: number;
  /** A wrapper whose children are laid out as children of its parent. */
  readonly paintWrapper?: boolean;
  /** Hidden until its corner masks have loaded. */
  readonly maskReadiness?: boolean;
  /** Shown before its mask has loaded, which has yet to repaint it. */
  readonly maskOverdue?: true;
  /** A generated composed-mask gate whose drawing children hold its visibility. */
  readonly layoutOnlyMaskGate?: true;
  /** Rounded clip drawn with one composed mask bitmap. */
  readonly composedMask?: boolean;
  /** Draw this element without its bitmap after both attempts fail. */
  readonly onRasterFailure?: () => void;
  /** A generated text address is ready to commit to its Poster. */
  readonly onRasterSource?: (uri: string) => void;
  /** Dimensions of the generated clipping bitmap submitted to a native MaskGroup. */
  readonly onMaskBitmap?: (width: number, height: number) => void;
  /** Packaged bitmap scaled to the bounds of the view. */
  readonly fillBitmapMask?: boolean;
  /** Rounded clip corner drawn with a per-corner mask, 0 to 3 clockwise from top left. */
  readonly corner?: number;
  /** Style supplying corner radii. */
  readonly radiusStyle?: LayoutStyle;
}

/** A node referenced from another node's fields, not placed itself. */
export interface NativeResourceLayout {
  readonly resource?: boolean;
  readonly insetBorder?: number;
  readonly gradient?: GradientSpec;
}

/** The `layout` prop of a SceneGraph host element, read by the native root. */
export type NativeLayout = NativeViewLayout &
  NativeTextLayout &
  NativeDecorationLayout &
  NativeResourceLayout;
