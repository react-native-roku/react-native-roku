import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ProfilePicker } from "../../examples/tv-reference/src/ProfilePicker";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { NativeInput } from "../react-native/NativeInput";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import {
  beginLaunch,
  holdLaunchComplete,
  launchCommitted,
  launchHoldWarningMs,
  releaseLaunchComplete,
} from "./launchComplete";
import { launchDialogRef } from "./AppRegistry";

const beginLaunchDialog = () => launchDialogRef()?.({});
function commitBarrier() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("signals at the first commit when nothing holds the launch", () => {
  beginLaunch();
  const signal = vi.fn();
  launchCommitted(signal);
  expect(signal).toHaveBeenCalledOnce();
  releaseLaunchComplete();
  expect(signal).toHaveBeenCalledOnce();
  expect(holdLaunchComplete()).toBe(false);
});

it("waits for the release when held before the commit, and signals once", () => {
  beginLaunch();
  const signal = vi.fn();
  expect(holdLaunchComplete()).toBe(true);
  expect(holdLaunchComplete()).toBe(true);
  launchCommitted(signal);
  expect(signal).not.toHaveBeenCalled();
  releaseLaunchComplete();
  releaseLaunchComplete();
  expect(signal).toHaveBeenCalledOnce();
});

it("signals at the commit when released before it", () => {
  beginLaunch();
  const signal = vi.fn();
  holdLaunchComplete();
  releaseLaunchComplete();
  expect(signal).not.toHaveBeenCalled();
  launchCommitted(signal);
  expect(signal).toHaveBeenCalledOnce();
});

it("warns when a held launch is never released, and a new launch starts clear", () => {
  vi.useFakeTimers();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  beginLaunch();
  const signal = vi.fn();
  holdLaunchComplete();
  launchCommitted(signal);
  vi.advanceTimersByTime(launchHoldWarningMs);
  expect(signal).not.toHaveBeenCalled();
  expect(warn.mock.calls[0]?.[0]).toMatch(/SplashScreen\.hideAsync\(\)/);
  beginLaunch();
  const next = vi.fn();
  launchCommitted(next);
  expect(next).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(launchHoldWarningMs);
  expect(warn).toHaveBeenCalledOnce();
});

it("shares the hold between the host's copy of this module and the app's", async () => {
  // The SDK host and the app are bundled separately, each with its own copy.
  const copy = "./launchComplete?app-copy";
  const app = (await import(/* @vite-ignore */ copy)) as typeof import("./launchComplete");
  expect(app.holdLaunchComplete).not.toBe(holdLaunchComplete);
  beginLaunch();
  const signal = vi.fn();
  expect(app.holdLaunchComplete()).toBe(true);
  launchCommitted(signal);
  expect(signal).not.toHaveBeenCalled();
  app.releaseLaunchComplete();
  expect(signal).toHaveBeenCalledOnce();
});

it("pairs successive dialogs and preserves an independent splash hold", async () => {
  beginLaunch();
  holdLaunchComplete();
  const sign = vi.fn();
  const dismissProfile = beginLaunchDialog();
  launchCommitted(() => sign("AppLaunchComplete"), {
    signal: sign,
    whenCommitted: () => Promise.resolve(),
    onError: (error) => {
      throw error;
    },
  });
  expect(sign.mock.calls).toEqual([["AppDialogInitiate"]]);
  dismissProfile?.();
  const dismissAgreement = beginLaunchDialog();
  await vi.waitFor(() =>
    expect(sign.mock.calls).toEqual([
      ["AppDialogInitiate"],
      ["AppDialogComplete"],
      ["AppDialogInitiate"],
    ]),
  );
  dismissAgreement?.();
  await vi.waitFor(() => expect(sign.mock.lastCall).toEqual(["AppDialogComplete"]));
  expect(sign).toHaveBeenCalledTimes(4);
  releaseLaunchComplete();
  expect(sign.mock.lastCall).toEqual(["AppLaunchComplete"]);
});

