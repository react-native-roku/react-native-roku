import { expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { SdkSystemLabelMetrics } from "./SdkSystemLabelMetrics";

it("batches distinct fallback lines, retains measurements by face and releases each native probe", async () => {
  const scene = new RecordingSceneGraph();
  const set = scene.set.bind(scene);
  const batches: { font: string; text: string }[][] = [];
  scene.set = (ref, field, value) => {
    set(ref, field, value);
    if (field !== "request") return;
    const { labels } = JSON.parse(String(value));
    batches.push(labels);
    queueMicrotask(() =>
      scene.emit(
        ref,
        "reply",
        JSON.stringify({
          ok: true,
          value: labels.map(({ text }: { text: string }) => ({
            width: text.length * 10,
            height: 30,
          })),
        }),
      ),
    );
  };
  const metrics = new SdkSystemLabelMetrics(scene, "RNRSystemLabelMetrics");
  const plain = { font: "font:SmallSystemFont", text: "Caption" };
  const bold = { ...plain, font: "font:SmallBoldSystemFont" };
  try {
    expect(await metrics.measure([plain, bold, plain])).toEqual(
      Array(3).fill({ width: 70, height: 30 }),
    );
    expect(batches).toEqual([[plain, bold]]);
    expect(await metrics.measure([bold])).toEqual([{ width: 70, height: 30 }]);
    const rows = Array.from({ length: 65 }, (_, i) => ({ ...plain, text: String(i) }));
    expect(await metrics.measure(rows)).toHaveLength(65);
    expect(batches.map((batch) => batch.length)).toEqual([2, 32, 32, 1]);
    expect(scene.nodes.size).toBe(1);
  } finally {
    metrics.dispose();
  }
  expect(scene.listenerCount).toBe(0);
});

it("continues without waiting for an unavailable measurement and tries again after the native timeout", async () => {
  vi.useFakeTimers();
  const scene = new RecordingSceneGraph();
  const metrics = new SdkSystemLabelMetrics(scene, "RNRSystemLabelMetrics");
  const label = { font: "font:SmallSystemFont", text: "Some text" };
  try {
    const timedOut = metrics.measure([label]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(await timedOut).toEqual([undefined]);
    expect(await metrics.measure([label])).toEqual([undefined]);
    await vi.advanceTimersByTimeAsync(5001);
    const retried = metrics.measure([label]);
    await vi.advanceTimersByTimeAsync(0);
    const probe = [...scene.nodes.values()].find((n) => n.type === "RNRSystemLabelMetrics")!;
    scene.emit(probe, "reply", JSON.stringify({ ok: true, value: [{ width: 96, height: 32 }] }));
    expect(await retried).toEqual([{ width: 96, height: 32 }]);
  } finally {
    metrics.dispose();
    vi.useRealTimers();
  }
});

it("keeps the first fallback paint off the estimated width when the native face is still warming", async () => {
  const scene = new RecordingSceneGraph();
  const set = scene.set.bind(scene);
  const calls = vi.fn();
  scene.set = (ref, field, value) => {
    set(ref, field, value);
    if (field !== "request") return;
    calls();
    const size =
      calls.mock.calls.length === 1 ? { width: 0, height: 0 } : { width: 60, height: 20 };
    queueMicrotask(() => scene.emit(ref, "reply", JSON.stringify({ ok: true, value: [size] })));
  };
  const metrics = new SdkSystemLabelMetrics(scene, "RNRSystemLabelMetrics");
  const duration = { font: "font:SmallestSystemFont", text: "2h 44m" };
  try {
    const [first, overlapping] = await Promise.all([
      metrics.measure([duration]),
      metrics.measure([duration]),
    ]);
    expect(first).toEqual([{ width: 60, height: 20 }]);
    expect(overlapping).toEqual(first);
    expect(calls).toHaveBeenCalledTimes(2);
    expect(await metrics.measure([duration])).toEqual(first);
    expect(calls).toHaveBeenCalledTimes(2);
  } finally {
    metrics.dispose();
  }
});
