import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import amplitudeFactory from "../../legacy/builtInModules/AmplitudeReactNative";
import connectivityFactory from "../../legacy/builtInModules/AmplitudeReactNativeConnectivity";
import {
  bindNativeEnvironment,
  NativeModules as platformModules,
} from "../react-native/environment";
import { NativeSystemState } from "../react-native/NativeSystemState";
import { NativeEventEmitter } from "../react-native/nativeModules";
import { registerNativeModule } from "./nativeModuleRegistry";

// The build registers these when @amplitude/analytics-react-native is installed.
registerNativeModule("AmplitudeReactNative", amplitudeFactory);
registerNativeModule("AmplitudeReactNativeConnectivity", connectivityFactory);
const NativeModules = platformModules as Record<string, any>;

const warnings = developmentWarnings();

it("gives Amplitude queried Roku facts and no mobile identifiers or legacy events", async () => {
  const release = bindNativeEnvironment({
    viewport: { width: 640, height: 360 },
    describeDevice: () => ({
      modelName: "Ultra",
      vendor: "Roku",
      appVersion: "3.4.5",
      osVersion: "16.0",
      locale: "en_US",
      country: "US",
      uniqueId: "never in analytics context",
    }),
  });
  try {
    const context = await NativeModules.AmplitudeReactNative.getApplicationContext({
      country: false,
      deviceManufacturer: false,
    });
    expect(context).toEqual({
      platform: "Roku",
      osName: "Roku OS",
      osVersion: "16.0",
      deviceModel: "Ultra",
      language: "en-US",
      version: "3.4.5",
    });
    expect(await NativeModules.AmplitudeReactNative.getLegacyEvents()).toEqual([]);
    expect(await NativeModules.AmplitudeReactNative.getLegacySessionData()).toEqual({});
  } finally {
    release();
  }
});

it("delivers network updates and retires subscriptions through listener faults", async () => {
  const system = new NativeSystemState();
  const release = bindNativeEnvironment({ viewport: { width: 640, height: 360 }, system });
  const native = NativeModules.AmplitudeReactNativeConnectivity;
  const receive = vi.fn();
  const emitter = new NativeEventEmitter(native);
  const event = "AmplitudeNetworkConnectivityChanged";
  const subscriptions = [
    emitter.addListener(event, () => {
      throw Error("connectivity observer threw");
    }),
    emitter.addListener(event, async () => {
      throw Error("connectivity observer rejected");
    }),
    emitter.addListener(event, receive),
  ];
  try {
    await expect(native.getNetworkConnectivityStatus()).rejects.toThrow("current network state");
    system.publish({ network: { connected: true, internet: false } });
    expect(await native.getNetworkConnectivityStatus()).toEqual({ isConnected: false });
    system.publish({ network: { connected: false } });
    system.publish({ network: { connected: true } });
    expect(receive.mock.calls).toEqual([[{ isConnected: false }], [{ isConnected: true }]]);
    for (const subscription of subscriptions) subscription.remove();
    system.publish({ network: { connected: false } });
    expect(receive).toHaveBeenCalledTimes(2);
    expect(warnings.count("RNR_AMPLITUDE_CONNECTIVITY_OBSERVER")).toBe(1);
  } finally {
    for (const subscription of subscriptions) subscription.remove();
    release();
  }
  expect(system.listenerCount).toBe(0);
});
