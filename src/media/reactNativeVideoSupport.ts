import type { SceneVideoSource } from "./SceneGraphVideo";

declare const __DEV__: boolean;

const warned = new Set<string>();
export function warnOnce(key: string, message: string) {
  if (typeof __DEV__ === "undefined" || !__DEV__ || warned.has(key)) return;
  warned.add(key);
  console.warn(`react-native-video on Roku: ${message}`);
}
/** Test hook: forget which warnings were shown. */
export function resetVideoWarnings() {
  warned.clear();
}

const formatNames: Readonly<Record<string, SceneVideoSource["format"]>> = {
  m3u8: "hls",
  hls: "hls",
  "application/x-mpegurl": "hls",
  "application/vnd.apple.mpegurl": "hls",
  mpd: "dash",
  dash: "dash",
  "application/dash+xml": "dash",
  ism: "ism",
  ss: "ism",
  "application/vnd.ms-sstr+xml": "ism",
  mp4: "mp4",
  m4v: "mp4",
  mov: "mp4",
  "video/mp4": "mp4",
  "video/quicktime": "mp4",
  mkv: "mkv",
  "video/x-matroska": "mkv",
};
/** The Roku stream format from `type`, else from the address's extension. */
export function videoFormat(uri: string, type?: string): SceneVideoSource["format"] | undefined {
  if (type) return formatNames[type.toLowerCase()];
  const path = uri.replace(/[?#].*$/, "").toLowerCase();
  if (/\.ism(?:l)?\/manifest$/.test(path)) return "ism";
  const extension = /\.([a-z0-9]+)$/.exec(path)?.[1];
  return extension ? formatNames[extension] : undefined;
}
