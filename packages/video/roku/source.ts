/**
 * Turns the `src` object the library's JavaScript sends to its native view into
 * what a Roku Video node can play. Pure logic, no React, so it runs under
 * `node --test`.
 */
import { warnOnce } from "./warn.ts";

export type RokuFormat = "hls" | "dash" | "mp4" | "mkv" | "ism";

/** The part of `VideoSrc` (src/specs/VideoNativeComponent.ts) this file reads. */
export interface NativeSrc {
  readonly uri?: string;
  readonly type?: string;
  readonly requestHeaders?: ReadonlyArray<{ readonly key: string; readonly value: string }>;
  /** Milliseconds; the library sends -1 when none was asked for. */
  readonly startPosition?: number;
  readonly drm?: object;
  readonly textTracks?: readonly object[];
  readonly ad?: object;
  readonly cropStart?: number;
  readonly cropEnd?: number;
  readonly [other: string]: unknown;
}

/** What a Roku Video node plays; the same shape `SceneGraphVideo` takes as `source`. */
export interface RokuSource {
  readonly uri: string;
  readonly format: RokuFormat;
  readonly headers?: Readonly<Record<string, string>>;
  /** Seconds. */
  readonly startPosition?: number;
}

export type ResolvedSource =
  | { readonly kind: "empty" }
  | {
      readonly kind: "error";
      /** A short stable code, reported as `errorCode` in `onVideoError`. */
      readonly code: string;
      readonly message: string;
    }
  | {
      readonly kind: "ready";
      readonly source: RokuSource;
      readonly uri: string;
      readonly type: string;
      readonly isNetwork: boolean;
    };

const formatNames: Readonly<Record<string, RokuFormat>> = {
  m3u8: "hls",
  hls: "hls",
  "application/x-mpegurl": "hls",
  "audio/mpegurl": "hls",
  "audio/x-mpegurl": "hls",
  "application/vnd.apple.mpegurl": "hls",
  mpd: "dash",
  dash: "dash",
  "application/dash+xml": "dash",
  ism: "ism",
  isml: "ism",
  ss: "ism",
  "application/vnd.ms-sstr+xml": "ism",
  mp4: "mp4",
  m4v: "mp4",
  "video/x-m4v": "mp4",
  mov: "mp4",
  "video/mp4": "mp4",
  "video/quicktime": "mp4",
  mkv: "mkv",
  "video/x-matroska": "mkv",
};

/**
 * The stream format a Roku Video node needs. A declared `type` wins; without
 * one the format comes from the end of the address. Returns `undefined` when
 * the type is one Roku cannot play or the address does not say.
 */
export function resolveRokuFormat(uri: string, type?: string): RokuFormat | undefined {
  if (type != null && typeof type !== "string") return undefined;
  const declared = type?.split(";", 1)[0]?.trim().toLowerCase();
  if (declared && declared !== "auto")
    return Object.hasOwn(formatNames, declared) ? formatNames[declared] : undefined;
  const path = uri.replace(/[?#].*$/, "").toLowerCase();
  if (/\.ism(?:l)?\/manifest\/?$/.test(path)) return "ism";
  const extension = /\.([a-z0-9]+)$/.exec(path)?.[1];
  return extension && Object.hasOwn(formatNames, extension) ? formatNames[extension] : undefined;
}

/**
 * True when a header name or value would be refused by the Video node: a name
 * outside HTTP's token characters, or a value with a line break. The Video
 * element throws while rendering for these, so they are caught here first.
 */
export function invalidHeader(name: string, value: unknown): boolean {
  return !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) || /[\r\n]/.test(String(value));
}

const fail = (code: string, message: string): ResolvedSource => ({ kind: "error", code, message });

/**
 * Decides what the native view does with the library's `src`: nothing (no
 * address), report an error (content Roku cannot play), or play.
 */
export function resolveSource(src: NativeSrc | null | undefined): ResolvedSource {
  if (src == null) return { kind: "empty" };
  const uri = src.uri;
  if (uri == null || uri === "") return { kind: "empty" };
  if (src.drm && Object.keys(src.drm).length > 0)
    return fail("C30_VIDEO_DRM", "DRM playback is not available on Roku through this library");
  if (typeof uri !== "string" || !/^(https?|pkg):\//i.test(uri))
    return fail("C30_VIDEO_URI", "Video requires an HTTP or packaged (pkg:/) address on Roku");
  const type = typeof src.type === "string" ? src.type : "";
  const format = resolveRokuFormat(uri, type);
  if (!format)
    return fail(
      "C30_VIDEO_FORMAT",
      type && type !== "auto"
        ? `Roku cannot play the stream type "${type}"; use m3u8, mpd, mp4, mkv or ism`
        : "The stream format is not in the address; set source.type to m3u8, mpd, mp4, mkv or ism",
    );
  const entries: Array<readonly [string, string]> = [];
  for (const item of Array.isArray(src.requestHeaders) ? src.requestHeaders : []) {
    if (!item || typeof item.key !== "string") continue;
    if (invalidHeader(item.key, item.value))
      return fail("C30_VIDEO_HEADER", "Invalid media request header");
    entries.push([item.key.toLowerCase(), String(item.value)]);
  }
  entries.sort(([a], [b]) => (a === b ? 0 : a < b ? -1 : 1));
  const headers = Object.fromEntries(entries);
  const start = src.startPosition;
  if (src.textTracks?.length)
    warnOnce("text-tracks", "side-loaded text tracks are not shown; use tracks inside the stream");
  if (src.ad && Object.keys(src.ad).length > 0)
    warnOnce("ads", "ad insertion is not available; the stream plays without ads");
  if ((src.cropStart ?? 0) > 0 || (src.cropEnd ?? 0) > 0)
    warnOnce("crop", "cropStart and cropEnd are ignored; the whole stream plays");
  return {
    kind: "ready",
    uri,
    type,
    isNetwork: /^https?:/i.test(uri),
    source: {
      uri,
      format,
      ...(entries.length ? { headers } : {}),
      // The library sends -1 for "no start position"; a start is in milliseconds.
      ...(typeof start === "number" && Number.isFinite(start) && start >= 0
        ? { startPosition: start / 1000 }
        : {}),
    },
  };
}

/**
 * Two sources with the same identity play the same content, so changing only
 * incidental fields (metadata, buffer settings) keeps the running stream.
 */
export function sourceIdentity(resolved: ResolvedSource): string {
  return resolved.kind === "ready"
    ? JSON.stringify(resolved.source)
    : resolved.kind === "error"
      ? `error:${resolved.code}:${resolved.message}`
      : "";
}

/**
 * `setSourceCmd` replaces the source until the app's own `src` prop changes.
 * `declared` is the identity of the `src` prop when the override was made.
 */
export interface SourceOverride {
  readonly declared: string;
  readonly src: NativeSrc | null | undefined;
}
export function effectiveSrc(
  declaredSrc: NativeSrc | null | undefined,
  override: SourceOverride | undefined,
): NativeSrc | null | undefined {
  return override && override.declared === sourceIdentity(resolveSource(declaredSrc))
    ? override.src
    : declaredSrc;
}
