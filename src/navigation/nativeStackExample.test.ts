/// <reference types="vite/client" />
import { createElement, type ComponentType } from "react";
import { expect, it, vi } from "vitest";
import { installNativeAnimationFrames } from "../services/nativeTimers";
import { NativeSystemState } from "../react-native/NativeSystemState";
import { mount } from "./expoRouterFixture";

// Load the phone app after the host provides Dimensions and animation frames.
const [load] = Object.values(
  import.meta.glob<{ default: ComponentType }>("../../examples/native-stack/App.tsx"),
);

it("restores the same scrolled shelf and its opener after a native stack push and Back", async () => {
  installNativeAnimationFrames();
  const app = await mount(async () => createElement((await load()).default));
  try {
    await vi.waitFor(() => expect(app.focusRequests("card-0")).toBeGreaterThan(0));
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
    await vi.waitFor(() => expect(app.focusRequests("close-4")).toBeGreaterThan(0));
    expect(app.focusable("close-4")).toBe(true);
    expect(app.node("card-4")).toBe(opener);
    expect(app.visible("card-4")).toBe(false);
    app.input.observeFocus("close-4", true);
    await app.settle();
    const requests = app.focusRequests("card-4");
    expect(await app.back()).toBe(true);
    expect(app.node("close-4")).toBeUndefined();
    expect(app.node("card-4")).toBe(opener);
    expect(app.focusable("card-4")).toBe(true);
    await vi.waitFor(() => expect(app.focusRequests("card-4")).toBeGreaterThan(requests));
    expect(app.node("shelf")!.children[0]).toBe(layer);
    expect(layer.fields.translation).toEqual([-240, 0]);
    expect(app.errors).toEqual([]);
  } finally {
    app.unmount();
  }
});

it("opens a cold shelf:// link and handles another link while the app is running", async () => {
  installNativeAnimationFrames();
  const system = new NativeSystemState({
    initialURL: "shelf://item/5",
    linkingURL: "shelf://item/5",
  });
  const app = await mount(async () => createElement((await load()).default), system);
  try {
    await vi.waitFor(async () => {
      await app.settle();
      expect(app.errors).toEqual([]);
      expect(app.focusable("close-5")).toBe(true);
    });
    expect(app.node("shelf")).toBeUndefined();
    system.publish({ linkingURL: "shelf://item/2" });
    await app.settle();
    expect(app.focusable("close-2")).toBe(true);
    expect(app.errors).toEqual([]);
  } finally {
    app.unmount();
  }
});
