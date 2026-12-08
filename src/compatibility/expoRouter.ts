// Import-compatible fallbacks for upstream APIs that Roku cannot implement.
import {
  unavailableComponent,
  unavailableFunction,
  unavailableHook,
} from "../host/adapterFallbacks";

export const Color = {
  ios: {
    systemBlue: undefined,
    systemBrown: undefined,
    systemCyan: undefined,
    systemGreen: undefined,
    systemIndigo: undefined,
    systemMint: undefined,
    systemOrange: undefined,
    systemPink: undefined,
    systemPurple: undefined,
  },
  android: {
    background_dark: undefined,
    background_light: undefined,
    black: undefined,
    darker_gray: undefined,
    tab_indicator_text: undefined,
    transparent: undefined,
    white: undefined,
    widget_edittext_dark: undefined,
    holo_blue_bright: undefined,
  },
};
export const ExperimentalStack = /* @__PURE__ */ unavailableComponent(
  "expo-router.ExperimentalStack",
);
export const Navigator = /* @__PURE__ */ unavailableComponent("expo-router.Navigator");
export const Sitemap = /* @__PURE__ */ unavailableComponent("expo-router.Sitemap");
export const StackRouter = /* @__PURE__ */ unavailableFunction("expo-router.StackRouter", () => ({
  type: "",
  getInitialState: () => ({
    key: "",
    index: 0,
    routeNames: null,
    routes: null,
    type: "",
    stale: false,
    preloadedRoutes: null,
  }),
  getRehydratedState: () => ({
    key: "",
    index: 0,
    routeNames: null,
    routes: null,
    type: "",
    stale: false,
    preloadedRoutes: null,
  }),
  getStateForRouteNamesChange: () => ({
    key: "",
    index: 0,
    routeNames: null,
    routes: null,
    type: "",
    stale: false,
    preloadedRoutes: null,
  }),
  getStateForRouteFocus: () => ({
    key: "",
    index: 0,
    routeNames: null,
    routes: null,
    type: "",
    stale: false,
    preloadedRoutes: null,
  }),
  getStateForAction: () => null,
  shouldActionChangeFocus: () => false,
}));
export const SuspenseFallback = /* @__PURE__ */ unavailableComponent(
  "expo-router.SuspenseFallback",
);
export const TabRouter = /* @__PURE__ */ unavailableFunction("expo-router.TabRouter", () => ({
  type: "",
  getInitialState: () => ({
    key: "",
    index: 0,
    routeNames: null,
    routes: null,
    type: "",
    stale: false,
    history: null,
    preloadedRouteKeys: null,
  }),
  getRehydratedState: () => ({
    key: "",
    index: 0,
    routeNames: null,
    routes: null,
    type: "",
    stale: false,
    history: null,
    preloadedRouteKeys: null,
  }),
  getStateForRouteNamesChange: () => ({
    key: "",
    index: 0,
    routeNames: null,
    routes: null,
    type: "",
    stale: false,
    history: null,
    preloadedRouteKeys: null,
  }),
  getStateForRouteFocus: () => ({
    key: "",
    index: 0,
    routeNames: null,
    routes: null,
    type: "",
    stale: false,
    history: null,
    preloadedRouteKeys: null,
  }),
  getStateForAction: () => null,
  shouldActionChangeFocus: () => false,
}));
export const Unmatched = /* @__PURE__ */ unavailableComponent("expo-router.Unmatched", false);
export const unstable_createStandardRouterNavigator = /* @__PURE__ */ unavailableFunction(
  "expo-router.unstable_createStandardRouterNavigator",
  () => undefined,
);
export const unstable_integrateWithRouter = /* @__PURE__ */ unavailableFunction(
  "expo-router.unstable_integrateWithRouter",
  () => undefined,
);
export const unstable_navigationEvents = { addListener: () => ({ remove() {} }) };
export const useCurrentRouteInfo = /* @__PURE__ */ unavailableHook(
  "expo-router.useCurrentRouteInfo",
  () => ({
    unstable_globalHref: "",
    pathname: "",
    params: {},
    searchParams: {
      size: 0,
      append: () => undefined,
      delete: () => undefined,
      get: () => null,
      getAll: () => null,
      has: () => false,
      set: () => undefined,
      sort: () => undefined,
      toString: () => "",
    },
    segments: [],
    pathnameWithParams: "",
    isIndex: false,
  }),
);
export const useIsPreview = /* @__PURE__ */ unavailableHook(
  "expo-router.useIsPreview",
  () => false,
);
export const useLoaderData = /* @__PURE__ */ unavailableHook(
  "expo-router.useLoaderData",
  () => ({}),
);
export const usePreventZoomTransitionDismissal = /* @__PURE__ */ unavailableHook(
  "expo-router.usePreventZoomTransitionDismissal",
  () => undefined,
);
export const useSitemap = /* @__PURE__ */ unavailableHook("expo-router.useSitemap", () => null);
export const useUnstableGlobalHref = /* @__PURE__ */ unavailableHook(
  "expo-router.useUnstableGlobalHref",
  () => "",
);
export const withLayoutContext = /* @__PURE__ */ unavailableFunction(
  "expo-router.withLayoutContext",
  () => undefined,
);
