import { warnOnce } from "../host/degrade";
import { RokuHostError } from "../scene/sceneGraph.types";
import {
  buildRouteTree,
  catchAllName,
  dynamicName,
  defaultChild,
  matchRoute,
  urlSegments,
  type RouteChainEntry,
  type RouteNode,
  type RouteParams,
} from "./routeTree";
import type { RouterHref, RouterSnapshot } from "./RouterStore";
import { normalizeHref } from "./RouterStore";

/** What the hooks and the imperative `router` need from a location store. The flat
 * `RouterStore` and the file-based `NavigationStore` both provide it. */
export interface RouterLike {
  getSnapshot(): RouterSnapshot;
  subscribe(listener: () => void): () => void;
  canGoBack(): boolean;
  push(href: RouterHref): void;
  replace(href: RouterHref): void;
  navigate(href: RouterHref, options?: { readonly dangerouslySingular?: boolean }): void;
  back(): void;
  dismiss(count?: number): void;
  dismissTo(href: RouterHref): void;
  dismissAll(): void;
  setParams(
    params: Readonly<Record<string, string | number | boolean | readonly string[] | undefined>>,
  ): void;
}

type HrefParams = Extract<RouterHref, { readonly pathname: string }>["params"];

function isBackHref(href: RouterHref): boolean {
  const path = typeof href === "string" ? href : href.pathname;
  return (
    (path === ".." || path === "../") &&
    (typeof href === "string" ||
      Object.values(href.params ?? {}).every((value) => value === undefined))
  );
}

export interface NavigationAction {
  readonly type: string;
  readonly target?: string;
  readonly source?: string;
  readonly payload?: unknown;
}

export type NavigatorType = "stack" | "tabs";
export type BackBehavior = "firstRoute" | "initialRoute" | "order" | "history" | "none";

/** What a mounted navigator tells the store about itself. */
export interface NavigatorConfig {
  readonly type: NavigatorType;
  readonly backBehavior?: BackBehavior;
  readonly initialRouteName?: string;
  /** Tab names in tab-bar order, for `order` back behavior. */
  readonly order?: readonly string[];
  /** Routes behind a guard that is false: navigation to them does nothing. */
  readonly blocked?: readonly string[];
  /** Screen names in the order the layout declares them (`<Stack.Screen name>`). When every
   * route of a navigator is blocked it falls back to the first declared screen that is not,
   * as Expo Router does, and only then to the layout's files. */
  readonly declared?: readonly string[];
}

export interface NavRoute {
  readonly key: string;
  readonly node: RouteNode;
  readonly path: RouteParams;
  readonly query: RouteParams;
  /** Path and query parameters together, as the screen reads them. */
  readonly params: RouteParams;
  /** The navigator a layout route holds. */
  readonly state?: NavState;
}
export interface NavState {
  readonly routes: readonly NavRoute[];
  /** The focused route. A stack's is always its last. */
  readonly index: number;
  /** Names of the tabs that were focused, oldest first. */
  readonly history: readonly string[];
}

export interface FacadeRoute {
  readonly key: string;
  readonly name: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly state?: FacadeState;
}
export interface FacadeState {
  readonly key: string;
  readonly type: "stack" | "tab";
  readonly stale: false;
  readonly index: number;
  readonly routeNames: readonly string[];
  readonly routes: readonly FacadeRoute[];
}

export type TabEvent = "tabPress" | "tabLongPress";
export type RouteEvent = "focus" | "blur" | TabEvent;
export interface NavigationEvent<T extends RouteEvent = RouteEvent> {
  readonly type: T;
  readonly target?: string;
  readonly data?: unknown;
  readonly defaultPrevented?: boolean;
  preventDefault?(): void;
}
export interface LayoutSettings {
  readonly initialRouteName?: string;
}
export interface NavigationOptions {
  /** `unstable_settings` of a layout module, read when a route is first built. */
  readonly settings?: (layout: RouteNode) => LayoutSettings | undefined;
}

export const lazyTabKey = (owner: string, name: string) =>
  owner + "/tab/" + encodeURIComponent(name);
const emptyParams: RouteParams = Object.freeze({});
const sameValue = (a: string | readonly string[], b: string | readonly string[]) =>
  Array.isArray(a) || Array.isArray(b)
    ? Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((part, index) => part === b[index])
    : a === b;
const sameParams = (a: RouteParams, b: RouteParams) => {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => key in b && sameValue(a[key], b[key]))
  );
};
const sameRoute = (route: NavRoute, entry: RouteChainEntry, query: RouteParams) =>
  route.node === entry.node && sameParams(route.path, entry.path) && sameParams(route.query, query);

/** The location of an app with file-based routes: one navigator per layout, each
 * with its own routes, nested the way the layouts nest. A stack keeps the screens a
 * push covered; tabs keep every tab that was visited. Hooks read it through
 * `RokuRouterProvider`, as they read a `RouterStore`. */
