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
  // Keychain accessibility is an iOS setting. Like Android, Roku ignores it.
  if (options?.requireAuthentication)
    throw new RokuHostError(
      "C21_SECRET_POLICY",
      "This secure-store policy requires a device capability that Roku does not provide",
    );
}
export async function getItemAsync(key: string, options?: SecureStoreOptions) {
  const value = await nativeDeviceServices().storage.read("secure", key);
  if (value !== null) checkPolicy(options);
  return value;
}
export async function setItemAsync(key: string, value: string, options?: SecureStoreOptions) {
  checkPolicy(options);
  if (typeof value !== "string") throw new TypeError("SecureStore values must be strings");
  await nativeDeviceServices().storage.write("secure", key, value);
}
export async function deleteItemAsync(key: string, _options?: SecureStoreOptions) {
  return nativeDeviceServices().storage.write("secure", key, null);
}

export * from "../compatibility/secureStore";
