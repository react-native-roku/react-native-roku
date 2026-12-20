import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { ActivityIndicator } from "./activityIndicator";
import { createNativeRoot } from "./createNativeRoot";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";

vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>();
  return { ...react, createElement: vi.fn(react.createElement) };
});

function barElements() {
  return vi.mocked(createElement).mock.calls.filter(([, props]) => {
    const style = (props as { style?: { position?: string; backgroundColor?: string } } | null)
      ?.style;
    return style?.position === "absolute" && style.backgroundColor === "white";
  }).length;
}

afterEach(() => vi.useRealTimers());
it("renders and advances one spinner animation and releases all owned frames", async () => {
  vi.useFakeTimers();
  const scene = new RecordingSceneGraph(),
    root = createNativeRoot(scene, {
      viewport: { width: 200, height: 200 },
      text: {
        prepare() {},
        metrics: () => ({ lineHeight: 20, width: () => 10 }),
      },
    });
  root.render(createElement(ActivityIndicator, { size: 36, color: "white" }));
  await root.whenCommitted();
  expect([...scene.nodes.values()].filter((node) => node.type === "rectangle")).toHaveLength(12);
  const bars = barElements();
  expect(bars).toBe(12);
  await vi.advanceTimersByTimeAsync(80);
  root.flush();
  await root.whenCommitted();
  expect(Number(scene.root.children[0].children[0].fields.rotation)).toBeLessThan(0);
  expect(barElements()).toBe(bars);
  root.render(createElement(ActivityIndicator, { animating: false }));
  await root.whenCommitted();
  expect([...scene.nodes.values()].filter((node) => node.type === "rectangle")).toHaveLength(0);
  root.unmount();
  expect(vi.getTimerCount()).toBe(0);
  expect(scene.nodes.size).toBe(1);
});

it("uses the supported scene animation with the same center and releases it when hidden", async () => {
  vi.useFakeTimers();
  const stop = vi.fn();
  const startSpinner = vi.fn(() => stop);
  const scene = Object.assign(new RecordingSceneGraph(), { startSpinner });
  const root = createNativeRoot(scene, {
    viewport: { width: 200, height: 200 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
  });
  try {
    root.render(createElement(ActivityIndicator, { size: 36 }));
    await root.whenCommitted();
    root.flush();
    await root.whenCommitted();
    const nodes = [...scene.nodes.values()];
    const target = nodes.find((node) => String(node.fields.id).startsWith("rnrSpinner"));
    expect(target?.children).toHaveLength(12);
    expect(nodes.filter((node) => node.type === "rectangle")).toHaveLength(12);
    expect(startSpinner).toHaveBeenCalledExactlyOnceWith(target, target?.fields.id, 0.9, [18, 18]);
    expect(vi.getTimerCount()).toBe(0);
    root.render(createElement(ActivityIndicator, { animating: false }));
    await root.whenCommitted();
    expect(stop).toHaveBeenCalledOnce();
  } finally {
    root.unmount();
  }
  expect(scene.nodes.size).toBe(1);
});
