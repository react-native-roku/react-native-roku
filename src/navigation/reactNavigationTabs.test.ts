import Module from "node:module";
import { createElement, memo, useRef, useState, type ComponentType } from "react";
import { afterEach, beforeAll, expect, it } from "vitest";
import { installNativeAnimationFrames } from "../services/nativeTimers";
import * as screens from "../react-native/screens";
import { Pressable, Text, View } from "../react-native/primitives";
import { button, mount } from "./expoRouterFixture";

// Bottom tabs and the native stack on the Roku adapters, with the screens that a push
// or another tab covered kept mounted. Bottom tabs finds react-native-screens with a
// `require` call that the Roku build resolves to this package's adapter; the same
// substitution is made here.

type Loose = ComponentType<any>;
const load = Module as unknown as {
  _load(request: string, ...rest: unknown[]): unknown;
};
const original = load._load;
beforeAll(() => {
  load._load = function (request: string, ...rest: unknown[]) {
    return request === "react-native-screens" ? screens : original.call(this, request, ...rest);
  };
});
/** A tab button the test can find: the library's own button props on a Pressable. */
const tabButton = (id: string) => (props: Record<string, unknown>) =>
  createElement(Pressable, {
    nativeID: id,
    onPress: props.onPress,
    onLongPress: props.onLongPress,
    accessibilityRole: "button",
    style: { width: 120, height: 40 },
    children: props.children,
  } as never);
const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

async function app(
  build: (libraries: {
    Tab: { Navigator: Loose; Screen: Loose };
    Stack: { Navigator: Loose; Screen: Loose };
    useIsFocused(): boolean;
    ref: { navigate(name: string, params?: object): void; goBack(): void };
    log: string[];
  }) => ComponentType,
) {
  installNativeAnimationFrames();
  const log: string[] = [];
  let ref: any;
  const mounted = await mount(async () => {
    const navigation = await import("@react-navigation/native");
    const { createBottomTabNavigator } = await import("@react-navigation/bottom-tabs");
    const { createNativeStackNavigator } = await import("@react-navigation/native-stack");
    ref = navigation.createNavigationContainerRef();
    const Root = build({
      Tab: createBottomTabNavigator() as never,
      Stack: createNativeStackNavigator() as never,
      useIsFocused: navigation.useIsFocused,
      ref,
      log,
    });
    return createElement(navigation.NavigationContainer as Loose, { ref }, createElement(Root));
  });
  cleanups.push(mounted.unmount);
  await mounted.settle();
  const writesBelow = (id: string, since: number) => {
    const ids = mounted.subtree(id);
    return mounted.scene.operations
      .slice(since)
      .filter(
        (operation) => ids.has(operation.node as number) && operation.node !== mounted.node(id)?.id,
      );
  };
  const go = async (action: () => void) => {
    action();
    await mounted.settle();
  };
  return { ...mounted, log, ref: ref as typeof ref, writesBelow, go };
}

it("bottom tabs keep every visited tab mounted, hidden and out of remote focus", async () => {
  const a = await app(({ Tab }) => {
    const Home = () => {
      const [count, setCount] = useState(0);
      return createElement(
        View,
        {},
        createElement(Text, { nativeID: `count-${count}` }, `Count ${count}`),
        button("inc", { onPress: () => setCount((value) => value + 1) }),
      );
    };
    const Settings = () => createElement(View, {}, button("setting"));
    return () =>
      createElement(
        Tab.Navigator,
        { screenOptions: { headerShown: false } },
        createElement(Tab.Screen, {
          name: "Home",
          component: Home,
          options: { tabBarButton: tabButton("tab-home") },
        }),
        createElement(Tab.Screen, {
          name: "Settings",
          component: Settings,
          options: { tabBarButton: tabButton("tab-settings") },
        }),
      );
  });
  expect(a.errors).toEqual([]);
  expect(a.focusable("inc")).toBe(true);
  expect(a.node("setting")).toBeUndefined();
  expect(a.focusable("tab-settings")).toBe(true);

  await a.press("inc");
  await a.press("inc");
  expect(a.node("count-2")).toBeDefined();
  await a.press("tab-settings");
  expect(a.focusable("setting")).toBe(true);
  expect(a.node("count-2")).toBeDefined();
  expect(a.visible("inc")).toBe(false);
  expect(a.focusable("inc")).toBe(false);

  await a.press("tab-home");
  expect(a.focusable("inc")).toBe(true);
  expect(a.node("count-2")).toBeDefined();
  expect(a.visible("setting")).toBe(false);
  expect(a.focusable("setting")).toBe(false);
  expect(a.errors).toEqual([]);
});

