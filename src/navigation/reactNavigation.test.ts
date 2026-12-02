import { createElement, useCallback, useRef, type ComponentType } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { NativeInput } from "../react-native/NativeInput";
import { Pressable, Text, View } from "../react-native/primitives";
import type { NativeViewHandle } from "../react-native/nativeViewHandle";
import { installNativeAnimationFrames } from "../services/nativeTimers";
import { developmentWarnings } from "../host/degrade.fixture";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";

// A real React Navigation container and native stack, run through the Roku
// adapters. The libraries read the screen size when they load, so they are
// imported after a root exists, as an application's modules are on a device.
// vitest.config.ts takes the same React Native variants of React Navigation's
// platform files that the Roku build takes.

const warnings = developmentWarnings();

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
};
const settle = async (root: ReturnType<typeof createNativeRoot>) => {
  for (let index = 0; index < 6; index++) {
    await root.whenCommitted();
    root.flush();
  }
};
const cleanups: Array<() => void> = [];
afterEach(() => {
  try {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  } finally {
    vi.useRealTimers();
  }
});

type Navigation = {
  navigate(name: string, params?: object): void;
  goBack(): void;
  canGoBack(): boolean;
};
const button = (id: string, props: object = {}) =>
  createElement(
    Pressable,
    { nativeID: id, style: { width: 100, height: 40 }, ...props },
    createElement(Text, {}, id),
  );

async function setup(
  screens: (libraries: {
    useFocusEffect(effect: () => void): void;
  }) => Record<string, ComponentType<{ navigation: Navigation; route: { params?: any } }>>,
  options: { screenOptions?: object; controlFocusTimers?: boolean } = {},
) {
  // Install the native host before replacing its timers. Vitest then restores the host disposers.
  installNativeAnimationFrames();
  if (options.controlFocusTimers) vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const scene = new RecordingSceneGraph(),
    input = new NativeInput(),
    errors: Error[] = [];
  const root = createNativeRoot(scene, {
    input,
    text,
    viewport: { width: 800, height: 600 },
    onError: (error: Error) => {
      errors.push(error);
    },
  });
  cleanups.push(() => {
    root.unmount();
    input.dispose();
  });
  const navigation = await import("@react-navigation/native");
  const { useFocusEffect } = navigation;
  // The test builds elements dynamically, so the library's strict child types
  // are loosened here.
  const NavigationContainer = navigation.NavigationContainer as ComponentType<any>;
  const { createNativeStackNavigator } = await import("@react-navigation/native-stack");
  const Stack = createNativeStackNavigator() as unknown as {
    Navigator: ComponentType<any>;
    Screen: ComponentType<any>;
  };
  const components = screens({ useFocusEffect });
  root.render(
    createElement(
      NavigationContainer,
      {},
      createElement(
        Stack.Navigator,
        { screenOptions: { headerShown: false, ...options.screenOptions } },
        ...Object.entries(components).map(([name, component]) =>
          createElement(Stack.Screen, { key: name, name, component: component as never }),
        ),
      ),
    ),
  );
  await settle(root);
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id);
  const visible = (id: string) => {
    if (!node(id)) return false;
    for (let entry = node(id)?.parent; entry; entry = entry.parent)
      if (entry.fields.visible === false) return false;
    return true;
  };
  const focusable = (id: string) => visible(id) && node(id)?.fields.focusable === true;
  const press = async (id: string) => {
    input.observeFocus(id, true);
    await settle(root);
    input.dispatch({ key: "select", phase: "down" });
    input.dispatch({ key: "select", phase: "up" });
    await settle(root);
  };
  const back = async () => {
    const handled = input.dispatch({ key: "back", phase: "down" });
    await settle(root);
    return handled;
  };
  const focusRequests = (id: string) =>
    scene.operations.filter(
      (operation) =>
        operation.field === "gainFocus" &&
        operation.value === true &&
        operation.node === node(id)?.id,
    ).length;
  return {
    scene,
    input,
    errors,
    node,
    visible,
    focusable,
    press,
    back,
    settle: () => settle(root),
    async recoverFocus() {
      await settle(root);
      await vi.runOnlyPendingTimersAsync();
      await settle(root);
    },
    focusRequests,
  };
}

