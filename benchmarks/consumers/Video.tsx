// Video playback fixture for react-native-roku. Plays one 60 s clip through
// SceneGraphVideo and exposes everything a device journey needs as Text with
// stable nativeIDs, plus a single horizontal row of focusable controls.
//
// Left-to-right focus order: video-toggle, video-forward, video-back,
// video-source-switch, video-stop. Initial focus is video-toggle.
//
// Every observation and control action is logged as `RNR_VIDEO {json}` so a
// console capture (which keeps only lines containing "RNR_") can be parsed.
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, Text, View, useTVEventHandler } from "react-native";
import { SceneGraphVideo, type SceneGraphVideoRef } from "react-native-roku/media";

// prepare.mjs writes the media host (benchmarks/media/serve.mjs) from ROKU_MEDIA_ORIGIN.
import { MEDIA_ORIGIN } from "./videoOrigin";
const SOURCES = {
  hls: { uri: MEDIA_ORIGIN + "/hls/index.m3u8", format: "hls" },
  mp4: { uri: MEDIA_ORIGIN + "/clip.mp4", format: "mp4" },
} as const;
type SourceKey = keyof typeof SOURCES;

const SEEK_FORWARD_S = 20;
const SEEK_BACK_S = 10;
const POLL_MS = 500;

function log(payload: Record<string, unknown>): void {
  console.log("RNR_VIDEO " + JSON.stringify({ t: Date.now(), ...payload }));
}

/** Code/category only: the runtime already strips messages and URLs. */
function describeError(error: {
  nativeCode?: number;
  internalCode?: number;
  category?: string;
}): string {
  const parts: string[] = [];
  if (error.category !== undefined) parts.push("category=" + error.category);
  if (error.nativeCode !== undefined) parts.push("native=" + error.nativeCode);
  if (error.internalCode !== undefined) parts.push("internal=" + error.internalCode);
  return parts.length ? parts.join(" ") : "error";
}

const controlStyle =
  (wide = false) =>
  ({ focused }: { focused: boolean }) => ({
    width: wide ? 400 : 300,
    height: 90,
    marginRight: 24,
    justifyContent: "center" as const,
    alignItems: "center" as const,
    backgroundColor: focused ? "#3456c0" : "#303040",
  });
const label = { fontSize: 30, color: "white" } as const;
const caption = { fontSize: 26, color: "#b0b0c0", width: 260 } as const;
const value = { fontSize: 34, fontWeight: "bold", color: "white" } as const;

