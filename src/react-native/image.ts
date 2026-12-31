import {
  createElement,
  forwardRef,
  useInsertionEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type Ref,
} from "react";
import { RokuHostError } from "../scene/sceneGraph.types";
import { degraded, warnOnce } from "../host/degrade";
import { absoluteFillAxes, type LayoutStyle } from "../layout/flexLayout";
import { warnIgnoredProps } from "./ignoredProps";
import {
  generatedSceneFields,
  plainImageLayout,
  type SceneElementProps,
} from "../renderer/sceneElements";
import { background, useElement, View, type NativeElementProps } from "./primitives";
import { currentImageProbe } from "./imageProbe";
import { flattenStyle, rokuColor, type NativeStyle } from "./styleSheet";
import { useNativeHost } from "./nativeHostContext";
import { hasRoundedCorners, insetBorder } from "../graphics/surfaces";
import { nativeImage } from "./nativeLayout";
import type { NativeViewHandle } from "./nativeViewHandle";

export interface ImageSource {
  readonly uri?: string;
  readonly width?: number;
  readonly height?: number;
  readonly scale?: number;
  /** Roku's Poster ignores headers with a development warning. */
  readonly headers?: Readonly<Record<string, string>>;
  /** Accepted for React Native source objects. */
  readonly bundle?: string;
  readonly method?: string;
  readonly body?: string;
  readonly cache?: "default" | "reload" | "force-cache" | "only-if-cached";
}
/** A source as React Native accepts it: a `{ uri }` object, a list of them, or a
 * `require` value. Static `require` values resolve to `{ uri, width, height }`
 * in Roku builds, so a bare asset number is only an error. */
export type ImageSourcePropType = ImageSource | readonly ImageSource[] | string | number | null;
export interface ImageLoadEvent {
  /** The size the Poster reported for the decoded bitmap. `url` is the old name of `uri`. */
  readonly source: {
    readonly url: string;
    readonly uri: string;
    readonly width: number;
    readonly height: number;
  };
  /** The React Native shape: `onLoad={(e) => e.nativeEvent.source}`. */
  readonly nativeEvent: {
    readonly source: { readonly uri: string; readonly width: number; readonly height: number };
  };
}
export interface ImageErrorEvent {
  /** The message; the same value as `nativeEvent.error`. */
  readonly error: string;
  readonly nativeEvent: { readonly error: string };
}
export interface ImageResolvedAssetSource {
  readonly uri: string;
  /** 0 when the source did not say. */
  readonly width: number;
  readonly height: number;
  readonly scale: number;
}
export interface ImageSize {
  readonly width: number;
  readonly height: number;
}
export interface ImageProps extends NativeElementProps {
  readonly source?: ImageSourcePropType;
  readonly src?: string;
  /** Accepted and ignored; Roku does not pick between candidate sizes. */
  readonly srcSet?: string;
  readonly width?: number;
  readonly height?: number;
  /** Used as the accessibility label when `accessibilityLabel` is not set. */
  readonly alt?: string;
  readonly contentFit?: "cover" | "contain" | "fill" | "none" | "scale-down";
  readonly resizeMode?: "cover" | "contain" | "stretch" | "center" | "repeat";
  readonly contentPosition?: string | object;
  /** Accepted and ignored; the Poster has no blur. */
  readonly blurRadius?: number;
  /** Multiplies the image color (the Poster's `blendColor`), so it matches a tint only for white or transparent artwork. */
  readonly tintColor?: string | number;
  readonly transition?: number;
  readonly recyclingKey?: string | null;
  /** Shown by the Poster while the image loads. `defaultSource` and `loadingIndicatorSource` do the same. */
  readonly placeholder?: ImageSourcePropType;
  readonly defaultSource?: ImageSourcePropType;
  readonly loadingIndicatorSource?: ImageSourcePropType;
  readonly placeholderContentFit?: string;
  readonly cachePolicy?: "none" | "disk" | "memory" | "memory-disk";
  readonly priority?: "low" | "normal" | "high";
  /** Accepted and ignored: fadeDuration, progressiveRenderingEnabled, crossOrigin, referrerPolicy, resizeMultiplier. */
  readonly fadeDuration?: number;
  readonly progressiveRenderingEnabled?: boolean;
  readonly crossOrigin?: "anonymous" | "use-credentials";
  readonly referrerPolicy?: string;
  /** Decode to the fitted frame before display. */
  readonly enforceEarlyResizing?: boolean;
  /** Set false to preserve the intrinsic bitmap. */
  readonly allowDownscaling?: boolean;
  readonly resizeMethod?: "auto" | "resize" | "scale" | "none";
  readonly resizeMultiplier?: number;
  readonly onLoadStart?: () => void;
  readonly onLoad?: (event: ImageLoadEvent) => void;
  readonly onDisplay?: () => void;
  readonly onLoadEnd?: () => void;
  readonly onError?: (event: ImageErrorEvent) => void;
  /** Accepted; the Poster reports no download progress, so it is never called. */
  readonly onProgress?: (event: {
    readonly nativeEvent: { readonly loaded: number; readonly total: number };
  }) => void;
}
const packagedImages = new Map<string, string>();
/** The bundler preserves source values for schema validation; only the image port resolves assets. */
export function registerPackagedImage(source: string, target: string): string {
  if (
    !source.startsWith("data:image/") ||
    !/^pkg:\/images\/asset-[a-f0-9]{24}\.(png|jpe?g)$/.test(target)
  )
    throw new RokuHostError("C08_IMAGE_ASSET", "Invalid packaged raster registration");
  packagedImages.set(source, target);
  return source;
}
const noAssetId =
  "Image sources require a resolved URI; numeric Metro asset IDs are not valid in the Roku bundle";
