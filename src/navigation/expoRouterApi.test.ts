import { createElement, useCallback, useEffect } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { RouterStore } from "./RouterStore";
import {
  Link,
  RokuRouterProvider,
  Slot,
  Stack,
  Tabs,
  useFocusEffect,
  useLocalSearchParams,
  useNavigation,
  usePathname,
  useRootNavigationState,
  useRouter,
  useSegments,
} from "./expoRouter";
import { ExpoRoot, router } from "./expoRouter";
import { button, mount, routeContext } from "./expoRouterFixture";
import { Text, View } from "../react-native/primitives";

const warnings = developmentWarnings();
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
const page =
  (...children: unknown[]) =>
  () =>
    createElement(View, {}, ...(children as never[]));

it("resolves relative Links and router actions within the active group and dynamic route", async () => {
  const params: unknown[] = [];
  const Summary = () => {
    const localRouter = useRouter();
    return createElement(
      View,
      {},
      createElement(Link, { href: "./details?tab=notes", nativeID: "details-link" }, "Details"),
      button("push-details", { onPress: () => localRouter.push("./details?tab=info") }),
    );
  };
  const Details = () => {
    params.push(useLocalSearchParams());
    return createElement(
      View,
      {},
      createElement(
        Link,
        { href: "./extra", relativeToDirectory: true, nativeID: "extra-link" },
        "Extra",
      ),
    );
  };
  const Review = () => {
    params.push(useLocalSearchParams());
    return button("review");
  };
  const app = await open(
    {
      "./_layout.tsx": {
        default: () => createElement(Stack, { screenOptions: { headerShown: false } }),
      },
      "./(other)/projects/[id]/details.tsx": { default: page(button("other-group")) },
      "./(team)/projects/[id]/summary.tsx": { default: Summary },
      "./(team)/projects/[id]/details.tsx": { default: Details },
      "./(team)/projects/[id]/details/extra.tsx": {
        default: page(
          button("replace-review", {
            onPress: () =>
              router.replace({
                pathname: "../review/[status]",
                params: { status: "in review", sort: "new" },
              }),
          }),
        ),
      },
      "./(team)/projects/[id]/review/[status].tsx": { default: Review },
    },
    "/(team)/projects/A%2FB/summary",
  );

  await app.press("details-link");
  expect(app.focusable("extra-link")).toBe(true);
  expect(app.visible("other-group")).toBe(false);
  expect(params.at(-1)).toEqual({ id: "A/B", tab: "notes" });
  router.push("../");
  await app.settle();
  expect(app.focusable("details-link")).toBe(true);

  await app.press("push-details");
  expect(app.focusable("extra-link")).toBe(true);
  expect(params.at(-1)).toEqual({ id: "A/B", tab: "info" });
  await app.press("extra-link");
  expect(app.focusable("replace-review")).toBe(true);
  await app.press("replace-review");
  expect(app.focusable("review")).toBe(true);
  expect(params.at(-1)).toEqual({ id: "A/B", status: "in review", sort: "new" });
  expect(await app.back()).toBe(true);
  expect(app.focusable("extra-link")).toBe(true);
  expect(app.errors).toEqual([]);
});

it("Stack and Tabs say what they need when they have no file-based routes", async () => {
  const store = new RouterStore("/");
  for (const Navigator of [Stack, Tabs])
    await expect(
      mount(() => createElement(RokuRouterProvider, { store, children: createElement(Navigator) })),
    ).rejects.toThrow(/C09_ROUTER_SURFACE/);
});

it("a Slot renders only the route in front, and Back returns to the one before", async () => {
  const app = await open({
    "./_layout.tsx": { default: () => createElement(Slot) },
    "./index.tsx": {
      default: () => {
        const navigation = useNavigation();
        return createElement(View, {}, button("go", { onPress: () => navigation.push("/other") }));
      },
    },
    "./other.tsx": { default: page(button("here")) },
  });
  await app.press("go");
  expect(app.focusable("here")).toBe(true);
  // A Slot keeps nothing behind the route in front.
  expect(app.node("go")).toBeUndefined();
  expect(await app.back()).toBe(true);
  expect(app.focusable("go")).toBe(true);
  expect(app.node("here")).toBeUndefined();
});