export class NavigationStore implements RouterLike {
  readonly root: RouteNode;
  private publicStates = new WeakMap<NavState, FacadeState>();
  private readonly listeners = new Set<() => void>();
  private readonly navigators = new Map<RouteNode, NavigatorConfig>();
  private readonly routeListeners = new Map<
    string,
    Map<RouteEvent, Set<(event: NavigationEvent) => void>>
  >();
  private readonly routeOptions = new Map<string, Readonly<Record<string, unknown>>>();
  private sequence = 0;
  private optionsVersion = 0;
  private version = 0;
  private readonly pendingBlur: string[] = [];
  private readonly pendingFocus: string[] = [];
  private disposed = false;
  private state: NavState = { routes: [], index: 0, history: [] };
  private byKey = new Map<string, NavRoute>();
  private focused = new Set<string>();
  private snapshot!: RouterSnapshot;
  private leaf: NavRoute | undefined;
  /** The route that holds the root layout's navigator; its key never changes. */
  readonly rootKey = "roku-root";

  constructor(
    keys: readonly string[] | RouteNode,
    initialHref: RouterHref = "/",
    private readonly options: NavigationOptions = {},
  ) {
    this.root = Array.isArray(keys) ? buildRouteTree(keys as string[]) : (keys as RouteNode);
    const chain = this.resolve(initialHref);
    this.state = this.buildState(this.root, chain.entries, 0, chain.query);
    this.refresh(false);
  }

