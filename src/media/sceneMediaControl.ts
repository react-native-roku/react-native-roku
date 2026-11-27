import type { AudioState } from "./audioSession";
import type { VideoState } from "./videoSession";

export type SceneMediaControl = "play" | "resume" | "pause" | "prebuffer" | "stop";

/** An imperative command can change the native state before React commits the same intent. */
export function resolveSceneMediaControl({
  paused,
  preload = false,
  previous,
  state,
}: {
  paused: boolean;
  preload?: boolean;
  previous: SceneMediaControl | undefined;
  state: VideoState | AudioState;
}): SceneMediaControl | undefined {
  if (paused) {
    if (previous === "pause" || previous === "prebuffer") return;
    return preload && previous === undefined && state === "none" ? "prebuffer" : "pause";
  }
  if (
    (previous === "resume" || previous === "play") &&
    state !== "stopped" &&
    state !== "finished" &&
    state !== "error"
  )
    return;
  return previous === "pause" || state === "paused" ? "resume" : "play";
}
