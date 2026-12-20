import { useEffect, useRef, useState } from "react";
import { BackHandler, Image, Pressable, Text, View } from "react-native";
import { SceneGraphVideo, type SceneGraphVideoRef } from "react-native-roku/media";
import cover from "./catalog-cover.png";

// Use a media server the Roku can reach. See the local fixture in the examples guide.
const origin: string = "";
const episodes = [
  { name: "Across the ridge", format: "hls", path: "/hls/index.m3u8" },
  { name: "The valley below", format: "mp4", path: "/clip.mp4" },
] as const;
type Episode = (typeof episodes)[number];
const ink = { color: "#f8f9fa", fontSize: 30 };
const action = ({ focused }: { focused: boolean }) => ({
  backgroundColor: focused ? "#006e60" : "#213344",
  padding: 22,
  marginRight: 18,
  marginBottom: 16,
});

export default function Stream() {
  const [selected, select] = useState<Episode>(episodes[0]);
  const [watching, watch] = useState(false);
  if (watching) return <Playback episode={selected} close={() => watch(false)} />;
  return (
    <View style={{ width: 1920, height: 1080, backgroundColor: "#0d1b27", padding: 100 }}>
      <Text style={{ color: "#71e3ce", fontSize: 27, fontWeight: "700" }}>
        FIELD NOTES / SEASON 01
      </Text>
      <Text style={{ ...ink, fontSize: 78, marginVertical: 22 }}>Above the tree line</Text>
      <Image
        source={cover}
        resizeMode="cover"
        style={{ width: 1560, height: 370, marginBottom: 32 }}
      />
      {episodes.map((episode, index) => (
        <Pressable
          key={episode.path}
          nativeID={"episode-" + index}
          accessibilityRole="button"
          hasTVPreferredFocus={selected === episode}
          onPress={() => {
            select(episode);
            watch(true);
          }}
          style={action}
        >
          <Text style={ink}>
            {"0" +
              (index + 1) +
              "     " +
              episode.name +
              "     /     " +
              episode.format.toUpperCase()}
          </Text>
        </Pressable>
      ))}
      <Text style={{ ...ink, fontSize: 24, color: "#b5cad7" }}>
        {origin
          ? "Select an episode to play the test clip. Back returns to this list."
          : "Set origin in src/Stream.tsx to play the local test clip on a Roku."}
      </Text>
    </View>
  );
}

function Playback({ episode, close }: { episode: Episode; close: () => void }) {
  const ref = useRef<SceneGraphVideoRef>(null);
  const [source] = useState(() => ({ uri: origin + episode.path, format: episode.format }));
  const [paused, pause] = useState(false);
  const [position, seek] = useState(0);
  const [attempt, retry] = useState(0);
  const [status, setStatus] = useState("loading");
  const failed = status === "error";
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      close();
      return true;
    });
    return () => subscription.remove();
  }, [close]);
  return (
    <View style={{ width: 1920, height: 1080, backgroundColor: "#0d1b27", padding: 64 }}>
      {origin ? (
        <SceneGraphVideo
          key={attempt}
          ref={ref}
          source={source}
          paused={paused}
          style={{ width: 1280, height: 720 }}
          progressUpdateInterval={500}
          onObservation={({ snapshot }) => {
            setStatus(snapshot.state);
            if (snapshot.position !== undefined) seek(Math.floor(snapshot.position));
          }}
          onError={() => setStatus("error")}
        />
      ) : null}
      <Text style={{ ...ink, marginVertical: 24 }}>
        {!origin
          ? "Set origin in src/Stream.tsx and rebuild to play on a Roku."
          : failed
            ? "Playback failed. Check your media server and retry."
            : episode.name + "    /    " + status + "    /    " + position + " s"}
      </Text>
      <View style={{ flexDirection: "row" }}>
        {origin ? (
          <Pressable
            nativeID="transport"
            hasTVPreferredFocus
            accessibilityRole="button"
            style={action}
            onPress={() => {
              if (failed || status === "finished") {
                setStatus("loading");
                pause(false);
                seek(0);
                retry((value) => value + 1);
              } else pause((value) => !value);
            }}
          >
            <Text style={ink}>
              {failed ? "Retry" : status === "finished" ? "Replay" : paused ? "Resume" : "Pause"}
            </Text>
          </Pressable>
        ) : null}
        {origin && !failed ? (
          <Pressable
            nativeID="rewind"
            accessibilityRole="button"
            style={action}
            onPress={() => ref.current?.seek(Math.max(0, position - 10))}
          >
            <Text style={ink}>Back 10 s</Text>
          </Pressable>
        ) : null}
        <Pressable
          nativeID="episodes"
          hasTVPreferredFocus={!origin}
          accessibilityRole="button"
          style={action}
          onPress={close}
        >
          <Text style={ink}>Episodes</Text>
        </Pressable>
      </View>
    </View>
  );
}