function unresolvedAsset(): null {
  // React Native draws nothing for a source it cannot resolve.
  degraded("C08_IMAGE_ASSET", `${noAssetId}; nothing is drawn for this image.`);
  return null;
}
function single(source: ImageSource | string | number | null | undefined): ImageSource | null {
  if (source == null) return null;
  if (typeof source === "string") return { uri: source };
  if (typeof source === "object" && !Array.isArray(source)) return source;
  return unresolvedAsset();
}

function usableUri(value: unknown): value is string {
  if (typeof value === "string" && value.trim().length > 0) return true;
  degraded(
    "C08_IMAGE_ASSET",
    "Skipping an image source without a non-empty URI. Supply a URI or a packaged image.",
    "C08_IMAGE_ASSET:uri",
  );
  return false;
}

function pixelLength(value: unknown): number {
  if (typeof value === "number") return value;
  return typeof value === "string" ? Number(value) : NaN;
}

/** Pick the nearest known pixel count, or the first usable URI without a size match. */
function pick(
  source: ImageSourcePropType | undefined,
  style?: { width?: unknown; height?: unknown },
): ImageSource | null {
  if (!Array.isArray(source)) return single(source as ImageSource | string | number | null);
  const width = pixelLength(style?.width);
  const height = pixelLength(style?.height);
  const wanted = width * height;
  const matchSize = width > 0 && height > 0 && Number.isFinite(wanted);
  let best: ImageSource | null = null;
  let distance = Infinity;
  for (const entry of source as readonly ImageSource[]) {
    if (!usableUri(entry?.uri)) continue;
    best ??= entry;
    if (!matchSize || entry.width == null || entry.height == null) continue;
    const w = pixelLength(entry.width);
    const h = pixelLength(entry.height);
    const area = w * h;
    if (!Number.isFinite(area) || w < 0 || h < 0) {
      degraded(
        "C08_IMAGE_ASSET",
        "Ignoring invalid image dimensions when choosing a source. Supply positive pixel sizes.",
        "C08_IMAGE_ASSET:size",
      );
      continue;
    }
    if (area === 0) continue;
    const delta = Math.abs(area - wanted);
    if (delta >= distance) continue;
    distance = delta;
    best = entry;
  }
  return best;
}
function ignoredHeaders(): void {
  degraded(
    "C08_IMAGE_HEADERS",
    "The Roku Poster cannot send request headers; the image is requested without them and may fail to load.",
  );
}
function posterSource(source: ImageSourcePropType | undefined, style: LayoutStyle) {
  const chosen = pick(source, style);
  if (chosen == null) return "";
  if (!usableUri(chosen.uri)) return "";
  // A Poster would issue a normal network load even for a cache-only request.
  // It cannot replace a request with a body or another method with a GET.
  if (/^https?:/i.test(chosen.uri.trim())) {
    if (chosen.cache === "only-if-cached") {
      const error = "Roku cannot check the image cache. Skipping a cache-only network image.";
      degraded("C08_IMAGE_CACHE", error, "image-cache-only");
      return { uri: chosen.uri, error };
    }
    const method = chosen.method ?? "GET";
    if (chosen.body || typeof method !== "string" || method.toUpperCase() !== "GET") {
      const error = "Roku can only load images with GET and no body. Skipping this request.";
      degraded("C08_IMAGE_LOAD", error, "image-request-method");
      return { uri: chosen.uri, error };
    }
    if (chosen.cache && chosen.cache !== "default")
      degraded(
        "C08_IMAGE_CACHE",
        "Roku controls image caching. The Poster uses its default cache policy.",
        "image-cache-policy",
      );
  }
  if (chosen.headers && Object.keys(chosen.headers).length) ignoredHeaders();
  return packagedImages.get(chosen.uri) ?? chosen.uri;
}
function imageError(message: string): ImageErrorEvent {
  return { error: message, nativeEvent: { error: message } };
}
const fittedImageLayout = Object.freeze({ ...plainImageLayout, limitImageDecode: true });
const modes = {
  cover: "scaleToZoom",
  contain: "scaleToFit",
  fill: "scaleToFill",
  none: "noScale",
  "scale-down": "limitSize",
} as const;

