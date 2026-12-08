import { afterEach, expect, it, vi } from "vitest";
import { RoutedSceneGraph } from "../testing/FocusRouterModel";
import { resetDegradedForTests } from "../host/degrade";
import { launchDialogRef } from "../application/AppRegistry";
import type { RokuHostContext, RokuHostOptions, MountedRokuApplication } from "../host/host.types";
declare const __RNR_EXPERIMENT_DIRECT_COMMIT__: boolean;

const sdk = vi.hoisted(() => ({
  mounts: [] as Array<() => void>,
  memoryMonitor: vi.fn(),
  memoryWarning: undefined as ((level: string) => void) | undefined,
  cleanups: [] as Array<() => void>,
  textDisposed: vi.fn(),
  invalidatePreparedFonts: vi.fn(),
  rasterDisposed: vi.fn(),
  randomUUID: vi.fn(() => "fixture"),
  factsDisposed: vi.fn(),
  factsProbed: vi.fn(),
  say: vi.fn(),
  socketsClosing: vi.fn(async () => {}),
  serviceGate: undefined as Promise<void> | undefined,
  factsGate: undefined as
    | Promise<{
        timeZone?: string;
        timezone?: string;
        uiResolution?: unknown;
        designResolution?: unknown;
      }>
    | undefined,
  sdkTimeZone: undefined as string | undefined,
  deviceInfoError: undefined as Error | undefined,
  effects: [] as Array<() => void>,
  launch: {} as Record<string, string>,
  inputParams: null as Record<string, string> | null,
  suspend: undefined as object | undefined,
  resume: undefined as object | undefined,
  completeSuspend: vi.fn(),
  completeResume: vi.fn(),
  setProperty: vi.fn(),
  keyHandlers: [] as Array<{
    gainFocus?: boolean;
    onKeyEvent(event: { key: string; press: boolean }): void;
  }>,
}));
vi.mock("@roku-sdk/components", () => ({
  KeyHandler: (options: (typeof sdk.keyHandlers)[number]) => {
    sdk.keyHandlers.push(options);
    return options;
  },
}));
vi.mock("@roku-sdk/common/transaction", () => ({ transactionManager: { startTransaction() {} } }));
vi.mock("@roku-sdk/solid", () => ({
  createElement: (type: string) => ({ t: type, c: [] }),
  createEffect: (callback: () => void) => {
    sdk.effects.push(callback);
    callback();
  },
  onMount: (callback: () => void) => sdk.mounts.push(callback),
  onCleanup: (callback: () => void) => sdk.cleanups.push(callback),
  tmTransaction: {
    createElement: (type: string) => ({ t: type, c: [] }),
    removeNode: vi.fn(),
    insertNode(parent: { c: unknown[] }, child: unknown) {
      parent.c.push(child);
    },
    setProperty: sdk.setProperty,
  },
}));
vi.mock("@roku-sdk/runtime/input", () => ({
  useInput: () => ({ inputParams: () => sdk.inputParams }),
}));
vi.mock("@roku-sdk/runtime/launch-config", () => ({
  useLaunchConfig: () => ({ launchParams: () => sdk.launch }),
}));
vi.mock("@roku-sdk/runtime/lifecycle", () => ({
  useLifecycle: () => ({
    suspendParams: () => sdk.suspend,
    resumeParams: () => sdk.resume,
    completeSuspend: sdk.completeSuspend,
    completeResume: sdk.completeResume,
  }),
}));
vi.mock("@roku-sdk/runtime/audio-guide", () => ({ getAudioGuide: () => ({ say: sdk.say }) }));
vi.mock("@roku-sdk/runtime/device-info", () => ({
  getDeviceInfo: () => {
    if (sdk.deviceInfoError) throw sdk.deviceInfoError;
    return sdk.sdkTimeZone === undefined
      ? null
      : { model: "4850X", osVersion: { major: 16, minor: 0 }, timezone: sdk.sdkTimeZone };
  },
}));
vi.mock("@roku-sdk/runtime/app-memory-monitor", () => ({ getAppMemoryMonitor: sdk.memoryMonitor }));
const beacon = vi.hoisted(() => ({ signal: vi.fn() }));
vi.mock("@roku-sdk/runtime/signal-beacon", () => ({ getSignalBeacon: () => beacon }));
vi.mock("./SdkDeviceServices", () => ({
  createSdkDeviceServices: async () => {
    await sdk.serviceGate;
    return {
      storage: { read: async () => null, write: async () => {} },
      randomUUID: sdk.randomUUID,
      randomBytes: (size: number) => new Uint8Array(size),
    };
  },
}));
vi.mock("./SdkDeviceFacts", () => ({
  SdkDeviceFacts: class {
    constructor(_node: unknown, _onSystem: unknown, onMemory: (level: string) => void) {
      sdk.memoryWarning = onMemory;
    }
    probe() {
      sdk.factsProbed();
      return sdk.factsGate ?? Promise.resolve({ timeZone: "US/Eastern" });
    }
    dispose() {
      sdk.factsDisposed();
    }
  },
}));
vi.mock("./SdkSecureTextSocket", () => ({
  createSecureTextSockets: () => ({ connect: async () => ({}), dispose: sdk.socketsClosing }),
}));
vi.mock("./SdkTextMetrics", () => ({
  SdkTextMetrics: class {
    constructor(
      _scene: unknown,
      _options: unknown,
      _interactiveTimeoutMs?: number,
      readonly displayScale?: number,
    ) {}
    invalidatePreparedFonts = sdk.invalidatePreparedFonts;
    markInteractive() {}
    dispose() {
      sdk.textDisposed();
    }
  },
}));
vi.mock("../graphics/TextRasterCache", () => ({
  TextRasterCache: class {
    dispose() {
      sdk.rasterDisposed();
    }
  },
}));
import { createRokuHost } from "./createRokuHost";
import * as ExpoSplashScreen from "../services/expoSplashScreen";
import { SplashScreen as ExpoRouterSplashScreen } from "../navigation/expoRouter";

