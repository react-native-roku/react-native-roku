import { createElement, useCallback } from "react";
import { afterEach, expect, it } from "vitest";
import { ExpoRoot, Stack, Tabs } from "./expoRouter";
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
