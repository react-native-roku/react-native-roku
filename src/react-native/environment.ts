import { degraded } from "../host/degrade";
import { useSyncExternalStore } from "react";
import { RokuHostError } from "../scene/sceneGraph.types";
import { warnOnce } from "./devWarning";
import { withNativeModuleStubs } from "./nativeModuleStubs";
import type { NativeInput, TVEvent } from "./NativeInput";
import { useNativeHost } from "./nativeHostContext";
import { useEffect, useRef } from "react";
import {
  NativeSystemState,
  type AppStateStatus,
  type ColorSchemeName,
  type ColorSchemeOverride,
  type NetworkFacts,
  type SystemEvent,
} from "./NativeSystemState";
import type { DeviceServices } from "../services/DeviceServices";
import type { NativeDeviceDescription } from "./nativeRoot.types";
import {
  findNodeHandle,
  requestNativeAccessibilityFocus,
  type NativeViewHandle,
} from "./nativeViewHandle";

declare const __DEV__: boolean;

export interface ScaledSize {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly fontScale: number;
}
interface Environment {
  readonly audioResources?: import("../media/imperativeAudio").AudioResources;
  readonly services?: DeviceServices;
  readonly system?: NativeSystemState;
  readonly viewport: { width: number; height: number };
  readonly uiResolution?: import("../scene/uiResolution").UiResolution;
  readonly input?: NativeInput;
  readonly platformVersion?: string | number;
  readonly describeDevice?: () => NativeDeviceDescription;
  readonly requestExit?: () => void;
  readonly text?: {
    hasFont?(family: string): boolean;
    registerPackagedFont?(family: string, face: string): void;
  };
}
const bindings: Environment[] = [],
  listeners = new Set<(event: { window: ScaledSize; screen: ScaledSize }) => void>();
let defaultSystem: NativeSystemState | undefined;
const systemListeners = new Set<(event: SystemEvent) => void>();
const preferenceListeners = new Set<(event?: SystemEvent) => void>();
let releaseSystem: (() => void) | undefined;
const system = () =>
  bindings[bindings.length - 1]?.system ?? (defaultSystem ??= new NativeSystemState());
function hasSystemRoot(): boolean {
  if (bindings.length) return true;
  degraded(
    "C01_ENVIRONMENT",
    "Appearance and AppState have no mounted Roku root; their state is unknown and color scheme changes are ignored.",
    "C01_ENVIRONMENT:system",
  );
  return false;
}
let size: ScaledSize | undefined;
/** The last size a root mounted at, for code that asks after it unmounts. */
let lastKnownSize: ScaledSize | undefined;
/** Roku's full HD UI resolution, what a library that reads `Dimensions` at import gets before any root. */
const defaultSize: ScaledSize = Object.freeze({
  width: 1920,
  height: 1080,
  scale: 1,
  fontScale: 1,
});
const current = () => {
  const environment = bindings[bindings.length - 1];
  if (!environment)
    throw new RokuHostError(
      "C01_ENVIRONMENT",
      "Native environment facts require a mounted Roku root",
    );
  return environment;
};
export function mountedNativeInput(): NativeInput | undefined {
  return bindings[bindings.length - 1]?.input;
}
export function nativeAudioResources() {
  return bindings[bindings.length - 1]?.audioResources;
}
export function nativeFontImages() {
  return bindings[bindings.length - 1]?.services?.fontImages;
}
export function nativeDeviceServices(): DeviceServices {
  const services = current().services;
  if (!services)
    throw new RokuHostError(
      "C21_DEVICE_SERVICES",
      "The mounted host has no persistent device-services port",
    );
  return services;
}
/**
 * Installed libraries register their own modules. Unknown modules receive a warning stub (see
 * nativeModuleStubs).
 */
export const NativeModules = /* @__PURE__ */ withNativeModuleStubs({
  get RokuCapabilities() {
    return bindings[bindings.length - 1]?.services?.nativeCapabilities;
  },
});

const warnEnvironmentListener = () =>
  warnOnce(
    "environment-listener",
    "C01_ENVIRONMENT_LISTENER",
    "A Roku system or viewport listener failed. Other listeners still receive updates.",
  );

function notifyEnvironmentListener<T>(listener: (event: T) => void, event: T): void {
  try {
    void Promise.resolve(listener(event)).catch(warnEnvironmentListener);
  } catch {
    warnEnvironmentListener();
  }
}

