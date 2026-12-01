// `expo-router/react-navigation`: the React Navigation names that Expo Router
// re-exports (its own copy of `@react-navigation/native`'s and `elements`' API).
// Apps import hooks, themes and action creators from here. The hooks answer from this
// package's router, as `@react-navigation/native` does in an Expo Router build. A name
// that needs React Navigation's own navigators or containers (`createNavigatorFactory`,
// `BaseNavigationContainer`, `createStaticNavigation`) is not here; this router
// runs the app's files, not React Navigation.
import { createElement, useMemo, type ReactNode, type RefObject } from "react";
import { degraded } from "../host/degrade";
import { Pressable, Text as RokuText, View } from "../react-native/primitives";
import type { RouterLike } from "./NavigationStore";
import {
  Link as RouterLink,
  activeStore,
  useStore,
  useFocusEffect,
  useIsFocused,
  useNavigation,
  usePathname,
  useRouter,
  type Href,
} from "./routerContext";
import {
  readCurrentRoute,
  readRootState,
  useNavigationState,
  useRoute,
} from "./reactNavigationFacade";

export { useFocusEffect, useIsFocused, useNavigation, useNavigationState, useRoute };
import { useTheme } from "./expoRouterTheme";
export { DarkTheme, DefaultTheme, ThemeProvider, useTheme, type Theme } from "./expoRouterTheme";
export type { RokuNavigation as NavigationProp } from "./routerContext";

export type ParamListBase = Record<string, object | undefined>;
export interface RouteProp<_ParamList = ParamListBase, _RouteName = string> {
  readonly key: string;
  readonly name: string;
  readonly params: Readonly<Record<string, unknown>>;
}
export interface NavigationState {
  readonly key: string;
  readonly index: number;
  readonly routeNames: readonly string[];
  readonly routes: readonly RouteProp[];
  readonly type?: string;
  readonly stale?: false;
}

/** The path of the screen that is in front. */
export function useRoutePath(): string {
  return usePathname();
}

/** Scrolling to the top when the tab is pressed again needs a touch tab bar; a no-op here. */
export function useScrollToTop(_ref: RefObject<unknown>): void {}

/** Height of the header the screen draws. This router draws only a custom `header` option
 * (and leaves the space to the app), so the answer is 0. React Navigation throws outside a
 * screen with a header; an app that reads this has a header it lays out itself. */
export function useHeaderHeight(): number {
  return 0;
}

/** A function that opens a path. */
export function useLinkTo(): (href: string) => void {
  const open = useRouter();
  return (href) => open.navigate(href);
}

const query = (params: object | undefined) => {
  const pairs = Object.entries(params ?? {}).flatMap(([key, value]) =>
    value === undefined || value === null
      ? []
      : [`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`],
  );
  return pairs.length ? `?${pairs.join("&")}` : "";
};
/** `buildHref` names a route as a path and `buildAction` makes an action that opens one;
 * `navigation.dispatch` carries it out. */
export function useLinkBuilder() {
  return {
    buildHref: (name: string, params?: object): string =>
      `${name.startsWith("/") ? name : `/${name}`}${query(params)}`,
    buildAction: (href: string) => ({ type: "NAVIGATE", payload: { name: href, path: href } }),
  };
}
export function useBuildHref() {
  return useLinkBuilder().buildHref;
}
export function useBuildAction() {
  return useLinkBuilder().buildAction;
}
/** The props of a link: a path and what to do when it is pressed. */
export function useLinkProps({
  href,
  screen,
  params,
}: {
  href?: string;
  screen?: string;
  params?: object;
}) {
  const open = useRouter();
  const path = href ?? (screen ? `/${screen}${query(params)}` : undefined);
  return {
    href: path,
    role: "link" as const,
    onPress: () => {
      if (path !== undefined) open.navigate(path);
    },
  };
}
/** Text runs left to right on a Roku. */
export function useLocale(): { readonly direction: "ltr" } {
  return { direction: "ltr" };
}

/** `ExpoRoot` provides the container; rendering one yourself only draws its children. */
function passThrough(name: string) {
  const Component = ({ children }: { readonly children?: ReactNode }) => {
    degraded(
      "C32_PLATFORM_API",
      `${name} from expo-router/react-navigation only draws its children; ExpoRoot already provides the navigation container`,
      `react-navigation-${name}`,
    );
    return children as never;
  };
  Component.displayName = name;
  return Component;
}
export const NavigationContainer = passThrough("NavigationContainer");
export const NavigationIndependentTree = passThrough("NavigationIndependentTree");

/** The old `Link` of React Navigation: a path or a screen name, as `useLinkProps` takes. */
export function Link({
  href,
  screen,
  params,
  children,
  ...rest
}: {
  readonly href?: string;
  readonly screen?: string;
  readonly params?: object;
  readonly children?: ReactNode;
  readonly [key: string]: unknown;
}) {
  const path = href ?? (screen ? `/${screen}${query(params)}` : "/");
  return createElement(RouterLink, { ...rest, href: path as Href }, children);
}