function isFit(value: unknown): value is keyof typeof modes {
  return typeof value === "string" && Object.hasOwn(modes, value);
}

function imageFit(props: ImageProps, style: LayoutStyle): keyof typeof modes {
  if (props.contentFit == null) {
    // React Native resolves objectFit before either form of resizeMode.
    if (isFit(style.objectFit))
      return style.objectFit === "scale-down" ? "contain" : style.objectFit;
    if (style.objectFit != null)
      degraded(
        "C08_IMAGE_FIT",
        "Ignoring an unknown objectFit. Using resizeMode or the default cover.",
        "C08_IMAGE_FIT:objectFit",
      );
    const mode = props.resizeMode ?? style.resizeMode ?? "cover";
    if (mode === "stretch") return "fill";
    if (mode === "repeat") {
      degraded(
        "C08_IMAGE_FIT",
        "Roku draws one image for repeat. Use a pre-tiled source to fill the frame.",
        "C08_IMAGE_FIT:repeat",
      );
      return "none";
    }
    if (mode === "center") return "none";
    if (isFit(mode)) return mode;
  } else if (isFit(props.contentFit)) return props.contentFit;
  degraded("C08_IMAGE_FIT", "Unknown image fit. Drawing the image with cover.");
  return "cover";
}

type ImageLoadSession = Readonly<
  Record<"bitmapWidth" | "bitmapHeight" | "loadStatus", (value: unknown) => void>
>;

const warnImageLoadListener = () =>
  warnOnce(
    "image-load-callback",
    "C08_IMAGE_CALLBACK",
    "An Image load callback failed. Remaining load and display notifications can still run.",
  );

function notifyImageLoadListener<Args extends unknown[]>(
  listener: ((...args: Args) => void) | undefined,
  ...args: Args
): void {
  if (!listener) return;
  try {
    const result: unknown = listener(...args);
    if (result != null && (typeof result === "object" || typeof result === "function"))
      void Promise.resolve(result).catch(warnImageLoadListener);
  } catch {
    warnImageLoadListener();
  }
}

function observedPixels(value: unknown): number {
  if (value == null || value === "") return 0;
  const pixels = pixelLength(value);
  if (Number.isSafeInteger(pixels) && pixels >= 0) return pixels;
  warnOnce(
    "invalid-poster-size",
    "C08_IMAGE_LOAD",
    "Ignoring an invalid Poster dimension. Waiting for a positive pixel size.",
  );
  return 0;
}

