import { EventEmitter } from "../services/expoModulesCore";
import { warnOnce } from "../host/degrade";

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
const warnRouteState = () =>
  warnOnce(
    "expo-route-state",
    "RNR_EXPO_ROUTE_STATE",
    "Expo Router route state was incomplete. It uses the available segments and parameters.",
  );

/** The route a React Navigation state is on, as Expo Router names it. */
export function getRouteInfoFromState(state: NavigationState) {
  const segments: string[] = [];
  const visited = new Set<NavigationState>();
  let params: Record<string, unknown> = {};
  for (let current: NavigationState | undefined = state; current;) {
    const routes: NavigationState["routes"] = current.routes;
    if (routes === undefined) break;
    if (!Array.isArray(routes) || visited.has(current)) {
      warnRouteState();
      break;
    }
    if (!routes.length) break;
    visited.add(current);
    const requestedIndex: number = current.index ?? 0;
    const index: number = Number.isInteger(requestedIndex)
      ? Math.max(0, Math.min(requestedIndex, routes.length - 1))
      : 0;
    if (index !== requestedIndex) warnRouteState();
    const route: NonNullable<NavigationState["routes"]>[number] | undefined = routes[index];
    if (typeof route?.name !== "string") {
      warnRouteState();
      break;
    }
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

export * from "../compatibility/expoRouterGlobalState";
