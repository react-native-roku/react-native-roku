import { afterEach, expect, it, vi } from "vitest";
import { installNativeAnimationFrames } from "./nativeTimers";

afterEach(() => vi.unstubAllGlobals());
it("delivers setImmediate arguments with a host timer that accepts only callback and delay", () => {
  const work: Array<() => void> = [];
  vi.stubGlobal("setTimeout", (callback: () => void, _delay: number) => work.push(callback));
  vi.stubGlobal("setImmediate", undefined);
  vi.stubGlobal("clearImmediate", undefined);
  const callback = vi.fn();
  installNativeAnimationFrames();
  setImmediate(callback, "scope", 12, false);
  expect(callback).not.toHaveBeenCalled();
  work[0]();
  expect(callback).toHaveBeenCalledExactlyOnceWith("scope", 12, false);
});
