import { expect, it } from "vitest";
import { NavigationStore } from "./NavigationStore";
import type { RouteNode } from "./routeTree";

const keys = [
  "_layout",
  "index",
  "detail/[id]",
  "(tabs)/_layout",
  "(tabs)/feed",
  "(tabs)/settings",
  "(tabs)/about",
].map((name) => `./${name}.tsx`);
const make = (href = "/", settings?: (layout: RouteNode) => { initialRouteName?: string }) => {
  const store = new NavigationStore(keys, href, { settings });
  // What the Tabs layout reports when it mounts.
  const tabs = store.root.children.find((child) => child.name === "(tabs)")!;
  store.setNavigator(tabs, { type: "tabs" });
  return store;
};
const here = (store: NavigationStore) => store.getSnapshot().href;
const path = (store: NavigationStore) => store.focusedPath().map((route) => route.node.name);

it("opens the first location and describes it", () => {
  const store = make("/detail/4?tab=info");
  expect(store.getSnapshot()).toMatchObject({
    href: "/detail/4?tab=info",
    pathname: "/detail/4",
    segments: ["detail", "[id]"],
    params: { id: "4", tab: "info" },
    queryParams: { tab: "info" },
  });
  expect(store.canGoBack()).toBe(false);
});

it("push adds a route and back removes it", () => {
  const store = make();
  store.push("/detail/1");
  store.push("/detail/2");
  expect(here(store)).toBe("/detail/2");
  expect(store.canGoBack()).toBe(true);
  store.back();
  expect(here(store)).toBe("/detail/1");
  store.back();
  expect(here(store)).toBe("/");
  expect(store.canGoBack()).toBe(false);
});

it("the snapshot is the same object while nothing about the focused route changes", () => {
  const store = make("/feed");
  const snapshot = store.getSnapshot();
  store.setOptions(snapshot.key, { title: "Feed" });
  store.jumpTo(store.focusedPath()[0].key, "feed");
  expect(store.getSnapshot()).toBe(snapshot);
});

it("publishes configured tab order while leaving unvisited tabs lazy and guarded tabs hidden", () => {
  const store = make("/feed");
  const tabOwner = store.focusedPath()[0];
  const feed = store.focusedPath()[1];
  store.setNavigator(tabOwner.node, {
    type: "tabs",
    order: ["about", "settings", "feed"],
    blocked: ["about"],
  });
  const before = store.getPublicState(tabOwner.key)!;
  expect(before.type).toBe("tab");
  expect(before.routeNames).toEqual(["settings", "feed"]);
  expect(before.routes.map(({ name }) => name)).toEqual(["settings", "feed"]);
  expect(before.index).toBe(1);
  expect(before.routes[1].key).toBe(feed.key);
  expect(store.getRoute(before.routes[0].key)).toBeUndefined();
  expect(store.getPublicState("unmounted")).toBeUndefined();

  expect(store.getPublicState(tabOwner.key)).toBe(before);
  store.jumpTo(tabOwner.key, "settings");
  const after = store.getPublicState(tabOwner.key)!;
  expect(after.index).toBe(0);
  expect(store.getRoute(after.routes[0].key)?.node.name).toBe("settings");
  expect(after.routes[1].key).toBe(feed.key);
  expect(store.getSnapshot().pathname).toBe("/settings");
});

it("navigate to the current route does nothing, and dangerouslySingular returns to an earlier one", () => {
  const store = make();
  store.push("/detail/1");
  const before = store.getSnapshot();
  store.navigate("/detail/1");
  expect(store.getSnapshot()).toBe(before);
  store.push("/detail/2");
  store.navigate("/detail/1", { dangerouslySingular: true });
  expect(here(store)).toBe("/detail/1");
  store.back();
  expect(here(store)).toBe("/");
});

it("replace swaps the focused route and keeps the ones below", () => {
  const store = make();
  store.push("/detail/1");
  store.replace("/detail/2");
  expect(here(store)).toBe("/detail/2");
  store.back();
  expect(here(store)).toBe("/");
});

