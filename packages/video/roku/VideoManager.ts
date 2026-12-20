/**
 * Roku implementation of the `VideoManager` native module.
 *
 * react-native-roku finds this file through the "react-native-roku" entry in
 * package.json and calls the default export once, the first time the module is
 * asked for. The library's JavaScript (src/Video.tsx) calls these commands with
 * the node handle of the video view; players.ts maps the handle to the player
 * the view registered.
 *
 * A command Roku cannot do changes nothing and says so once in the log.
 */
import type { VideoManagerType } from "react-native-video/src/specs/NativeVideoManager";
import { playerFor, type RokuPlayer } from "./players.ts";
import { warnOnce } from "./warn.ts";

/** Runs a command on the video with this handle; a handle nobody owns is ignored. */
function onPlayer(tag: number, command: string, run: (player: RokuPlayer) => void): void {
  const player = playerFor(tag);
  if (!player) {
    warnOnce(`no-player:${command}`, `${command} ignored: no video is mounted for that handle`);
    return;
  }
  run(player);
}

const unavailable = (key: string, what: string) => () =>
  warnOnce(key, `${what} is not available on Roku`);

export default function createVideoManager(_platform?: unknown): VideoManagerType {
  return {
    seekCmd: (tag, time, tolerance) =>
      onPlayer(tag, "seek", (player) => player.seek(time, tolerance)),
    setPlayerPauseStateCmd: (tag, paused) =>
      onPlayer(tag, "pause", (player) => player.setPaused(paused)),
    setVolumeCmd: (tag, volume) => onPlayer(tag, "setVolume", (player) => player.setVolume(volume)),
    setSourceCmd: (tag, source) => onPlayer(tag, "setSource", (player) => player.setSource(source)),
    getCurrentPosition: (tag) => {
      const player = playerFor(tag);
      return player
        ? player.getCurrentPosition()
        : Promise.reject(new Error("No video is mounted for that handle"));
    },
    setFullScreenCmd: unavailable("fullscreen", "Full screen; size the Video with style instead"),
    enterPictureInPictureCmd: unavailable("pip", "Picture in picture"),
    exitPictureInPictureCmd: unavailable("pip", "Picture in picture"),
    setLicenseResultCmd: unavailable("drm", "DRM"),
    setLicenseResultErrorCmd: unavailable("drm", "DRM"),
    save: () => Promise.reject(new Error("Roku cannot save a stream")),
  };
}