function createImageLoadSession(
  source: string,
  currentProps: (session: ImageLoadSession) => ImageProps | undefined,
): ImageLoadSession {
  let width = 0,
    height = 0,
    ready = false,
    loaded = false,
    failed = false,
    started = false;
  const finish = (props: ImageProps) => {
    if (!ready || loaded || failed || !(width > 0 && height > 0) || !currentProps(session)) return;
    loaded = true;
    notifyImageLoadListener(props.onLoad, {
      source: { url: source, uri: source, width, height },
      nativeEvent: { source: { uri: source, width, height } },
    });
    if (!currentProps(session)) return;
    // Poster readiness is a loaded renderable raster, not a physical frame acknowledgement.
    notifyImageLoadListener(props.onDisplay);
    if (!currentProps(session)) return;
    notifyImageLoadListener(props.onLoadEnd);
  };
  const session: ImageLoadSession = Object.freeze({
    bitmapWidth(value) {
      const props = currentProps(session);
      if (!props || loaded || failed) return;
      width = observedPixels(value);
      finish(props);
    },
    bitmapHeight(value) {
      const props = currentProps(session);
      if (!props || loaded || failed) return;
      height = observedPixels(value);
      finish(props);
    },
    loadStatus(value) {
      const props = currentProps(session);
      if (!props || loaded || failed) return;
      if (value === "loading" && !started) {
        started = true;
        notifyImageLoadListener(props.onLoadStart);
      } else if (value === "ready") {
        ready = true;
        finish(props);
      } else if (value === "failed") {
        failed = true;
        notifyImageLoadListener(
          props.onError,
          imageError(`Native Poster failed to load ${source}`),
        );
        if (currentProps(session)) notifyImageLoadListener(props.onLoadEnd);
      }
    },
  });
  return session;
}

function sizedSource(source: ImageSourcePropType | undefined): ImageSource | undefined {
  if (!source || typeof source !== "object") return;
  if ("uri" in source) return source;
  if (Array.isArray(source) && source.length === 1) return source[0];
}

