import { createContext, type ReactElement, type ReactNode } from "react";
import {
  unavailableComponent,
  unavailableFunction,
  unavailableHook,
} from "../host/adapterFallbacks";

export const Tabs = /* @__PURE__ */ unavailableComponent("expo-router/ui.Tabs");
export const TabList = /* @__PURE__ */ unavailableComponent("expo-router/ui.TabList");
export const TabTrigger = /* @__PURE__ */ unavailableComponent("expo-router/ui.TabTrigger");
export const TabSlot = /* @__PURE__ */ unavailableComponent("expo-router/ui.TabSlot", false);

export const isTabList = (child: ReactElement): boolean => child.type === TabList;
export const isTabTrigger = (child: ReactElement): boolean => child.type === TabTrigger;
export const isTabSlot = (child: ReactElement): boolean => child.type === TabSlot;

function keepChildren({ children }: { readonly children?: ReactNode }): ReactNode {
  return children ?? null;
}

const idleState = {
  key: "",
  index: 0,
  type: "tab",
  routeNames: [],
  routes: [],
  history: [],
  preloadedRouteKeys: [],
  stale: false,
} as const;
const noAction = (..._args: unknown[]) => undefined;
const idleNavigation = {
  dispatch: noAction,
  navigate: noAction,
  jumpTo: noAction,
  goBack: noAction,
  canGoBack: () => false,
  isFocused: () => false,
  addListener: () => noAction,
  removeListener: noAction,
  getState: () => idleState,
};
const idleTabs = {
  state: idleState,
  descriptors: {},
  navigation: idleNavigation,
  NavigationContent: keepChildren,
};

export const useTabsWithChildren = /* @__PURE__ */ unavailableHook(
  "expo-router/ui.useTabsWithChildren",
  () => idleTabs,
);
export const useTabsWithTriggers = /* @__PURE__ */ unavailableHook(
  "expo-router/ui.useTabsWithTriggers",
  () => idleTabs,
);
export const useTabSlot = /* @__PURE__ */ unavailableHook("expo-router/ui.useTabSlot", () => null);
export const useTabTrigger = /* @__PURE__ */ unavailableHook(
  "expo-router/ui.useTabTrigger",
  () => ({
    switchTab: noAction,
    getTrigger: noAction,
    trigger: undefined,
    triggerProps: { isFocused: false, onPress: noAction, onLongPress: noAction },
  }),
);
export const defaultTabsSlotRender = /* @__PURE__ */ unavailableFunction(
  "expo-router/ui.defaultTabsSlotRender",
  () => null,
);

export const TabContext = /* @__PURE__ */ createContext<Record<string, unknown>>({});
export const TabTriggerMapContext = /* @__PURE__ */ createContext<Record<string, unknown>>({});
export const TabsDescriptorsContext = /* @__PURE__ */ createContext<Record<string, unknown>>({});
export const TabsNavigatorContext = /* @__PURE__ */ createContext(idleNavigation);
export const TabsStateContext = /* @__PURE__ */ createContext(idleState);

export type TabListProps = Parameters<typeof TabList>[0];
export type TabSlotProps = Parameters<typeof TabSlot>[0];
export type TabTriggerProps = Parameters<typeof TabTrigger>[0];
export type TabTriggerSlotProps = TabTriggerProps & { readonly isFocused?: boolean };
export type TabsProps = Parameters<typeof Tabs>[0];