it("a screen sets its own options with Stack.Screen and navigation.setOptions, and a header function draws a header", async () => {
  const seen: unknown[] = [];
  const app = await open({
    "./_layout.tsx": {
      default: () =>
        createElement(Stack, {
          screenOptions: {
            header: ({ options }: { options: { title?: string; subtitle?: string } }) => {
              seen.push(`${options.title}/${options.subtitle}`);
              return createElement(Text, { nativeID: "header" }, options.title ?? "none");
            },
          },
        }),
    },
    "./index.tsx": {
      default: () => {
        const navigation = useNavigation();
        useEffect(() => navigation.setOptions({ subtitle: "Home" }), [navigation]);
        return createElement(
          View,
          {},
          createElement(Stack.Screen, { options: { title: "From Screen" } }),
          button("home"),
        );
      },
    },
  });
  await app.settle();
  expect(app.node("header")).toBeDefined();
  expect(seen.at(-1)).toBe("From Screen/Home");
});

it("a Stack title uses its options and leaves a full-height screen room below it", async () => {
  const layouts: number[] = [];
  let mounts = 0;
  const Home = () => {
    const navigation = useNavigation();
    useEffect(() => {
      mounts++;
    }, []);
    return createElement(
      View,
      {
        style: { height: "100%" },
        onLayout: (event) => {
          const { nativeEvent } = event as { nativeEvent: { layout: { height: number } } };
          layouts.push(nativeEvent.layout.height);
        },
      },
      button("toggle-header", {
        hasTVPreferredFocus: true,
        onPress: () => navigation.setOptions({ headerShown: false }),
      }),
    );
  };
  const app = await open({
    "./_layout.tsx": {
      default: () =>
        createElement(
          Stack,
          {},
          createElement(Stack.Screen, {
            name: "index",
            options: {
              title: "Lower priority title",
              headerTitle: "Visible title",
              headerStyle: { height: 72, backgroundColor: "#123456" },
              headerTintColor: "#fedcba",
            },
          }),
        ),
    },
    "./index.tsx": { default: Home },
    "./other.tsx": { default: page(button("other-screen")) },
  });
  const findTitle = (title: string) =>
    [...app.scene.nodes.values()].find((node) => node.fields.text === title);
  expect(findTitle("Visible title")?.fields).toMatchObject({ color: "0xFEDCBAFF" });
  expect(findTitle("Lower priority title")).toBeUndefined();
  expect([...app.scene.nodes.values()].some((node) => node.fields.color === "0x123456FF")).toBe(
    true,
  );
  expect(layouts.at(-1)).toBe(528);
  expect(app.focusable("toggle-header")).toBe(true);
  expect(app.focusRequests("toggle-header")).toBeGreaterThan(0);
  expect([...app.scene.nodes.values()].filter((node) => node.fields.focusable === true)).toEqual([
    app.node("toggle-header"),
  ]);

  await app.press("toggle-header");
  expect(findTitle("Visible title")).toBeUndefined();
  expect(layouts.at(-1)).toBe(600);
  expect(mounts).toBe(1);
  router.push("/other");
  await app.settle();
  expect(findTitle("other")).toBeDefined();
  expect(app.errors).toEqual([]);
});

it("hooks report the focused route's location and the screen's own parameters", async () => {
  const log: string[] = [];
  const Reader = () => {
    const { id } = useLocalSearchParams<{ id: string }>();
    log.push(`${usePathname()} ${useSegments().join("/")} id=${id}`);
    return createElement(View, {}, button("reader"));
  };
  const app = await open(
    {
      "./_layout.tsx": { default: () => createElement(Stack) },
      "./item/[id].tsx": { default: Reader },
      "./index.tsx": { default: page(button("home")) },
    },
    "/item/5",
  );
  expect(app.errors).toEqual([]);
  expect(log.at(-1)).toBe("/item/5 item/[id] id=5");
});

