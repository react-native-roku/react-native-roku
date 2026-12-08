import { createElement, useCallback } from "react";
import { afterEach, expect, it } from "vitest";
import { ExpoRoot, Stack, Tabs } from "./expoRouter";
import * as main from "./expoRouter";
import { button, mount, routeContext } from "./expoRouterFixture";
import * as rn from "./expoRouterReactNavigation";
import { Badge, Icon, Label, NativeTabs, VectorIcon } from "./expoRouterNativeTabs";
import * as nativeTabsEntry from "./expoRouterNativeTabs";
import { developmentWarnings } from "../host/degrade.fixture";
import { Text, View } from "../react-native/primitives";

const apps: Array<{ unmount(): void }> = [];
afterEach(() => {
  for (const app of apps.splice(0)) app.unmount();
});
const warnings = developmentWarnings();
const open = async (modules: Record<string, unknown>, location = "/") => {
  const app = await mount(() =>
    createElement(ExpoRoot, { context: routeContext(modules), location }),
  );
  apps.push(app);
  return app;
};
const page =
  (...children: unknown[]) =>
  () =>
    createElement(View, {}, ...(children as never[]));

it("expo-router/react-navigation names the hooks, themes and actions apps import", () => {
  for (const name of [
    "useNavigation",
    "useRoute",
    "useFocusEffect",
    "useIsFocused",
    "useNavigationState",
    "useTheme",
    "ThemeProvider",
    "DarkTheme",
    "DefaultTheme",
    "useScrollToTop",
    "useRoutePath",
    "useLinkTo",
    "useLinkBuilder",
    "useLinkProps",
    "useLocale",
    "NavigationContainer",
    "createNavigationContainerRef",
    "CommonActions",
    "StackActions",
    "TabActions",
  ])
    expect(rn, name).toHaveProperty(name);
  expect(rn.DefaultTheme.dark).toBe(false);
  expect(rn.DarkTheme.dark).toBe(true);
  expect(rn.DarkTheme.colors.background).toBe("rgb(1, 1, 1)");
  expect(rn.CommonActions.goBack()).toEqual({ type: "GO_BACK" });
  expect(rn.StackActions.pop(2)).toEqual({ type: "POP", payload: { count: 2 } });
  expect(rn.TabActions.jumpTo("a").type).toBe("JUMP_TO");
  // The main entry exports the same hooks and the theme.
  expect(main.useRoute).toBe(rn.useRoute);
  expect(main.DarkTheme).toBe(rn.DarkTheme);
});

it("route files read the route, the theme and the path through expo-router/react-navigation", async () => {
  const seen: string[] = [];
  const Detail = () => {
    const route = rn.useRoute();
    const theme = rn.useTheme();
    const path = rn.useRoutePath();
    const linkTo = rn.useLinkTo();
    const builder = rn.useLinkBuilder();
    const navigation = rn.useNavigation();
    const focused = rn.useIsFocused();
    rn.useFocusEffect(
      useCallback(() => {
        seen.push("focus");
        return () => seen.push("blur");
      }, []),
    );
    seen.push(
      `${route.name} ${theme.dark} ${path} ${focused} ${builder.buildHref("a/b", { x: 1 })}`,
    );
    return createElement(
      View,
      {},
      button("link-to", { onPress: () => linkTo("/other") }),
      button("dispatch", { onPress: () => navigation.dispatch(builder.buildAction("/other")) }),
      createElement(rn.Text, { nativeID: "themed" }, "t"),
    );
  };
  const app = await open(
    {
      "./_layout.tsx": {
        default: () =>
          createElement(rn.ThemeProvider, { value: rn.DarkTheme }, createElement(Stack)),
      },
      "./detail.tsx": { default: Detail },
      "./other.tsx": { default: page(button("other")) },
    },
    "/detail",
  );
  expect(seen[0]).toBe("detail true /detail true /a/b?x=1");
  expect(seen).toContain("focus");
  expect(app.node("themed")).toBeDefined();
  await app.press("link-to");
  expect(app.focusable("other")).toBe(true);
  await app.back();
  await app.press("dispatch");
  expect(app.focusable("other")).toBe(true);
  expect(app.errors).toEqual([]);
});

