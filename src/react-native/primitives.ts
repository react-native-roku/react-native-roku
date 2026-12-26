import { warnOnce } from "./devWarning";
import { warnIgnoredProps } from "./ignoredProps";
import {
  createContext,
  createElement,
  Fragment,
  forwardRef,
  useContext,
  useId,
  useImperativeHandle,
  useInsertionEffect,
  useMemo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type ForwardedRef,
  type ForwardRefExoticComponent,
  type ReactNode,
  type ReactElement,
  type RefAttributes,
  type SetStateAction,
  Children,
  isValidElement,
} from "react";
import { jsx, jsxs } from "react/jsx-runtime";
import {
  authoredStyles,
  generatedSceneFields,
  plainBackgroundLayout,
  type SceneElementProps,
} from "../renderer/sceneElements";
import type { LayoutStyle } from "../layout/flexLayout";
import { hasOnlyBuiltinObjectPrototypeFields, sameCapturedValue } from "../layout/layoutReuse";
import { degraded } from "../host/degrade";
import { warnRasterFallback } from "../graphics/acquireRaster";
import { useRasterLoadStatus } from "../graphics/useRasterLoadStatus";
import { imageProbeTimeoutMs } from "./imageProbe";
import { sceneAffine } from "../layout/affine";
import { styleTransformFields } from "../layout/transform";
import {
  usableEllipsizeMode,
  usableFontFace,
  usableNumberOfLines,
  usableTextDimensions,
} from "../layout/textLayout";
import { RokuHostError, type SceneFields } from "../scene/sceneGraph.types";
import { MiteredBorder, needsMiteredBorder, RoundedBorder } from "../graphics/RoundedBorder";
import {
  useNativeHost,
  type TVFocusPresentation,
  type NativeHostContextValue,
} from "./nativeHostContext";
import {
  createNativeViewHandle,
  bindNativeViewHandle,
  findNodeHandle,
  type NativeViewHandle,
} from "./nativeViewHandle";
import { flattenStyle, rokuColor, type NativeStyle } from "./styleSheet";
import {
  borderWidth,
  hasRoundedCorners,
  hasLogicalCorners,
  normalizeBorders,
  paintsNothing,
  roundedBorder,
  type NativeGraphics,
} from "../graphics/surfaces";
import { scalarPressableKeyOrder, usesScalarPressableStyle } from "./compilerPressable";
import type { NativeFocusBinding, NativeFocusHandlers } from "./focusEvents";
import type { NativeInput } from "./NativeInput";
import type { ImageProps } from "./image";
import {
  layoutOnlyCollectionCell,
  nativeImage,
  type FocusScrollSource,
  type NativeViewLayout,
} from "./nativeLayout";
import { normalizeAccessibility, type AccessibilityProps } from "./accessibility";
import {
  registerAutomaticPresentation,
  type AutomaticPresentationSource,
} from "./automaticFocusPresentation";

// SceneGraph host names are strings outside React's DOM JSX namespace.
type CreateSceneElement = (
  type: string,
  props: SceneElementProps & { children?: ReactNode },
  key?: string,
) => ReturnType<typeof jsx>;
const sceneElement = jsx as CreateSceneElement;
const sceneElementWithChildren = jsxs as CreateSceneElement;
declare const __DEV__: boolean;
declare const __RNR_NATIVE_TEXT__: boolean;
declare const __RNR_EXACT_TEXT_FACES__: false | readonly string[];
const reuseBackgroundElements = typeof __DEV__ !== "undefined" && !__DEV__;
const backgroundElements = new Map<string | number, ReactElement>();
const defaultAccessibility = normalizeAccessibility({});
const borderEdges = [
  ["Top", "borderTopWidth", "borderTopColor"],
  ["Bottom", "borderBottomWidth", "borderBottomColor"],
  ["Left", "borderLeftWidth", "borderLeftColor"],
  ["Right", "borderRightWidth", "borderRightColor"],
] as const;

function plainBackground(color: unknown) {
  // Development React elements retain their rendering owner.
  const cacheable =
    reuseBackgroundElements && (typeof color === "string" || typeof color === "number");
  const previous = cacheable ? backgroundElements.get(color) : undefined;
  if (previous) return previous;
  const element = createElement("rectangle", {
    key: "background",
    fields: plainBackgroundFields(color),
    layout: plainBackgroundLayout,
  } satisfies SceneElementProps & { key: string });
  if (cacheable && backgroundElements.size < 64) backgroundElements.set(color, element);
  return element;
}

const backgroundFieldsByColor = new Map<string | number, Readonly<{ color: string }>>();

function plainBackgroundFields(color: unknown) {
  const cacheable = typeof color === "string" || typeof color === "number";
  const previous = cacheable ? backgroundFieldsByColor.get(color) : undefined;
  if (previous) return previous;
  const fields = generatedSceneFields({ color: rokuColor(color) });
  if (cacheable && backgroundFieldsByColor.size < 64) backgroundFieldsByColor.set(color, fields);
  return fields;
}

const borderFieldsByColor = new Map<string, Readonly<{ color: string }>>();

// Generated scalar fields let a border color change reuse the committed
// native walk instead of planning every field again.
function borderFields(color: string) {
  const previous = borderFieldsByColor.get(color);
  if (previous) return previous;
  const fields = generatedSceneFields({ color });
  if (borderFieldsByColor.size < 64) borderFieldsByColor.set(color, fields);
  return fields;
}

export interface NativeElementProps extends NativeFocusHandlers, AccessibilityProps {
  readonly children?: ReactNode;
  readonly style?: NativeStyle;
  readonly className?: string;
  readonly onLayout?: (event: unknown) => void;
  readonly nativeID?: string;
  readonly testID?: string;
  readonly focusable?: boolean;
  readonly accessible?: boolean;
  readonly accessibilityLabel?: string;
  readonly accessibilityRole?: string;
  readonly pointerEvents?: string;
  readonly importantForAccessibility?: string;
  readonly accessibilityElementsHidden?: boolean;
  readonly "aria-hidden"?: boolean;
  readonly nextFocusUp?: number | null;
  readonly nextFocusRight?: number | null;
  readonly nextFocusDown?: number | null;
  readonly nextFocusLeft?: number | null;
}
export interface NativeTextProps extends NativeElementProps {
  readonly numberOfLines?: number;
  readonly allowFontScaling?: boolean;
  readonly ellipsizeMode?: "tail" | "head" | "middle" | "clip";
  /** Pressable text: a top-level Text with onPress or onLongPress becomes a
   * focus target and activates on Select, like Pressable. */
  readonly disabled?: boolean;
  readonly delayLongPress?: number;
  readonly onPress?: (event: PressableEvent) => void;
  readonly onPressIn?: (event: PressableEvent) => void;
  readonly onPressOut?: (event: PressableEvent) => void;
  readonly onLongPress?: (event: PressableEvent) => void;
}

export function resolveTextInputAlignment(
  alignment: "left" | "right" | "center" | "start" | "end",
  authoredStyle: NativeStyle,
): "left" | "right" | "center" | undefined {
  switch (alignment) {
    case "left":
    case "right":
    case "center":
      return alignment;
    case "start":
    case "end": {
      const style = flattenStyle(authoredStyle);
      const rightToLeft = (style?.writingDirection ?? style?.direction) === "rtl";
      return rightToLeft === (alignment === "start") ? "right" : "left";
    }
  }
}

export function useElement(props: NativeElementProps, ref: ForwardedRef<NativeViewHandle>) {
  return useNativeElement(useNativeHost(), props, ref, props.style);
}

function labelAlignment(style: LayoutStyle): LayoutStyle {
  const align = style.textAlign;
  if (align === "left" || align === "center" || align === "right") return style;
  if (align === "start" || align === "end")
    return { ...style, textAlign: resolveTextInputAlignment(align, style) };
  if (align !== "auto")
    degraded(
      "C04_TEXT_ALIGN",
      "Roku cannot draw this textAlign. Using left alignment. Choose left, center or right.",
    );
  return { ...style, textAlign: "left" };
}

function createNativeIdentity(host: NativeHostContextValue, id: string) {
  const handle = createNativeViewHandle(id, host);
  return {
    id,
    handle,
    fields: generatedSceneFields({ id }),
    bind: () => bindNativeViewHandle(handle),
    read: () => handle,
  };
}

