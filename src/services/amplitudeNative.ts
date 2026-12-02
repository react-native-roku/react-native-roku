import {
  nativeDeviceDescription,
  nativeNetworkFacts,
  subscribeNativeSystem,
} from "../react-native/environment";
import { DeviceEventEmitter } from "../react-native/nativeModules";
import { UnavailabilityError } from "./expoModuleClasses";

/** Native observations consumed by Amplitude's existing JS transport and event queue. */
export const amplitudeNative = Object.freeze({
  async getLegacyEvents(): Promise<string[]> {
    return [];
  },
  async getLegacySessionData() {
    return {};
  },
  removeLegacyEvent() {},
  async getApplicationContext(options: Readonly<Record<string, boolean>> = {}) {
    const device = nativeDeviceDescription();
    const values = {
      platform: "Roku",
      osName: "Roku OS",
      osVersion: device.osVersion,
      deviceManufacturer: device.vendor,
      deviceModel: device.modelName ?? device.model,
      language: device.locale?.replace(/_/g, "-"),
      country: device.country,
      version: device.appVersion,
    };
    return Object.fromEntries(
      Object.entries(values).filter(
        ([key, value]) => value !== undefined && options[key] !== false,
      ),
    );
  },
});

const networkEvent = "AmplitudeNetworkConnectivityChanged";
const connected = () => {
  const observation = nativeNetworkFacts();
  return observation?.internet ?? observation?.connected;
};
let unsubscribe: (() => void) | undefined;
let listenerCount = 0;
export const amplitudeConnectivity = Object.freeze({
  async getNetworkConnectivityStatus() {
    const isConnected = connected();
    if (isConnected === undefined)
      throw new UnavailabilityError("AmplitudeReactNativeConnectivity", "current network state");
    return { isConnected };
  },
  addListener(name: string) {
    listenerCount++;
    if (name !== networkEvent || unsubscribe) return;
    let last = connected();
    unsubscribe = subscribeNativeSystem((event) => {
      if (event.type !== "network") return;
      const isConnected = connected();
      if (isConnected === undefined || last === isConnected) return;
      last = isConnected;
      DeviceEventEmitter.emit(networkEvent, { isConnected });
    });
  },
  removeListeners(count: number) {
    listenerCount = Math.max(0, listenerCount - count);
    if (listenerCount === 0) {
      unsubscribe?.();
      unsubscribe = undefined;
    }
  },
});
