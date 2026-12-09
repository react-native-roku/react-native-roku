import {
  Children,
  Fragment,
  Component,
  createContext,
  createElement,
  isValidElement,
  memo,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ComponentType,
  type ReactElement,
  type ReactNode,
} from "react";
import { warnOnce } from "../host/degrade";
import { normalizeHref } from "./RouterStore";
import { BackHandler, nativeLinkingSystem } from "../react-native/environment";
import { Linking } from "../react-native/linking";
import type { NativeViewHandle } from "../react-native/nativeViewHandle";
import { Pressable, Text, View } from "../react-native/primitives";
import { Screen } from "../react-native/screens";
import { flattenStyle, type NativeStyle } from "../react-native/styleSheet";
import {
  NavigationStore,
  lazyTabKey,
  type BackBehavior,
  type NavRoute,
  type NavigationEvent,
  type TabEvent,
} from "./NavigationStore";
import {
  RokuRouterProvider,
  ScreenContext,
  createNavigation,
  useStore,
  useTree,
} from "./routerContext";
import { isTransparentPresentation, noteTransitionOptions } from "./stackOptions";
import { useTheme } from "./expoRouterTheme";
import type { RouteNode } from "./routeTree";

/** What Expo Router's `require.context` returns: route files by key. */
export interface RouteContext {
  keys(): string[];
  (key: string): unknown;
}
interface RouteModule {
  readonly default?: ComponentType<unknown>;
  readonly ErrorBoundary?: Fallback;
  readonly unstable_settings?: { readonly initialRouteName?: string; readonly anchor?: string };
}
const ModulesContext = createContext<((node: RouteNode) => RouteModule | undefined) | null>(null);

type Options = Record<string, unknown>;
interface RouteInfo {
  readonly key: string;
  readonly name: string;
  readonly params: unknown;
}
interface OptionProps {
  readonly route: RouteInfo;
  readonly navigation: ReturnType<typeof createNavigation>;
}
type OptionsInput = Options | ((props: OptionProps) => Options);
type TabListener = (event: NavigationEvent<TabEvent>) => void;
type TabListeners = Partial<Record<TabEvent, TabListener>>;
type TabListenersInput = TabListeners | ((props: OptionProps) => TabListeners);
type TabEventInput = Pick<NavigationEvent<TabEvent>, "type" | "target" | "data"> & {
  readonly canPreventDefault?: boolean;
};

const resolveOptions = (input: OptionsInput | undefined, props: OptionProps): Options =>
  typeof input === "function" ? input(props) : (input ?? {});

// -- screens ----------------------------------------------------------------

function Unmatched({ pathname }: { readonly pathname: string }): ReactElement {
  return createElement(
    View,
    { style: { flex: 1, justifyContent: "center", alignItems: "center" } },
    createElement(
      Text,
      { style: { color: "#ffffff", fontSize: 32 } },
      `Unmatched route ${pathname}`,
    ),
  );
}

/** The component of a route: its file's default export; a layout without a file is a
 * Slot. */
function useRouteComponent(node: RouteNode): ComponentType<unknown> {
  const modules = useContext(ModulesContext);
  return useMemo(() => {
    const module = modules?.(node);
    if (module?.default) return module.default;
    if (node.layout) return Slot as ComponentType<unknown>;
    return () => createElement(Unmatched, { pathname: node.id });
  }, [modules, node]);
}

/** What Expo Router shows when a route throws and its file exports no ErrorBoundary. */
export function ErrorBoundary({
  error,
  retry,
}: {
  readonly error: Error;
  readonly retry?: () => Promise<void> | void;
}) {
  return createElement(
    View,
    { style: { flex: 1, justifyContent: "center", alignItems: "center" } },
    createElement(Text, { style: { color: "#ffffff", fontSize: 32 } }, error.message),
    retry
      ? createElement(
          Pressable,
          { onPress: () => void retry(), style: { marginTop: 24 } },
          createElement(Text, { style: { color: "#ffffff", fontSize: 28 } }, "Try again"),
        )
      : null,
  );
}
type Fallback = ComponentType<{ error: Error; retry: () => void }>;
/** Catches what a route throws when its file exports an `ErrorBoundary`. */
class RouteErrorBoundary extends Component<
  { readonly fallback: Fallback; readonly children?: ReactNode },
  { readonly error: Error | null }
