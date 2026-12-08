import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { createElement, type ComponentType } from "react";
import { afterAll, expect, it } from "vitest";
import { writeLargeApp } from "../../benchmarks/consumers/largeApp.mjs";
import type { TextMetricProvider } from "../layout/textLayout";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";

// The 1,500-module app of the large device fixture, rendered on the host: open
// all 40 screens from the navigator (12 with React.lazy screens, each of which
// waits for React to reveal it), and leave no SceneGraph node, listener or
// input target behind. The generated
// source is written inside the repository so Vite compiles its JSX with the
// project's settings.
const root = resolve(import.meta.dirname, "../../.local/large-app-test", String(process.pid));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const text: TextMetricProvider = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
};
type Node = { fields: Record<string, unknown>; children: readonly Node[] };
const find = (id: string, node: Node): Node | undefined =>
  node.fields.id === id ? node : node.children.map((child) => find(id, child)).find(Boolean);
const visibleText = (node: Node, out: string[] = []) => {
  if (node.fields.visible === false) return out;
  if (typeof node.fields.text === "string") out.push(node.fields.text);
  for (const child of node.children) visibleText(child, out);
  return out;
};

for (const lazy of [false, true])
  it(`opens the screens of a 1,500-module app${lazy ? " loaded with React.lazy" : ""}`, async () => {
    const directory = join(root, lazy ? "lazy" : "eager");
    mkdirSync(directory, { recursive: true });
    writeLargeApp(join(directory, "large"), { lazy });
    copyFileSync(
      resolve(import.meta.dirname, "../../benchmarks/consumers/Large.tsx"),
      join(directory, "Large.tsx"),
    );
    const { default: Large } = (await import(join(directory, "Large.tsx"))) as {
      default: ComponentType;
    };
    const scene = new RecordingSceneGraph(),
      input = new NativeInput();
    const app = createNativeRoot(scene, {
      viewport: { width: 1920, height: 1080 },
      text,
      input,
      graphics: { effects: true },
    });
    // React reveals a lazy screen that replaced its fallback after up to 300 ms.
    const settle = async (wait: number) => {
      await new Promise((done) => setTimeout(done, wait));
      for (let index = 0; index < 4; index++) {
        await new Promise((done) => setTimeout(done, 0));
        await app.whenCommitted();
      }
    };
    app.render(createElement(Large));
    await settle(0);
    const screens = lazy ? 12 : 40;
    for (let screen = 0; screen < screens; screen++) {
      const title = screen === 0 ? "Large app ready" : `Screen ${screen}`;
      expect(visibleText(scene.root as unknown as Node)).toContain(title);
      const open = find("large-open", scene.root as unknown as Node);
      expect(open?.fields.gainFocus).toBe(true);
      scene.emit(open as never, "focusedChild", "large-open");
      input.dispatch({ key: "select", phase: "down" });
      input.dispatch({ key: "select", phase: "up" });
      await settle(lazy ? 350 : 0);
    }
    // After the 40th screen, Open returns to the first.
    expect(visibleText(scene.root as unknown as Node)).toContain(
      lazy ? `Screen ${screens}` : "Large app ready",
    );
    app.unmount();
    expect(scene.nodes.size).toBe(1);
    expect(scene.listenerCount).toBe(0);
    expect(input.targetCount).toBe(0);
    input.dispose();
  }, 120_000);
