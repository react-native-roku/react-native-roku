import type { LayoutRect, LayoutStyle } from "../layout/flexLayout";
import { inlineTextRuns, type InlineTextRun } from "../layout/inlineText";
import type { MeasuredLabel } from "../layout/nativeNodeFields";
import type { SceneElementProps, SceneHandle, SceneTreeElement } from "../renderer/SceneRoot";
import { captureStyleOf, type StyleCapture } from "../renderer/hostPropsEquality";
import type { SceneFields, SceneNodeRef, SceneValue } from "../scene/sceneGraph.types";
import type { LayoutNode } from "./layout";
import type { NativeOverrides } from "../react-native/root/nativeOverrides";
import type { NativeLayout } from "../react-native/nativeLayout";
import type { DirectScene } from "./scene";

import type { SharedFont } from "./fonts";
import type { Affine } from "../layout/affine";
import type { DisplayText } from "../react-native/root/displayText";

export const emptyStyle: LayoutStyle = Object.freeze({});
export const FIELDS = 1,
  STYLE = 2,
  TEXT = 4,
  ORDER = 8;
export interface OwnedOverrides {
  readonly id: string;
  readonly values: NativeOverrides;
  layout?: NativeLayout;
}
export type OwnedLayout = LayoutNode & { element?: Element };
export type Child = Element | TextChild;
export interface TextChild {
  kind: "text";
  text: string;
  hidden: boolean;
  parent?: Element;
}
export interface FieldChange {
  key: string;
  reference?: Element;
  fittedLabel?: { fallback: SharedFont; fallbackText: string; text: FieldChange };
  value: SceneValue;
  nativeTranslation?: readonly [number, number];
  remove: boolean;
}

export const nodeForHandle = new WeakMap<SceneHandle, Element>();

// Allocate these fields only on the elements that need them.
export interface Element {
  collectionWakeups?: Set<() => void>;
  layoutOnly?: true;
  nativeTranslation?: readonly [number, number];
}

export class Element implements SceneTreeElement {
  readonly kind = "element";
  readonly children: Child[] = [];
  readonly handle: SceneHandle;
  parent?: Element;
  ref: SceneNodeRef | null = null;
  nativeParent?: Element;
  nativeIndex = -1;
  flags = 0;
  attached = false;
  coverEpoch = -1;
  coveredAncestor?: Element;
  scrollLayers?: Set<Element>;
  scrollPath?: Element[];
  scrollByYoga?: boolean;
  covered = false;
  covering = false;
  heldFlags = 0;
  heldBy?: Element;
  heldNodes?: Set<Element>;
  heldRemovals?: Set<Element>;
  lastVisibleRect?: LayoutRect;
  hidden = false;
  layout?: OwnedLayout;
  layoutOwner?: Element;
  rect?: LayoutRect;
  paintChildren?: Set<Element>;
  background?: Element;
  overrides?: OwnedOverrides;
  rawPreparedFields?: SceneFields;
  style: LayoutStyle = emptyStyle;
  styleCapture: StyleCapture;
  radiusCapture: StyleCapture = null;
  measured?: MeasuredLabel;
  layoutTextWidth?: number;
  bitmap?: import("./slots").BitmapSlot;
  rasterRevision = 0;
  private inlineInk?: { revision: number; runs: InlineTextRun[]; text: string };
  rasterContent() {
    if (this.inlineInk?.revision === this.rasterRevision) return this.inlineInk;
    const runs = inlineTextRuns(this);
    return (this.inlineInk = {
      revision: this.rasterRevision,
      runs,
      text: runs.map((run) => run.text).join(""),
    });
  }
  compact?: import("./compactPaint").PaintResources;
  relativeMasks?: Set<Element>;
  maskPath?: Element[];
  maskShape?: readonly number[];
  maskActivated?: boolean;
  maskPaint?: import("./maskRepaint").MaskPaintState;
  fallbackStyle?: LayoutStyle;
  systemFit?: import("./slots").SystemFit;
  wantedFont?: SharedFont;
  ownedFont?: SharedFont;
  placementID?: string;
  modalBlocked?: boolean;
  earlyBase?: Record<string, SceneValue>;
  earlyFields?: Set<string>;
  uncertainFields?: Set<string>;
  baseTranslation?: SceneValue;
  logicalTextFields?: SceneFields;
  readonly applied: Record<string, SceneValue> = Object.create(null);
  subscriptions?: Map<string, () => void>;
  pendingFields?: FieldChange[];
  pendingOrder?: Element[];
  orderLayout = false;
  lastEvents?: SceneElementProps["events"];
  readonly richText: boolean;
  lines?: import("./inlineLines").InlineLines;
  displayTextNodes?: Set<Element>;
  scaledLabelClips?: Set<Element>;
  hasScaledLabelClip?: boolean;
  displayTextPath?: Element[];
  displayTextTransform?: Affine;
  displayTextDensity?: number;
  displayTextMetrics?: DisplayText;
  readonly nativeType: string;
  readonly labelView?: SceneTreeElement;

  constructor(
    readonly scene: DirectScene,
    readonly type: string,
    public props: SceneElementProps,
  ) {
    const node = this;
    this.handle = {
      get nativeRef() {
        return node.ref;
      },
    };
    nodeForHandle.set(this.handle, this);
    this.styleCapture = captureStyleOf(props.layout?.style);
    if (props.layout?.radiusStyle) this.radiusCapture = captureStyleOf(props.layout.radiusStyle);
    if (
      !scene.raw &&
      (props.layout?.layoutOnlyCell ||
        props.layout?.layoutOnlyMaskGate ||
        props.layout?.layoutOnlyPadding ||
        props.layout?.layoutOnlyRoundedClip)
    )
      this.layoutOnly = true;
    if (scene.raw) {
      this.richText = false;
      this.nativeType = type === "inlineText" ? "group" : type;
      if (
        type === "label" ||
        type === "multiStyleLabel" ||
        type === "inlineText" ||
        props.layout?.textRaster
      )
        this.labelView = this;
      return;
    }
    const mixed = type === "multiStyleLabel" || type === "inlineText";
    this.richText = mixed && !!scene.options.text.fontAsset;
    this.nativeType = this.richText
      ? type === "inlineText"
        ? "group"
        : "multiStyleLabel"
      : props.layout?.textRaster || mixed
        ? "label"
        : type;
    if (this.richText) this.labelView = this;
    else if (this.nativeType === "label") {
      if (type === "label") this.labelView = this;
      else this.labelView = Object.assign(Object.create(this), { type: "label" });
    }
  }
}
