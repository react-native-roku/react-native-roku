import { afterEach, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import type { DomNode } from "@roku-sdk/interfaces";
const boundary = vi.hoisted(() => ({
  fields: new Map<string, unknown>(),
  faults: new Map<string, Error>(),
  calls: [] as { field: string; value: unknown; applied: boolean }[],
  onSet: undefined as (() => void) | undefined,
}));
vi.mock("@roku-sdk/common/transaction", () => ({ transactionManager: { startTransaction() {} } }));
vi.mock("@roku-sdk/solid", () => ({
  tmTransaction: {
    setProperty(_node: unknown, field: string, value: unknown, _previous?: unknown) {
      const call = { field, value, applied: false };
      boundary.calls.push(call);
      const onSet = boundary.onSet;
      boundary.onSet = undefined;
      onSet?.();
      const failure = boundary.faults.get(field);
      if (failure) {
        boundary.faults.delete(field);
        throw failure;
      }
      boundary.fields.set(field, value);
      call.applied = true;
    },
  },
}));
import { SdkTextRasterTransport } from "./SdkTextRasterTransport";
afterEach(() => {
  boundary.fields.clear();
  boundary.faults.clear();
  boundary.calls.length = 0;
  boundary.onSet = undefined;
  vi.useRealTimers();
});
const fixture = () =>
  new SdkTextRasterTransport({} as DomNode, { Body: "pkg:/body.ttf" }, "fixture");
const submittedDisposals = () =>
  boundary.calls.filter(
    (call) =>
      call.applied && call.field === "request" && JSON.parse(String(call.value)).type === "dispose",
  );

it("retires admission and still detaches its observer when dispose-request submission fails", async () => {
  const port = fixture(),
    failure = Error("Dispose request submission failed");
  boundary.faults.set("request", failure);
  expect(() => port.dispose()).toThrow(failure);
  expect(boundary.fields.get("onReply")).toBeNull();
  await expect(port.delete("tmp:/retired.png")).rejects.toThrow(/retired/);
  port.dispose();
  port.dispose();
  expect(submittedDisposals()).toHaveLength(1);
});

it("retries a failed observer detach without replaying an accepted disposal request", () => {
  const port = fixture(),
    failure = Error("Observer detach failed");
  boundary.faults.set("onReply", failure);
  expect(() => port.dispose()).toThrow(failure);
  port.dispose();
  port.dispose();
  expect(submittedDisposals()).toHaveLength(1);
  expect(boundary.fields.get("onReply")).toBeNull();
});

it("preserves the first disposal failure and retries both failed mechanics", () => {
  const port = fixture(),
    first = Error("First request failure"),
    second = Error("Later detach failure");
  boundary.faults.set("request", first);
  boundary.faults.set("onReply", second);
  expect(() => port.dispose()).toThrow(first);
  port.dispose();
  expect(submittedDisposals()).toHaveLength(1);
  expect(boundary.fields.get("onReply")).toBeNull();
});

it("cancels current and queued operations before a cleanup failure without reviving late replies", async () => {
  vi.useFakeTimers();
  const port = fixture(),
    listener = boundary.fields.get("onReply") as (value: string) => void;
  const first = port.delete("tmp:/one.png"),
    second = port.delete("tmp:/two.png");
  await Promise.resolve();
  const old = JSON.parse(String(boundary.fields.get("request")));
  boundary.faults.set("request", Error("Cleanup request failed"));
  expect(() => port.dispose()).toThrow("Cleanup request failed");
  await expect(first).rejects.toThrow(/retired/);
  await expect(second).rejects.toThrow(/retired/);
  listener(JSON.stringify({ id: old.id, version: 3, uri: "tmp:/late.png" }));
  port.dispose();
  expect(vi.getTimerCount()).toBe(0);
  expect(
    boundary.calls.filter(
      (call) =>
        call.applied &&
        call.field === "request" &&
        JSON.parse(String(call.value)).type === "delete",
    ),
  ).toHaveLength(1);
});

it("does not duplicate accepted cleanup during reentrant disposal", () => {
  const port = fixture();
  boundary.onSet = () => port.dispose();
  port.dispose();
  port.dispose();
  expect(submittedDisposals()).toHaveLength(1);
  expect(boundary.fields.get("onReply")).toBeNull();
});

it("releases a failed request's timer while its queued successor owns a different reply", async () => {
  vi.useFakeTimers();
  const port = fixture(),
    failure = Error("Request submission failed");
  boundary.faults.set("request", failure);
  const first = port.delete("tmp:/failed.png"),
    second = port.delete("tmp:/successor.png");
  await expect(first).rejects.toBe(failure);
  for (let step = 0; step < 4; step++) await Promise.resolve();
  const current = JSON.parse(String(boundary.fields.get("request"))),
    reply = boundary.fields.get("onReply") as (value: string) => void;
  expect(current.type).toBe("delete");
  reply(JSON.stringify({ id: current.id - 1, version: 3 }));
  reply(JSON.stringify({ id: current.id, version: 3 }));
  await second;
  expect(vi.getTimerCount()).toBe(0);
  port.dispose();
});

it("clears failed predecessor and active successor timers when disposing the request queue", async () => {
  vi.useFakeTimers();
  const port = fixture(),
    failure = Error("Request submission failed");
  boundary.faults.set("request", failure);
  const first = port.delete("tmp:/failed.png"),
    second = port.delete("tmp:/pending.png");
  await expect(first).rejects.toBe(failure);
  for (let step = 0; step < 4; step++) await Promise.resolve();
  port.dispose();
  await expect(second).rejects.toThrow(/retired/);
  expect(vi.getTimerCount()).toBe(0);
});

it("keeps raster requests on the physical font map captured by their transport", async () => {
  const fonts = { Body: "pkg:/original.ttf" },
    port = new SdkTextRasterTransport({} as DomNode, fonts, "fixture");
  fonts.Body = "pkg:/replacement.ttf";
  const pending = port.mask({
    fontFamily: "Body",
    width: 1,
    height: 1,
    fontSize: 44,
    layoutSize: 22,
    layoutLineHeight: 29,
    commands: [{ text: "a", x: 0, y: 0 }],
    inset: 0,
    scale: 2,
    color: "white",
    shadowColor: "transparent",
    shadowX: 0,
    shadowY: 0,
    shadowRadius: 0,
  });
  try {
    await Promise.resolve();
    expect(JSON.parse(String(boundary.fields.get("request")))).toMatchObject({
      font: "pkg:/original.ttf",
      size: 44,
      layoutSize: 22,
      layoutLineHeight: 29,
    });
  } finally {
    port.dispose();
    await expect(pending).rejects.toThrow(/retired/);
  }
});

const maskSpec = (width: number, height: number) => ({
  fontFamily: "Body",
  width,
  height,
  fontSize: 20,
  layoutSize: 20,
  layoutLineHeight: 20,
  commands: [{ text: "a", x: 0, y: 0 }],
  inset: 0,
  scale: 1,
  color: "white",
  shadowColor: "transparent",
  shadowX: 0,
  shadowY: 0,
  shadowRadius: 0,
});
const base64 = (bytes: number[]) => Buffer.from(bytes).toString("base64");
/** Waits for the queued request to reach the native field and returns it. */
async function submitted() {
  for (let step = 0; step < 4; step++) await Promise.resolve();
  return JSON.parse(String(boundary.fields.get("request")));
}
const answer = (reply: Record<string, unknown>) =>
  (boundary.fields.get("onReply") as (value: string) => void)(JSON.stringify(reply));

it("submits an idle request inline and serializes reentrant work behind its reply", async () => {
  const port = fixture();
  let second: Promise<void> | undefined;
  boundary.onSet = () => {
    second = port.delete("tmp:/second.png");
  };
  const first = port.delete("tmp:/first.png");
  expect(second).toBeDefined();
  expect(boundary.calls.filter((call) => call.field === "request")).toHaveLength(1);
  answer({ id: 1, version: 3 });
  await first;
  expect((await submitted()).id).toBe(2);
  answer({ id: 2, version: 3 });
  await second;
  port.dispose();
});

it("accepts a distinct packaged icon filename on the native bitmap transport", async () => {
  const port = fixture();
  try {
    const pending = port.draw([maskSpec(24, 24)], "icon-1.png");
    const packet = await submitted();
    expect(packet).toMatchObject({ type: "draw", name: "icon-1.png", width: 24, height: 24 });
    const uri = "tmp:/react-native-roku-text-fixture/icon-1.png";
    answer({ id: packet.id, version: 3, uri });
    await expect(pending).resolves.toBe(uri);
    await expect(port.draw([maskSpec(24, 24)], "../icon-1.png")).rejects.toThrow(
      "Invalid temporary raster name",
    );
  } finally {
    port.dispose();
  }
});

it("sends the protocol version with every request and keeps id as the last key", async () => {
  const port = fixture();
  const pending = port.delete("tmp:/react-native-roku-text-fixture/text-1.png");
  await submitted();
  // Native code reads the id from the end of the raw text when a request does not parse.
  expect(String(boundary.fields.get("request"))).toMatch(/,"version":3,"id":\d+\}$/);
  port.dispose();
  await expect(pending).rejects.toThrow(/retired/);
});