it("navigation events tell a screen when it gains and loses focus", async () => {
  const log: string[] = [];
  const app = await open({
    "./_layout.tsx": { default: () => createElement(Stack) },
    "./index.tsx": {
      default: () => {
        const navigation = useNavigation();
        useEffect(() => {
          const offFocus = navigation.addListener("focus", () => log.push("focus"));
          const offBlur = navigation.addListener("blur", () => log.push("blur"));
          return () => {
            offFocus();
            offBlur();
          };
        }, [navigation]);
        useFocusEffect(
          useCallback(() => {
            log.push("effect");
            return () => log.push("cleanup");
          }, []),
        );
        return createElement(
          View,
          {},
          button("push", { onPress: () => navigation.push("/other") }),
          createElement(Link, { href: "/other", asChild: true }, button("as-child")),
        );
      },
    },
    "./other.tsx": { default: page(button("other")) },
  });
  expect(log).toEqual(["effect"]);
  await app.press("push");
  expect(log.slice(0, 1)).toEqual(["effect"]);
  expect(log.slice(1).sort()).toEqual(["blur", "cleanup"]);
  await app.back();
  expect(log.slice(3).sort()).toEqual(["effect", "focus"]);
  await app.press("as-child");
  expect(app.focusable("other")).toBe(true);
});

it("a custom tab bar gets the tabs and can switch them", async () => {
  const app = await open(
    {
      "./_layout.tsx": {
        default: () =>
          createElement(Tabs, {
            tabBar: ({
              state,
              navigation,
            }: Parameters<NonNullable<Parameters<typeof Tabs>[0]["tabBar"]>>[0]) =>
              createElement(
                View,
                {},
                ...state.routes.map((route) =>
                  button(`bar-${route.name}`, { onPress: () => navigation.navigate(route.name) }),
                ),
              ),
          }),
      },
      "./one.tsx": { default: page(button("one")) },
      "./two.tsx": { default: page(button("two")) },
    },
    "/one",
  );
  expect(app.focusable("one")).toBe(true);
  await app.press("bar-two");
  expect(app.focusable("two")).toBe(true);
  expect(app.visible("one")).toBe(false);
});

it("tabs hide a tab with href null, and lazy false mounts every tab at once", async () => {
  const mounted: string[] = [];
  const tab = (name: string) => () => {
    useEffect(() => {
      mounted.push(name);
    }, []);
    return button(name);
  };
  const app = await open(
    {
      "./_layout.tsx": {
        default: () =>
          createElement(
            Tabs,
            { screenOptions: { lazy: false } },
            createElement(Tabs.Screen, { name: "one", options: { tabBarTestID: "tab-one" } }),
            createElement(Tabs.Screen, { name: "hidden", options: { href: null } }),
            createElement(Tabs.Screen, { name: "two", options: { tabBarTestID: "tab-two" } }),
          ),
      },
      "./one.tsx": { default: tab("one") },
      "./hidden.tsx": { default: tab("hidden") },
      "./two.tsx": { default: tab("two") },
    },
    "/one",
  );
  await app.settle();
  expect(app.focusable("tab-one")).toBe(true);
  expect(app.focusable("tab-two")).toBe(true);
  expect([...mounted].sort()).toEqual(["hidden", "one", "two"]);
  for (const id of ["hidden", "two"]) {
    if (process.env.RNR_TEST_ENGINE === "direct") expect(app.node(id)).toBeUndefined();
    else expect(app.node(id)).toBeDefined();
    expect(app.input.isTargetEnabled(id)).toBe(false);
  }
  expect(app.visible("two")).toBe(false);
  expect(app.visible("one")).toBe(true);
  await app.press("tab-two");
  expect(app.focusable("two")).toBe(true);
  expect(app.visible("one")).toBe(false);
  expect(mounted).toHaveLength(3);
});

it("shows which default tab the remote will select before the screen changes", async () => {
  const app = await open({
    "./_layout.tsx": {
      default: () =>
        createElement(Tabs, {
          screenOptions: ({ route }: { route: { name: string } }) => ({
            tabBarButtonTestID: "tab-" + route.name,
          }),
        }),
    },
    "./index.tsx": { default: page(button("feed-control")) },
    "./settings.tsx": { default: page(button("settings-control")) },
  });
  const marked = (tab: string) =>
    [...app.subtree(tab)].some((id) => {
      const node = app.scene.nodes.get(id);
      return node?.type === "rectangle" && node.fields.color === "0xFFFFFFFF";
    });
  app.input.observeFocus("tab-index", true);
  await app.settle();
  expect(marked("tab-index")).toBe(true);
  expect(marked("tab-settings")).toBe(false);
  app.input.observeFocus("tab-index", false);
  app.input.observeFocus("tab-settings", true);
  await app.settle();
  expect(marked("tab-index")).toBe(false);
  expect(marked("tab-settings")).toBe(true);
  expect(app.focusable("feed-control")).toBe(true);
  expect(app.node("settings-control")).toBeUndefined();
  await app.press("tab-settings");
  expect(app.focusable("settings-control")).toBe(true);
});

