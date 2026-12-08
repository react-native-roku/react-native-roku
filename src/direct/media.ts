import type { NativeHostContextValue } from "../react-native/nativeHostContext";
import { RokuHostError, type SceneGraphPort } from "../scene/sceneGraph.types";
import type { DirectPlacements } from "./placements";

export function mediaCommands(
  port: SceneGraphPort,
  placed: DirectPlacements,
  lifetime: { retired: boolean },
): Pick<NativeHostContextValue, "videoCommand" | "audioCommand" | "soundEffectCommand"> {
  function live(kind: "video" | "audio" | "soundEffect", id: string) {
    const ref = placed.get(id)?.handle.nativeRef;
    if (lifetime.retired || !ref || ref.type !== kind)
      throw new RokuHostError(
        kind === "video" ? "C30_VIDEO_RETIRED" : "C31_AUDIO_RETIRED",
        `The ${kind} surface is not mounted`,
      );
    return ref;
  }
  function command(
    kind: "video" | "audio",
    id: string,
    fields: Readonly<Record<string, string | boolean | number>>,
  ) {
    const ref = live(kind, id);
    const writes = Object.entries(fields);
    for (const [key, value] of writes) {
      if (
        key === "control" &&
        ["play", "prebuffer", "pause", "resume", "stop"].includes(String(value))
      )
        continue;
      if (
        (key === "seek" || (kind === "audio" && key === "pausedSeek")) &&
        typeof value === "number" &&
        Number.isFinite(value) &&
        value >= 0
      )
        continue;
      if (
        (key === "mute" || (kind === "audio" && key === "autoplayAfterSeek")) &&
        typeof value === "boolean"
      )
        continue;
      throw new RokuHostError(
        kind === "video" ? "C30_VIDEO_COMMAND" : "C31_AUDIO_COMMAND",
        `Unsupported ${kind} command ${key}`,
      );
    }
    port.batch(() => {
      for (const [key, value] of writes) {
        if (key === "pausedSeek" && typeof value === "number") {
          if (port.setPausedAudioSeek) port.setPausedAudioSeek(ref, value);
          else port.set(ref, "seek", value);
        } else port.set(ref, key, value);
      }
    });
  }
  return {
    videoCommand: (id, fields) => command("video", id, fields),
    audioCommand: (id, fields) => command("audio", id, fields),
    soundEffectCommand(id, field) {
      const ref = live("soundEffect", id);
      if ("control" in field) {
        const value = field.control;
        port.batch(() => port.set(ref, "control", value));
      } else {
        const value = field.volume;
        port.batch(() => port.set(ref, "volume", value));
      }
    },
  };
}
