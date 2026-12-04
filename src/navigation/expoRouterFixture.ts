import { createElement, useCallback, useEffect, useState } from "react";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { recordingRasters } from "../react-native/incrementalCommit.fixture";
import { NativeInput } from "../react-native/NativeInput";
import { Pressable, Text, View } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import {
  ExpoRoot,
  Link,
  Redirect,
  Stack,
  Tabs,
  useFocusEffect,
  useIsFocused,
  useLocalSearchParams,
  useRouter,
  type RouteContext,
} from "./expoRouter";

/** A route context built from components, as `require.context` gives modules. */
export function routeContext(modules: Record<string, unknown>): RouteContext {
  const context = ((key: string) => modules[key]) as RouteContext;
  context.keys = () => Object.keys(modules);
  return context;
}

/** The text provider of a device host, so the root keeps its field plan between
 * commits and a covered screen can stay as it was. */
const textProvider = (scene: RecordingSceneGraph) => ({
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
  fontAsset: () => "fixture:/regular.ttf",
  preparedFieldFont: () => scene.root,
  readRetainedFontLineHeight: () => 20,
});
const settleRoot = async (root: ReturnType<typeof createNativeRoot>) => {
  for (let index = 0; index < 6; index++) {
    await root.whenCommitted();
    root.flush();
  }
};

export const button = (id: string, props: object = {}) =>
  createElement(
    Pressable,
    { nativeID: id, style: { width: 100, height: 40 }, ...props },
    createElement(Text, {}, id),
  );

/** Mounts an element in a native root over a recording scene, with helpers to read
 * what is shown and to press controls the way the remote does. */
export async function mount(
  element: () => ReturnType<typeof createElement> | Promise<ReturnType<typeof createElement>>,
  system?: import("../react-native/NativeSystemState").NativeSystemState,
) {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput(),
    errors: Error[] = [];
  const rasters = recordingRasters();
  const root = createNativeRoot(scene, {
    input,
    system,
    viewport: { width: 800, height: 600 },
    graphics: { effects: true, composedMasks: true },
    textRaster: rasters.provider,
    text: textProvider(scene),
    onError: (error: Error) => {
      errors.push(error);
    },
  });
  root.render((await element()) as never);
  const settle = () => settleRoot(root);
  await settle();
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id);
  const visible = (id: string) => {
    if (!node(id)) return false;
    for (let entry = node(id)?.parent; entry; entry = entry.parent)
      if (entry.fields.visible === false) return false;
    return true;
  };
  const focusable = (id: string) => visible(id) && node(id)?.fields.focusable === true;
  /** The device reports the control as focused, then Select goes down and up. */
  const press = async (id: string) => {
    input.observeFocus(id, true);
    await settle();
    input.dispatch({ key: "select", phase: "down" });
    input.dispatch({ key: "select", phase: "up" });
    await settle();
  };
  const back = async () => {
    const handled = input.dispatch({ key: "back", phase: "down" });
    await settle();
    return handled;
  };
  const focusRequests = (id: string) =>
    scene.operations.filter(
      (operation) =>
        operation.field === "gainFocus" &&
        operation.value === true &&
        operation.node === node(id)?.id,
    ).length;
  /** Every node at or under the one with this id. */
  const subtree = (id: string): Set<number> => {
    const ids = new Set<number>();
    const walk = (entry: NonNullable<ReturnType<typeof node>>) => {
      ids.add(entry.id);
      for (const child of entry.children) walk(child);
    };
    const start = node(id);
    if (start) walk(start);
    return ids;
  };
  return {
    scene,
    input,
    errors,
    root,
    node,
    visible,
    focusable,
    press,
    back,
    settle,
    focusRequests,
    subtree,
    unmount: () => {
      root.unmount();
      input.dispose();
    },
  };
}

/** What a screen's effects did, in order: "focus detail 1", "blur detail 1". */
export const log: string[] = [];

/**
 * A small Expo Router app, as an app writes it:
 *
 *   app/_layout.tsx            Stack: (tabs), detail/[id]; initial route "index"
 *   app/index.tsx              the home screen with links to the others
 *   app/detail/[id].tsx        a detail screen that opens more detail screens
 *   app/(tabs)/_layout.tsx     Tabs: feed and settings
 *   app/(tabs)/feed.tsx        a counter, to show that a tab keeps its state
 *   app/(tabs)/settings.tsx
 *   app/gate.tsx               redirects to /detail/9
 */
