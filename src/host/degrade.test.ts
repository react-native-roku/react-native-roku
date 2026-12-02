import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { degraded, resetDegradedForTests, warnOnce } from "./degrade";
import { developmentWarnings } from "./degrade.fixture";

describe("degraded", () => {
  const warnings = developmentWarnings();

  it("warns once for each kind, with the code and what was done", () => {
    degraded("C99_EXAMPLE", "drew it plain");
    degraded("C99_EXAMPLE", "drew it plain");
    expect(warnings.count("C99_EXAMPLE")).toBe(1);
    expect(warnings.warn.mock.calls[0][0]).toBe("C99_EXAMPLE");
    expect(warnings.all()[0]).toContain("drew it plain");
  });

  it("attempts a failed debug sink once and still returns to the caller", () => {
    warnings.warn.mockImplementation(() => {
      throw Error("console delivery refused");
    });
    expect(() => {
      warnOnce("sample", "C99_EXAMPLE", "drew it plain");
      warnOnce("sample", "C99_EXAMPLE", "drew it plain");
    }).not.toThrow();
    expect(warnings.count("C99_EXAMPLE")).toBe(1);
  });

  it("warns separately for kinds that share a code", () => {
    degraded("C99_EXAMPLE", "first", "C99_EXAMPLE:a");
    degraded("C99_EXAMPLE", "second", "C99_EXAMPLE:b");
    degraded("C99_EXAMPLE", "again", "C99_EXAMPLE:a");
    expect(warnings.count("C99_EXAMPLE")).toBe(2);
  });

  it("warnOnce is the same warning with its key first", () => {
    warnOnce("C99_EXAMPLE:key", "C99_EXAMPLE", "said it");
    warnOnce("C99_EXAMPLE:key", "C99_EXAMPLE", "said it");
    degraded("C99_EXAMPLE", "said it", "C99_EXAMPLE:key");
    expect(warnings.count("C99_EXAMPLE")).toBe(1);
  });

  it("warns again after a reset, which only tests use", () => {
    degraded("C99_EXAMPLE", "once");
    resetDegradedForTests();
    degraded("C99_EXAMPLE", "twice");
    expect(warnings.count("C99_EXAMPLE")).toBe(2);
  });
});

describe("degraded in production", () => {
  const warn = vi.fn();
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(warn);
    resetDegradedForTests();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    warn.mockReset();
  });

  it("is silent when __DEV__ is false or not defined", () => {
    vi.stubGlobal("__DEV__", false);
    degraded("C99_EXAMPLE", "quiet");
    vi.unstubAllGlobals();
    degraded("C99_EXAMPLE", "quiet");
    expect(warn).not.toHaveBeenCalled();
  });
});
