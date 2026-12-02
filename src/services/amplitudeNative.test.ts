import { expect, it, vi } from "vitest";
import { bindNativeEnvironment, NativeModules } from "../react-native/environment";
import { NativeSystemState } from "../react-native/NativeSystemState";
import { NativeEventEmitter } from "../react-native/nativeModules";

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

it("observes changed network status and removes the subscription cleanly", async () => {
  const system = new NativeSystemState();
  const release = bindNativeEnvironment({ viewport: { width: 640, height: 360 }, system });
  const native = NativeModules.AmplitudeReactNativeConnectivity;
  const receive = vi.fn();
  const subscription = new NativeEventEmitter(native).addListener(
    "AmplitudeNetworkConnectivityChanged",
    receive,
  );
  try {
    await expect(native.getNetworkConnectivityStatus()).rejects.toThrow("current network state");
    system.publish({ network: { connected: true, internet: false } });
    expect(await native.getNetworkConnectivityStatus()).toEqual({ isConnected: false });
    system.publish({ network: { connected: false } });
    system.publish({ network: { connected: true } });
    expect(receive.mock.calls).toEqual([[{ isConnected: false }], [{ isConnected: true }]]);
    subscription.remove();
    system.publish({ network: { connected: false } });
    expect(receive).toHaveBeenCalledTimes(2);
  } finally {
    subscription.remove();
    release();
  }
  expect(system.listenerCount).toBe(0);
});
