import { createContext, useContext, type ReactNode } from "react";
import type { LayoutRect } from "../layout/flexLayout";
import type { SceneHandle, SceneTreeElement } from "../renderer/sceneElements";
import { RokuHostError } from "../scene/sceneGraph.types";
import type { NativeFocusRequestOrigin, NativeInput } from "./NativeInput";
import type { SvgAtlas } from "../vector/svg.types";
import type { NativeGraphics } from "../graphics/surfaces";
import type { Affine } from "../layout/affine";
import type { TextRasterProvider } from "../graphics/textRaster.types";
import type { TextEntryPort } from "../services/DeviceServices";
import type { NativeViewHandle } from "./nativeViewHandle";
import type { NativeFocusBinding } from "./focusEvents";
import type { AccessibilitySemantics } from "./accessibility";
import type { ScrollLayerOffset } from "./root/scrollPresentation";

/** The title a focus move shows early: the text of the `Text` with this
 * `nativeID` while the Pressable that owns the presentation has focus. */
export interface TVFocusPresentationLabel {
  readonly nativeID: string;
  readonly text: string;
}

/**
 * What an application's scroll plan is told about a focus target. All extents
 * are along the scroll axis, in points; `start` and `size` are the target's
 * layout extent measured from the origin of the scroll content container (its
 * top left corner), unaffected by the target's focus scale. `offset` is the
 * committed scroll offset. Experimental.
 */
export interface TVFocusScrollTarget {
  readonly horizontal: boolean;
  readonly start: number;
  readonly size: number;
  readonly viewport: number;
  readonly content: number;
  readonly offset: number;
}

/**
 * A View that is always mounted and laid out whose presence follows a
 * Pressable's focus: a focus ring, a glow, a marker. The application authors
 * both values, as it does every other color and size, and renders the same ones
 * from the Pressable's `focused` state; the renderer, or the render-thread
 * router, only writes them earlier than React's commit does, in the same
 * transaction as the focus move. Give at least one of `opacity` and `visible`.
 * Experimental.
 */
export interface TVFocusPresence {
  /** The `nativeID` of the View. It stays mounted while the Pressable does. */
  readonly nativeID: string;
  /** The View's opacity while the Pressable has focus and while it does not. It
   * must equal the opacity the View renders in each state. */
  readonly opacity?: { readonly focused: number; readonly resting: number };
  /** The View's visibility in each state. */
  readonly visible?: { readonly focused: boolean; readonly resting: boolean };
}

/**
 * Focus presentation of a Pressable: what the screen shows in the first native
 * update after a directional key, before React renders the move. Pass `label`
 * for the title that follows focus. The two colors are optional; leave them out
 * and they are read from the style function, which is the usual case. Pass both
 * only when the style function cannot be used to find them.
 */
export type TVFocusPresentation =
  | {
      readonly label?: TVFocusPresentationLabel;
      /** Experimental. Views whose presence follows this Pressable's focus. */
      readonly presence?: TVFocusPresence | readonly TVFocusPresence[];
      readonly focusedColor?: undefined;
      readonly restingColor?: undefined;
    }
  | {
      readonly label?: TVFocusPresentationLabel;
      readonly presence?: TVFocusPresence | readonly TVFocusPresence[];
      /** Background color while the Pressable has focus. */
      readonly focusedColor: string | number;
      /** Background color while it does not. */
      readonly restingColor: string | number;
    };

/** One `scale`, `scaleX` or `scaleY` entry of a transform array. */
export type ScaleStep = Readonly<{ scale: number } | { scaleX: number } | { scaleY: number }>;

/** The opacity and scale of a card in one focus state, as its style renders
 * them. A key is present only when the card's two states differ in it. */
export interface FocusPaint {
  readonly opacity?: number;
  readonly transform?: readonly ScaleStep[];
  /** The style's `transformOrigin`, which both states share. */
  readonly transformOrigin?: unknown;
}

/**
 * What a focus move draws early for one card, resolved from an explicit
 * presentation or from its style function. The colors come as a pair or not at
 * all; `focused` and `resting` carry the opacity and scale that differ.
 */
export interface FocusPresentation {
  readonly border?: { readonly focused: string; readonly resting: string };
  readonly focusedColor?: string | number;
  readonly restingColor?: string | number;
  readonly focused?: FocusPaint;
  readonly resting?: FocusPaint;
  readonly label?: TVFocusPresentationLabel;
  readonly presence?: TVFocusPresence | readonly TVFocusPresence[];
}

