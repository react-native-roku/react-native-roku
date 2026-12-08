import { afterEach, expect, it, vi } from "vitest";
import { startupMark } from "./performanceTrace";

afterEach(() => {
  delete (globalThis as Record<string, unknown>).__rnrStartupTrace;
  vi.restoreAllMocks();
});

it("stays silent unless a traced application bundle published the setting", () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  startupMark("host-create");
  expect(log).not.toHaveBeenCalled();
  // The host is compiled without the build's defines and reads the bundle's setting.
  (globalThis as Record<string, unknown>).__rnrStartupTrace = true;
  startupMark("host-create");
  expect(log).toHaveBeenCalledWith(expect.stringMatching(/^RNR_T host-create \d+$/));
});
