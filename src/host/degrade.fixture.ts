import { afterEach, beforeEach, vi } from "vitest";
import { resetDegradedForTests } from "./degrade";

/**
 * Turns on development mode for the tests in the calling file and records
 * what each test warned. `count(code)` is how many warnings named that code.
 */
export function developmentWarnings() {
  const warn = vi.fn();
  beforeEach(() => {
    vi.stubGlobal("__DEV__", true);
    resetDegradedForTests();
    warn.mockReset();
    vi.spyOn(console, "warn").mockImplementation(warn);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  return {
    warn,
    /** How many warnings were given for this code. */
    count: (code: string) => warn.mock.calls.filter((call) => call[0] === code).length,
    /** Each warning as `code message`. */
    all: () => warn.mock.calls.map((call) => `${String(call[0])} ${String(call[1])}`),
  };
}
