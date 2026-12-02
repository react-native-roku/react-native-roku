import { expect, it, vi } from "vitest";
import { NavigationStore } from "./NavigationStore";
import { createNavigation } from "./routerContext";
import { developmentWarnings } from "../host/degrade.fixture";
import { StackActions } from "./expoRouterReactNavigation";

it("a tab press can uncover the retained tab navigator by name and public key", () => {
  const store = new NavigationStore(
    [
      "./_layout.tsx",
      "./(tabs)/_layout.tsx",
      "./(tabs)/feed.tsx",
      "./filters.tsx",
      "./[folderId].tsx",
    ],
    "/feed",
  );
  const root = createNavigation(store, null);
  const tabs = store.getPublicState()!.routes[0];
  store.push("/123");
  store.push("/filters");
  root.dispatch({
    ...StackActions.popTo("(tabs)", undefined, { merge: true }),
    target: root.getState()!.key,
  });
  expect(store.getSnapshot().href).toBe("/feed");
  expect(store.getPublicState()!.routes[0].key).toBe(tabs.key);
  expect(store.getPublicState()!.routes[0].state?.routes[0].key).toBe(tabs.state?.routes[0].key);
});

it("a targeted pop returns to a retained dynamic screen and applies the requested merge policy", () => {
  const store = new NavigationStore([
    "./_layout.tsx",
    "./index.tsx",
    "./detail/[id].tsx",
    "./filters.tsx",
  ]);
  const root = createNavigation(store, null);
  store.push("/detail/42?keep=yes&size=small");
  const original = store.getSnapshot().key;
  store.push("/filters");
  root.dispatch({
    ...StackActions.popTo("detail/[id]", { size: "large" }, { merge: true }),
    target: store.rootKey,
  });
  expect(store.getSnapshot()).toMatchObject({
    key: original,
    href: "/detail/42?keep=yes&size=large",
  });
  store.push("/filters");
  root.dispatch(StackActions.popTo("detail/[id]", { size: "medium" }));
  expect(store.getSnapshot()).toMatchObject({ key: original, href: "/detail/42?size=medium" });
});

it("an absent named destination replaces the current entry, while an obsolete target leaves the stack alone", () => {
  const store = new NavigationStore([
    "./_layout.tsx",
    "./index.tsx",
    "./detail/[id].tsx",
    "./filters.tsx",
  ]);
  const root = createNavigation(store, null);
  const home = store.getSnapshot().key;
  store.push("/filters");
  root.dispatch(StackActions.popTo("detail/[id]", { id: 37 }));
  expect(store.getSnapshot().href).toBe("/detail/37");
  const detail = store.getSnapshot();
  root.dispatch({ ...StackActions.pop(), target: "unmounted" });
  root.dispatch({ ...StackActions.popTo("index"), target: store.rootKey, source: "unmounted" });
  expect(store.getSnapshot()).toBe(detail);
  root.goBack();
  expect(store.getSnapshot().key).toBe(home);
});

it("a targeted counted pop changes only the addressed stack, including a covered source", () => {
  const store = new NavigationStore([
    "./_layout.tsx",
    "./index.tsx",
    "./group/_layout.tsx",
    "./group/index.tsx",
    "./group/[id].tsx",
    "./overlay.tsx",
  ]);
  const root = createNavigation(store, null);
  store.push("/group");
  const group = store.focusedPath()[0].key;
  for (const id of [1, 2, 3]) store.push("/group/" + id);
  const source = store.focusedPath().at(-1)!.key;
  store.push("/group/4");
  store.push("/overlay");
  root.dispatch({ ...StackActions.pop(2), target: group, source });
  expect(store.getSnapshot().href).toBe("/overlay");
  expect(store.getNavigatorState(group)!.routes.map((route) => route.params.id)).toEqual([
    undefined,
    "1",
    "4",
  ]);
  root.dispatch({ ...StackActions.pop(), target: store.rootKey });
  expect(store.getSnapshot().href).toBe("/group/4");
  root.dispatch({ ...StackActions.popToTop(), target: group });
  expect(store.getSnapshot().href).toBe("/group");
});