it("rejects a native error reply at once and runs the next request", async () => {
  vi.useFakeTimers();
  const port = fixture();
  const failed = port.mask(maskSpec(1, 1)),
    next = port.delete("tmp:/react-native-roku-text-fixture/text-1.png");
  answer({ id: (await submitted()).id, version: 3, error: "Invalid native text command" });
  await expect(failed).rejects.toThrow("[Roku C04_NATIVE_RASTER] Invalid native text command");
  const second = await submitted();
  expect(second.type).toBe("delete");
  answer({ id: second.id, version: 3 });
  await next;
  // Neither request waited for its 20 second timeout.
  expect(vi.getTimerCount()).toBe(0);
  port.dispose();
});

it("settles the actual native reply when deadline cleanup is refused", async () => {
  vi.useFakeTimers();
  const port = fixture();
  const completed = port.mask(maskSpec(1, 1));
  const clear = vi.spyOn(globalThis, "clearTimeout").mockImplementationOnce(() => {
    throw Error("Cannot clear native timer");
  });
  try {
    const first = await submitted();
    expect(() =>
      answer({ id: first.id, version: 3, format: "alpha8", pixels: base64([255]) }),
    ).not.toThrow();
    expect([...(await completed)]).toEqual([255]);
    await vi.advanceTimersByTimeAsync(1);
    const next = port.delete("tmp:/next.png");
    const second = await submitted();
    expect(second.id).not.toBe(first.id);
    await vi.advanceTimersByTimeAsync(19_999);
    answer({ id: second.id, version: 3 });
    await next;
    expect(warnings.count("C04_RASTER_TIMER_CLEANUP")).toBe(1);
  } finally {
    clear.mockRestore();
    port.dispose();
  }
});

