// The route tree of an Expo Router app: file names to layouts and screens, and
// a URL to the chain of routes it opens. The input is what Expo Router's own
// `require.context` gives it: a list of keys such as "./(tabs)/settings.tsx".
// Nothing here renders or touches a native host.

export type RouteParams = Readonly<Record<string, string | readonly string[]>>;

export interface RouteNode {
  /** The route's path from the root layout, such as "(tabs)/settings". "" for the root. */
  readonly id: string;
  /** The name a parent navigator knows it by: "index", "[id]", "(tabs)", "a/b". */
  readonly name: string;
  /** The module's key in the context, or null for the generated root layout. */
  readonly contextKey: string | null;
  /** True for a directory with a `_layout` file (or the root). */
  readonly layout: boolean;
  /** The children of a layout, in file order. */
  readonly children: readonly RouteNode[];
  /** The URL pattern below the parent layout: groups, static, [dynamic] and [...rest]
   * segments. A trailing "index" is dropped. */
  readonly pattern: readonly string[];
  /** The `+not-found` screen of a root layout, when the app has one. */
  readonly notFound?: RouteNode;
}

export interface RouteChainEntry {
  readonly node: RouteNode;
  /** The URL segments this route took, groups excluded. */
  readonly consumed: readonly string[];
  /** Path parameters of this route and every route above it. */
  readonly path: RouteParams;
}

const extension = /\.(?:[jt]sx?|mjs|cjs)$/;
export const isGroup = (segment: string) => /^\([^/]+\)$/.test(segment);
export const dynamicName = (segment: string) => /^\[(?!\.\.\.)([^\]/]+)\]$/.exec(segment)?.[1];
export const catchAllName = (segment: string) => /^\[\.\.\.([^\]/]+)\]$/.exec(segment)?.[1];

/** The route file name without its folder-relative prefix and extension, and without
 * the platform suffix the Roku build has already selected. */
