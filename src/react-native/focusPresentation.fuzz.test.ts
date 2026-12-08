import { createElement as h, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { RokuKeySession } from "../services/RokuKeySession";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Pressable, Text, View } from "./primitives";

// Seeded random key sequences, with the device confirming focus after random
// delays in random orders, must end in the same state as a clean render.
afterEach(() => vi.useRealTimers());
const normal = "0x1C2A38FF";
const highlight = "0x87CEFAFF";
function rng(seed: number) {
  return () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}

type Look = "color" | "scaleAndOpacity" | "colorAndScale";
const looks: Look[] = ["color", "scaleAndOpacity", "colorAndScale"];

async function mount(optIn: boolean, look: Look = "color") {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const font = scene.create("font");
  const text = {
    prepare() {},
    font: () => font,
    preparedFieldFont: () => font,
    readRetainedFontLineHeight: () => 20,
    fontAsset: () => "pkg:/fonts/test.ttf",
    metrics: () => ({ lineHeight: 20, width: (v: string) => v.length * 7 }),
  };
  const root = createNativeRoot(scene, { viewport: { width: 700, height: 300 }, input, text });
  const focusLog: number[] = [];
  function Shelf() {
    const [selected, select] = useState(0);
    return h(
      View,
      { style: { width: 700, height: 300 } },
      h(Text, { nativeID: "title", style: { width: 200, height: 32 } }, `Card ${selected + 1}`),
      ...[0, 1, 2, 3, 4, 5].map((index) =>
        h(Pressable, {
          key: index,
          nativeID: `card-${index}`,
          style: ({ focused }: { focused: boolean }) => ({
            position: "absolute",
            width: 100,
            height: 70,
            left: 110 * index,
            top: 150,
            backgroundColor: look === "scaleAndOpacity" ? normal : focused ? highlight : normal,
            ...(look === "color" ? {} : { transform: [{ scale: focused ? 1.08 : 1 }] }),
            ...(look === "scaleAndOpacity" ? { opacity: focused ? 1 : 0.7 } : {}),
          }),
          tvFocusPresentation: optIn
            ? look === "scaleAndOpacity"
              ? { label: { nativeID: "title", text: `Card ${index + 1}` } }
              : {
                  restingColor: normal,
                  focusedColor: highlight,
                  label: { nativeID: "title", text: `Card ${index + 1}` },
                }
            : undefined,
          onFocus: () => {
            focusLog.push(index);
            select(index);
          },
        }),
      ),
    );
  }
  const node = (id: string) => [...scene.nodes.values()].find((n) => n.fields.id === id)!;
  const observe = (i: number) => scene.emit(node(`card-${i}`), "focusedChild", `card-${i}`);
  root.render(h(Shelf));
  await root.whenCommitted();
  observe(0);
  await root.whenCommitted();
  focusLog.length = 0;
  scene.operations.length = 0;
  return { scene, input, root, node, observe, focusLog };
}

