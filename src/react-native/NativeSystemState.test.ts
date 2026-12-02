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
