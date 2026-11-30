/**
 * Roku's AppLaunchComplete beacon: Roku measures an app's launch time up to it.
 * The host signals it once the first screen is committed, unless the app held
 * its splash screen (expo-splash-screen's or Expo Router's
 * `SplashScreen.preventAutoHideAsync()`); then hiding the splash signals it, as
 * the app considers itself ready there.
 */
type Launch = {
  held: boolean;
  committed: boolean;
  signaled: boolean;
  signal?: () => void;
  warning?: ReturnType<typeof setTimeout>;
};
let launch: Launch = { held: false, committed: false, signaled: false };

/** How long a held beacon waits after the first screen before a warning. */
export const launchHoldWarningMs = 15_000;

function fire() {
  if (launch.signaled || launch.held || !launch.committed || !launch.signal) return;
  launch.signaled = true;
  clearTimeout(launch.warning);
  launch.signal();
}

/** Host: a new launch starts; earlier holds and signals no longer apply. */
export function beginLaunch(): void {
  clearTimeout(launch.warning);
  launch = { held: false, committed: false, signaled: false };
}

/** Host: the first screen is committed. Signals now unless the app holds it. */
export function launchCommitted(signal: () => void): void {
  launch.committed = true;
  launch.signal = signal;
  fire();
  if (!launch.signaled)
    launch.warning = setTimeout(
      () =>
        console.warn(
          "AppLaunchComplete is still held by SplashScreen.preventAutoHideAsync(); call SplashScreen.hideAsync() once the first screen is ready, or Roku will not record the launch as complete.",
        ),
      launchHoldWarningMs,
    );
}

/** Holds the beacon; true unless the launch already completed. */
export function holdLaunchComplete(): boolean {
  if (launch.signaled) return false;
  launch.held = true;
  return true;
}

/** Releases the beacon; signals it when the first screen is already committed. */
export function releaseLaunchComplete(): void {
  launch.held = false;
  fire();
}
