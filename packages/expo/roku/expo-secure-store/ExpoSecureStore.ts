/**
 * Roku implementation of the `ExpoSecureStore` native module.
 *
 * The members are those of ios/SecureStoreModule.swift: seven accessibility constants,
 * `getValueWithKeyAsync`, `setValueWithKeyAsync`, `deleteValueWithKeyAsync`,
 * `getValueWithKeySync`, `setValueWithKeySync` and `canUseBiometricAuthentication`.
 *
 * Values live in the channel's device registry, in the `secure` section, the same
 * section and key layout react-native-roku's built-in expo-secure-store used, so a
 * value written by one is read by the other. The registry is not a secure
 * enclave: it keeps a value away from other channels, not from someone who
 * opens the device's registry. Things SecureStore promises that Roku cannot keep are
 * therefore refused instead of pretended:
 *
 *   - `requireAuthentication: true` rejects with ERR_UNAVAILABLE (there is no
 *     biometric or passcode prompt to check), for a write and for a read of a value
 *     that exists;
 *   - `canUseBiometricAuthentication()` is false, as on tvOS;
 *   - the `...Sync` functions throw ERR_UNAVAILABLE: the registry is asynchronous, so a
 *     synchronous read would have to answer "not found" for a value that is there.
 *
 * The accessibility options (`keychainAccessible`) are an iOS setting; Android ignores
 * them, and so does this.
 */
import { UnavailabilityError } from "../shared/errors.ts";

/** The part of react-native-roku's platform object this module uses. */
type RokuPlatform = {
  storage(section: string): {
    read(key: string): Promise<string | null>;
    write(key: string, value: string | null): Promise<void>;
  };
};

/** The registry section the built-in expo-secure-store has always used. */
const SECTION = "secure";

interface SecureStoreOptions {
  keychainService?: string;
  accessGroup?: string;
  keychainAccessible?: number;
  requireAuthentication?: boolean;
}

/** The values of ios/SecureStoreAccessible.swift. */
const accessibility = {
  AFTER_FIRST_UNLOCK: 0,
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
  ALWAYS: 2,
  WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: 3,
  ALWAYS_THIS_DEVICE_ONLY: 4,
  WHEN_UNLOCKED: 5,
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
} as const;

function checkNamespace(options?: SecureStoreOptions) {
  if (options?.keychainService !== undefined || options?.accessGroup !== undefined)
    throw new UnavailabilityError("expo-secure-store", "keychainService or accessGroup");
}

function refuseAuthentication(options: SecureStoreOptions | undefined, member: string): void {
  if (options?.requireAuthentication)
    throw new UnavailabilityError("expo-secure-store", `${member} with requireAuthentication`);
}

export default function createExpoSecureStore(platform: RokuPlatform) {
  const store = platform.storage(SECTION);
  return {
    ...accessibility,
    getValueWithKeyAsync: async (
      key: string,
      options?: SecureStoreOptions,
    ): Promise<string | null> => {
      checkNamespace(options);
      const value = await store.read(key);
      if (value !== null) refuseAuthentication(options, "getValueWithKeyAsync");
      return value;
    },
    setValueWithKeyAsync: async (
      value: string,
      key: string,
      options?: SecureStoreOptions,
    ): Promise<boolean> => {
      checkNamespace(options);
      refuseAuthentication(options, "setValueWithKeyAsync");
      await store.write(key, value);
      return true;
    },
    deleteValueWithKeyAsync: async (key: string, _options?: SecureStoreOptions): Promise<void> => {
      checkNamespace(_options);
      await store.write(key, null);
    },
    getValueWithKeySync: (_key: string, _options?: SecureStoreOptions): never => {
      throw new UnavailabilityError("expo-secure-store", "getValueWithKeySync");
    },
    setValueWithKeySync: (_value: string, _key: string, _options?: SecureStoreOptions): never => {
      throw new UnavailabilityError("expo-secure-store", "setValueWithKeySync");
    },
    canUseBiometricAuthentication: (): boolean => false,
  };
}
