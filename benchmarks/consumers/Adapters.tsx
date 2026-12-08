import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import NetInfo from "@react-native-community/netinfo";
import DeviceInfo from "react-native-device-info";
import * as Localize from "react-native-localize";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import LinearGradient from "react-native-linear-gradient";
import { LinearGradient as ExpoLinearGradient } from "expo-linear-gradient";
import FastImage from "react-native-fast-image";
import Svg, { Circle } from "react-native-svg";
import Constants from "expo-constants";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import * as Device from "expo-device";
import * as Application from "expo-application";
import * as Localization from "expo-localization";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { EventEmitter, useEvent } from "expo";
import { Image as ExpoImage } from "expo-image";
import D11FastImage from "@d11/react-native-fast-image";
import { isLoaded, useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import { isAvailableAsync, useKeepAwake } from "expo-keep-awake";
import { openBrowserAsync } from "expo-web-browser";
import { FlashList } from "@shopify/flash-list";
import { Asset } from "expo-asset";
import cover from "./catalog-cover.png";

// One screen that calls each library adapter the way an app would and shows
// what came back. The device journey reads the results from the scene, and
// checks the SVG's and the gradients' pixels in a screenshot.
type Check = readonly [name: string, run: () => unknown | Promise<unknown>];
const nonEmpty = (value: unknown, what: string) => {
  if (typeof value !== "string" || !value) throw Error(`${what} is ${JSON.stringify(value)}`);
  return value;
};
const checks: readonly Check[] = [
  [
    "async-storage",
    async () => {
      await AsyncStorage.setItem("adapter-tour", "v1");
      const value = await AsyncStorage.getItem("adapter-tour");
      await AsyncStorage.removeItem("adapter-tour");
      if (value !== "v1" || (await AsyncStorage.getItem("adapter-tour")) !== null)
        throw Error(`read ${value}`);
      return "round trip";
    },
  ],
  [
    "netinfo",
    async () => {
      const state = await NetInfo.fetch();
      if (state.isConnected !== true) throw Error(`connected ${state.isConnected}`);
      return state.type;
    },
  ],
  [
    "device-info",
    () => {
      if (DeviceInfo.getBrand() !== "Roku") throw Error(DeviceInfo.getBrand());
      return nonEmpty(DeviceInfo.getModel(), "model");
    },
  ],
  [
    "localize",
    () =>
      `${nonEmpty(Localize.getLocales()[0]?.languageTag, "locale")} ${nonEmpty(Localize.getTimeZone(), "zone")}`,
  ],
  [
    "expo-crypto",
    () => {
      const uuid = Crypto.randomUUID();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(uuid))
        throw Error(uuid);
      if (Crypto.getRandomBytes(16).length !== 16) throw Error("random bytes");
      return "uuid";
    },
  ],
  [
    "expo-secure-store",
    async () => {
      await SecureStore.setItemAsync("adapter_tour", "secret");
      const value = await SecureStore.getItemAsync("adapter_tour");
      await SecureStore.deleteItemAsync("adapter_tour");
      if (value !== "secret") throw Error(`read ${value}`);
      return "round trip";
    },
  ],
  [
    "expo-device",
    () => {
      if (Device.brand !== "Roku" || Device.deviceType !== Device.DeviceType.TV)
        throw Error(`${Device.brand} ${Device.deviceType}`);
      return nonEmpty(Device.modelName, "model");
    },
  ],
  ["expo-application", () => nonEmpty(Application.applicationName, "application name")],
  ["expo-localization", () => nonEmpty(Localization.getLocales()[0]?.languageCode, "language")],
  ["expo-constants", () => nonEmpty(Constants.nativeAppVersion, "app version")],
  [
    "expo-asset",
    async () => {
      const [asset] = await Asset.loadAsync(cover);
      if (!asset?.downloaded || !asset.uri.startsWith("pkg:/images/"))
        throw Error(String(asset?.uri));
      return asset.type;
    },
  ],
  [
    "expo-keep-awake",
    async () => {
      if (await isAvailableAsync()) throw Error("reports keep awake as available");
      return "not available";
    },
  ],
  [
    "expo-web-browser",
    async () => {
      const error = await openBrowserAsync("https://example.com").then(
        () => undefined,
        (failure: unknown) => String(failure),
      );
      if (!error?.includes("C21_WEB_BROWSER")) throw Error(`opened: ${error}`);
      return "rejects";
    },
  ],
];

type Report = (name: string, detail: string) => void;

// As an Expo app does: hold the splash (on Roku, the AppLaunchComplete beacon)
// while the screen loads, and hide it once every check has reported.
const held = SplashScreen.preventAutoHideAsync();

// A Reanimated timing animation widens a box from 20 to 200 px; its finish
// callback reports through react-native-worklets' scheduleOnRN, as an app's
// worklet would. The journey also reads the box's final width from the scene.
function Animation({ onResult }: { onResult: Report }) {
  const progress = useSharedValue(0);
  const style = useAnimatedStyle(() => ({ width: 20 + progress.value * 180 }));
  useEffect(() => {
    const started = Date.now();
    progress.value = withTiming(1, { duration: 300 }, (finished) => {
      onResult(
        "reanimated",
        finished && progress.value === 1 ? `PASS ${Date.now() - started} ms` : `FAIL ${finished}`,
      );
      scheduleOnRN(onResult, "worklets", "PASS scheduleOnRN");
    });
  }, [progress, onResult]);
  return (
    <Animated.View
      nativeID="tour-animated"
      style={[{ height: 12, backgroundColor: "#facc15", marginTop: 12 }, style]}
    />
  );
}

