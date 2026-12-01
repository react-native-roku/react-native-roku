import { degraded } from "../host/degrade";
import { NativeModule, SharedObject, UnavailabilityError } from "./expoModuleClasses";

/**
 * What `requireNativeModule` gives on Roku. Expo's packages are mostly
 * JavaScript around one native module, so the package's own code runs and the
 * module underneath answers the way it does on a platform without the
 * feature (what the package's web version returns where it has one):
 *
 * - availability questions (`isAvailableAsync`, `hasHardwareAsync`,
 *   `isEnrolledAsync`, ...) resolve `false`;
 * - permissions resolve denied and not askable again;
 * - an action whose result the app would act on (a position, a push token,
 *   a recording, an authentication, an opened database, a written file)
 *   rejects with an `ERR_UNAVAILABLE` error, never a made-up answer;
 * - a listener is accepted and never called;
 * - any other method that ends in `Async` resolves `undefined`, the others
 *   return `undefined`.
 *
 * The first call into a module says so once in development (Rule 1,
 * docs/failure-policy.md). Modules in `known` get exact answers; any other name
 * gets only the rules above.
 */

const probes = new Set(["then", "toJSON", "default", "constructor", "prototype", "length", "name"]);
const instances = new Map<string, object>();

const denied = () => ({ status: "denied", granted: false, canAskAgain: false, expires: "never" });
const unavailable = (module: string, member: string) => () =>
  Promise.reject(new UnavailabilityError(module, member));
const resolves =
  <T>(value: T) =>
  async () =>
    value;

function warnUnavailable(module: string, member: string): void {
  degraded(
    "C03_NATIVE_MODULE",
    `The Expo native module ${module} has no Roku implementation, so ${module}.${member}() answers as it does on a platform without the feature. To give Roku a real version, map the package to a file in roku.config.json "modules".`,
    `expo-module:${module}`,
  );
}

function fallbackMethod(module: string, property: string) {
  const answer = (): unknown => {
    warnUnavailable(module, property);
    if (/Permissions?Async$/.test(property)) return Promise.resolve(denied());
    if (/^(?:is|has|supports)[A-Z]\w*Async$/.test(property)) return Promise.resolve(false);
    return /Async$/.test(property) ? Promise.resolve(undefined) : undefined;
  };
  return answer;
}

/** A native module made of `own` members; other names answer by the rules above. */
function stubModule(name: string, own: Record<string, unknown> = {}): object {
  const module = new NativeModule();
  for (const [key, value] of Object.entries(own))
    Object.defineProperty(module, key, { value, enumerable: true, writable: true });
  return new Proxy(module, {
    get(target, property) {
      if (typeof property !== "string" || Reflect.has(target, property)) {
        // Methods run on the module itself: its private fields are not reachable through the proxy.
        const value = Reflect.get(target, property, target);
        return typeof value === "function" && !Object.hasOwn(target, property)
          ? value.bind(target)
          : value;
      }
      // Names that start with a capital letter are constants and classes; an unlisted one is absent.
      if (probes.has(property) || property.startsWith("_") || !/^[a-z]/.test(property))
        return undefined;
      return fallbackMethod(name, property);
    },
  });
}

let playerCount = 0;
const idleStatus = (id: string) => ({
  id,
  currentTime: 0,
  playbackState: "",
  timeControlStatus: "paused",
  reasonForWaitingToPlay: "",
  mute: false,
  duration: 0,
  playing: false,
  loop: false,
  didJustFinish: false,
  isBuffering: false,
  isLoaded: false,
  playbackRate: 1,
  shouldCorrectPitch: true,
});

/**
 * expo-audio. The package's own code patches `AudioPlayer.prototype` and builds
 * players with `new`, so the module needs real classes. Roku plays audio only
 * through a mounted `SceneGraphAudio` element, which an imperative player
 * cannot own, so the player reports an honest idle state and never plays:
 * `isLoaded` stays false, `play()` does nothing (and says so once).
 */
