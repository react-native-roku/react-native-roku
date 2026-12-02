import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { createPortableFetch, PortableAbortController } from "./webRuntime";

const warnings = developmentWarnings();

it("still cancels a pending fetch when abort callbacks throw or reject", async () => {
  const controller = new PortableAbortController();
  const reason = new Error("closed");
  const failure = new Error("observer failed");
  controller.signal.onabort = () => {
    throw failure;
  };
  controller.signal.addEventListener("abort", async () => {
    throw failure;
  });
  const cancelled = vi.fn();
  controller.signal.addEventListener("abort", cancelled);
  const fetch = createPortableFetch(() => new Promise(() => {}));
  const result = fetch("https://fixture.invalid/read", {
    signal: controller.signal as unknown as AbortSignal,
  });
  controller.abort(reason);
  controller.abort();
  await expect(result).rejects.toBe(reason);
  expect(cancelled).toHaveBeenCalledOnce();
  expect(warnings.count("RNR_ABORT_LISTENER")).toBe(1);
});

it("uses the default listener options when null is supplied", () => {
  const native = new AbortController();
  const portable = new PortableAbortController();
  const expected = vi.fn();
  const observed = vi.fn();
  native.signal.addEventListener("abort", expected, null as never);
  portable.signal.addEventListener("abort", observed, null as never);
  native.abort();
  portable.abort();
  expect(expected).toHaveBeenCalledOnce();
  expect(observed).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ type: "abort", target: portable.signal }),
  );
});

it("retires an abort listener with its owner signal and releases surviving owner subscriptions", () => {
  const source = new PortableAbortController();
  const cancelled = new PortableAbortController();
  const active = new AbortController();
  const release = vi.spyOn(active.signal, "removeEventListener");
  const calls: string[] = [];
  const cancelledOwner = cancelled.signal as unknown as AbortSignal;
  source.signal.addEventListener("abort", () => calls.push("cancelled"), {
    signal: cancelledOwner,
  });
  cancelled.abort();
  source.signal.addEventListener("abort", () => calls.push("already cancelled"), {
    signal: cancelledOwner,
  });
  source.signal.addEventListener("abort", () => calls.push("self-owned"), {
    signal: source.signal as unknown as AbortSignal,
  });
  source.signal.addEventListener("abort", () => calls.push("live"), {
    signal: active.signal,
  });
  source.abort();
  expect(calls).toEqual(["live"]);
  expect(release).toHaveBeenCalledExactlyOnceWith("abort", expect.any(Function));
  active.abort();
  expect(calls).toEqual(["live"]);
});

it.each(["throws", "rejects"] as const)(
  "keeps a replacement abort registration when the old owner remover %s",
  async (mode) => {
    const source = new PortableAbortController();
    const retiredOwner = new PortableAbortController();
    vi.spyOn(retiredOwner.signal, "removeEventListener").mockImplementation(() => {
      const failure = Error("owner observer removal failed");
      if (mode === "throws") throw failure;
      return Promise.reject(failure);
    });
    const listener = vi.fn();
    source.signal.addEventListener("abort", listener, {
      signal: retiredOwner.signal as unknown as AbortSignal,
    });
    source.signal.removeEventListener("abort", listener);
    source.signal.addEventListener("abort", listener);
    retiredOwner.abort("old owner");
    source.abort("current source");
    await Promise.resolve();
    expect(listener).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ type: "abort", target: source.signal }),
    );
    expect(source.signal.reason).toBe("current source");
    expect(warnings.count("RNR_ABORT_LISTENER")).toBe(1);
  },
);