// expo's EventEmitter and useEvent: an emitted event re-renders the hook's reader.
const emitter = new EventEmitter<{ ping: (value: string) => void }>();
function Events({ onResult }: { onResult: Report }) {
  const value = useEvent(emitter, "ping");
  useEffect(() => {
    if (value === undefined || value === null) emitter.emit("ping", "pong");
    else onResult("expo", value === "pong" ? "PASS useEvent" : `FAIL ${String(value)}`);
  }, [value, onResult]);
  return null;
}

// expo-font: the starter packages the Inter family and its faces, so useFonts
// reports them loaded; a name the build did not package is not loaded.
function Fonts({ onResult }: { onResult: Report }) {
  const [loaded, error] = useFonts({ Inter: 1, InterBold: 1 });
  useEffect(() => {
    onResult(
      "expo-font",
      loaded && !error && !isLoaded("NotPackaged")
        ? "PASS useFonts"
        : `FAIL ${loaded} ${String(error)} ${isLoaded("NotPackaged")}`,
    );
  }, [loaded, error, onResult]);
  return null;
}

function Insets({ onResult }: { onResult: Report }) {
  const insets = useSafeAreaInsets();
  useEffect(() => {
    const values = [insets.top, insets.right, insets.bottom, insets.left];
    onResult(
      "safe-area",
      values.every(Number.isFinite) ? `PASS ${values.join(",")}` : `FAIL ${values.join(",")}`,
    );
  }, [insets, onResult]);
  return null;
}

export default function Adapters() {
  // A screen that asks to stay awake still renders.
  useKeepAwake();
  const [results, setResults] = useState<Record<string, string>>({});
  const record = useState(
    () => (name: string, detail: string) =>
      setResults((current) => ({ ...current, [name]: detail })),
  )[0];
  useEffect(() => {
    for (const [name, run] of checks)
      Promise.resolve()
        .then(run)
        .then(
          (detail) => record(name, `PASS ${String(detail)}`),
          (error: unknown) =>
            record(name, `FAIL ${error instanceof Error ? error.message : String(error)}`),
        );
  }, [record]);
  // safe-area, fast-image, reanimated, worklets, expo, expo-image, d11-fast-image,
  // expo-font, expo-splash-screen, flash-list.
  const total = checks.length + 10;
  const done = Object.keys(results).length;
  const passed = Object.values(results).filter((value) => value.startsWith("PASS")).length;
  useEffect(() => {
    void held.then((holding) =>
      record("expo-splash-screen", holding ? "PASS held" : "FAIL not held"),
    );
  }, [record]);
  useEffect(() => {
    if (done === total) void SplashScreen.hideAsync();
  }, [done, total]);
  return (
    <SafeAreaProvider>
      <View style={{ width: 1920, height: 1080, padding: 60, backgroundColor: "#101014" }}>
        <Text nativeID="tour-title" style={{ fontSize: 36, color: "white" }}>
          Adapter tour
        </Text>
        <Insets onResult={record} />
        <Events onResult={record} />
        <Fonts onResult={record} />
        <View style={{ flexDirection: "row", gap: 24, marginVertical: 24 }}>
          <LinearGradient
            nativeID="tour-gradient"
            colors={["#3456c0", "#c03456"]}
            style={{ width: 200, height: 120, borderRadius: 12 }}
          />
          <ExpoLinearGradient
            nativeID="tour-expo-gradient"
            colors={["#34c056", "#3456c0"]}
            style={{ width: 200, height: 120 }}
          />
          <Svg nativeID="tour-svg" width={120} height={120} viewBox="0 0 120 120">
            <Circle cx={60} cy={60} r={50} fill="#facc15" />
          </Svg>
          <FastImage
            nativeID="tour-fast-image"
            source={cover}
            style={{ width: 200, height: 120 }}
            onLoad={() => record("fast-image", "PASS loaded")}
            onError={() => record("fast-image", "FAIL error")}
          />
          <ExpoImage
            nativeID="tour-expo-image"
            source={cover}
            style={{ width: 200, height: 120 }}
            onLoad={() => record("expo-image", "PASS loaded")}
            onError={() => record("expo-image", "FAIL error")}
          />
          <D11FastImage
            nativeID="tour-d11-fast-image"
            source={cover}
            style={{ width: 200, height: 120 }}
            onLoad={() => record("d11-fast-image", "PASS loaded")}
            onError={() => record("d11-fast-image", "FAIL error")}
          />
          <View nativeID="tour-flash-list" style={{ width: 300, height: 120 }}>
            <FlashList
              horizontal
              data={Array.from({ length: 40 }, (_, index) => index)}
              estimatedItemSize={88}
              keyExtractor={(item) => String(item)}
              onLoad={() => record("flash-list", "PASS onLoad")}
              renderItem={({ item }) => (
                <View
                  style={{ width: 80, height: 120, marginRight: 8, backgroundColor: "#303040" }}
                >
                  <Text style={{ fontSize: 18, color: "white" }}>{`Tile ${item}`}</Text>
                </View>
              )}
            />
          </View>
        </View>
        <Animation onResult={record} />
        {[
          ...checks.map(([name]) => name),
          "safe-area",
          "fast-image",
          "reanimated",
          "worklets",
          "expo",
          "expo-image",
          "d11-fast-image",
          "expo-font",
          "expo-splash-screen",
          "flash-list",
        ].map((name) => (
          <Text
            key={name}
            nativeID={`tour-result-${name}`}
            style={{ fontSize: 22, color: "white" }}
          >
            {`${name}: ${results[name] ?? "…"}`}
          </Text>
        ))}
        <Text nativeID="tour-summary" style={{ fontSize: 28, color: "white", marginTop: 16 }}>
          {done === total ? `Adapters: ${passed}/${total} passed` : `Adapters: ${done}/${total}`}
        </Text>
      </View>
    </SafeAreaProvider>
  );
}
