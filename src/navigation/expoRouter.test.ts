import { afterEach, expect, it } from "vitest";
import { router } from "./expoRouter";
import { log, mountApp } from "./expoRouterFixture";

type App = Awaited<ReturnType<typeof mountApp>>;
const apps: App[] = [];
afterEach(() => {
  for (const app of apps.splice(0)) app.unmount();
});
const open = async (...args: Parameters<typeof mountApp>) => {
  const app = await mountApp(...args);
  apps.push(app);
  return app;
};
const writesUnder = (app: App, id: string, since: number) => {
  const ids = app.subtree(id);
  return app.scene.operations
    .slice(since)
    .filter(
      (operation) => ids.has(operation.node as number) && operation.node !== app.node(id)?.id,
    );
};

it("opens the index route and shows nothing else", async () => {
  const app = await open();
  expect(app.errors).toEqual([]);
  expect(app.focusable("open-1")).toBe(true);
  expect(app.node("title-1")).toBeUndefined();
  expect(app.node("count-0")).toBeUndefined();
});

it("push keeps the covered screen mounted and hidden, and back reveals it with no writes under it", async () => {
  const app = await open();
  await app.press("open-1");
  expect(app.focusable("back-1")).toBe(true);
  // The index screen is covered: mounted, hidden, out of remote focus.
  expect(app.node("open-1")).toBeDefined();
  expect(app.visible("open-1")).toBe(false);
  expect(app.focusable("open-2")).toBe(false);

  await app.press("next-1");
  expect(app.focusable("back-11")).toBe(true);
  expect(app.visible("back-1")).toBe(false);
  expect(app.node("title-1")).toBeDefined();
  expect(await app.back()).toBe(true);
  expect(app.node("title-11")).toBeUndefined();
  expect(app.focusable("back-1")).toBe(true);
  expect(await app.back()).toBe(true);
  expect(app.focusable("open-1")).toBe(true);
  // On the first screen Back is not handled, so the host leaves the app.
  expect(await app.back()).toBe(false);
  expect(app.errors).toEqual([]);
});

// A control that is pressed to navigate renders again in the commit that covers its
// screen, which makes that one commit plan the screen in full. Navigation that does
// not come from a press (a deep link, a timer, a Redirect) covers a screen that has
// not changed, and that screen then costs nothing to cover or to reveal.
it("reveals a covered screen that did not change without writing anything below its root", async () => {
  const app = await open();
  await app.settle();
  router.push("/detail/1");
  await app.settle();
  expect(app.visible("open-1")).toBe(false);
  router.push("/detail/11");
  await app.settle();
  expect(app.visible("back-1")).toBe(false);

  const before = app.scene.operations.length;
  router.back();
  await app.settle();
  expect(app.focusable("back-1")).toBe(true);
  expect(writesUnder(app, "title-1", before)).toEqual([]);
  expect(writesUnder(app, "back-1", before)).toEqual([]);
  const rootWrites = app.scene.operations
    .slice(before)
    .filter((operation) => operation.operation === "set" && operation.field === "visible");
  // The revealed screen's own visibility flips; nothing else is shown again.
  expect(rootWrites.length).toBe(1);

  const beforeHome = app.scene.operations.length;
  router.back();
  await app.settle();
  expect(app.focusable("open-1")).toBe(true);
  expect(writesUnder(app, "open-1", beforeHome)).toEqual([]);
  expect(writesUnder(app, "link-3", beforeHome)).toEqual([]);
});

it("a covered screen keeps its own parameters", async () => {
  const app = await open();
  await app.press("open-2");
  await app.press("next-2");
  expect(app.node("title-2")).toBeDefined();
  expect(app.node("title-12")).toBeDefined();
  expect(app.visible("title-2")).toBe(false);
  expect(app.visible("title-12")).toBe(true);
});

it("useIsFocused is false while another screen covers the screen and true once it is revealed", async () => {
  const app = await open();
  await app.press("open-probe");
  expect(log.filter((entry) => entry.startsWith("isFocused"))).toEqual(["isFocused probe true"]);
  await app.press("probe-next");
  expect(log.filter((entry) => entry.startsWith("isFocused"))).toEqual([
    "isFocused probe true",
    "isFocused probe false",
  ]);
  await app.back();
  expect(log.at(-1)).toBe("isFocused probe true");
});

it("back puts focus on the control that had it on the screen it reveals", async () => {
  const app = await open();
  await app.press("open-2");
  const before = app.focusRequests("open-2");
  await app.press("next-2");
  expect(await app.back()).toBe(true);
  expect(await app.back()).toBe(true);
  expect(app.focusable("open-2")).toBe(true);
  expect(app.focusRequests("open-2")).toBeGreaterThan(before);
});

