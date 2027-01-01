import { afterEach, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import type { DomNode } from "@roku-sdk/interfaces";
const bridge = vi.hoisted(() => ({
  onRequest: undefined as (() => void) | undefined,
  fields: new Map<string, unknown>(),
  requests: [] as { id: number }[],
  calls: [] as { field: string; value: unknown; previous: unknown }[],
}));
vi.mock("@roku-sdk/common/transaction", () => ({
  transactionManager: { startTransaction() {} },
}));
vi.mock("@roku-sdk/solid", () => ({
  tmTransaction: {
    setProperty(_node: unknown, field: string, value: unknown, previous?: unknown) {
      bridge.calls.push({ field, value, previous });
      bridge.fields.set(field, value);
      if (field === "request") {
        bridge.requests.push(JSON.parse(String(value)));
        bridge.onRequest?.();
      }
    },
  },
}));
import { SdkDeviceFacts } from "./SdkDeviceFacts";
afterEach(() => {
  bridge.onRequest = undefined;
  bridge.fields.clear();
  bridge.requests.length = 0;
  bridge.calls.length = 0;
  vi.useRealTimers();
});

it("submits the pinned SDK unregister cue for both owned event handlers", () => {
  const facts = new SdkDeviceFacts(
    {} as DomNode,
    () => {},
    () => {},
  );
  const reply = bridge.fields.get("onReply"),
    event = bridge.fields.get("onEvent");
  facts.dispose();
  expect(
    bridge.calls.find((call) => call.field === "onReply" && call.value === null)?.previous,
  ).toBe(reply);
  expect(
    bridge.calls.find((call) => call.field === "onEvent" && call.value === null)?.previous,
  ).toBe(event);
});

it.each(["capabilities", "memory"] as const)(
  "stops a %s callback chain when its first listener disposes the bridge",
  (type) => {
    const later = vi.fn(),
      facts = new SdkDeviceFacts(
        {} as DomNode,
        () => {},
        () => {},
      );
    const name = type === "capabilities" ? "onAudioRouteChanged" : "onResourcePressure";
    facts.addListener(name, () => facts.dispose());
    facts.addListener(name, later);
    const event = bridge.fields.get("onEvent") as (value: string) => void;
    event(JSON.stringify({ type, level: "critical", routeEpoch: 2 }));
    expect(later).not.toHaveBeenCalled();
  },
);

it("keeps a replacement event subscription when an old removal callback runs again", () => {
  const facts = new SdkDeviceFacts(
      {} as DomNode,
      () => {},
      () => {},
    ),
    later = vi.fn();
  const old = facts.addListener("onAudioRouteChanged", () => {});
  old.remove();
  facts.addListener("onAudioRouteChanged", later);
  old.remove();
  (bridge.fields.get("onEvent") as (value: string) => void)(
    JSON.stringify({ type: "capabilities", routeEpoch: 3 }),
  );
  expect(later).toHaveBeenCalledExactlyOnceWith({ audioRouteEpoch: 3 });
  facts.dispose();
});

it("serializes raw probes, fences reply IDs, routes native observations and disposes pending RPC", async () => {
  vi.useFakeTimers();
  const system: unknown[] = [],
    changes: unknown[] = [],
    memory: unknown[] = [];
  const facts = new SdkDeviceFacts(
    {} as DomNode,
    (patch) => system.push(patch),
    () => {},
  );
  const subscription = facts.addListener("onAudioRouteChanged", (event) => changes.push(event));
  facts.addListener("onResourcePressure", (event) => memory.push(event));
  const first = facts.probe({ video: [], audio: [] }),
    second = facts.probe({ video: [], audio: [] });
  await Promise.resolve();
  expect(bridge.requests).toHaveLength(1);
  const reply = bridge.fields.get("onReply") as (value: unknown) => void;
  reply(JSON.stringify({ id: 99, facts: "stale" }));
  expect(vi.getTimerCount()).toBe(1);
  reply(JSON.stringify({ id: 1, facts: { native: true } }));
  expect(await first).toEqual({ native: true });
  await Promise.resolve();
  expect(bridge.requests).toHaveLength(2);
  const event = bridge.fields.get("onEvent") as (value: unknown) => void;
  event(JSON.stringify({ type: "system", snapshot: { appState: "inactive" } }));
  event(JSON.stringify({ type: "capabilities", routeEpoch: 2 }));
  event(JSON.stringify({ type: "memory", level: "low" }));
  event(JSON.stringify({ type: "memory", level: "critical" }));
  expect(system).toEqual([{ appState: "inactive" }]);
  expect(changes).toEqual([{ audioRouteEpoch: 2 }]);
  expect(memory).toEqual([{ level: "warning" }, { level: "critical" }]);
  subscription.remove();
  event(JSON.stringify({ type: "capabilities", routeEpoch: 3 }));
  expect(changes).toHaveLength(1);
  const rejected = expect(second).rejects.toThrow("retired");
  facts.dispose();
  await rejected;
  expect(vi.getTimerCount()).toBe(0);
  event(JSON.stringify({ type: "system", snapshot: { appState: "active" } }));
  expect(system).toHaveLength(1);
  await expect(facts.probe({})).rejects.toThrow("retired");
});

it("rejects a native error reply at once and runs the next probe", async () => {
  vi.useFakeTimers();
  const facts = new SdkDeviceFacts(
    {} as DomNode,
    () => {},
    () => {},
  );
  const first = facts.probe({ video: [{ id: "bad" }], audio: [] }),
    second = facts.probe({ video: [], audio: [] });
  await Promise.resolve();
  // Native code reads the id from the end of the raw text when a request does not parse.
  expect(String(bridge.fields.get("request"))).toMatch(/,"id":1\}$/);
  const reply = bridge.fields.get("onReply") as (value: unknown) => void;
  reply(JSON.stringify({ id: 1, error: "Invalid decoder query" }));
  await expect(first).rejects.toThrow("[Roku C31_DEVICE_FACTS] Invalid decoder query");
  await Promise.resolve();
  expect(bridge.requests.at(-1)?.id).toBe(2);
  reply(JSON.stringify({ id: 2, facts: { native: true } }));
  expect(await second).toEqual({ native: true });
  // Neither probe waited for its timeout.
  expect(vi.getTimerCount()).toBe(0);
  facts.dispose();
});

