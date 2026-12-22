import {
  nativeDeviceDescription,
  nativeNetworkFacts,
  nativeTimeZone,
  nativeViewportDimensions,
} from "../../src/react-native/environment";

const connections: ReadonlyMap<string, string> = new Map([
  ["wificonnection", "wifi"],
  ["wiredconnection", "ethernet"],
]);

/** Segment owns the event queue and delivery. These fields describe the mounted Roku channel. */
export const analyticsReactNative = Object.freeze({
  async getContextInfo(config?: { collectDeviceId?: boolean }) {
    const device = nativeDeviceDescription();
    const screen = nativeViewportDimensions();
    const network = nativeNetworkFacts();
    const networkType =
      network &&
      (network.connected ? connections.get(network.connectionType?.toLowerCase() ?? "") : "none");
    return {
      appName: device.appTitle,
      appVersion: device.appVersion,
      buildNumber: /^\d+\.\d+\.(\d+)$/.exec(device.appVersion ?? "")?.[1],
      bundleId: device.appId,
      locale: device.locale?.replace(/_/g, "-"),
      networkType,
      osName: "Roku OS",
      osVersion: device.osVersion,
      screenWidth: screen?.width,
      screenHeight: screen?.height,
      screenDensity: screen?.scale,
      timezone: nativeTimeZone(),
      manufacturer: device.vendor,
      model: device.model,
      deviceName: device.modelName,
      deviceId: config?.collectDeviceId === true ? device.uniqueId : undefined,
      deviceType: "tv",
    };
  },
});

/** Sovran uses AsyncStorage on Roku and only requires a distinct native event name. */
export const sovranNative = Object.freeze({
  getConstants: () => ({ ON_STORE_ACTION: "RokuSovranStoreAction" }),
});