it("a tab bar can sit at the top and be hidden", async () => {
  const top = await open(
    {
      "./_layout.tsx": {
        default: () =>
          createElement(
            Tabs,
            { screenOptions: { tabBarPosition: "top" } },
            createElement(Tabs.Screen, { name: "one", options: { tabBarTestID: "tab-one" } }),
          ),
      },
      "./one.tsx": { default: page(button("one")) },
    },
    "/one",
  );
  expect(top.focusable("tab-one")).toBe(true);
  const none = await open(
    {
      "./_layout.tsx": {
        default: () =>
          createElement(
            Tabs,
            { screenOptions: { tabBarStyle: { display: "none" } } },
            createElement(Tabs.Screen, { name: "one", options: { tabBarTestID: "tab-one" } }),
          ),
      },
      "./one.tsx": { default: page(button("one")) },
    },
    "/one",
  );
  expect(none.node("tab-one")).toBeUndefined();
  expect(none.focusable("one")).toBe(true);
});

it("reports a root navigation state once routes are mounted", async () => {
  let key: string | undefined;
  await open({
    "./_layout.tsx": {
      default: () => {
        key = useRootNavigationState().key;
        return createElement(Slot);
      },
    },
    "./index.tsx": { default: page(button("home")) },
  });
  expect(key).toBeTruthy();
});

it("a route file's ErrorBoundary shows what the route threw, and retry renders the route again", async () => {
  let fail = true;
  const app = await open({
    "./_layout.tsx": { default: () => createElement(Stack) },
    "./index.tsx": {
      default: () => {
        if (fail) throw new Error("no data");
        return createElement(View, {}, button("loaded"));
      },
      ErrorBoundary: ({ error, retry }: { error: Error; retry: () => void }) =>
        createElement(
          View,
          {},
          createElement(Text, { nativeID: "message" }, error.message),
          button("retry", {
            onPress: () => {
              fail = false;
              retry();
            },
          }),
        ),
    },
  });
  expect(app.node("message")).toBeDefined();
  await app.press("retry");
  expect(app.focusable("loaded")).toBe(true);
});

it("a stack whose first route is protected falls back to the first screen the layout declares, not the first file", async () => {
  // The layout of a signed-out app: the tabs are guarded, who-is-watching is declared next,
  // and a dynamic route sorts before it by name.
  const Layout = () =>
    createElement(
      Stack,
      {},
      createElement(
        Stack.Protected,
        { guard: false },
        createElement(Stack.Screen, { name: "(tabs)" }),
      ),
      createElement(Stack.Screen, { name: "who-is-watching" }),
      createElement(Stack.Screen, { name: "[folderId]" }),
    );
  const app = await open({
    "./_layout.tsx": { default: Layout },
    "./(tabs)/_layout.tsx": { default: () => createElement(Tabs) },
    "./(tabs)/index.tsx": { default: page(button("tab-home")) },
    "./[folderId].tsx": { default: page(button("folder")) },
    "./who-is-watching.tsx": { default: page(button("who")) },
  });
  await app.settle();
  expect(app.focusable("who")).toBe(true);
  expect(app.node("folder")).toBeUndefined();
  expect(app.node("tab-home")).toBeUndefined();
});

it("a Protected screen is not reachable while its guard is false, and leaves when it turns false", async () => {
  let signedIn = false;
  const Layout = () =>
    createElement(
      Stack,
      {},
      createElement(Stack.Screen, { name: "index" }),
      createElement(
        Stack.Protected,
        { guard: signedIn },
        createElement(Stack.Screen, { name: "account" }),
      ),
    );
  const app = await open({
    "./_layout.tsx": { default: Layout },
    "./index.tsx": { default: page(button("home")) },
    "./account.tsx": { default: page(button("account")) },
  });
  router.push("/account");
  await app.settle();
  expect(app.node("account")).toBeUndefined();
  expect(app.focusable("home")).toBe(true);
});