> {
  state: { readonly error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return createElement(this.props.fallback, {
      error,
      retry: () => this.setState({ error: null }),
    });
  }
}

const RouteView = memo(function RouteView({ node }: { readonly node: RouteNode }) {
  const Content = useRouteComponent(node),
    fallback = useContext(ModulesContext)?.(node)?.ErrorBoundary;
  const element = createElement(Content);
  return fallback ? createElement(RouteErrorBoundary, { fallback, children: element }) : element;
});

interface ScreenHostProps {
  readonly route: NavRoute;
  /** Covered or in the background: kept mounted, hidden and out of remote focus. */
  readonly hidden: boolean;
  readonly overlay: boolean;
  /** A route under a transparent screen stays painted while the top screen owns the remote. */
  readonly covered?: boolean;
  /** Give focus back to what had it when the screen comes to the front again. */
  readonly restoreFocus: boolean | (() => boolean);
  readonly style?: NativeStyle;
  readonly header?: ReactNode;
}
/** One route of a navigator: a View that a native screen would be, with the route's
 * identity for the hooks below it. */
function ScreenHost({
  route,
  hidden,
  overlay,
  covered = hidden,
  restoreFocus,
  style,
  header,
}: ScreenHostProps) {
  const identity = useMemo(() => ({ key: route.key, node: route.node }), [route.key, route.node]);
  const lastFocused = useRef<NativeViewHandle | null>(null),
    wasCovered = useRef(covered);
  // A screen remembers the control that had focus. When Back uncovers it, that control
  // asks for focus again before the screen's own effects (useFocusEffect) run, so a
  // screen that wants focus elsewhere still gets it.
  useLayoutEffect(() => {
    const revealed = wasCovered.current && !covered;
    wasCovered.current = covered;
    if (revealed && (typeof restoreFocus === "function" ? restoreFocus() : restoreFocus))
      lastFocused.current?.requestTVFocus();
  }, [covered, restoreFocus]);
  const overlayStyle = overlay
    ? { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }
    : null;
  return createElement(
    ScreenContext.Provider,
    { value: identity },
    createElement(
      Screen,
      {
        activityState: hidden ? 0 : 2,
        accessibilityViewIsModal: overlay && !covered,
        style: [{ flex: 1 }, overlayStyle, style] as never,
        onFocus: (event: { target: NativeViewHandle }) => {
          lastFocused.current = event.target;
        },
      } as never,
      header,
      createElement(RouteView, { node: route.node }),
    ),
  );
}

// -- navigators -------------------------------------------------------------

/** The route that holds the navigator being rendered. */
function useOwner(name: string): { store: NavigationStore; ownerKey: string; layout: RouteNode } {
  const store = useTree(name),
    screen = useContext(ScreenContext);
  return {
    store,
    ownerKey: screen?.key ?? store.rootKey,
    layout: screen?.node ?? store.root,
  };
}

interface DeclaredScreen {
  readonly listeners?: TabListenersInput;
  readonly name: string;
  readonly options?: OptionsInput;
  readonly initialParams?: Options;
}
interface Declarations {
  readonly screens: Map<string, DeclaredScreen>;
  /** Names of screens inside a `Protected` whose guard is false. */
  readonly blocked: string[];
}
/** What a navigator's children declare: its screens, and the ones a guard keeps out. */
function declaredScreens(children: ReactNode, allowed = true, into?: Declarations): Declarations {
  const result = into ?? { screens: new Map<string, DeclaredScreen>(), blocked: [] };
  for (const child of Children.toArray(children))
    if (isValidElement(child)) {
      const props = child.props as DeclaredScreen & { guard?: boolean; children?: ReactNode };
      if (child.type === Protected)
        declaredScreens(props.children, allowed && !!props.guard, result);
      else if (typeof props.name === "string") {
        result.screens.set(props.name, props);
        if (!allowed) result.blocked.push(props.name);
      }
    }
  return result;
}
/** Screens that are only reachable while `guard` is true. */
function Protected(props: { readonly guard: boolean; readonly children?: ReactNode }): null {
  void props;
  return null;
}

/** The part of a `Stack.Screen` or `Tabs.Screen` that sets options for the screen it is
 * rendered in. As a child of a navigator it only declares a screen. */
