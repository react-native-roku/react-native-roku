import { afterEach, expect, it, vi } from "vitest";
import { resetDevWarnings } from "../host/degrade";
import { DatadogProvider } from "./datadogProvider";

afterEach(() => {
  resetDevWarnings();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("keeps children visible and reports unavailable telemetry once without signaling initialization", async () => {
  vi.stubGlobal("__DEV__", true);
  const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
  const onInitialization = vi.fn();
  const configuration = { rumConfiguration: { trackInteractions: true } };

  for (const children of ["first screen", "next screen"]) {
    expect(DatadogProvider({ children, configuration, onInitialization })).toBe(children);
  }
  await DatadogProvider.initialize(configuration);

  expect(onInitialization).not.toHaveBeenCalled();
  expect(warning).toHaveBeenCalledExactlyOnceWith(
    "RNR_DATADOG_NATIVE_UNAVAILABLE",
    expect.stringContaining("renders its children without starting telemetry"),
  );
});