function routePath(key: string): string[] | null {
  let path = key.replace(/^\.\//, "").replace(extension, "");
  if (/\.d$/.test(path)) return null;
  path = path.replace(/\.(?:roku|tv|native)$/, "");
  const parts = path.split("/");
  const last = parts[parts.length - 1];
  if (last === "+html" || last.endsWith("+api") || /\.(?:web|ios|android)$/.test(last)) return null;
  return parts;
}

interface Folder {
  readonly files: Map<string, string>;
  readonly folders: Map<string, Folder>;
  layout?: string;
}
const folder = (): Folder => ({ files: new Map(), folders: new Map() });

function patternOf(name: string, leaf: boolean): string[] {
  const parts = name.split("/");
  if (leaf && parts[parts.length - 1] === "index") parts.pop();
  return parts;
}

function buildLayout(id: string, name: string, key: string | null, from: Folder): RouteNode {
  const children: RouteNode[] = [];
  let notFound: RouteNode | undefined;
  const visit = (current: Folder, prefix: string) => {
    for (const [file, contextKey] of current.files) {
      const childName = prefix + file;
      const node: RouteNode = {
        id: id ? `${id}/${childName}` : childName,
        name: childName,
        contextKey,
        layout: false,
        children: [],
        pattern: patternOf(childName, true),
      };
      if (file === "+not-found") notFound = node;
      else children.push(node);
    }
    for (const [directory, inner] of current.folders) {
      if (inner.layout !== undefined) {
        const childName = prefix + directory;
        children.push({
          ...buildLayout(id ? `${id}/${childName}` : childName, childName, inner.layout, inner),
          pattern: patternOf(childName, false),
        });
      } else visit(inner, `${prefix}${directory}/`);
    }
  };
  visit(from, "");
  const node: RouteNode = {
    id,
    name,
    contextKey: key,
    layout: true,
    children,
    pattern: patternOf(name, false),
  };
  return notFound ? { ...node, notFound } : node;
}

/** Builds the tree from the keys of a route context. Layouts are the directories that
 * hold a `_layout` file; a directory without one only prefixes its files' names. */
export function buildRouteTree(keys: readonly string[]): RouteNode {
  const root = folder();
  for (const key of keys) {
    const parts = routePath(key);
    if (!parts) continue;
    let current = root;
    for (const directory of parts.slice(0, -1)) {
      let next = current.folders.get(directory);
      if (!next) current.folders.set(directory, (next = folder()));
      current = next;
    }
    const file = parts[parts.length - 1];
    if (file === "_layout") current.layout = key;
    else current.files.set(file, key);
  }
  const node = buildLayout("", "", root.layout ?? null, root);
  return { ...node, pattern: [] };
}

/** The decoded URL segments of a pathname, groups kept (an href may name one). */
export function urlSegments(pathname: string): string[] {
  return pathname
    .split("/")
    .filter(Boolean)
    .map((part) => {
      try {
        return decodeURIComponent(part);
      } catch {
        return part;
      }
    });
}

type Weighted = { chain: RouteChainEntry[]; score: number[]; explicit: number };

function matchSegments(
  node: RouteNode,
  segments: readonly string[],
): {
  consumed: string[];
  params: Record<string, string | string[]>;
  rest: string[];
  score: number[];
  explicit: number;
} | null {
  let index = 0,
    explicit = 0;
  const consumed: string[] = [],
    params: Record<string, string | string[]> = {},
    score: number[] = [];
  for (const part of node.pattern) {
    if (isGroup(part)) {
      if (segments[index] === part) {
        index++;
        explicit++;
      }
      continue;
    }
    const dynamic = dynamicName(part),
      rest = catchAllName(part);
    if (rest) {
      if (index >= segments.length) return null;
      const values = segments.slice(index);
      params[rest] = values;
      consumed.push(...values);
      score.push(...values.map(() => 2));
      index = segments.length;
    } else if (dynamic) {
      if (index >= segments.length) return null;
      params[dynamic] = segments[index];
      consumed.push(segments[index]);
      score.push(1);
      index++;
    } else {
      if (segments[index] !== part) return null;
      consumed.push(part);
      score.push(0);
      index++;
    }
  }
  return { consumed, params, rest: segments.slice(index), score, explicit };
}

function collect(
  layout: RouteNode,
  segments: readonly string[],
  inherited: RouteParams,
  out: Weighted[],
  prefix: RouteChainEntry[],
  score: number[],
  explicit: number,
): void {
  for (const child of layout.children) {
    const hit = matchSegments(child, segments);
    if (!hit) continue;
    const path = { ...inherited, ...hit.params },
      entry: RouteChainEntry = { node: child, consumed: hit.consumed, path },
      next = [...score, ...hit.score];
    if (!child.layout) {
      if (hit.rest.length === 0)
        out.push({ chain: [...prefix, entry], score: next, explicit: explicit + hit.explicit });
    } else collect(child, hit.rest, path, out, [...prefix, entry], next, explicit + hit.explicit);
  }
}

const better = (a: Weighted, b: Weighted): boolean => {
  const length = Math.min(a.score.length, b.score.length);
  for (let index = 0; index < length; index++)
    if (a.score[index] !== b.score[index]) return a.score[index] < b.score[index];
  if (a.explicit !== b.explicit) return a.explicit > b.explicit;
  return false;
};

/** The chain of routes (root layout's child first) a pathname opens, or null.
 * Static segments beat dynamic ones, and those beat a catch-all; a group named in
 * the pathname beats one that is only passed through. */
export function matchRoute(root: RouteNode, pathname: string): RouteChainEntry[] | null {
  const found: Weighted[] = [];
  collect(root, urlSegments(pathname), {}, found, [], [], 0);
  let best: Weighted | undefined;
  for (const candidate of found) if (!best || better(candidate, best)) best = candidate;
  if (best) return best.chain;
  return null;
}

/** The URL segments of a route pattern for display: `[id]` stays as written. */
export function patternSegments(chain: readonly RouteChainEntry[]): string[] {
  return chain.flatMap((entry) => entry.node.pattern);
}

export function defaultChild(layout: RouteNode): RouteNode | undefined {
  return (
    layout.children.find((child) => child.name === "index" || child.name.endsWith("/index")) ??
    layout.children[0]
  );
}