function ScreenOptions({ options }: { readonly name?: string; readonly options?: OptionsInput }) {
  const store = useStore(),
    screen = useContext(ScreenContext);
  useEffect(() => {
    if (!(store instanceof NavigationStore) || !screen || !options) return;
    const resolved = resolveOptions(options, {
      route: {
        key: screen.key,
        name: screen.node.name,
        params: store.getRoute(screen.key)?.params,
      },
      navigation: createNavigation(store, screen),
    });
    store.setOptions(screen.key, resolved);
  });
  return null;
}

/** The merged options of one route: navigator-wide, declared, then set by the screen. */
function routeOptions(
  store: NavigationStore,
  route: NavRoute,
  screenOptions: OptionsInput | undefined,
  declared: Map<string, DeclaredScreen>,
): Options {
  const props = {
    route: { key: route.key, name: route.node.name, params: route.params },
    navigation: createNavigation(store, { key: route.key, node: route.node }),
  };
  return {
    ...resolveOptions(screenOptions, props),
    ...resolveOptions(declared.get(route.node.name)?.options, props),
    ...store.getOptions(route.key),
  };
}
const useOptionsVersion = (store: NavigationStore) =>
  useSyncExternalStore(store.subscribe, store.getOptionsVersion);
const useNavigatorState = (store: NavigationStore, ownerKey: string) =>
  useSyncExternalStore(store.subscribe, () => store.getNavigatorState(ownerKey));

export interface StackProps {
  readonly children?: ReactNode;
  readonly screenOptions?: OptionsInput;
  readonly initialRouteName?: string;
  /** Other props of a native stack (`id`, `screenListeners`, `layout`) are accepted. */
  readonly [key: string]: unknown;
}

function StackHeader({
  options,
  name,
  height,
}: {
  readonly options: Options;
  readonly name: string;
  readonly height: number;
}) {
  const { colors } = useTheme();
  const { headerTitle, headerTintColor } = options;
  const title =
    typeof headerTitle === "string"
      ? headerTitle
      : typeof options.title === "string"
        ? options.title
        : name;
  const color = typeof headerTintColor === "string" ? headerTintColor : colors.text;
  return createElement(
    View,
    {
      style: [
        {
          justifyContent: "center",
          paddingHorizontal: 24,
          backgroundColor: colors.card,
          alignItems: options.headerTitleAlign === "center" ? "center" : "flex-start",
        },
        options.headerStyle as NativeStyle,
        { position: "absolute", top: 0, left: 0, right: 0, height },
      ],
    },
    typeof headerTitle === "function"
      ? headerTitle({ children: title, tintColor: color })
      : createElement(
          Text,
          {
            accessibilityRole: "header",
            numberOfLines: 1,
            style: [
              { fontSize: 28, fontWeight: "600", color },
              options.headerTitleStyle as NativeStyle,
            ],
          },
          title,
        ),
  );
}

function StackNavigator({ children, screenOptions }: StackProps) {
  const { store, ownerKey, layout } = useOwner("Stack");
  const declarations = useMemo(() => declaredScreens(children), [children]),
    declared = declarations.screens,
    blocked = declarations.blocked;
  useLayoutEffect(() => {
    store.setNavigator(layout, { type: "stack", blocked, declared: [...declared.keys()] });
    store.removeBlocked(ownerKey);
  }, [store, layout, ownerKey, blocked, declared]);
  const state = useNavigatorState(store, ownerKey);
  useOptionsVersion(store);
  if (!state) return null;
  // Everything that a push covered stays mounted and hidden; only a screen above a
  // transparent modal stays visible.
  const options = state.routes.map((route) => routeOptions(store, route, screenOptions, declared));
  const visible = state.routes.map((_, index) => {
    for (let above = index + 1; above < state.routes.length; above++)
      if (!isTransparentPresentation(options[above].presentation)) return false;
    return true;
  });
  const overlay = visible.filter(Boolean).length > 1;
  return createElement(
    View,
    { style: { flex: 1 } },
    state.routes.map((route, index) => {
      const own = options[index];
      noteTransitionOptions(own);
      let header: ReactNode = null;
      let style = own.contentStyle as NativeStyle;
      if (own.headerShown !== false) {
        if (typeof own.header === "function")
          header = own.header({
            options: own,
            route: { key: route.key, name: route.node.name, params: route.params },
            navigation: createNavigation(store, { key: route.key, node: route.node }),
            back: index > 0 ? { title: undefined } : undefined,
          });
        else {
          const configuredHeight = flattenStyle(own.headerStyle as NativeStyle)?.height;
          const height = typeof configuredHeight === "number" ? Math.max(0, configuredHeight) : 64;
          const body = flattenStyle(style);
          const padding = body?.paddingTop ?? body?.paddingVertical ?? body?.padding;
          style = [style, { paddingTop: height + (typeof padding === "number" ? padding : 0) }];
          header = createElement(StackHeader, { options: own, name: route.node.name, height });
        }
      }
      return createElement(ScreenHost, {
        key: route.key,
        route,
        hidden: !visible[index],
        covered: index !== state.index,
        overlay,
        restoreFocus: true,
        style,
        header,
      });
    }),
  );
}
function ScreenNavigatorPart(props: {
  readonly listeners?: TabListenersInput;
  readonly name?: string;
  readonly options?: OptionsInput;
  readonly initialParams?: Options;
  /** Other props of a screen (`listeners`, `getId`, `redirect`) are accepted. */
  readonly [key: string]: unknown;
}) {
  return createElement(ScreenOptions, props);
}
export const Stack = Object.assign(StackNavigator, {
  Screen: ScreenNavigatorPart,
  Protected,
});

