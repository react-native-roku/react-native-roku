import { warnOnce } from "../host/degrade";
import { holdLaunchComplete, releaseLaunchComplete } from "../application/launchComplete";
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from "react";
import { Pressable, Text } from "../react-native/primitives";
import type { NativeStyle } from "../react-native/styleSheet";
import { RokuHostError } from "../scene/sceneGraph.types";
import {
  NavigationStore,
  type FacadeState,
  type NavigationEvent,
  type NavigationAction,
  type RouteEvent,
  type RouterLike,
} from "./NavigationStore";
import type { RouteNode } from "./routeTree";
import type { RouteParams, RouterHref } from "./RouterStore";

export type Href = RouterHref;

const context = createContext<RouterLike | null>(null);
const registrations: Array<{ readonly store: RouterLike }> = [];
const required = () => {
  const store = registrations[registrations.length - 1]?.store;
  if (!store)
    throw new RokuHostError(
      "C09_ROUTER_HOST",
      "Expo navigation requires a mounted Roku router provider",
    );
  return store;
};
function createRouter(resolve: () => RouterLike) {
  return Object.freeze({
    push: (href: Href) => resolve().push(href),
    replace: (href: Href) => resolve().replace(href),
    navigate: (href: Href, options?: { dangerouslySingular?: boolean }) =>
      resolve().navigate(href, options),
    back: () => resolve().back(),
    canGoBack: () => resolve().canGoBack(),
    canDismiss: () => resolve().canGoBack(),
    dismiss: (count?: number) => resolve().dismiss(count),
    dismissTo: (href: Href) => resolve().dismissTo(href),
    dismissAll: () => resolve().dismissAll(),
    setParams: (params: Parameters<RouterLike["setParams"]>[0]) => resolve().setParams(params),
    /** Every route is already in the bundle; there is nothing to load ahead. */
    prefetch: (_href: Href) => undefined,
  });
}
export const router = createRouter(required);
/** The store of the router provider that is mounted now, if one is. */
export function activeStore(): RouterLike | undefined {
  return registrations[registrations.length - 1]?.store;
}
export function RokuRouterProvider({
  store,
  children,
}: {
  readonly store: RouterLike;
  readonly children: ReactNode;
}) {
  useLayoutEffect(() => {
    const registration = { store };
    registrations.push(registration);
    return () => {
      const index = registrations.indexOf(registration);
      if (index >= 0) registrations.splice(index, 1);
    };
  }, [store]);
  return createElement(context.Provider, { value: store }, children);
}
export function useStore(): RouterLike {
  const store = useContext(context);
  if (!store)
    throw new RokuHostError("C09_ROUTER_HOST", "Navigation hooks require a Roku router provider");
  return store;
}
/** The file-based store that Stack, Tabs and Slot need. */
export function useTree(name: string): NavigationStore {
  const store = useStore();
  if (!(store instanceof NavigationStore))
    throw new RokuHostError(
      "C09_ROUTER_SURFACE",
      `${name} needs file-based routes: render ExpoRoot (or build with the expo-router entry) instead of a RouterStore`,
    );
  return store;
}
function useLocation() {
  const store = useStore();
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

/** The screen a component renders in: its route and the layout it belongs to. */
export interface ScreenIdentity {
  readonly key: string;
  readonly node: RouteNode;
}
export const ScreenContext = createContext<ScreenIdentity | null>(null);

export function useRouter() {
  const store = useStore();
  return useMemo(() => createRouter(() => store), [store]);
}
export function usePathname(): string {
  return useLocation().pathname;
}
export function useSegments(): readonly string[] {
  return useLocation().segments;
}
const noParams: RouteParams = Object.freeze({});
/** The parameters of the screen this component renders in: a screen that a push
 * covered keeps its own, as it does in a native stack. Outside a screen they are
 * the focused route's. */
export function useLocalSearchParams<T = RouteParams>(): T {
  const store = useStore(),
    screen = useContext(ScreenContext),
    last = useRef<RouteParams>(noParams),
    tree = store instanceof NavigationStore ? store : undefined;
  const params = useSyncExternalStore(store.subscribe, () =>
    tree && screen
      ? (tree.getRoute(screen.key)?.params ??
        (screen.key === tree.rootKey ? store.getSnapshot().params : last.current))
      : store.getSnapshot().params,
  );
  last.current = params;
  return params as T;
}
export function useGlobalSearchParams<T = RouteParams>(): T {
  return useLocation().params as T;
}

/** True while this screen is the one on top: not covered by a pushed screen, not in
 * a tab that is in the background, and in a navigator that is itself in front.
 * Outside file-based routes, always true. */
export function useIsFocused(): boolean {
  const store = useStore(),
    screen = useContext(ScreenContext);
  return useSyncExternalStore(store.subscribe, () =>
    store instanceof NavigationStore && screen ? store.isFocused(screen.key) : true,
  );
}
/** Runs `effect` when the screen comes to the front and its cleanup when another
 * screen covers it or it unmounts. Like React Navigation's, pass a `useCallback`
 * function: a new function runs again while the screen is focused. It does not render
 * the screen again when focus changes, so a covered screen stays as it was. */
export function useFocusEffect(effect: () => void | (() => void)): void {
  const store = useStore(),
    screen = useContext(ScreenContext);
  useEffect(() => {
    let cleanup: void | (() => void),
      running = false;
    const start = () => {
      if (running) return;
      running = true;
      cleanup = effect();
    };
    const stop = () => {
      if (!running) return;
      running = false;
      const done = cleanup;
      cleanup = undefined;
      if (typeof done === "function") done();
    };
    if (!(store instanceof NavigationStore) || !screen) {
      start();
      return stop;
    }
    if (store.isFocused(screen.key)) start();
    const off = [
      store.addRouteListener(screen.key, "focus", start),
      store.addRouteListener(screen.key, "blur", stop),
    ];
    return () => {
      for (const remove of off) remove();
      stop();
    };
  }, [store, screen, effect]);
}

/** The `navigation` object of a screen, with the methods Expo Router apps use. */
export interface RokuNavigation {
  navigate(href: Href): void;
  push(href: Href): void;
  replace(href: Href): void;
  goBack(): void;
  canGoBack(): boolean;
  setOptions(options: Readonly<Record<string, unknown>>): void;
  setParams(params: Parameters<RouterLike["setParams"]>[0]): void;
  isFocused(): boolean;
  jumpTo(name: string): void;
  addListener(
    type: RouteEvent | "beforeRemove",
    listener: (event: NavigationEvent) => void,
  ): () => void;
  getParent(): RokuNavigation | undefined;
  getState(): FacadeState | undefined;
  dispatch(action: NavigationAction): void;
}
export function createNavigation(
  store: RouterLike,
  screen: ScreenIdentity | null,
  owner?: ScreenIdentity,
): RokuNavigation {
  const tree = store instanceof NavigationStore ? store : undefined;
  const parentOf = (): ScreenIdentity | null => {
    if (!tree || !screen) return null;
    // A lazy screen already has a descriptor before it mounts in the route tree.
    if (owner) return owner.key === tree.rootKey ? null : owner;
    const parent = tree.parentOf(screen.key);
    return parent ? { key: parent.key, node: parent.node } : null;
  };
  return {
    navigate: (href) => store.navigate(href),
    push: (href) => store.push(href),
    replace: (href) => store.replace(href),
    goBack: () => store.back(),
    canGoBack: () => store.canGoBack(),
    setOptions: (options) => {
      if (tree && screen) tree.setOptions(screen.key, options);
    },
    setParams: (params) => store.setParams(params),
    isFocused: () => (tree && screen ? tree.isFocused(screen.key) : true),
    jumpTo: (name) => {
      const owner = parentOf();
      if (tree) tree.jumpTo(owner?.key ?? tree.rootKey, name);
    },
    addListener: (type, listener) =>
      tree && screen && type !== "beforeRemove"
        ? tree.addRouteListener(screen.key, type, listener)
        : () => undefined,
    getParent: () => {
      const parent = parentOf();
      return parent ? createNavigation(store, parent) : undefined;
    },
    getState: () => tree?.getPublicState(parentOf()?.key),
    dispatch: (action) => dispatchNavigationAction(store, action, parentOf()?.key),
  };
}
/** Both the container ref and a screen dispatch through the same file navigator. */
export function dispatchNavigationAction(
  store: RouterLike,
  action: NavigationAction,
  origin?: string,
): void {
  const tree = store instanceof NavigationStore ? store : undefined;
  if (tree && tree.dispatchStackPop(action, origin ?? tree.rootKey)) return;
  const payload = action.payload as { name?: unknown; path?: unknown } | undefined;
  const candidate = payload?.path ?? payload?.name;
  const path = typeof candidate === "string" && candidate.startsWith("/") ? candidate : undefined;
  if (action.type === "GO_BACK" || action.type === "POP") store.back();
  else if (action.type === "POP_TO_TOP") store.dismissAll();
  else if (action.type === "JUMP_TO" && tree && typeof payload?.name === "string")
    tree.jumpTo(action.target ?? origin ?? tree.rootKey, payload.name);
  else if (path && action.type === "NAVIGATE") store.navigate(path);
  else if (path && action.type === "PUSH") store.push(path);
  else if (path && action.type === "REPLACE") store.replace(path);
  else
    warnOnce(
      "unhandled-navigation-" + action.type,
      "C09_NAVIGATION_ACTION",
      `The router did not handle ${action.type}; the current screen stays open.`,
    );
}
export function useNavigation(): RokuNavigation {
  const store = useStore(),
    screen = useContext(ScreenContext);
  return useMemo(() => createNavigation(store, screen), [store, screen]);
}
/** The root navigator. A manual history store exposes its current location key. */
export function useRootNavigationState(): Pick<FacadeState, "key"> & Partial<FacadeState> {
  const store = useStore();
  const snapshot = useSyncExternalStore(store.subscribe, () =>
    store instanceof NavigationStore ? store.getPublicState()! : store.getSnapshot(),
  );
  return useMemo(() => ("routes" in snapshot ? snapshot : { key: snapshot.key }), [snapshot]);
}
export const useRootNavigation = useRootNavigationState;

export function Redirect({ href }: { readonly href: Href }) {
  const store = useStore();
  useFocusEffect(
    useCallback(() => {
      store.replace(href);
    }, [store, href]),
  );
  return null;
}

export interface LinkProps {
  readonly href: Href;
  readonly push?: boolean;
  readonly replace?: boolean;
  readonly dismissTo?: boolean;
  readonly asChild?: boolean;
  readonly relativeToDirectory?: boolean;
  readonly children?: ReactNode;
  readonly style?: NativeStyle;
  readonly onPress?: (event?: unknown) => void;
  readonly hasTVPreferredFocus?: boolean;
  readonly nativeID?: string;
  readonly testID?: string;
  readonly accessibilityLabel?: string;
  readonly [key: string]: unknown;
}
/** A control that opens a route. It is focusable on a TV: a Pressable around the text,
 * or, with `asChild`, the child element with `onPress` set. */
export function Link(props: LinkProps) {
  const {
    href,
    push,
    replace,
    dismissTo,
    asChild,
    children,
    style,
    onPress,
    prefetch: _prefetch,
    withAnchor: _withAnchor,
    relativeToDirectory,
    ...rest
  } = props;
  const store = useStore();
  const open = (event?: unknown) => {
    onPress?.(event);
    if (event && (event as { defaultPrevented?: boolean }).defaultPrevented) return;
    const target =
      relativeToDirectory && store instanceof NavigationStore
        ? store.resolveRelativeHref(href, true)
        : href;
    if (replace) store.replace(target);
    else if (dismissTo) store.dismissTo(target);
    else if (push) store.push(target);
    else store.navigate(target);
  };
  if (asChild) {
    const child = Array.isArray(children) ? children[0] : children;
    const element = child as ReactElement<Record<string, unknown>>;
    return createElement(element.type, {
      ...element.props,
      ...rest,
      onPress: (event: unknown) => {
        (element.props.onPress as ((event: unknown) => void) | undefined)?.(event);
        open(event);
      },
    });
  }
  return createElement(
    Pressable,
    { accessibilityRole: "link", ...rest, onPress: open } as never,
    typeof children === "string" || typeof children === "number" || Array.isArray(children)
      ? createElement(Text, { style }, children)
      : children,
  );
}

/** expo-splash-screen's API: holds and releases Roku's AppLaunchComplete beacon. */
export const SplashScreen = Object.freeze({
  preventAutoHideAsync: async (): Promise<boolean> => holdLaunchComplete(),
  hideAsync: async (): Promise<void> => releaseLaunchComplete(),
  hide: (): void => releaseLaunchComplete(),
  setOptions: (_options: { readonly duration?: number; readonly fade?: boolean }): void => {},
});
