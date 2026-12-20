/**
 * Roku implementation of the `ExpoSplashScreen` native module.
 *
 * Roku shows its own splash until the channel's first frame and measures the launch
 * up to the AppLaunchComplete signal. `preventAutoHideAsync` holds that signal back and
 * `hide` lets it go, so Roku records the launch as complete when the app says it is
 * ready. Nothing is drawn over the app.
 *
 * The members are the ones ios/SplashScreenModule.swift defines. The two `internal`
 * functions are what expo-router calls: it holds the splash while the first route
 * loads (`internalPreventAutoHideAsync`) and lets go afterwards unless the app took
 * control with its own `preventAutoHideAsync` (`internalMaybeHideAsync`).
 */

/** The part of react-native-roku's platform object this module uses. */
type RokuPlatform = { launch: { hold(): void; release(): void } };

export default function createExpoSplashScreen(platform: RokuPlatform) {
  let held = false;
  let userControlled = false;

  const hold = () => {
    if (held) return;
    held = true;
    platform.launch.hold();
  };
  const release = () => {
    if (!held) return;
    held = false;
    platform.launch.release();
  };

  return {
    /** Accepted: Roku draws no splash over the app, so there is no fade or duration to set. */
    setOptions: (_options?: unknown): void => {},
    hide: (): void => release(),
    hideAsync: async (): Promise<void> => release(),
    preventAutoHideAsync: async (): Promise<boolean> => {
      userControlled = true;
      hold();
      return true;
    },
    internalPreventAutoHideAsync: async (): Promise<void> => hold(),
    internalMaybeHideAsync: async (): Promise<void> => {
      if (!userControlled) release();
    },
  };
}