/** Renders only the route in front, with no screens kept behind it. */
export function Slot() {
  const { store, ownerKey, layout } = useOwner("Slot");
  useLayoutEffect(() => {
    store.setNavigator(layout, { type: "stack" });
  }, [store, layout]);
  const state = useNavigatorState(store, ownerKey);
  const route = state?.routes[state.index];
  if (!route) return null;
  return createElement(
    View,
    { style: { flex: 1 } },
    createElement(ScreenHost, {
      key: route.key,
      route,
      hidden: false,
      overlay: false,
      restoreFocus: false,
    }),
  );
}

export interface TabsProps {
  readonly screenListeners?: TabListenersInput;
  readonly children?: ReactNode;
  readonly screenOptions?: OptionsInput;
  readonly backBehavior?: BackBehavior;
  readonly initialRouteName?: string;
  readonly tabBar?: (props: TabBarProps) => ReactNode;
  /** Other props of a tab navigator (`id`, `screenListeners`, `layout`) are accepted. */
  readonly [key: string]: unknown;
}
export interface TabBarProps {
  readonly state: {
    readonly index: number;
    readonly routes: readonly { key: string; name: string }[];
  };
  readonly descriptors: Record<string, OptionProps & { readonly options: Options }>;
  readonly navigation: {
    navigate(name: string): void;
    jumpTo(name: string): void;
    emit(input: TabEventInput): NavigationEvent<TabEvent>;
  };
}

const tabLabel = (options: Options, node: RouteNode): ReactNode => {
  const label = options.tabBarLabel ?? options.title;
  return typeof label === "string" ? label : label === undefined ? node.name : (label as ReactNode);
};

