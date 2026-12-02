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
