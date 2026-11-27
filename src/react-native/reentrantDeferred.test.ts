import { createElement as h, createRef, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Pressable, Text, View } from "./primitives";
import type { NativeViewHandle } from "./nativeViewHandle";

const realImmediate = setImmediate;
const realTick = () => new Promise<void>((r) => realImmediate(() => r()));
afterEach(() => vi.useRealTimers());
const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (v: string) => v.length * 7 }),
};

async function run(callIneligibleFocus: boolean, focusLast = false) {
  vi.useFakeTimers();
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const log: string[] = [];
  const errors: Error[] = [];
  const root = createNativeRoot(scene, {
    viewport: { width: 400, height: 300 },
    input,
    text,
    onError: (e) => errors.push(e),
  });
  const blocked = createRef<NativeViewHandle>();
  let late: (v: number) => void = () => undefined;
  function Screen() {
    const [a, setA] = useState(0);
    const [b, setB] = useState(0);
    const [c, setC] = useState(0);
    late = setC;
    log.push(`render a=${a} b=${b} c=${c}`);
    return h(
      View,
      { style: { width: 400, height: 300 } },
      h(Text, { nativeID: "t" }, `a${a} b${b} c${c}`),
      h(Pressable, {
        ref: blocked,
        nativeID: "blocked",
        focusable: false,
        style: { position: "absolute", left: 200, top: 100, width: 80, height: 80 },
      }),
      ...[0, 1].map((i) =>
        h(Pressable, {
          key: i,
          nativeID: `card-${i}`,
          style: { position: "absolute", left: 100 * i, top: 100, width: 80, height: 80 },
          onFocus: () => {
            if (i !== 1) return;
            setA(1);
            if (focusLast) setB(1);
            if (callIneligibleFocus) blocked.current!.focus();
            if (!focusLast) setB(1);
          },
        }),
      ),
    );
  }
  root.render(h(Screen));
  await root.whenCommitted();
  input.observeFocus("card-0", true);
  await root.whenCommitted();
  log.length = 0;
  input.observeFocus("card-1", true);
  await vi.advanceTimersByTimeAsync(50);
  const afterObservation = [...log];
  // A default-priority update from a timer, as a network response or a clock would make.
  setTimeout(() => late(1), 10);
  await vi.advanceTimersByTimeAsync(500);
  for (let i = 0; i < 3; i++) {
    await realTick();
    await vi.advanceTimersByTimeAsync(5);
  }
  const afterTimer = [...log];
  const title = [...scene.nodes.values()].find((n) => n.fields.id === "t")!.fields.text;
  // Later input does not recover it either: a second timer update, 5 s later.
  setTimeout(() => late(2), 5000);
  await vi.advanceTimersByTimeAsync(5000);
  for (let i = 0; i < 3; i++) {
    await realTick();
    await vi.advanceTimersByTimeAsync(5);
  }
  const finalTitle = [...scene.nodes.values()].find((n) => n.fields.id === "t")!.fields.text;
  console.log(callIneligibleFocus, finalTitle, JSON.stringify(log.slice(-2)));
  console.log(callIneligibleFocus, JSON.stringify({ afterObservation, afterTimer, title }));
  root.unmount();
  input.dispose();
  return { afterObservation, afterTimer, title, errors };
}

it("control: updates after the handler render and a later timer update renders", async () => {
  const r = await run(false);
  expect(r.title).toBe("a1 b1 c1");
});
it("a handler that asks for focus on an ineligible view does not stall or lose later updates", async () => {
  const r = await run(true);
  expect(r.errors).toEqual([]);
  expect(r.afterObservation.at(-1)).toBe("render a=1 b=1 c=0");
  expect(r.title).toBe("a1 b1 c1");
});

it("scope: the same call after the handler's last update does not stall", async () => {
  const r = await run(true, true);
  expect(r.title).toBe("a1 b1 c1");
});