function publishSystemEvent(event: SystemEvent): void {
  for (const listener of [...systemListeners]) notifyEnvironmentListener(listener, event);
  if (event.type === "reduceMotion" || event.type === "screenReader")
    for (const listener of [...preferenceListeners]) notifyEnvironmentListener(listener, event);
}

export function bindNativeEnvironment(environment: Environment): () => void {
  const { width, height } = environment.viewport;
  if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height)))
    throw new RokuHostError("C03_VIEWPORT", "The logical viewport must be positive and finite");
  const scale = environment.uiResolution?.scale ?? 1;
  if (
    bindings.length &&
    (size?.width !== width || size?.height !== height || size?.scale !== scale)
  )
    throw new RokuHostError(
      "C01_ENVIRONMENT",
      "Mounted roots must share the same logical screen viewport",
    );
  const changed = !size || size.width !== width || size.height !== height || size.scale !== scale;
  if (changed) size = lastKnownSize = Object.freeze({ width, height, scale, fontScale: 1 });
  const token = { ...environment };
  if (bindings.length && current().services !== token.services)
    throw new RokuHostError(
      "C21_DEVICE_SERVICES",
      "Mounted roots must share a device-services port",
    );
  if (bindings.length && system() !== (token.system ?? defaultSystem))
    throw new RokuHostError("C01_ENVIRONMENT", "Mounted roots must share a system-state port");
  bindings.push(token);
  if (!releaseSystem) {
    releaseSystem = system().subscribe(publishSystemEvent);
    for (const sync of preferenceListeners) sync();
    // Listeners added before the first root learn the network facts the
    // device reported before it mounted.
    const network = system().getSnapshot().network;
    if (network) publishSystemEvent({ type: "network", value: network });
  }
  if (changed)
    for (const listener of [...listeners])
      notifyEnvironmentListener(listener, { window: size!, screen: size! });
  return () => {
    const index = bindings.indexOf(token);
    if (index >= 0) bindings.splice(index, 1);
    if (!bindings.length) {
      size = undefined;
      releaseSystem?.();
      releaseSystem = undefined;
    }
  };
}

let described:
  | { readonly source: () => NativeDeviceDescription; readonly value: NativeDeviceDescription }
  | undefined;
/** What the device and channel say about themselves; empty without a mounted root or a device. */
export function nativeDeviceDescription(): NativeDeviceDescription {
  const source = bindings[bindings.length - 1]?.describeDevice;
  if (!source) return {};
  if (described?.source !== source) {
    let value: NativeDeviceDescription = {};
    try {
      value = Object.freeze({ ...source() });
    } catch {
      // A device that cannot describe itself reads as unknown.
    }
    described = { source, value };
  }
  return described.value;
}

/** Roku Cloud Emulator reserves models 2900X through 2999X. */
export function nativeEmulatorStatus(): boolean | undefined {
  const model = nativeDeviceDescription().model;
  return model ? /^29[0-9]{2}X$/i.test(model) : undefined;
}

/**
 * Whether the channel packaged a font family or face of this name; undefined
 * before a root mounts or with a text provider that cannot tell.
 */
export function nativeFontPackaged(family: string): boolean | undefined {
  return bindings[bindings.length - 1]?.text?.hasFont?.(family);
}

export function nativeRegisterPackagedFont(family: string, face: string): void {
  bindings[bindings.length - 1]?.text?.registerPackagedFont?.(family, face);
}

/** The device's IANA time zone, or undefined before a root mounts or the device reports it. */
export function nativeTimeZone(): string | undefined {
  return bindings.length ? system().getSnapshot().timeZone : undefined;
}

/** The system port that supplies incoming URLs, including a link delivered before React mounted. */
export function nativeLinkingSystem(): NativeSystemState | undefined {
  return bindings[bindings.length - 1]?.system;
}

/** Logical viewport metrics supplied by a mounted root. */
export function nativeViewportDimensions(): ScaledSize | undefined {
  return size;
}

/** The device's network facts, or undefined before a root mounts or the device reports them. */
export function nativeNetworkFacts(): NetworkFacts | undefined {
  return bindings.length ? system().getSnapshot().network : undefined;
}
/** System events of every mounted root, including ones that mount later. */
export function subscribeNativeSystem(listener: (event: SystemEvent) => void): () => void {
  systemListeners.add(listener);
  return () => {
    systemListeners.delete(listener);
  };
}

