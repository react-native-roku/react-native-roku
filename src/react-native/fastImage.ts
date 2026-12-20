import { createElement, forwardRef } from "react";
import { Image, type ImageErrorEvent, type ImageLoadEvent, type ImageProps } from "./image";
import type { NativeViewHandle } from "./nativeViewHandle";

/**
 * `react-native-fast-image` on Roku: `FastImage` draws through the same Poster
 * as `Image`, which caches on the device itself. `priority` and `cache` are
 * accepted and ignored; `preload` loads each image on the device.
 */
const resizeMode = Object.freeze({
  contain: "contain",
  cover: "cover",
  stretch: "stretch",
  center: "center",
} as const);
const priority = Object.freeze({ low: "low", normal: "normal", high: "high" } as const);
const cacheControl = Object.freeze({
  immutable: "immutable",
  web: "web",
  cacheOnly: "cacheOnly",
} as const);

export interface FastImageSource {
  readonly uri?: string;
  /** Roku's Poster cannot send headers: a source that sets them fails like `Image`. */
  readonly headers?: Readonly<Record<string, string>>;
  readonly priority?: string;
  readonly cache?: string;
}
export interface FastImageProps extends Omit<
  ImageProps,
  "source" | "onLoad" | "onError" | "resizeMode" | "defaultSource"
> {
  readonly source?: FastImageSource | number | string | null;
  readonly defaultSource?: FastImageSource | number | string | null;
  readonly resizeMode?: "contain" | "cover" | "stretch" | "center";
  readonly onLoad?: (event: {
    readonly nativeEvent: { readonly width: number; readonly height: number };
  }) => void;
  readonly onError?: () => void;
  /** Accepted: on Roku the error is reported through `onError` only. */
  readonly fallback?: boolean;
}

const plainSource = (source: FastImageProps["source"]) =>
  source && typeof source === "object"
    ? { uri: source.uri, ...(source.headers ? { headers: source.headers } : {}) }
    : source;

const FastImageComponent = forwardRef<NativeViewHandle, FastImageProps>(
  ({ source, defaultSource, onLoad, onError, fallback: _fallback, ...props }, ref) =>
    createElement(Image, {
      ...props,
      ref,
      source: plainSource(source) as ImageProps["source"],
      ...(defaultSource == null
        ? {}
        : { defaultSource: plainSource(defaultSource) as ImageProps["defaultSource"] }),
      ...(onLoad
        ? {
            onLoad: (event: ImageLoadEvent) =>
              onLoad({
                nativeEvent: {
                  width: event.nativeEvent.source.width,
                  height: event.nativeEvent.source.height,
                },
              }),
          }
        : {}),
      ...(onError ? { onError: (_event: ImageErrorEvent) => onError() } : {}),
    }),
);
FastImageComponent.displayName = "FastImage";

/** Loads each image on the device; resolves when all have finished. */
async function preload(sources: readonly FastImageSource[]): Promise<void> {
  const uris = sources.map((source) => source.uri).filter((uri): uri is string => !!uri);
  if (uris.length) await Image.prefetch(uris);
}
/** Roku owns its image cache; these resolve without doing anything. */
const clearMemoryCache = (): Promise<void> => Promise.resolve();
const clearDiskCache = (): Promise<void> => Promise.resolve();

const FastImage = Object.assign(FastImageComponent, {
  resizeMode,
  priority,
  cacheControl,
  preload,
  clearMemoryCache,
  clearDiskCache,
});
export default FastImage;

export * from "../compatibility/fastImage";