function useNativeIdentity(
  host: NativeHostContextValue,
  nativeID: string | undefined,
  ref: ForwardedRef<NativeViewHandle>,
) {
  const reactId = useId();
  const id = nativeID ?? reactId;
  const identity = useMemo(() => createNativeIdentity(host, id), [host, id]);
  useLayoutEffect(identity.bind, [identity]);
  useImperativeHandle(ref, identity.read, [identity]);
  return identity;
}

function shadowLength(value: unknown, signed: boolean) {
  const length = typeof value === "string" ? Number(value) : value;
  if (length == null) return length;
  if (typeof length === "number" && Number.isFinite(length) && (signed || length >= 0))
    return length;
  degraded(
    "C04_TEXT_SHADOW",
    "Using zero for invalid text shadow dimensions. Use finite offsets and a nonnegative radius.",
    "text-shadow-dimensions",
  );
  return 0;
}

function textShadowStyle(style: LayoutStyle): LayoutStyle {
  const radius = shadowLength(style.textShadowRadius, false);
  const offset = style.textShadowOffset as { width?: unknown; height?: unknown } | undefined;
  const width = shadowLength(offset?.width, true);
  const height = shadowLength(offset?.height, true);
  let result = style;
  if (radius !== style.textShadowRadius) result = { ...style, textShadowRadius: radius };
  if (width !== offset?.width || height !== offset?.height)
    result = { ...result, textShadowOffset: { width, height } };
  return result;
}

function primitiveStyle(
  props: Pick<NativeElementProps, "className">,
  nativeStyle: NativeStyle,
): LayoutStyle {
  if (props.className)
    degraded(
      "C05_NATIVEWIND",
      "Ignoring className without style interop. Check your styling plugin or use the style prop. See docs/library-support.md.",
    );
  const flattened = flattenStyle(nativeStyle);
  let style =
    flattened &&
    (hasBorder(flattened) || flattened.borderRadius != null || hasLogicalCorners(flattened))
      ? normalizeBorders(flattened)
      : flattened;
  if (style) style = usableFontFace(style);
  if (style && (style.fontSize != null || style.lineHeight != null || style.letterSpacing != null))
    style = usableTextDimensions(style);
  if (style?.textAlign != null) style = labelAlignment(style);
  if (style && (style.textShadowRadius != null || style.textShadowOffset != null))
    style = textShadowStyle(style);
  if (style?.borderStyle != null && style.borderStyle !== "solid") {
    for (const [, widthField, colorField] of borderEdges) {
      const width = style[widthField] ?? style.borderWidth;
      if (typeof width !== "number" || width <= 0) continue;
      if (rokuColor(style[colorField] ?? style.borderColor ?? "black").endsWith("00")) continue;
      degraded(
        "C03_BORDER",
        "Roku only draws solid borders. Use an image for a dashed or dotted border.",
        "C03_BORDER:style",
      );
      break;
    }
  }
  RNR_DIRECT: if (
    style &&
    (typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ === "undefined" || __RNR_EXPERIMENT_DIRECT_COMMIT__)
  )
    authoredStyles.add(style);
  return style ?? {};
}

function nativeLayout(
  { id, handle }: ReturnType<typeof useNativeIdentity>,
  nativeTag: number | null,
  props: Omit<NativeElementProps, "style" | "children">,
  style: LayoutStyle,
  disabled: boolean | undefined,
  plainText?: boolean,
  stableFocus?: NativeFocusBinding,
): NativeViewLayout {
  // Style values are untyped; a pointerEvents style is read as authored.
  const stylePointerEvents = style.pointerEvents as string | undefined;
  if (plainText)
    return {
      id,
      nativeTag,
      view: handle,
      style,
      accessibility: defaultAccessibility,
      importantForAccessibility: "auto",
      accessibilityElementsHidden: false,
      pointerEvents: stylePointerEvents ?? "auto",
    };
  return {
    id,
    nativeTag,
    view: handle,
    focusEvents:
      stableFocus ??
      (props.onFocus || props.onFocusCapture || props.onBlur || props.onBlurCapture
        ? {
            onFocus: props.onFocus,
            onFocusCapture: props.onFocusCapture,
            onBlur: props.onBlur,
            onBlurCapture: props.onBlurCapture,
          }
        : undefined),
    style,
    onLayout: props.onLayout,
    focusable: props.focusable,
    accessibilityLabel: props.accessibilityLabel,
    accessibility: normalizeAccessibility(props, disabled),
    importantForAccessibility: props.importantForAccessibility ?? "auto",
    accessibilityElementsHidden: props["aria-hidden"] ?? props.accessibilityElementsHidden ?? false,
    accessible: props.accessible,
    pointerEvents: props.pointerEvents ?? stylePointerEvents ?? "auto",
    testID: props.testID,
    focusTargets:
      props.nextFocusUp !== undefined ||
      props.nextFocusRight !== undefined ||
      props.nextFocusDown !== undefined ||
      props.nextFocusLeft !== undefined
        ? {
            up: props.nextFocusUp,
            right: props.nextFocusRight,
            down: props.nextFocusDown,
            left: props.nextFocusLeft,
          }
        : undefined,
  };
}

function useNativeElement(
  host: NativeHostContextValue,
  props: Omit<NativeElementProps, "style" | "children">,
  ref: ForwardedRef<NativeViewHandle>,
  nativeStyle: NativeStyle,
  disabled?: boolean,
  plainText = false,
) {
  const identity = useNativeIdentity(host, props.nativeID, ref);
  const style = primitiveStyle(props, nativeStyle);
  const nativeTag = findNodeHandle(identity.handle);
  return {
    id: identity.id,
    nativeTag,
    style,
    layout: nativeLayout(identity, nativeTag, props, style, disabled, plainText),
    fields: identity.fields,
  };
}

// Paint resources depend on corner geometry, independently of the owning
// View's layout, opacity and focus transform.
function roundedPaintStyle(style: LayoutStyle): LayoutStyle {
  if (
    style.borderTopLeftRadius == null &&
    style.borderTopRightRadius == null &&
    style.borderBottomLeftRadius == null &&
    style.borderBottomRightRadius == null
  )
    return { borderRadius: style.borderRadius };
  return {
    borderRadius: style.borderRadius,
    borderTopLeftRadius: style.borderTopLeftRadius,
    borderTopRightRadius: style.borderTopRightRadius,
    borderBottomRightRadius: style.borderBottomRightRadius,
    borderBottomLeftRadius: style.borderBottomLeftRadius,
  };
}

declare const __RNR_EXPERIMENT_DIRECT_COMMIT__: boolean;

const hasBorder = (style: LayoutStyle) =>
  style.borderWidth != null ||
  style.borderStartWidth != null ||
  style.borderEndWidth != null ||
  style.borderTopWidth != null ||
  style.borderBottomWidth != null ||
  style.borderLeftWidth != null ||
  style.borderRightWidth != null;

/** Keeps a rounded surface that paints nothing mounted, but out of the frame. */
function roundedSurfaceFields(color: string, border: number, borderColor: string): SceneFields {
  return paintsNothing(color, border, borderColor) ? { color, visible: false } : { color };
}

