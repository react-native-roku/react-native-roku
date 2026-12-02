import { createElement, forwardRef, isValidElement, useState, type ReactNode } from "react";
import { degraded } from "../host/degrade";
import type { SceneElementProps } from "../renderer/SceneRoot";
import { Image, type ImageProps } from "./image";
import { useNativeHost } from "./nativeHostContext";
import type { NativeViewHandle } from "./nativeViewHandle";
import { View, type NativeElementProps } from "./primitives";
import { flattenStyle } from "./styleSheet";

export interface MaskedViewProps extends NativeElementProps {
  readonly maskElement?: ReactNode;
  readonly androidRenderingMode?: "hardware" | "software";
}

function bitmapMaskUri(element: ReactNode): string | undefined {
  if (!isValidElement<ImageProps>(element) || element.type !== Image) return;
  const { style, source, resizeMode } = element.props;
  if (resizeMode !== "stretch" || typeof source === "number" || Array.isArray(source)) return;
  const placement = flattenStyle(style);
  if (
    !placement ||
    placement.position !== "absolute" ||
    placement.left !== 0 ||
    placement.right !== 0 ||
    placement.top !== 0 ||
    placement.bottom !== 0 ||
    Object.keys(placement).length !== 5
  )
    return;
  const uri = Image.resolveAssetSource(source)?.uri;
  if (uri?.startsWith("pkg:/") && uri.toLowerCase().endsWith(".png")) return uri;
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
    const opengl = useNativeHost().graphics?.composedMasks;
    const uri = opengl ? bitmapMaskUri(maskElement) : undefined;
    if (!uri) {
      degraded(
        "C32_PLATFORM_API",
        "MaskedView requires an absolute-fill, stretched packaged PNG on a Roku with OpenGL. Its children are rendered without the alpha mask.",
        "masked-view:bitmap-mask",
      );
      return createElement(View, { ...view, style, ref }, children);
    }
    return createElement(
      View,
      { ...view, style: [style, { overflow: "hidden" }], ref },
      createElement(PackagedMask, { uri }, children),
    );
  },
);
MaskedView.displayName = "RokuMaskedView";
export default MaskedView;
