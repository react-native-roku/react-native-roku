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
  startDialog?: () => (() => void) | undefined;
  dialog?: object;
  shownDialog?: object;
  afterDialogCommit?: () => void;
};
type DialogHost = {
  signal(name: "AppDialogInitiate" | "AppDialogComplete"): void;
  whenCommitted(): Promise<void>;
  onError(error: unknown): void;
};
// The host and the app are bundled separately, each with its own copy of this
// module, so the state lives on one global object they share.
const key = "__rnrLaunchComplete";
const fresh = (): Launch => ({ held: false, committed: false, signaled: false });
const shared = globalThis as typeof globalThis & { [key]?: Launch };
const state = (): Launch => (shared[key] ??= fresh());

/** How long a held beacon waits after the first screen before a warning. */
export const launchHoldWarningMs = 15_000;

function fire() {
  const launch = state();
  if (
    launch.signaled ||
    launch.held ||
    launch.dialog ||
    launch.shownDialog ||
    !launch.committed ||
    !launch.signal
  )
    return;
  launch.signaled = true;
  clearTimeout(launch.warning);
  launch.signal();
}

/** Host: a new launch starts; retire it when the host closes. */
export function beginLaunch(automatic = true): () => void {
  clearTimeout(shared[key]?.warning);
  const launch = (shared[key] = fresh());
  if (automatic) {
    launch.startDialog = () => {
      if (launch.signaled) return;
      const dialog = (launch.dialog = {});
      launch.afterDialogCommit?.();
      return () => {
        if (launch.dialog !== dialog) return;
        launch.dialog = undefined;
        launch.afterDialogCommit?.();
      };
    };
  }
  return () => {
    if (shared[key] !== launch) return;
    clearTimeout(launch.warning);
    shared[key] = undefined;
  };
}

/** Marks an interactive dialog shown before Home. Return its cleanup from a layout effect. */
export function beginLaunchDialog(): (() => void) | undefined {
  return shared[key]?.startDialog?.();
}

/** Host: the first screen is committed. Signals now unless the app holds it. */
export function launchCommitted(signal: () => void, dialogs?: DialogHost): void {
  const launch = state();
  launch.committed = true;
  launch.signal = signal;
  if (dialogs) {
    const updateDialog = () => {
      if (launch.shownDialog === launch.dialog) return;
      if (launch.shownDialog) dialogs.signal("AppDialogComplete");
      launch.shownDialog = launch.dialog;
      if (launch.shownDialog) dialogs.signal("AppDialogInitiate");
    };
    let revision = 0;
    launch.afterDialogCommit = () => {
      const requested = ++revision;
      const current = () => requested === revision && shared[key] === launch;
      // Wait until React finishes this commit before reading the native commit barrier.
      void Promise.resolve()
        .then(async () => {
          if (!current()) return;
          await dialogs.whenCommitted();
          if (!current()) return;
          updateDialog();
          fire();
        })
        .catch((error: unknown) => {
          if (current()) dialogs.onError(error);
        });
    };
    updateDialog();
  }
  fire();
  if (launch.held)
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
  const launch = state();
  if (launch.signaled) return false;
  launch.held = true;
  return true;
}

/** Releases the beacon; signals it when the first screen is already committed. */
export function releaseLaunchComplete(): void {
  const launch = state();
  launch.held = false;
  clearTimeout(launch.warning);
  fire();
}