export function background(style: LayoutStyle, graphics?: NativeGraphics): ReactNode[] {
  const result: ReactNode[] = [];
  const rounded = hasRoundedCorners(style);
  if (rounded && !graphics?.effects)
    degraded(
      "C03_ROUNDED_SURFACE",
      "Rounded corners need the OS 16 OpenGL Effect capability, which this device lacks; the surface is drawn with square corners.",
    );
  if (rounded && graphics?.effects) {
    const { width, asymmetric } = roundedBorder(style);
    // A transparent side of the bitmap cannot erase a uniform stroke below it.
    const border = asymmetric ? 0 : width;
    RNR_DIRECT: if (
      typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" &&
      __RNR_EXPERIMENT_DIRECT_COMMIT__
    ) {
      const borderColor = style.borderColor == null ? "0x000000FF" : rokuColor(style.borderColor);
      return [
        createElement("rectangle", {
          key: "direct-rounded-surface",
          fields: roundedSurfaceFields(
            style.backgroundColor == null ? "0x00000000" : rokuColor(style.backgroundColor),
            border,
            borderColor,
          ),
          layout: {
            decoration: "surface",
            border,
            radiusStyle: roundedPaintStyle(style),
            compactPaint: {
              kind: "border",
              color: borderColor,
            },
          },
        } satisfies SceneElementProps & { key: string }),
        ...(asymmetric ? [createElement(RoundedBorder, { key: "asymmetric-border", style })] : []),
      ];
    }
    return [
      createElement(
        "rectangle",
        {
          key: "rounded-surface",
          fields: roundedSurfaceFields(
            rokuColor(style.backgroundColor ?? "transparent"),
            border,
            rokuColor(style.borderColor ?? "black"),
          ),
          layout: { decoration: "surface", border },
        },
        createElement("effect", {
          fields: {
            borderWidth: border,
            borderColor: rokuColor(style.borderColor ?? "black"),
          },
          layout: { resource: true, radiusStyle: style, insetBorder: border },
        }),
      ),
      ...(asymmetric ? [createElement(RoundedBorder, { key: "asymmetric-border", style })] : []),
    ];
  }
  if (style.backgroundColor != null) result.push(plainBackground(style.backgroundColor));
  // Adjacent sides of different colours meet along the corner's diagonal (the
  // CSS triangle among them), which separate edge rectangles cannot draw.
  if (needsMiteredBorder(style)) {
    result.push(createElement(MiteredBorder, { key: "mitered-border", style }));
    return result;
  }
  for (const [edge, widthField, colorField] of borderEdges) {
    const border = borderWidth(style[widthField] ?? style.borderWidth ?? 0);
    if (border > 0) {
      result.push(
        createElement("rectangle", {
          key: `border-${edge}`,
          fields: borderFields(rokuColor(style[colorField] ?? style.borderColor ?? "black")),
          layout: { decoration: edge, thickness: border },
        } satisfies SceneElementProps & { key: string }),
      );
    }
  }
  return result;
}

// Keep the native group for Views with observable identity or styling.
export type ViewProps = NativeElementProps &
  NativeRemotePressHandlers & { readonly collapsable?: boolean };
export const ScrollViewLayer = forwardRef<
  NativeViewHandle,
  ViewProps & {
    readonly scrollTranslation?: readonly [number, number];
    readonly focusScroll?: FocusScrollSource;
  }
>((props, ref) => {
  const element = useElement(props, ref),
    host = useNativeHost();
  if (typeof __DEV__ !== "undefined" && __DEV__) warnIgnoredProps("View", props, element.style);
  const { input } = host;
  const { nativeTag } = element;
  const observePress = input && nativeTag != null && (props.onPressIn || props.onPressOut);
  const overflow = element.style.overflow;
  const clips = overflow === "hidden" || overflow === "scroll";
  RNR_DIRECT: if (
    typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" &&
    __RNR_EXPERIMENT_DIRECT_COMMIT__ &&
    layoutOnlyCollectionCell in element.style
  )
    return createElement(
      "group",
      { fields: element.fields, layout: { ...element.layout, layoutOnlyCell: true } },
      props.children,
    );
  let layoutOnlyRoundedClip = false;
  RNR_DIRECT: if (
    typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" &&
    __RNR_EXPERIMENT_DIRECT_COMMIT__ &&
    ref == null &&
    props.collapsable !== false &&
    (overflow === "hidden" || typeof element.style.padding === "number") &&
    Object.hasOwn(props, "style") &&
    Object.hasOwn(props, "children") &&
    Object.keys(props).length === (Object.hasOwn(props, "collapsable") ? 3 : 2)
  ) {
    const style = element.style;
    if (
      typeof style.padding === "number" &&
      Number.isFinite(style.padding) &&
      style.padding >= 0 &&
      Object.keys(style).length === 1 &&
      isValidElement(props.children) &&
      props.children.type === Text
    )
      return createElement(
        "group",
        { fields: element.fields, layout: { ...element.layout, layoutOnlyPadding: true } },
        props.children,
      );
    if (
      overflow === "hidden" &&
      host.graphics?.effects &&
      host.graphics.composedMasks &&
      !style.transform &&
      (style.opacity == null || style.opacity === 1) &&
      hasRoundedCorners(style)
    ) {
      const { width, asymmetric } = roundedBorder(style);
      layoutOnlyRoundedClip = width === 0 && !asymmetric;
    }
  }
  RNR_DIRECT: if (
    typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" &&
    __RNR_EXPERIMENT_DIRECT_COMMIT__ &&
    !observePress &&
    props.children == null &&
    !props.scrollTranslation &&
    !props.focusScroll &&
    !clips &&
    host.graphics?.effects &&
    hasRoundedCorners(element.style)
  ) {
    const style = element.style;
    const { width: border, asymmetric } = roundedBorder(style);
    if (!asymmetric) {
      const fill = style.backgroundColor == null ? "0x00000000" : rokuColor(style.backgroundColor);
      const rectangle =
        ref == null &&
        props.collapsable !== false &&
        !props.onLayout &&
        !props.focusable &&
        props.accessible !== true &&
        element.layout.pointerEvents === "none" &&
        !style.transform;
      const borderColor = style.borderColor == null ? "0x000000FF" : rokuColor(style.borderColor);
      return createElement(rectangle ? "rectangle" : "group", {
        fields: rectangle
          ? { ...element.fields, ...roundedSurfaceFields(fill, border, borderColor) }
          : element.fields,
        layout: {
          ...element.layout,
          border,
          ...(rectangle && { roundedSurfaceRect: true }),
          compactPaint: {
            kind: "surface",
            color: borderColor,
            fill,
          },
        },
      } satisfies SceneElementProps);
    }
  }
  const nativeProps: SceneElementProps & { backgroundFields?: SceneFields } = {
    fields: element.fields,
    layout:
      props.scrollTranslation || props.focusScroll || layoutOnlyRoundedClip
        ? {
            ...element.layout,
            ...(layoutOnlyRoundedClip ? ({ layoutOnlyRoundedClip: true } as const) : {}),
            ...(props.scrollTranslation ? { scrollTranslation: props.scrollTranslation } : {}),
            ...(props.focusScroll ? { focusScroll: props.focusScroll } : {}),
          }
        : element.layout,
  };
  const style = element.style;
  let omitTransparentPaint = false;
  RNR_DIRECT: if (
    typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" &&
    __RNR_EXPERIMENT_DIRECT_COMMIT__ &&
    layoutOnlyRoundedClip &&
    style.backgroundColor == null &&
    typeof style.borderRadius === "number" &&
    style.borderRadius > 0 &&
    typeof style.width === "number" &&
    typeof style.height === "number" &&
    Number.isFinite(style.width) &&
    Number.isFinite(style.height) &&
    style.width > 0 &&
    style.height > 0 &&
    Object.hasOwn(style, "width") &&
    Object.hasOwn(style, "height") &&
    Object.hasOwn(style, "overflow") &&
    Object.hasOwn(style, "borderRadius") &&
    Object.keys(style).length === (Object.hasOwn(style, "marginLeft") ? 5 : 4) &&
    isValidElement<ImageProps>(props.children) &&
    typeof props.children.type === "object" &&
    props.children.type !== null &&
    nativeImage in props.children.type
  ) {
    const child = props.children.props;
    const imageStyle = flattenStyle(child.style);
    const source = child.source;
    const uri =
      typeof source === "string"
        ? source
        : source && typeof source === "object" && "uri" in source
          ? source.uri
          : undefined;
    // The fixed-size picture already provides the View's physical bounds.
    omitTransparentPaint =
      typeof uri === "string" &&
      uri.startsWith("pkg:/") &&
      imageStyle?.width === style.width &&
      imageStyle.height === style.height &&
      Object.keys(imageStyle).length === 2;
  }
  // The scene owns a square background. As a React child it would shift the
  // authored children when it appears or leaves, and React would remount them.
  const rounded = hasRoundedCorners(style);
  const square = !rounded || !host.graphics?.effects;
  const backgroundFields =
    square && style.backgroundColor != null
      ? plainBackgroundFields(style.backgroundColor)
      : undefined;
  if (backgroundFields) nativeProps.backgroundFields = backgroundFields;
  const paint =
    omitTransparentPaint || (!rounded && !hasBorder(style))
      ? undefined
      : background(
          backgroundFields ? { ...style, backgroundColor: undefined } : style,
          host.graphics,
        );
  const children =
    clips && rounded
      ? createElement(SurfaceClip, { key: "surface-clip", style }, props.children)
      : props.children;
  // A border can change from four edges to a single bitmap or no paint.
  // Give all its pieces one position so the content keeps its React identity.
  const decoration = paint?.length === 1 ? paint[0] : paint;
  if (!observePress)
    return paint
      ? createElement("group", nativeProps, decoration, children)
      : createElement("group", nativeProps, children);
  // Preserve the existing React child list when the observer mounts or retires.
  const content = paint
    ? [decoration, children]
    : children != null && typeof children === "object" && Symbol.iterator in children
      ? [...children]
      : [children];
  return createElement(
    "group",
    {
      ...nativeProps,
      events: {
        focusedChild(value: unknown) {
          const placed = host.placementId?.(nativeTag) ?? element.id;
          input.observeFocus(placed, value === placed);
        },
      },
    },
    ...content,
    createElement(ViewPressTarget, { host, input, id: element.id, nativeTag, props }),
  );
});
export const View: ForwardRefExoticComponent<ViewProps & RefAttributes<NativeViewHandle>> =
  ScrollViewLayer;
