import { createElement, forwardRef, isValidElement, useState, type ReactNode } from "react";
import { hasRoundedCorners } from "../graphics/surfaces";
import { degraded } from "../host/degrade";
import type { SceneElementProps } from "../renderer/sceneElements";
import { RokuHostError } from "../scene/sceneGraph.types";
import { Image, type ImageProps } from "./image";
import { useNativeHost } from "./nativeHostContext";
import type { NativeViewHandle } from "./nativeViewHandle";
import { SurfaceClip, View, type NativeElementProps } from "./primitives";
import { processColor } from "./processColor";
import { flattenStyle, StyleSheet, type NativeStyle } from "./styleSheet";

export interface MaskedViewProps extends NativeElementProps {
  readonly maskElement?: ReactNode;
  readonly androidRenderingMode?: "hardware" | "software";
}

function absoluteFillStyle(style: NativeStyle) {
  try {
    const placement = flattenStyle(style);
    if (
      placement &&
      Object.entries(StyleSheet.absoluteFill).every(([key, value]) => placement[key] === value)
    )
      return placement;
  } catch (error) {
    if (!(error instanceof RokuHostError) || error.code !== "C05_STYLE") throw error;
  }
}

function bitmapMaskUri(element: ReactNode): string | undefined {
  if (!isValidElement<ImageProps>(element) || element.type !== Image) return;
  const { style, source, resizeMode } = element.props;
  if (resizeMode !== "stretch" || typeof source === "number" || Array.isArray(source)) return;
  const placement = absoluteFillStyle(style);
  if (!placement || Object.keys(placement).length !== 5) return;
  const uri = Image.resolveAssetSource(source)?.uri;
  if (uri?.startsWith("pkg:/") && uri.toLowerCase().endsWith(".png")) return uri;
}

const cornerRadii = new Set([
  "borderRadius",
  "borderTopLeftRadius",
  "borderTopRightRadius",
  "borderBottomLeftRadius",
  "borderBottomRightRadius",
]);

function opaqueShapeStyle(element: ReactNode) {
  if (!isValidElement<NativeElementProps>(element) || element.type !== View) return;
  if (element.props.children != null) return;
  const placement = absoluteFillStyle(element.props.style);
  if (!placement) return;
  const color = placement.backgroundColor;
  if (typeof color !== "string" && typeof color !== "number") return;
  const packedColor = processColor(color);
  if (packedColor == null || packedColor >>> 24 !== 255) return;
  for (const [key, value] of Object.entries(placement)) {
    if (key === "backgroundColor" || Object.hasOwn(StyleSheet.absoluteFill, key)) continue;
    if (!cornerRadii.has(key) || typeof value !== "number" || !Number.isFinite(value) || value < 0)
      return;
  }
  return placement;
}

function PackagedMask({ uri, children }: { uri: string; children?: ReactNode }) {
  // Gate the first paint. On replacement, retain the mounted content while
  // SceneGraph changes the bitmap on the existing mask.
  const [loaded, setLoaded] = useState(0);
  const observe = (dimension: number, value: unknown) => {
    if (typeof value === "number" && value > 0) setLoaded((previous) => previous | dimension);
  };
  return createElement(
    "maskGroup",
    {
      fields: { maskUri: uri },
      layout: { decoration: "background", paintWrapper: true, fillBitmapMask: true },
      events: {
        maskBitmapWidth: (value) => observe(1, value),
        maskBitmapHeight: (value) => observe(2, value),
      },
    } satisfies SceneElementProps,
    createElement(
      "group",
      { layout: { decoration: "background", paintWrapper: true, maskReadiness: loaded === 3 } },
      children,
    ),
  );
}

const MaskedView = forwardRef<NativeViewHandle, MaskedViewProps>(
  ({ maskElement, androidRenderingMode: _mode, children, style, ...view }, ref) => {
    const host = useNativeHost();
    const clippedStyle: NativeStyle = [style, { overflow: "hidden" }];
    const clipped = { ...view, style: clippedStyle, ref };
    const uri = host.graphics?.composedMasks ? bitmapMaskUri(maskElement) : undefined;
    if (uri) return createElement(View, clipped, createElement(PackagedMask, { uri }, children));
    const shape = opaqueShapeStyle(maskElement);
    if (shape) {
      if (!hasRoundedCorners(shape)) return createElement(View, clipped, children);
      if (host.graphics?.composedMasks ? host.raster?.acquirePixels : host.graphics?.cornerMasks)
        return createElement(View, clipped, createElement(SurfaceClip, { style: shape }, children));
    }
    degraded(
      "C32_PLATFORM_API",
      "MaskedView supports an absolute-fill opaque View or, with OpenGL, a stretched packaged PNG. Its children are rendered without the alpha mask.",
      "masked-view:bitmap-mask",
    );
    return createElement(View, { ...view, style, ref }, children);
  },
);
MaskedView.displayName = "RokuMaskedView";
export default MaskedView;

export * from "../compatibility/maskedView";
