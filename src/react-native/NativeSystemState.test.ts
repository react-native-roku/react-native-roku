import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { NativeSystemState } from "./NativeSystemState";

const warnings = developmentWarnings();

it("keeps native listeners and later changed fields live through callback failures", async () => {
  const system = new NativeSystemState();
  const received = vi.fn();
  const failure = new Error("system observer failed");
  system.subscribe((event) => {
    if (event.type === "appState") throw failure;
    if (event.type === "appearance") return Promise.reject(failure);
  });
  const release = system.subscribe(received);
  system.publish({ appState: "active", colorScheme: "dark", network: { connected: true } });
  system.publishMemoryWarning();
  await Promise.resolve();
  expect(received.mock.calls.map(([event]) => event)).toEqual([
    { type: "appState", value: "active" },
    { type: "appearance", value: "dark" },
    { type: "network", value: { connected: true } },
    { type: "memoryWarning", value: undefined },
  ]);
  expect(warnings.count("C01_SYSTEM_OBSERVER")).toBe(1);
  release();
  system.publish({ colorScheme: "light" });
  expect(received).toHaveBeenCalledTimes(4);
});

it("publishes real network transitions from a mutable device facts producer", () => {
  const facts = { connected: false, connectionType: "" };
  const system = new NativeSystemState({ network: facts });
  const before = system.getSnapshot().network;
  const delivered = vi.fn();
  system.subscribe(delivered);
  facts.connected = true;
  facts.connectionType = "WiFiConnection";
  system.publish({ network: facts });
  expect(before).toEqual({ connected: false, connectionType: "" });
  expect(delivered).toHaveBeenCalledExactlyOnceWith({
    type: "network",
    value: { connected: true, connectionType: "WiFiConnection" },
  });
  facts.connected = false;
  expect(system.getSnapshot().network?.connected).toBe(true);
  expect(Object.isFrozen(system.getSnapshot().network)).toBe(true);
});

it("compares only published network fields when a producer includes circular metadata", () => {
  const system = new NativeSystemState();
  const delivered = vi.fn();
  system.subscribe(delivered);
  type FactsWithMetadata = { connected: boolean; internet: boolean; trace?: FactsWithMetadata };
  const facts: FactsWithMetadata = { internet: true, connected: true };
  facts.trace = facts;
  system.publish({ appState: "active", network: facts });
  system.publish({ network: { connected: true, internet: true } });
  expect(delivered.mock.calls.map(([event]) => event)).toEqual([
    { type: "appState", value: "active" },
    { type: "network", value: { connected: true, internet: true } },
  ]);
  system.publish({ network: undefined });
  expect(delivered).toHaveBeenLastCalledWith({ type: "network", value: undefined });
});

it("delivers an accepted device snapshot before a reentrant system update", () => {
  const system = new NativeSystemState();
  const delivered = vi.fn();
  system.subscribe((event) => {
    if (event.type !== "appState") return;
    system.setColorScheme("light");
    system.publish({ network: { connected: false } });
  });
  system.subscribe(delivered);
  system.publish({ appState: "active", colorScheme: "dark", network: { connected: true } });
  expect(delivered.mock.calls.map(([event]) => event)).toEqual([
    { type: "appState", value: "active" },
    { type: "appearance", value: "dark" },
    { type: "network", value: { connected: true } },
    { type: "appearance", value: "light" },
    { type: "network", value: { connected: false } },
  ]);
  expect(system.getColorScheme()).toBe("light");
  expect(system.getSnapshot().network?.connected).toBe(false);
});

it("drains a finite chain of reentrant system events without growing the stack", () => {
  const system = new NativeSystemState();
  let count = 0;
  system.subscribe((event) => {
    if (event.type === "memoryWarning" && ++count < 4_096) system.publishMemoryWarning();
  });
  system.publishMemoryWarning();
  expect(count).toBe(4_096);
  expect(warnings.count("C01_SYSTEM_OBSERVER")).toBe(0);
});