export function sampleApp(
  options: {
    initialRouteName?: string;
    tabsBackBehavior?: "firstRoute" | "history" | "none";
    onIndexMount?: () => void;
  } = {},
) {
  const RootLayout = () =>
    createElement(
      Stack,
      { screenOptions: { headerShown: false } },
      createElement(Stack.Screen, { name: "index" }),
      createElement(Stack.Screen, { name: "(tabs)" }),
      createElement(Stack.Screen, { name: "detail/[id]", options: { title: "Detail" } }),
    );
  const Index = () => {
    const router = useRouter();
    useEffect(() => options.onIndexMount?.(), []);
    useFocusEffect(
      useCallback(() => {
        log.push("focus index");
        return () => log.push("blur index");
      }, []),
    );
    return createElement(
      View,
      {},
      button("open-1", { onPress: () => router.push("/detail/1") }),
      button("open-2", { onPress: () => router.push("/detail/2") }),
      button("open-feed", { onPress: () => router.push("/feed") }),
      button("open-gate", { onPress: () => router.push("/gate") }),
      button("open-probe", { onPress: () => router.push("/probe") }),
      createElement(Link, { href: "/detail/3", nativeID: "link-3" }, "Detail 3"),
    );
  };
  const Detail = () => {
    const router = useRouter(),
      { id } = useLocalSearchParams<{ id: string }>();
    useFocusEffect(
      useCallback(() => {
        log.push(`focus detail ${id}`);
        return () => log.push(`blur detail ${id}`);
      }, [id]),
    );
    const next = String(Number(id) + 10);
    return createElement(
      View,
      {},
      createElement(Text, { nativeID: `title-${id}` }, `Detail ${id}`),
      button(`next-${id}`, { onPress: () => router.push(`/detail/${next}`) }),
      button(`replace-${id}`, { onPress: () => router.replace(`/detail/${next}`) }),
      button(`back-${id}`, { onPress: () => router.back() }),
    );
  };
  // A screen that reads useIsFocused renders again when it is covered or revealed.
  const Probe = () => {
    const router = useRouter(),
      focused = useIsFocused();
    useEffect(() => {
      log.push(`isFocused probe ${focused}`);
    }, [focused]);
    return createElement(
      View,
      {},
      button("probe-next", { onPress: () => router.push("/detail/5") }),
    );
  };
  const TabsLayout = () =>
    createElement(
      Tabs,
      { screenOptions: { headerShown: false }, backBehavior: options.tabsBackBehavior },
      createElement(Tabs.Screen, {
        name: "feed",
        options: { title: "Feed", tabBarTestID: "tab-feed" },
      }),
      createElement(Tabs.Screen, {
        name: "settings",
        options: { title: "Settings", tabBarTestID: "tab-settings" },
      }),
    );
  const Feed = () => {
    const [count, setCount] = useState(0);
    return createElement(
      View,
      {},
      createElement(Text, { nativeID: `count-${count}` }, `Count ${count}`),
      button("inc", { onPress: () => setCount((value) => value + 1) }),
      button("feed-card"),
    );
  };
  const Settings = () => createElement(View, {}, button("setting-1"), button("setting-2"));
  const Gate = () => createElement(Redirect, { href: "/detail/9" });
  const modules: Record<string, unknown> = {
    "./_layout.tsx": {
      default: RootLayout,
      unstable_settings: options.initialRouteName
        ? { initialRouteName: options.initialRouteName }
        : undefined,
    },
    "./index.tsx": { default: Index },
    "./detail/[id].tsx": { default: Detail },
    "./(tabs)/_layout.tsx": { default: TabsLayout },
    "./(tabs)/feed.tsx": { default: Feed },
    "./(tabs)/settings.tsx": { default: Settings },
    "./gate.tsx": { default: Gate },
    "./probe.tsx": { default: Probe },
  };
  return routeContext(modules);
}

export async function mountApp(location = "/", appOptions: Parameters<typeof sampleApp>[0] = {}) {
  log.length = 0;
  const context = sampleApp(appOptions);
  return mount(() => createElement(ExpoRoot, { context, location }));
}
