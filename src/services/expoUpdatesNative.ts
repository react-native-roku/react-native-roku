import { degraded } from "../host/degrade";

function warnUpdatesUnavailable(): void {
  degraded(
    "C32_PLATFORM_API",
    "Expo Updates keeps the packaged Roku channel running. Checking, downloading and reloading leave the embedded build in place.",
    "expo-updates",
  );
}

/** The native shape consumed by the unmodified Expo Updates JS module. */
export function expoUpdatesNative() {
  return {
    isEmergencyLaunch: false,
    emergencyLaunchReason: null,
    launchDuration: null,
    isEmbeddedLaunch: true,
    isEnabled: false,
    isUsingEmbeddedAssets: true,
    updateId: undefined,
    commitTime: undefined,
    manifestString: undefined,
    manifest: undefined,
    localAssets: undefined,
    runtimeVersion: null,
    channel: null,
    checkAutomatically: "NEVER",
    // Upstream otherwise throws before calling our no-update answers in a dev build.
    shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: true,
    initialContext: {
      isStartupProcedureRunning: false,
      isUpdateAvailable: false,
      isUpdatePending: false,
      isChecking: false,
      isDownloading: false,
      isRestarting: false,
      restartCount: 0,
      sequenceNumber: 0,
      downloadProgress: 0,
    },
    async checkForUpdateAsync() {
      warnUpdatesUnavailable();
      return {
        isAvailable: false,
        isRollBackToEmbedded: false,
        reason: "noUpdateAvailableOnServer",
      };
    },
    async fetchUpdateAsync() {
      warnUpdatesUnavailable();
      return { isNew: false, isRollBackToEmbedded: false };
    },
    async reload() {
      warnUpdatesUnavailable();
    },
    async getExtraParamsAsync() {
      return {};
    },
    async setExtraParamAsync() {
      warnUpdatesUnavailable();
    },
    async readLogEntriesAsync() {
      return [];
    },
    async clearLogEntriesAsync() {},
    setUpdateURLAndRequestHeadersOverride: warnUpdatesUnavailable,
    setUpdateRequestHeadersOverride: warnUpdatesUnavailable,
    async showReloadScreen() {
      warnUpdatesUnavailable();
    },
    async hideReloadScreen() {},
  };
}