it("clears the splash warning while an interactive startup dialog is still visible", () => {
  vi.useFakeTimers();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const retire = beginLaunch();
  const signal = vi.fn();
  holdLaunchComplete();
  beginLaunchDialog();
  launchCommitted(() => signal("AppLaunchComplete"), {
    signal,
    whenCommitted: () => Promise.resolve(),
    onError: (error) => {
      throw error;
    },
  });
  releaseLaunchComplete();
  vi.advanceTimersByTime(launchHoldWarningMs);
  expect(signal.mock.calls).toEqual([["AppDialogInitiate"]]);
  expect(warn).not.toHaveBeenCalled();
  retire();
});

it("ignores old dialog cleanup and late native commits after a host closes", async () => {
  const retire = beginLaunch();
  const dismiss = beginLaunchDialog();
  const commit = commitBarrier();
  const whenCommitted = vi.fn(() => commit.promise);
  const previous = vi.fn();
  launchCommitted(() => previous("AppLaunchComplete"), {
    signal: previous,
    whenCommitted,
    onError: (error) => {
      throw error;
    },
  });
  dismiss?.();
  await vi.waitFor(() => expect(whenCommitted).toHaveBeenCalledOnce());
  retire();
  expect(beginLaunchDialog()).toBeUndefined();
  beginLaunch();
  const next = vi.fn();
  launchCommitted(next);
  dismiss?.();
  commit.resolve();
  await Promise.resolve();
  await Promise.resolve();
  expect(previous.mock.calls).toEqual([["AppDialogInitiate"]]);
  expect(next).toHaveBeenCalledOnce();
});

it("waits for the latest native commit when another dialog replaces a closing one", async () => {
  beginLaunch();
  const dismiss = beginLaunchDialog();
  const earlier = commitBarrier(),
    later = commitBarrier();
  const whenCommitted = vi.fn(() => later.promise).mockReturnValueOnce(earlier.promise);
  const signal = vi.fn();
  launchCommitted(() => signal("AppLaunchComplete"), {
    signal,
    whenCommitted,
    onError: (error) => {
      throw error;
    },
  });
  dismiss?.();
  await vi.waitFor(() => expect(whenCommitted).toHaveBeenCalledOnce());
  beginLaunchDialog();
  await vi.waitFor(() => expect(whenCommitted).toHaveBeenCalledTimes(2));
  earlier.resolve();
  await Promise.resolve();
  expect(signal.mock.calls).toEqual([["AppDialogInitiate"]]);
  later.resolve();
  await vi.waitFor(() =>
    expect(signal.mock.calls).toEqual([
      ["AppDialogInitiate"],
      ["AppDialogComplete"],
      ["AppDialogInitiate"],
    ]),
  );
});

it("TV Reference registers its picker ref on startup and releases it on unmount", async () => {
  const retire = beginLaunch();
  const root = createNativeRoot(new RecordingSceneGraph(), {
    viewport: { width: 1920, height: 1080 },
    input: new NativeInput(),
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 32, width: (value) => value.length * 16 }),
    },
  });
  const picker = createElement(ProfilePicker, { onPick() {} });
  const signal = vi.fn();
  try {
    root.render(picker);
    await root.whenCommitted();
    launchCommitted(() => signal("AppLaunchComplete"), {
      signal,
      whenCommitted: () => root.whenCommitted(),
      onError: (error) => {
        throw error;
      },
    });
    expect(signal.mock.calls).toEqual([["AppDialogInitiate"]]);
    root.render(null);
    await vi.waitFor(() =>
      expect(signal.mock.calls).toEqual([
        ["AppDialogInitiate"],
        ["AppDialogComplete"],
        ["AppLaunchComplete"],
      ]),
    );
    root.render(picker);
    await root.whenCommitted();
    expect(signal).toHaveBeenCalledTimes(3);
  } finally {
    retire();
    root.unmount();
  }
});
