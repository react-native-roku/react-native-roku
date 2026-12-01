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
