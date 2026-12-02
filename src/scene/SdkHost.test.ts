import { afterEach, expect, it, vi } from "vitest";
import { resetDegradedForTests } from "../host/degrade";
import type { RokuHostContext, RokuHostOptions, MountedRokuApplication } from "../host/host.types";
const sdk = vi.hoisted(() => ({
  mounts: [] as Array<() => void>,
  memoryMonitor: vi.fn(),
  cleanups: [] as Array<() => void>,
  textDisposed: vi.fn(),
  invalidatePreparedFonts: vi.fn(),
  rasterDisposed: vi.fn(),
  randomUUID: vi.fn(() => "fixture"),
  factsDisposed: vi.fn(),
  say: vi.fn(),
  socketsClosing: vi.fn(async () => {}),
  serviceGate: undefined as Promise<void> | undefined,
  factsGate: undefined as Promise<{ timeZone?: string; timezone?: string }> | undefined,
  sdkTimeZone: undefined as string | undefined,
  deviceInfoError: undefined as Error | undefined,
  effects: [] as Array<() => void>,
  suspend: undefined as object | undefined,
  resume: undefined as object | undefined,
  completeSuspend: vi.fn(),
  completeResume: vi.fn(),
  setProperty: vi.fn(),
  keyHandlers: [] as Array<{ onKeyEvent(event: { key: string; press: boolean }): void }>,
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
    probe() {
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
    invalidatePreparedFonts = sdk.invalidatePreparedFonts;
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
  sdk.deviceInfoError = undefined;
  sdk.suspend = undefined;
  sdk.resume = undefined;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
function boot(
  whenCommitted: Promise<void>,
  behavior: {
    mountError?: Error;
    publishSystem?: MountedRokuApplication["publishSystem"];
    remote?: MountedRokuApplication["remote"];
    components?: Partial<
      Record<"SecureTextSocketTask" | "Audio" | "FocusRouter" | "TestChannelStore", string>
    >;
    focusEngine?: boolean;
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
    return { whenCommitted: () => whenCommitted, remote, publishSystem, dispose };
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
  expect(() => context.services.randomUUID()).toThrow(unavailable);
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
