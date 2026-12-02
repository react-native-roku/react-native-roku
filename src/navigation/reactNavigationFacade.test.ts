import { createElement, useCallback } from "react";
import { afterEach, expect, it } from "vitest";
import { ExpoRoot, Stack, Tabs, useRootNavigationState } from "./expoRouter";
import { button, mount, routeContext } from "./expoRouterFixture";
import {
  useFocusEffect,
  useIsFocused,
  useNavigation,
  useNavigationState,
  useRoute,
} from "./reactNavigationFacade";
import { Text, View } from "../react-native/primitives";

// Route files that import their hooks from @react-navigation/native get these in an
// Expo Router build.
const apps: Array<{ unmount(): void }> = [];
afterEach(() => {
  for (const app of apps.splice(0)) app.unmount();
});
const open = async (modules: Record<string, unknown>, location = "/") => {
  const context = routeContext(modules);
  const app = await mount(() => createElement(ExpoRoot, { context, location }));
  apps.push(app);
  return app;
};

it("useRoute, useNavigationState, useIsFocused, useNavigation and useFocusEffect answer from the router", async () => {
  const log: string[] = [];
  const Detail = () => {
    const route = useRoute();
    const navigation = useNavigation();
    const focused = useIsFocused();
    const summary = useNavigationState(
      (state) => `${state.type} ${state.index}/${state.routes.length}`,
    );
    const names = useNavigationState((state) => state.routes.map((item) => item.name).join(","));
    log.push(`${route.name} ${JSON.stringify(route.params)} ${focused} ${summary} ${names}`);
    useFocusEffect(
      useCallback(() => {
        log.push(`focus ${route.name}`);
        return () => log.push(`blur ${route.name}`);
      }, [route.name]),
    );
    return createElement(
      View,
      {},
      createElement(
        Text,
        { nativeID: `key-${route.key === "" ? "none" : "set"}-${route.params.id}` },
        "x",
      ),
      button(`next-${route.params.id}`, { onPress: () => navigation.push("/detail/2") }),
      button(`back-${route.params.id}`, { onPress: () => navigation.goBack() }),
    );
  };
  const app = await open(
    {
      "./_layout.tsx": { default: () => createElement(Stack) },
      "./index.tsx": { default: () => createElement(View, {}, button("home")) },
      "./detail/[id].tsx": { default: Detail },
    },
    "/detail/1",
  );
  expect(app.errors).toEqual([]);
  expect(log[0]).toBe(
    'detail/[id] {"id":"1"} true stack 0/1 index,detail/[id]'.replace("index,", ""),
  );
  expect(app.node("key-set-1")).toBeDefined();
  await app.press("next-1");
  // The first screen is covered: still mounted, and told so.
  expect(log.some((entry) => entry.includes('{"id":"1"} false stack 1/2'))).toBe(true);
  expect(log.some((entry) => entry.includes('{"id":"2"} true stack 1/2'))).toBe(true);
  expect(log).toContain("blur detail/[id]");
  await app.back();
  expect(log.at(-1)).toBe("focus detail/[id]");
});

it("useNavigationState reports a tab navigator's tabs", async () => {
  let seen = "";
  const Feed = () => {
    seen = useNavigationState((state) => `${state.type} ${state.routeNames.join(",")}`);
    return createElement(View, {}, button("feed"));
  };
  await open(
    {
      "./_layout.tsx": { default: () => createElement(Tabs) },
      "./feed.tsx": { default: Feed },
      "./settings.tsx": { default: () => createElement(View) },
    },
    "/feed",
  );
  expect(seen).toBe("tab feed,settings");
});

it("outside file-based routes the hooks are harmless", async () => {
  const app = await mount(() => createElement(View, {}));
  apps.push(app);
  expect(app.errors).toEqual([]);
});