it("resolves a parent path through individual catch-all segments", () => {
  const store = new NavigationStore(
    ["./(catalog)/docs/[...parts].tsx", "./(catalog)/docs/A/summary.tsx"],
    "/(catalog)/docs/A/B%2FC/revision",
  );
  expect(store.getSnapshot().params).toEqual({ parts: ["A", "B/C", "revision"] });
  store.replace("../summary");
  expect(store.getSnapshot()).toMatchObject({
    pathname: "/docs/A/summary",
    segments: ["(catalog)", "docs", "A", "summary"],
  });
  expect(store.canGoBack()).toBe(false);
});

it("a group's tabs keep their state and switch without growing the stack", () => {
  const store = make("/feed");
  expect(path(store)).toEqual(["(tabs)", "feed"]);
  const tabsKey = store.focusedPath()[0].key;
  store.push("/settings");
  expect(path(store)).toEqual(["(tabs)", "settings"]);
  expect(store.getNavigatorState(tabsKey)!.routes.map((route) => route.node.name)).toEqual([
    "feed",
    "settings",
  ]);
  store.push("/feed");
  expect(store.getNavigatorState(tabsKey)!.routes).toHaveLength(2);
  expect(store.getNavigatorState(tabsKey)!.index).toBe(0);
  // The first tab is in front: there is nothing to go back to.
  expect(store.canGoBack()).toBe(false);
});

it("Back from a tab goes to the first tab, then leaves the navigator", () => {
  const store = make("/about");
  store.push("/settings");
  expect(store.canGoBack()).toBe(true);
  store.back();
  expect(path(store)).toEqual(["(tabs)", "feed"]);
  expect(store.canGoBack()).toBe(false);
});

it("tab back behavior follows history, order or none", () => {
  const tabs = (store: NavigationStore) =>
    store.root.children.find((child) => child.name === "(tabs)")!;
  const history = make("/about");
  history.setNavigator(tabs(history), { type: "tabs", backBehavior: "history" });
  history.jumpTo(history.focusedPath()[0].key, "settings");
  history.jumpTo(history.focusedPath()[0].key, "feed");
  history.back();
  expect(path(history)[1]).toBe("settings");
  history.back();
  expect(path(history)[1]).toBe("about");
  expect(history.canGoBack()).toBe(false);

  const order = make("/about");
  order.setNavigator(tabs(order), { type: "tabs", backBehavior: "order" });
  order.back();
  expect(path(order)[1]).toBe("settings");
  order.back();
  expect(path(order)[1]).toBe("feed");
  expect(order.canGoBack()).toBe(false);

  const none = make("/about");
  none.setNavigator(tabs(none), { type: "tabs", backBehavior: "none" });
  expect(none.canGoBack()).toBe(false);
});

it("starts a nested route above the layout's initialRouteName", () => {
  const store = make("/detail/3", (layout) =>
    layout.id === "" ? { initialRouteName: "index" } : {},
  );
  expect(store.canGoBack()).toBe(true);
  store.back();
  expect(here(store)).toBe("/");
});

it("dismiss, dismissTo and dismissAll pop a stack", () => {
  const store = make();
  store.push("/detail/1");
  store.push("/detail/2");
  store.push("/detail/3");
  store.dismiss(2);
  expect(here(store)).toBe("/detail/1");
  store.push("/detail/2");
  store.dismissTo("/");
  expect(here(store)).toBe("/");
  store.push("/detail/1");
  store.push("/detail/2");
  store.dismissAll();
  expect(here(store)).toBe("/");
  store.dismissTo("/detail/9");
  expect(here(store)).toBe("/detail/9");
  expect(() => store.dismiss(0)).toThrow(/positive integer/);
});

it("setParams changes query values and refuses to change a path parameter", () => {
  const store = make("/detail/1?tab=a");
  const key = store.getSnapshot().key;
  store.setParams({ tab: "b", extra: "x" });
  expect(store.getSnapshot()).toMatchObject({ key, href: "/detail/1?extra=x&tab=b" });
  store.setParams({ extra: undefined });
  expect(here(store)).toBe("/detail/1?tab=b");
  store.setParams({ id: 1 });
  expect(() => store.setParams({ id: 2 })).toThrow(/path parameter/);
});

it("an unmatched path opens a route that renders as not found", () => {
  const store = make("/no/such/page");
  expect(store.getSnapshot().pathname).toBe("/no/such/page");
});

