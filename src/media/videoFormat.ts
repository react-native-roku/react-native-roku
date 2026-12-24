import type { SceneVideoSource } from "./SceneGraphVideo";
type VideoFormat = SceneVideoSource["format"];

const formatNames: Readonly<Record<string, VideoFormat>> = {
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
export function resolveVideoFormat(
  uri: string,
  type?: string,
  fallback?: VideoFormat,
): VideoFormat | undefined {
  if (typeof uri !== "string") return undefined;
  if (type != null && typeof type !== "string") return undefined;
  const declared = type?.split(";", 1)[0]?.trim().toLowerCase();
  if (declared && declared !== "auto")
    return Object.hasOwn(formatNames, declared) ? formatNames[declared] : undefined;
  const path = uri.replace(/[?#].*$/, "").toLowerCase();
  if (/\.ism(?:l)?\/manifest\/?$/.test(path)) return "ism";
  const extension = /\.([a-z0-9]+)$/.exec(path)?.[1];
  return extension && Object.hasOwn(formatNames, extension) ? formatNames[extension] : fallback;
}