afterEach(async () => {
  for (const cleanup of sdk.cleanups) cleanup();
  await Promise.resolve();
  sdk.mounts.length = 0;
  sdk.cleanups.length = 0;
  sdk.effects.length = 0;
  sdk.keyHandlers.length = 0;
  sdk.serviceGate = undefined;
  sdk.randomUUID.mockReset();
  sdk.factsGate = undefined;
  sdk.sdkTimeZone = undefined;
  sdk.launch = {};
  sdk.inputParams = null;
  sdk.deviceInfoError = undefined;
  sdk.memoryWarning = undefined;
  sdk.suspend = undefined;
  sdk.resume = undefined;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
function boot(
  whenCommitted: Promise<void> | (() => Promise<void>),
  behavior: {
    mountError?: Error;
    publishSystem?: MountedRokuApplication["publishSystem"];
    remote?: MountedRokuApplication["remote"];
    components?: Partial<
      Record<"SecureTextSocketTask" | "Audio" | "FocusRouter" | "TestChannelStore", string>
    >;
    focusEngine?: boolean;
    nativeUiResolution?: boolean;
    launchCompleteBeacon?: boolean;
    onMount?: () => void;
    onMemorySnapshot?: RokuHostOptions["onMemorySnapshot"];
  } = {},
) {
  const fetch = vi.fn(),
    abort = vi.fn(() => {
      throw Error("Documented SDK AbortController deviation");
    });
  vi.stubGlobal("fetch", fetch); // No isFeatureSupported/apiVersion, as documented by Roku.
  vi.stubGlobal("Request", class {});
  vi.stubGlobal("AbortController", abort);
  const ready = vi.fn(),
    error = vi.fn(),
    dispose = vi.fn(async () => {}),
    remote = vi.fn(behavior.remote ?? (() => false)),
    publishSystem = vi.fn(behavior.publishSystem ?? (() => {}));
  const mount = vi.fn((_context: RokuHostContext): MountedRokuApplication => {
    if (behavior.mountError) throw behavior.mountError;
    behavior.onMount?.();
    return {
      whenCommitted: typeof whenCommitted === "function" ? whenCommitted : () => whenCommitted,
      remote,
      publishSystem,
      dispose,
    };
  });
  createRokuHost({
    components: {
      AppControl: "RNRAppControl",
      TextRaster: "RNRTextRaster",
      TextRasterTask: "RNRTextRasterTask",
      DeviceFacts: "RNRDeviceFacts",
      DeviceFactsTask: "RNRDeviceFactsTask",
      ...behavior.components,
    },
    fonts: { defaultFamily: "Fixture", assets: { Fixture: "pkg:/font.ttf" } },
    viewport: { width: 1920, height: 1080 },
    nativeUiResolution: behavior.nativeUiResolution,
    mount,
    onReady: ready,
    onError: error,
    ...(behavior.onMemorySnapshot ? { onMemorySnapshot: behavior.onMemorySnapshot } : {}),
    ...(behavior.focusEngine === undefined ? {} : { focusEngine: behavior.focusEngine }),
    ...(behavior.launchCompleteBeacon === undefined
      ? {}
      : { launchCompleteBeacon: behavior.launchCompleteBeacon }),
  });
  for (const run of sdk.mounts) run();
  return { ready, error, dispose, mount, fetch, abort, remote, publishSystem };
}
it("starts a per-request fake store Task and stops it when the catalog reply arrives", async () => {
  const state = boot(Promise.resolve(), {
    components: { TestChannelStore: "RNRTestChannelStore" },
  });
  await vi.waitFor(() => expect(state.mount).toHaveBeenCalledOnce());
  const store = state.mount.mock.calls[0][0].services!.testChannelStore!;
  const catalog = store.request({ op: "catalog" });
  const node = expect.objectContaining({ t: "RNRTestChannelStore" });
  await vi.waitFor(() => expect(sdk.setProperty).toHaveBeenCalledWith(node, "control", "RUN"));
  const reply = sdk.setProperty.mock.calls.find(
    ([target, field]) => target.t === "RNRTestChannelStore" && field === "onReply",
  )![2];
  reply(JSON.stringify({ ok: true, value: [] }));
  await expect(catalog).resolves.toEqual([]);
  expect(sdk.setProperty).toHaveBeenCalledWith(node, "control", "STOP");
});

it("keeps raster startup independent of the application's secure UUID service", async () => {
  const unavailable = new Error("native secure entropy unavailable");
  sdk.randomUUID.mockImplementation(() => {
    throw unavailable;
  });
  const state = boot(Promise.resolve());
  await vi.waitFor(() => {
    expect(state.error).not.toHaveBeenCalled();
    expect(state.ready).toHaveBeenCalledTimes(1);
  });
  const context = state.mount.mock.calls[0][0];
  expect(context.textRaster).toBeDefined();
  expect(sdk.randomUUID).not.toHaveBeenCalled();
  expect(context.services).toBeDefined();
  expect(() => context.services!.randomUUID()).toThrow(unavailable);
  sdk.mounts.length = 0;
  const second = boot(Promise.resolve());
  await vi.waitFor(() => expect(second.ready).toHaveBeenCalledTimes(1));
  const namespaces = sdk.setProperty.mock.calls
    .filter(([, field]) => field === "namespace")
    .map(([, , value]) => value);
  expect(namespaces).toHaveLength(2);
  for (const namespace of namespaces) expect(namespace).toMatch(/^[a-zA-Z0-9-]{1,80}$/);
  expect(new Set(namespaces).size).toBe(2);
  expect(sdk.randomUUID).toHaveBeenCalledTimes(1);
});

it("boots an offline SDK host with the documented firmware globals and waits for the application commit", async () => {
  let commit!: () => void;
  const state = boot(
    new Promise((resolve) => {
      commit = resolve;
    }),
  );
  await vi.waitFor(() => {
    expect(state.error.mock.calls).toEqual([]);
    expect(state.mount).toHaveBeenCalledOnce();
  });
  expect(typeof state.mount.mock.calls[0][0].webTransport).toBe("function");
  expect(state.mount.mock.calls[0][0].system.getSnapshot().timeZone).toBe("US/Eastern");
  expect(state.ready).not.toHaveBeenCalled();
  commit();
  await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
  expect(state.error).not.toHaveBeenCalled();
  expect(state.fetch).not.toHaveBeenCalled();
  expect(state.abort).not.toHaveBeenCalled();
  for (const cleanup of sdk.cleanups) {
    cleanup();
    cleanup();
  }
  await vi.waitFor(() => expect(sdk.factsDisposed).toHaveBeenCalledOnce());
  expect(state.dispose).toHaveBeenCalledOnce();
  expect(sdk.textDisposed).toHaveBeenCalledOnce();
  expect(sdk.rasterDisposed).toHaveBeenCalledOnce();
});
it("mounts with the SDK launch URL and sends a later link to the mounted app", async () => {
  sdk.launch = { contentId: "shelf://item/42" };
  const state = boot(Promise.resolve());
  await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
  const system = state.mount.mock.calls[0][0].system;
  expect(system.getSnapshot().initialURL).toBe("shelf://item/42");
  sdk.inputParams = { contentId: "shelf://item/7", mediaType: "movie" };
  for (const effect of sdk.effects) effect();
  expect(state.publishSystem).toHaveBeenCalledWith({ linkingURL: "shelf://item/7" });
  expect(state.mount).toHaveBeenCalledOnce();
});

it("keeps an input delivered during startup ahead of a late launch response", async () => {
  let release!: () => void;
  sdk.serviceGate = new Promise((resolve) => {
    release = resolve;
  });
  const state = boot(Promise.resolve());
  sdk.inputParams = { contentId: "shelf://item/7" };
  for (const effect of sdk.effects) effect();
  sdk.inputParams = null;
  sdk.launch = { contentId: "shelf://item/42" };
  for (const effect of sdk.effects) effect();
  release();
  await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
  expect(state.mount.mock.calls[0][0].system.getSnapshot().initialURL).toBe("shelf://item/7");
});

it("requires device facts and registry readiness before mounting", async () => {
  let releaseServices!: () => void;
  sdk.serviceGate = new Promise((resolve) => {
    releaseServices = resolve;
  });
  let finishFacts!: (value: { timeZone: string }) => void;
  sdk.factsGate = new Promise((resolve) => {
    finishFacts = resolve;
  });
  const state = boot(Promise.resolve());
  const direct =
    typeof __RNR_EXPERIMENT_DIRECT_COMMIT__ !== "undefined" && __RNR_EXPERIMENT_DIRECT_COMMIT__;
  expect(sdk.factsProbed).toHaveBeenCalledTimes(direct ? 1 : 0);
  expect(state.mount).not.toHaveBeenCalled();
  releaseServices();
  await vi.waitFor(() => expect(sdk.factsProbed).toHaveBeenCalledOnce());
  expect(state.mount).not.toHaveBeenCalled();
  finishFacts({ timeZone: "America/New_York" });
  await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
  expect(state.mount.mock.calls[0][0].system.getSnapshot().timeZone).toBe("America/New_York");
});

it.each([
  [{ width: 1920, height: 1080 }, 1],
  [{ width: 1280, height: 720 }, 2 / 3],
  [{ width: 1280, height: "720" }, undefined],
])(
  "passes the UI pixel scale from device facts into text painting (%s)",
  async (uiResolution, scale) => {
    sdk.factsGate = Promise.resolve({ timeZone: "US/Eastern", uiResolution });
    const state = boot(Promise.resolve());
    await vi.waitFor(() => expect(state.mount).toHaveBeenCalledOnce());
    expect(state.mount.mock.calls[0][0].viewport).toEqual({ width: 1920, height: 1080 });
    expect(state.mount.mock.calls[0][0].text.displayScale).toBe(scale);
    expect(state.error).not.toHaveBeenCalled();
  },
);
it.each([
  [{ width: 1280, height: 720 }, { width: 1280, height: 720 }, 2 / 3, 2 / 3],
  [{ width: 1920, height: 1080 }, { width: 1280, height: 720 }, 1, 2 / 3],
  [{ width: 1920, height: 1080 }, { width: 1920, height: 1080 }, 1, 1],
  [{ width: 3840, height: 2160 }, { width: 3840, height: 2160 }, 2, 2],
])(
  "uses the Scene design resolution independently of the UI output %o → %o",
  async (designResolution, uiResolution, sceneScale, pixelScale) => {
    sdk.factsGate = Promise.resolve({ designResolution, uiResolution });
    const state = boot(Promise.resolve(), { nativeUiResolution: true });
    await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
    const context = state.mount.mock.calls[0][0];
    expect(context.viewport).toEqual({ width: 1920, height: 1080 });
    expect(context.text.displayScale).toBe(pixelScale);
    expect(context.uiResolution?.scale).toBe(pixelScale === 1 ? undefined : pixelScale);
    const scales = sdk.setProperty.mock.calls.filter(([, field]) => field === "scale");
    expect(scales.map(([, , value]) => value)).toEqual(
      sceneScale === 1 ? [] : [[sceneScale, sceneScale]],
    );
    expect(state.ready).toHaveBeenCalledWith({
      device: null,
      designResolution,
      uiResolution,
      textureBounds: {
        width: Math.min(2048, uiResolution.width),
        height: Math.min(2048, uiResolution.height),
      },
    });
  },
);

it("signals AppLaunchComplete once the first commit is done, unless the app opts out", async () => {
  let commit!: () => void;
  const state = boot(
    new Promise((resolve) => {
      commit = resolve;
    }),
  );
  await vi.waitFor(() => expect(state.mount).toHaveBeenCalledOnce());
  expect(beacon.signal).not.toHaveBeenCalled();
  commit();
  await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
  expect(beacon.signal.mock.calls).toEqual([["AppLaunchComplete"]]);
  for (const cleanup of sdk.cleanups) cleanup();
  await Promise.resolve();
  sdk.mounts.length = 0;
  sdk.cleanups.length = 0;
  beacon.signal.mockClear();
  const manual = boot(Promise.resolve(), {
    launchCompleteBeacon: false,
    onMount: () => expect(launchDialogRef()).toBeUndefined(),
  });
  await vi.waitFor(() => expect(manual.ready).toHaveBeenCalledOnce());
  expect(beacon.signal).not.toHaveBeenCalled();
});

it("brackets a startup dialog by native commits and leaves later profile switches alone", async () => {
  let commitFirst!: () => void, commitHome!: () => void;
  const first = new Promise<void>((resolve) => {
    commitFirst = resolve;
  });
  const home = new Promise<void>((resolve) => {
    commitHome = resolve;
  });
  const whenCommitted = vi.fn(() => first);
  let dismiss: (() => void) | undefined;
  const state = boot(whenCommitted, { onMount: () => (dismiss = launchDialogRef()?.({})) });
  await vi.waitFor(() => expect(whenCommitted).toHaveBeenCalledOnce());
  expect(beacon.signal).not.toHaveBeenCalled();
  commitFirst();
  await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
  expect(beacon.signal.mock.calls).toEqual([["AppDialogInitiate"]]);
  whenCommitted.mockReturnValue(home);
  dismiss?.();
  dismiss?.();
  await vi.waitFor(() => expect(whenCommitted).toHaveBeenCalledTimes(2));
  expect(beacon.signal.mock.calls).toEqual([["AppDialogInitiate"]]);
  commitHome();
  await vi.waitFor(() =>
    expect(beacon.signal.mock.calls).toEqual([
      ["AppDialogInitiate"],
      ["AppDialogComplete"],
      ["AppLaunchComplete"],
    ]),
  );
  expect(launchDialogRef()).toBeUndefined();
  expect(state.error).not.toHaveBeenCalled();
});

it("keeps the SDK host running when Audio Guide cannot speak", async () => {
  const state = boot(Promise.resolve());
  await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
  const system = state.mount.mock.calls[0][0].system;
  sdk.say.mockImplementationOnce(() => {
    throw Error("Audio Guide unavailable");
  });
  sdk.say.mockImplementationOnce(() => {
    throw Error("Audio Guide still unavailable");
  });
  resetDegradedForTests();
  vi.stubGlobal("__DEV__", true);
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    expect(() => system.announceForAccessibility("First")).not.toThrow();
    expect(() => system.announceForAccessibility("Another failed request")).not.toThrow();
    system.announceForAccessibility("Later", { queue: true });
    expect(sdk.say.mock.calls).toEqual([
      ["First", true, true],
      ["Another failed request", true, true],
      ["Later", false, true],
    ]);
    expect(warn).toHaveBeenCalledExactlyOnceWith("C25_ANNOUNCE", expect.any(String));
  } finally {
    warn.mockRestore();
    resetDegradedForTests();
  }
  expect(state.error).not.toHaveBeenCalled();
});

it("formats locale dates and times when firmware supplies unimplemented Date methods", async () => {
  const stub = () => "dateFormat not implemented";
  const native = Intl.DateTimeFormat;
  const dateString = vi.spyOn(Date.prototype, "toLocaleDateString").mockImplementation(stub);
  const timeString = vi.spyOn(Date.prototype, "toLocaleTimeString").mockImplementation(stub);
  const combined = vi.spyOn(Date.prototype, "toLocaleString").mockImplementation(stub);
  try {
    const state = boot(Promise.resolve());
    await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
    const guideDate = new Date("2026-12-08T15:05:06Z");
    expect(
      guideDate.toLocaleDateString([], { month: "short", day: "numeric", timeZone: "UTC" }),
    ).toBe("Dec 8");
    expect(guideDate.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" })).toBe(
      "Tuesday",
    );
    expect(
      guideDate.toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
        timeZone: "UTC",
      }),
    ).toMatch(/^3:05\sPM$/);
    expect(guideDate.toLocaleString("en-US", { year: "numeric", timeZone: "UTC" })).toBe("2026");
    expect(new Date(NaN).toLocaleDateString()).toBe("Invalid Date");
    expect(Intl.DateTimeFormat).toBe(native);
    sdk.cleanups[0]();
    await vi.waitFor(() =>
      expect(guideDate.toLocaleDateString()).toBe("dateFormat not implemented"),
    );
  } finally {
    dateString.mockRestore();
    timeString.mockRestore();
    combined.mockRestore();
  }
});
it("holds AppLaunchComplete while the app keeps its splash screen, until it hides it", async () => {
  // An Expo app calls preventAutoHideAsync while its modules load, then
  // hideAsync once its fonts or data are ready.
  const state = boot(Promise.resolve(), {
    onMount: () => void ExpoSplashScreen.preventAutoHideAsync(),
  });
  await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
  expect(beacon.signal).not.toHaveBeenCalled();
  const tints = () =>
    sdk.setProperty.mock.calls.filter(
      ([, field, value]) => field === "color" && value === "0x00000001",
    );
  expect(tints()).toHaveLength(0);
  await ExpoRouterSplashScreen.hideAsync();
  expect(beacon.signal.mock.calls).toEqual([["AppLaunchComplete"]]);
  // Roku completes the beacon on the next render pass; the host makes one happen.
  expect(tints()).toHaveLength(1);
  ExpoSplashScreen.hide();
  expect(await ExpoSplashScreen.preventAutoHideAsync()).toBe(false);
  expect(beacon.signal).toHaveBeenCalledOnce();
});
it("retires the native tasks before waiting for open sockets to close", async () => {
  let socketsClosed!: () => void;
  sdk.socketsClosing.mockReturnValueOnce(
    new Promise<void>((resolve) => {
      socketsClosed = resolve;
    }),
  );
  const state = boot(Promise.resolve(), {
    components: { SecureTextSocketTask: "RNRSecureTextSocketTask", Audio: "RNRAudio" },
  });
  await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
  for (const cleanup of sdk.cleanups) cleanup();
  // Closing a socket can take 1.5 s. A channel that is exiting may be gone by then,
  // so the other native tasks must already have been told to stop.
  await vi.waitFor(() => expect(sdk.factsDisposed).toHaveBeenCalledOnce());
  expect(sdk.socketsClosing).toHaveBeenCalledOnce();
  expect(sdk.rasterDisposed).toHaveBeenCalledOnce();
  expect(sdk.textDisposed).toHaveBeenCalledOnce();
  socketsClosed();
  await Promise.resolve();
  expect(state.error).not.toHaveBeenCalled();
});
it("offers native secure text sockets only when their task is registered", async () => {
  const plain = boot(Promise.resolve());
  await vi.waitFor(() => expect(plain.mount).toHaveBeenCalledOnce());
  expect(plain.mount.mock.calls[0][0].connectSecureTextSocket).toBeUndefined();
  sdk.mounts.length = 0;
  const sockets = boot(Promise.resolve(), {
    components: { SecureTextSocketTask: "RNRSecureTextSocketTask", Audio: "RNRAudio" },
  });
  await vi.waitFor(() => expect(sockets.mount).toHaveBeenCalledOnce());
  expect(typeof sockets.mount.mock.calls[0][0].connectSecureTextSocket).toBe("function");
  expect(sockets.error).not.toHaveBeenCalled();
  for (const components of [{ SecureTextSocketTask: "OtherSocket" }, { Audio: "Audio" }])
    expect(() => boot(Promise.resolve(), { components })).toThrow(
      "Native task registration differs",
    );
});
it("mounts with unknown device properties when SDK DeviceInfo throws", async () => {
  sdk.deviceInfoError = new Error("DeviceInfo unavailable");
  vi.stubGlobal("__DEV__", true);
  resetDegradedForTests();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const state = boot(Promise.resolve());
    await vi.waitFor(() => expect(state.ready).toHaveBeenCalledExactlyOnceWith({ device: null }));
    const context = state.mount.mock.calls[0][0];
    expect(context.platformVersion).toBeUndefined();
    expect(context.graphics?.effects).toBe(false);
    expect(context.system.getSnapshot().timeZone).toBe("US/Eastern");
    expect(state.error).not.toHaveBeenCalled();
    expect(warn.mock.calls.filter(([code]) => code === "C31_DEVICE_FACTS")).toEqual([
      ["C31_DEVICE_FACTS", expect.stringContaining("remain unknown")],
    ]);
  } finally {
    warn.mockRestore();
    resetDegradedForTests();
  }
});

