import { notifyMediaObserver } from "./mediaObserver";
import {
  createElement,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";
import { degraded } from "../host/degrade";
import { useNativeHost } from "../react-native/nativeHostContext";
import { useElement } from "../react-native/primitives";
import type { SceneElementProps } from "../renderer/sceneElements";
import { RokuHostError } from "../scene/sceneGraph.types";
import type { AudioObservation, AudioSnapshot } from "./audioSession";
import type { SceneGraphAudioProps, SceneGraphAudioRef } from "./SceneGraphAudio";

/** The SDK SoundEffect node accepts PCM WAV. Its load and play acknowledgements are independent. */
export const SceneGraphSoundEffect = forwardRef<SceneGraphAudioRef, SceneGraphAudioProps>(
  (props, ref) => {
    const host = useNativeHost(),
      element = useElement({}, null);
    const current = useRef(props);
    current.current = props;
    const snapshot = useRef<AudioSnapshot>({ state: "none" });
    const wantsPlay = useRef(!props.paused);
    const commanded = useRef(false);
    const publish = (kind: AudioObservation["kind"], change: Partial<AudioSnapshot>) => {
      snapshot.current = { ...snapshot.current, ...change };
      notifyMediaObserver(current.current.onObservation, { kind, snapshot: snapshot.current });
    };
    const command = useCallback(
      (control: "play" | "stop") => {
        if (host.active && host.placement(element.id)?.handle.nativeRef) {
          host.soundEffectCommand(element.id, { control });
          commanded.current = control === "play";
        }
      },
      [host, element.id],
    );
    const playIfReady = () => {
      if (wantsPlay.current && snapshot.current.ready && !commanded.current) command("play");
    };
    useImperativeHandle(ref, () => ({
      resume() {
        wantsPlay.current = true;
        playIfReady();
      },
      pause() {
        wantsPlay.current = false;
        if (commanded.current) {
          degraded(
            "C32_PLATFORM_API",
            "Pausing a WAV sound effect stops it. Playing it again restarts the clip.",
            "audio:wav-pause",
          );
          command("stop");
        }
      },
      stop() {
        wantsPlay.current = false;
        if (commanded.current) command("stop");
      },
      seek(seconds) {
        if (seconds !== 0)
          throw new RokuHostError(
            "C31_AUDIO_SEEK",
            "WAV sound effects only support restarting at zero",
          );
        if (
          wantsPlay.current &&
          snapshot.current.ready &&
          (snapshot.current.state === "playing" || !commanded.current)
        )
          command("play");
      },
      setMuted(mute) {
        if (host.active && host.placement(element.id)?.handle.nativeRef)
          host.soundEffectCommand(element.id, { volume: mute ? 0 : 50 });
      },
      getCurrentPosition: () =>
        Promise.reject(
          new RokuHostError("C31_AUDIO_POSITION", "SoundEffect does not report a playback clock"),
        ),
    }));
    useEffect(() => {
      wantsPlay.current = !props.paused;
      if (!wantsPlay.current && commanded.current) command("stop");
      else playIfReady();
    }, [props.paused]);
    return createElement("soundEffect", {
      fields: { ...element.fields, uri: props.source.uri, volume: props.muted ? 0 : 50 },
      layout: { ...element.layout, resource: true },
      events: {
        loadStatus(value) {
          if (value === "ready") {
            publish("state", { ready: true });
            playIfReady();
          } else if (value === "failed") {
            publish("error", {
              ready: false,
              state: "error",
              errorMessage: "The WAV sound effect could not be loaded",
            });
          }
        },
        state(value) {
          if (value === "playing" || value === "stopped" || value === "finished") {
            commanded.current = value === "playing";
            publish("state", { state: value });
            if (value === "finished" && current.current.repeat) playIfReady();
          } else if (value === "toomanysounds" || value === "notready") {
            commanded.current = false;
            publish("error", {
              state: "error",
              errorMessage: "SoundEffect playback failed: " + value,
            });
          }
        },
      },
    } satisfies SceneElementProps);
  },
);