it("rejects unserializable probes and sends an immutable request snapshot with its own id last", async () => {
  vi.useFakeTimers();
  const facts = new SdkDeviceFacts({} as DomNode, vi.fn(), vi.fn());
  const circular: Record<string, unknown> = { audio: [], video: [] };
  circular.circular = circular;
  try {
    const rejected = facts.probe(circular);
    expect(rejected).toBeInstanceOf(Promise);
    await expect(rejected).rejects.toMatchObject({ code: "C31_DEVICE_FACTS" });
    expect(bridge.requests).toHaveLength(0);
    const video: unknown[] = [];
    const request = { id: "caller-owned", video, audio: [] };
    const pending = facts.probe(request);
    video.push({ id: "added after submission" });
    await Promise.resolve();
    expect(bridge.requests).toEqual([{ video: [], audio: [], id: 1 }]);
    expect(bridge.fields.get("request")).toBe('{"video":[],"audio":[],"id":1}');
    const reply = bridge.fields.get("onReply") as (value: string) => void;
    reply(JSON.stringify({ id: 1, facts: { live: true } }));
    await expect(pending).resolves.toEqual({ live: true });
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    facts.dispose();
  }
});

const warnings = developmentWarnings();

it("keeps actual probe replies and retirement live when timer cancellation is refused", async () => {
  vi.useFakeTimers();
  const facts = new SdkDeviceFacts({} as DomNode, vi.fn(), vi.fn());
  const first = facts.probe({}),
    second = facts.probe({});
  const settled = expect(second).rejects.toThrow("retired");
  const clear = vi.spyOn(globalThis, "clearTimeout").mockImplementation(() => {
    throw Error("Cannot clear native probe timer");
  });
  try {
    await Promise.resolve();
    const reply = bridge.fields.get("onReply") as (value: string) => void;
    expect(() => reply(JSON.stringify({ id: 1, facts: { native: true } }))).not.toThrow();
    await expect(first).resolves.toEqual({ native: true });
    await Promise.resolve();
    expect(bridge.requests.at(-1)?.id).toBe(2);
    expect(() => facts.dispose()).not.toThrow();
    await settled;
    expect(bridge.fields.get("onReply")).toBeNull();
    expect(bridge.fields.get("onEvent")).toBeNull();
    await vi.advanceTimersByTimeAsync(5000);
    expect(warnings.count("C31_DEVICE_FACTS_TIMER_CLEANUP")).toBe(1);
  } finally {
    clear.mockRestore();
    facts.dispose();
  }
});

