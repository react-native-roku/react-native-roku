import { afterEach, expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { SdkRequestNode } from "./SdkRequestNode";

afterEach(() => vi.useRealTimers());

it("stops a timed-out fake store Task before submitting the next operation on a fresh Task", async () => {
  vi.useFakeTimers();
  const scene = new RecordingSceneGraph();
  const store = new SdkRequestNode(scene, "RNRTestChannelStore", true);
  const first = store.request({ op: "catalog" });
  const timedOut = expect(first).rejects.toThrow("timed out");
  const restore = store.request({ op: "restore" });
  await vi.advanceTimersByTimeAsync(0);
  expect(scene.root.children).toHaveLength(1);
  const catalogTask = scene.root.children[0];
  expect(catalogTask.fields.request).toBe('{"op":"catalog"}');
  expect(catalogTask.fields.control).toBe("RUN");
  await vi.advanceTimersByTimeAsync(30000);
  await timedOut;
  expect(catalogTask.fields.control).toBe("STOP");
  expect(catalogTask.parent).toBeNull();
  expect(scene.root.children).toHaveLength(1);
  const restoreTask = scene.root.children[0];
  expect(restoreTask).not.toBe(catalogTask);
  expect(restoreTask.fields.request).toBe('{"op":"restore"}');
  expect(restoreTask.fields.control).toBe("RUN");
  expect(scene.listenerCount).toBe(1);
  scene.emit(restoreTask, "reply", JSON.stringify({ ok: true, value: ["receipt"] }));
  await expect(restore).resolves.toEqual(["receipt"]);
  expect(restoreTask.fields.control).toBe("STOP");
  expect(scene.root.children).toHaveLength(0);
  expect(scene.listenerCount).toBe(0);
  store.dispose();
});

it("interrupts an active purchase and retires the queued request when the channel closes", async () => {
  const scene = new RecordingSceneGraph();
  const store = new SdkRequestNode(scene, "RNRTestChannelStore", true);
  const purchase = store.request({ op: "purchase", sku: "test" });
  const queued = store.request({ op: "catalog" });
  await Promise.resolve();
  const task = scene.root.children[0];
  expect(task.fields.control).toBe("RUN");
  const results = Promise.allSettled([purchase, queued]);
  store.dispose();
  expect((await results).map((item) => item.status === "rejected" && item.reason.message)).toEqual([
    "RNRTestChannelStore operation interrupted",
    "RNRTestChannelStore service has retired",
  ]);
  expect(task.fields.control).toBe("STOP");
  expect(scene.operations.filter((op) => op.operation === "create")).toHaveLength(1);
  expect(scene.root.children).toHaveLength(0);
  expect(scene.listenerCount).toBe(0);
});