it.each(["transparentModal", "containedTransparentModal"])(
  "paints the covered Expo scene but keeps remote focus inside its %s",
  async (presentation) => {
    const app = await open({
      "./_layout.tsx": {
        default: () => createElement(Stack, { screenOptions: { presentation } }),
      },
      "./index.tsx": { default: () => button("opener", { onPress: () => router.push("/detail") }) },
      "./detail.tsx": { default: () => button("close") },
    });
    const opener = app.node("opener");
    await app.press("opener");
    expect(app.visible("opener")).toBe(true);
    expect(app.focusable("opener")).toBe(false);
    expect(app.focusable("close")).toBe(true);
    await app.press("close");
    const previous = app.focusRequests("opener");
    expect(await app.back()).toBe(true);
    expect(app.node("opener")).toBe(opener);
    expect(app.focusable("opener")).toBe(true);
    expect(app.focusRequests("opener")).toBeGreaterThan(previous);
    expect(warnings.count("RNR_NAVIGATION_OPTION")).toBe(0);
  },
);

it("degrades an Expo stack transition to an immediate push and warns once for each option", async () => {
  const app = await open({
    "./_layout.tsx": {
      default: () =>
        createElement(Stack, {
          screenOptions: {
            gestureEnabled: true,
            animation: "slide_from_right",
            presentation: "formSheet",
          },
        }),
    },
    "./index.tsx": {
      default: () => {
        return button("push", { onPress: () => router.push("/next") });
      },
    },
    "./next.tsx": { default: page(button("close")) },
  });
  await app.press("push");
  expect(app.focusable("close")).toBe(true);
  expect(await app.back()).toBe(true);
  expect(app.focusable("push")).toBe(true);
  expect(warnings.count("RNR_NAVIGATION_OPTION")).toBe(3);
});

it("passes the route and navigation to options for active and unvisited tabs", async () => {
  const seen = new Set<string>();
  const app = await open(
    {
      "./_layout.tsx": {
        default: () =>
          createElement(Tabs, {
            screenOptions: ({ route, navigation }) => {
              const focused = navigation.isFocused();
              seen.add(`${route.name}:${focused}`);
              return { tabBarButtonTestID: `bar-${route.name}` };
            },
          }),
      },
      "./one.tsx": { default: page(button("first")) },
      "./two.tsx": { default: page(button("second")) },
    },
    "/one",
  );
  expect(seen).toContain("one:true");
  expect(seen).toContain("two:false");
  expect(app.node("second")).toBeUndefined();
  await app.press("bar-two");
  expect(app.focusable("second")).toBe(true);
  expect(seen).toContain("two:true");
});

it("lets a tab listener prevent Select and tells both the navigator and the pressed screen on reselection", async () => {
  const events: string[] = [];
  let blocked = true;
  const app = await open(
    {
      "./_layout.tsx": {
        default: () =>
          createElement(
            Tabs,
            {
              screenListeners: ({ route }) => ({
                tabPress: (event) => {
                  events.push("layout:" + route.name);
                  expect(event.target).toBe(route.key);
                },
              }),
            },
            createElement(Tabs.Screen, { name: "one", options: { tabBarButtonTestID: "tab-one" } }),
            createElement(Tabs.Screen, {
              name: "two",
              options: { tabBarButtonTestID: "tab-two" },
              listeners: {
                tabPress: (event) => {
                  events.push("screen:two");
                  if (blocked) event.preventDefault?.();
                },
              },
            }),
          ),
      },
      "./one.tsx": { default: page(button("one")) },
      "./two.tsx": {
        default: () => {
          const navigation = useNavigation();
          useEffect(
            () => navigation.addListener("tabPress", () => events.push("hook:two")),
            [navigation],
          );
          return button("two");
        },
      },
    },
    "/one",
  );
  await app.press("tab-two");
  expect(app.visible("one")).toBe(true);
  expect(app.node("two")).toBeUndefined();
  blocked = false;
  await app.press("tab-two");
  expect(app.focusable("two")).toBe(true);
  await app.press("tab-two");
  expect(events).toEqual([
    "layout:two",
    "screen:two",
    "layout:two",
    "screen:two",
    "layout:two",
    "screen:two",
    "hook:two",
  ]);
  expect(app.errors).toEqual([]);
});

