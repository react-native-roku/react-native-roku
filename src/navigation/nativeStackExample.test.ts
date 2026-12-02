/// <reference types="vite/client" />
import { createElement, type ComponentType } from "react";
import { expect, it, vi } from "vitest";
import { installNativeAnimationFrames } from "../services/nativeTimers";
import { mount } from "./expoRouterFixture";

// Load the phone app after the host provides Dimensions and animation frames.
const [load] = Object.values(
  import.meta.glob<{ default: ComponentType }>("../../examples/native-stack/App.tsx"),
);

it("restores the same scrolled shelf and its opener after a native stack push and Back", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  installNativeAnimationFrames();
  const app = await mount(async () => createElement((await load()).default));
  try {
    const recover = async () => {
      await vi.runOnlyPendingTimersAsync();
      await app.settle();
    };
    await recover();
    expect(app.errors).toEqual([]);
    const opener = app.node("card-4");
    expect(opener).toBeDefined();
    app.input.observeFocus("card-0", true);
    await app.settle();
    app.input.observeFocus("card-4", true);
    await app.settle();
    const layer = app.node("shelf")!.children[0];
    expect(layer.fields.translation).toEqual([-240, 0]);
    await app.press("card-4");
    await recover();
    expect(app.focusable("close-4")).toBe(true);
    expect(app.node("card-4")).toBe(opener);
    expect(app.visible("card-4")).toBe(false);
    app.input.observeFocus("close-4", true);
    await app.settle();
    const requests = app.focusRequests("card-4");
    expect(await app.back()).toBe(true);
    await recover();
    expect(app.node("close-4")).toBeUndefined();
    expect(app.node("card-4")).toBe(opener);
    expect(app.focusable("card-4")).toBe(true);
    expect(app.focusRequests("card-4")).toBeGreaterThan(requests);
    expect(app.node("shelf")!.children[0]).toBe(layer);
    expect(layer.fields.translation).toEqual([-240, 0]);
    expect(app.errors).toEqual([]);
  } finally {
    app.unmount();
    vi.useRealTimers();
  }
});
