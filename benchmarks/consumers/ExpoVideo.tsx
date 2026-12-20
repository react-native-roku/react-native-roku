// A mounted VideoView survives replacement, retry and release. Run against
// the same 60-second HLS and MP4 as the lower-level Video fixture.
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { useVideoPlayer, VideoView } from "expo-video";
import { MEDIA_ORIGIN } from "./videoOrigin";

const hls = MEDIA_ORIGIN + "/hls/index.m3u8";
const mp4 = MEDIA_ORIGIN + "/clip.mp4";
const log = (event: string, session: number, value?: unknown) =>
  console.log("RNR_EXPO " + JSON.stringify({ at: Date.now(), event, session, value }));

export default function ExpoVideo() {
  const player = useVideoPlayer(hls);
  const [label, show] = useState("Initial");
  const [run] = useState(() => ({ session: 1 }));
  useEffect(() => {
    let stage = "opening";
    let timer: ReturnType<typeof setTimeout> | undefined;
    player.timeUpdateEventInterval = 0.5;
    const mark = (name: string) => {
      stage = name;
      log("command", run.session, name);
      show(name);
    };
    const replace = () => {
      run.session++;
      mark(run.session === 2 ? "replace" : "retry");
      player.replace(mp4);
      player.play();
    };
    const listeners = [
      player.addListener("statusChange", ({ status }) => log("status", run.session, status)),
      player.addListener("sourceLoad", ({ duration }) => log("duration", run.session, duration)),
      player.addListener("playingChange", ({ isPlaying }) => {
        log("playing", run.session, isPlaying);
        if (!isPlaying && stage === "pause") {
          mark("hold");
          timer = setTimeout(() => {
            mark("resume");
            player.play();
          }, 3500);
        }
      }),
      player.addListener("timeUpdate", ({ currentTime }) => {
        log("seconds", run.session, currentTime);
        if (!player.playing) return;
        if (stage === "opening" && currentTime >= 3) {
          mark("pause");
          player.pause();
        } else if (stage === "resume" && currentTime >= 6) {
          mark("seek");
          player.currentTime = 15;
          player.currentTime = 26;
        } else if (stage === "seek" && currentTime >= 25 && currentTime < 32) {
          replace();
        } else if (stage === "replace" && currentTime >= 4 && currentTime < 12) {
          replace();
        } else if (stage === "retry" && currentTime >= 4 && currentTime < 12) {
          mark("near-end");
          player.currentTime = 52;
        }
      }),
      player.addListener("playToEnd", () => {
        log("end", run.session);
        if (stage !== "near-end") return;
        mark("release");
        player.release();
      }),
    ];
    player.play();
    return () => {
      clearTimeout(timer);
      for (const listener of listeners) listener.remove();
    };
  }, [player, run]);
  return (
    <View style={{ width: 1920, height: 1080 }}>
      <VideoView
        player={player}
        nativeControls={false}
        style={{ width: 1600, height: 900 }}
        onFirstFrameRender={() => log("frame", run.session)}
      />
      <Text nativeID="stage" style={{ fontSize: 36, color: "white" }}>
        {label}
      </Text>
    </View>
  );
}
