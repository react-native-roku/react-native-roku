// The first source is deliberately absent. Only a native error advances to
// the alternate-audio HLS presentation. The overlay reports requested actions.
import { useRef, useState } from "react";
import Video, { type VideoRef } from "react-native-video";
import { Text, View } from "react-native";
import { MEDIA_ORIGIN } from "./videoOrigin";

const absent = { uri: MEDIA_ORIGIN + "/missing.mp4" };
const tracks = { uri: MEDIA_ORIGIN + "/tracks/master.m3u8" };
const log = (event: string, value?: unknown) =>
  console.log("RNR_TRACK " + JSON.stringify({ at: Date.now(), event, value }));

export default function Tracks() {
  const ref = useRef<VideoRef>(null);
  const [label, show] = useState("absent");
  const stage = useRef("absent");
  const [audio, chooseAudio] = useState(0);
  const [captions, setCaptions] = useState(false);
  const request = (name: string) => {
    stage.current = name;
    show(name);
    log("command", name);
  };
  return (
    <View style={{ width: 1920, height: 1080 }}>
      {label !== "disposed" && (
        <Video
          ref={ref}
          source={label === "absent" ? absent : tracks}
          style={{ width: 1600, height: 900 }}
          controls={false}
          selectedAudioTrack={{ type: "index", value: audio }}
          selectedTextTrack={captions ? { type: "index", value: 0 } : { type: "disabled" }}
          onRokuVideoObservation={({ kind, snapshot }) => {
            if (kind !== "progress")
              log("native", {
                kind,
                state: snapshot.state,
                code: snapshot.error?.nativeCode,
                duration: snapshot.duration,
                position: snapshot.position,
                rendered: snapshot.renderedPosition,
              });
          }}
          onLoad={({ duration }) => log("duration", duration)}
          onBuffer={({ isBuffering }) => log("buffer", isBuffering)}
          onReadyForDisplay={() => log("frame")}
          onAudioTracks={({ audioTracks }) => log("audio", audioTracks)}
          onTextTracks={({ textTracks }) => log("captions", textTracks)}
          onPlaybackStateChanged={(event) => log("state", event)}
          onError={({ error }) => {
            log("error", { code: error.code, kind: error.errorCode });
            if (stage.current === "absent") request("recover");
          }}
          onProgress={({ currentTime }) => {
            log("seconds", currentTime);
            if (stage.current === "recover" && currentTime >= 3) {
              request("alternate");
              chooseAudio(1);
              setCaptions(true);
            } else if (stage.current === "alternate" && currentTime >= 9) {
              request("disable");
              chooseAudio(0);
              setCaptions(false);
            } else if (stage.current === "disable" && currentTime >= 14) {
              request("seek");
              ref.current?.seek(18);
              ref.current?.seek(28);
            } else if (stage.current === "landed" && currentTime >= 31) {
              request("near-end");
              ref.current?.seek(52);
            }
          }}
          onSeek={({ currentTime, seekTime }) => {
            log("seek", { currentTime, seekTime });
            if (stage.current === "seek" && seekTime === 28) request("landed");
          }}
          onEnd={() => {
            log("end");
            if (stage.current === "near-end") request("disposed");
          }}
        />
      )}
      <Text nativeID="stage" style={{ fontSize: 36, color: "white" }}>
        {label}
      </Text>
    </View>
  );
}
