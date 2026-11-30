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
import cover from "./catalog-cover.png";

// One screen that calls each library adapter the way an app would and shows
// what came back. The device journey reads the results from the scene.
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
];

function Insets({ onResult }: { onResult: (name: string, detail: string) => void }) {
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
  const total = checks.length + 2;
  const done = Object.keys(results).length;
  const passed = Object.values(results).filter((value) => value.startsWith("PASS")).length;
  return (
    <SafeAreaProvider>
      <View style={{ width: 1920, height: 1080, padding: 60, backgroundColor: "#101014" }}>
        <Text nativeID="tour-title" style={{ fontSize: 36, color: "white" }}>
          Adapter tour
        </Text>
        <Insets onResult={record} />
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
        </View>
        {[...checks.map(([name]) => name), "safe-area", "fast-image"].map((name) => (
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