function TabsNavigator({
  children,
  screenOptions,
  screenListeners,
  backBehavior,
  initialRouteName,
  tabBar,
  nativeTabEvents,
}: TabsProps) {
  const { store, ownerKey, layout } = useOwner("Tabs");
  const barFocused = useRef(false);
  const declarations = useMemo(() => declaredScreens(children), [children]),
    declared = declarations.screens,
    blocked = declarations.blocked;
  // Tab order: declared screens first, then the files the layout holds.
  const order = useMemo(() => {
    const names = layout.children.map((child) => child.name),
      first = [...declared.keys()].filter((name) => names.includes(name));
    return [...first, ...names.filter((name) => !first.includes(name))];
  }, [declared, layout]);
  useLayoutEffect(() => {
    store.setNavigator(layout, { type: "tabs", backBehavior, initialRouteName, order, blocked });
    store.removeBlocked(ownerKey);
  }, [store, layout, ownerKey, backBehavior, initialRouteName, order, blocked]);
  const state = useNavigatorState(store, ownerKey);
  const optionsVersion = useOptionsVersion(store);
  const descriptors = useMemo(() => {
    const descriptors: TabBarProps["descriptors"] = {};
    for (const node of layout.children) {
      const route = state?.routes.find((item) => item.node === node);
      const declaration = declared.get(node.name);
      const params = { ...declaration?.initialParams, ...route?.params };
      const info = { key: route?.key ?? lazyTabKey(ownerKey, node.name), name: node.name, params };
      const context = {
        route: info,
        navigation: createNavigation(
          store,
          { key: info.key, node },
          { key: ownerKey, node: layout },
        ),
      };
      descriptors[node.id] = {
        ...context,
        options: {
          ...resolveOptions(screenOptions, context),
          ...resolveOptions(declaration?.options, context),
          ...(route && store.getOptions(route.key)),
        },
      };
    }
    return descriptors;
  }, [store, layout, ownerKey, state, declared, screenOptions, optionsVersion]);
  useEffect(() => {
    const eager = layout.children
      .filter((node) => descriptors[node.id].options.lazy === false && !blocked.includes(node.name))
      .map((node) => node.name);
    if (eager.length) store.instantiateAll(ownerKey, eager);
  }, [descriptors, store, layout, ownerKey, blocked]);
  if (!state) return null;
  const nodes = order.map((name) => layout.children.find((child) => child.name === name)!);
  const active = state.routes[state.index]?.node;
  const optionsOf = (node: RouteNode): Options => descriptors[node.id].options;
  const bar = nodes.filter((node) => optionsOf(node).href !== null && !blocked.includes(node.name));
  const common = active ? optionsOf(active) : {};
  const position = String(common.tabBarPosition ?? "bottom");
  const barStyle = common.tabBarStyle as { display?: string } | undefined;
  const byKey = Object.fromEntries(
    Object.values(descriptors).map((descriptor) => [descriptor.route.key, descriptor]),
  );
  const emit = (input: TabEventInput): NavigationEvent<TabEvent> => {
    const target = input.target;
    let prevented = false;
    const event: NavigationEvent<TabEvent> = {
      type: input.type,
      ...(target === undefined ? {} : { target }),
      ...(input.data === undefined ? {} : { data: input.data }),
    };
    if (input.canPreventDefault)
      Object.defineProperties(event, {
        defaultPrevented: { enumerable: true, get: () => prevented },
        preventDefault: {
          enumerable: true,
          value: () => {
            prevented = true;
          },
        },
      });
    const descriptor = target === undefined ? active && descriptors[active.id] : byKey[target];
    if (descriptor) {
      const callbacks = new Set<TabListener>();
      for (const listeners of [screenListeners, declared.get(descriptor.route.name)?.listeners]) {
        const callback = (typeof listeners === "function" ? listeners(descriptor) : listeners)?.[
          input.type
        ];
        if (callback) callbacks.add(callback);
      }
      for (const callback of callbacks) callback(event);
      store.emitRouteEvent(event, target === undefined ? Object.keys(byKey) : undefined);
    }
    return event;
  };
  const barProps: TabBarProps = {
    state: {
      index: Math.max(
        0,
        bar.findIndex((node) => node === active),
      ),
      routes: bar.map((node) => descriptors[node.id].route),
    },
    descriptors: byKey,
    navigation: {
      emit,
      navigate: (name) => store.jumpTo(ownerKey, name),
      jumpTo: (name) => store.jumpTo(ownerKey, name),
    },
  };
  const content = createElement(
    View,
    { key: "content", style: { flex: 1 } },
    state.routes.map((route) =>
      createElement(ScreenHost, {
        key: route.key,
        route,
        hidden: route.node !== active,
        overlay: false,
        // Back that leaves a tab gives focus back to what had it in the tab it reveals;
        // choosing a tab from the bar leaves focus on the bar.
        restoreFocus: () => !barFocused.current,
        style: optionsOf(route.node).sceneStyle as NativeStyle | undefined,
      }),
    ),
  );
  const barElement =
    barStyle?.display === "none"
      ? null
      : createElement(
          View,
          {
            key: "bar",
            onFocus: () => {
              barFocused.current = true;
            },
            onBlur: () => {
              barFocused.current = false;
            },
          },
          tabBar
            ? tabBar(barProps)
            : createElement(TabBar, {
                props: barProps,
                common,
                position,
                optionsOf,
                nodes: bar,
                active,
                onSelect: (node: RouteNode) => {
                  const target = descriptors[node.id].route.key;
                  const repeated = optionsOf(node).tabBarRepeatedPressBehavior as
                    { scrollToTop?: boolean; popToTop?: boolean } | undefined;
                  const event = emit({
                    type: "tabPress",
                    target,
                    canPreventDefault: !nativeTabEvents,
                    data: nativeTabEvents
                      ? { __internalTabsType: "native", isPrevented: false }
                      : {
                          behavior: {
                            scrollToTop: node === active && repeated?.scrollToTop !== false,
                            popToTop: node === active && repeated?.popToTop !== false,
                          },
                        },
                  });
                  if (node !== active && !event.defaultPrevented) store.jumpTo(ownerKey, node.name);
                },
                onLongPress: (node: RouteNode) =>
                  emit({ type: "tabLongPress", target: descriptors[node.id].route.key }),
              }),
        );
  const vertical = position === "left" || position === "right";
  const leading = position === "top" || position === "left";
  return createElement(
    View,
    { style: { flex: 1, flexDirection: vertical ? "row" : "column" } },
    leading ? barElement : null,
    content,
    leading ? null : barElement,
  );
}
interface TabBarViewProps {
  readonly props: TabBarProps;
  readonly common: Options;
  readonly position: string;
  readonly nodes: readonly RouteNode[];
  readonly active: RouteNode | undefined;
  readonly optionsOf: (node: RouteNode) => Options;
  readonly onSelect: (node: RouteNode) => void;
  readonly onLongPress: (node: RouteNode) => void;
}
const tabFocusMark = {
  position: "absolute",
  left: 12,
  right: 12,
  bottom: 4,
  height: 4,
  backgroundColor: "#ffffff",
} as const;