it("useNavigationContainerRef reports the root state and current route, and fires state when a screen opens", async () => {
  const seen: Array<{ ready: boolean; route?: string; names?: readonly string[] }> = [];
  let states = 0;
  let ref: ReturnType<typeof rn.useNavigationContainerRef> | undefined;
  const Home = () => {
    ref = main.useNavigationContainerRef();
    const again = main.useNavigationContainerRef();
    seen.push({ ready: again.isReady(), route: again.getCurrentRoute()?.name });
    return createElement(
      View,
      {},
      button("open", { onPress: () => ref?.navigate("/detail") }),
      button("close", { onPress: () => ref?.goBack() }),
    );
  };
  const app = await open({
    "./_layout.tsx": { default: () => createElement(Stack) },
    "./index.tsx": { default: Home },
    "./detail.tsx": { default: page(button("detail-here")) },
  });
  expect(ref).toBeDefined();
  expect(ref?.isReady()).toBe(true);
  expect(seen[0]).toEqual({ ready: true, route: "index" });
  const before = ref?.getRootState();
  expect(before?.routes.map((route) => route.name)).toEqual(["index"]);
  // Reading twice gives the same object until the navigator changes.
  expect(ref?.getRootState()).toBe(before);
  const stop = ref?.addListener("state", () => {
    states++;
  });
  await app.press("open");
  expect(app.focusable("detail-here")).toBe(true);
  expect(states).toBeGreaterThan(0);
  expect(ref?.getRootState()).not.toBe(before);
  expect(ref?.getCurrentRoute()?.name).toBe("detail");
  expect(ref?.canGoBack()).toBe(true);
  stop?.();
  const after = states;
  await app.back();
  expect(states).toBe(after);
  // Events other than "state" never fire and can still be removed.
  ref?.addListener("options", () => undefined)();
  expect(app.errors).toEqual([]);
});

it("a container ref made outside a component does nothing before routes are mounted", () => {
  const ref = rn.createNavigationContainerRef();
  expect(ref.isReady()).toBe(false);
  expect(ref.getRootState()).toBeUndefined();
  expect(ref.getCurrentRoute()).toBeUndefined();
  expect(ref.canGoBack()).toBe(false);
  expect(() => ref.navigate("/x")).not.toThrow();
  expect(ref.addListener("state", () => undefined)()).toBeUndefined();
});

it("useHeaderHeight is 0 because no native header is drawn", async () => {
  const heights: number[] = [];
  const Page = () => {
    heights.push(rn.useHeaderHeight());
    return createElement(View, {});
  };
  await open({
    "./_layout.tsx": { default: () => createElement(Stack) },
    "./index.tsx": { default: Page },
  });
  expect(heights[0]).toBe(0);
});

it("a theme falls back to the light default outside any provider", () => {
  expect(rn.DefaultTheme.colors.primary).toBe("rgb(0, 122, 255)");
});

it("a navigation action created by StackActions or TabActions is carried out by dispatch", async () => {
  const Tab = () => {
    const navigation = rn.useNavigation();
    return createElement(
      View,
      {},
      button("jump-two", { onPress: () => navigation.dispatch(rn.TabActions.jumpTo("two")) }),
      button("pop", { onPress: () => navigation.dispatch(rn.StackActions.pop()) }),
    );
  };
  const app = await open(
    {
      "./_layout.tsx": { default: () => createElement(Tabs) },
      "./one.tsx": { default: Tab },
      "./two.tsx": { default: page(button("two-here")) },
    },
    "/one",
  );
  await app.press("jump-two");
  expect(app.focusable("two-here")).toBe(true);
  expect(app.visible("jump-two")).toBe(false);
});

it("NativeTabs draws a tab per trigger with its label, icon source and badge", async () => {
  const icon = { uri: "pkg:/images/home.png" };
  const app = await open(
    {
      "./_layout.tsx": {
        default: () =>
          createElement(
            NativeTabs,
            { tintColor: "#ff0000", backgroundColor: "#101010", blurEffect: "dark" },
            createElement(
              NativeTabs.Trigger,
              { name: "one", testID: "tab-one" },
              createElement(NativeTabs.Trigger.Label, {}, "First"),
              createElement(NativeTabs.Trigger.Icon, { src: icon, sf: "house" }),
              createElement(NativeTabs.Trigger.Badge, {}, "3"),
            ),
            createElement(
              NativeTabs.Trigger,
              { name: "two", testID: "tab-two" },
              createElement(Label, {}, "Second"),
              createElement(Icon, { sf: "gear" }),
            ),
            createElement(NativeTabs.Trigger, { name: "hidden", hidden: true }),
          ),
      },
      "./one.tsx": { default: page(button("one")) },
      "./two.tsx": { default: page(button("two")) },
      "./hidden.tsx": { default: page(button("hidden")) },
    },
    "/one",
  );
  expect(app.focusable("tab-one")).toBe(true);
  expect(app.focusable("tab-two")).toBe(true);
  expect(app.node("tab-hidden")).toBeUndefined();
  const texts = [...app.scene.nodes.values()].map((node) => String(node.fields.text ?? ""));
  expect(texts).toContain("First");
  expect(texts).toContain("Second");
  expect(texts).toContain("3");
  // The icon source became an image.
  expect(
    [...app.scene.nodes.values()].some((node) =>
      String(node.fields.uri ?? "").includes("home.png"),
    ),
  ).toBe(true);
  await app.press("tab-two");
  expect(app.focusable("two")).toBe(true);
  expect(app.visible("one")).toBe(false);
  // Native-only options (blurEffect) and symbol-only icons warn once each kind.
  const messages = warnings.all();
  expect(messages.filter((m) => m.includes("blurEffect"))).toHaveLength(1);
  expect(messages.filter((m) => m.includes("sf, xcasset, drawable or md"))).toHaveLength(1);
  expect(app.errors).toEqual([]);
});

