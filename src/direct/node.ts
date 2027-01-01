import type { LayoutRect, LayoutStyle } from "../layout/flexLayout";
import { inlineTextRuns, type InlineTextRun } from "../layout/inlineText";
import type { MeasuredLabel } from "../layout/nativeNodeFields";
import type { SceneElementProps, SceneHandle, SceneTreeElement } from "../renderer/sceneElements";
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
  ORDER = 8,
  INITIAL_FIELDS = 16;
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

export interface Element extends SceneTreeElement {
  readonly scene: DirectScene;
  props: SceneElementProps;
  collectionWakeups?: Set<() => void>;
  layoutOnly?: true;
  nativeTranslation?: readonly [number, number];
  readonly children: Child[];
  readonly handle: SceneHandle;
  parent?: Element;
  ref: SceneNodeRef | null;
  nativeParent?: Element;
  nativeIndex: number;
  flags: number;
  attached: boolean;
  coverEpoch: number;
  coveredAncestor?: Element;
  scrollLayers?: Set<Element>;
  scrollPath?: Element[];
  scrollByYoga?: boolean;
  covered: boolean;
  covering: boolean;
  heldFlags: number;
  heldBy?: Element;
  heldNodes?: Set<Element>;
  heldRemovals?: Set<Element>;
  lastVisibleRect?: LayoutRect;
  hidden: boolean;
  layout?: OwnedLayout;
  layoutOwner?: Element;
  rect?: LayoutRect;
  paintChildren?: Set<Element>;
  background?: Element;
  overrides?: OwnedOverrides;
  rawPreparedFields?: SceneFields;
  style: LayoutStyle;
  styleCapture: StyleCapture;
  radiusCapture: StyleCapture;
  measured?: MeasuredLabel;
  layoutTextWidth?: number;
  bitmap?: import("./slots").BitmapSlot;
  rasterRevision: number;
  inlineInk?: { revision: number; runs: InlineTextRun[]; text: string };
  compact?: import("./compactPaint").PaintResources;
  relativeMasks?: Set<Element>;
  maskPath?: Element[];
  maskShape?: readonly [number, number, number, number];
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
  baseTranslation?: readonly number[];
  logicalTextFields?: SceneFields;
  readonly applied: Record<string, SceneValue>;
  subscriptions?: Map<string, () => void>;
  pendingFields?: FieldChange[];
  opacityOnly?: number;
  pendingOrder?: Element[];
  orderLayout: boolean;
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
  labelView?: SceneTreeElement;
}

export function rasterContent(node: Element) {
  if (node.inlineInk?.revision === node.rasterRevision) return node.inlineInk;
  const runs = inlineTextRuns(node);
  return (node.inlineInk = {
    revision: node.rasterRevision,
    runs,
    text: runs.map((run) => run.text).join(""),
  });
}

// A list batch creates many elements at once. Construct the common state
// in one literal so downlevel builds avoid a property helper per field.
export function createSceneElement(
  scene: DirectScene,
  type: string,
  props: SceneElementProps,
): Element {
  const layout = props.layout;
  const mixed = type === "multiStyleLabel" || type === "inlineText";
  const richText = !scene.raw && mixed && !!scene.options.text.fontAsset;
  const nativeType =
    scene.raw || richText
      ? type === "inlineText"
        ? "group"
        : type
      : layout?.textRaster || mixed
        ? "label"
        : type;
  const node: Element = {
    kind: "element",
    scene,
    type,
    props,
    nativeType,
    richText,
    children: [],
    handle: {
      get nativeRef() {
        return node.ref;
      },
    },
    ref: null,
    nativeIndex: -1,
    flags: 0,
    attached: false,
    coverEpoch: -1,
    covered: false,
    covering: false,
    heldFlags: 0,
    hidden: false,
    style: emptyStyle,
    styleCapture: captureStyleOf(layout?.style),
    radiusCapture: layout?.radiusStyle ? captureStyleOf(layout.radiusStyle) : null,
    rasterRevision: 0,
    applied: Object.create(null),
    orderLayout: false,
    // Give frequently updated fields a stable position, regardless of the
    // order in which layout, attachment and visibility change.
    parent: undefined,
    nativeParent: undefined,
    layoutOwner: undefined,
    layout: undefined,
    rect: undefined,
    layoutOnly: undefined,
    baseTranslation: undefined,
    nativeTranslation: undefined,
    lastVisibleRect: undefined,
    placementID: undefined,
    coveredAncestor: undefined,
    heldBy: undefined,
    overrides: undefined,
    subscriptions: undefined,
    lastEvents: undefined,
    pendingFields: undefined,
    pendingOrder: undefined,
    paintChildren: undefined,
    compact: undefined,
    maskPaint: undefined,
    maskPath: undefined,
    maskShape: undefined,
    maskActivated: undefined,
    labelView: undefined,
    measured: undefined,
    layoutTextWidth: undefined,
    wantedFont: undefined,
    ownedFont: undefined,
    displayTextNodes: undefined,
    displayTextTransform: undefined,
    displayTextPath: undefined,
    displayTextDensity: undefined,
    bitmap: undefined,
  };
  nodeForHandle.set(node.handle, node);
  if (
    !scene.raw &&
    (layout?.layoutOnlyCell ||
      layout?.layoutOnlyMaskGate ||
      layout?.layoutOnlyPadding ||
      layout?.layoutOnlyRoundedClip)
  )
    node.layoutOnly = true;
  if (richText || type === "label" || (scene.raw && (mixed || layout?.textRaster)))
    node.labelView = node;
  else if (nativeType === "label")
    node.labelView = Object.assign(Object.create(node), { type: "label" });
  return node;
}