export default function Video() {
  const [sourceKey, setSourceKey] = useState<SourceKey>("hls");
  const [paused, setPaused] = useState(false);
  const [state, setState] = useState("none");
  const [position, setPosition] = useState(0);
  const [error, setError] = useState("");
  const [buffering, setBuffering] = useState("-");
  const video = useRef<SceneGraphVideoRef>(null);
  // Latest values for handlers that outlive a render.
  const latest = useRef({
    paused,
    position: 0,
    duration: undefined as number | undefined,
    source: sourceKey as SourceKey,
  });
  latest.current.paused = paused;
  const lastLoggedSecond = useRef(-1);

  const setPositionSeconds = useCallback((seconds: number) => {
    latest.current.position = seconds;
    setPosition(Math.floor(seconds));
  }, []);

  useEffect(() => {
    log({ event: "mount", source: sourceKey });
  }, [sourceKey]);

  // Poll the session position as well as taking it from observations.
  useEffect(() => {
    let alive = true;
    const timer = setInterval(() => {
      video.current?.getCurrentPosition().then(
        (seconds) => {
          if (alive) setPositionSeconds(seconds);
        },
        () => undefined, // no position observed yet
      );
    }, POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [setPositionSeconds]);

  const toggle = useCallback(() => {
    const next = !latest.current.paused;
    log({ event: "action", action: "toggle", paused: next, position: latest.current.position });
    latest.current.paused = next;
    setPaused(next);
    if (next) video.current?.pause();
    else video.current?.resume();
  }, []);

  const seekBy = useCallback((delta: number, action: string) => {
    const from = latest.current.position;
    const duration = latest.current.duration;
    let to = Math.max(0, from + delta);
    // Stay clear of the end so the clip does not finish during a seek.
    if (duration !== undefined) to = Math.min(to, Math.max(0, duration - 2));
    log({ event: "action", action, from, to });
    video.current?.seek(to);
  }, []);
  const forward = useCallback(() => seekBy(SEEK_FORWARD_S, "forward"), [seekBy]);
  const back = useCallback(() => seekBy(-SEEK_BACK_S, "back"), [seekBy]);

  const switchSource = useCallback(() => {
    const current = latest.current.source;
    const next: SourceKey = current === "hls" ? "mp4" : "hls";
    log({ event: "action", action: "switch-source", from: current, to: next });
    latest.current.source = next;
    setSourceKey(next);
    // A new source remounts the video (restarting at 0) and starts playing.
    latest.current.position = 0;
    latest.current.duration = undefined;
    lastLoggedSecond.current = -1;
    latest.current.paused = false;
    setPaused(false);
    setPosition(0);
    setState("none");
    setError("");
    setBuffering("-");
  }, []);

  const stop = useCallback(() => {
    log({ event: "action", action: "stop", position: latest.current.position });
    video.current?.stop();
  }, []);

  // Media keys reach JavaScript as playPause, rewind and fastForward events
  // when no focused control consumes them; Select, directions and Back drive
  // the journey, these are an extra.
  useTVEventHandler((event) => {
    if (
      event.eventType === "playPause" ||
      event.eventType === "rewind" ||
      event.eventType === "fastForward"
    ) {
      log({
        event: "key",
        key: event.eventType,
        action: event.eventKeyAction,
        repeat: event.repeat,
      });
      if (event.eventKeyAction !== 0 || event.repeat) return;
      if (event.eventType === "playPause") toggle();
      else if (event.eventType === "fastForward") forward();
      else back();
    }
  });

  const source = SOURCES[sourceKey];
  return (
    <View style={{ width: 1920, height: 1080, backgroundColor: "#000000" }}>
      <SceneGraphVideo
        ref={video}
        style={{ position: "absolute", left: 0, top: 0, width: 1920, height: 1080 }}
        source={source}
        paused={paused}
        progressUpdateInterval={500}
        onObservation={(event) => {
          const { snapshot } = event;
          if (snapshot.duration !== undefined) latest.current.duration = snapshot.duration;
          if (snapshot.position !== undefined) setPositionSeconds(snapshot.position);
          setState(snapshot.state);
          if (snapshot.state === "error") setError(describeError(snapshot.error ?? {}));
          // Progress arrives every 500 ms; log it once per whole second.
          const second = Math.floor(snapshot.position ?? -1);
          if (event.kind === "progress") {
            if (second === lastLoggedSecond.current) return;
            lastLoggedSecond.current = second;
          }
          log({
            event: "observation",
            kind: event.kind,
            source: sourceKey,
            state: snapshot.state,
            position: snapshot.position,
            duration: snapshot.duration,
            rendered: snapshot.renderedPosition,
            seekTime: event.seekTime,
            error: snapshot.error,
          });
        }}
        onBufferingProgress={(percentage) => {
          setBuffering(String(percentage));
          log({ event: "buffering", percentage });
        }}
        onError={(failure) => {
          const code = (failure as { code?: string }).code ?? failure.name;
          setError("host=" + code);
          log({ event: "error", code });
        }}
      />
      <View
        style={{
          position: "absolute",
          left: 40,
          top: 30,
          width: 1000,
          padding: 20,
          backgroundColor: "#000000b3",
        }}
      >
        <View style={{ flexDirection: "row" }}>
          <Text style={caption}>state</Text>
          <Text nativeID="video-state" style={value}>
            {state}
          </Text>
        </View>
        <View style={{ flexDirection: "row" }}>
          <Text style={caption}>position</Text>
          <Text nativeID="video-position" style={value}>
            {String(position)}
          </Text>
        </View>
        <View style={{ flexDirection: "row" }}>
          <Text style={caption}>source</Text>
          <Text nativeID="video-source" style={value}>
            {sourceKey}
          </Text>
        </View>
        <View style={{ flexDirection: "row" }}>
          <Text style={caption}>buffering</Text>
          <Text nativeID="video-buffering" style={value}>
            {buffering}
          </Text>
        </View>
        <View style={{ flexDirection: "row" }}>
          <Text style={caption}>error</Text>
          <Text nativeID="video-error" style={{ ...value, color: "#ff8080" }}>
            {error}
          </Text>
        </View>
      </View>
      <View
        style={{
          position: "absolute",
          left: 40,
          top: 940,
          flexDirection: "row",
          padding: 20,
          backgroundColor: "#000000b3",
        }}
      >
        <Pressable
          nativeID="video-toggle"
          hasTVPreferredFocus
          onFocus={() => log({ event: "focus", id: "video-toggle" })}
          onPress={toggle}
          style={controlStyle()}
        >
          <Text style={label}>{paused ? "Resume" : "Pause"}</Text>
        </Pressable>
        <Pressable
          nativeID="video-forward"
          onFocus={() => log({ event: "focus", id: "video-forward" })}
          onPress={forward}
          style={controlStyle()}
        >
          <Text style={label}>+{SEEK_FORWARD_S} s</Text>
        </Pressable>
        <Pressable
          nativeID="video-back"
          onFocus={() => log({ event: "focus", id: "video-back" })}
          onPress={back}
          style={controlStyle()}
        >
          <Text style={label}>-{SEEK_BACK_S} s</Text>
        </Pressable>
        <Pressable
          nativeID="video-source-switch"
          onFocus={() => log({ event: "focus", id: "video-source-switch" })}
          onPress={switchSource}
          style={controlStyle(true)}
        >
          <Text style={label}>{sourceKey === "hls" ? "Switch to MP4" : "Switch to HLS"}</Text>
        </Pressable>
        <Pressable
          nativeID="video-stop"
          onFocus={() => log({ event: "focus", id: "video-stop" })}
          onPress={stop}
          style={controlStyle()}
        >
          <Text style={label}>Stop</Text>
        </Pressable>
      </View>
    </View>
  );
}
