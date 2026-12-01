import { EventEmitter } from "../services/expoModulesCore";

/**
 * The two Expo Router internals that `@sentry/react-native` reads
 * (`expo-router/build/global-state/getRouteInfoFromState` and
 * `.../internalNavigationEvents`) to name the current route. Both reach Sentry
 * only after it finds `useNavigationContainerRef` in the router, which this
 * router does not export, so Sentry skips route naming and keeps working.
 */
type NavigationState = {
  index?: number;
  routes?: readonly { name: string; params?: Record<string, unknown>; state?: NavigationState }[];
};

/** The route a React Navigation state is on, as Expo Router names it. */
export function getRouteInfoFromState(state: NavigationState) {
  const segments: string[] = [];
  let params: Record<string, unknown> = {};
  for (let current: NavigationState | undefined = state; current?.routes?.length;) {
    const route: NonNullable<NavigationState["routes"]>[number] =
      current.routes[Math.min(current.index ?? 0, current.routes.length - 1)];
    segments.push(route.name);
    params = { ...params, ...route.params };
    current = route.state;
  }
  const pathname =
    "/" + segments.filter((segment) => segment !== "index" && !/^\(.*\)$/.test(segment)).join("/");
  return {
    segments,
    pathname,
    pathnameWithParams: pathname,
    params,
    unstable_globalHref: pathname,
  };
}

/** Roku's router dispatches no actions through Expo Router's event bus, so nothing is emitted. */
export const internalNavigationEvents = new EventEmitter<
  Record<string, (event: unknown) => void>
>();