declare const __DEV__: boolean;
const ImageComponent = forwardRef<NativeViewHandle, ImageProps>((props, ref) => {
  const { width, height, alt } = props;
  const descriptor = sizedSource(props.src ?? props.source);
  const sourceWidth = descriptor?.width;
  const sourceHeight = descriptor?.height;
  const style = useMemo<NativeStyle>(() => {
    if (width == null && height == null && sourceWidth == null && sourceHeight == null)
      return props.style;
    const authored = flattenStyle(props.style);
    const fill = authored?.position === "absolute" ? absoluteFillAxes(authored) : undefined;
    const w = fill?.width ? width : (sourceWidth ?? width);
    const h = fill?.height ? height : (sourceHeight ?? height);
    return { ...(w != null && { width: w }), ...(h != null && { height: h }), ...authored };
  }, [width, height, sourceWidth, sourceHeight, props.style]);
  const element = useElement(
      { ...props, style, accessibilityLabel: props.accessibilityLabel ?? alt },
      ref,
    ),
    host = useNativeHost(),
    request = posterSource(props.src ?? props.source, element.style),
    source = typeof request === "string" ? request : "",
    placeholder = posterSource(
      props.placeholder ?? props.defaultSource ?? props.loadingIndicatorSource,
      element.style,
    ),
    tint = props.tintColor ?? element.style.tintColor;
  if (typeof __DEV__ !== "undefined" && __DEV__) warnIgnoredProps("Image", props, element.style);
  const rounded = hasRoundedCorners(element.style),
    border = rounded ? insetBorder(element.style) : 0;
  if (props.transition)
    degraded(
      "C08_IMAGE_TRANSITION",
      "Image transition is not drawn; the image appears without a fade.",
    );
  if (
    props.contentPosition != null &&
    props.contentPosition !== "center" &&
    props.contentPosition !== "50% 50%"
  )
    degraded(
      "C08_IMAGE_POSITION",
      "Only centered image positioning is drawn; the image is centered instead.",
    );
  const fit = imageFit(props, element.style);
  const bounds = host.graphics?.textureBounds;
  const compactUI =
    !!bounds && (bounds.width < host.viewport.width || bounds.height < host.viewport.height);
  const limitDecode =
    compactUI ||
    (fit !== "none" &&
      props.allowDownscaling !== false &&
      (props.resizeMethod === "resize" ||
        (props.enforceEarlyResizing === true &&
          fit !== "fill" &&
          props.resizeMethod !== "none" &&
          props.resizeMethod !== "scale")));
  const resourceKey = JSON.stringify([props.recyclingKey ?? "", request]);
  const rejection = typeof request === "string" ? undefined : request.error;
  const live = useRef(false);
  const committed = useRef<{
    props: ImageProps;
    session: ImageLoadSession;
    rejected?: boolean;
  } | null>(null);
  // The Poster key and event lifetime change together. Pending React renders
  // keep the prior mounted Poster and its committed callbacks authoritative.
  const session = useMemo(
    () =>
      createImageLoadSession(source, (current) =>
        live.current && host.active && committed.current?.session === current
          ? committed.current.props
          : undefined,
      ),
    [host, resourceKey, source],
  );
  useInsertionEffect(() => {
    if (committed.current?.session === session) committed.current.props = props;
    else committed.current = { props, session };
  }, [props, session]);
  useLayoutEffect(() => {
    live.current = true;
    const current = committed.current;
    if (rejection && current && !current.rejected && host.active) {
      current.rejected = true;
      notifyImageLoadListener(current.props.onError, imageError(rejection));
      if (live.current && host.active && committed.current?.session === session)
        notifyImageLoadListener(current.props.onLoadEnd);
    }
    return () => {
      live.current = false;
    };
  }, [host, rejection, session]);
  // A plain image needs no bridge traffic for load status or dimensions.
  // Keep the session keyed to the resource, so changing listeners does not
  // replace its Poster or split an in-flight set of observations.
  const events =
    props.onLoadStart || props.onLoad || props.onDisplay || props.onError || props.onLoadEnd
      ? session
      : undefined;
  const paint = background(element.style, host.graphics);
  const posterFields = source
    ? {
        // The field planner fills in the bounds before uri starts decoding.
        ...(limitDecode ? { loadWidth: 0, loadHeight: 0 } : {}),
        loadDisplayMode: compactUI && fit === "none" ? "limitSize" : modes[fit],
        loadingBitmapUri: typeof placeholder === "string" ? placeholder : "",
        ...(tint != null && { blendColor: rokuColor(tint) }),
        shaderCompatible: rounded,
        uri: source,
      }
    : undefined;
  if (
    posterFields &&
    !paint.length &&
    !rounded &&
    ref == null &&
    props.nativeID == null &&
    props.testID == null &&
    props.accessible == null &&
    props.accessibilityRole == null &&
    element.layout.accessibilityLabel == null &&
    !element.layout.onLayout &&
    !element.layout.focusable &&
    !element.layout.focusEvents &&
    !element.layout.focusTargets &&
    typeof element.style.width === "number" &&
    typeof element.style.height === "number" &&
    element.style.transform == null &&
    element.style.overflow == null &&
    element.style.opacity == null
  ) {
    // A square image without separate paint can carry its Yoga box and
    // placement on the Poster. The source key still owns the decode lifetime.
    return createElement("poster", {
      key: resourceKey,
      fields: generatedSceneFields(posterFields),
      layout: limitDecode ? { ...element.layout, limitImageDecode: true } : element.layout,
      events,
    } satisfies SceneElementProps & { key: string });
  }
  return createElement(
    "group",
    { fields: element.fields, layout: element.layout },
    ...paint,
    posterFields
      ? createElement(
          "poster",
          {
            key: resourceKey,
            fields: generatedSceneFields(posterFields),
            layout: rounded
              ? { decoration: "surface", border, limitImageDecode: limitDecode }
              : limitDecode
                ? fittedImageLayout
                : plainImageLayout,
            events,
          } satisfies SceneElementProps & { key: string },
          rounded
            ? createElement("effect", {
                fields: { borderWidth: 0 },
                layout: {
                  resource: true,
                  radiusStyle: element.style,
                  insetBorder: border,
                },
              })
            : null,
        )
      : null,
  );
});
ImageComponent.displayName = "RokuImage";
type SizeSuccess = (width: number, height: number) => void;
function loadSize(url: string, purpose?: "prefetch"): Promise<ImageSize> {
  const probe = currentImageProbe();
  if (typeof url !== "string" || !url.trim()) {
    if (purpose === "prefetch")
      warnOnce(
        "invalid-prefetch-uri",
        "C08_IMAGE_ASSET",
        "Image.prefetch needs a non-empty URI for each image. Returning false.",
      );
    return Promise.reject(new RokuHostError("C08_IMAGE_ASSET", "Image needs a non-empty URI"));
  }
  if (!probe)
    return Promise.reject(
      new RokuHostError(
        "C08_IMAGE_NO_ROOT",
        "Loading an image outside a screen needs a mounted Roku native root",
      ),
    );
  return probe.load(packagedImages.get(url) ?? url, purpose);
}
function warnSizeFailure() {
  warnOnce(
    "image-size-failed",
    "C08_IMAGE_LOAD",
    "Image.getSize failed. Pass a failure callback to handle the error.",
  );
}
function answerSize(
  promise: Promise<ImageSize>,
  success?: SizeSuccess,
  failure?: (error: unknown) => void,
): Promise<ImageSize> | void {
  if (typeof success !== "function") return promise;
  void promise
    .then(({ width, height }) => success(width, height), failure ?? warnSizeFailure)
    .catch(() =>
      warnOnce(
        "image-size-callback",
        "C08_IMAGE_CALLBACK",
        "An Image size callback failed. The original image load result is unchanged.",
      ),
    );
}
async function prefetch(urls: string | readonly string[], _policy?: unknown): Promise<boolean> {
  const list = Array.isArray(urls) ? urls : [urls];
  if (!list.length) return false;
  // Success means each image loaded and decoded on the device. Any failure gives false.
  const results = await Promise.allSettled(Array.from(list, (url) => loadSize(url, "prefetch")));
  return results.every((result) => result.status === "fulfilled");
}
function warnImageCache() {
  warnOnce(
    "image-cache",
    "C08_IMAGE_CACHE",
    "Roku cannot inspect or clear the image cache. Queries return no entries and clears " +
      "return false. Use onLoad to observe a loaded image.",
  );
}
function resolveAssetSource(source: null | undefined): null;
function resolveAssetSource(source: NonNullable<ImageSourcePropType>): ImageResolvedAssetSource;
function resolveAssetSource(
  source: ImageSourcePropType | undefined,
): ImageResolvedAssetSource | null;
function resolveAssetSource(source: ImageSourcePropType | undefined) {
  const chosen = pick(source);
  if (!chosen && !Array.isArray(source)) return null;
  // Callers read .uri directly from a descriptor or list. An empty URI
  // represents no drawable candidate, just as it does for the Poster.
  const address = chosen?.uri;
  return {
    uri: usableUri(address) ? (packagedImages.get(address) ?? address) : "",
    width: chosen?.width ?? 0,
    height: chosen?.height ?? 0,
    scale: chosen?.scale ?? 1,
  };
}
export const Image = Object.assign(ImageComponent, {
  [nativeImage]: true,
  /** Loads the image on the device and reports the size of the decoded bitmap. */
  getSize(
    url: string,
    success?: SizeSuccess,
    failure?: (error: unknown) => void,
  ): Promise<ImageSize> | void {
    return answerSize(loadSize(url), success, failure);
  },
  /** Roku cannot send request headers, so `headers` are ignored with one development warning; it is `getSize`. */
  getSizeWithHeaders(
    url: string,
    headers?: Readonly<Record<string, string>>,
    success?: SizeSuccess,
    failure?: (error: unknown) => void,
  ): Promise<ImageSize> | void {
    if (headers && Object.keys(headers).length) ignoredHeaders();
    return answerSize(loadSize(url), success, failure);
  },
  /** True when every image loaded on the device; false when one failed or no screen is mounted. */
  prefetch,
  prefetchWithMetadata: (url: string, _queryRootName?: string, _rootTag?: number) => prefetch(url),
  /** Roku cannot say what its image cache holds, so this always resolves `{}`. */
  queryCache: async (
    _urls: readonly string[],
  ): Promise<Record<string, "memory" | "disk" | "disk/memory">> => {
    if (_urls?.length) warnImageCache();
    return {};
  },
  resolveAssetSource,
  // No positive cache claim is made without a corresponding native capability.
  /** @deprecated Use the installed image library for cache operations. */
  clearMemoryCache: async (): Promise<boolean> => {
    warnImageCache();
    return false;
  },
  /** @deprecated Use the installed image library for cache operations. */
  clearDiskCache: async (): Promise<boolean> => {
    warnImageCache();
    return false;
  },
});
/** @deprecated In React Native 0.88. Compose an Image and its overlay inside a View. */
export const ImageBackground = forwardRef<
  NativeViewHandle,
  ImageProps & {
    readonly imageRef?: Ref<NativeViewHandle>;
    readonly imageStyle?: ImageProps["style"];
  }
>(({ imageRef, imageStyle, ...props }, ref) =>
  createElement(
    View,
    { style: props.style, ref },
    createElement(Image, {
      ...props,
      children: undefined,
      ref: imageRef,
      style: [{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }, imageStyle],
    }),
    props.children,
  ),
);
ImageBackground.displayName = "RokuImageBackground";