it("preserves a refused submission when its deadline also cannot be cleared", async () => {
  vi.useFakeTimers();
  const port = fixture();
  const submission = Error("Native request field refused");
  boundary.faults.set("request", submission);
  const clear = vi.spyOn(globalThis, "clearTimeout").mockImplementationOnce(() => {
    throw Error("Cannot clear native timer");
  });
  try {
    await expect(port.delete("tmp:/failed.png")).rejects.toBe(submission);
    const next = port.delete("tmp:/next.png");
    answer({ id: (await submitted()).id, version: 3 });
    await next;
    await vi.advanceTimersByTimeAsync(20_000);
  } finally {
    clear.mockRestore();
    port.dispose();
  }
});

it("rejects replies from native components built for another protocol version", async () => {
  const port = fixture();
  for (const version of [undefined, 2, 4]) {
    const pending = port.mask(maskSpec(1, 1));
    answer({ id: (await submitted()).id, version, format: "alpha8", pixels: base64([255]) });
    await expect(pending).rejects.toThrow("C04_RASTER_PROTOCOL");
  }
  port.dispose();
});

it("accepts one-byte alpha masks and the four-byte RGBA fallback", async () => {
  const port = fixture();
  const alpha = port.mask(maskSpec(3, 1));
  answer({
    id: (await submitted()).id,
    version: 3,
    format: "alpha8",
    pixels: base64([0, 128, 255]),
  });
  expect([...(await alpha)]).toEqual([0, 128, 255]);
  const rgba = port.mask(maskSpec(2, 1));
  answer({
    id: (await submitted()).id,
    version: 3,
    format: "rgba8",
    pixels: base64([255, 255, 255, 7, 255, 255, 255, 200]),
  });
  expect([...(await rgba)]).toEqual([7, 200]);
  port.dispose();
});