it("a tab that was covered is revealed without creating or removing a node", async () => {
  const a = await app(({ Tab }) => {
    const Home = memo(() => createElement(View, {}, button("home-a"), button("home-b")));
    const Settings = memo(() => createElement(View, {}, button("setting")));
    return () =>
      createElement(
        Tab.Navigator,
        { screenOptions: { headerShown: false } },
        createElement(Tab.Screen, { name: "Home", component: Home }),
        createElement(Tab.Screen, { name: "Settings", component: Settings }),
      );
  });
  await a.go(() => a.ref.navigate("Settings"));
  expect(a.focusable("setting")).toBe(true);
  expect(a.visible("home-a")).toBe(false);
  const nodes = a.scene.nodes.size,
    before = a.scene.operations.length;
  await a.go(() => a.ref.navigate("Home"));
  expect(a.focusable("home-a")).toBe(true);
  expect(a.scene.nodes.size).toBe(nodes);
  // React Navigation renders its own wrappers around a screen again on every change of
  // state, so a revealed tab is planned in full, but no node is made or dropped.
  expect(
    a.scene.operations
      .slice(before)
      .filter((operation) => operation.operation === "create" || operation.operation === "remove"),
  ).toEqual([]);
});

it("Back goes from a tab to the first tab, and then out of the app", async () => {
  const a = await app(({ Tab }) => {
    const Home = () => createElement(View, {}, button("home"));
    const Settings = () => createElement(View, {}, button("setting"));
    return () =>
      createElement(
        Tab.Navigator,
        { screenOptions: { headerShown: false } },
        createElement(Tab.Screen, { name: "Home", component: Home }),
        createElement(Tab.Screen, { name: "Settings", component: Settings }),
      );
  });
  await a.go(() => a.ref.navigate("Settings"));
  expect(await a.back()).toBe(true);
  expect(a.focusable("home")).toBe(true);
  expect(a.visible("setting")).toBe(false);
  expect(await a.back()).toBe(false);
});

it("a stack inside a tab keeps what a push covered, per tab, and Back pops the stack before the tab", async () => {
  const a = await app(({ Tab, Stack }) => {
    const Feed = ({ navigation }: any) =>
      createElement(
        View,
        {},
        button("feed-open", { onPress: () => navigation.navigate("Detail") }),
      );
    const Detail = () => createElement(View, {}, button("detail-back"));
    const FeedStack = () =>
      createElement(
        Stack.Navigator,
        { screenOptions: { headerShown: false } },
        createElement(Stack.Screen, { name: "Feed", component: Feed }),
        createElement(Stack.Screen, { name: "Detail", component: Detail }),
      );
    const Settings = () => createElement(View, {}, button("setting"));
    return () =>
      createElement(
        Tab.Navigator,
        { screenOptions: { headerShown: false } },
        createElement(Tab.Screen, { name: "FeedTab", component: FeedStack }),
        createElement(Tab.Screen, { name: "Settings", component: Settings }),
      );
  });
  await a.press("feed-open");
  expect(a.focusable("detail-back")).toBe(true);
  expect(a.visible("feed-open")).toBe(false);
  await a.go(() => a.ref.navigate("Settings"));
  expect(a.focusable("setting")).toBe(true);
  expect(a.visible("detail-back")).toBe(false);
  // Back leaves Settings for the first tab, which still shows its pushed screen.
  expect(await a.back()).toBe(true);
  expect(a.focusable("detail-back")).toBe(true);
  expect(a.visible("setting")).toBe(false);
  // Back pops the stack in that tab.
  expect(await a.back()).toBe(true);
  expect(a.focusable("feed-open")).toBe(true);
  expect(a.node("detail-back")).toBeUndefined();
  expect(await a.back()).toBe(false);
});

it("useIsFocused is false in a covered stack screen and true again after Back, and Back returns focus to the opener", async () => {
  const a = await app(({ Stack, useIsFocused, log }) => {
    const Home = ({ navigation }: any) => {
      const focused = useIsFocused();
      const opener = useRef<{ requestTVFocus(): void } | null>(null);
      log.push(`home ${focused}`);
      return createElement(
        View,
        {},
        button("open", { ref: opener, onPress: () => navigation.navigate("Detail") }),
      );
    };
    const Detail = () => createElement(View, {}, button("detail-control"));
    return () =>
      createElement(
        Stack.Navigator,
        { screenOptions: { headerShown: false } },
        createElement(Stack.Screen, { name: "Home", component: Home }),
        createElement(Stack.Screen, { name: "Detail", component: Detail }),
      );
  });
  // Focus recovery runs a turn after the commit.
  const recovered = async () => {
    for (let turn = 0; turn < 3; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await a.settle();
    }
  };
  await a.press("open");
  await recovered();
  expect(a.log.at(-1)).toBe("home false");
  // The device reports the focus the new screen asked for, as it does for a viewer.
  a.input.observeFocus("detail-control", true);
  await a.settle();
  const requests = a.focusRequests("open");
  expect(await a.back()).toBe(true);
  await recovered();
  expect(a.log.at(-1)).toBe("home true");
  expect(a.focusRequests("open")).toBeGreaterThan(requests);
});
