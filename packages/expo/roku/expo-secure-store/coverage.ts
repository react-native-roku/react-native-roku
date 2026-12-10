/**
 * What expo-secure-store 58.0.3 gets from its native side on Roku.
 *
 * Values live in the channel's device registry, `secure` section. That keeps them from other
 * channels; it is not a secure enclave, so protection the library promises that Roku
 * cannot keep is refused and not pretended.
 */
import { no, partial, works, count, type Table } from "../shared/coverage.ts";

export { count };

const accessibility = no(
  "an iOS Keychain setting; accepted and ignored, as on Android. The constant exists so comparisons work",
);

export const module: Table = {
  AFTER_FIRST_UNLOCK: accessibility,
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: accessibility,
  ALWAYS: accessibility,
  WHEN_PASSCODE_SET_THIS_DEVICE_ONLY: accessibility,
  ALWAYS_THIS_DEVICE_ONLY: accessibility,
  WHEN_UNLOCKED: accessibility,
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: accessibility,
  getValueWithKeyAsync: partial(
    "works; with requireAuthentication a value that exists rejects with ERR_UNAVAILABLE, as there is no prompt to show",
  ),
  setValueWithKeyAsync: partial(
    "works; with requireAuthentication it rejects with ERR_UNAVAILABLE",
  ),
  deleteValueWithKeyAsync: works,
  getValueWithKeySync: no(
    "throws ERR_UNAVAILABLE: the registry is asynchronous, so a synchronous read could only guess",
  ),
  setValueWithKeySync: no(
    "throws ERR_UNAVAILABLE: a synchronous write could not tell the app whether it was kept",
  ),
  canUseBiometricAuthentication: works,
};

export const modules: Table = {
  ExpoSecureStore: works,
};
