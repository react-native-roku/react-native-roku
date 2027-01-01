import { createElement } from "react";
import { expect, it } from "vitest";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { Text } from "../react-native/primitives";
import { unavailableComponent, unavailableFunction, unavailableHook } from "./adapterFallbacks";
const Container = unavailableComponent("Fixture.Container");
const useStatus = unavailableHook("Fixture.useStatus", () => ({ loading: false, result: false }));
const isAvailableAsync = unavailableFunction("Fixture.isAvailableAsync", async () => false);
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { developmentWarnings } from "./degrade.fixture";

const warnings = developmentWarnings();

it("keeps children, returns an idle hook result and warns once per fallback", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 300, height: 200 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
  });
  const observations: Array<{ loading: boolean; result: boolean }> = [];
  function App({ label }: { label: string }) {
    observations.push(useStatus());
    return createElement(Container, null, createElement(Text, null, label));
  }
  try {
    root.render(createElement(App, { label: "first" }));
    await root.whenCommitted();
    root.render(createElement(App, { label: "second" }));
    await root.whenCommitted();
    expect([...scene.nodes.values()].some((node) => node.fields.text === "second")).toBe(true);
    expect(observations).toEqual([
      { loading: false, result: false },
      { loading: false, result: false },
    ]);
    expect(observations[0]).toBe(observations[1]);
    await expect(isAvailableAsync()).resolves.toBe(false);
    await expect(isAvailableAsync()).resolves.toBe(false);
    expect(warnings.all()).toEqual([
      expect.stringContaining("Fixture.useStatus"),
      expect.stringContaining("Fixture.Container"),
      expect.stringContaining("Fixture.isAvailableAsync"),
    ]);
  } finally {
    root.unmount();
  }
});
