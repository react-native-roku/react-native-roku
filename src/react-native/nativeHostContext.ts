import { createContext, useContext, type ReactNode } from "react";
import type { LayoutRect } from "../layout/flexLayout";
import type { SceneHandle, SceneTreeElement } from "../renderer/SceneRoot";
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
 * Focus presentation of a Pressable: what the screen shows in the first native
 * update after a directional key, before React renders the move. Pass `label`
 * for the title that follows focus. The two colors are optional; leave them out
 * and they are read from the style function, which is the usual case. Pass both
 * only when the style function cannot be used to find them.
 */
export type TVFocusPresentation =
  | {
      readonly label?: TVFocusPresentationLabel;
      readonly focusedColor?: undefined;
      readonly restingColor?: undefined;
    }
  | {
      readonly label?: TVFocusPresentationLabel;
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
  readonly focusedColor?: string | number;
  readonly restingColor?: string | number;
  readonly focused?: FocusPaint;
  readonly resting?: FocusPaint;
  readonly label?: TVFocusPresentationLabel;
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
  readonly active: boolean;
  readonly viewport: { width: number; height: number };
  readonly input?: NativeInput;
  readonly svgAtlas?: SvgAtlas;
  readonly graphics?: NativeGraphics;
  readonly raster?: TextRasterProvider;
  readonly textEntry?: TextEntryPort;
  portal(element: ReactNode, key: string): ReactNode;
  placement(id: string): NativePlacement | undefined;
  whenCommitted(): Promise<void>;
  runSync(work: () => void): void;
  /** Write the native translation of scrolled layers for the offsets the next
   * render will use. False, with nothing written, when the committed state
   * cannot resolve them; React's commit then owns the write. */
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
  announceFocus(id: string): void;
  setNativeProps(id: string, props: Readonly<Record<string, unknown>>): void;
  /** Mechanical media commands; field observers remain the source of playback truth. */
  videoCommand(id: string, fields: Readonly<Record<string, string | number | boolean>>): void;
  audioCommand(id: string, fields: Readonly<Record<string, string | number | boolean>>): void;
}
export const NativeHostContext = createContext<NativeHostContextValue | null>(null);
export function useNativeHost(): NativeHostContextValue {
  const host = useContext(NativeHostContext);
  if (!host)
    throw new RokuHostError("C01_HOST", "RN primitives must render inside a Roku native root");
  return host;
}
