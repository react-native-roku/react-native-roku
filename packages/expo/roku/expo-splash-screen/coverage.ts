/**
 * What expo-splash-screen 58.0.15 gets from its native side on Roku.
 *
 * Roku draws its own splash until the channel's first frame. The library's calls
 * hold and release the AppLaunchComplete signal, so Roku records the launch as
 * complete when the app says it is ready.
 */
import { no, partial, works, count, type Table } from "../shared/coverage.ts";

export { count };

export const module: Table = {
  preventAutoHideAsync: works,
  hide: works,
  hideAsync: works,
  setOptions: partial(
    "accepted and ignored: Roku draws no splash over the app, so there is no fade or duration to set",
  ),
  internalPreventAutoHideAsync: works,
  internalMaybeHideAsync: works,
};

export const modules: Table = {
  ExpoSplashScreen: works,
  ExpoGo: no("absent: isRunningInExpoGo() is false, so setOptions is not refused"),
};