View.displayName = "RokuView";

type ComposedDimensions = { width: number; height: number; issued?: () => void };

/** How long a rounded clip hides its children for a mask bitmap that is not
 * made yet. After that they are drawn with square corners until it is. */
export const clipRevealMs = 1000;
/** Clips that began to wait together are shown together, in one commit. */
interface LateClips {
  readonly since: number;
  readonly show: Set<() => void>;
  readonly timer: ReturnType<typeof setTimeout>;
}
let lateClips: LateClips | undefined;

function maskPixels(value: unknown): number {
  if (value == null) return 0;
  const pixels = typeof value === "string" ? Number(value) : value;
  if (typeof pixels === "number" && Number.isSafeInteger(pixels) && pixels >= 0) return pixels;
  warnOnce(
    "mask-dimension",
    "C03_ROUNDED_CLIP",
    "Ignoring an invalid mask dimension. Waiting for the bitmap or the unclipped fallback.",
  );
  return 0;
}

export function SurfaceClip({
  style,
  children,
}: {
  readonly style: LayoutStyle;
  readonly children?: ReactNode;
}) {
  const host = useNativeHost(),
    [ready, setReady] = useState<number | "unclipped">(0),
    dimensions = useRef(new Map<number, { width: boolean; height: boolean }>());
  const masks = host.graphics?.cornerMasks;
  const composed = host.graphics?.composedMasks;
  const composedDimensions = useRef<ComposedDimensions>({ width: 0, height: 0 });
  const maskSize = useRef<{ width: number; height: number } | undefined>(undefined);
  const revealed = useRef(false);
  const maskFailed = ready === "unclipped";
  const complete = maskFailed || ready === 15;
  const [attempt, setAttempt] = useState<{ phase: "first" | "clear" | "retry" }>({
    phase: "first",
  });
  const load = attempt.phase;
  const displayMask = composed && host.uiResolution !== undefined;
  const [overdue, setOverdue] = useState(false);
  // MaskGroup has no loadStatus. Its two positive dimensions acknowledge the bitmap.
  // Clearing and recommitting the address retries that decode without remounting children.
  useEffect(() => {
    if (complete || (!composed && !masks)) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let late: LateClips | undefined;
    const revealLate = () => {
      if (!maskSize.current) setOverdue(true);
    };
    void host.whenCommitted().then(
      () => {
        if (!active) return;
        if (load === "clear") {
          dimensions.current.clear();
          composedDimensions.current = { width: 0, height: 0 };
          RNR_DIRECT: if (
            composed &&
            typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" &&
            __RNR_EXPERIMENT_DIRECT_COMMIT__
          )
            maskSize.current = undefined;
          setReady(0);
          setAttempt({ phase: "retry" });
          return;
        }
        RNR_DIRECT: if (
          composed &&
          typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" &&
          __RNR_EXPERIMENT_DIRECT_COMMIT__
        ) {
          // Committing the wrapper does not mean the native decoder has a
          // file. The short display deadline starts when the bitmap is issued.
          const expire = () => {
            const drawn = composedDimensions.current;
            if (drawn.width > 0 && drawn.height > 0) return;
            if (load === "first") setAttempt({ phase: "clear" });
            else {
              warnRasterFallback("mask");
              setReady("unclipped");
            }
          };
          composedDimensions.current.issued = () => {
            clearTimeout(timer);
            timer = setTimeout(expire, displayMask ? 1500 : imageProbeTimeoutMs);
          };
          if (maskSize.current) composedDimensions.current.issued();
          else {
            timer = setTimeout(expire, imageProbeTimeoutMs);
            // The bitmap waits for its turn behind other rasters, which can
            // take many seconds on a busy Roku.
            if (!revealed.current) {
              const now = Date.now();
              late = lateClips;
              if (!late || now < late.since || now - late.since > 50) {
                const show = new Set<() => void>();
                const timer = setTimeout(() => {
                  for (const reveal of show) reveal();
                }, clipRevealMs);
                lateClips = late = { since: now, show, timer };
              }
              late.show.add(revealLate);
            }
          }
          return;
        }
        timer = setTimeout(
          () => {
            // Native acknowledgement can precede the React commit that retires this timer.
            const drawn = composedDimensions.current;
            if (composed && drawn.width > 0 && drawn.height > 0) return;
            if (load === "first" && !displayMask) setAttempt({ phase: "clear" });
            else {
              warnRasterFallback("mask");
              setReady("unclipped");
            }
          },
          displayMask ? 1500 : imageProbeTimeoutMs,
        );
      },
      () => {},
    ); // The renderer reports a failed commit to the application.
    return () => {
      active = false;
      clearTimeout(timer);
      if (late?.show.delete(revealLate) && !late.show.size) {
        clearTimeout(late.timer);
        if (lateClips === late) lateClips = undefined;
      }
      RNR_DIRECT: if (
        composed &&
        typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" &&
        __RNR_EXPERIMENT_DIRECT_COMMIT__
      )
        composedDimensions.current.issued = undefined;
    };
  }, [host, composed, masks, complete, attempt, displayMask]);
  if (composed) {
    const observe = (axis: "width" | "height", value: unknown) => {
      if (load === "clear" || maskFailed) return;
      // A retired bitmap can finish decoding after its replacement was submitted.
      // MaskGroup reports the decoded bitmap dimensions, before maskSize scaling.
      const decoded = maskPixels(value);
      if (!decoded || (maskSize.current && decoded !== maskSize.current[axis])) return;
      composedDimensions.current[axis] = decoded;
      const dimensions = composedDimensions.current;
      if (dimensions.width > 0 && dimensions.height > 0) {
        revealed.current = true;
        setReady((previous) => (previous === "unclipped" ? previous : 15));
      }
    };
    const masked = revealed.current || maskFailed || ready === 15;
    const gateLayout = {
      decoration: "background" as const,
      paintWrapper: true,
      maskReadiness: masked || overdue,
      ...(overdue && !masked && { maskOverdue: true as const }),
    };
    RNR_DIRECT: if (
      typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" &&
      __RNR_EXPERIMENT_DIRECT_COMMIT__
    )
      Object.assign(gateLayout, { layoutOnlyMaskGate: true });
    return createElement(
      "maskGroup",
      {
        layout: {
          decoration: "background",
          paintWrapper: true,
          radiusStyle: style,
          composedMask: !maskFailed && load !== "clear",
          onMaskBitmap: (width, height) => {
            const previous = maskSize.current;
            if (previous?.width === width && previous.height === height) return;
            maskSize.current = { width, height };
            RNR_DIRECT: composedDimensions.current.issued?.();
            if (previous) {
              // Firmware can notify only the axis that changed. A previously
              // revealed control stays usable while the new bitmap is pending.
              if (previous.width !== width) composedDimensions.current.width = 0;
              if (previous.height !== height) composedDimensions.current.height = 0;
              setReady(0);
              setAttempt({ phase: "first" });
            }
          },
          onRasterFailure: () => setReady("unclipped"),
        },
        events: {
          maskBitmapWidth: (value) => observe("width", value),
          maskBitmapHeight: (value) => observe("height", value),
        },
      } satisfies SceneElementProps,
      createElement("group", { layout: gateLayout }, children),
    );
  }
  if (!masks) {
    degraded(
      "C03_ROUNDED_CLIP",
      "Rounded child clipping needs the OpenGL corner-mask assets, which this build lacks; children are not clipped to the rounded corners.",
    );
    return createElement(Fragment, null, children);
  }
  RNR_DIRECT: if (
    typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" &&
    __RNR_EXPERIMENT_DIRECT_COMMIT__
  ) {
    return createElement(
      "maskGroup",
      {
        key: "direct-corners",
        layout: {
          decoration: "background",
          paintWrapper: true,
          radiusStyle: roundedPaintStyle(style),
          compactPaint: {
            kind: "corners",
            corners: masks,
            ready: complete,
            enabled: !maskFailed && load !== "clear",
            observe(corner, axis, value) {
              if (complete || load === "clear" || !maskPixels(value)) return;
              const seen = dimensions.current;
              let entry = seen.get(corner);
              if (!entry) seen.set(corner, (entry = { width: false, height: false }));
              entry[axis] = true;
              if (seen.size < 4) return;
              for (const item of seen.values()) if (!item.width || !item.height) return;
              setReady(15);
            },
          },
        },
      } satisfies SceneElementProps & { key: string },
      children,
    );
  }
  let content: ReactNode = createElement(
    "group",
    {
      layout: {
        decoration: "background",
        paintWrapper: true,
        maskReadiness: complete,
      },
    },
    children,
  );
  for (let corner = 3; corner >= 0; corner--) {
    const current = corner;
    const observe = (axis: "width" | "height", value: unknown) => {
      if (load === "clear" || complete || !maskPixels(value)) return;
      const entry = dimensions.current.get(current) ?? {
        width: false,
        height: false,
      };
      entry[axis] = true;
      dimensions.current.set(current, entry);
      if (entry.width && entry.height)
        setReady((previous) => (previous === "unclipped" ? previous : previous | (1 << current)));
    };
    content = createElement(
      "maskGroup",
      {
        fields: load === "clear" || maskFailed ? {} : { maskUri: masks[corner] },
        layout: {
          decoration: "background",
          paintWrapper: true,
          corner,
          radiusStyle: style,
        },
        events: {
          maskBitmapWidth: (value) => observe("width", value),
          maskBitmapHeight: (value) => observe("height", value),
        },
      } satisfies SceneElementProps,
      content,
    );
  }
  return content;
}