export interface NativePlacement {
  readonly parentID?: string;
  readonly view?: NativeViewHandle;
  readonly focusEvents?: NativeFocusBinding;
  readonly nativeTag?: number;
  readonly focusTargets?: Readonly<
    Partial<Record<"up" | "right" | "down" | "left", number | null>>
  >;
  readonly local: LayoutRect;
  readonly world?: Affine;
  readonly global: LayoutRect;
  /** Committed visibility includes hidden/display:none ancestors. */
  readonly visible?: boolean;
  /** A composed clip has not exposed the native control yet. */
  readonly maskPending?: boolean;
  /** Explicit native focus eligibility, independent of touch/accessibility exposure. */
  readonly focusable?: boolean;
  /** Modal isolation fences remote focus/input independently of touch hit testing. */
  readonly modalBlocked?: boolean;
  /** A containing Modal can close the active accessibility scope without taking focus. */
  readonly containsActiveModalScope?: boolean;
  readonly accessibilityHidden?: boolean;
  readonly accessibilityLabel?: string;
  readonly accessibility?: AccessibilitySemantics;
  readonly pointerEvents?: string;
  readonly handle: SceneHandle;
  readonly node?: SceneTreeElement;
}

export interface NativeHostContextValue {
  readonly viewInput?: import("./viewInputEvents").NativeViewInput;
  readonly active: boolean;
  /** Start rotating a placed spinner view when the port can animate it. */
  startSpinner?(view: NativeViewHandle, durationSeconds: number): (() => void) | undefined;
  readonly viewport: { width: number; height: number };
  readonly uiResolution?: import("../scene/uiResolution").UiResolution;
  readonly input?: NativeInput;
  readonly svgAtlas?: SvgAtlas;
  readonly graphics?: NativeGraphics;
  readonly raster?: TextRasterProvider;
  readonly textFonts?: import("../layout/textLayout").TextMetricProvider;
  readonly textEntry?: TextEntryPort;
  portal(element: ReactNode, key: string): ReactNode;
  placement(id: string): NativePlacement | undefined;
  placementId?(tag: number): string | undefined;
  whenCommitted(): Promise<void>;
  /** Register one background collection wakeup when its covered screen returns. @internal */
  whenCollectionUncovered?(id: string, wake: () => void): (() => void) | undefined;
  runSync(work: () => void): void;
  /** Write the native translation of scrolled layers for the offsets the next
   * render will use. False, with nothing written, when the committed state
   * cannot resolve them; React's commit then owns the write. */
  /** True when a remote move can translate a scroller ahead of JavaScript. */
  readonly hasNativeFocusRouter?: boolean;
  presentScroll(layers: readonly ScrollLayerOffset[]): boolean;
  cancelInput(): void;
  requestFocus(
    id: string,
    view?: NativeViewHandle,
    isCurrent?: () => boolean,
    origin?: NativeFocusRequestOrigin,
  ): void;
  dispatchFocus(id: string, focused: boolean): void;
  /** Directional-navigation rules of a TVFocusGuideView; returns its removal. */
  registerFocusGuide?(id: string, guide: import("./root/focusRequests").FocusGuide): () => void;
  /** A guide's destinations changed outside a commit: prepared moves are stale. */
  focusTopologyChanged?(): void;
  /** The layout rectangle of `id` in the content of the scroll layer `layerId`,
   * for a scroll plan; undefined when the committed layout cannot say. */
  focusScrollExtent?(
    id: string,
    layerId: string,
  ): { x: number; y: number; width: number; height: number } | undefined;
  /** Reassert a scroll layer and its nested mask offsets after a native reveal. */
  restoreScroll?(id: string): void;
  /** The next scroll write must replace the native reveal even if its value looks unchanged. */
  forgetScroll?(id: string): void;
  announceFocus(id: string): void;
  setNativeProps(
    id: string,
    props: Readonly<Record<string, unknown>>,
    view?: NativeViewHandle,
  ): void;
  /** Mechanical media commands; field observers remain the source of playback truth. */
  videoCommand(id: string, fields: Readonly<Record<string, string | number | boolean>>): void;
  soundEffectCommand(id: string, field: { control: "play" | "stop" } | { volume: number }): void;
  audioCommand(id: string, fields: Readonly<Record<string, string | number | boolean>>): void;
}
export const NativeHostContext = createContext<NativeHostContextValue | null>(null);
export function useNativeHost(): NativeHostContextValue {
  const host = useContext(NativeHostContext);
  if (!host)
    throw new RokuHostError("C01_HOST", "RN primitives must render inside a Roku native root");
  return host;
}
