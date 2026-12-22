import { nativeDeviceServices } from "../react-native/environment";
import { RokuHostError } from "../scene/sceneGraph.types";

export const AFTER_FIRST_UNLOCK = "AFTER_FIRST_UNLOCK";
export const AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY = "AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY";
export const ALWAYS = "ALWAYS";
export const ALWAYS_THIS_DEVICE_ONLY = "ALWAYS_THIS_DEVICE_ONLY";
export const WHEN_PASSCODE_SET_THIS_DEVICE_ONLY = "WHEN_PASSCODE_SET_THIS_DEVICE_ONLY";
export const WHEN_UNLOCKED = "WHEN_UNLOCKED";
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = "roku-device-private";

type SecureStoreOptions = {
  keychainService?: string;
  accessGroup?: string;
  keychainAccessible?: string;
  requireAuthentication?: boolean;
};

function checkNamespace(options?: SecureStoreOptions) {
  if (options?.keychainService !== undefined || options?.accessGroup !== undefined)
    throw new RokuHostError(
      "C21_SECRET_POLICY",
      "Roku SecureStore supports only the default service and access group",
    );
}
function checkPolicy(options?: SecureStoreOptions) {
  // Keychain accessibility is an iOS setting. Like Android, Roku ignores it.
  if (options?.requireAuthentication)
    throw new RokuHostError(
      "C21_SECRET_POLICY",
      "This secure-store policy requires a device capability that Roku does not provide",
    );
}
export async function getItemAsync(key: string, options?: SecureStoreOptions) {
  checkNamespace(options);
  const value = await nativeDeviceServices().storage.read("secure", key);
  if (value !== null) checkPolicy(options);
  return value;
}
export async function setItemAsync(key: string, value: string, options?: SecureStoreOptions) {
  checkNamespace(options);
  checkPolicy(options);
  if (typeof value !== "string") throw new TypeError("SecureStore values must be strings");
  await nativeDeviceServices().storage.write("secure", key, value);
}
export async function deleteItemAsync(key: string, options?: SecureStoreOptions) {
  checkNamespace(options);
  return nativeDeviceServices().storage.write("secure", key, null);
}

export * from "../compatibility/secureStore";