it("shows only the top screen and pops it with the remote Back key", async () => {
  const app = await setup(() => ({
    Home: ({ navigation }) =>
      createElement(
        View,
        {},
        button("open-1", { onPress: () => navigation.navigate("Details", { id: 1 }) }),
        button("open-2", { onPress: () => navigation.navigate("Details", { id: 2 }) }),
      ),
    Details: ({ navigation, route }) =>
      createElement(
        View,
        {},
        createElement(Text, { nativeID: `title-${route.params.id}` }, `Details ${route.params.id}`),
        button("further", { onPress: () => navigation.navigate("More") }),
      ),
    More: () => createElement(View, {}, button("last")),
  }));
  expect(app.errors).toEqual([]);
  expect(app.focusable("open-1")).toBe(true);
  expect(app.focusable("open-2")).toBe(true);
  expect(app.node("further")).toBeUndefined();

  await app.press("open-2");
  expect(app.node("title-2")).toBeDefined();
  expect(app.focusable("further")).toBe(true);
  // The Home screen stays mounted but leaves the screen and remote focus.
  expect(app.node("open-1")).toBeDefined();
  expect(app.visible("open-1")).toBe(false);
  expect(app.focusable("open-1")).toBe(false);
  expect(app.focusable("open-2")).toBe(false);

  await app.press("further");
  expect(app.focusable("last")).toBe(true);
  expect(app.visible("further")).toBe(false);

  expect(await app.back()).toBe(true);
  expect(app.node("last")).toBeUndefined();
  expect(app.focusable("further")).toBe(true);
  expect(app.visible("open-1")).toBe(false);

  expect(await app.back()).toBe(true);
  expect(app.node("further")).toBeUndefined();
  expect(app.focusable("open-1")).toBe(true);
  expect(app.focusable("open-2")).toBe(true);

  // On the first screen Back is not handled, so the host leaves the app.
  expect(await app.back()).toBe(false);
  expect(app.errors).toEqual([]);
});

it("pops from a button with goBack", async () => {
  const app = await setup(() => ({
    Home: ({ navigation }) =>
      createElement(View, {}, button("open", { onPress: () => navigation.navigate("Details") })),
    Details: ({ navigation }) =>
      createElement(View, {}, button("close", { onPress: () => navigation.goBack() })),
  }));
  await app.press("open");
  expect(app.focusable("close")).toBe(true);
  await app.press("close");
  expect(app.node("close")).toBeUndefined();
  expect(app.focusable("open")).toBe(true);
});

it("moves focus into a new screen that asks for it", async () => {
  const app = await setup(() => ({
    Home: ({ navigation }) =>
      createElement(View, {}, button("open", { onPress: () => navigation.navigate("Details") })),
    Details: () =>
      createElement(View, {}, button("first"), button("wanted", { hasTVPreferredFocus: true })),
  }));
  expect(app.focusRequests("wanted")).toBe(0);
  await app.press("open");
  expect(app.focusRequests("wanted")).toBe(1);
  expect(app.focusRequests("first")).toBe(0);
});

it("returns focus to the opener after Back when the screen asks for it on focus", async () => {
  const app = await setup(({ useFocusEffect }) => ({
    Home: function Home({ navigation }) {
      // The recipe from the porting guide: remember the control that opened
      // the next screen, and focus it again when this screen is shown.
      const opener = useRef<NativeViewHandle>(null);
      useFocusEffect(
        useCallback(() => {
          opener.current?.requestTVFocus();
        }, []),
      );
      return createElement(
        View,
        {},
        button("open", { ref: opener, onPress: () => navigation.navigate("Details") }),
      );
    },
    Details: () => createElement(View, {}, button("wanted", { hasTVPreferredFocus: true })),
  }));
  const initial = app.focusRequests("open");
  await app.press("open");
  expect(app.focusRequests("open")).toBe(initial);
  expect(await app.back()).toBe(true);
  expect(app.focusRequests("open")).toBe(initial + 1);
  expect(app.errors).toEqual([]);
});

it("takes no document or browser history path", async () => {
  // These fail with ReferenceError in a host without a browser when the build
  // takes the portable variants of the platform files.
  const app = await setup(() => ({
    Home: () => createElement(View, {}, button("home")),
  }));
  expect(app.errors).toEqual([]);
  expect(app.focusable("home")).toBe(true);
});