it("publishes the observed SDK time zone when the device facts omit the wire field", async () => {
  sdk.factsGate = Promise.resolve({ timezone: "US/Eastern" });
  sdk.sdkTimeZone = "US/Eastern";
  const state = boot(Promise.resolve());
  await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
  expect(state.mount.mock.calls[0][0].system.getSnapshot().timeZone).toBe("US/Eastern");
  expect(state.error).not.toHaveBeenCalled();
});
it("does not mount after shutdown while initial device observations are pending", async () => {
  let finish!: (value: { timeZone: string }) => void;
  sdk.factsGate = new Promise((resolve) => {
    finish = resolve;
  });
  const state = boot(Promise.resolve());
  await Promise.resolve();
  await Promise.resolve();
  expect(state.mount).not.toHaveBeenCalled();
  for (const cleanup of sdk.cleanups) cleanup();
  finish({ timeZone: "US/Eastern" });
  await vi.waitFor(() => expect(sdk.factsDisposed).toHaveBeenCalledOnce());
  expect(state.mount).not.toHaveBeenCalled();
  expect(state.error).not.toHaveBeenCalled();
});
it("a retired SDK host cannot publish ready after a late application commit", async () => {
  let commit!: () => void;
  const state = boot(
    new Promise((resolve) => {
      commit = resolve;
    }),
  );
  await vi.waitFor(() => expect(state.mount).toHaveBeenCalledOnce());
  for (const cleanup of sdk.cleanups) cleanup();
  commit();
  await vi.waitFor(() => expect(sdk.factsDisposed).toHaveBeenCalledOnce());
  expect(state.ready).not.toHaveBeenCalled();
  expect(state.dispose).toHaveBeenCalledOnce();
});