it("tells routes that they gained or lost focus, blur first, and not about the first location", () => {
  const store = make();
  const home = store.focusedPath()[0].key;
  const events: string[] = [];
  store.addRouteListener(home, "blur", () => events.push("blur home"));
  store.addRouteListener(home, "focus", () => events.push("focus home"));
  store.push("/detail/1");
  expect(events).toEqual([]);
  expect(store.isFocused(home)).toBe(false);
  store.dispatchBlur();
  store.dispatchFocus();
  expect(events).toEqual(["blur home"]);
  store.back();
  store.dispatchBlur();
  store.dispatchFocus();
  expect(events).toEqual(["blur home", "focus home"]);
  expect(store.isFocused(home)).toBe(true);
});

it("keeps options per route and drops them with the route", () => {
  const store = make();
  store.push("/detail/1");
  const key = store.getSnapshot().key;
  const version = store.getOptionsVersion();
  store.setOptions(key, { title: "One" });
  store.setOptions(key, { title: "One" });
  expect(store.getOptionsVersion()).toBe(version + 1);
  expect(store.getOptions(key)).toEqual({ title: "One" });
  store.back();
  expect(store.getOptions(key)).toEqual({});
});

it("instantiates every tab of a navigator on request, and a disposed store refuses work", () => {
  const store = make("/feed");
  const key = store.focusedPath()[0].key;
  store.instantiateAll(key, ["feed", "settings", "about"]);
  expect(store.getNavigatorState(key)!.routes.map((route) => route.node.name)).toEqual([
    "feed",
    "settings",
    "about",
  ]);
  expect(store.getNavigatorState(key)!.index).toBe(0);
  expect(() => store.jumpTo(key, "nowhere")).toThrow(/not a route/);
  store.dispose();
  expect(() => store.push("/")).toThrow(/disposed/);
  expect(() => store.subscribe(() => {})).toThrow(/disposed/);
});

it("ignores navigation to a blocked route and drops it when a guard turns false", () => {
  const store = make();
  store.push("/detail/1");
  store.push("/detail/2");
  expect(here(store)).toBe("/detail/2");
  store.setNavigator(store.root, { type: "stack", blocked: ["detail/[id]"] });
  store.push("/detail/3");
  expect(here(store)).toBe("/detail/2");
  store.removeBlocked(store.rootKey);
  expect(here(store)).toBe("/");
  expect(store.canGoBack()).toBe(false);
  store.setNavigator(store.root, { type: "stack", blocked: ["index", "detail/[id]"] });
  // Nothing left of the old routes: the first route that is still allowed opens.
  store.removeBlocked(store.rootKey);
  expect(here(store)).toBe("/feed");
});

it.each(["link", "back", "eager"] as const)(
  "uses the declared tab's original route key on %s",
  (enter) => {
    const store = make("/settings");
    const layout = store.focusedPath()[0];
    store.setNavigator(layout.node, { type: "tabs", order: ["feed", "settings", "about"] });
    const peek = () => store.getPublicState(layout.key)!;
    const feed = peek().routes[0];
    expect(feed.name).toBe("feed");
    expect(peek().index).toBe(1);
    if (enter === "link") store.navigate("/feed");
    if (enter === "back") store.back();
    if (enter === "eager") store.instantiateAll(layout.key, ["feed"]);
    expect(store.getRoute(feed.key)?.node.name).toBe("feed");
    expect(peek().routes[0].key).toBe(feed.key);
    expect(peek().index).toBe(enter === "eager" ? 1 : 0);
  },
);

it("returns to the configured initial tab when Back behavior is initialRoute", () => {
  const store = make("/about", (layout) =>
    layout.name === "(tabs)" ? { initialRouteName: "settings" } : {},
  );
  const tabs = store.root.children.find((child) => child.name === "(tabs)")!;
  store.setNavigator(tabs, {
    type: "tabs",
    backBehavior: "initialRoute",
    order: ["feed", "settings", "about"],
  });
  expect(store.canGoBack()).toBe(true);
  store.back();
  expect(here(store)).toBe("/settings");
  expect(store.canGoBack()).toBe(false);
});
