// The hooks of @react-navigation/native that an Expo Router app's route files import,
// answered by this package's router. In an Expo Router build, the build points
// `@react-navigation/native` imports in the app's own files here; the rest of the
// library (themes, `NavigationContainer`, the actions) is still the real one. Plain
// React Navigation apps never see this file.
import { useContext, useMemo, useRef, useSyncExternalStore } from "react";
import { NavigationStore, type NavRoute, type NavState, type RouterLike } from "./NavigationStore";
import { ScreenContext, useStore } from "./routerContext";

export { useFocusEffect, useIsFocused, useNavigation } from "./routerContext";

const noParams = Object.freeze({});
export interface FacadeRoute {
  readonly key: string;
  readonly name: string;
  readonly params: Readonly<Record<string, unknown>>;
}
/** The route of the screen that calls it: its key, file name and parameters. */
export function useRoute(): FacadeRoute {
  const store = useStore(),
    screen = useContext(ScreenContext),
    last = useRef<NavRoute | undefined>(undefined);
  const tree = store instanceof NavigationStore ? store : undefined;
  // A screen that is being popped still renders once with the route it had.
  const route = useSyncExternalStore(
    store.subscribe,
    () => (tree && screen ? tree.getRoute(screen.key) : undefined) ?? last.current,
  );
  last.current = route;
  return useMemo(
    () =>
      route
        ? { key: route.key, name: route.node.name, params: route.params }
        : { key: screen?.key ?? "", name: screen?.node.name ?? "", params: noParams },
    [route, screen],
  );
}

export interface FacadeState {
  readonly key: string;
  readonly type: "stack" | "tab";
  readonly stale: false;
  readonly index: number;
  readonly routeNames: readonly string[];
  readonly routes: readonly FacadeRoute[];
}
const derived = new WeakMap<NavState, FacadeState>();
function describe(store: NavigationStore, owner: string, state: NavState): FacadeState {
  const layout = owner === store.rootKey ? store.root : store.getRoute(owner)?.node,
    type = layout && store.navigatorType(layout) === "tabs" ? "tab" : "stack";
  let found = derived.get(state);
  if (!found || found.type !== type) {
    found = {
      key: owner,
      type,
      stale: false,
      index: state.index,
      routeNames: layout?.children.map((child) => child.name) ?? [],
      routes: state.routes.map((route) => ({
        key: route.key,
        name: route.node.name,
        params: route.params,
      })),
    };
    derived.set(state, found);
  }
  return found;
}
/** The state of the navigator that holds the calling screen, in React Navigation's
 * shape: `index`, `routes` (key, name, params) and `routeNames`. */
export function useNavigationState<T>(selector: (state: FacadeState) => T): T {
  const store = useStore(),
    screen = useContext(ScreenContext);
  const tree = store instanceof NavigationStore ? store : undefined;
  const state = useSyncExternalStore(store.subscribe, () => {
    if (!tree || !screen) return undefined;
    const key = tree.parentOf(screen.key)?.key ?? tree.rootKey,
      navigator = tree.getNavigatorState(key);
    return navigator ? describe(tree, key, navigator) : undefined;
  });
  return selector(
    state ?? { key: "", type: "stack", stale: false, index: 0, routeNames: [], routes: [] },
  );
}

const routes = new WeakMap<NavRoute, FacadeRoute>();
const facadeRoute = (route: NavRoute): FacadeRoute => {
  let found = routes.get(route);
  if (!found) {
    found = { key: route.key, name: route.node.name, params: route.params };
    routes.set(route, found);
  }
  return found;
};
/** The state of the root navigator in React Navigation's shape. It is the same object
 * until the root navigator changes, so callers can compare two reads by identity.
 * Only a file-based router has one. */
export function readRootState(store: RouterLike): FacadeState | undefined {
  if (!(store instanceof NavigationStore)) return undefined;
  const state = store.getNavigatorState(store.rootKey);
  return state ? describe(store, store.rootKey, state) : undefined;
}
/** The deepest route that is in front, as `getCurrentRoute` of a container reports it. */
export function readCurrentRoute(store: RouterLike): FacadeRoute | undefined {
  if (!(store instanceof NavigationStore)) return undefined;
  const path = store.focusedPath();
  const leaf = path[path.length - 1];
  return leaf ? facadeRoute(leaf) : undefined;
}