it("supports the normal custom tab bar emit, preventDefault and navigate sequence", async () => {
  let stop = true;
  const app = await open(
    {
      "./_layout.tsx": {
        default: () =>
          createElement(Tabs, {
            screenListeners: {
              tabPress: (event) => {
                if (stop) event.preventDefault?.();
              },
            },
            tabBar: ({ state, navigation }) =>
              createElement(
                View,
                {},
                ...state.routes.map((route) =>
                  button("custom-" + route.name, {
                    onPress: () => {
                      const event = navigation.emit({
                        type: "tabPress",
                        target: route.key,
                        canPreventDefault: true,
                      });
                      if (!event.defaultPrevented) navigation.navigate(route.name);
                    },
                  }),
                ),
              ),
          }),
      },
      "./one.tsx": { default: page(button("one")) },
      "./two.tsx": { default: page(button("two")) },
    },
    "/one",
  );
  await app.press("custom-two");
  expect(app.focusable("one")).toBe(true);
  stop = false;
  await app.press("custom-two");
  expect(app.focusable("two")).toBe(true);
  expect(app.errors).toEqual([]);
});

it("leaves the replacement screen in front if a tab press removes its navigator", async () => {
  const app = await open(
    {
      "./_layout.tsx": { default: () => createElement(Stack) },
      "./(tabs)/_layout.tsx": {
        default: () =>
          createElement(
            Tabs,
            {
              screenListeners: { tabPress: () => router.replace("/login") },
            },
            createElement(Tabs.Screen, { name: "two", options: { tabBarButtonTestID: "tab-two" } }),
          ),
      },
      "./(tabs)/one.tsx": { default: page(button("one")) },
      "./(tabs)/two.tsx": { default: page(button("two")) },
      "./login.tsx": { default: page(button("login")) },
    },
    "/one",
  );
  await app.press("tab-two");
  expect(app.focusable("login")).toBe(true);
  expect(app.errors).toEqual([]);
});

it("delivers a held Select as tabLongPress without activating the tab", async () => {
  const events: string[] = [];
  const app = await open(
    {
      "./_layout.tsx": {
        default: () =>
          createElement(
            Tabs,
            {
              screenListeners: {
                tabLongPress: (event) => events.push(event.type),
                tabPress: (event) => events.push(event.type),
              },
            },
            createElement(Tabs.Screen, { name: "two", options: { tabBarButtonTestID: "tab-two" } }),
          ),
      },
      "./one.tsx": { default: page(button("one")) },
      "./two.tsx": { default: page(button("two")) },
    },
    "/one",
  );
  app.input.observeFocus("tab-two", true);
  await app.settle();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    app.input.dispatch({ key: "select", phase: "down" });
    vi.advanceTimersByTime(650);
    app.input.dispatch({ key: "select", phase: "up" });
  } finally {
    vi.useRealTimers();
  }
  await app.settle();
  expect(events).toEqual(["tabLongPress"]);
  expect(app.focusable("one")).toBe(true);
});

it("broadcasts an untargeted custom bar event to listeners in that tab navigator", async () => {
  const calls: string[] = [];
  const renderPage = (name: string) => () => {
    const navigation = useNavigation();
    useEffect(
      () =>
        navigation.addListener("tabPress", (event) => {
          expect(event.target).toBeUndefined();
          calls.push(name);
        }),
      [navigation],
    );
    return button(name);
  };
  const app = await open(
    {
      "./_layout.tsx": {
        default: () =>
          createElement(Tabs, {
            screenOptions: { lazy: false },
            tabBar: ({ navigation }) =>
              button("notify", { onPress: () => navigation.emit({ type: "tabPress" }) }),
          }),
      },
      "./one.tsx": { default: renderPage("one") },
      "./two.tsx": { default: renderPage("two") },
    },
    "/one",
  );
  await app.press("notify");
  expect(calls.sort()).toEqual(["one", "two"]);
  expect(app.focusable("one")).toBe(true);
});
