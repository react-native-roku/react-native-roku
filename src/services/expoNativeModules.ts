import { ExpoAudioPlaylist } from "./expoAudioPlaylist";
import { expoUpdatesNative } from "./expoUpdatesNative";
import {
  asyncFileMethods,
  downloadFile,
  fileURI,
  legacyFiles,
  noSynchronousFileInfo,
  type FileDownloadOptions,
} from "./expoFileAccess";
import { nativeAudioResources } from "../react-native/environment";
import { expoVideoCommands, expoVideoManager } from "../media/expoAVVideo";
import { expoAVSound } from "./expoAVSound";
import { ExpoAudioPlayer, configureAudioMode } from "./expoAudioPlayer";
import { degraded } from "../host/degrade";
import { isNativeProtectionMethod } from "../host/isNativeProtectionMethod";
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
 *   a recording, an authentication, a written file)
 *   rejects with an `ERR_UNAVAILABLE` error, never a made-up answer;
 * - a listener is accepted and never called;
 * - any other unimplemented action rejects or throws.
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
    if (isNativeProtectionMethod(property)) {
      const error = new UnavailabilityError(module, property);
      if (property.endsWith("Async")) return Promise.reject(error);
      throw error;
    }
    warnUnavailable(module, property);
    if (/Permissions?Async$/.test(property)) return Promise.resolve(denied());
    if (/^(?:is|has|supports)[A-Z]\w*Async$/.test(property)) return Promise.resolve(false);
    const error = new UnavailabilityError(module, property);
    if (property.endsWith("Async")) return Promise.reject(error);
    throw error;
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
/** The upstream package extends the player, recorder and playlist prototypes at import time. */
function audioModule(): object {
  const AudioPlayer = ExpoAudioPlayer;
  const AudioPlaylist = ExpoAudioPlaylist;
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
    async setIsAudioActiveAsync(enabled: boolean) {
      nativeAudioResources()?.setEnabled(enabled);
    },
    setAudioModeAsync: configureAudioMode,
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
      this.uri = fileURI(...uris);
    }
    get exists() {
      return noSynchronousFileInfo("exists", false);
    }
    get size() {
      return noSynchronousFileInfo("size", 0);
    }
    md5 = null;
    type = null;
    modificationTime = null;
    creationTime = null;
  }
  // Native classes keep their methods on the prototype, which packages extend.
  Object.assign(FileSystemFile.prototype, {
    validatePath() {},
    info(this: { uri: string }) {
      return noSynchronousFileInfo("info", { exists: false, uri: this.uri });
    },
    canPreview: async () => false,
    ...asyncFileMethods,
    textSync: fail("File.textSync"),
    base64Sync: fail("File.base64Sync"),
    bytesSync: fail("File.bytesSync"),
    writeSync: fail("File.writeSync"),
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
      this.uri = fileURI(...uris);
    }
    get exists() {
      return noSynchronousFileInfo("exists", false);
    }
    get size() {
      return noSynchronousFileInfo("size", 0);
    }
  }
  Object.assign(FileSystemDirectory.prototype, {
    validatePath() {},
    listAsRecords: () => noSynchronousFileInfo("Directory.list", []),
    info(this: { uri: string }) {
      return noSynchronousFileInfo("info", { exists: false, uri: this.uri });
    },
    list: () => noSynchronousFileInfo("Directory.list", []),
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
    documentDirectory: null,
    totalDiskSpace: 0,
    availableDiskSpace: 0,
    appleSharedContainers: {},
    info: (uri: string) => noSynchronousFileInfo("info", { exists: false, uri }),
    canPreview: async () => false,
    preview: unavailable("expo-file-system", "preview"),
    pickFileAsync: unavailable("expo-file-system", "pickFileAsync"),
    pickDirectoryAsync: unavailable("expo-file-system", "pickDirectoryAsync"),
    downloadFileAsync: (
      url: string,
      target: FileSystemFile | FileSystemDirectory,
      options?: FileDownloadOptions,
    ) => downloadFile(url, target.uri, target instanceof FileSystemDirectory, options),
    cancelDownloadAsync: resolves(undefined),
  });
}