type ContainerEvent = "state" | "options" | "__unsafe_action__" | "ready";
const containerActions = (
  store: RouterLike,
  action: { readonly type: string; readonly payload?: unknown },
) => {
  const payload = action.payload as { path?: unknown; name?: unknown } | undefined;
  const path = typeof payload?.path === "string" ? payload.path : payload?.name;
  if (action.type === "GO_BACK" || action.type === "POP") store.back();
  else if (action.type === "POP_TO_TOP") store.dismissAll();
  else if (typeof path === "string" && path.startsWith("/")) {
    if (action.type === "REPLACE") store.replace(path);
    else if (action.type === "PUSH") store.push(path);
    else store.navigate(path);
  }
};
/** What `NavigationContainerRef` answers, from whichever router `resolve` gives. */
function containerRef(resolve: () => RouterLike | undefined) {
  const ready = () => resolve() !== undefined;
  return {
    current: null as unknown,
    isReady: ready,
    navigate: (href: string) => resolve()?.navigate(href),
    goBack: () => resolve()?.back(),
    canGoBack: () => resolve()?.canGoBack() ?? false,
    dispatch: (action: { readonly type: string; readonly payload?: unknown }) => {
      const store = resolve();
      if (store) containerActions(store, action);
    },
    /** The state of the root navigator; the same object until it changes. */
    getRootState: () => {
      const store = resolve();
      return store ? readRootState(store) : undefined;
    },
    getState: () => {
      const store = resolve();
      return store ? readRootState(store) : undefined;
    },
    getCurrentRoute: () => {
      const store = resolve();
      return store ? readCurrentRoute(store) : undefined;
    },
    getCurrentOptions: () => undefined,
    getParent: () => undefined,
    /** `state` fires after every change of location. The other events never fire. */
    addListener: (type: ContainerEvent, listener: () => void): (() => void) => {
      const store = resolve();
      return type === "state" && store ? store.subscribe(listener) : () => undefined;
    },
    removeListener: (_type: ContainerEvent, _listener: () => void) => undefined,
    resetRoot: (_state?: unknown) => {
      degraded(
        "C32_PLATFORM_API",
        "resetRoot of the navigation container ref does nothing; use router.dismissAll and router.replace",
        "react-navigation-resetRoot",
      );
    },
  };
}
/** A ref to the navigation container: it navigates through the router once routes are mounted. */
export function createNavigationContainerRef() {
  return containerRef(activeStore);
}
/** The ref of the navigation container (`useNavigationContainerRef` of Expo Router). It is
 * the same object while the router is the same. */
export function useNavigationContainerRef() {
  const store = useStore();
  return useMemo(() => containerRef(() => store), [store]);
}

/** Action creators, as plain objects. `navigation.dispatch` carries out the ones that go
 * back, pop, jump to a tab, or open a path. */
export const CommonActions = Object.freeze({
  goBack: () => ({ type: "GO_BACK" }),
  navigate: (
    nameOrOptions: string | { name?: string; path?: string; params?: object },
    params?: object,
  ) =>
    typeof nameOrOptions === "string"
      ? { type: "NAVIGATE", payload: { name: nameOrOptions, params } }
      : { type: "NAVIGATE", payload: nameOrOptions },
  setParams: (params: object) => ({ type: "SET_PARAMS", payload: { params } }),
  reset: (state?: unknown) => ({ type: "RESET", payload: state }),
});
export const StackActions = Object.freeze({
  push: (name: string, params?: object) => ({ type: "PUSH", payload: { name, params } }),
  replace: (name: string, params?: object) => ({ type: "REPLACE", payload: { name, params } }),
  pop: (count = 1) => ({ type: "POP", payload: { count } }),
  popToTop: () => ({ type: "POP_TO_TOP" }),
  popTo: (name: string, params?: object) => ({ type: "POP_TO", payload: { name, params } }),
});
export const TabActions = Object.freeze({
  jumpTo: (name: string, params?: object) => ({ type: "JUMP_TO", payload: { name, params } }),
});

// Controls from React Navigation's `elements` that apps draw themselves: text and a
// background in the theme's colors, and the pressable.
export function Text(props: Record<string, unknown>) {
  const theme = useTheme();
  return createElement(RokuText, {
    ...props,
    style: [{ color: theme.colors.text }, props.style],
  } as never);
}
export function Background(props: Record<string, unknown>) {
  const theme = useTheme();
  return createElement(View, {
    ...props,
    style: [{ flex: 1, backgroundColor: theme.colors.background }, props.style],
  } as never);
}
export { Pressable as PlatformPressable };
