import { degraded } from "../host/degrade";

/** Phone and gamepad-oriented React Native modules that apps call without
 * checking the platform. A Roku remote has no equivalent, so each call is an
 * accepted no-op. Nothing here reports device state it does not have. */
const noop = (): void => undefined;

/** Apple TV remote hooks. The Roku Back button is always delivered through
 * `BackHandler`, and there is no touch surface to enable. */
export const TVEventControl = Object.freeze({
  enableTVMenuKey: noop,
  disableTVMenuKey: noop,
  enableTVPanGesture: noop,
  disableTVPanGesture: noop,
  enableGestureHandlersCancelTouches: noop,
  disableGestureHandlersCancelTouches: noop,
});
export const TVMenuControl = Object.freeze({
  enableTVMenuKey: noop,
  disableTVMenuKey: noop,
});

/** Roku has no in-app LogBox overlay; log filtering belongs to the host console. */
export const LogBox = Object.freeze({
  addConsoleLog: noop as (level: "warn" | "error", ...args: unknown[]) => void,
  addException: noop as (error: unknown) => void,
  addLog: noop as (log: unknown) => void,
  clearAllLogs: noop,
  isInstalled: () => false,
  ignoreLogs: noop as (patterns: ReadonlyArray<string | RegExp>) => void,
  ignoreAllLogs: noop as (ignore?: boolean) => void,
  install: noop,
  uninstall: noop,
});

export interface I18nManagerConstants {
  readonly isRTL: boolean;
  readonly doLeftAndRightSwapInRTL: boolean;
  readonly localeIdentifier?: string;
}
/** The channel is laid out left to right; right-to-left flipping is not offered. */
export const I18nManager = Object.freeze({
  isRTL: false,
  doLeftAndRightSwapInRTL: true,
  allowRTL: noop as (allowRTL: boolean) => void,
  forceRTL: noop as (forceRTL: boolean) => void,
  swapLeftAndRightInRTL: noop as (flipStyles: boolean) => void,
  getConstants: (): I18nManagerConstants =>
    Object.freeze({ isRTL: false, doLeftAndRightSwapInRTL: true }),
});

/** Roku remotes and TVs have no vibration motor. */
export const Vibration = Object.freeze({
  vibrate(_pattern?: number | number[], _repeat?: boolean): void {
    degraded(
      "C32_PLATFORM_API",
      "Roku remotes and TVs have no vibration motor; Vibration.vibrate does nothing.",
      "Vibration",
    );
  },
  cancel: noop,
});