function audioModule(): object {
  const describe = (member: string) => () =>
    degraded(
      "C32_PLATFORM_API",
      `expo-audio's ${member} has no Roku implementation: the player never loads or plays. Use react-native-video, or the Roku audio element, for sound.`,
      "expo-audio",
    );
  class AudioPlayer extends SharedObject<Record<string, (...args: any[]) => void>> {
    id = `roku-audio-${++playerCount}`;
    playing = false;
    muted = false;
    loop = false;
    paused = true;
    isLoaded = false;
    isAudioSamplingSupported = false;
    isBuffering = false;
    currentTime = 0;
    duration = 0;
    volume = 1;
    playbackRate = 1;
    shouldCorrectPitch = true;
    get currentStatus() {
      return idleStatus(this.id);
    }
    play() {
      describe("AudioPlayer.play")();
    }
    pause() {}
    async seekTo(_seconds: number) {}
    replace(_source: unknown) {}
    remove() {}
    setPlaybackRate(_rate: number, _quality?: string) {}
    setActiveForLockScreen() {}
    clearLockScreenControls() {}
    updateLockScreenMetadata() {}
    setAudioSamplingEnabled(_enabled: boolean) {}
  }
  class AudioPlaylist extends AudioPlayer {
    sources: unknown[] = [];
    currentIndex = 0;
    add(_source: unknown) {}
    insert(_source: unknown, _index: number) {}
    async skipToNext() {}
    async skipToPrevious() {}
    async skipTo(_index: number) {}
  }
  class AudioRecorder extends SharedObject<Record<string, (...args: any[]) => void>> {
    id = `roku-recorder-${++playerCount}`;
    isRecording = false;
    currentTime = 0;
    uri: string | null = null;
    // expo-audio wraps prepareToRecordAsync on the prototype when it loads.
    prepareToRecordAsync(_options?: unknown): Promise<void> {
      return unavailable("expo-audio", "AudioRecorder.prepareToRecordAsync")();
    }
    record() {
      throw new UnavailabilityError("expo-audio", "AudioRecorder.record");
    }
    pause() {}
    stop(): Promise<void> {
      return unavailable("expo-audio", "AudioRecorder.stop")();
    }
    getStatus() {
      return {
        id: this.id,
        isRecording: false,
        durationMillis: 0,
        mediaServicesDidReset: false,
        url: null,
      };
    }
    async getAvailableInputs() {
      return [];
    }
    getCurrentInput(): Promise<never> {
      return unavailable("expo-audio", "AudioRecorder.getCurrentInput")();
    }
    setInput() {}
  }
  class AudioStream extends SharedObject<Record<string, (...args: any[]) => void>> {}
  return stubModule("ExpoAudio", {
    AudioPlayer,
    AudioPlaylist,
    AudioRecorder,
    AudioStream,
    setIsAudioActiveAsync: resolves(undefined),
    setAudioModeAsync: resolves(undefined),
    requestRecordingPermissionsAsync: async () => denied(),
    requestNotificationPermissionsAsync: async () => denied(),
    getRecordingPermissionsAsync: async () => denied(),
    preload: resolves(undefined),
    clearPreloadedSource: resolves(undefined),
    clearAllPreloadedSources: resolves(undefined),
    getPreloadedSources: resolves([]),
  });
}

/**
 * expo-file-system's new API extends native classes at import time and the
 * paths come from the module. Roku has no file bridge a JavaScript package can
 * use, so the directories are the Roku file systems (`pkg:/` is read only,
 * `cachefs:/` and `tmp:/` are writable but cleared by the system), nothing
 * exists, and anything that would write or read content rejects: a file the
 * app wrote must never read back as missing, and a write must never look done.
 */
