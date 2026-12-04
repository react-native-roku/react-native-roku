import { notifyMediaObserver } from "./mediaObserver";
import { createElement, forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import { useElement } from "../react-native/primitives";
import { useNativeHost } from "../react-native/nativeHostContext";
import type { SceneElementProps } from "../renderer/sceneElements";
import { RokuHostError } from "../scene/sceneGraph.types";
import { SceneGraphSoundEffect } from "./SceneGraphSoundEffect";
import { createAudioSession, type AudioObservation } from "./audioSession";
import { resolveSceneMediaControl, type SceneMediaControl } from "./sceneMediaControl";
export type { AudioObservation, AudioSnapshot, AudioState } from "./audioSession";

const RESUME_PROGRESS_WINDOW_MS = 3_000;
const RESUME_POSITION_TOLERANCE_SECONDS = 0.25;

export interface SceneAudioSource {
  readonly uri: string;
  readonly format: "mp3" | "mp4" | "flac" | "hls" | "es.aac-adts" | "wav";
  readonly headers?: Readonly<Record<string, string>>;
}
export interface SceneGraphAudioRef {
  seek(time: number): void;
  pause(): void;
  resume(): void;
  stop(): void;
  setMuted(muted: boolean): void;
  getCurrentPosition(): Promise<number>;
}
export interface SceneGraphAudioProps {
  readonly source: SceneAudioSource;
  readonly paused?: boolean;
  readonly muted?: boolean;
  readonly repeat?: boolean;
  /** Milliseconds, matching SceneGraphVideo. Zero disables position notifications. */
  readonly progressUpdateInterval?: number;
  readonly onObservation?: (event: AudioObservation) => void;
  /** Host/command failures; native decoder errors arrive through onObservation. */
  readonly onError?: (error: Error) => void;
}

export function validateAudioSource(source: SceneAudioSource) {
  if (!/^(https?:\/\/|pkg:\/)[^\s]+$/.test(source.uri))
    throw new RokuHostError("C31_AUDIO_URI", "Audio requires an HTTP or packaged media URI");
  if (!["mp3", "mp4", "flac", "hls", "es.aac-adts", "wav"].includes(source.format))
    throw new RokuHostError(
      "C31_AUDIO_FORMAT",
      "Audio requires an explicit supported stream format",
    );
  if (
    source.format === "wav" &&
    (!source.uri.startsWith("pkg:/") || Object.keys(source.headers ?? {}).length)
  )
    throw new RokuHostError(
      "C31_AUDIO_URI",
      "WAV effects require a packaged PCM sound without request headers",
    );
  return Object.entries(source.headers ?? {}).map(([key, value]) => {
    if (
      !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(key) ||
      typeof value !== "string" ||
      /[\r\n]/.test(value)
    )
      throw new RokuHostError("C31_AUDIO_HEADER", "Invalid audio request header");
    return `${key}: ${value}`;
  });
}

const MountedSceneGraphAudio = forwardRef<SceneGraphAudioRef, SceneGraphAudioProps>(
  (props, ref) => {
    const host = useNativeHost(),
      element = useElement({}, null);
    const latest = useRef(props);
    latest.current = props;
    const session = useMemo(
      () => createAudioSession((event) => notifyMediaObserver(latest.current.onObservation, event)),
      [],
    );
    const alive = useRef(false),
      generation = useRef(0);
    const lastControl = useRef<SceneMediaControl | undefined>(undefined);
    const pausedSeekTarget = useRef<number | undefined>(undefined);
    const resumeWatch = useRef<
      { timer: ReturnType<typeof setTimeout>; position: number } | undefined
    >(undefined);
    const command = (fields: Readonly<Record<string, string | number | boolean>>) => {
      const owner = generation.current;
      if (alive.current && host.active && host.placement(element.id)?.handle.nativeRef) {
        host.audioCommand(element.id, fields);
        return;
      }
      void host
        .whenCommitted()
        .then(() => {
          if (alive.current && host.active && owner === generation.current)
            host.audioCommand(element.id, fields);
        })
        .catch((error) => {
          if (alive.current && owner === generation.current)
            notifyMediaObserver(
              latest.current.onError,
              error instanceof Error ? error : new Error(String(error)),
            );
        });
    };
    const clearResumeWatch = () => {
      clearTimeout(resumeWatch.current?.timer);
      resumeWatch.current = undefined;
    };
    const watchResume = (position: number) => {
      const timer = setTimeout(() => {
        if (resumeWatch.current?.timer !== timer || !alive.current) return;
        resumeWatch.current = undefined;
        const sample = session.snapshot;
        // The firmware can acknowledge Resume while the decoder clock holds.
        if (
          sample.state !== "playing" ||
          sample.position === undefined ||
          Math.abs(sample.position - position) > RESUME_POSITION_TOLERANCE_SECONDS
        )
          return;
        try {
          command({ autoplayAfterSeek: true, seek: position });
        } catch (error) {
          notifyMediaObserver(
            latest.current.onError,
            error instanceof Error ? error : new Error(String(error)),
          );
        }
      }, RESUME_PROGRESS_WINDOW_MS);
      resumeWatch.current = { timer, position };
    };
    const submitControl = (control: SceneMediaControl) => {
      clearResumeWatch();
      const previous = lastControl.current;
      const { state, position } = session.snapshot;
      lastControl.current = control;
      try {
        command({ autoplayAfterSeek: control === "resume" || control === "play", control });
      } catch (error) {
        lastControl.current = previous;
        throw error;
      }
      if (control === "resume" || control === "play" || control === "stop") {
        const target = pausedSeekTarget.current;
        pausedSeekTarget.current = undefined;
        if (
          control === "resume" &&
          state === "paused" &&
          position !== undefined &&
          (target === undefined || Math.abs(position - target) <= RESUME_POSITION_TOLERANCE_SECONDS)
        )
          watchResume(position);
      }
    };
    const setPaused = (paused: boolean, preload = false) => {
      const control = resolveSceneMediaControl({
        paused,
        preload,
        previous: lastControl.current,
        state: session.snapshot.state,
      });
      if (control) submitControl(control);
    };
    useImperativeHandle(ref, () => ({
      seek(time) {
        session.seek(time);
        clearResumeWatch();
        const paused =
          lastControl.current === "pause" ||
          lastControl.current === "prebuffer" ||
          (lastControl.current === undefined && latest.current.paused === true);
        if (paused) {
          command({ pausedSeek: time });
          pausedSeekTarget.current = time;
        } else command({ seek: time });
      },
      pause() {
        setPaused(true);
      },
      resume() {
        setPaused(false);
      },
      stop() {
        submitControl("stop");
      },
      setMuted(mute) {
        command({ mute });
      },
      getCurrentPosition: () => session.position(),
    }));
    useEffect(() => {
      alive.current = true;
      session.activate();
      return () => {
        alive.current = false;
        generation.current++;
        lastControl.current = undefined;
        pausedSeekTarget.current = undefined;
        clearResumeWatch();
        session.retire();
      };
    }, [session]);
    useEffect(() => {
      setPaused(props.paused === true, true);
    }, [props.paused]);
    const headers = validateAudioSource(props.source);
    const interval = props.progressUpdateInterval ?? 250;
    if (!Number.isFinite(interval) || interval < 0)
      throw new RokuHostError(
        "C31_AUDIO_INTERVAL",
        "Audio notification interval must be finite and nonnegative",
      );
    return createElement(
      "audio",
      {
        fields: {
          ...element.fields,
          mute: props.muted ?? false,
          loop: props.repeat ?? false,
          notificationInterval: interval / 1000,
        },
        layout: { ...element.layout, resource: true },
        events: Object.fromEntries(
          ["state", "duration", "position", "audioFormat", "errorCode", "errorMsg"].map((field) => [
            field,
            (value: unknown) => {
              session.observe(field, value);
              const watch = resumeWatch.current;
              const { state, position } = session.snapshot;
              if (
                watch &&
                (state === "finished" ||
                  state === "stopped" ||
                  state === "error" ||
                  (position !== undefined &&
                    Math.abs(position - watch.position) > RESUME_POSITION_TOLERANCE_SECONDS))
              )
                clearResumeWatch();
            },
          ]),
        ),
      } satisfies SceneElementProps,
      createElement("contentNode", {
        layout: { resource: true },
        fields: { url: props.source.uri, streamFormat: props.source.format, httpHeaders: headers },
      }),
    );
  },
);

/** Nonvisual resource. Source replacement retires the old decoder and its listeners. */
export const SceneGraphAudio = forwardRef<SceneGraphAudioRef, SceneGraphAudioProps>(
  (props, ref) => {
    const options = { ...props, ref, key: JSON.stringify(props.source) };
    if (props.source.format === "wav") {
      validateAudioSource(props.source);
      return createElement(SceneGraphSoundEffect, options);
    }
    return createElement(MountedSceneGraphAudio, options);
  },
);
SceneGraphAudio.displayName = "RokuSceneGraphAudio";