/** The default tab bar: one focusable Pressable per tab. */
function TabBar({
  common,
  position,
  nodes,
  active,
  optionsOf,
  onSelect,
  onLongPress,
}: TabBarViewProps) {
  const vertical = position === "left" || position === "right";
  const activeTint = String(common.tabBarActiveTintColor ?? "#0a84ff"),
    inactiveTint = String(common.tabBarInactiveTintColor ?? "#8e8e93");
  return createElement(
    View,
    {
      accessibilityRole: "tablist",
      style: [
        {
          flexDirection: vertical ? "column" : "row",
          backgroundColor: "#1c1c1e",
          [vertical ? "width" : "height"]: vertical ? 240 : 88,
        },
        common.tabBarStyle,
      ] as never,
    },
    nodes.map((node) => {
      const options = optionsOf(node);
      noteTransitionOptions(options);
      const focused = node === active,
        color = focused ? activeTint : inactiveTint;
      const icon =
        typeof options.tabBarIcon === "function"
          ? (options.tabBarIcon as (props: unknown) => ReactNode)({ focused, color, size: 28 })
          : null;
      const label =
        options.tabBarShowLabel === false
          ? null
          : createElement(
              Text,
              { style: [{ color, fontSize: 28 }, options.tabBarLabelStyle] as never },
              typeof options.tabBarLabel === "function"
                ? (options.tabBarLabel as (props: unknown) => ReactNode)({
                    focused,
                    color,
                    children: String(options.title ?? node.name),
                  })
                : tabLabel(options, node),
            );
      const badge =
        options.tabBarBadge !== undefined && options.tabBarBadge !== null
          ? createElement(
              Text,
              { style: { color: "#ffffff", fontSize: 22, marginLeft: 8 } },
              String(options.tabBarBadge),
            )
          : null;
      const testID = options.tabBarButtonTestID ?? options.tabBarTestID;
      const itemProps = {
        key: node.name,
        nativeID: typeof testID === "string" ? testID : undefined,
        testID: typeof testID === "string" ? testID : undefined,
        accessibilityRole: "tab",
        accessibilityState: { selected: focused },
        accessibilityLabel:
          typeof options.tabBarAccessibilityLabel === "string"
            ? options.tabBarAccessibilityLabel
            : undefined,
        onPress: () => onSelect(node),
        onLongPress: () => onLongPress(node),
        style: [
          {
            flex: 1,
            flexDirection: "row",
            justifyContent: "center",
            alignItems: "center",
            backgroundColor: focused
              ? (options.tabBarActiveBackgroundColor as string | undefined)
              : (options.tabBarInactiveBackgroundColor as string | undefined),
          },
          options.tabBarItemStyle,
        ] as never,
      };
      const content = [icon, label, badge];
      if (typeof options.tabBarButton === "function") {
        const Button = options.tabBarButton as ComponentType<Record<string, unknown>>;
        return createElement(Button, { ...itemProps, children: content });
      }
      return createElement(Pressable, {
        ...itemProps,
        children: ({ focused: remoteFocus }: { focused: boolean }) =>
          createElement(
            Fragment,
            null,
            ...content,
            remoteFocus
              ? createElement(View, {
                  pointerEvents: "none",
                  accessible: false,
                  style: tabFocusMark,
                })
              : null,
          ),
      } as never);
    }),
  );
}
export const Tabs = Object.assign(TabsNavigator, { Screen: ScreenNavigatorPart, Protected });

