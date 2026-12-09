import { expect, it } from "vitest";
import { NavigationStore } from "./NavigationStore";

function protectedTabs() {
  const store = new NavigationStore(
    ["./(tabs)/_layout.tsx", "./(tabs)/feed.tsx", "./(tabs)/settings.tsx", "./(tabs)/account.tsx"],
    "/feed",
  );
  const layout = store.focusedPath()[0];
  store.setNavigator(layout.node, { type: "tabs", blocked: ["account"] });
  return { store, layout };
}

it("ignores an explicit tab jump to a guarded route without changing focus", () => {
  const { store, layout } = protectedTabs();
  const before = store.getPublicState(layout.key);
  store.jumpTo(layout.key, "account");
  expect(store.getSnapshot().pathname).toBe("/feed");
  expect(store.getPublicState(layout.key)).toBe(before);
  expect(store.getNavigatorState(layout.key)?.routes.map((route) => route.node.name)).toEqual([
    "feed",
  ]);
  store.setNavigator(layout.node, { type: "tabs" });
  store.jumpTo(layout.key, "account");
  expect(store.getSnapshot().pathname).toBe("/account");
});

it("eagerly prepares accessible tabs while leaving guarded tabs unmounted", () => {
  const { store, layout } = protectedTabs();
  store.instantiateAll(layout.key, ["feed", "settings", "account"]);
  expect(store.getNavigatorState(layout.key)?.routes.map((route) => route.node.name)).toEqual([
    "feed",
    "settings",
  ]);
  expect(store.getSnapshot().pathname).toBe("/feed");
  store.setNavigator(layout.node, { type: "tabs" });
  store.instantiateAll(layout.key, ["settings", "account"]);
  expect(store.getNavigatorState(layout.key)?.routes.map((route) => route.node.name)).toEqual([
    "feed",
    "settings",
    "account",
  ]);
  expect(store.getSnapshot().pathname).toBe("/feed");
});