it("shutdown during pending native services never mounts or allocates application resources", async () => {
  let release!: () => void;
  sdk.serviceGate = new Promise((resolve) => {
    release = resolve;
  });
  const state = boot(Promise.resolve());
  for (const cleanup of sdk.cleanups) cleanup();
  release();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(state.mount).not.toHaveBeenCalled();
  expect(state.ready).not.toHaveBeenCalled();
  expect(state.error).not.toHaveBeenCalled();
  expect(sdk.textDisposed).not.toHaveBeenCalled();
  expect(sdk.rasterDisposed).not.toHaveBeenCalled();
  expect(sdk.factsDisposed).toHaveBeenCalledOnce();
});

it("failed mounting retires allocated native resources and reports startup", async () => {
  const failure = Error("mount failed");
  const state = boot(Promise.resolve(), { mountError: failure });
  await vi.waitFor(() => expect(state.error).toHaveBeenCalledWith(failure, "startup"));
  expect(state.ready).not.toHaveBeenCalled();
  expect(state.dispose).not.toHaveBeenCalled();
  expect(sdk.textDisposed).toHaveBeenCalledOnce();
  expect(sdk.rasterDisposed).toHaveBeenCalledOnce();
  expect(sdk.factsDisposed).toHaveBeenCalledOnce();
});