/** Let import-time SQLite configuration finish so apps can handle unavailable storage. */
function sqliteModule(): object {
  const fail = (member: string) => () => {
    throw new UnavailabilityError("expo-sqlite", member);
  };
  let warned = false;
  class StartupDatabase {
    private closed = false;

    constructor(
      _path: string,
      options: { libSQLUrl?: string; libSQLAuthToken?: string; libSQLRemoteOnly?: boolean } = {},
      serializedData?: Uint8Array,
    ) {
      if (serializedData !== undefined) fail("deserializeDatabaseSync")();
      if (
        options.libSQLUrl !== undefined ||
        options.libSQLAuthToken !== undefined ||
        options.libSQLRemoteOnly !== undefined
      )
        fail("openDatabaseSync with libSQL")();
    }

    initAsync = unavailable("expo-sqlite", "openDatabaseAsync");
    isInTransactionSync = () => false;
    isInTransactionAsync = resolves(false);
    prepareSync = fail("prepareSync");
    prepareAsync = unavailable("expo-sqlite", "prepareAsync");
    serializeSync = fail("serializeSync");
    serializeAsync = unavailable("expo-sqlite", "serializeAsync");
    createSessionSync = fail("createSessionSync");
    createSessionAsync = unavailable("expo-sqlite", "createSessionAsync");
    loadExtensionSync = fail("loadExtensionSync");
    loadExtensionAsync = unavailable("expo-sqlite", "loadExtensionAsync");
    syncLibSQL = unavailable("expo-sqlite", "syncLibSQL");

    initSync(): void {
      if (warned) return;
      warned = true;
      try {
        console.warn(
          "RNR_SQLITE_STORAGE_UNAVAILABLE",
          "This SQLite handle is for startup only. SQLite storage is unavailable on Roku and no database changes can be saved.",
        );
      } catch {
        // Opening the handle must also work with a detached console.
      }
    }

    execSync(sql: string): void {
      if (this.closed) throw new Error("The SQLite database is closed.");
      // A disposable connection cannot use WAL. The void exec API does not
      // return a journal mode. All SQL that reads or changes data must fail.
      if (!/^\s*PRAGMA\s+journal_mode\s*=\s*(?:WAL|MEMORY)\s*;?\s*$/i.test(sql)) fail("execSync")();
    }

    async execAsync(sql: string): Promise<void> {
      this.execSync(sql);
    }

    closeSync(): void {
      this.closed = true;
    }

    async closeAsync(): Promise<void> {
      this.closeSync();
    }
  }
  class UnavailableStatement {
    constructor() {
      fail("prepare")();
    }
  }
  class UnavailableSession {
    constructor() {
      fail("createSession")();
    }
  }
  return stubModule("ExpoSQLite", {
    NativeDatabase: StartupDatabase,
    NativeStatement: UnavailableStatement,
    NativeSession: UnavailableSession,
    defaultDatabaseDirectory: "cachefs:/SQLite",
    bundledExtensions: {},
    ensureDatabasePathExistsAsync: unavailable("expo-sqlite", "openDatabaseAsync"),
    ensureDatabasePathExistsSync: () => {},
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
      ...expoAVSound(),
      ...expoVideoCommands,
      getAvailableInputs: resolves([]),
      ...rejectsUnavailable(
        "expo-av",
        "prepareAudioRecorder",
        "startAudioRecording",
        "getCurrentInput",
        "setInput",
      ),
    }),
  ExpoVideoView: () => stubModule("ExpoVideoView", expoVideoManager),
  ExpoUpdates: () => stubModule("ExpoUpdates", expoUpdatesNative()),
  ExpoAudio: audioModule,
  FileSystem: fileSystemModule,
  ExponentFileSystem: () => legacyFiles,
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
const optional = new Set(["ExpoHaptics", "ExponentFileSystem"]);

function instance(name: string, make: () => object): object {
  let module = instances.get(name);
  if (!module) instances.set(name, (module = make()));
  return module;
}

/** `requireNativeModule`: the module's Roku answers, or a stub that follows the general rules. */
export function requireModule(name: string): object {
  const factory = Object.hasOwn(known, name) ? known[name] : undefined;
  return instance(name, factory ?? (() => stubModule(name)));
}

/** `requireOptionalNativeModule`: only the modules a package expects to exist, otherwise `null`. */
export function requireOptionalModule(name: string): object | null {
  return optional.has(name) ? instance(name, known[name]) : null;
}

/** Test hook: forget the modules made so far. */
export function resetExpoNativeModules(): void {
  instances.clear();
}
