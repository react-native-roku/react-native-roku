import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { Text } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import DeviceInfo, { getModel, getUniqueId, getVersion } from "./deviceInfo";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
};

describe("react-native-device-info on Roku", () => {
  it("answers unknown without a mounted root, as the library does where a fact is missing", async () => {
    expect(getVersion()).toBe("unknown");
    expect(await getUniqueId()).toBe("unknown");
    expect(DeviceInfo.getBrand()).toBe("Roku");
    expect(DeviceInfo.getDeviceType()).toBe("Tv");
  });

  it("answers emulator questions before any root has mounted", async () => {
    expect(DeviceInfo.isEmulatorSync()).toBe(false);
    await expect(DeviceInfo.isEmulator()).resolves.toBe(false);
    expect(DeviceInfo.useIsEmulator()).toEqual({ loading: false, result: false });
  });

  it("recognizes a Roku Cloud Emulator model", async () => {
    const root = createNativeRoot(new RecordingSceneGraph(), {
      viewport: { width: 640, height: 360 },
      text,
      describeDevice: () => ({ model: "2900X" }),
    });
    try {
      expect(DeviceInfo.isEmulatorSync()).toBe(true);
      await expect(DeviceInfo.isEmulator()).resolves.toBe(true);
      expect(DeviceInfo.useIsEmulator()).toEqual({ loading: false, result: true });
    } finally {
      root.unmount();
    }
  });

  it("reads the device and channel once, on first use", async () => {
    let reads = 0;
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, {
      viewport: { width: 640, height: 360 },
      text,
      describeDevice: () => {
        reads++;
        return {
          model: "4850X",
          modelName: "Roku Ultra",
          vendor: "Roku",
          modelType: "STB",
          osVersion: "16.0.4",
          osBuild: "4184",
          uniqueId: "client-id",
          appId: "dev",
          appTitle: "My TV App",
          appVersion: "1.2.3",
        };
      },
    });
    try {
      root.render(createElement(Text, {}, "app"));
      expect(reads).toBe(0);
      expect(getVersion()).toBe("1.2.3");
      expect(DeviceInfo.getBuildNumber()).toBe("3");
      expect(DeviceInfo.getReadableVersion()).toBe("1.2.3.3");
      expect(DeviceInfo.getApplicationName()).toBe("My TV App");
      expect(DeviceInfo.getBundleId()).toBe("dev");
      expect(await getUniqueId()).toBe("client-id");
      expect(DeviceInfo.getUniqueIdSync()).toBe("client-id");
      expect(getModel()).toBe("Roku Ultra");
      expect(DeviceInfo.getDeviceId()).toBe("4850X");
      expect(await DeviceInfo.getManufacturer()).toBe("Roku");
      expect(DeviceInfo.getSystemName()).toBe("Roku OS");
      expect(DeviceInfo.getSystemVersion()).toBe("16.0.4");
      expect(await DeviceInfo.getBuildId()).toBe("4184");
      expect(DeviceInfo.isTablet()).toBe(false);
      expect(await DeviceInfo.isEmulator()).toBe(false);
      expect(await DeviceInfo.getBatteryLevel()).toBe(-1);
      expect(await DeviceInfo.getIpAddress()).toBe("unknown");
      expect(DeviceInfo.useIsEmulator()).toEqual({ loading: false, result: false });
      expect(reads).toBe(1);
    } finally {
      root.unmount();
    }
  });

  it("reads as unknown when the device cannot describe itself", () => {
    const scene = new RecordingSceneGraph();
    const root = createNativeRoot(scene, {
      viewport: { width: 640, height: 360 },
      text,
      describeDevice: () => {
        throw new Error("no device");
      },
    });
    try {
      expect(getVersion()).toBe("unknown");
      expect(getModel()).toBe("unknown");
    } finally {
      root.unmount();
    }
  });
});