it("continues native observation delivery after subscriber throws and rejections", async () => {
  const routes = vi.fn(),
    pressure = vi.fn(),
    system = vi.fn().mockRejectedValueOnce(new Error("system rejected")),
    memory = vi.fn().mockImplementationOnce(() => {
      throw new Error("memory observer threw");
    });
  const facts = new SdkDeviceFacts({} as DomNode, system, memory);
  const throws = vi.fn().mockImplementationOnce(() => {
    throw new Error("audio route listener threw");
  });
  const rejects = vi.fn().mockRejectedValueOnce(new Error("resource listener rejected"));
  facts.addListener("onAudioRouteChanged", throws);
  facts.addListener("onAudioRouteChanged", routes);
  facts.addListener("onResourcePressure", rejects);
  facts.addListener("onResourcePressure", pressure);
  const event = bridge.fields.get("onEvent") as (value: string) => void;
  try {
    event(JSON.stringify({ type: "capabilities", routeEpoch: 4 }));
    event(JSON.stringify({ type: "memory", level: "low" }));
    event(JSON.stringify({ type: "system", snapshot: { appState: "inactive" } }));
    event(JSON.stringify({ type: "system", snapshot: { appState: "active" } }));
    await Promise.resolve();
    expect(routes).toHaveBeenCalledExactlyOnceWith({ audioRouteEpoch: 4 });
    expect(pressure).toHaveBeenCalledExactlyOnceWith({ level: "warning" });
    expect(system.mock.calls).toEqual([[{ appState: "inactive" }], [{ appState: "active" }]]);
    expect(warnings.count("C31_DEVICE_FACTS_OBSERVER")).toBe(1);
  } finally {
    facts.dispose();
  }
});

it("maps numeric memory observations using the pinned firmware enum", () => {
  vi.stubGlobal("roku", { MemoryLevel: { NORMAL: 12, LOW: 34, CRITICAL: 56 } });
  const memory = vi.fn();
  const pressure = vi.fn();
  const facts = new SdkDeviceFacts({} as DomNode, () => {}, memory);
  facts.addListener("onResourcePressure", pressure);
  const event = bridge.fields.get("onEvent") as (value: string) => void;
  try {
    for (const level of [12, 34, 56, 99, 100]) event(JSON.stringify({ type: "memory", level }));
    expect(memory.mock.calls).toEqual([["normal"], ["warning"], ["critical"]]);
    expect(pressure.mock.calls).toEqual([
      [{ level: "normal" }],
      [{ level: "warning" }],
      [{ level: "critical" }],
    ]);
    expect(warnings.count("C31_DEVICE_FACTS")).toBe(1);
  } finally {
    facts.dispose();
  }
});