  // -- reading --------------------------------------------------------------
  getSnapshot = (): RouterSnapshot => this.snapshot;
  subscribe = (listener: () => void): (() => void) => {
    this.assertActive();
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  get listenerCount(): number {
    return this.listeners.size;
  }
  /** The state of the navigator held by a layout route (the root layout's by `rootKey`). */
  getNavigatorState(routeKey: string): NavState | undefined {
    return routeKey === this.rootKey ? this.state : this.byKey.get(routeKey)?.state;
  }
  /** React Navigation's public state for a layout, including its nested navigators. */
  getPublicState(owner = this.rootKey): FacadeState | undefined {
    const state = this.getNavigatorState(owner);
    if (!state) return undefined;
    let result = this.publicStates.get(state);
    if (!result) {
      const layout = owner === this.rootKey ? this.root : this.getRoute(owner)?.node;
      const config = layout && this.navigators.get(layout);
      const tabs = config?.type === "tabs";
      const mounted = state.routes.map((route) => ({
        key: route.key,
        name: route.node.name,
        params: route.params,
        ...(route.state && { state: this.getPublicState(route.key) }),
      }));
      const names = layout?.children.map((child) => child.name) ?? [];
      const routeNames = tabs
        ? (config.order ?? names).filter((name) => !config.blocked?.includes(name))
        : names;
      const routes = tabs
        ? routeNames.map(
            (name) =>
              mounted.find((route) => route.name === name) ?? {
                key: lazyTabKey(owner, name),
                name,
                params: emptyParams,
              },
          )
        : mounted;
      result = {
        key: owner,
        type: tabs ? "tab" : "stack",
        stale: false,
        index: tabs
          ? Math.max(
              0,
              routes.findIndex((route) => route.key === mounted[state.index]?.key),
            )
          : state.index,
        routeNames,
        routes,
      };
      this.publicStates.set(state, result);
    }
    return result;
  }
  getRoute(key: string): NavRoute | undefined {
    return this.byKey.get(key);
  }
  /** True while the route is on the focused path: nothing covers it and every
   * navigator above it shows it. */
  isFocused(key: string): boolean {
    return this.focused.has(key);
  }
  /** Changes with every change of location, route or options. */
  getVersion = (): number => this.version + this.optionsVersion;
  getOptionsVersion = (): number => this.optionsVersion;
  getOptions(key: string): Readonly<Record<string, unknown>> {
    return this.routeOptions.get(key) ?? emptyParams;
  }
  /** The routes from the root navigator's focused route to the deepest one. */
  focusedPath(): readonly NavRoute[] {
    const path: NavRoute[] = [];
    for (let state: NavState | undefined = this.state; state;) {
      const route: NavRoute | undefined = state.routes[state.index];
      if (!route) break;
      path.push(route);
      state = route.state;
    }
    return path;
  }
  /** The navigator and route that hold a route, from the root down. */
  parentOf(key: string): NavRoute | undefined {
    const find = (state: NavState, parent: NavRoute | undefined): NavRoute | undefined => {
      for (const route of state.routes) {
        if (route.key === key) return parent;
        const inner = route.state && find(route.state, route);
        if (inner !== undefined) return inner;
      }
      return undefined;
    };
    return find(this.state, undefined);
  }

  // -- navigators -----------------------------------------------------------
  /** A mounted navigator reports how its layout behaves. */
  setNavigator(layout: RouteNode, config: NavigatorConfig): void {
    const previous = this.navigators.get(layout);
    if (
      previous &&
      previous.type === config.type &&
      previous.backBehavior === config.backBehavior &&
      previous.initialRouteName === config.initialRouteName &&
      previous.order?.join("\0") === config.order?.join("\0") &&
      previous.declared?.join("\0") === config.declared?.join("\0") &&
      previous.blocked?.join("\0") === config.blocked?.join("\0")
    )
      return;
    const before = this.navigatorType(layout);
    this.navigators.set(layout, config);
    // A screen that asked what kind of navigator holds it before the navigator
    // mounted gets the answer now.
    if (
      before !== config.type ||
      (config.type === "tabs" &&
        (previous?.order?.join("\0") !== config.order?.join("\0") ||
          previous?.blocked?.join("\0") !== config.blocked?.join("\0")))
    ) {
      this.publicStates = new WeakMap();
      this.version++;
      this.publish();
    }
  }
  /** Drops the routes of a navigator whose guard became false, as Expo Router does when
   * a `Protected` screen's guard turns off. The navigator falls back to the screens that
   * remain, or to its default screen. */
  removeBlocked(layoutRouteKey: string): void {
    const route = layoutRouteKey === this.rootKey ? undefined : this.byKey.get(layoutRouteKey);
    const state = route ? route.state : this.state,
      layout = route ? route.node : this.root,
      config = this.navigators.get(layout),
      blocked = config?.blocked;
    if (!state || !blocked?.length) return;
    if (!state.routes.some((entry) => blocked.includes(entry.node.name))) return;
    const focused = state.routes[state.index];
    let routes = state.routes.filter((entry) => !blocked.includes(entry.node.name));
    if (!routes.length) {
      const open = (entry: RouteNode) => !blocked.includes(entry.name);
      const child =
        (config?.declared ?? [])
          .map((name) => layout.children.find((entry) => entry.name === name))
          .find((entry): entry is RouteNode => entry !== undefined && open(entry)) ??
        layout.children.find(open);
      if (!child) return;
      const parentPath = route?.path ?? emptyParams,
        query = route?.query ?? emptyParams;
      routes = [
        this.buildRoute(
          [{ node: child, consumed: [], path: parentPath }],
          0,
          query,
          parentPath,
          config?.type === "tabs" ? lazyTabKey(layoutRouteKey, child.name) : undefined,
        ),
      ];
    }
    const kept = routes.indexOf(focused);
    this.commit(
      this.replaceState(layoutRouteKey, {
        routes,
        index: kept >= 0 ? kept : routes.length - 1,
        history: state.history.filter((name) => !blocked.includes(name)),
      }),
    );
  }
  navigatorType(layout: RouteNode): NavigatorType {
    return this.navigators.get(layout)?.type ?? "stack";
  }
  setOptions(key: string, options: Readonly<Record<string, unknown>>): void {
    const previous = this.routeOptions.get(key),
      next = { ...previous, ...options };
    if (previous && Object.keys(next).every((name) => previous[name] === next[name])) return;
    this.routeOptions.set(key, Object.freeze(next));
    this.optionsVersion++;
    this.publish();
  }
  /** Makes sure a tab navigator holds a route for every tab, so none waits for its
   * first visit (`lazy: false`). */
  instantiateAll(layoutRouteKey: string, names: readonly string[]): void {
    const route = layoutRouteKey === this.rootKey ? undefined : this.byKey.get(layoutRouteKey);
    const state = route ? route.state : this.state;
    const layout = route ? route.node : this.root;
    if (!state) return;
    const blocked = this.navigators.get(layout)?.blocked;
    const missing = layout.children.filter(
      (child) =>
        names.includes(child.name) &&
        !blocked?.includes(child.name) &&
        !state.routes.some((entry) => entry.node === child),
    );
    if (!missing.length) return;
    const parentPath = route?.path ?? emptyParams,
      query = route?.query ?? emptyParams;
    const added = missing.map((child) =>
      this.buildRoute(
        [{ node: child, consumed: [], path: parentPath }],
        0,
        query,
        parentPath,
        lazyTabKey(layoutRouteKey, child.name),
      ),
    );
    this.commit(
      this.replaceState(layoutRouteKey, { ...state, routes: [...state.routes, ...added] }),
    );
  }
  /** Focuses a tab of a tab navigator, keeping the tabs that were visited. */
  jumpTo(layoutRouteKey: string, name: string): void {
    this.assertActive();
    const route = layoutRouteKey === this.rootKey ? undefined : this.byKey.get(layoutRouteKey);
    // The tab listener may have replaced the enclosing stack before the default action runs.
    if (layoutRouteKey !== this.rootKey && !route?.state) return;
    const state = route ? route.state : this.state,
      layout = route ? route.node : this.root;
    const child = layout.children.find((entry) => entry.name === name);
    if (!state || !child)
      throw new RokuHostError("C09_ROUTE_NAME", `${name} is not a route of this navigator`);
    if (this.navigators.get(layout)?.blocked?.includes(name)) return;
    const parentPath = route?.path ?? emptyParams,
      query = route?.query ?? emptyParams;
    const existing = state.routes.findIndex((entry) => entry.node === child);
    let next: NavState;
    if (existing >= 0) {
      if (existing === state.index) return;
      next = { ...state, index: existing, history: [...state.history, name] };
    } else {
      const created = this.buildRoute(
        [{ node: child, consumed: [], path: parentPath }],
        0,
        query,
        parentPath,
        lazyTabKey(layoutRouteKey, child.name),
      );
      next = {
        routes: [...state.routes, created],
        index: state.routes.length,
        history: [...state.history, name],
      };
    }
    this.commit(this.replaceState(layoutRouteKey, next));
  }

  // -- navigating -----------------------------------------------------------
  canGoBack(): boolean {
    return this.pop(this.root, this.state, "back") !== null;
  }
  push(href: RouterHref): void {
    this.navigateWith(href, "push");
  }
  replace(href: RouterHref): void {
    this.navigateWith(href, "replace");
  }
  navigate(href: RouterHref, options?: { readonly dangerouslySingular?: boolean }): void {
    this.navigateWith(href, options?.dangerouslySingular ? "singular" : "navigate");
  }
  back(): void {
    this.assertActive();
    const next = this.pop(this.root, this.state, "back");
    if (next) this.commit(next);
  }
  /** Pop the named navigator, preserving covered stacks and tab state. Untargeted
   * actions bubble to an enclosing navigator that can handle them. */
  dispatchStackPop(action: NavigationAction, origin: string): boolean {
    if (action.type !== "POP" && action.type !== "POP_TO" && action.type !== "POP_TO_TOP")
      return false;
    this.assertActive();
    const payload = action.payload as
      { name?: string; count?: number; params?: HrefParams; merge?: boolean } | undefined;
    let owner = action.target ?? origin;
    for (;;) {
      const layout = owner === this.rootKey ? this.root : this.byKey.get(owner)?.node;
      const state = this.getNavigatorState(owner);
      if (!layout || !state) break;
      if (this.navigatorType(layout) === "stack") {
        const at =
          action.target && action.source && action.type !== "POP_TO_TOP"
            ? state.routes.findIndex((route) => route.key === action.source)
            : state.index;
        if (at < 0) break;
        let routes: readonly NavRoute[] | undefined;
        if (action.type === "POP_TO") {
          const node = layout.children.find((child) => child.name === payload?.name);
          if (node && !this.navigators.get(layout)?.blocked?.includes(node.name)) {
            const through = state.routes.slice(0, at + 1);
            const index = through.map((route) => route.node).lastIndexOf(node);
            const retained = through[index];
            const route = this.routeForPopTo(
              owner,
              node,
              retained,
              payload?.params,
              payload?.merge,
            );
            if (!route) break;
            if (index === state.index && route === retained) return true;
            routes = [...state.routes.slice(0, index < 0 ? at : index), route];
          }
        } else if (at > 0) {
          const count = action.type === "POP_TO_TOP" ? at : (payload?.count ?? 1);
          if (!Number.isInteger(count) || count <= 0) break;
          routes = [
            ...state.routes.slice(0, Math.max(1, at - count + 1)),
            ...state.routes.slice(at + 1),
          ];
        }
        if (routes) {
          this.commit(this.replaceState(owner, { ...state, routes, index: routes.length - 1 }));
          return true;
        }
      }
      if (action.target !== undefined || owner === this.rootKey) break;
      owner = this.parentOf(owner)?.key ?? this.rootKey;
    }
    warnOnce(
      "unhandled-stack-" + action.type,
      "RNR_NAVIGATION_ACTION",
      `No mounted stack handled ${action.type}; the current screen stays open.`,
    );
    return true;
  }

  private routeForPopTo(
    owner: string,
    node: RouteNode,
    retained: NavRoute | undefined,
    params: HrefParams,
    merge = false,
  ): NavRoute | undefined {
    if (retained && params === undefined && (merge || sameParams(retained.query, emptyParams)))
      return retained;
    const query = {
      ...(merge && retained?.query),
      ...normalizeHref({ pathname: "/", params }).params,
    };
    const path = { ...this.getRoute(owner)?.path, ...retained?.path };
    for (const segment of node.pattern) {
      const rest = catchAllName(segment);
      const name = rest ?? dynamicName(segment);
      if (!name) continue;
      const value = query[name] ?? path[name];
      // A named file cannot open until its required URL parameters have values.
      if (value == null) return undefined;
      path[name] = rest ? (Array.isArray(value) ? value : [String(value)]) : String(value);
    }
    for (const name of Object.keys(path)) delete query[name];
    if (!retained) return this.buildRoute([{ node, path, consumed: [] }], 0, Object.freeze(query));
    return this.withAddress(retained, Object.freeze(path), Object.freeze(query));
  }

  private withAddress(route: NavRoute, path: RouteParams, query: RouteParams): NavRoute {
    const moved = !sameParams(path, route.path);
    if (!moved && sameParams(query, route.query)) return route;
    let state = route.state;
    if (moved && state) {
      const routes = state.routes.map((child) => {
        const childPath = { ...path };
        // Child bindings shadow inherited bindings, just as in buildRoute.
        for (const segment of child.node.pattern) {
          const name = catchAllName(segment) ?? dynamicName(segment);
          if (name && name in child.path) childPath[name] = child.path[name];
        }
        return this.withAddress(child, Object.freeze(childPath), child.query);
      });
      state = { ...state, routes };
    }
    return { ...route, path, query, params: Object.freeze({ ...query, ...path }), state };
  }
  dismiss(count = 1): void {
    this.assertActive();
    if (!Number.isInteger(count) || count < 1)
      throw new RokuHostError("C09_DISMISS", "Dismiss count must be a positive integer");
    let state: NavState = this.state;
    for (let step = 0; step < count; step++) {
      const next = this.pop(this.root, state, "dismiss");
      if (!next) break;
      state = next;
    }
    if (state !== this.state) this.commit(state);
  }
  dismissAll(): void {
    this.assertActive();
    const next = this.pop(this.root, this.state, "dismiss", true);
    if (next) this.commit(next);
  }
  dismissTo(href: RouterHref): void {
    this.assertActive();
    if ((typeof href === "string" ? href : href.pathname).startsWith(".")) {
      if (isBackHref(href)) return this.back();
      href = this.resolveRelativeHref(href);
    }
    const target = this.resolve(href);
    const next = this.dismissIn(this.root, this.state, target.entries, 0, target.query);
    if (next === null) this.replace(href);
    else if (next !== this.state) this.commit(next);
  }
  setParams(
    params: Readonly<Record<string, string | number | boolean | readonly string[] | undefined>>,
  ): void {
    this.assertActive();
    const leaf = this.leaf;
    if (!leaf) return;
    for (const [key, value] of Object.entries(params))
      if (
        key in leaf.path &&
        (value === undefined ||
          !sameValue(Array.isArray(value) ? [...value] : String(value), leaf.path[key]))
      )
        throw new RokuHostError(
          "C09_PATH_PARAMETER",
          "Changing a path parameter requires explicit navigation",
        );
    const query: Record<string, string | readonly string[]> = { ...leaf.query };
    for (const [key, value] of Object.entries(params)) {
      if (key in leaf.path) continue;
      if (value === undefined) delete query[key];
      else query[key] = Array.isArray(value) ? Object.freeze([...value]) : String(value);
    }
    if (sameParams(query, leaf.query)) return;
    const update = (state: NavState): NavState => ({
      ...state,
      routes: state.routes.map((route, index) => {
        if (index !== state.index) return route;
        if (route.key === leaf.key) return { ...route, query, params: { ...query, ...route.path } };
        return route.state
          ? { ...route, query, params: { ...query, ...route.path }, state: update(route.state) }
          : route;
      }),
    });
    this.commit(update(this.state));
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.listeners.clear();
    this.routeListeners.clear();
  }

  // -- route events ---------------------------------------------------------
  addRouteListener(
    key: string,
    event: RouteEvent,
    listener: (event: NavigationEvent) => void,
  ): () => void {
    this.assertActive();
    let events = this.routeListeners.get(key);
    if (!events) this.routeListeners.set(key, (events = new Map()));
    let set = events.get(event);
    if (!set) events.set(event, (set = new Set()));
    set.add(listener);
    return () => {
      set.delete(listener);
    };
  }

  // -- internals ------------------------------------------------------------
  resolveRelativeHref(href: RouterHref, relativeToDirectory = false): RouterHref {
    const pathname = typeof href === "string" ? href : href.pathname;
    if (!pathname.startsWith(".") || isBackHref(href)) return href;
    const { segments, params } = this.snapshot;
    const base = segments
      .map((part) => {
        const rest = catchAllName(part);
        if (rest) {
          const value = params[rest];
          return (Array.isArray(value) ? value : [String(value ?? "")])
            .map(encodeURIComponent)
            .join("/");
        }
        const name = dynamicName(part);
        return name ? encodeURIComponent(String(params[name] ?? "")) : part;
      })
      .filter(Boolean)
      .join("/");
    const url = new URL(
      pathname,
      `https://roku.invalid/${base}${base && relativeToDirectory ? "/" : ""}`,
    );
    const path = url.pathname + url.search;
    return typeof href === "string" ? path : { ...href, pathname: path };
  }

  private resolve(href: RouterHref): {
    entries: RouteChainEntry[];
    query: RouteParams;
    pathname: string;
  } {
    const normalized = normalizeHref(href, true);
    const matched = matchRoute(this.root, normalized.pathname);
    if (matched)
      return { entries: matched, query: normalized.params, pathname: normalized.pathname };
    // No route matches: the app's +not-found screen, or a bare one, at the path as written.
    const segments = urlSegments(normalized.pathname);
    const node: RouteNode = {
      ...(this.root.notFound ?? {
        id: "+not-found",
        name: "+not-found",
        contextKey: null,
        layout: false,
        children: [],
      }),
      pattern: segments.map((part) => part.replace(/^[[(]|[\])]$/g, "_")),
    };
    return {
      entries: [{ node, consumed: segments, path: emptyParams }],
      query: normalized.params,
      pathname: normalized.pathname,
    };
  }

  private newKey(): string {
    return `roku-route-${++this.sequence}`;
  }
  private buildRoute(
    chain: readonly RouteChainEntry[],
    index: number,
    query: RouteParams,
    inherited: RouteParams = emptyParams,
    key = this.newKey(),
  ): NavRoute {
    const entry = chain[index],
      path = Object.freeze({ ...inherited, ...entry.path }),
      route: NavRoute = {
        key,
        node: entry.node,
        path,
        query,
        params: Object.freeze({ ...query, ...path }),
      };
    if (!entry.node.layout) return route;
    return { ...route, state: this.buildState(entry.node, chain, index + 1, query, path) };
  }
  /** The navigator a new layout route starts with: the routes the chain names, below
   * the layout's `initialRouteName` screen when it has one. */
  private buildState(
    layout: RouteNode,
    chain: readonly RouteChainEntry[],
    index: number,
    query: RouteParams,
    inherited: RouteParams = emptyParams,
  ): NavState {
    const routes: NavRoute[] = [];
    let target: RouteChainEntry[];
    if (index < chain.length) target = chain.slice(index);
    else {
      const child = defaultChild(layout);
      target = child ? [{ node: child, consumed: [], path: emptyParams }] : [];
    }
    const initial = this.options.settings?.(layout)?.initialRouteName;
    if (initial && target[0] && target[0].node.name !== initial) {
      const node = layout.children.find((child) => child.name === initial);
      if (node)
        routes.push(
          this.buildRoute([{ node, consumed: [], path: emptyParams }], 0, query, inherited),
        );
    }
    if (target.length) routes.push(this.buildRoute(target, 0, query, inherited));
    return {
      routes,
      index: Math.max(0, routes.length - 1),
      history: routes.map((route) => route.node.name),
    };
  }

  private navigateWith(href: RouterHref, mode: "push" | "replace" | "navigate" | "singular"): void {
    this.assertActive();
    if ((typeof href === "string" ? href : href.pathname).startsWith(".")) {
      if (isBackHref(href)) return this.back();
      href = this.resolveRelativeHref(href);
    }
    const target = this.resolve(href);
    const next = this.apply(this.root, this.state, target.entries, 0, target.query, mode);
    if (next !== this.state) this.commit(next);
  }

  private apply(
    layout: RouteNode,
    state: NavState,
    chain: readonly RouteChainEntry[],
    i: number,
    query: RouteParams,
    mode: "push" | "replace" | "navigate" | "singular",
    owner: string = this.rootKey,
  ): NavState {
    const entry = chain[i],
      leaf = i === chain.length - 1,
      type = this.navigatorType(layout);
    if (this.navigators.get(layout)?.blocked?.includes(entry.node.name)) return state;
    const focused = state.routes[state.index];
    const parentPath = i > 0 ? chain[i - 1].path : emptyParams;
    if (type === "tabs") {
      const existing = state.routes.findIndex((route) => route.node === entry.node);
      let routes = state.routes;
      let at = existing;
      if (existing >= 0) {
        const route = state.routes[existing];
        let updated = route;
        if (leaf) {
          if (!sameRoute(route, entry, query))
            updated = {
              ...route,
              path: entry.path,
              query,
              params: Object.freeze({ ...query, ...entry.path }),
            };
        } else if (route.state)
          updated = {
            ...route,
            path: entry.path,
            query,
            params: Object.freeze({ ...query, ...entry.path }),
            state: this.apply(route.node, route.state, chain, i + 1, query, mode, route.key),
          };
        if (updated !== route)
          routes = routes.map((item, index) => (index === existing ? updated : item));
      } else {
        const created = this.buildRoute(
          chain,
          i,
          query,
          parentPath,
          lazyTabKey(owner, entry.node.name),
        );
        routes = [...routes, created];
        at = routes.length - 1;
      }
      if (routes === state.routes && at === state.index) return state;
      return {
        routes,
        index: at,
        history: at === state.index ? state.history : [...state.history, entry.node.name],
      };
    }
    // A stack. A layout that is already in front takes the rest of the path itself.
    if (!leaf && focused && focused.node === entry.node && focused.state) {
      const inner = this.apply(focused.node, focused.state, chain, i + 1, query, mode, focused.key);
      const sameQuery = sameParams(focused.query, query);
      if (inner === focused.state && sameQuery) return state;
      const updated: NavRoute = {
        ...focused,
        state: inner,
        query,
        params: Object.freeze({ ...query, ...focused.path }),
      };
      return {
        ...state,
        routes: state.routes.map((route, index) => (index === state.index ? updated : route)),
      };
    }
    if (
      leaf &&
      focused &&
      mode !== "push" &&
      mode !== "replace" &&
      sameRoute(focused, entry, query)
    )
      return state;
    if (mode === "singular") {
      for (let index = state.routes.length - 1; index >= 0; index--)
        if (leaf && sameRoute(state.routes[index], entry, query)) {
          if (index === state.index) return state;
          return { ...state, routes: state.routes.slice(0, index + 1), index };
        }
    }
    const created = this.buildRoute(chain, i, query, parentPath);
    if (mode === "replace" && state.routes.length) {
      const routes = [...state.routes.slice(0, state.index), created];
      return { routes, index: routes.length - 1, history: state.history };
    }
    const routes = [...state.routes.slice(0, state.index + 1), created];
    return { routes, index: routes.length - 1, history: state.history };
  }

  /** One step back along the focused path, deepest navigator first, or null when
   * nothing can go back. `dismiss` pops only stacks; `back` also follows a tab
   * navigator's back behavior. */
  private pop(
    layout: RouteNode,
    state: NavState,
    kind: "back" | "dismiss",
    all = false,
    owner: string = this.rootKey,
  ): NavState | null {
    const focused = state.routes[state.index];
    if (focused?.state) {
      const inner = this.pop(focused.node, focused.state, kind, all, focused.key);
      if (inner)
        return {
          ...state,
          routes: state.routes.map((route, index) =>
            index === state.index ? { ...route, state: inner } : route,
          ),
        };
    }
    const config = this.navigators.get(layout);
    if (!config || config.type === "stack") {
      if (state.index < 1) return null;
      const keep = all ? 1 : state.index;
      return { ...state, routes: state.routes.slice(0, keep), index: keep - 1 };
    }
    if (kind === "dismiss") return null;
    const behavior = config.backBehavior ?? "firstRoute";
    const names = config.order ?? layout.children.map((child) => child.name);
    const activate = (name: string): NavState | null => {
      const existing = state.routes.findIndex((route) => route.node.name === name);
      if (existing >= 0)
        return existing === state.index
          ? null
          : { ...state, index: existing, history: [...state.history.slice(0, -1)] };
      const child = layout.children.find((entry) => entry.name === name);
      if (!child) return null;
      const parent = focused?.path ?? emptyParams,
        query = focused?.query ?? emptyParams;
      const created = this.buildRoute(
        [{ node: child, consumed: [], path: emptyParams }],
        0,
        query,
        parent,
        lazyTabKey(owner, child.name),
      );
      return {
        routes: [...state.routes, created],
        index: state.routes.length,
        history: [...state.history.slice(0, -1)],
      };
    };
    const current = focused?.node.name;
    if (behavior === "none") return null;
    if (behavior === "history") {
      const history = state.history.slice(0, -1);
      for (let index = history.length - 1; index >= 0; index--) {
        const name = history[index];
        const at = state.routes.findIndex((route) => route.node.name === name);
        if (at >= 0 && at !== state.index) return { ...state, index: at, history };
      }
      return null;
    }
    if (behavior === "order") {
      const at = names.indexOf(current ?? "");
      return at > 0 ? activate(names[at - 1]) : null;
    }
    const eligible = (name: string) => !config.blocked?.includes(name);
    const initial =
      behavior === "initialRoute"
        ? (config.initialRouteName ?? this.options.settings?.(layout)?.initialRouteName)
        : undefined;
    const first =
      initial && names.includes(initial) && eligible(initial) ? initial : names.find(eligible);
    return first && first !== current ? activate(first) : null;
  }

  private dismissIn(
    layout: RouteNode,
    state: NavState,
    chain: readonly RouteChainEntry[],
    i: number,
    query: RouteParams,
  ): NavState | null {
    const entry = chain[i],
      leaf = i === chain.length - 1,
      focused = state.routes[state.index];
    if (this.navigatorType(layout) === "tabs") {
      const at = state.routes.findIndex((route) => route.node === entry.node);
      if (at < 0) return null;
      if (leaf) return at === state.index ? state : { ...state, index: at };
      const route = state.routes[at];
      const inner = route.state && this.dismissIn(route.node, route.state, chain, i + 1, query);
      if (!inner) return null;
      return {
        ...state,
        index: at,
        routes: state.routes.map((item, index) =>
          index === at ? { ...item, state: inner } : item,
        ),
      };
    }
    if (!leaf && focused?.node === entry.node && focused.state) {
      const inner = this.dismissIn(focused.node, focused.state, chain, i + 1, query);
      if (inner === null) return null;
      if (inner === focused.state) return state;
      return {
        ...state,
        routes: state.routes.map((route, index) =>
          index === state.index ? { ...route, state: inner } : route,
        ),
      };
    }
    for (let index = state.index; index >= 0; index--) {
      const route = state.routes[index];
      if (route.node !== entry.node) continue;
      if (leaf ? !sameRoute(route, entry, query) : false) continue;
      if (index === state.index) return state;
      return { ...state, routes: state.routes.slice(0, index + 1), index };
    }
    return null;
  }

  /** A new state for the navigator of one route, with the routes above it rebuilt. */
  private replaceState(layoutRouteKey: string, next: NavState): NavState {
    if (layoutRouteKey === this.rootKey) return next;
    const update = (state: NavState): NavState => ({
      ...state,
      routes: state.routes.map((route) => {
        if (route.key === layoutRouteKey) return { ...route, state: next };
        return route.state ? { ...route, state: update(route.state) } : route;
      }),
    });
    return update(this.state);
  }

  private commit(next: NavState): void {
    if (next === this.state) return;
    this.state = next;
    this.refresh(true);
  }

  /** Recomputes what is derived from the state, then tells listeners and routes. */
  private refresh(notify: boolean): void {
    const byKey = new Map<string, NavRoute>(),
      index = (state: NavState) => {
        for (const route of state.routes) {
          byKey.set(route.key, route);
          if (route.state) index(route.state);
        }
      };
    index(this.state);
    const path = this.focusedPath(),
      focused = new Set<string>([this.rootKey, ...path.map((route) => route.key)]);
    const previousFocused = this.focused;
    this.byKey = byKey;
    this.focused = focused;
    this.leaf = path[path.length - 1];
    for (const key of this.routeOptions.keys()) if (!byKey.has(key)) this.routeOptions.delete(key);
    this.snapshot = this.describe(path);
    if (!notify) return;
    this.version++;
    for (const key of previousFocused) if (!focused.has(key)) this.pendingBlur.push(key);
    for (const key of focused) if (!previousFocused.has(key)) this.pendingFocus.push(key);
    this.publish();
  }

  /** Tells the screens that lost focus. The root calls it in a layout effect, after the
   * screens that came back have asked for focus and before any effect runs. */
  dispatchBlur(): void {
    for (const key of this.pendingBlur.splice(0)) this.emit(key, "blur");
  }
  /** Tells the screens that gained focus, in the root's effect: after the effects of
   * the screens that mounted. */
  dispatchFocus(): void {
    for (const key of this.pendingFocus.splice(0)) this.emit(key, "focus");
  }

  private describe(path: readonly NavRoute[]): RouterSnapshot {
    const leaf = path[path.length - 1];
    const previous = this.snapshot;
    if (!leaf)
      return (
        previous ??
        Object.freeze({
          key: "roku-route-none",
          href: "/",
          pathname: "/",
          params: emptyParams,
          queryParams: emptyParams,
          segments: Object.freeze([]),
        })
      );
    const pathname = this.pathnameOf(path),
      search = Object.keys(leaf.query)
        .sort()
        .flatMap((key) =>
          (Array.isArray(leaf.query[key])
            ? (leaf.query[key] as string[])
            : [leaf.query[key] as string]
          ).map((value) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`),
        )
        .join("&"),
      href = pathname + (search ? `?${search}` : ""),
      segments = path.flatMap((route) => route.node.pattern);
    if (
      previous &&
      previous.key === leaf.key &&
      previous.href === href &&
      previous.segments.join("/") === segments.join("/") &&
      sameParams(previous.params, leaf.params)
    )
      return previous;
    return Object.freeze({
      key: leaf.key,
      href,
      pathname,
      params: leaf.params,
      queryParams: leaf.query,
      segments: Object.freeze(segments),
    });
  }

  /** The URL of the focused path: each route's pattern with its parameters filled in. */
  pathnameOf(path: readonly NavRoute[]): string {
    const parts: string[] = [];
    for (const route of path)
      for (const part of route.node.pattern) {
        if (/^\([^/]+\)$/.test(part)) continue;
        const rest = /^\[\.\.\.([^\]]+)\]$/.exec(part)?.[1],
          one = /^\[([^\]]+)\]$/.exec(part)?.[1];
        if (rest) {
          const value = route.path[rest];
          parts.push(
            ...(Array.isArray(value) ? value : [String(value ?? "")]).map(encodeURIComponent),
          );
        } else if (one) parts.push(encodeURIComponent(String(route.path[one] ?? "")));
        else parts.push(part);
      }
    return "/" + parts.join("/");
  }

  private emit(key: string, event: RouteEvent): void {
    this.emitRouteEvent({ type: event, target: key });
  }
  emitRouteEvent(event: NavigationEvent, scope?: readonly string[]): void {
    const listeners =
      event.target !== undefined
        ? this.routeListeners.get(event.target)?.get(event.type)
        : new Set(
            scope?.flatMap((key) => [...(this.routeListeners.get(key)?.get(event.type) ?? [])]),
          );
    if (listeners) for (const listener of [...listeners]) listener(event);
  }
  private publish(): void {
    for (const listener of [...this.listeners]) listener();
  }
  private assertActive(): void {
    if (this.disposed) throw new RokuHostError("C09_ROUTER_DISPOSED", "The router was disposed");
  }
}
