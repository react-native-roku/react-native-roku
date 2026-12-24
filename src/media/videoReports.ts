import type { VideoObservation, VideoSnapshot, VideoState } from "./videoSession";
import type { NativeVideoErrorDetails } from "./videoErrorDetails";

/** Derive state changes for one source. This never filters the raw observation stream. */
export function createVideoStateTracker() {
  let previous: VideoState = "none";
  let ended = false;
  return (state: VideoState) => {
    const playing = state === "playing";
    const buffering = state === "buffering";
    const playingChanged = playing !== (previous === "playing");
    const bufferingChanged = buffering !== (previous === "buffering");
    const finished = state === "finished" && !ended;
    if (playing) ended = false;
    else if (finished) ended = true;
    previous = state;
    return { playing, buffering, playingChanged, bufferingChanged, finished };
  };
}

export interface SceneVideoTrack {
  readonly id: string;
  readonly language?: string;
  readonly title?: string;
  readonly format?: string;
}

/** Read only the fields needed for display and selection. IDs are opaque. */
export function videoTracks(
  kind: "audio" | "subtitle",
  value: unknown,
): readonly SceneVideoTrack[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown) => {
    if (!entry || typeof entry !== "object") return [];
    const track = entry as Record<string, unknown>;
    const id = kind === "audio" ? track.Track : track.TrackName;
    if (typeof id !== "string" || !id) return [];
    const language = track.Language;
    const title = kind === "audio" ? track.Name : track.Description;
    const format = kind === "audio" ? track.Format : undefined;
    return [
      {
        id,
        ...(typeof language === "string" && language ? { language } : {}),
        ...(typeof title === "string" && title ? { title } : {}),
        ...(typeof format === "string" && format ? { format } : {}),
      },
    ];
  });
}

/** A decoder can be ready before a duration or first position is available. */
export function videoReady({ snapshot, kind }: VideoObservation): boolean {
  return snapshot.state === "playing" || snapshot.state === "paused" || kind === "frame";
}

/** A positive-duration stream can finish without ever showing a frame. */
export function videoEndedBeforePlayback(snapshot: VideoSnapshot): boolean {
  return (
    snapshot.state === "finished" &&
    snapshot.renderedPosition === undefined &&
    (snapshot.position ?? 0) === 0 &&
    (snapshot.duration ?? 0) > 0
  );
}

/**
 * For observers that need one terminal failure per source. Roku updates state,
 * errorCode and errorInfo separately. Preserve the immediate state change while
 * waiting one turn for the remaining bounded fields. Retire with the source.
 */
export function createVideoFailureReporter(
  report: (details: NativeVideoErrorDetails | undefined) => void,
  defer: (run: () => void) => void = (run) => void setTimeout(run, 0),
) {
  let details: NativeVideoErrorDetails | undefined;
  let failed = false;
  let retired = false;
  return {
    observe(event: VideoObservation) {
      if (retired || (event.kind !== "error" && event.kind !== "error-details")) return;
      details = event.snapshot.error ?? details;
      if (failed || event.kind !== "error") return;
      failed = true;
      defer(() => {
        if (!retired) report(details);
      });
    },
    retire() {
      retired = true;
    },
  };
}

export interface SceneBufferingStatus {
  readonly percentage?: number;
  readonly prebufferDone?: boolean;
  /** Native prebuffer start in seconds. Does not establish a rendered frame. */
  readonly actualStart?: number;
}

export function videoBufferingStatus(value: unknown): SceneBufferingStatus | undefined {
  if (!value || typeof value !== "object") return;
  const { percentage, prebufferDone, actualStart } = value as Record<string, unknown>;
  const status = {
    ...(typeof percentage === "number" &&
    Number.isInteger(percentage) &&
    percentage >= 0 &&
    percentage <= 100
      ? { percentage }
      : {}),
    ...(typeof prebufferDone === "boolean" ? { prebufferDone } : {}),
    ...(prebufferDone === true &&
    typeof actualStart === "number" &&
    Number.isFinite(actualStart) &&
    actualStart >= 0
      ? { actualStart }
      : {}),
  };
  return Object.keys(status).length ? status : undefined;
}