it("retains an indexless layout and its selected tab when the layout's own params change", () => {
  const store = new NavigationStore([
    "./_layout.tsx",
    "./index.tsx",
    "./(tabs)/_layout.tsx",
    "./(tabs)/feed.tsx",
    "./(tabs)/settings.tsx",
    "./overlay.tsx",
  ]);
  const root = createNavigation(store, null);
  store.push("/settings");
  const selected = store.getSnapshot().key;
  store.push("/overlay");
  root.dispatch(StackActions.popTo("(tabs)", { source: "header" }, { merge: true }));
  const tabs = store.getPublicState()!.routes[1];
  expect(tabs.params).toEqual({ source: "header" });
  expect(store.getSnapshot()).toMatchObject({ key: selected, href: "/settings" });
});

it("opens a missing named catch-all destination with inherited path and repeated query params", () => {
  const store = new NavigationStore(
    [
      "./_layout.tsx",
      "./room/[room]/_layout.tsx",
      "./room/[room]/index.tsx",
      "./room/[room]/docs/[...parts].tsx",
      "./room/[room]/filter.tsx",
    ],
    "/room/17",
  );
  const root = createNavigation(store, null);
  const room = store.focusedPath()[0].key;
  store.push("/room/17/filter");
  root.dispatch({
    ...StackActions.popTo("docs/[...parts]", { parts: ["a", "b"], tag: ["one", "two"] }),
    target: room,
  });
  expect(store.getSnapshot()).toMatchObject({
    href: "/room/17/docs/a/b?tag=one&tag=two",
    params: { room: "17", parts: ["a", "b"], tag: ["one", "two"] },
  });
  const current = store.getSnapshot();
  root.dispatch({ ...StackActions.popTo("bogus"), target: room });
  expect(store.getSnapshot()).toBe(current);
});

const warnings = developmentWarnings();
it("warns once for an unhandled action and leaves its path and navigator untouched", () => {
  const store = new NavigationStore(["./_layout.tsx", "./index.tsx", "./other.tsx"]);
  const root = createNavigation(store, null);
  const initial = store.getSnapshot();
  for (let n = 0; n < 2; n++) {
    root.dispatch({ type: "APP_ACTION", payload: { path: "/other" } });
    root.dispatch({ ...StackActions.popTo("other"), target: "no-longer-mounted" });
  }
  expect(store.getSnapshot()).toBe(initial);
  expect(warnings.count("C09_NAVIGATION_ACTION")).toBe(1);
  expect(warnings.count("RNR_NAVIGATION_ACTION")).toBe(1);
});

it("updates inherited path parameters in retained child screens when a named layout changes address", () => {
  const store = new NavigationStore(
    [
      "./_layout.tsx",
      "./room/[room]/_layout.tsx",
      "./room/[room]/shelf/[shelf].tsx",
      "./overlay.tsx",
    ],
    "/room/17/shelf/4",
  );
  const root = createNavigation(store, null);
  const child = store.getSnapshot().key;
  store.push("/overlay");
  root.dispatch(StackActions.popTo("room/[room]", { room: 29 }, { merge: true }));
  expect(store.getSnapshot()).toMatchObject({
    key: child,
    href: "/room/29/shelf/4",
    params: { room: "29", shelf: "4" },
  });
});

it("keeps an unhandled production action silent without navigating to its payload", () => {
  vi.stubGlobal("__DEV__", false);
  const store = new NavigationStore(["./_layout.tsx", "./index.tsx", "./other.tsx"]);
  const root = createNavigation(store, null);
  const before = store.getSnapshot();
  root.dispatch({ type: "APP_ACTION", payload: { path: "/other" } });
  root.dispatch({ ...StackActions.popTo("other"), target: "missing" });
  expect(store.getSnapshot()).toBe(before);
  expect(warnings.all()).toEqual([]);
});