it("NativeTabs mirrors the expo-router/unstable-native-tabs exports", () => {
  expect(Object.keys(nativeTabsEntry).sort()).toEqual(
    expect.arrayContaining([
      "Badge",
      "Icon",
      "Label",
      "NativeTabTrigger",
      "NativeTabs",
      "VectorIcon",
    ]),
  );
  expect(NativeTabs.Trigger.Label).toBe(Label);
  expect(NativeTabs.Trigger.Icon).toBe(Icon);
  expect(NativeTabs.Trigger.Badge).toBe(Badge);
  expect(NativeTabs.Trigger.VectorIcon).toBe(VectorIcon);
  expect(NativeTabs.BottomAccessory.usePlacement()).toBe("regular");
  expect(Text).toBeDefined();
});

it("NavigationContainer from expo-router/react-navigation draws its children and warns once", async () => {
  const app = await open({
    "./_layout.tsx": {
      default: () =>
        createElement(
          rn.NavigationContainer,
          {},
          createElement(rn.NavigationIndependentTree, {}, createElement(Stack)),
        ),
    },
    "./index.tsx": { default: page(button("home")) },
  });
  expect(app.focusable("home")).toBe(true);
  expect(warnings.count("C32_PLATFORM_API")).toBe(2);
  expect(warnings.all().filter((line) => line.includes("NavigationContainer"))).toHaveLength(1);
  expect(app.errors).toEqual([]);
});

it("delivers NativeTabs screenListeners on first selection and reselection", async () => {
  const events: { type: string; target?: string; data?: unknown; preventDefault?: () => void }[] =
    [];
  const app = await open(
    {
      "./_layout.tsx": {
        default: () =>
          createElement(
            NativeTabs,
            {
              screenListeners: { tabPress: (event) => events.push(event) },
            },
            createElement(NativeTabs.Trigger, { name: "one", testID: "native-one" }),
            createElement(NativeTabs.Trigger, { name: "two", testID: "native-two" }),
          ),
      },
      "./one.tsx": { default: page(button("one")) },
      "./two.tsx": { default: page(button("two")) },
    },
    "/one",
  );
  await app.press("native-two");
  expect(app.focusable("two")).toBe(true);
  await app.press("native-two");
  expect(events).toHaveLength(2);
  expect(events[0]?.target).toBeTruthy();
  expect(events[0]).toMatchObject({
    type: "tabPress",
    data: { __internalTabsType: "native", isPrevented: false },
  });
  expect(events[1]?.target).toBe(events[0]?.target);
  expect(events[1]?.preventDefault).toBeUndefined();
});

it("a container ref uncovers a retained tab by its public root key", async () => {
  const ref = rn.createNavigationContainerRef();
  const app = await open({
    "./_layout.tsx": { default: () => createElement(Stack) },
    "./(tabs)/_layout.tsx": { default: () => createElement(Tabs) },
    "./(tabs)/index.tsx": {
      default: () => button("opener", { onPress: () => ref.navigate("/folder") }),
    },
    "./folder.tsx": {
      default: () =>
        button("unwind", {
          onPress: () =>
            ref.dispatch({
              ...rn.StackActions.popTo("(tabs)", undefined, { merge: true }),
              target: ref.getRootState()?.key,
            }),
        }),
    },
  });
  const opener = app.node("opener");
  const original = ref.getCurrentRoute()?.key;
  await app.press("opener");
  expect(app.focusable("unwind")).toBe(true);
  await app.press("unwind");
  expect(app.focusable("opener")).toBe(true);
  expect(app.node("opener")).toBe(opener);
  expect(ref.getCurrentRoute()?.key).toBe(original);
  expect(app.errors).toEqual([]);
});
