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
/** Resolve a declared stream type or infer the format of the media address. */
export function resolveRokuVideoFormat(
  uri: string,
  type?: string,
  fallback?: SceneVideoSource["format"],
): SceneVideoSource["format"] | undefined {
  if (type != null && typeof type !== "string") return undefined;
  const declared = type?.split(";", 1)[0].trim().toLowerCase();
  if (declared && declared !== "auto")
    return Object.hasOwn(formatNames, declared) ? formatNames[declared] : undefined;
  const path = uri.replace(/[?#].*$/, "").toLowerCase();
  if (/\.ism(?:l)?\/manifest\/?$/.test(path)) return "ism";
  const extension = /\.([a-z0-9]+)$/.exec(path)?.[1];
  return extension && Object.hasOwn(formatNames, extension) ? formatNames[extension] : fallback;
}

/** Roku reports three-letter language codes, including bibliographic variants. */
export function audioLanguageMatches(native: string | undefined, requested: string) {
  if (!native || !requested) return false;
  if (native.toLowerCase() === requested) return true;
  try {
    return new Intl.Locale(native).language === new Intl.Locale(requested).language;
  } catch {
    const first = native.toLowerCase().split("-")[0];
    const second = requested.split("-")[0];
    return first === second || (second.length === 2 && first.startsWith(second));
  }
}
