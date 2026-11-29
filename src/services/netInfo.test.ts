import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { NativeSystemState } from "../react-native/NativeSystemState";
import { Text } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import NetInfo, { useNetInfo, useNetInfoInstance, type NetInfoState } from "./netInfo";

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
  it("is unknown until the device reports its network, and with no root mounted", async () => {
    expect(await NetInfo.fetch()).toEqual({
      type: "unknown",
      isConnected: null,
      isInternetReachable: null,
      details: null,
    });
    const app = mount(new NativeSystemState());
    try {
      expect((await NetInfo.fetch()).type).toBe("unknown");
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
    expect(seen).toEqual(["unknown:null"]);
    const app = mount(system);
    try {
      expect(seen).toEqual(["unknown:null", "ethernet:true"]);
      system.publish({
        network: { connected: true, connectionType: "WiredConnection", internet: true },
      });
      system.publish({ appState: "active" });
      expect(seen).toHaveLength(2);
      system.publish({ network: { connected: false, connectionType: "" } });
      expect(seen.at(-1)).toBe("none:false");
      unsubscribe();
      system.publish({ network: { connected: true, connectionType: "WiFiConnection" } });
      expect(seen).toHaveLength(3);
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
