import type { SceneGraphVideoRef } from "react-native-roku/media";
import type { NativeVideoErrorDetails, VideoSnapshot } from "react-native-roku/primitives";

export function isPlayPausePress(event: {
  eventType: string;
  eventKeyAction: 0 | 1;
  repeat: boolean;
}) {
  return event.eventType === "playPause" && event.eventKeyAction === 0 && !event.repeat;
}

export function togglePause(
  video: Pick<SceneGraphVideoRef, "pause" | "resume"> | null,
  paused: boolean,
) {
  if (!video) return undefined;
  try {
    if (paused) video.resume();
    else video.pause();
    return !paused;
  } catch {
    // A mounted player can refuse the write before onError runs.
    return undefined;
  }
}

function playbackFailure(category: NativeVideoErrorDetails["category"]) {
  switch (category) {
    case "http":
      return "Playback failed. Check the server address and clip path.";
    case "mediaerror":
      return "Playback failed. Check the clip format.";
    case "drm":
      return "Playback failed. Use an unprotected test clip.";
    default:
      return "Playback failed. Retry or choose another episode.";
  }
}

export function transport(
  snapshot: VideoSnapshot | undefined,
  paused: boolean,
  commandFailed: boolean,
) {
  if (commandFailed || snapshot?.state === "error") {
    const status = commandFailed
      ? "Video control failed. Retry to restart the clip."
      : playbackFailure(snapshot?.error?.category);
    return { status, action: "Retry", restart: true };
  }
  if (snapshot?.state === "finished" || snapshot?.state === "stopped") {
    return { status: snapshot.state, action: "Replay", restart: true };
  }

  const position = snapshot?.position;
  const state = snapshot?.state ?? "Waiting for video";
  const clock = position === undefined ? "" : "    /    " + Math.floor(position) + " s";
  return {
    status: state + clock,
    action: paused ? "Resume" : "Pause",
    restart: false,
    rewindTo: position === undefined ? undefined : Math.max(0, position - 10),
  };
}