it("keeps focus on screens with no focus code: the new screen's first control, then the opener", async () => {
  const app = await setup(
    () => ({
      Home: ({ navigation }) =>
        createElement(
          View,
          {},
          button("item-1", { onPress: () => navigation.navigate("Details", { id: 1 }) }),
          button("item-2", { onPress: () => navigation.navigate("Details", { id: 2 }) }),
        ),
      Details: ({ navigation }) =>
        createElement(
          View,
          {},
          button("more", {}),
          button("go-back", { onPress: () => navigation.goBack() }),
        ),
    }),
    { controlFocusTimers: true },
  );
  await app.recoverFocus();
  expect(app.errors).toEqual([]);
  expect(app.focusRequests("item-1")).toBe(1);
  // The device reports each focus it was asked for; the user then moves down.
  app.input.observeFocus("item-1", true);
  await app.settle();
  await app.press("item-2");
  await app.recoverFocus();
  expect(app.focusable("more")).toBe(true);
  expect(app.focusRequests("more")).toBe(1);
  app.input.observeFocus("more", true);
  await app.settle();
  expect(await app.back()).toBe(true);
  await app.recoverFocus();
  expect(app.focusable("item-2")).toBe(true);
  expect(app.focusRequests("item-2")).toBe(1);
});

it(
  "pushes 30 screens deep, browsing each, and back, returning focus to each opener and leaving no nodes behind",
  { timeout: 600_000 },
  async () => {
    type Push = Navigation & { push(name: string, params: object): void };
    const app = await setup(
      () => ({
        Screen: ({ navigation, route }) => {
          const depth: number = route.params?.depth ?? 0;
          // A screen with a title, a row of cards and the card that opens the next one.
          return createElement(
            View,
            {},
            createElement(Text, {}, `Depth ${depth}`),
            ...Array.from({ length: 6 }, (_, index) => button(`d${depth}-card-${index}`)),
            button(`d${depth}-open`, {
              onPress: () => (navigation as Push).push("Screen", { depth: depth + 1 }),
            }),
          );
        },
      }),
      { controlFocusTimers: true },
    );
    await app.recoverFocus();
    const baseline = app.scene.nodes.size;
    const sizes: number[] = [];
    for (let depth = 0; depth < 30; depth++) {
      // The device reports the focus each new screen asked for; the viewer moves
      // across every card, then opens the next screen.
      for (let card = 0; card < 6; card++) {
        app.input.observeFocus(`d${depth}-card-${card}`, true);
        await app.settle();
      }
      await app.press(`d${depth}-open`);
      await app.recoverFocus();
      expect(app.visible(`d${depth + 1}-open`)).toBe(true);
      expect(app.visible(`d${depth}-open`)).toBe(false);
      sizes.push(app.scene.nodes.size);
    }
    // Pushed screens stay mounted under the top one, so the tree grows with depth.
    expect(sizes[29]).toBeGreaterThan(sizes[0]!);
    // The device reports the focus the top screen asked for, then the user goes back.
    app.input.observeFocus("d30-card-0", true);
    await app.settle();
    for (let depth = 30; depth > 0; depth--) {
      const opener = `d${depth - 1}-open`;
      expect(await app.back()).toBe(true);
      await app.recoverFocus();
      expect(app.node(`d${depth}-open`), `screen ${depth} is gone`).toBeUndefined();
      expect(app.focusable(opener), `${opener} is usable again`).toBe(true);
      // Focus goes back to the card that opened the screen, and the device reports it.
      expect(app.focusRequests(opener), `focus returns to ${opener}`).toBe(1);
      app.input.observeFocus(opener, true);
      await app.settle();
    }
    expect(app.scene.nodes.size).toBe(baseline);
    expect(app.errors).toEqual([]);
  },
);

it("changes screens and warns once for each unsupported native-stack option", async () => {
  const app = await setup(
    () => ({
      Home: ({ navigation }) => button("open", { onPress: () => navigation.navigate("Details") }),
      Details: () => button("detail"),
    }),
    { screenOptions: { gestureEnabled: true, animation: "fade", presentation: "formSheet" } },
  );
  await app.press("open");
  expect(app.focusable("detail")).toBe(true);
  expect(await app.back()).toBe(true);
  expect(app.focusable("open")).toBe(true);
  expect(warnings.count("RNR_NAVIGATION_OPTION")).toBe(3);
  expect(app.errors).toEqual([]);
});

it.each(["transparentModal", "containedTransparentModal"])(
  "keeps covered controls out of remote focus under a native-stack %s",
  async (presentation) => {
    const app = await setup(
      () => ({
        Shelf: ({ navigation }) => button("open", { onPress: () => navigation.navigate("Detail") }),
        Detail: () => button("detail"),
      }),
      { screenOptions: { presentation } },
    );
    const opener = app.node("open");
    await app.press("open");
    expect(app.focusable("detail")).toBe(true);
    expect(app.focusable("open")).toBe(false);
    expect(await app.back()).toBe(true);
    expect(app.node("open")).toBe(opener);
    expect(app.focusable("open")).toBe(true);
    expect(warnings.count("RNR_NAVIGATION_OPTION")).toBe(1);
  },
);
