import { createElement } from "react";
import { expect, it, vi } from "vitest";
import * as worklets from "../animation/worklets";
import { developmentWarnings } from "../host/degrade.fixture";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { Text } from "../react-native/primitives";
import * as info from "../services/deviceInfo";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";

const warnings = developmentWarnings();

it("reports unavailable optional device facts without inventing capabilities or identifiers", async () => {
  const facts = {
    getAppSetId: { id: "", scope: 0 },
    getAvailableLocationProviders: {},
    getAvailableLocationProvidersSync: {},
    getBrightness: 0,
    getBrightnessSync: 0,
    getDeviceToken: "",
    getFontScaleSync: 0,
    getFreeDiskStorageOld: 0,
    getFreeDiskStorageOldSync: 0,
    getHostNames: [],
    getHostNamesSync: [],
    getInstallReferrer: "",
    getInstallReferrerSync: "",
    getStartupTime: 0,
    getStartupTimeSync: 0,
    getSupportedMediaTypeList: [],
    getSupportedMediaTypeListSync: [],
    getTotalDiskCapacityOld: 0,
    getTotalDiskCapacityOldSync: 0,
    hasGms: false,
    hasGmsSync: false,
    hasHms: false,
    hasHmsSync: false,
    isBluetoothHeadphonesConnected: false,
    isBluetoothHeadphonesConnectedSync: false,
    isCameraPresent: false,
    isCameraPresentSync: false,
    isLowBatteryLevel: false,
    isLowRamDevice: false,
    isTabletMode: false,
    isWiredHeadphonesConnected: false,
    isWiredHeadphonesConnectedSync: false,
    supported32BitAbis: [],
    supported32BitAbisSync: [],
    supported64BitAbis: [],
    supported64BitAbisSync: [],
  };
  const names = Object.keys(facts) as (keyof typeof facts)[];
  const resolved = await Promise.all(names.map((name) => info[name]()));
  for (const [index, name] of names.entries()) {
    expect(resolved[index], name).toEqual(facts[name]);
    expect(
      warnings.all().filter((line) => line.includes(`react-native-device-info.${name} `)),
    ).toHaveLength(1);
  }
});

it("allows a mounted settings screen to display idle optional device observations", async () => {
  const graph = new RecordingSceneGraph();
  const root = createNativeRoot(graph, {
    viewport: { width: 420, height: 260 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 100 }) },
  });
  const measurements = vi.fn();
  function Settings() {
    measurements(
      info.useBrightness(),
      info.useIsBluetoothHeadphonesConnected(),
      info.useIsWiredHeadphonesConnected(),
    );
    return createElement(Text, null, "Device settings");
  }
  try {
    root.render(createElement(Settings));
    await root.whenCommitted();
    expect(measurements).toHaveBeenCalledExactlyOnceWith(
      null,
      { loading: false, result: false },
      { loading: false, result: false },
    );
    expect([...graph.nodes.values()].some((node) => node.fields.text === "Device settings")).toBe(
      true,
    );
  } finally {
    root.unmount();
  }
});

it("leaves unsupported native Worklets serialization without transferable values", () => {
  const callback = vi.fn();
  const arrayBuffer = new ArrayBuffer(4);
  const values = {
    createSerializableImport: ["pkg:/modules/entry", "setup"],
    createSerializableString: ["label"],
    createSerializableNumber: [2],
    createSerializableBoolean: [true],
    createSerializableBigInt: [2n],
    createSerializableUndefined: [undefined],
    createSerializableNull: [null],
    createSerializableTurboModuleLike: [{ moduleName: "Example" }],
    createSerializableObject: [{ title: "screen" }],
    createSerializableHostObject: [{ handle: {} }],
    createSerializableArray: [[1, 2, 3]],
    createSerializableArrayBuffer: [arrayBuffer],
    createSerializableMap: [new Map([["x", 1]])],
    createSerializableSet: [new Set([1, 2])],
    createSerializableError: [new Error("app event")],
    createSerializableRegExp: [/test/i],
    createSerializableArrayBufferView: [new Uint8Array(arrayBuffer)],
    createSerializableInitializer: [callback],
    createSerializableNonWorkletFunction: [callback],
    createSerializableWorklet: [callback],
    createCustomSerializable: [{ x: 1 }],
    createShareable: [{ value: 1 }],
  } as const;
  for (const name of Object.keys(values) as (keyof typeof values)[]) {
    const serialize = worklets.WorkletsModule[name] as (...input: unknown[]) => object;
    const result = serialize(...values[name]);
    expect(result, name).toEqual({});
    expect(Object.getPrototypeOf(result), name).toBe(Object.prototype);
  }
  expect(callback).not.toHaveBeenCalled();
});

it("leaves the unavailable native scheduler and its caches idle", () => {
  const callback = vi.fn();
  const module = worklets.WorkletsModule;
  const invoke = (operation: (...args: unknown[]) => unknown) => operation(callback);
  expect(invoke(module.scheduleOnRN)).toBeUndefined();
  expect(invoke(module.scheduleOnUI)).toBeUndefined();
  expect(invoke(module.scheduleOnRuntime)).toBeUndefined();
  expect(invoke(module.registerCustomSerializable)).toBeUndefined();
  expect(invoke(module.runOnUISync)).toEqual({});
  expect(invoke(module.createWorkletRuntime)).toEqual({ name: "", runtimeId: 0 });
  expect(invoke(worklets.registerCustomSerializable)).toBeUndefined();
  for (const cache of [worklets.serializableMappingCache, worklets.shareableMappingCache]) {
    expect(invoke(cache.set)).toBeUndefined();
    expect(invoke(cache.get)).toMatchObject({ description: "", toString: null });
  }
  expect(worklets.setDynamicFeatureFlag("test-flag", true)).toBeUndefined();
  expect(worklets.getDynamicFeatureFlag("test-flag")).toBe(false);
  expect(worklets.getStaticFeatureFlag("test-flag")).toBe(false);
  expect(worklets.getUIRuntimeHolder()).toEqual({});
  expect(worklets.getUISchedulerHolder()).toEqual({});
  expect(callback).not.toHaveBeenCalled();
});