it("replace swaps the screen in front and keeps the ones below", async () => {
  const app = await open();
  await app.press("open-1");
  await app.press("replace-1");
  expect(app.focusable("back-11")).toBe(true);
  expect(app.node("title-1")).toBeUndefined();
  expect(await app.back()).toBe(true);
  expect(app.focusable("open-1")).toBe(true);
});

it("runs focus effects as screens are covered and revealed", async () => {
  const app = await open();
  expect(log).toEqual(["focus index"]);
  await app.press("open-1");
  expect(log).toEqual(["focus index", "blur index", "focus detail 1"]);
  await app.back();
  expect(log).toEqual([
    "focus index",
    "blur index",
    "focus detail 1",
    "blur detail 1",
    "focus index",
  ]);
});

it("links open routes and are focusable", async () => {
  const app = await open();
  expect(app.focusable("link-3")).toBe(true);
  await app.press("link-3");
  expect(app.node("title-3")).toBeDefined();
});

it("a Redirect replaces the route that rendered it", async () => {
  const app = await open();
  await app.press("open-gate");
  expect(app.node("title-9")).toBeDefined();
  expect(await app.back()).toBe(true);
  expect(app.focusable("open-1")).toBe(true);
});

it("tabs keep each visited tab mounted with its state", async () => {
  const app = await open();
  await app.press("open-feed");
  expect(app.focusable("inc")).toBe(true);
  expect(app.focusable("tab-feed")).toBe(true);
  expect(app.focusable("tab-settings")).toBe(true);
  expect(app.node("setting-1")).toBeUndefined();
  await app.press("inc");
  await app.press("inc");
  expect(app.node("count-2")).toBeDefined();

  await app.press("tab-settings");
  expect(app.focusable("setting-1")).toBe(true);
  expect(app.visible("inc")).toBe(false);
  expect(app.node("count-2")).toBeDefined();

  const before = app.scene.operations.length;
  await app.press("tab-feed");
  expect(app.focusable("inc")).toBe(true);
  expect(app.node("count-2")).toBeDefined();
  expect(app.visible("setting-1")).toBe(false);
  expect(writesUnder(app, "inc", before)).toEqual([]);
});

it("Back from a tab reveals the first tab with focus on what had it there, and choosing a tab does not move focus into it", async () => {
  const app = await open();
  await app.press("open-feed");
  app.input.observeFocus("inc", true);
  await app.settle();
  // Choosing a tab from the bar leaves focus on the bar.
  await app.press("tab-settings");
  const afterChoosing = app.focusRequests("inc");
  app.input.observeFocus("setting-1", true);
  await app.settle();
  expect(await app.back()).toBe(true);
  expect(app.focusable("inc")).toBe(true);
  expect(app.focusRequests("inc")).toBeGreaterThan(afterChoosing);
  // Back again from the bar's own button: no request for the tab's control.
  await app.press("tab-settings");
  const afterBar = app.focusRequests("inc");
  await app.press("tab-feed");
  expect(app.focusRequests("inc")).toBe(afterBar);
});

it("Back from a tab goes to the first tab, then out of the tabs", async () => {
  const app = await open("/settings");
  expect(app.focusable("setting-1")).toBe(true);
  expect(await app.back()).toBe(true);
  expect(app.focusable("inc")).toBe(true);
  expect(await app.back()).toBe(false);
});

it("opens a deep link into a nested route with the anchor screen below it", async () => {
  let mounts = 0;
  const app = await open("/detail/7", {
    initialRouteName: "index",
    onIndexMount() {
      mounts++;
    },
  });
  expect(app.focusable("back-7")).toBe(true);
  expect(mounts).toBe(1);
  if (process.env.RNR_TEST_ENGINE === "direct") expect(app.node("open-1")).toBeUndefined();
  else expect(app.node("open-1")).toBeDefined();
  expect(app.visible("open-1")).toBe(false);
  expect(app.input.isTargetEnabled("open-1")).toBe(false);
  expect(await app.back()).toBe(true);
  expect(app.focusable("open-1")).toBe(true);
  expect(mounts).toBe(1);
});

it("opens a deep link into a tab group", async () => {
  const app = await open("/(tabs)/settings");
  expect(app.focusable("setting-1")).toBe(true);
  expect(app.focusable("tab-feed")).toBe(true);
});

it("shows an unmatched route", async () => {
  const app = await open("/nowhere/at/all");
  expect(app.errors).toEqual([]);
  expect(app.node("open-1")).toBeUndefined();
});