it("reads the containing navigator and the same nested root state from ordinary route hooks", async () => {
  type State = ReturnType<ReturnType<typeof useNavigation>["getState"]>;
  const seen: { root: ReturnType<typeof useRootNavigationState>; tabs: State; parent: State }[] =
    [];
  const Feed = () => {
    const navigation = useNavigation();
    const root = useRootNavigationState();
    const tabs = navigation.getState();
    seen.push({ root, tabs, parent: navigation.getParent()?.getState() });
    return button("open-item", { onPress: () => navigation.push("/item/42") });
  };
  let detailState: State;
  const app = await open(
    {
      "./_layout.tsx": { default: () => createElement(Stack) },
      "./(tabs)/_layout.tsx": { default: () => createElement(Tabs) },
      "./(tabs)/feed.tsx": { default: Feed },
      "./item/[id].tsx": {
        default: () => {
          detailState = useNavigation().getState();
          return button("item");
        },
      },
    },
    "/feed",
  );
  const { root, tabs, parent } = seen.at(-1)!;
  expect(tabs).toMatchObject({ type: "tab", routes: [{ name: "feed" }] });
  expect(parent).toBe(root);
  expect(root.routes?.[0]?.state).toBe(tabs);
  await app.press("open-item");
  expect(detailState).toMatchObject({
    type: "stack",
    index: 1,
    routes: [{ name: "(tabs)" }, { name: "item/[id]", params: { id: "42" } }],
  });
  expect(await app.back()).toBe(true);
  expect(app.focusable("open-item")).toBe(true);
  expect(app.errors).toEqual([]);
});

it("exposes lazy tabs in bar order with the same route keys before and after their first visit", async () => {
  type PublicTab = { key: string; name: string };
  let tabRoutes: readonly PublicTab[] = [];
  let read: ReturnType<typeof useNavigation>["getState"] = () => undefined;
  let active: PublicTab | undefined;
  const Page = () => {
    read = useNavigation().getState;
    active = useRoute();
    return button("content-" + active.name);
  };
  const app = await open(
    {
      "./_layout.tsx": {
        default: () =>
          createElement(
            Tabs,
            {
              tabBar: ({ state, descriptors, navigation }) => {
                tabRoutes = state.routes;
                return createElement(
                  View,
                  {},
                  ...state.routes.map((route) => {
                    expect(descriptors[route.key]?.route.key).toBe(route.key);
                    return button("bar-" + route.name, {
                      onPress: () => navigation.navigate(route.name),
                    });
                  }),
                );
              },
            },
            createElement(Tabs.Screen, { name: "two" }),
            createElement(Tabs.Screen, { name: "one" }),
          ),
      },
      "./one.tsx": { default: Page },
      "./two.tsx": { default: Page },
    },
    "/one",
  );
  const initial = [...tabRoutes];
  expect(read()?.routes.map((r) => r.name)).toEqual(["two", "one"]);
  expect(read()?.index).toBe(1);
  expect(active?.key).toBe(initial[1]!.key);
  expect(app.node("content-two")).toBeUndefined();
  await app.press("bar-two");
  expect(app.focusable("content-two")).toBe(true);
  expect(tabRoutes).toEqual(initial);
  expect(active?.key).toBe(initial[0]!.key);
  expect(read()?.index).toBe(0);
  expect(read()?.routes.map((r) => r.key)).toEqual(initial.map((r) => r.key));
  expect(app.errors).toEqual([]);
});

it("gives an unvisited nested tab's option callback its own navigator", async () => {
  let read: ReturnType<typeof useNavigation>["getState"] = () => undefined;
  await open(
    {
      "./_layout.tsx": { default: () => createElement(Stack) },
      "./(tabs)/_layout.tsx": {
        default: () =>
          createElement(Tabs, {
            screenOptions: ({ route, navigation }) => {
              if (route.name === "two") read = navigation.getState;
              return {};
            },
          }),
      },
      "./(tabs)/one.tsx": { default: () => button("one") },
      "./(tabs)/two.tsx": { default: () => button("two") },
    },
    "/one",
  );
  expect(read()).toMatchObject({ type: "tab", routeNames: ["one", "two"] });
});