export const Appearance = Object.freeze({
  getColorScheme: () => (hasSystemRoot() ? system().getColorScheme() : null),
  setColorScheme(scheme: ColorSchemeOverride) {
    if (hasSystemRoot()) system().setColorScheme(scheme);
  },
  addChangeListener(listener: (event: { colorScheme: ColorSchemeName }) => void) {
    const callback = (event: SystemEvent) => {
      if (event.type === "appearance")
        return listener({ colorScheme: event.value as ColorSchemeName });
    };
    systemListeners.add(callback);
    return {
      remove: () => {
        systemListeners.delete(callback);
      },
    };
  },
});
export function useColorScheme(): ColorSchemeName {
  return useSyncExternalStore(
    (callback) => Appearance.addChangeListener(callback).remove,
    Appearance.getColorScheme,
  );
}
type AppStateEvent = "change" | "memoryWarning" | "focus" | "blur";
function addAppStateListener(
  type: "change" | "memoryWarning",
  listener: (state: AppStateStatus) => void,
): { remove(): void };
function addAppStateListener(type: "focus" | "blur", listener: () => void): { remove(): void };
function addAppStateListener(type: AppStateEvent, listener: (state: AppStateStatus) => void) {
  const callback = (event: SystemEvent) => {
    if (type === "change" && event.type === "appState" && event.value != null)
      return listener(event.value as AppStateStatus);
    else if (type === "memoryWarning" && event.type === "memoryWarning")
      return listener(undefined as never);
    else if (
      event.type === "appFocus" &&
      ((type === "focus" && event.value === true) || (type === "blur" && event.value === false))
    )
      return (listener as () => void)();
  };
  systemListeners.add(callback);
  return { remove: () => void systemListeners.delete(callback) };
}
export const AppState = Object.freeze({
  get isAvailable() {
    return bindings.length > 0;
  },
  get currentState(): AppStateStatus | null {
    return hasSystemRoot() ? system().getSnapshot().appState : null;
  },
  addEventListener: addAppStateListener,
});
function unavailableAppearancePreference(name: string): Promise<boolean> {
  degraded(
    "C25_PREFERENCE_PENDING",
    `Roku exposes no ${name} setting to the channel; the platform-specific preference resolves false.`,
    name,
  );
  return Promise.resolve(false);
}
async function accessibilityPreference(
  key: "reduceMotion" | "screenReader",
  fallback: boolean,
): Promise<boolean> {
  const value = bindings[bindings.length - 1]?.system?.getSnapshot()[key];
  if (value !== undefined) return value;
  degraded(
    "C25_PREFERENCE_PENDING",
    key === "reduceMotion"
      ? "Roku has not reported a motion preference; AccessibilityInfo defaults to reduced motion."
      : "Roku has not reported a screen reader; AccessibilityInfo defaults to false until one is observed.",
    `C25_PREFERENCE_PENDING:${key}`,
  );
  return fallback;
}
const screenReaderEnabled = () => accessibilityPreference("screenReader", false);
export const AccessibilityInfo = /* @__PURE__ */ Object.freeze({
  announceForAccessibilityWithOptions(
    message: string,
    options: { queue?: boolean; priority?: "default" | "low" | "high" },
  ) {
    if (options.priority && options.priority !== "default")
      degraded("C25_ANNOUNCE", "Roku uses the Audio Guide's default announcement priority.");
    system().announceForAccessibility(message, { queue: options.queue });
  },
  getRecommendedTimeoutMillis: async (originalTimeout: number) => originalTimeout,
  isAccessibilityServiceEnabled: screenReaderEnabled,
  isBoldTextEnabled: () => unavailableAppearancePreference("isBoldTextEnabled"),
  isDarkerSystemColorsEnabled: () => unavailableAppearancePreference("isDarkerSystemColorsEnabled"),
  isGrayscaleEnabled: () => unavailableAppearancePreference("isGrayscaleEnabled"),
  isHighTextContrastEnabled: () => unavailableAppearancePreference("isHighTextContrastEnabled"),
  isInvertColorsEnabled: () => unavailableAppearancePreference("isInvertColorsEnabled"),
  isReduceTransparencyEnabled: () => unavailableAppearancePreference("isReduceTransparencyEnabled"),
  prefersCrossFadeTransitions: () => unavailableAppearancePreference("prefersCrossFadeTransitions"),

  setAccessibilityFocus(tag: number): void {
    // React Native does nothing for a tag that is not a mounted view.
    if (!Number.isSafeInteger(tag) || tag <= 0) {
      degraded(
        "C25_ACCESSIBILITY_FOCUS",
        `setAccessibilityFocus(${String(tag)}) is not a native view tag; nothing is focused.`,
      );
      return;
    }
    requestNativeAccessibilityFocus(tag);
  },
  sendAccessibilityEvent(handle: NativeViewHandle, eventType: "focus"): void {
    if (eventType !== "focus") {
      degraded(
        "C25_ACCESSIBILITY_EVENT",
        `Accessibility event ${String(eventType)} is not sent on Roku, which supports only "focus"; nothing happens.`,
      );
      return;
    }
    const tag = findNodeHandle(handle);
    if (tag !== null) requestNativeAccessibilityFocus(tag);
  },
  isReduceMotionEnabled: () => accessibilityPreference("reduceMotion", true),
  isScreenReaderEnabled: screenReaderEnabled,
  announceForAccessibility: (message: string) => system().announceForAccessibility(message),
  addEventListener(
    type: "reduceMotionChanged" | "screenReaderChanged",
    listener: (enabled: boolean) => void,
  ) {
    if (type !== "reduceMotionChanged" && type !== "screenReaderChanged") return { remove() {} };
    const key = type === "reduceMotionChanged" ? "reduceMotion" : "screenReader";
    let pending = false;
    const callback = (event?: SystemEvent) => {
      if (event) {
        if (!pending && event.type === key && typeof event.value === "boolean")
          return listener(event.value);
        return;
      }
      // Let an import-time preference promise settle before delivering the first
      // root's current value, including any change made while mounting.
      const subscription = releaseSystem;
      pending = true;
      void Promise.resolve().then(() => {
        if (subscription !== releaseSystem || !preferenceListeners.has(callback)) return;
        pending = false;
        const value = system().getSnapshot()[key];
        if (value !== undefined) notifyEnvironmentListener(listener, value);
      });
    };
    preferenceListeners.add(callback);
    return {
      remove: () => {
        preferenceListeners.delete(callback);
      },
    };
  },
});