export const Text = forwardRef<NativeViewHandle, NativeTextProps>((props, ref) => {
  const plain =
    Object.keys(props).length === 2 &&
    Object.hasOwn(props, "style") &&
    Object.hasOwn(props, "children") &&
    (typeof props.children === "string" || typeof props.children === "number");
  const host = useNativeHost();
  const element = useNativeElement(host, props, ref, props.style, props.disabled, plain);
  if (typeof __DEV__ !== "undefined" && __DEV__) warnIgnoredProps("Text", props, element.style);
  const wantsRaster =
    Number(element.style.letterSpacing ?? 0) !== 0 ||
    element.style.textShadowColor != null ||
    element.style.textShadowRadius != null;
  // Tracking and shadows are drawn as a bitmap. A root without a raster
  // provider draws the line whole in the native font instead.
  if (
    wantsRaster &&
    typeof __RNR_NATIVE_TEXT__ !== "undefined" &&
    __RNR_NATIVE_TEXT__ &&
    (typeof props.children === "string" || typeof props.children === "number") &&
    (element.style.fontFamily == null ||
      (typeof element.style.fontFamily === "string" &&
        host.textFonts?.hasFont?.(element.style.fontFamily))) &&
    (element.style.textDecorationLine == null || element.style.textDecorationLine === "none")
  )
    return createElement(NativeFidelityText, { props, element });
  if (wantsRaster && host.raster) return createElement(RasterText, { props, element });
  if (wantsRaster)
    degraded(
      "C04_TEXT_RASTER",
      "Letter spacing and text shadows need a text raster provider, which this root lacks; the text is drawn without them.",
    );
  return textNode(props, element);
});
Text.displayName = "RokuText";

/** Only the outer single-style Text may approximate its typography. Inline runs keep
 * their authored style so their paragraph renderer can measure and paint them. */
function NativeFidelityText({
  props,
  element,
}: {
  props: NativeTextProps;
  element: ReturnType<typeof useNativeElement>;
}) {
  const nested = useContext(TextAncestor);
  const host = useNativeHost();
  if (nested)
    return host.raster ? createElement(RasterText, { props, element }) : textNode(props, element);
  const style = element.style;
  const exactFaces = typeof __RNR_EXACT_TEXT_FACES__ !== "undefined" && __RNR_EXACT_TEXT_FACES__;
  const variant = style.fontVariant;
  const wantsVariant = variant != null && (!Array.isArray(variant) || variant.length > 0);
  if (host.raster && (exactFaces || style.fontStyle === "italic" || wantsVariant)) {
    const face = host.textFonts?.fontFamily?.(style);
    // FontResources reports an unsupported or unpackaged variant once. Preserve
    // its established renderer when the requested feature has no physical file.
    if (wantsVariant && !face?.endsWith("::tabular-nums"))
      return createElement(RasterText, { props, element });
    if (face && exactFaces && exactFaces.includes(face)) {
      warnOnce(
        "native-text:exact-face",
        "C04_NATIVE_TEXT_FACE",
        "Native text fidelity keeps configured exact faces on the bitmap renderer.",
      );
      return createElement(RasterText, { props, element });
    }
    if (
      style.fontStyle === "italic" &&
      (!face || !host.textFonts?.isItalicFace?.(face) || host.textFonts.usesSystemFont?.())
    ) {
      warnOnce(
        "native-text:italic",
        "C04_NATIVE_TEXT_ITALIC",
        "Native text fidelity could not confirm a packaged italic face. This text keeps its existing bitmap rendering.",
      );
      return createElement(RasterText, { props, element });
    }
  }
  if (Number(style.letterSpacing ?? 0) !== 0)
    warnOnce(
      "native-text:tracking",
      "C04_LETTER_SPACING",
      "Native text fidelity uses the font's natural letter spacing.",
    );
  const color = rokuColor(style.textShadowColor ?? "transparent");
  const offset = style.textShadowOffset as { width?: number; height?: number } | undefined;
  const x = Number(offset?.width ?? 0),
    y = Number(offset?.height ?? 0);
  const visibleColor = !color.endsWith("00");
  if (visibleColor && Number(style.textShadowRadius) > 0)
    warnOnce(
      "native-text:blur",
      "C04_TEXT_SHADOW",
      "Native text fidelity omits shadow blur. An offset shadow has a hard edge.",
    );
  const shadow = visibleColor && Number.isFinite(x) && Number.isFinite(y) && (x !== 0 || y !== 0);
  // Keep the measured and painted text identical, including at a wrap or ellipsis boundary.
  const layout = { ...element.layout, style: { ...style, letterSpacing: 0 } };
  if (!shadow) return textNode(props, { ...element, layout });
  // Both Labels share the parent coordinate space. Transform the offset as a
  // vector: the pivot and translation do not change the distance between them.
  const transform = styleTransformFields(style, { x: 0, y: 0, width: 0, height: 0 });
  if (!transform) return textNode(props, { ...element, layout }, { shadow: [color, x, y] });
  const [a, b, c, d] = sceneAffine(transform);
  return textNode(props, { ...element, layout }, { shadow: [color, a * x + c * y, b * x + d * y] });
}

/** Only compare inline runs after a refused draw. Parent renders commonly create fresh JSX. */
function sameRasterChildren(before: ReactNode, after: ReactNode): boolean {
  if (Object.is(before, after)) return true;
  if (Array.isArray(before) && Array.isArray(after))
    return (
      before.length === after.length &&
      before.every((child, index) => sameRasterChildren(child, after[index]))
    );
  if (!isValidElement<NativeTextProps>(before) || !isValidElement<NativeTextProps>(after))
    return false;
  if (
    before.type !== after.type ||
    before.key !== after.key ||
    (before.type !== Text && before.type !== Fragment)
  )
    return false;
  return (
    sameCapturedValue(before.props.style, after.props.style) &&
    sameRasterChildren(before.props.children, after.props.children)
  );
}