it("forwards only well-formed native system, memory and route observations", () => {
  const system = vi.fn(),
    memory = vi.fn(),
    routes = vi.fn(),
    pressure = vi.fn();
  const facts = new SdkDeviceFacts({} as DomNode, system, memory);
  facts.addListener("onAudioRouteChanged", routes);
  facts.addListener("onResourcePressure", pressure);
  const event = bridge.fields.get("onEvent") as (value: string) => void;
  const publish = (payload: object) => event(JSON.stringify(payload));
  try {
    publish({ type: "system", snapshot: ["active"] });
    publish({ type: "system", snapshot: { appState: "bogus", network: { connected: "no" } } });
    publish({ type: "memory", level: { general: "critical" } });
    publish({ type: "capabilities", routeEpoch: -1 });
    expect(system).not.toHaveBeenCalled();
    expect(memory).not.toHaveBeenCalled();
    expect(pressure).not.toHaveBeenCalled();
    expect(routes).not.toHaveBeenCalled();

    publish({
      type: "system",
      snapshot: { screenReader: false, network: { connected: true, connectionType: "Wired" } },
    });
    publish({ type: "memory", level: "low" });
    publish({ type: "capabilities", routeEpoch: 4 });
    expect(system).toHaveBeenCalledExactlyOnceWith({
      screenReader: false,
      network: { connected: true, connectionType: "Wired" },
    });
    expect(memory).toHaveBeenCalledExactlyOnceWith("warning");
    expect(pressure).toHaveBeenCalledExactlyOnceWith({ level: "warning" });
    expect(routes).toHaveBeenCalledExactlyOnceWith({ audioRouteEpoch: 4 });
    expect(warnings.count("C31_DEVICE_FACTS")).toBe(1);
  } finally {
    facts.dispose();
  }
});

it("ignores malformed native packets without losing the live probe or observer", async () => {
  vi.useFakeTimers();
  const onSystem = vi.fn();
  const facts = new SdkDeviceFacts({} as DomNode, onSystem, vi.fn());
  const pending = facts.probe({ video: [], audio: [] });
  const reply = bridge.fields.get("onReply") as (value: string) => void;
  const event = bridge.fields.get("onEvent") as (value: string) => void;
  await Promise.resolve();
  try {
    for (const packet of ["null", "[]", "123", "{"]) {
      expect(() => reply(packet)).not.toThrow();
      expect(() => event(packet)).not.toThrow();
    }
    expect(vi.getTimerCount()).toBe(1);
    reply(JSON.stringify({ id: 1, facts: { live: true } }));
    event(JSON.stringify({ type: "system", snapshot: { appState: "active" } }));
    expect(await pending).toEqual({ live: true });
    expect(onSystem).toHaveBeenCalledExactlyOnceWith({ appState: "active" });
    expect(warnings.count("C31_DEVICE_FACTS")).toBe(1);
  } finally {
    facts.dispose();
    await pending.catch(() => {});
  }
});

it("keeps a reentrant probe behind the first native write", async () => {
  const facts = new SdkDeviceFacts({} as DomNode, vi.fn(), vi.fn());
  const reply = bridge.fields.get("onReply") as (value: string) => void;
  let second: Promise<unknown> | undefined;
  bridge.onRequest = () => {
    bridge.onRequest = undefined;
    second = facts.probe({ audio: [] });
  };
  try {
    const first = facts.probe({ uiResolution: true });
    await Promise.resolve();
    expect(bridge.requests).toEqual([{ uiResolution: true, id: 1 }]);
    reply(JSON.stringify({ id: 1, facts: "first" }));
    await expect(first).resolves.toBe("first");
    await vi.waitFor(() => expect(bridge.requests[1]).toEqual({ audio: [], id: 2 }));
    reply(JSON.stringify({ id: 2, facts: "second" }));
    await expect(second).resolves.toBe("second");
  } finally {
    facts.dispose();
  }
});

it("issues the startup probe before the mount transaction closes", async () => {
  const facts = new SdkDeviceFacts(
    {} as DomNode,
    () => {},
    () => {},
  );
  const pending = facts.probe({ video: [], audio: [], uiResolution: true });
  void pending.catch(() => {});
  try {
    expect(bridge.requests).toEqual([{ video: [], audio: [], uiResolution: true, id: 1 }]);
  } finally {
    facts.dispose();
  }
  await expect(pending).rejects.toThrow("retired");
});
