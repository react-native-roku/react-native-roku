/// <reference types="vite/client" />
import { createElement } from "react";
import { afterEach, expect, it } from "vitest";
import { ExpoRoot, type RouteContext } from "./expoRouter";
import { developmentWarnings } from "../host/degrade.fixture";
import { NativeSystemState } from "../react-native/NativeSystemState";
import { mount } from "./expoRouterFixture";

// The example app's own route files, run on the adapter: what examples/router-stack
// builds is what these tests drive.
const warnings = developmentWarnings();
const files = import.meta.glob("../../examples/router-stack/app/**/*.tsx", { eager: true });
const context = ((key: string) =>
  files[`../../examples/router-stack/app/${key.slice(2)}`]) as RouteContext;
context.keys = () => Object.keys(files).map((path) => `./${path.split("/app/")[1]}`);

const apps: Array<{ unmount(): void }> = [];
afterEach(() => {
  for (const app of apps.splice(0)) app.unmount();
});
const open = async (location = "/") => {
  const app = await mount(() => createElement(ExpoRoot, { context, location }));
  apps.push(app);
  return app;
};
// The example labels are text; find the control by the text it shows.
const texts = (app: Awaited<ReturnType<typeof open>>) =>
  [...app.scene.nodes.values()].filter((node) => typeof node.fields.text === "string");
const control = (app: Awaited<ReturnType<typeof open>>, text: string) =>
  texts(app).find((node) => node.fields.text === text && visible(node));
const visible = (node: ReturnType<typeof texts>[number]) => {
  for (let entry: typeof node | null = node; entry; entry = entry.parent)
    if (entry.fields.visible === false) return false;
  return true;
};

it("the example opens its first screen, pushes a detail screen with a parameter and goes back", async () => {
  const app = await open();
  expect(app.errors).toEqual([]);
  expect(control(app, "Router Stack")).toBeDefined();
  const open2 = control(app, "Open item 2")!;
  // Focus goes to the control that asks for it, then Select opens the detail screen.
  // The device reports the focus the first item asked for, then the viewer moves down.
  app.input.observeFocus(control(app, "Open item 1")!.parent!.fields.id as string, true);
  await app.settle();
  await app.press(open2.parent!.fields.id as string);
  expect(control(app, "Item 2")).toBeDefined();
  expect(control(app, "Router Stack")).toBeUndefined();
  expect(await app.back()).toBe(true);
  expect(control(app, "Router Stack")).toBeDefined();
  expect(control(app, "Item 2")).toBeUndefined();
});

it("the example's tab group opens from a link and keeps its tabs", async () => {
  const app = await open("/settings");
  expect(control(app, "Settings")).toBeDefined();
  expect(control(app, "Feed")).toBeDefined();
  expect(app.errors).toEqual([]);
});

it("opens the file route from a cold custom-scheme URL and accepts a warm web link into tabs", async () => {
  const system = new NativeSystemState({ initialURL: "shelf://detail/42?source=search" });
  const app = await mount(() => createElement(ExpoRoot, { context }), system);
  apps.push(app);
  expect(control(app, "Item 42")).toBeDefined();
  expect(control(app, "Router Stack")).toBeUndefined();
  system.publish({ linkingURL: "https://example.test/settings" });
  await app.settle();
  expect(control(app, "Settings")).toBeDefined();
  expect(app.errors).toEqual([]);
});

it("keeps a valid screen when an incoming route has malformed parameters", async () => {
  const system = new NativeSystemState({ initialURL: "shelf://detail/42?bad=%" });
  const app = await mount(() => createElement(ExpoRoot, { context }), system);
  apps.push(app);
  expect(control(app, "Router Stack")).toBeDefined();
  system.publish({ linkingURL: "shelf://detail/1?q=%zz" });
  await app.settle();
  expect(control(app, "Router Stack")).toBeDefined();
  expect(warnings.count("RNR_ROUTER_LINK")).toBe(1);
  expect(app.errors).toEqual([]);
});

it("keeps the counter inside a Slot when the D-pad selects another tab and returns", async () => {
  const app = await open("/feed");
  const move = async (from: string, direction: "down" | "right" | "left" | "up", to: string) => {
    app.input.observeFocus(from, true);
    await app.settle();
    const before = app.focusRequests(to);
    expect(app.input.dispatch({ key: direction, phase: "down" })).toBe(true);
    app.input.dispatch({ key: direction, phase: "up" });
    expect(app.focusRequests(to)).toBeGreaterThan(before);
    app.input.observeFocus(to, true);
    await app.settle();
  };
  await app.press("feed-counter");
  expect(control(app, "Pressed 1 times")).toBeDefined();
  const counter = app.node("feed-counter");
  await move("feed-counter", "down", "tab-feed");
  await move("tab-feed", "right", "tab-settings");
  await app.press("tab-settings");
  expect(app.visible("feed-counter")).toBe(false);
  expect(app.node("feed-counter")).toBe(counter);
  await move("tab-settings", "left", "tab-feed");
  await app.press("tab-feed");
  await move("tab-feed", "up", "feed-counter");
  expect(app.node("feed-counter")).toBe(counter);
  expect(control(app, "Pressed 1 times")).toBeDefined();
  expect(app.errors).toEqual([]);
});

it("retains a scrolled shelf and its opener when a root Stack covers the tab's Slot", async () => {
  const app = await open("/feed/shelf");
  const opener = app.node("shelf-card-4");
  const layer = app.node("feed-shelf")?.children[0];
  expect(opener).toBeDefined();
  expect(layer).toBeDefined();
  app.input.observeFocus("shelf-card-4", true);
  await app.settle();
  expect(layer?.fields.translation).toEqual([-240, 0]);
  await app.press("shelf-card-4");
  expect(app.focusable("next-4")).toBe(true);
  expect(app.node("shelf-card-4")).toBe(opener);
  expect(app.visible("shelf-card-4")).toBe(false);
  app.input.observeFocus("next-4", true);
  await app.settle();
  const prior = app.focusRequests("shelf-card-4");
  expect(await app.back()).toBe(true);
  expect(app.node("next-4")).toBeUndefined();
  expect(app.focusRequests("shelf-card-4")).toBeGreaterThan(prior);
  expect(app.node("shelf-card-4")).toBe(opener);
  expect(app.focusable("shelf-card-4")).toBe(true);
  expect(app.node("feed-shelf")?.children[0]).toBe(layer);
  expect(layer?.fields.translation).toEqual([-240, 0]);
  expect(app.errors).toEqual([]);
});
