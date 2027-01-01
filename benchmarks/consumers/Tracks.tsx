// The first source is deliberately absent. Only a native error advances to
// the alternate-audio HLS presentation. The overlay reports requested actions.
import { useRef, useState } from "react";
import { SceneGraphVideo, type SceneGraphVideoRef } from "react-native-roku/media";
import { Text, View } from "react-native";
import { MEDIA_ORIGIN } from "./videoOrigin";

const absent = { uri: MEDIA_ORIGIN + "/missing.mp4", format: "mp4" } as const;
const tracks = { uri: MEDIA_ORIGIN + "/tracks/master.m3u8", format: "hls" } as const;
const log = (event: string, value?: unknown) =>
  console.log("RNR_TRACK " + JSON.stringify({ at: Date.now(), event, value }));

// Read the IDs from the device track lists. Only current-track notifications
// can provide evidence of a switch, even when the request itself succeeded.
function trackIds(value: unknown, field: "Track" | "TrackName"): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) =>
    typeof item?.[field] === "string" && item[field] ? [item[field] as string] : [],
  );
}

function observeSelection(name: "audio" | "captions", ids: string[], current: unknown) {
  if (typeof current === "string" && (current === "" || ids.includes(current)))
    log(
      name,
      ids.map((id, index) => ({ index, selected: id === current })),
    );
}

export default function Tracks() {
  const ref = useRef<SceneGraphVideoRef>(null);
  const [label, show] = useState("absent");
  const stage = useRef("absent");
  const [audio, setAudio] = useState<string[]>([]);
  const [captions, setCaptions] = useState<string[]>([]);
  const alternate = label === "alternate";
  const request = (name: string) => {
    stage.current = name;
    show(name);
    log("command", name);
  };
  return (
    <View style={{ width: 1920, height: 1080 }}>
      {label !== "disposed" && (
        <SceneGraphVideo
          ref={ref}
          source={label === "absent" ? absent : tracks}
          style={{ width: 1600, height: 900 }}
          audioTrack={audio[alternate ? 1 : 0]}
          subtitleTrack={alternate ? captions[0] : ""}
          suppressCaptions={!alternate}
          onAudioTracks={(value) => setAudio(trackIds(value, "Track"))}
          onSubtitleTracks={(value) => setCaptions(trackIds(value, "TrackName"))}
          onCurrentAudioTrack={(value) => observeSelection("audio", audio, value)}
          onCurrentSubtitleTrack={(value) => observeSelection("captions", captions, value)}
          onObservation={({ kind, snapshot, seekTime }) => {
            if (kind !== "progress")
              log("native", {
                kind,
                state: snapshot.state,
                code: snapshot.error?.nativeCode,
                duration: snapshot.duration,
                position: snapshot.position,
                rendered: snapshot.renderedPosition,
              });
            if (kind === "error") {
              log("error", { code: snapshot.error?.nativeCode });
              if (stage.current === "absent") request("recover");
            } else if (kind === "frame") log("frame");
            else if (kind === "state" && snapshot.state === "finished") {
              log("end");
              if (stage.current === "near-end") request("disposed");
            } else if (kind === "seek") {
              log("seek", { currentTime: snapshot.renderedPosition, seekTime });
              if (stage.current === "seek" && seekTime === 28) request("landed");
            }
            if (kind !== "progress" || snapshot.position === undefined) return;
            const currentTime = snapshot.position;
            log("seconds", currentTime);
            if (stage.current === "recover" && currentTime >= 3) {
              request("alternate");
            } else if (stage.current === "alternate" && currentTime >= 9) {
              request("disable");
            } else if (stage.current === "disable" && currentTime >= 14) {
              request("seek");
              ref.current?.seek(18);
              ref.current?.seek(28);
            } else if (stage.current === "landed" && currentTime >= 31) {
              request("near-end");
              ref.current?.seek(52);
            }
          }}
        />
      )}
      <Text nativeID="stage" style={{ fontSize: 36, color: "white" }}>
        {label}
      </Text>
    </View>
  );
}
