import { createElement, useState } from "react";
import { expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createDirectReconciler } from "./reconciler";
import { DirectScene } from "./scene";

it("reports a failed deferred render and runs subsequent callbacks without escaping the microtask", async () => {
  const error = new Error("deferred render failure");
  const onError = vi.fn();
  const after = vi.fn();
  const scene = new DirectScene(new RecordingSceneGraph(), {
    viewport: { width: 200, height: 200 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 80 }) },
    onError,
  });
  const root = createDirectReconciler(scene);
  let update!: (value: boolean) => void;
  function Screen() {
    const [fail, setFail] = useState(false);
    update = setFail;
    if (fail) throw error;
    return createElement("group");
  }
  root.render(createElement(Screen));
  await root.whenCommitted();
  const waiting: Array<() => void> = [];
  const queue = vi.spyOn(globalThis, "queueMicrotask").mockImplementation((callback) => {
    waiting.push(callback);
  });
  try {
    root.runDeferred(() => update(true), after);
    expect(waiting.length).toBeGreaterThan(0);
  } finally {
    queue.mockRestore();
  }
  try {
    for (const callback of waiting) expect(callback).not.toThrow();
    expect(onError).toHaveBeenCalledExactlyOnceWith(error, "uncaught");
    expect(after).toHaveBeenCalledOnce();
    await expect(root.whenCommitted()).rejects.toBe(error);
  } finally {
    root.unmount();
  }
});
