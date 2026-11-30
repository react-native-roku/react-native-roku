import { expect, it } from "vitest";
import { buildRouteTree, matchRoute, patternSegments, type RouteNode } from "./routeTree";

const tree = (...keys: string[]) => buildRouteTree(keys.map((key) => `./${key}.tsx`));
const names = (node: RouteNode): string[] => node.children.map((child) => child.name);
const open = (root: RouteNode, pathname: string) => {
  const chain = matchRoute(root, pathname);
  return chain && { names: chain.map((entry) => entry.node.name), params: chain.at(-1)!.path };
};

it("a folder with a _layout is a navigator; one without only prefixes its files", () => {
  const root = tree(
    "_layout",
    "index",
    "(tabs)/_layout",
    "(tabs)/feed",
    "plain/one",
    "plain/two",
    "detail/_layout",
    "detail/[id]",
  );
  expect(root.contextKey).toBe("./_layout.tsx");
  expect(names(root).sort()).toEqual(
    ["(tabs)", "detail", "index", "plain/one", "plain/two"].sort(),
  );
  expect(names(root.children.find((child) => child.name === "(tabs)")!)).toEqual(["feed"]);
});

it("an app without a root _layout still has a root", () => {
  const root = tree("index");
  expect(root.contextKey).toBeNull();
  expect(root.layout).toBe(true);
  expect(open(root, "/")?.names).toEqual(["index"]);
});

it("matches static before dynamic before catch-all, and groups are transparent", () => {
  const root = tree(
    "_layout",
    "index",
    "settings",
    "[slug]",
    "[...rest]",
    "(tabs)/_layout",
    "(tabs)/feed",
    "detail/[id]",
    "files/[...path]",
  );
  expect(open(root, "/")?.names).toEqual(["index"]);
  expect(open(root, "/settings")?.names).toEqual(["settings"]);
  expect(open(root, "/other")).toEqual({ names: ["[slug]"], params: { slug: "other" } });
  expect(open(root, "/feed")?.names).toEqual(["(tabs)", "feed"]);
  expect(open(root, "/(tabs)/feed")?.names).toEqual(["(tabs)", "feed"]);
  expect(open(root, "/detail/7")).toEqual({ names: ["detail/[id]"], params: { id: "7" } });
  expect(open(root, "/files/a/b/c")).toEqual({
    names: ["files/[...path]"],
    params: { path: ["a", "b", "c"] },
  });
  expect(open(root, "/a/b/c")?.names).toEqual(["[...rest]"]);
});

it("a group named in the path picks that group among routes with the same URL", () => {
  const root = tree("(a)/_layout", "(a)/index", "(b)/_layout", "(b)/index");
  expect(open(root, "/(b)")?.names).toEqual(["(b)", "index"]);
  expect(open(root, "/(a)")?.names).toEqual(["(a)", "index"]);
  expect(open(root, "/")?.names).toEqual(["(a)", "index"]);
});

it("parameters of a layout folder reach the routes below it", () => {
  const root = tree("_layout", "[org]/_layout", "[org]/index", "[org]/members/[id]");
  const chain = matchRoute(root, "/acme/members/9")!;
  expect(chain.map((entry) => entry.node.name)).toEqual(["[org]", "members/[id]"]);
  expect(chain.at(-1)!.path).toEqual({ org: "acme", id: "9" });
  expect(patternSegments(chain)).toEqual(["[org]", "members", "[id]"]);
});

it("keeps +not-found out of the routes and drops files that are not routes", () => {
  const root = buildRouteTree([
    "./_layout.tsx",
    "./+not-found.tsx",
    "./+html.tsx",
    "./api/user+api.ts",
    "./home.web.tsx",
    "./home.roku.tsx",
    "./types.d.ts",
  ]);
  expect(names(root)).toEqual(["home"]);
  expect(root.notFound?.contextKey).toBe("./+not-found.tsx");
  expect(matchRoute(root, "/missing")).toBeNull();
});

it("decodes path segments", () => {
  const root = tree("[name]");
  expect(open(root, "/a%20b")?.params).toEqual({ name: "a b" });
});
