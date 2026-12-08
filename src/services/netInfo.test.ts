import { createElement } from "react";
import { developmentWarnings } from "../host/degrade.fixture";
import { describe, expect, it, vi } from "vitest";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { NativeSystemState } from "../react-native/NativeSystemState";
import { Text } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import NetInfo, { useNetInfo, useNetInfoInstance, type NetInfoState } from "./netInfo";

// How long fetch waits for the device's first network report.
const firstReportTimeout = 5000;

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const all = (node: {
  children: readonly unknown[];
}): Array<{ fields: Record<string, unknown> }> => [
  node as never,
  ...node.children.flatMap((child) => all(child as never)),
];

function mount(system: NativeSystemState, element = createElement(Text, {}, "app")) {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, { viewport: { width: 640, height: 360 }, text, system });
  root.render(element);
  const labels = () =>
    all(scene.root)
      .map((node) => node.fields.text)
      .filter((value): value is string => typeof value === "string");
  const settle = async () => {
    for (let index = 0; index < 3; index++) {
      await tick();
      await root.whenCommitted();
    }
  };
  return { root, labels, settle };
}

describe("@react-native-community/netinfo on Roku", () => {
  it("is unknown when the device does not report its network in time, and with no root mounted", async () => {
    vi.useFakeTimers();
    try {
      const early = NetInfo.fetch();
      await vi.advanceTimersByTimeAsync(firstReportTimeout);
      expect(await early).toEqual({
        type: "unknown",
        isConnected: null,
        isInternetReachable: null,
        details: null,
      });
      const app = mount(new NativeSystemState());
      try {
        const late = NetInfo.fetch();
        await vi.advanceTimersByTimeAsync(firstReportTimeout);
        expect((await late).type).toBe("unknown");
      } finally {
        app.root.unmount();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("waits for the device's first report when fetched while the app mounts", async () => {
    // As an app does in a mount effect: fetch before the device-facts task has
    // published the network, which it does just after startup.
    const system = new NativeSystemState(),
      app = mount(system);
    try {
      const pending = Promise.all([NetInfo.fetch(), NetInfo.refresh()]);
      let settled = false;
      void pending.then(() => (settled = true));
      await tick();
      expect(settled).toBe(false);
      system.publish({ network: { connected: true, connectionType: "WiredConnection" } });
      const [fetched, refreshed] = await pending;
      expect(fetched).toMatchObject({ type: "ethernet", isConnected: true });
      expect(refreshed).toBe(fetched);
    } finally {
      app.root.unmount();
    }
  });

  it("turns Roku's link, connection type and internet check into NetInfo states", async () => {
    const system = new NativeSystemState(),
      app = mount(system);
    try {
      system.publish({
        network: { connected: true, connectionType: "WiFiConnection", internet: true },
      });
      const wifi = await NetInfo.fetch();
      expect(wifi).toMatchObject({
        type: "wifi",
        isConnected: true,
        isInternetReachable: true,
        isWifiEnabled: true,
        details: { ssid: null, strength: null, ipAddress: null, isConnectionExpensive: false },
      });
      expect(await NetInfo.refresh()).toBe(wifi);
      system.publish({ network: { connected: true, connectionType: "WiredConnection" } });
      expect(await NetInfo.fetch()).toEqual({
        type: "ethernet",
        isConnected: true,
        isInternetReachable: null,
        details: { ipAddress: null, subnet: null, isConnectionExpensive: false },
      });
      system.publish({ network: { connected: true, connectionType: "", internet: false } });
      expect(await NetInfo.fetch()).toMatchObject({ type: "other", isInternetReachable: false });
      system.publish({ network: { connected: false, connectionType: "", internet: true } });
      expect(await NetInfo.fetch()).toEqual({
        type: "none",
        isConnected: false,
        isInternetReachable: false,
        details: null,
      });
    } finally {
      app.root.unmount();
    }
  });

  it("calls listeners with the current state, then only on changes, until they unsubscribe", async () => {
    const system = new NativeSystemState({
        network: { connected: true, connectionType: "WiredConnection", internet: true },
      }),
      seen: string[] = [];
    // A listener added at module scope, before the app mounts.
    const unsubscribe = NetInfo.addEventListener((state) =>
      seen.push(`${state.type}:${state.isInternetReachable}`),
    );
    await tick();
    // No placeholder: the first call is the device's state, as on Android and
    // iOS, so an app does not flash an offline banner while it starts.
    expect(seen).toEqual([]);
    const app = mount(system);
    try {
      await tick();
      expect(seen).toEqual(["ethernet:true"]);
      system.publish({
        network: { connected: true, connectionType: "WiredConnection", internet: true },
      });
      system.publish({ appState: "active" });
      expect(seen).toHaveLength(1);
      system.publish({ network: { connected: false, connectionType: "" } });
      expect(seen.at(-1)).toBe("none:false");
      unsubscribe();
      system.publish({ network: { connected: true, connectionType: "WiFiConnection" } });
      expect(seen).toHaveLength(2);
    } finally {
      app.root.unmount();
    }
  });

  it("re-renders useNetInfo and useNetInfoInstance when the network changes", async () => {
    const system = new NativeSystemState({
      network: { connected: true, connectionType: "WiFiConnection", internet: true },
    });
    let instance: { netInfo: NetInfoState; refresh: () => void } | undefined;
    function Banner() {
      const state = useNetInfo();
      instance = useNetInfoInstance();
      return createElement(
        Text,
        {},
        state.isInternetReachable === false ? "Offline" : `Online via ${state.type}`,
      );
    }
    const app = mount(system, createElement(Banner));
    try {
      await app.settle();
      expect(app.labels()).toEqual(["Online via wifi"]);
      expect(instance!.netInfo.type).toBe("wifi");
      system.publish({ network: { connected: false, connectionType: "" } });
      await app.settle();
      expect(app.labels()).toEqual(["Offline"]);
      expect(instance!.netInfo.type).toBe("none");
      instance!.refresh();
      await app.settle();
      expect(instance!.netInfo.type).toBe("none");
    } finally {
      app.root.unmount();
    }
  });
});

const warnings = developmentWarnings();

it.each(["configure", "hook", "instance"] as const)(
  "warns once when %s requests JavaScript reachability and keeps real Roku reports",
  async (entry) => {
    NetInfo.configure({ useNativeReachability: true });
    expect(warnings.count("C21_NETWORK")).toBe(0);
    const check = vi.fn(async () => false);
    const configuration = { useNativeReachability: false, reachabilityTest: check };
    const system = new NativeSystemState({
      network: { connected: true, connectionType: "WiredConnection", internet: true },
    });
    function Shared() {
      const state = useNetInfo(entry === "hook" ? configuration : undefined);
      return createElement(Text, {}, state.type);
    }
    function Isolated() {
      const { netInfo } = useNetInfoInstance(false, configuration);
      return createElement(Text, {}, netInfo.type);
    }
    if (entry === "configure") NetInfo.configure(configuration);
    const app = mount(system, createElement(entry === "instance" ? Isolated : Shared));
    try {
      await app.settle();
      expect(app.labels()).toEqual(["ethernet"]);
      expect((await NetInfo.fetch()).isInternetReachable).toBe(true);
      expect(warnings.count("C21_NETWORK")).toBe(1);
      system.publish({ network: { connected: false } });
      await app.settle();
      expect(app.labels()).toEqual(["none"]);
      expect(check).not.toHaveBeenCalled();
      expect(warnings.count("C21_NETWORK")).toBe(1);
    } finally {
      app.root.unmount();
    }
  },
);

it("reports unknown when first-report timing is refused and recovers on a real network report", async () => {
  const system = new NativeSystemState();
  const app = mount(system);
  const delivered = vi.fn();
  const nativeTimeout = globalThis.setTimeout;
  let refusing = true;
  const timeout = vi
    .spyOn(globalThis, "setTimeout")
    .mockImplementation((callback, delay, ...args) => {
      if (refusing && delay === firstReportTimeout) throw Error("timer unavailable");
      return nativeTimeout(callback, delay, ...args);
    });
  const unsubscribe = NetInfo.addEventListener(delivered);
  try {
    await expect(NetInfo.fetch()).resolves.toMatchObject({ type: "unknown", isConnected: null });
    await tick();
    expect(delivered).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: "unknown" }));
    expect(warnings.count("C21_NETWORK")).toBe(1);
    refusing = false;
    const pending = NetInfo.refresh();
    expect(timeout.mock.calls.filter(([, delay]) => delay === firstReportTimeout)).toHaveLength(3);
    system.publish({ network: { connected: true, connectionType: "WiredConnection" } });
    const actual = await pending;
    expect(actual).toMatchObject({ type: "ethernet", isConnected: true });
    expect(delivered).toHaveBeenLastCalledWith(actual);
    unsubscribe();
    system.publish({ network: { connected: false } });
    expect(delivered).toHaveBeenCalledTimes(2);
  } finally {
    unsubscribe();
    timeout.mockRestore();
    app.root.unmount();
  }
});

it("settles the network report when timer cancellation is refused and fences the old deadline", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const firstSystem = new NativeSystemState();
  const firstApp = mount(firstSystem);
  const schedule = vi.spyOn(globalThis, "setTimeout");
  const clear = globalThis.clearTimeout;
  let replacement: ReturnType<typeof mount> | undefined;
  try {
    const pending = NetInfo.fetch();
    const firstIndex = schedule.mock.calls.findIndex(([, delay]) => delay === firstReportTimeout);
    const firstTimer = schedule.mock.results[firstIndex].value;
    let received: NetInfoState | undefined;
    void pending.then((state) => {
      received = state;
    });
    vi.spyOn(globalThis, "clearTimeout").mockImplementation((id) => {
      if (id === firstTimer) throw Error("timer cancellation refused");
      clear(id);
    });
    await vi.advanceTimersByTimeAsync(1000);
    firstSystem.publish({ network: { connected: true, connectionType: "WiFiConnection" } });
    await Promise.resolve();
    expect(received).toMatchObject({ type: "wifi", isConnected: true });
    expect(warnings.count("C21_NETWORK")).toBe(1);

    firstApp.root.unmount();
    const secondSystem = new NativeSystemState();
    replacement = mount(secondSystem);
    const second = NetInfo.refresh();
    await vi.advanceTimersByTimeAsync(firstReportTimeout - 1000);
    expect(NetInfo.fetch()).toBe(second);
    secondSystem.publish({ network: { connected: false } });
    await expect(second).resolves.toMatchObject({ type: "none", isConnected: false });
    expect(warnings.count("C21_NETWORK")).toBe(1);
  } finally {
    replacement?.root.unmount();
    firstApp.root.unmount();
    vi.restoreAllMocks();
    vi.useRealTimers();
  }
});

it("contains throwing and rejecting network listeners during startup and later observations", async () => {
  const system = new NativeSystemState({ network: { connected: true } });
  const app = mount(system);
  const delivered = vi.fn();
  const subscriptions = [
    NetInfo.addEventListener(() => {
      throw Error("Listener threw");
    }),
    NetInfo.addEventListener(async () => {
      throw Error("Listener rejected");
    }),
    NetInfo.addEventListener(delivered),
  ];
  try {
    await tick();
    expect(delivered).toHaveBeenCalledWith(expect.objectContaining({ isConnected: true }));
    expect(() => system.publish({ network: { connected: false } })).not.toThrow();
    await tick();
    expect(delivered).toHaveBeenCalledTimes(2);
    expect(delivered).toHaveBeenLastCalledWith(expect.objectContaining({ type: "none" }));
    expect(warnings.count("C21_NETWORK")).toBe(1);
  } finally {
    for (const unsubscribe of subscriptions) unsubscribe();
    app.root.unmount();
  }
});