function RasterText({
  props,
  element,
}: {
  props: NativeTextProps;
  element: ReturnType<typeof useNativeElement>;
}) {
  const [failure, setFailure] = useState<{
    children: ReactNode;
    style: LayoutStyle;
    retry: boolean;
  }>();
  const current =
    failure &&
    sameCapturedValue(element.style, failure.style) &&
    sameRasterChildren(failure.children, props.children)
      ? failure
      : undefined;
  const set = (retry: boolean) =>
    setFailure({ children: props.children, style: element.style, retry });
  const host = useNativeHost();
  const decode = useRasterLoadStatus(
    () => {
      if (current?.retry) warnRasterFallback("text");
      set(!current?.retry);
    },
    current,
    host.whenCommitted,
  );
  return textNode(props, element, {
    onRasterFailure: () => set(false),
    plainFallback: current?.retry === false,
    decode,
    posterKey: current?.retry === true ? "raster-retry" : undefined,
  });
}

interface TextPaintOptions {
  readonly onRasterFailure?: () => void;
  readonly plainFallback?: boolean;
  readonly decode?: ReturnType<typeof useRasterLoadStatus>;
  readonly posterKey?: string;
  readonly shadow?: readonly [string, number, number];
}

function textNode(
  props: NativeTextProps,
  element: ReturnType<typeof useNativeElement>,
  { onRasterFailure, plainFallback, decode, posterKey, shadow }: TextPaintOptions = {},
) {
  const numberOfLines = usableNumberOfLines(props.numberOfLines ?? 0);
  let mode = usableEllipsizeMode(props.ellipsizeMode);
  const raster = onRasterFailure !== undefined && !plainFallback;
  let inline = false;
  let transform = element.style.textTransform;
  const children = props.children;
  const scalarText =
    typeof children === "string"
      ? children
      : typeof children === "number"
        ? String(children)
        : undefined;
  if (children != null && scalarText === undefined) {
    Children.forEach(children, (child) => {
      if (!isValidElement<NativeTextProps>(child)) return;
      inline = true;
      if (numberOfLines === 1 && child.type === Text && (transform == null || transform === "none"))
        transform = flattenStyle(child.props.style)?.textTransform;
    });
  }
  const directText = raster ? undefined : scalarText;
  // Both native mixed labels and paragraph lines use a trailing ellipsis.
  // An ignored mode change should not remount the nested Text components.
  if (inline && !raster && !plainFallback && mode !== "tail") {
    if (numberOfLines > 0)
      degraded(
        "C04_TEXT_ELLIPSIS",
        "Styled runs use tail truncation. Use a single plain Text line for head, middle or clip.",
        "mixed-ellipsis",
      );
    mode = "tail";
  }
  const ellipsizeMode = mode === "tail" ? undefined : mode;
  // The single native label measures and paints raw runs. For case changes
  // the paragraph path applies each run's transform before fitting one line.
  const type =
    inline && !raster && !plainFallback
      ? numberOfLines === 1 && (transform == null || transform === "none")
        ? "multiStyleLabel"
        : "inlineText"
      : raster
        ? "poster"
        : "label";
  const layout = Object.assign(onRasterFailure ? { ...element.layout } : element.layout, {
    textRaster: raster,
    inlineRaster: inline && raster,
    ...(raster ? { onRasterFailure, onRasterSource: decode?.source } : {}),
    ...(plainFallback
      ? {
          plainInlineText: inline,
          style: {
            ...element.style,
            letterSpacing: 0,
            textShadowColor: undefined,
            textShadowRadius: undefined,
          },
        }
      : {}),
    numberOfLines,
    scalarText: directText,
    ...(ellipsizeMode ? { ellipsizeMode } : {}),
  });
  // Layout reuse compares numberOfLines and style, not the ellipsis mode.
  // A mode change mounts a new native label that is laid out from scratch.
  const ellipsisKey = shadow ? `shadow-${mode}` : ellipsizeMode && `ellipsis-${ellipsizeMode}`;
  // Nested Text has no native node of its own, so it cannot take focus. The
  // context lets a nested pressable Text report that clearly.
  const content =
    directText !== undefined
      ? undefined
      : inline
        ? createElement(TextAncestor.Provider, { value: true }, children)
        : children;
  // As in React Native, onPress or onLongPress makes Text pressable.
  if (props.onPress || props.onLongPress)
    return createElement(PressableTextNode, {
      key: ellipsisKey,
      shadow,
      posterKey,
      decode: raster ? decode?.events : undefined,
      type,
      id: element.id,
      fields: element.fields,
      nativeTag: element.nativeTag,
      text: props,
      layout,
      children: content,
    });
  return sceneElement(
    type,
    {
      fields: shadow ? { rnrTextShadow: shadow, ...element.fields } : element.fields,
      ...(raster && { events: decode?.events }),
      layout,
      children: content,
    },
    posterKey ?? ellipsisKey,
  );
}

export const TextAncestor = createContext(false);

/** The native node of a top-level Text with onPress or onLongPress. Like React
 * Native, adding or removing both handlers replaces the native text node. */
interface PressableTextProps {
  readonly shadow?: readonly [string, number, number];
  readonly decode?: SceneElementProps["events"];
  readonly posterKey?: string;
  readonly type: string;
  readonly id: string;
  readonly fields: SceneElementProps["fields"];
  readonly nativeTag: number | null;
  readonly text: NativeTextProps;
  readonly layout: SceneElementProps["layout"];
  readonly children?: ReactNode;
}
function PressableTextNode(props: PressableTextProps) {
  // Nested Text has no native node of its own and cannot take focus, so its
  // handler is left to the outer Text and this draws as plain text.
  if (useContext(TextAncestor)) {
    degraded(
      "C07_TEXT_PRESS",
      "onPress on nested Text cannot take focus on Roku and is ignored. Put the handler on the outer Text or use a Pressable.",
    );
    return sceneElement(
      props.type,
      {
        fields: props.fields,
        events: props.decode,
        layout: props.layout,
        children: props.children,
      },
      props.posterKey,
    );
  }
  return createElement(PressableTextLeaf, props);
}
function PressableTextLeaf({
  shadow,
  type,
  id,
  nativeTag,
  text,
  layout,
  children,
  decode,
  posterKey,
}: PressableTextProps) {
  const host = useNativeHost(),
    input = host.input;
  if (!input)
    throw new RokuHostError(
      "C07_INPUT_HOST",
      "Text with onPress needs a native root created with an input port",
    );
  const latest = useLatestProps<PressHandlers>(text);
  usePressTarget(host, input, id, nativeTag, latest);
  const focusable = !text.disabled && text.focusable !== false;
  const native = useMemo(
    () => ({
      fields: generatedSceneFields({ id, focusable }),
      events: Object.freeze({
        focusedChild: (value: unknown) => {
          const placed = nativeTag == null ? id : (host.placementId?.(nativeTag) ?? id);
          input.observeFocus(placed, value === placed);
        },
      }),
    }),
    [id, focusable, input, host, nativeTag],
  );
  // React Native gives enabled pressable text the link role unless one is set.
  const semantics =
    text.role == null && text.accessibilityRole == null && !text.disabled
      ? {
          ...layout,
          accessibility: normalizeAccessibility(
            { ...text, accessibilityRole: "link" },
            text.disabled,
          ),
        }
      : layout;
  return sceneElement(
    type,
    {
      fields: shadow ? { rnrTextShadow: shadow, ...native.fields } : native.fields,
      events: decode ? Object.freeze({ ...native.events, ...decode }) : native.events,
      layout: semantics,
      children,
    },
    posterKey,
  );
}

/** The Pressable's presentation prop, accepting the deprecated spelling. */
function presentationProp(props: PressableProps): TVFocusPresentation | undefined {
  const deprecated = props.unstable_tvFocusPresentation;
  if (deprecated !== undefined && typeof __DEV__ !== "undefined" && __DEV__)
    warnOnce(
      "pressable.deprecatedFocusPresentation",
      "RNR_TV_FOCUS_PRESENTATION",
      "unstable_tvFocusPresentation is deprecated; pass the same value as tvFocusPresentation.",
    );
  return props.tvFocusPresentation ?? deprecated;
}

/** Explicit colors replace the ones read from the style function. */
const hasExplicitColors = (presentation: TVFocusPresentation | undefined) =>
  presentation?.focusedColor !== undefined && presentation.restingColor !== undefined;