it("a late commit rejection after shutdown is silent and cannot dispose twice", async () => {
  let reject!: (error: Error) => void;
  const state = boot(
    new Promise((_resolve, fail) => {
      reject = fail;
    }),
  );
  await vi.waitFor(() => expect(state.mount).toHaveBeenCalledOnce());
  for (const cleanup of sdk.cleanups) {
    cleanup();
    cleanup();
  }
  reject(Error("retired commit"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(state.ready).not.toHaveBeenCalled();
  expect(state.error).not.toHaveBeenCalled();
  expect(state.dispose).toHaveBeenCalledOnce();
  expect(sdk.factsDisposed).toHaveBeenCalledOnce();
});

it("lifecycle publication resets repeated key phases and completes native acknowledgements", async () => {
  const state = boot(Promise.resolve());
  await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
  const key = sdk.keyHandlers[0].onKeyEvent;
  key({ key: "right", press: true });
  key({ key: "right", press: true });
  sdk.suspend = {};
  for (const effect of sdk.effects) effect();
  sdk.suspend = undefined;
  sdk.resume = {};
  for (const effect of sdk.effects) effect();
  key({ key: "right", press: true });
  await Promise.resolve();
  expect(state.remote.mock.calls.map(([event]) => event.phase)).toEqual(["down", "repeat", "down"]);
  expect(state.publishSystem).toHaveBeenCalledWith({ appState: "background" });
  expect(state.publishSystem).toHaveBeenCalledWith({ appState: "active" });
  expect(sdk.completeSuspend).toHaveBeenCalledOnce();
  expect(sdk.invalidatePreparedFonts).toHaveBeenCalledExactlyOnceWith();
  expect(sdk.invalidatePreparedFonts.mock.invocationCallOrder[0]).toBeLessThan(
    state.publishSystem.mock.invocationCallOrder[1],
  );
  expect(sdk.completeResume).toHaveBeenCalledOnce();
});

it("delivers the first arrow to a JS-only navigator with no focused SceneGraph child", async () => {
  const state = boot(Promise.resolve(), { remote: () => true });
  await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
  const handler = sdk.keyHandlers[0];
  // The Scene starts with focus on its anchor, above the KeyHandler. Without
  // a focused child only the handler's own gainFocus puts it in the key chain.
  const scene = new RoutedSceneGraph((event) =>
    handler.onKeyEvent({ key: String(event.key), press: event.press === true }),
  );
  scene.router.onRouter = handler.gainFocus === true;
  scene.router.press("right", true);
  scene.router.press("right", false);
  scene.router.flush();
  expect(state.remote.mock.calls.map(([intent]) => intent)).toEqual([
    { key: "right", phase: "down" },
    { key: "right", phase: "up" },
  ]);
});

it("reports lifecycle publication and acknowledgement failures while later lifecycle events work", async () => {
  const state = boot(Promise.resolve());
  await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
  const publicationFailure = new Error("app state publication failed");
  const acknowledgementFailure = new Error("native suspend acknowledgement failed");
  state.publishSystem.mockImplementationOnce(() => {
    throw publicationFailure;
  });
  sdk.completeSuspend.mockImplementationOnce(() => {
    throw acknowledgementFailure;
  });
  sdk.suspend = {};
  expect(() => sdk.effects.forEach((effect) => effect())).not.toThrow();
  await vi.waitFor(() =>
    expect(state.error.mock.calls).toEqual([
      [publicationFailure, "input"],
      [acknowledgementFailure, "input"],
    ]),
  );
  expect(sdk.completeSuspend).toHaveBeenCalledOnce();
  sdk.suspend = undefined;
  sdk.resume = {};
  sdk.effects.forEach((effect) => effect());
  await Promise.resolve();
  expect(sdk.completeResume).toHaveBeenCalledOnce();
  expect(state.publishSystem).toHaveBeenLastCalledWith({ appState: "active" });
});

it("reports a failure restoring the held launch beacon's temporary frame", async () => {
  const state = boot(Promise.resolve(), {
    onMount: () => void ExpoSplashScreen.preventAutoHideAsync(),
  });
  await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
  await ExpoSplashScreen.hideAsync();
  const failure = new Error("launch frame write failed");
  sdk.setProperty.mockImplementationOnce(() => {
    throw failure;
  });
  await vi.waitFor(() => expect(state.error).toHaveBeenCalledExactlyOnceWith(failure, "startup"));
});

it("a key handler that throws is reported as an input error with its stack, and later keys still arrive", async () => {
  const state = boot(Promise.resolve(), { remote: () => true });
  await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
  const key = sdk.keyHandlers[0].onKeyEvent;
  state.remote.mockImplementationOnce(() => {
    throw new TypeError("right operand of 'in' is not an object");
  });
  expect(() => key({ key: "right", press: true })).not.toThrow();
  expect(state.error).toHaveBeenCalledOnce();
  const [error, phase] = state.error.mock.calls[0];
  expect(phase).toBe("input");
  expect(error.message).toBe("right operand of 'in' is not an object");
  expect(error.stack).toContain("TypeError");
  key({ key: "right", press: false });
  expect(state.remote).toHaveBeenCalledTimes(2);
});

it("handled Back stays in the app, unhandled Back down exits, and retired keys do nothing", async () => {
  const state = boot(Promise.resolve(), { remote: () => true });
  await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
  const key = sdk.keyHandlers[0].onKeyEvent;
  key({ key: "back", press: true });
  key({ key: "back", press: false });
  expect(sdk.setProperty).not.toHaveBeenCalledWith(expect.anything(), "exitRequested", true);
  state.remote.mockReturnValue(false);
  key({ key: "back", press: true });
  key({ key: "back", press: true });
  key({ key: "back", press: false });
  expect(sdk.setProperty.mock.calls.filter(([, field]) => field === "exitRequested")).toHaveLength(
    1,
  );
  for (const cleanup of sdk.cleanups) cleanup();
  state.remote.mockClear();
  key({ key: "back", press: true });
  expect(state.remote).not.toHaveBeenCalled();
});

it("publication failures still retire every native resource and report disposal once", async () => {
  const failure = Error("publication failed");
  const state = boot(Promise.resolve(), {
    publishSystem: () => {
      throw failure;
    },
  });
  await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
  sdk.cleanups[0]();
  await vi.waitFor(() => expect(state.error).toHaveBeenCalledWith(failure, "dispose"));
  expect(state.dispose).toHaveBeenCalledOnce();
  expect(sdk.textDisposed).toHaveBeenCalledOnce();
  expect(sdk.rasterDisposed).toHaveBeenCalledOnce();
  expect(sdk.factsDisposed).toHaveBeenCalledOnce();
});

it.each(["publication", "application", "font"] as const)(
  "preserves the first %s shutdown failure when later native cleanup also fails",
  async (phase) => {
    const primary = Error("First " + phase + " failure"),
      later = Error("Later native cleanup failure");
    const state = boot(
      Promise.resolve(),
      phase === "publication"
        ? {
            publishSystem: () => {
              throw primary;
            },
          }
        : {},
    );
    await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
    if (phase !== "font")
      state.dispose.mockRejectedValueOnce(phase === "application" ? primary : later);
    sdk.textDisposed.mockImplementationOnce(() => {
      throw phase === "font" ? primary : later;
    });
    sdk.rasterDisposed.mockImplementationOnce(() => {
      throw later;
    });
    sdk.factsDisposed.mockImplementationOnce(() => {
      throw later;
    });
    sdk.cleanups[0]();
    await vi.waitFor(() => expect(state.error).toHaveBeenCalledWith(primary, "dispose"));
    expect(state.dispose).toHaveBeenCalledOnce();
    expect(sdk.textDisposed).toHaveBeenCalledOnce();
    expect(sdk.rasterDisposed).toHaveBeenCalledOnce();
    expect(sdk.factsDisposed).toHaveBeenCalledOnce();
  },
);
it("receives the remote through the focus router, with what it did to each key, when the engine is on", async () => {
  const state = boot(Promise.resolve(), {
    components: { FocusRouter: "RNRFocusRouter" },
    focusEngine: true,
  });
  await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
  // The router replaces the SDK KeyHandler as the root.
  expect(sdk.keyHandlers).toEqual([]);
  const handler = sdk.setProperty.mock.calls.find(([, field]) => field === "onKeyEvent");
  expect(handler?.[0]).toMatchObject({ t: "RNRFocusRouter" });
  const key = handler![2] as (event: Record<string, unknown>) => void;
  key({ key: "right", press: true });
  key({
    key: "right",
    press: true,
    session: "s1",
    generation: 3,
    moved: true,
    focus: "b",
    from: "a",
    sequence: 7,
  });
  key({ key: "down", press: true, generation: 3, forwarded: 4 });
  key({ key: "OK", press: true, generation: 3 });
  expect(state.remote.mock.calls.map(([event]) => event)).toEqual([
    { key: "right", phase: "down" },
    {
      key: "right",
      phase: "repeat",
      route: {
        session: "s1",
        generation: 3,
        moved: true,
        focus: { id: "b", sequence: 7, from: "a" },
      },
    },
    { key: "down", phase: "down", route: { generation: 3, forwarded: 4 } },
    { key: "select", phase: "down", route: { generation: 3 } },
  ]);
  // The scene the application renders into hands its tables to the router.
  const scene = state.mount.mock.calls[0][0].scene;
  scene.publishFocusTable?.('{"gen":1}');
  expect(sdk.setProperty).toHaveBeenCalledWith(
    expect.objectContaining({ t: "RNRFocusRouter" }),
    "focusTable",
    '{"gen":1}',
  );
});

it("correlates a hold confirmation with the physical press that requested it", async () => {
  const state = boot(Promise.resolve(), {
    components: { FocusRouter: "RNRFocusRouter" },
    focusEngine: true,
  });
  await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
  const key = sdk.setProperty.mock.calls.find(([, field]) => field === "onKeyEvent")![2] as (
    event: Record<string, unknown>,
  ) => void;
  const first = vi.fn(),
    next = vi.fn();
  key({ key: "OK", press: true, selectserial: 1, heldms: 0 });
  state.remote.mock.lastCall?.[0].selectTiming?.confirm?.(first);
  expect(sdk.setProperty).toHaveBeenCalledWith(
    expect.objectContaining({ t: "RNRFocusRouter" }),
    "selectHoldCheck",
    1,
  );
  key({ key: "OK", press: false, selectserial: 1, heldms: 65 });
  expect(state.remote.mock.lastCall?.[0]).toMatchObject({
    key: "select",
    phase: "up",
    selectTiming: { elapsedMs: 65 },
  });
  key({ key: "enter", press: true, selectserial: 2, heldms: 0 });
  state.remote.mock.lastCall?.[0].selectTiming?.confirm?.(next);
  key({ confirmedselect: 1, heldms: 510 });
  key({ confirmedselect: 2, heldms: 520 });
  key({ confirmedselect: 2, heldms: 530 });
  expect(first).not.toHaveBeenCalled();
  expect(next.mock.calls).toEqual([[520]]);
  expect(state.remote).toHaveBeenCalledTimes(3);
});

it("has no focus table without the engine, and refuses the engine without its router", async () => {
  const plain = boot(Promise.resolve(), { components: { FocusRouter: "RNRFocusRouter" } });
  await vi.waitFor(() => expect(plain.mount).toHaveBeenCalledOnce());
  expect(plain.mount.mock.calls[0][0].scene.publishFocusTable).toBeUndefined();
  expect(sdk.keyHandlers).toHaveLength(1);
  sdk.mounts.length = 0;
  expect(() => boot(Promise.resolve(), { focusEngine: true })).toThrow(
    "focusEngine needs the RNRFocusRouter native component",
  );
  expect(() =>
    boot(Promise.resolve(), { components: { FocusRouter: "Other" }, focusEngine: true }),
  ).toThrow("Native task registration differs");
});

it("reports a rejecting memory observer without retiring the ready host", async () => {
  const failure = Error("synthetic memory observer rejection");
  const onMemorySnapshot = vi.fn(async () => {
    throw failure;
  });
  sdk.memoryMonitor.mockResolvedValueOnce({
    getChannelAvailableMemory: () => 2048,
    getMemoryLimitPercent: () => 42,
    getChannelMemoryLimit: () => ({}),
    getTSHeapInfo: () => ({ used: 500 }),
  });
  const state = boot(Promise.resolve(), { onMemorySnapshot });
  await vi.waitFor(() => expect(state.error).toHaveBeenCalledExactlyOnceWith(failure, "memory"));
  expect(state.ready).toHaveBeenCalledOnce();
  expect(onMemorySnapshot).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ availableKb: 2048, usagePercent: 42 }),
  );
  expect(state.dispose).not.toHaveBeenCalled();
});