function fileSystemModule(): object {
  const fail = (member: string) => () => {
    throw new UnavailabilityError("expo-file-system", member);
  };
  class FileSystemFile extends SharedObject {
    uri: string;
    constructor(...uris: unknown[]) {
      super();
      this.uri = uris
        .map((part) =>
          typeof part === "string" ? part : String((part as { uri?: string })?.uri ?? part),
        )
        .join("/");
    }
    exists = false;
    size = 0;
    md5 = null;
    type = null;
    modificationTime = null;
    creationTime = null;
  }
  // Native classes keep their methods on the prototype, which packages extend.
  Object.assign(FileSystemFile.prototype, {
    validatePath() {},
    info(this: { uri: string }) {
      return { exists: false, uri: this.uri };
    },
    canPreview: async () => false,
    text: fail("File.text"),
    textSync: fail("File.textSync"),
    base64: fail("File.base64"),
    base64Sync: fail("File.base64Sync"),
    bytes: fail("File.bytes"),
    bytesSync: fail("File.bytesSync"),
    write: fail("File.write"),
    create: fail("File.create"),
    delete: fail("File.delete"),
    copy: fail("File.copy"),
    move: fail("File.move"),
    open: fail("File.open"),
    preview: fail("File.preview"),
  });
  class FileSystemDirectory extends SharedObject {
    uri: string;
    constructor(...uris: unknown[]) {
      super();
      this.uri = uris
        .map((part) =>
          typeof part === "string" ? part : String((part as { uri?: string })?.uri ?? part),
        )
        .join("/");
    }
    exists = false;
    size = 0;
  }
  Object.assign(FileSystemDirectory.prototype, {
    validatePath() {},
    listAsRecords: () => [],
    info(this: { uri: string }) {
      return { exists: false, uri: this.uri };
    },
    list: () => [],
    create: fail("Directory.create"),
    delete: fail("Directory.delete"),
    copy: fail("Directory.copy"),
    move: fail("Directory.move"),
    createFile: fail("Directory.createFile"),
    createDirectory: fail("Directory.createDirectory"),
  });
  class Task extends SharedObject {
    start() {
      fail("network task")();
    }
    cancel() {}
  }
  class FileSystemWatcher extends SharedObject {
    start() {}
    stop() {}
  }
  return stubModule("FileSystem", {
    FileSystemFile,
    FileSystemDirectory,
    FileSystemUploadTask: Task,
    FileSystemDownloadTask: Task,
    FileSystemWatcher,
    bundleDirectory: "pkg:/",
    cacheDirectory: "cachefs:/",
    documentDirectory: "cachefs:/documents/",
    totalDiskSpace: 0,
    availableDiskSpace: 0,
    appleSharedContainers: {},
    info: (uri: string) => ({ exists: false, uri }),
    canPreview: async () => false,
    preview: unavailable("expo-file-system", "preview"),
    pickFileAsync: unavailable("expo-file-system", "pickFileAsync"),
    pickDirectoryAsync: unavailable("expo-file-system", "pickDirectoryAsync"),
    downloadFileAsync: unavailable("expo-file-system", "downloadFileAsync"),
    cancelDownloadAsync: resolves(undefined),
  });
}

/** expo-sqlite would lose every write: opening a database rejects, as the web version does without its worker. */
function sqliteModule(): object {
  const fail = (member: string) => () => {
    throw new UnavailabilityError("expo-sqlite", member);
  };
  class Unavailable {
    constructor() {
      fail("openDatabase")();
    }
  }
  return stubModule("ExpoSQLite", {
    NativeDatabase: Unavailable,
    NativeStatement: Unavailable,
    NativeSession: Unavailable,
    defaultDatabaseDirectory: "cachefs:/SQLite",
    bundledExtensions: {},
    ensureDatabasePathExistsAsync: unavailable("expo-sqlite", "openDatabaseAsync"),
    ensureDatabasePathExistsSync: fail("openDatabaseSync"),
    deleteDatabaseAsync: unavailable("expo-sqlite", "deleteDatabaseAsync"),
    deleteDatabaseSync: fail("deleteDatabaseSync"),
    backupDatabaseAsync: unavailable("expo-sqlite", "backupDatabaseAsync"),
    backupDatabaseSync: fail("backupDatabaseSync"),
    importAssetDatabaseAsync: unavailable("expo-sqlite", "importAssetDatabaseAsync"),
  });
}

const rejectsUnavailable = (module: string, ...members: string[]) =>
  Object.fromEntries(members.map((member) => [member, unavailable(module, member)]));

