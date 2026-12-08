// Import-compatible fallbacks for upstream APIs that Roku cannot implement.
import { unavailableFunction } from "../host/adapterFallbacks";

export const WorkletsModule = {
  createSerializableImport: () => ({}),
  createSerializableString: () => ({}),
  createSerializableNumber: () => ({}),
  createSerializableBoolean: () => ({}),
  createSerializableBigInt: () => ({}),
  createSerializableUndefined: () => ({}),
  createSerializableNull: () => ({}),
  createSerializableTurboModuleLike: () => ({}),
  createSerializableObject: () => ({}),
  createSerializableHostObject: () => ({}),
  createSerializableArray: () => ({}),
  createSerializableArrayBuffer: () => ({}),
  createSerializableMap: () => ({}),
  createSerializableSet: () => ({}),
  createSerializableError: () => ({}),
  createSerializableRegExp: () => ({}),
  createSerializableArrayBufferView: () => ({}),
  createSerializableInitializer: () => ({}),
  createSerializableNonWorkletFunction: () => ({}),
  createSerializableWorklet: () => ({}),
  createCustomSerializable: () => ({}),
  registerCustomSerializable: () => undefined,
  createShareable: () => ({}),
  scheduleOnRN: () => undefined,
  scheduleOnUI: () => undefined,
  runOnUISync: () => ({}),
  createWorkletRuntime: () => ({ name: "", runtimeId: 0 }),
  scheduleOnRuntime: () => undefined,
};
export const getDynamicFeatureFlag = /* @__PURE__ */ unavailableFunction(
  "react-native-worklets.getDynamicFeatureFlag",
  () => false,
);
export const getStaticFeatureFlag = /* @__PURE__ */ unavailableFunction(
  "react-native-worklets.getStaticFeatureFlag",
  () => false,
);
export const getUIRuntimeHolder = /* @__PURE__ */ unavailableFunction(
  "react-native-worklets.getUIRuntimeHolder",
  () => ({}),
);
export const getUISchedulerHolder = /* @__PURE__ */ unavailableFunction(
  "react-native-worklets.getUISchedulerHolder",
  () => ({}),
);
export const registerCustomSerializable = /* @__PURE__ */ unavailableFunction(
  "react-native-worklets.registerCustomSerializable",
  () => undefined,
);
export const serializableMappingCache = {
  set: () => undefined,
  get: () => ({ toString: null, valueOf: null, description: "" }),
};
export const setDynamicFeatureFlag = /* @__PURE__ */ unavailableFunction(
  "react-native-worklets.setDynamicFeatureFlag",
  () => undefined,
);
export const shareableMappingCache = {
  set: () => undefined,
  get: () => ({ toString: null, valueOf: null, description: "" }),
};