// -- the root ---------------------------------------------------------------

export interface ExpoRootProps {
  /** The app's routes, in the shape of `require.context`. */
  readonly context: RouteContext;
  /** The route to open first. */
  readonly location?: string;
  /** A store made by the caller, to drive navigation from outside. */
  readonly store?: NavigationStore;
}
/** A custom scheme includes its first segment (app://detail/2). A web URL
 * includes a host before the path (https://example.org/detail/2). */
function urlPath(url: string | undefined): string | undefined {
  if (!url) return undefined;
  let path = /^https?:\/\//i.test(url)
    ? url.replace(/^https?:\/\/[^/?#]*/i, "")
    : url.replace(/^[a-z][a-z0-9+.-]*:(?:\/\/)?/i, "");
  if (!path.startsWith("/")) path = "/" + path;
  try {
    // An invalid external link leaves the app on the current route.
    normalizeHref(path, true);
    return path;
  } catch {
    warnOnce(
      "incoming-href",
      "RNR_ROUTER_LINK",
      "The incoming link has an invalid route. The current screen stays open.",
    );
    return undefined;
  }
}

/** The root of an app with file-based routes: builds the route tree from the context,
 * opens the first route, binds the remote's Back key to the router's back and renders
 * the root layout. */
export function ExpoRoot({ context, location = "/", store: given }: ExpoRootProps) {
  const loaded = useRef(new Map<string, RouteModule | undefined>());
  const modules = useMemo(() => {
    loaded.current = new Map();
    return (node: RouteNode): RouteModule | undefined => {
      if (node.contextKey === null) return undefined;
      if (!loaded.current.has(node.contextKey))
        loaded.current.set(node.contextKey, context(node.contextKey) as RouteModule);
      return loaded.current.get(node.contextKey);
    };
  }, [context]);
  const store = useMemo(
    () =>
      given ??
      new NavigationStore(
        context.keys(),
        urlPath(nativeLinkingSystem()?.getSnapshot().initialURL) ?? location,
        {
          settings: (layout) => {
            const settings = modules(layout)?.unstable_settings;
            const initialRouteName = settings?.initialRouteName ?? settings?.anchor;
            return initialRouteName ? { initialRouteName } : undefined;
          },
        },
      ),
    // The first location is read once; later navigation goes through the store.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [context, given],
  );
  // Focus and blur reach a screen's effects after the commit that changed them: blur
  // first, then focus, so the order matches a native stack's.
  useSyncExternalStore(store.subscribe, store.getVersion);
  useLayoutEffect(() => store.dispatchBlur());
  useEffect(() => store.dispatchFocus());
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!store.canGoBack()) return false;
      store.back();
      return true;
    });
    return () => subscription.remove();
  }, [store]);
  useLayoutEffect(() => {
    if (given) {
      const initial = urlPath(nativeLinkingSystem()?.getSnapshot().initialURL);
      if (initial) store.replace(initial);
    }
    const subscription = Linking.addEventListener("url", ({ url }) => {
      const path = urlPath(url);
      if (path) store.navigate(path);
    });
    return () => subscription.remove();
  }, [store, given]);
  const identity = useMemo(() => ({ key: store.rootKey, node: store.root }), [store]);
  return createElement(RokuRouterProvider, {
    store,
    children: createElement(
      ModulesContext.Provider,
      { value: modules },
      createElement(
        ScreenContext.Provider,
        { value: identity },
        createElement(View, { style: { flex: 1 } }, createElement(RouteView, { node: store.root })),
      ),
    ),
  });
}