it("rejects masks with an unknown format or the wrong length", async () => {
  const port = fixture();
  for (const [format, bytes] of [
    ["alpha8", [1, 2]],
    ["rgba8", [1, 2, 3]],
    ["gray16", [1, 2, 3]],
    [undefined, [1, 2, 3]],
  ] as const) {
    const pending = port.mask(maskSpec(3, 1));
    answer({ id: (await submitted()).id, version: 3, format, pixels: base64([...bytes]) });
    await expect(pending).rejects.toThrow("C04_RASTER_PIXELS");
  }
  port.dispose();
});

it("asks the native side to draw unshadowed runs and accepts only its own temporary file", async () => {
  const port = fixture();
  const first = { ...maskSpec(4, 2), color: "0xFF000080" };
  const second = { ...maskSpec(4, 2), color: "0x00FF00FF", commands: [{ text: "b", x: 2, y: 0 }] };
  const pending = port.draw([first, second], "text-7.png");
  const request = await submitted();
  expect(request).toMatchObject({
    type: "draw",
    width: 4,
    height: 2,
    name: "text-7.png",
    runs: [
      // 0xFF000080 as a signed 32-bit integer, the form BrightScript draws with.
      { commands: [{ text: "a", x: 0, y: 0 }], color: 0xff000080 | 0, size: 20 },
      { commands: [{ text: "b", x: 2, y: 0 }], color: 0x00ff00ff },
    ],
  });
  answer({ id: request.id, version: 3, uri: "tmp:/react-native-roku-text-fixture/text-7.png" });
  await expect(pending).resolves.toBe("tmp:/react-native-roku-text-fixture/text-7.png");
  const foreign = port.draw([first], "text-8.png");
  answer({ id: (await submitted()).id, version: 3, uri: "pkg:/images/text-8.png" });
  await expect(foreign).rejects.toThrow("C04_RASTER_PATH");
  await expect(port.draw([first], "../escape.png")).rejects.toThrow("C04_RASTER_PATH");
  // A visible shadow travels with its run; a transparent one is left out.
  const shadowed = port.draw(
    [{ ...first, shadowColor: "0x000000B3", shadowX: 0, shadowY: 4, shadowRadius: 16 }, second],
    "text-10.png",
  );
  const withShadow = await submitted();
  expect(withShadow.runs[0].shadow).toEqual({ color: 0x000000b3, x: 0, y: 4, radius: 16 });
  expect(withShadow.runs[1]).not.toHaveProperty("shadow");
  answer({ id: withShadow.id, version: 3, uri: "tmp:/react-native-roku-text-fixture/text-10.png" });
  await shadowed;
  await expect(port.draw([], "text-9.png")).rejects.toThrow("C04_INLINE_RUNS");
  await expect(port.draw([first, maskSpec(5, 2)], "text-9.png")).rejects.toThrow(
    "C04_RASTER_PIXELS",
  );
  port.dispose();
});

const warnings = developmentWarnings();

it("ignores malformed task replies while waiting for its current operation", async () => {
  vi.useFakeTimers();
  const port = fixture();
  const pending = port.delete("tmp:/current.png");
  const reply = boundary.fields.get("onReply") as (value: string) => void;
  await Promise.resolve();
  try {
    for (const packet of ["null", "[]", "123", "{"]) expect(() => reply(packet)).not.toThrow();
    expect(vi.getTimerCount()).toBe(1);
    reply(JSON.stringify({ id: 1, version: 3 }));
    await expect(pending).resolves.toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
    expect(warnings.count("C04_RASTER_PROTOCOL")).toBe(1);
  } finally {
    port.dispose();
    await pending.catch(() => {});
  }
});