/** The React Native release cohort whose public API this package follows. */
const reactNativeVersion = Object.freeze({
  major: 0,
  minor: 88,
  patch: 1,
  prerelease: null as string | null,
});
export interface PlatformConstants {
  readonly isTesting: boolean;
  readonly reactNativeVersion: typeof reactNativeVersion;
  /** Roku OS version, present only when the device adapter supplied it. */
  readonly osVersion?: string;
}
// Platform facts must stay readable before a root is mounted (module scope, tests).
const platformVersion = () => bindings[bindings.length - 1]?.platformVersion;
// Only a development-guarded call uses this, so a production bundle drops the text.
const platformSelectMessage = (keys: string[], used: string) =>
  `Platform.select has no roku, native or default value (keys: ${keys.join(", ")}); using "${used}". Roku acts as an Android-flavoured TV when an app has nothing Roku-specific. Add a roku, native or default key to choose the value yourself.`;
export const Platform = Object.freeze({
  OS: "roku" as const,
  isTV: true,
  isTVOS: false,
  isVision: false,
  isTesting: false,
  isDisableAnimations: false,
  isPad: false,
  get constants(): PlatformConstants {
    const version = platformVersion();
    return Object.freeze({
      isTesting: false,
      reactNativeVersion,
      ...(version == null ? {} : { osVersion: String(version) }),
    });
  },
  /** The Roku OS version when the device adapter supplied it, otherwise 0. */
  get Version(): string | number {
    return platformVersion() ?? 0;
  },
  /**
   * roku, then native, then default. A value only for android or ios (an app
   * written for those) is used last, android first, with one development
   * warning, because Roku is treated as an Android-flavoured TV.
   */
  select<T>(specifics: { roku?: T; native?: T; default?: T; android?: T; ios?: T }): T | undefined {
    const has = (key: string) => Object.prototype.hasOwnProperty.call(specifics, key);
    for (const key of ["roku", "native", "default"] as const) if (has(key)) return specifics[key];
    for (const key of ["android", "ios"] as const)
      if (has(key)) {
        // The literal __DEV__ test lets a production bundle drop the message.
        if (typeof __DEV__ !== "undefined" && __DEV__)
          warnOnce(
            "platform-select",
            "RNR_PLATFORM_SELECT_FALLBACK",
            platformSelectMessage(Object.keys(specifics), key),
          );
        return specifics[key];
      }
    return undefined;
  },
});

