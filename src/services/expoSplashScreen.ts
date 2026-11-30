import { holdLaunchComplete, releaseLaunchComplete } from "../application/launchComplete";

/**
 * `expo-splash-screen` on Roku. Roku shows its own splash until the channel's
 * first frame, and measures the launch up to the AppLaunchComplete beacon.
 * `preventAutoHideAsync` holds that beacon and `hideAsync` or `hide` releases
 * it, so Roku records the launch as complete when the app says it is ready.
 * Nothing is drawn over the app.
 */
export type SplashScreenOptions = { readonly duration?: number; readonly fade?: boolean };

/** Holds AppLaunchComplete; resolves true unless the launch already completed. */
export async function preventAutoHideAsync(): Promise<boolean> {
  return holdLaunchComplete();
}

/** Releases AppLaunchComplete. */
export async function hideAsync(): Promise<void> {
  releaseLaunchComplete();
}

/** Releases AppLaunchComplete. */
export function hide(): void {
  releaseLaunchComplete();
}

/** Accepted; Roku draws no splash over the app to fade. */
export function setOptions(_options: SplashScreenOptions): void {}
