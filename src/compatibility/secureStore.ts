// Import-compatible fallbacks for upstream APIs that Roku cannot implement.
import { unavailableFunction } from "../host/adapterFallbacks";
import { RokuHostError } from "../scene/sceneGraph.types";

export const canUseBiometricAuthentication = /* @__PURE__ */ unavailableFunction(
  "expo-secure-store.canUseBiometricAuthentication",
  () => false,
);
export const getItem = /* @__PURE__ */ unavailableFunction("expo-secure-store.getItem", () => null);
export const isAvailableAsync = /* @__PURE__ */ unavailableFunction(
  "expo-secure-store.isAvailableAsync",
  () => Promise.resolve(false),
);
export function setItem(..._args: unknown[]): never {
  throw new RokuHostError(
    "C21_SECRET_POLICY",
    "SecureStore.setItem cannot encrypt values synchronously on Roku. Use SecureStore.setItemAsync.",
  );
}