/** The modules with answers of their own, built when first required. */
const known: Record<string, () => object> = {
  ExpoHaptics: () =>
    stubModule("ExpoHaptics", {
      notificationAsync: resolves(undefined),
      impactAsync: resolves(undefined),
      selectionAsync: resolves(undefined),
      performAndroidHapticsAsync: resolves(undefined),
    }),
  ExpoCamera: () =>
    stubModule("ExpoCamera", {
      getAvailableVideoCodecsAsync: resolves([]),
      getAvailablePictureSizesAsync: resolves([]),
      ...rejectsUnavailable("expo-camera", "scanFromURLAsync"),
    }),
  ExpoLocation: () =>
    stubModule("ExpoLocation", {
      hasServicesEnabledAsync: resolves(false),
      getProviderStatusAsync: resolves({
        locationServicesEnabled: false,
        backgroundModeEnabled: false,
        gpsAvailable: false,
        networkAvailable: false,
        passiveAvailable: false,
      }),
      getLastKnownPositionAsync: resolves(null),
      geocodeAsync: resolves([]),
      reverseGeocodeAsync: resolves([]),
      hasStartedLocationUpdatesAsync: resolves(false),
      hasStartedGeofencingAsync: resolves(false),
      removeWatchAsync: resolves(undefined),
      watchDeviceHeading() {},
      ...rejectsUnavailable(
        "expo-location",
        "getCurrentPositionAsync",
        "watchPositionImplAsync",
        "startLocationUpdatesAsync",
        "startGeofencingAsync",
      ),
    }),
  LocationModuleNext: () => stubModule("LocationModuleNext"),
  ExpoScreenOrientation: () =>
    stubModule("ExpoScreenOrientation", {
      // A Roku screen is landscape and cannot be locked.
      getOrientationAsync: resolves(3),
      getOrientationLockAsync: resolves(0),
      getPlatformOrientationLockAsync: resolves({}),
      supportsOrientationLockAsync: resolves(false),
      lockAsync: resolves(undefined),
      lockPlatformAsync: resolves(undefined),
    }),
  ExponentImagePicker: () =>
    stubModule("ExponentImagePicker", {
      // Nothing can be picked, which is what closing the picker returns.
      launchImageLibraryAsync: resolves({ canceled: true, assets: null }),
      launchCameraAsync: resolves({ canceled: true, assets: null }),
      getPendingResultAsync: resolves([]),
    }),
  ExpoLocalAuthentication: () =>
    stubModule("ExpoLocalAuthentication", {
      hasHardwareAsync: resolves(false),
      isEnrolledAsync: resolves(false),
      getEnrolledLevelAsync: resolves(0),
      supportedAuthenticationTypesAsync: resolves([]),
      // Never success: the app would unlock something.
      authenticateAsync: resolves({ success: false, error: "not_available" }),
      cancelAuthenticate: resolves(undefined),
    }),
  ExponentAV: () =>
    stubModule("ExponentAV", {
      getAvailableInputs: resolves([]),
      ...rejectsUnavailable(
        "expo-av",
        "loadForSound",
        "loadForVideo",
        "prepareAudioRecorder",
        "startAudioRecording",
        "getCurrentInput",
        "setInput",
      ),
    }),
  ExpoVideoView: () => stubModule("ExpoVideoView"),
  ExpoUpdates: () =>
    stubModule("ExpoUpdates", {
      // As the web version answers: no update server to ask.
      isEmergencyLaunch: false,
      emergencyLaunchReason: null,
      launchDuration: null,
      isEmbeddedLaunch: true,
      isEnabled: false,
      updateId: undefined,
      commitTime: undefined,
      manifestString: undefined,
      manifest: undefined,
      localAssets: undefined,
      isUsingEmbeddedAssets: true,
      runtimeVersion: "",
      checkAutomatically: "NEVER",
      channel: "",
      shouldDeferToNativeForAPIMethodAvailabilityInDevelopment: false,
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
      reload: resolves(undefined),
      checkForUpdateAsync: resolves({
        isAvailable: false,
        isRollBackToEmbedded: false,
        reason: "noUpdateAvailableOnServer",
      }),
      fetchUpdateAsync: resolves({ isNew: false, isRollBackToEmbedded: false }),
      getExtraParamsAsync: resolves({}),
      readLogEntriesAsync: resolves([]),
    }),
  ExpoAudio: audioModule,
  FileSystem: fileSystemModule,
  ExpoSQLite: sqliteModule,
  // expo-notifications: no push, no schedule, nothing presented.
  ExpoNotificationPermissionsModule: () => stubModule("ExpoNotificationPermissionsModule"),
  ExpoPushTokenManager: () =>
    stubModule(
      "ExpoPushTokenManager",
      rejectsUnavailable(
        "expo-notifications",
        "getDevicePushTokenAsync",
        "unregisterForNotificationsAsync",
      ),
    ),
  ExpoNotificationScheduler: () =>
    stubModule("ExpoNotificationScheduler", {
      getAllScheduledNotificationsAsync: resolves([]),
      getNextTriggerDateAsync: resolves(null),
      ...rejectsUnavailable("expo-notifications", "scheduleNotificationAsync"),
    }),
  ExpoNotificationPresenter: () =>
    stubModule("ExpoNotificationPresenter", {
      getPresentedNotificationsAsync: resolves([]),
      ...rejectsUnavailable("expo-notifications", "presentNotificationAsync"),
    }),
  ExpoBadgeModule: () =>
    stubModule("ExpoBadgeModule", {
      getBadgeCountAsync: resolves(0),
      setBadgeCountAsync: resolves(false),
    }),
  ExpoNotificationChannelManager: () =>
    stubModule("ExpoNotificationChannelManager", {
      getNotificationChannelsAsync: resolves([]),
      getNotificationChannelAsync: resolves(null),
    }),
  ExpoNotificationChannelGroupManager: () =>
    stubModule("ExpoNotificationChannelGroupManager", {
      getNotificationChannelGroupsAsync: resolves([]),
      getNotificationChannelGroupAsync: resolves(null),
    }),
  ExpoNotificationCategoriesModule: () =>
    stubModule("ExpoNotificationCategoriesModule", {
      getNotificationCategoriesAsync: resolves([]),
      deleteNotificationCategoryAsync: resolves(false),
      ...rejectsUnavailable("expo-notifications", "setNotificationCategoryAsync"),
    }),
  ExpoNotificationsEmitter: () =>
    stubModule("ExpoNotificationsEmitter", {
      getLastNotificationResponse: () => null,
      getLastNotificationResponseAsync: resolves(null),
      clearLastNotificationResponse() {},
      clearLastNotificationResponseAsync: resolves(undefined),
    }),
  ExpoNotificationsHandlerModule: () => stubModule("ExpoNotificationsHandlerModule"),
  NotificationsServerRegistrationModule: () =>
    stubModule("NotificationsServerRegistrationModule", {
      getRegistrationInfoAsync: resolves(null),
      setRegistrationInfoAsync: resolves(undefined),
    }),
  ExpoBackgroundNotificationTasksModule: () => stubModule("ExpoBackgroundNotificationTasksModule"),
};

/** Modules `requireOptionalNativeModule` returns because their packages assume them. Anything else is `null`, as Expo gives for a missing module. */
const optional = new Set(["ExpoHaptics"]);

function instance(name: string, make: () => object): object {
  let module = instances.get(name);
  if (!module) instances.set(name, (module = make()));
  return module;
}

/** `requireNativeModule`: the module's Roku answers, or a stub that follows the general rules. */
export function requireModule(name: string): object {
  return instance(name, known[name] ?? (() => stubModule(name)));
}

/** `requireOptionalNativeModule`: only the modules a package expects to exist, otherwise `null`. */
export function requireOptionalModule(name: string): object | null {
  return optional.has(name) ? instance(name, known[name]) : null;
}

/** Test hook: forget the modules made so far. */
export function resetExpoNativeModules(): void {
  instances.clear();
}