for (const look of looks)
  for (const optIn of [true, false])
    for (let seed = 1; seed <= (look === "color" ? 100 : 40); seed++)
      it(`consumes every accepted key and ends consistent (${look}, optIn ${optIn}, seed ${seed})`, async () => {
        vi.useFakeTimers();
        const f = await mount(optIn, look);
        const r = rng(seed * 7919 + (optIn ? 1 : 2));
        const keys = new RokuKeySession();
        let scanned = f.scene.operations.length;
        const scan = () => {
          for (; scanned < f.scene.operations.length; scanned++) {
            const op = f.scene.operations[scanned];
            if (op.field === "gainFocus" && op.value === true) {
              const id = String(f.scene.nodes.get(op.node)?.fields.id);
              const index = Number(id.slice(5));
              const mode = Math.floor(r() * 3);
              const delay = Math.floor(r() * 220);
              setTimeout(() => {
                const prev = f.input.focusedID;
                const blur = () => {
                  if (prev && prev !== `card-${index}`)
                    f.scene.emit(f.node(prev), "focusedChild", "");
                };
                if (mode === 0) f.observe(index);
                else if (mode === 1) {
                  blur();
                  f.observe(index);
                } else {
                  f.observe(index);
                  blur();
                }
              }, delay);
            }
          }
        };
        const sequence: string[] = [];
        try {
          const total = 1 + Math.floor(r() * 8);
          for (let i = 0; i < total; i++) {
            const key = r() < 0.65 ? "right" : "left";
            sequence.push(key);
            keys.handle(key, true, (event) => f.input.dispatch(event));
            keys.handle(key, false, (event) => f.input.dispatch(event));
            scan();
            const wait = Math.floor(r() * 150);
            for (let t = 0; t < wait; t += 5) {
              await vi.advanceTimersByTimeAsync(5);
              scan();
            }
          }
          for (let t = 0; t < 2000; t += 5) {
            await vi.advanceTimersByTimeAsync(5);
            scan();
          }
          await f.root.whenCommitted();
          let expected = 0;
          for (const k of sequence)
            expected = Math.max(0, Math.min(5, expected + (k === "right" ? 1 : -1)));
          expect(f.input.focusedID, `seq=${sequence} log=${f.focusLog}`).toBe(`card-${expected}`);
          expect(f.input.inputPending).toBe(false);
          // Native fields settle to the same as a clean render of the final state.
          const title = f.node("title").fields.text;
          expect(title).toBe(`Card ${expected + 1}`);
          for (let i = 0; i < 6; i++) {
            const card = f.node(`card-${i}`);
            const focused = i === expected;
            if (look !== "scaleAndOpacity")
              expect(card.children[0].fields.color, `card ${i}`).toBe(focused ? highlight : normal);
            if (look !== "color")
              expect(card.fields.scale, `card ${i} scale`).toEqual(focused ? [1.08, 1.08] : [1, 1]);
            if (look === "scaleAndOpacity")
              expect(card.fields.opacity, `card ${i} opacity`).toBe(focused ? 1 : 0.7);
          }
        } finally {
          f.root.unmount();
          f.input.dispose();
        }
      });

for (const optIn of [true, false])
  for (let seed = 1; seed <= 80; seed++)
    it(`leaves no timers or errors after unmount at a random moment (optIn ${optIn}, seed ${seed})`, async () => {
      vi.useFakeTimers();
      const f = await mount(optIn);
      const r = rng(seed * 104729 + (optIn ? 3 : 4));
      const keys = new RokuKeySession();
      let scanned = f.scene.operations.length;
      const errors: unknown[] = [];
      const scan = () => {
        for (; scanned < f.scene.operations.length; scanned++) {
          const op = f.scene.operations[scanned];
          if (op.field === "gainFocus" && op.value === true) {
            const index = Number(String(f.scene.nodes.get(op.node)?.fields.id).slice(5));
            setTimeout(
              () => {
                if (!f.scene.nodes.has(op.node)) return;
                try {
                  f.observe(index);
                } catch (e) {
                  errors.push(e);
                }
              },
              Math.floor(r() * 100),
            );
          }
        }
      };
      const total = 1 + Math.floor(r() * 5);
      for (let i = 0; i < total; i++) {
        const key = r() < 0.65 ? "right" : r() < 0.5 ? "left" : "OK";
        keys.handle(key as never, true, (event) => f.input.dispatch(event));
        keys.handle(key as never, false, (event) => f.input.dispatch(event));
        scan();
        const wait = Math.floor(r() * 60);
        for (let t = 0; t < wait; t += 3) {
          await vi.advanceTimersByTimeAsync(3);
          scan();
        }
      }
      try {
        f.root.unmount();
      } catch (e) {
        errors.push(e);
      }
      f.input.dispose();
      for (let t = 0; t < 3000; t += 10) await vi.advanceTimersByTimeAsync(10);
      expect(errors).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
    });
