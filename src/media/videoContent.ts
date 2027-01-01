import type { SceneVideoSource } from "./SceneGraphVideo";
import { RokuHostError } from "../scene/sceneGraph.types";

/** A sideloaded caption track. TrackName is the file address, not an in-stream ID. */
export interface SceneSubtitleTrack {
  /** ISO 639-2/B language code. */
  readonly Language: string;
  readonly Description: string;
  readonly TrackName: string;
}

/** The native license agent handles both the challenge and the response. */
export interface SceneDrmParams {
  readonly keySystem: "widevine" | "playready";
  readonly licenseServerURL: string;
}

export function videoAddress(value: unknown): value is string {
  return (
    typeof value === "string" && /^(?:https?:\/\/[^/?#\s\0]+|pkg:\/[^/\s\0])[^\s\0]*$/i.test(value)
  );
}

export function videoContentError(source: SceneVideoSource): RokuHostError | undefined {
  const { subtitleTracks, minBandwidth, maxBandwidth } = source;
  const drm = source.drmParams;
  if (
    drm !== undefined &&
    (!drm ||
      (drm.keySystem !== "widevine" && drm.keySystem !== "playready") ||
      !videoAddress(drm.licenseServerURL) ||
      !/^https?:\/\//i.test(drm.licenseServerURL))
  ) {
    return new RokuHostError(
      "C30_VIDEO_DRM",
      "Expected a supported key system and an HTTP(S) license server",
    );
  }
  const invalidBandwidth = (value: number | undefined) =>
    value !== undefined && (!Number.isInteger(value) || value < 1 || value > 2147483647);
  if (
    invalidBandwidth(minBandwidth) ||
    invalidBandwidth(maxBandwidth) ||
    (minBandwidth !== undefined && maxBandwidth !== undefined && minBandwidth >= maxBandwidth)
  )
    return new RokuHostError(
      "C30_VIDEO_BANDWIDTH",
      "Expected positive integer kbps with minBandwidth below maxBandwidth",
    );
  if (
    subtitleTracks !== undefined &&
    (!Array.isArray(subtitleTracks) ||
      subtitleTracks.some(
        (track) =>
          !track ||
          typeof track.Language !== "string" ||
          !/^[a-z]{3}$/i.test(track.Language) ||
          typeof track.Description !== "string" ||
          !track.Description.trim() ||
          !videoAddress(track.TrackName),
      ))
  )
    return new RokuHostError("C30_VIDEO_SUBTITLES", "Invalid sideloaded subtitle metadata");
  return undefined;
}

// Rebuild each record explicitly. Extra application keys must never become
// native content fields, even when the caller is untyped JavaScript.
export function videoContentFields(source: SceneVideoSource) {
  const { subtitleTracks, minBandwidth, maxBandwidth } = source;
  return {
    ...(source.drmParams
      ? {
          drmParams: {
            keySystem: source.drmParams.keySystem,
            licenseServerURL: source.drmParams.licenseServerURL,
          },
        }
      : {}),
    ...(subtitleTracks?.length
      ? {
          subtitleTracks: subtitleTracks.map(({ Language, Description, TrackName }) => ({
            Language,
            Description,
            TrackName,
          })),
        }
      : {}),
    ...(minBandwidth === undefined ? {} : { minBandwidth }),
    ...(maxBandwidth === undefined ? {} : { maxBandwidth }),
  };
}