export interface PressableStateCallbackType {
  readonly pressed: boolean;
  readonly focused: boolean;
}
export interface PressableState extends PressableStateCallbackType {
  readonly hovered: boolean;
}
export interface PressableEvent {
  readonly nativeEvent: {
    readonly target: number | undefined;
    readonly timestamp: number;
  };
}
export interface NativeRemotePressEvent extends PressableEvent {
  readonly target: number;
}
export interface NativeRemotePressHandlers {
  readonly onPressIn?: (event: NativeRemotePressEvent) => void;
  readonly onPressOut?: (event: NativeRemotePressEvent) => void;
}
export interface NativePressableProps
  extends Omit<NativeElementProps, "style" | "children">, NativeRemotePressHandlers {
  /**
   * What a directional focus move shows in its first native update, before
   * React renders it. The highlight needs no prop: it is read from the style
   * function when the focused and resting styles differ only in
   * `backgroundColor`. Pass `label` to move a title with focus. The ordinary
   * `onFocus` render still owns the final screen.
   *
   * @see https://github.com/react-native-roku/react-native-roku/blob/main/docs/tv-focus-performance.md
   */
  readonly tvFocusPresentation?: TVFocusPresentation;
  /** @deprecated Use `tvFocusPresentation`, which takes the same value. */
  readonly unstable_tvFocusPresentation?: TVFocusPresentation;
  readonly style?: NativeStyle | ((state: PressableState) => NativeStyle);
  readonly children?: ReactNode | ((state: PressableState) => ReactNode);
  readonly disabled?: boolean;
  readonly hasTVPreferredFocus?: boolean;
  readonly delayLongPress?: number;
  readonly onPress?: (event: PressableEvent) => void;
  readonly onLongPress?: (event: PressableEvent) => void;
}

type PressableProps = NativePressableProps & RefAttributes<NativeViewHandle>;
type PressHandlers = Pick<
  NativePressableProps,
  | "disabled"
  | "focusable"
  | "delayLongPress"
  | "onPress"
  | "onPressIn"
  | "onPressOut"
  | "onLongPress"
>;
type LatestProps<T> = { props: T; readonly read: () => T };

/** Holds the latest committed props for input callbacks. Only an effect writes
 * it and only callbacks read it, so rendering stays pure and an unfinished
 * render cannot publish its handlers. `read` is a stable getter. */
function useLatestProps<T>(props: T): LatestProps<T> {
  const [latest] = useState(() => {
    const holder: LatestProps<T> = { props, read: () => holder.props };
    return holder;
  });
  useInsertionEffect(() => {
    latest.props = props;
  }, [latest, props]);
  return latest;
}

/** Registers the native remote target shared by Pressable and pressable Text,
 * and returns the function that removes it. */
function registerPressTarget(
  host: NativeHostContextValue,
  input: NativeInput,
  id: string,
  nativeTag: number | null,
  latest: { readonly props: PressHandlers },
  setState?: Dispatch<SetStateAction<PressableState>>,
): () => void {
  const placedId = () => (nativeTag == null ? id : (host.placementId?.(nativeTag) ?? id));
  const notify = (handler: ((event: NativeRemotePressEvent) => void) | undefined) => {
    if (!handler || nativeTag == null) return;
    const warn = () =>
      warnOnce(
        "press-handler",
        "C07_PRESS_CALLBACK",
        "A press callback failed. Roku still completes the remote gesture.",
      );
    try {
      void Promise.resolve(
        handler({ target: nativeTag, nativeEvent: { target: nativeTag, timestamp: Date.now() } }),
      ).catch(warn);
    } catch {
      warn();
    }
  };
  return input.register(id, {
    tag: nativeTag ?? undefined,
    enabled: () => {
      const placement = host.placement(placedId());
      return (
        host.active &&
        !!placement &&
        placement.visible !== false &&
        placement.modalBlocked !== true &&
        !latest.props.disabled &&
        latest.props.focusable !== false
      );
    },
    focus(focused) {
      setState?.((value) => (value.focused === focused ? value : { ...value, focused }));
      const placed = placedId();
      if (focused) host.announceFocus(placed);
      host.dispatchFocus(placed, focused);
    },
    pressed(pressed) {
      setState?.((value) => (value.pressed === pressed ? value : { ...value, pressed }));
      notify(pressed ? latest.props.onPressIn : latest.props.onPressOut);
    },
    activate: () => notify(latest.props.onPress),
    get longPress() {
      return latest.props.onLongPress ? () => notify(latest.props.onLongPress) : undefined;
    },
    get longPressDelay() {
      const delay = latest.props.delayLongPress;
      if (delay == null || (Number.isFinite(delay) && delay >= 0)) return delay;
      if (!latest.props.onLongPress) return undefined;
      degraded(
        "C07_INPUT_DELAY",
        "A negative delayLongPress uses 10 ms. Other invalid delays use the 500 ms default.",
      );
      return Number.isFinite(delay) ? 10 : undefined;
    },
  });
}

function ViewPressTarget({
  host,
  input,
  id,
  nativeTag,
  props,
}: {
  host: NativeHostContextValue;
  input: NativeInput;
  id: string;
  nativeTag: number;
  props: ViewProps;
}) {
  const latest = useLatestProps<PressHandlers>({
    onPressIn: props.onPressIn,
    onPressOut: props.onPressOut,
    focusable: props.focusable === true,
  });
  usePressTarget(host, input, id, nativeTag, latest);
  return null;
}

function usePressTarget(
  host: NativeHostContextValue,
  input: NativeInput,
  id: string,
  nativeTag: number | null,
  latest: { readonly props: PressHandlers },
  setState?: Dispatch<SetStateAction<PressableState>>,
) {
  useLayoutEffect(
    () => registerPressTarget(host, input, id, nativeTag, latest, setState),
    // The handle, and with it the tag, only changes with the host or id.
    [input, id, host, latest],
  );
}

// Everything a Pressable keeps for one native identity, created together so a
// render needs a single hook for it. It is replaced only when the host or ID
// changes, and the effects that use it depend on it.
type PressableInstance = ReturnType<typeof createNativeIdentity> & {
  readonly latest: LatestProps<PressableProps>;
  readonly input: NativeInput;
  /** Layout effect that registers the remote target, built once. */
  readonly register: () => () => void;
  /** Passive effect that asks for the preferred focus, built once. */
  readonly preferFocus: () => void;
  nativeProps?: PressableNativeProps;
  unfocusableNativeProps?: PressableNativeProps;
  /** What a directional move may ask of the style function; see
   * automaticFocusPresentation.ts. Updated by the insertion effect. */
  readonly automatic: AutomaticPresentationSource;
  output?: { readonly dependencies: unknown[]; readonly element: ReactElement };
};
interface PressableNativeProps {
  readonly fields: ReturnType<typeof generatedSceneFields>;
  readonly events: Readonly<{ focusedChild: (value: unknown) => void }>;
}

// Pressables without a nativeID get a counter-based identity, which spares
// every render a `useId` call. The colons keep it apart from authored IDs.
let anonymousPressables = 0;
const INITIAL_PRESSABLE_STATE: PressableState = {
  pressed: false,
  focused: false,
  hovered: false,
};

function createPressableInstance(
  host: NativeHostContextValue,
  input: NativeInput,
  nativeID: string | undefined,
  props: PressableProps,
  setState: Dispatch<SetStateAction<PressableState>>,
): PressableInstance {
  const id = nativeID ?? `:rp${++anonymousPressables}:`;
  const latest: LatestProps<PressableProps> = { props, read: () => latest.props };
  const identity = createNativeIdentity(host, id);
  // The handle, and with it the tag, only changes with the host or id.
  const nativeTag = findNodeHandle(identity.handle);
  const automatic = registerAutomaticPresentation(identity.handle);
  let preferredRequest: object | undefined;
  return {
    ...identity,
    automatic,
    latest,
    input,
    register: () => registerPressTarget(host, input, id, nativeTag, latest, setState),
    preferFocus: () => {
      const { hasTVPreferredFocus, disabled, focusable } = latest.props;
      if (!hasTVPreferredFocus) {
        preferredRequest = undefined;
        return;
      }
      if (preferredRequest || disabled || focusable === false) return;
      const request = (preferredRequest = {});
      // The host checks the handle and current props again if placement is pending.
      host.requestFocus(
        identity.handle.nativeID,
        identity.handle,
        () =>
          preferredRequest === request &&
          latest.props.hasTVPreferredFocus === true &&
          !latest.props.disabled &&
          latest.props.focusable !== false,
        "preferred",
      );
    },
  };
}

