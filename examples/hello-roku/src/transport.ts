import type { SceneGraphVideoRef } from "react-native-roku/media";
import type { VideoSnapshot } from "react-native-roku/primitives";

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

export function transport(
  snapshot: VideoSnapshot | undefined,
  paused: boolean,
  commandFailed: boolean,
) {
  if (commandFailed || snapshot?.state === "error") {
    const status = commandFailed
      ? "Video control failed. Retry to restart the clip."
      : "Playback failed. Check your media server and retry.";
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
