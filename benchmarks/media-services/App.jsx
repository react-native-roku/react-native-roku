import React, { useEffect, useRef, useState } from "react";
import { BackHandler, Pressable, Text, View } from "react-native";
import { File, Paths } from "expo-file-system";
import { deleteAsync } from "expo-file-system/legacy";
import { Audio } from "expo-av";
import { createAudioPlayer } from "expo-audio";
import TrackPlayer, { State } from "react-native-track-player";
import { BlurView } from "expo-blur";
import * as Updates from "expo-updates";
import * as Iap from "react-native-iap";
import Purchases from "react-native-purchases";
import * as Sentry from "@sentry/react-native";

const tone = "pkg:/media/qualification.mp3";
function assert(value, message) {
  if (!value) throw new Error(message);
}
async function observe(read, accept, label) {
  const deadline = Date.now() + 12000;
  do {
    if (accept(await read())) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  } while (Date.now() < deadline);
  throw new Error("No observed " + label);
}
const steps = [
  [
    "files",
    async () => {
      const f = new File(Paths.cache, "rnr-qualification.txt");
      try {
        await f.write("Roku services");
        assert((await f.text()) === "Roku services", "File contents differ");
      } finally {
        await deleteAsync(f.uri, { idempotent: true });
      }
    },
  ],
  [
    "audio",
    async () => {
      const p = createAudioPlayer({ uri: tone }, { updateInterval: 100 });
      let moved = false;
      const sub = p.addListener("playbackStatusUpdate", (status) => {
        if (status.playing && status.currentTime > 0) moved = true;
      });
      try {
        p.play();
        await observe(() => moved, Boolean, "audio progress event");
        p.pause();
        await observe(() => p.paused, Boolean, "audio pause");
        await p.seekTo(2);
        await observe(
          () => p.currentTime,
          (t) => t >= 1.8,
          "audio seek",
        );
      } finally {
        sub.remove();
        p.release();
      }
    },
  ],
  [
    "av",
    async () => {
      const { sound } = await Audio.Sound.createAsync(
        { uri: tone },
        { shouldPlay: true, progressUpdateIntervalMillis: 100 },
      );
      try {
        await observe(
          () => sound.getStatusAsync(),
          (s) => s.isLoaded && s.isPlaying && s.positionMillis > 0,
          "AV decoder progress",
        );
        await sound.pauseAsync();
        await observe(
          () => sound.getStatusAsync(),
          (s) => s.isLoaded && !s.isPlaying,
          "AV pause",
        );
        await sound.setPositionAsync(2000);
        await observe(
          () => sound.getStatusAsync(),
          (s) => s.positionMillis >= 1800,
          "AV seek",
        );
      } finally {
        await sound.unloadAsync();
      }
    },
  ],
  [
    "track",
    async () => {
      await TrackPlayer.setupPlayer();
      try {
        await TrackPlayer.add({ url: tone, id: "tone", title: "Qualification tone" });
        await TrackPlayer.play();
        await observe(
          () => TrackPlayer.getProgress(),
          (s) => s.position > 0,
          "track progress",
        );
        await TrackPlayer.pause();
        await observe(
          () => TrackPlayer.getPlaybackState(),
          (s) => s.state === State.Paused,
          "track pause",
        );
        await TrackPlayer.seekTo(2);
        await observe(
          () => TrackPlayer.getProgress(),
          (s) => s.position >= 1.8,
          "track seek",
        );
      } finally {
        await TrackPlayer.reset();
      }
    },
  ],
  [
    "store",
    async () => {
      await Iap.initConnection();
      try {
        const catalog = await Iap.fetchProducts({ skus: ["TS1"], type: "subs" });
        assert(
          catalog.some((p) => p.id === "TS1"),
          "Missing fake SKU",
        );
        const receipt = await Iap.requestPurchase({
          type: "subs",
          request: { roku: { sku: "TS1" } },
        });
        assert(
          [receipt].flat().some((p) => p?.productId === "TS1"),
          "Missing fake order receipt",
        );
        assert(
          (await Iap.getAvailablePurchases()).some((p) => p.productId === "TS1"),
          "Missing restored fake SKU",
        );
        Purchases.configure({ apiKey: "test_only", appUserID: "tour" });
        const info = await Purchases.restorePurchases();
        assert(
          info.entitlements.active.premium?.productIdentifier === "TS1",
          "Missing restored fake entitlement",
        );
      } finally {
        await Iap.endConnection();
      }
    },
  ],
  [
    "services",
    async () => {
      assert(Updates.isEnabled === false, "Updates unexpectedly enabled");
      const envelopes = [];
      Sentry.init({
        dsn: "https://fixture@qualification.invalid/1",
        defaultIntegrations: false,
        enableNative: false,
        sendClientReports: false,
        transport: () => ({
          send: async (env) => {
            envelopes.push(env);
            return { statusCode: 200 };
          },
          flush: async () => true,
        }),
      });
      const id = Sentry.captureMessage("Roku tour envelope");
      await Sentry.flush(5000);
      assert(
        envelopes.some(
          (e) => e[0]?.event_id === id && JSON.stringify(e).includes("Roku tour envelope"),
        ),
        "JS SDK did not send the test envelope",
      );
    },
  ],
];
export default function App() {
  const [index, setIndex] = useState(0),
    [error, setError] = useState("");
  const busy = useRef(false);
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (busy.current) return true;
      if (index === 0 && !error) return false;
      setError("");
      setIndex(0);
      return true;
    });
    return () => sub.remove();
  }, [index, error]);
  const step = steps[index];
  const id = error ? "failed" : (step?.[0] ?? "complete");
  async function run() {
    if (!step || busy.current || error) return;
    busy.current = true;
    try {
      await step[1]();
      setIndex(index + 1);
    } catch (e) {
      setError(String(e?.message ?? e));
    } finally {
      busy.current = false;
    }
  }
  return (
    <View style={{ flex: 1, justifyContent: "center", padding: 72, backgroundColor: "#172338" }}>
      <BlurView intensity={35} tint="dark" style={{ padding: 30 }}>
        <Text style={{ fontSize: 36, color: "white" }}>Media services qualification</Text>
        <Pressable
          key={id}
          nativeID={"tour-" + id}
          hasTVPreferredFocus
          onPress={run}
          style={{ padding: 24 }}
        >
          <Text style={{ fontSize: 30, color: "white" }}>
            {error || (step ? "Run " + step[0] : "All six checks passed")}
          </Text>
        </Pressable>
      </BlurView>
    </View>
  );
}