/** The fields and events for one focusability, built once per instance. */
function pressableNativeProps(instance: PressableInstance, focusable: boolean) {
  const cached = focusable ? instance.nativeProps : instance.unfocusableNativeProps;
  if (cached) return cached;
  const { id, input } = instance;
  const created: PressableNativeProps = {
    fields: generatedSceneFields({ id, focusable }),
    events: Object.freeze({
      focusedChild: (value: unknown) => {
        const placed = instance.handle.nativeID;
        input.observeFocus(placed, value === placed);
      },
    }),
  };
  if (focusable) instance.nativeProps = created;
  else instance.unfocusableNativeProps = created;
  return created;
}

// Compiled call sites (build/nativeTextMemo.mjs) pass only scalar props and a
// marked style, so their native element can be reused while those values stay
// the same. React then skips the unchanged native subtree, which keeps a focus
// move from updating every card in a shelf.
const COMPILED_KEY_LIMIT = 12;
const COMPILED_DEPENDENCIES = 8 + COMPILED_KEY_LIMIT;

// Checking Object.prototype builds a list of its names, which every compiled
// Pressable would repeat in a render pass. A clean result is kept until the
// pass ends (a microtask), so an edit to Object.prototype is seen by the next
// pass instead of by the next card in the same one.
let prototypeVerified = false;
function prototypeHasOnlyBuiltins(): boolean {
  if (prototypeVerified) return true;
  if (!hasOnlyBuiltinObjectPrototypeFields()) return false;
  prototypeVerified = true;
  void Promise.resolve().then(() => {
    prototypeVerified = false;
  });
  return true;
}

function compiledPressableKeys(props: PressableProps, paint: LayoutStyle) {
  if (!usesScalarPressableStyle(paint) || typeof props.children === "function") return undefined;
  const keys = scalarPressableKeyOrder(props);
  return keys &&
    keys.length <= COMPILED_KEY_LIMIT &&
    Object.getPrototypeOf(props) === Object.prototype &&
    prototypeHasOnlyBuiltins()
    ? keys
    : undefined;
}

/** True when every input the element reads still matches the cached list. */
function sameCompiledDependencies(
  dependencies: readonly unknown[],
  keys: NonNullable<ReturnType<typeof compiledPressableKeys>>,
  props: PressableProps,
  paint: LayoutStyle,
  handle: NativeViewHandle,
  nativeTag: number | null,
  nativeProps: object,
): boolean {
  if (
    dependencies[0] !== handle ||
    dependencies[1] !== nativeTag ||
    dependencies[2] !== paint ||
    dependencies[3] !== props.children ||
    dependencies[4] !== nativeProps ||
    dependencies[5] !== keys ||
    dependencies[6] !== props.onLayout ||
    dependencies[7] !== presentationProp(props)
  )
    return false;
  for (let i = 0; i < keys.length; i++)
    if (!Object.is(dependencies[8 + i], props[keys[i]])) return false;
  return true;
}

function compiledPressableDependencies(
  keys: NonNullable<ReturnType<typeof compiledPressableKeys>>,
  props: PressableProps,
  paint: LayoutStyle,
  handle: NativeViewHandle,
  nativeTag: number | null,
  nativeProps: object,
): unknown[] | undefined {
  const dependencies: unknown[] = new Array(COMPILED_DEPENDENCIES);
  dependencies[0] = handle;
  dependencies[1] = nativeTag;
  dependencies[2] = paint;
  dependencies[3] = props.children;
  dependencies[4] = nativeProps;
  dependencies[5] = keys;
  dependencies[6] = props.onLayout;
  dependencies[7] = presentationProp(props);
  for (let i = 0; i < keys.length; i++) {
    const value = props[keys[i]];
    if (
      value != null &&
      typeof value !== "string" &&
      typeof value !== "boolean" &&
      typeof value !== "number"
    )
      return undefined;
    dependencies[8 + i] = value;
  }
  return dependencies;
}

function pressableElement(
  host: NativeHostContextValue,
  instance: PressableInstance,
  props: PressableProps,
  paint: LayoutStyle,
  nativeTag: number | null,
  state: PressableState,
  stableFocus: boolean,
): ReactElement {
  const base = nativeLayout(
    instance,
    nativeTag,
    props,
    paint,
    props.disabled,
    false,
    // Reused output must still reach the latest committed focus handlers.
    stableFocus ? instance.latest.read : undefined,
  );
  const presentation = presentationProp(props);
  const layout = presentation ? { ...base, focusPresentation: presentation } : base;
  const rounded = hasRoundedCorners(paint);
  const backgroundFields =
    (!rounded || !host.graphics?.effects) && paint.backgroundColor != null
      ? plainBackgroundFields(paint.backgroundColor)
      : undefined;
  const decorations =
    !rounded && !hasBorder(paint)
      ? undefined
      : background(
          backgroundFields ? { ...paint, backgroundColor: undefined } : paint,
          host.graphics,
        );
  const content = typeof props.children === "function" ? props.children(state) : props.children;
  const child =
    paint.overflow === "hidden" && rounded
      ? createElement(SurfaceClip, { style: paint }, content)
      : content;
  const { fields, events } = pressableNativeProps(
    instance,
    !props.disabled && props.focusable !== false,
  );
  if (!decorations)
    return sceneElement("group", { fields, layout, events, backgroundFields, children: child });
  return sceneElementWithChildren("group", {
    fields,
    layout,
    events,
    backgroundFields,
    children: [decorations.length === 1 ? decorations[0] : decorations, child],
  });
}

export function Pressable(props: PressableProps) {
  const host = useNativeHost(),
    input = host.input;
  if (!input)
    throw new RokuHostError("C07_INPUT_HOST", "Pressable requires a mounted native input port");
  const [presentation, setPresentation] = useState<{
    instance: PressableInstance;
    state: PressableState;
  }>();
  const instance = useMemo(
    () => {
      const next = createPressableInstance(host, input, props.nativeID, props, (update) => {
        setPresentation((current) => {
          const previous = current?.instance === next ? current.state : INITIAL_PRESSABLE_STATE;
          const state = typeof update === "function" ? update(previous) : update;
          return previous === state ? current : { instance: next, state };
        });
      });
      return next;
    },
    // The instance follows the host and ID; later props reach it through `latest`.
    [host, props.nativeID],
  );
  const observed =
    presentation?.instance === instance ? presentation.state : INITIAL_PRESSABLE_STATE;
  // React Native's test override affects render props only. Keep the physical
  // gesture independent so removing the override reveals the current state.
  const state =
    "testOnly_pressed" in props && props.testOnly_pressed === true && !observed.pressed
      ? { ...observed, pressed: true }
      : observed;
  const style = typeof props.style === "function" ? props.style(state) : props.style;
  const { latest, handle } = instance;
  // Only an effect publishes props, so an unfinished render cannot expose its
  // handlers. It runs on every commit because the props are new each time.
  useInsertionEffect(() => {
    latest.props = props;
    const { automatic } = instance;
    automatic.style =
      typeof props.style === "function" &&
      !hasExplicitColors(presentationProp(props)) &&
      !props.disabled &&
      props.focusable !== false
        ? props.style
        : undefined;
    automatic.state = state;
    automatic.paint = paint;
  });
  useLayoutEffect(instance.bind, [instance]);
  useImperativeHandle(props.ref ?? null, instance.read, [instance]);
  const paint = primitiveStyle(props, style);
  if (typeof __DEV__ !== "undefined" && __DEV__) warnIgnoredProps("Pressable", props, paint);
  const nativeTag = findNodeHandle(handle);
  const focusable = !props.disabled && props.focusable !== false;
  const nativeProps = pressableNativeProps(instance, focusable);
  useLayoutEffect(instance.register, [instance]);
  useEffect(instance.preferFocus, [
    instance,
    props.hasTVPreferredFocus,
    props.disabled,
    props.focusable,
  ]);
  const keys = compiledPressableKeys(props, paint);
  if (keys) {
    const cached = instance.output;
    if (
      cached &&
      sameCompiledDependencies(
        cached.dependencies,
        keys,
        props,
        paint,
        handle,
        nativeTag,
        nativeProps,
      )
    )
      return cached.element;
    const dependencies = compiledPressableDependencies(
      keys,
      props,
      paint,
      handle,
      nativeTag,
      nativeProps,
    );
    const element = pressableElement(
      host,
      instance,
      props,
      paint,
      nativeTag,
      state,
      !!dependencies,
    );
    if (dependencies) instance.output = { dependencies, element };
    return element;
  }
  return pressableElement(host, instance, props, paint, nativeTag, state, false);
}
Pressable.displayName = "RokuPressable";