export const Dimensions = Object.freeze({
  set(_dimensions: object) {
    degraded(
      "C03_VIEWPORT",
      "The Roku root owns the logical viewport; Dimensions.set leaves it at the mounted size.",
    );
  },
  get(name: "window" | "screen"): ScaledSize {
    if (name !== "window" && name !== "screen")
      throw new RokuHostError("C03_VIEWPORT", `Unknown dimension source ${String(name)}`);
    if (size) return size;
    // Libraries read Dimensions when they are imported, before any root is
    // mounted. React Native has the screen by then; Roku has the last root's
    // size, or else the full HD UI resolution.
    degraded(
      "C01_ENVIRONMENT",
      `Dimensions.get was read before a root mounted; it gives ${lastKnownSize ? "the last mounted size" : "1920x1080, the full HD UI resolution"}. Read it in a component to get the real size.`,
    );
    return lastKnownSize ?? defaultSize;
  },
  addEventListener(
    type: "change",
    listener: (event: { window: ScaledSize; screen: ScaledSize }) => void,
  ) {
    if (type !== "change")
      throw new RokuHostError("C03_VIEWPORT", `Unknown dimension event ${String(type)}`);
    listeners.add(listener);
    return {
      remove: () => {
        listeners.delete(listener);
      },
    };
  },
});
export function useWindowDimensions(): ScaledSize {
  const host = useNativeHost();
  return useSyncExternalStore(
    (callback) => {
      const subscription = Dimensions.addEventListener("change", callback);
      return subscription.remove;
    },
    () => {
      const measured = Dimensions.get("window");
      if (measured.width !== host.viewport.width || measured.height !== host.viewport.height)
        throw new RokuHostError("C03_VIEWPORT", "Root and window dimensions differ");
      return measured;
    },
  );
}
export const PixelRatio = Object.freeze({
  startDetecting() {},
  get: () => Dimensions.get("window").scale,
  getFontScale: () => Dimensions.get("window").fontScale,
  getPixelSizeForLayoutSize: (size: number) => Math.round(size * Dimensions.get("window").scale),
  roundToNearestPixel: (size: number) => {
    const scale = Dimensions.get("window").scale;
    return Math.round(size * scale) / scale;
  },
});
export const BackHandler = Object.freeze({
  addEventListener(type: "hardwareBackPress", handler: () => boolean) {
    if (type !== "hardwareBackPress") {
      // React Native's BackHandler registers a handler for any event name and never calls it.
      degraded(
        "C07_BACK_EVENT",
        `BackHandler event ${String(type)} does not exist on Roku; the handler is never called.`,
      );
      return { remove: () => undefined };
    }
    const port = bindings[bindings.length - 1]?.input;
    if (port) return { remove: port.addBackHandler(handler) };
    degraded(
      "C07_INPUT_HOST",
      "BackHandler has no mounted Roku input port; the listener will not be called.",
      "C07_INPUT_HOST:BackHandler",
    );
    return { remove: () => undefined };
  },
  exitApp() {
    const exit = bindings[bindings.length - 1]?.requestExit;
    // BackHandler.exitApp does nothing on iOS, which has no way to exit either.
    if (!exit)
      degraded("C07_EXIT", "The host has no application exit capability; exitApp does nothing.");
    else exit();
  },
});
export function useTVEventHandler(handler: (event: TVEvent) => void): void {
  const host = useNativeHost(),
    callback = useRef(handler);
  callback.current = handler;
  useEffect(() => subscribeTVEvents(host.input, (event) => callback.current(event)), [host]);
}
function subscribeTVEvents(port: NativeInput | undefined, handler: (event: TVEvent) => void) {
  if (port) return port.subscribe(handler);
  degraded(
    "C07_INPUT_HOST",
    "TVEventHandler has no mounted Roku input port; the listener will not be called.",
    "C07_INPUT_HOST:TVEventHandler",
  );
  return () => undefined;
}
export const TVEventHandler = Object.freeze({
  addListener(handler: (event: TVEvent) => void) {
    return {
      remove: subscribeTVEvents(mountedNativeInput(), (event) => handler(event)),
    };
  },
});
