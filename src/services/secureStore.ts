import { nativeDeviceServices } from "../react-native/environment";
import { RokuHostError } from "../scene/sceneGraph.types";

export const AFTER_FIRST_UNLOCK = "AFTER_FIRST_UNLOCK";
export const AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY = "AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY";
export const ALWAYS = "ALWAYS";
export const ALWAYS_THIS_DEVICE_ONLY = "ALWAYS_THIS_DEVICE_ONLY";
export const WHEN_PASSCODE_SET_THIS_DEVICE_ONLY = "WHEN_PASSCODE_SET_THIS_DEVICE_ONLY";
export const WHEN_UNLOCKED = "WHEN_UNLOCKED";
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = "roku-device-private";

type SecureStoreOptions = { keychainAccessible?: string; requireAuthentication?: boolean };

function checkPolicy(options?: SecureStoreOptions) {
  if (
    options?.requireAuthentication ||
    (options &&
      Object.hasOwn(options, "keychainAccessible") &&
      options.keychainAccessible !== WHEN_UNLOCKED_THIS_DEVICE_ONLY)
  )
    throw new RokuHostError(
      "C21_SECRET_POLICY",
      "This secure-store policy requires a device capability that Roku does not provide",
    );
}
export async function getItemAsync(key: string, options?: SecureStoreOptions) {
  checkPolicy(options);
  return nativeDeviceServices().storage.read("secure", key);
}
export async function setItemAsync(key: string, value: string, options?: SecureStoreOptions) {
  checkPolicy(options);
  if (typeof value !== "string") throw new TypeError("SecureStore values must be strings");
  await nativeDeviceServices().storage.write("secure", key, value);
}
export async function deleteItemAsync(key: string, options?: SecureStoreOptions) {
  checkPolicy(options);
  return nativeDeviceServices().storage.write("secure", key, null);
}
