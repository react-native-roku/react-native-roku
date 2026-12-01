/// <reference types="vite/client" />
import { createElement } from "react";
import { afterEach, expect, it } from "vitest";
import { ExpoRoot, type RouteContext } from "./expoRouter";
import { mount } from "./expoRouterFixture";

// The example app's own route files, run on the adapter: what examples/router-stack
// builds is what these tests drive.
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