it("collects after memory warning listeners and limits requests to one per 30 seconds", async () => {
  const state = boot(Promise.resolve());
  await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
  const calls: string[] = [];
  state.mount.mock.calls[0][0].system.subscribe((event) => {
    if (event.type === "memoryWarning") calls.push("listener");
  });
  vi.stubGlobal("gc", () => calls.push("collect"));
  const warning = sdk.memoryWarning!;
  vi.useFakeTimers();
  try {
    warning("normal");
    warning("warning");
    warning("critical");
    expect(calls).toEqual(["listener", "listener"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toEqual(["listener", "listener", "collect"]);
    await vi.advanceTimersByTimeAsync(29_998);
    warning("critical");
    await vi.advanceTimersByTimeAsync(1);
    expect(calls.slice(3)).toEqual(["listener"]);
    await vi.advanceTimersByTimeAsync(1);
    warning("warning");
    await vi.advanceTimersByTimeAsync(1);
    expect(calls.slice(4)).toEqual(["listener", "collect"]);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps publishing warnings if the collection hook is missing or throws", async () => {
  const state = boot(Promise.resolve());
  await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
  const listener = vi.fn();
  state.mount.mock.calls[0][0].system.subscribe(listener);
  vi.stubGlobal("gc", undefined);
  const warning = sdk.memoryWarning!;
  vi.useFakeTimers();
  try {
    warning("warning");
    await vi.advanceTimersByTimeAsync(1);
    const gc = vi.fn(() => {
      throw Error("collection unavailable");
    });
    vi.stubGlobal("gc", gc);
    warning("critical");
    await vi.advanceTimersByTimeAsync(1);
    warning("critical");
    await vi.advanceTimersByTimeAsync(1);
    expect(gc).toHaveBeenCalledOnce();
    expect(listener).toHaveBeenCalledTimes(3);
    expect(state.error).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it("waits for a held key and video startup before collecting and cancels work on disposal", async () => {
  const state = boot(Promise.resolve());
  await vi.waitFor(() => expect(state.ready).toHaveBeenCalledOnce());
  const scene = state.mount.mock.calls[0][0].scene;
  const video = scene.create("video");
  scene.subscribe(video, "state", () => {});
  const onVideoState = sdk.setProperty.mock.calls.find(([, name]) => name === "onState")![2];
  const key = sdk.keyHandlers[0].onKeyEvent;
  const warning = sdk.memoryWarning!;
  const gc = vi.fn();
  vi.stubGlobal("gc", gc);
  vi.useFakeTimers();
  try {
    scene.set(video, "control", "play");
    key({ key: "OK", press: true });
    warning("warning");
    await vi.advanceTimersByTimeAsync(100);
    onVideoState("buffering");
    key({ key: "OK", press: false });
    await vi.advanceTimersByTimeAsync(100);
    expect(gc).not.toHaveBeenCalled();
    onVideoState("playing");
    key({ key: "right", press: true });
    await vi.advanceTimersByTimeAsync(100);
    expect(gc).not.toHaveBeenCalled();
    key({ key: "right", press: false });
    await vi.advanceTimersByTimeAsync(100);
    expect(gc).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(30_000);
    warning("warning");
    sdk.cleanups[0]();
    await vi.advanceTimersByTimeAsync(100);
    expect(gc).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});
