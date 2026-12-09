import { afterAll, beforeAll, expect, it } from "vitest";
import { installWebRuntime } from "./installWebRuntime";

let RokuURL: typeof URL;
let RokuParams: typeof URLSearchParams;
let release: () => void;

beforeAll(() => {
  const target: Record<string, unknown> = {};
  release = installWebRuntime(undefined, target);
  RokuURL = target.URL as typeof URL;
  RokuParams = target.URLSearchParams as typeof URLSearchParams;
});
afterAll(() => release());

function components(url: URL) {
  return {
    href: url.href,
    origin: url.origin,
    protocol: url.protocol,
    username: url.username,
    password: url.password,
    host: url.host,
    hostname: url.hostname,
    port: url.port,
    pathname: url.pathname,
    search: url.search,
    hash: url.hash,
    json: url.toJSON(),
    string: String(url),
    parameters: [...url.searchParams],
  };
}

const base = "https://fixture.invalid:8443/library/films?genre=comedy#top";

it.each([
  [" HTTPS://XN--MNICH-KVA.example:443/café/😀?q=a%2Fb#chapitre 1 "],
  ["https://user:p%40ss@fixture.invalid:9090/play"],
  ["http://0177.0.0.1:80/health"],
  ["http://0x7f.1/audio"],
  ["http://2130706433/stream"],
  ["http://[2001:0db8:0:0:0:0:0:1]:8080/manifest"],
  ["http://[::ffff:192.0.2.128]/"],
  ["ftp://mirror.example:21/download"],
  ["wss://socket.example:443/channels"],
  ["ws://socket.example:80/channels"],
  ["file:///c|/media/../films/one.mp4"],
  ["file://localhost/var/tmp/channel.zip"],
  ["file://nas.example/share/videos/poster.jpg"],
  ["../cover.jpg", "file:///D:/library/movies/"],
  ["pkg:/images/tile%20art.jpg"],
  ["custom://opaque-host/folder/file"],
  ["custom:station%20id?name=Hi#intro"],
  ["data:text/plain,hello%20world#start"],
  ["blob:https://fixture.invalid/01234"],
  ["blob:data:text/plain,hello"],
  ["mailto:viewer@example.invalid?subject=Roku%20TV"],
  ["", base],
  ["?season=2", base],
  ["#credits", base],
  ["//cdn.example/track.en.vtt", base],
  ["/watch/./films/%2e%2e/live", base],
  ["../covers/%2E/film.webp", base],
  ["..\\preview\\episode", base],
  ["./catchup?token=á&empty=&#part", base],
  ["HTTPS:artwork/next.webp", base],
] as const)("parses app, media and relative URLs %#", (input, relativeTo?: string) => {
  const expected = new URL(input, relativeTo);
  expect(components(new RokuURL(input, relativeTo))).toEqual(components(expected));
  expect(RokuURL.canParse(input, relativeTo)).toBe(true);
  expect(RokuURL.parse(input, relativeTo)?.href).toBe(expected.href);
});

it.each([
  ["relative"],
  ["/x", "invalid"],
  ["https://"],
  ["http://[::1"],
  ["http://[1::2::3]/"],
  ["http://[::ffff:999.0.0.1]/"],
  ["http://[::ffff:192.0.2]/"],
  ["https://fixture.invalid:65536/a"],
  ["https://fixture.invalid:music/a"],
  ["http://256.0.0.1/"],
  ["http://127.0.0.1.1/"],
  ["https://space here.example/"],
  ["https://percent%23.example/"],
  ["https://%FF.example/"],
  ["file://viewer@nas.example/share"],
  ["?query", "data:text/plain,opaque"],
] as const)("rejects invalid destinations %#", (input, relativeTo?: string) => {
  expect(() => new URL(input, relativeTo)).toThrow(TypeError);
  expect(() => new RokuURL(input, relativeTo)).toThrow(TypeError);
  expect(RokuURL.canParse(input, relativeTo)).toBe(false);
  expect(RokuURL.parse(input, relativeTo)).toBeNull();
});

it("keeps a live query object while apps edit a destination and replace its href", () => {
  const native = new URL(base);
  const portable = new RokuURL(base);
  const query = portable.searchParams;
  const edits = [
    ["protocol", "http"],
    ["username", "view er"],
    ["password", "p@ss#word"],
    ["hostname", "XN--BCHER-KVA.example"],
    ["host", "media.example:8000"],
    ["port", "80"],
    ["port", ""],
    ["pathname", "library/now playing"],
    ["search", "?q=one%20two&tag=z&tag=a"],
    ["hash", "part #2"],
    ["search", ""],
    ["hash", ""],
    ["href", "https://fixture.invalid/watch?next=trailer#controls"],
  ] as const;
  for (const [key, value] of edits) {
    native[key] = value;
    portable[key] = value;
    expect(components(portable), key).toEqual(components(native));
    expect(portable.searchParams).toBe(query);
  }
  query.append("next", "preview");
  expect(query.getAll("next")).toEqual(["trailer", "preview"]);
  expect(portable.href).toBe("https://fixture.invalid/watch?next=trailer&next=preview#controls");
  expect(() => (portable.href = "not a destination")).toThrow(TypeError);
  expect(portable.href).toBe("https://fixture.invalid/watch?next=trailer&next=preview#controls");
});

it.each(["file:///tmp/a.jpg", "data:text/plain,hello", "https://fixture.invalid/path"])(
  "retains valid components after forbidden changes to %s",
  (input) => {
    const native = new URL(input);
    const portable = new RokuURL(input);
    for (const [key, value] of [
      ["hostname", "bad host"],
      ["host", "[invalid"],
      ["port", "65536"],
      ["protocol", "3oops"],
      ["password", "password"],
      ["username", "view er"],
      ["pathname", "/new file"],
    ] as const) {
      native[key] = value;
      portable[key] = value;
      expect(components(portable), key).toEqual(components(native));
    }
  },
);

const queryInputs = [
  {
    kind: "query string",
    initializer: "?name=one+two&name=%F0%9F%8C%B6&key&space%20name=x%2By&&broken=%FF&bad=%Z",
  },
  { kind: "record", initializer: { title: "a 😀 b", ["\ud800"]: "\udc00", empty: "" } },
  {
    kind: "ordered pairs",
    initializer: [
      ["tag", "z"],
      ["name", "a b"],
      ["tag", "a"],
    ],
  },
] satisfies { kind: string; initializer: string | Record<string, string> | string[][] }[];

it.each(queryInputs)("reads query values from a $kind", ({ initializer }) => {
  const native = new URLSearchParams(initializer);
  const portable = new RokuParams(initializer);
  expect(portable.size).toBe(native.size);
  expect([...portable.keys()]).toEqual([...native.keys()]);
  expect([...portable.values()]).toEqual([...native.values()]);
  expect([...portable.entries()]).toEqual([...native.entries()]);
  expect(portable.toString()).toBe(native.toString());
  const visited: string[][] = [];
  portable.forEach(function (this: string[][], value, name, owner) {
    expect(this).toBe(visited);
    expect(owner).toBe(portable);
    visited.push([name, value]);
  }, visited);
  expect(visited).toEqual([...native]);
  expect([...new RokuParams(portable)]).toEqual([...native]);
});

it("preserves duplicate query values when deleting one pair, sorting or replacing a key", () => {
  const query = new RokuParams("z=first&tag=z&tag=duplicate&tag=z&tag=a&key=");
  expect(query.has("tag", "missing")).toBe(false);
  expect(query.has("tag", "duplicate")).toBe(true);
  expect(query.get("missing")).toBeNull();
  expect(query.getAll("missing")).toEqual([]);
  query.delete("tag", "duplicate");
  expect(query.getAll("tag")).toEqual(["z", "z", "a"]);
  query.sort();
  expect([...query]).toEqual([
    ["key", ""],
    ["tag", "z"],
    ["tag", "z"],
    ["tag", "a"],
    ["z", "first"],
  ]);
  query.set("tag", "replacement");
  query.set("new", "tail");
  query.delete("key");
  expect(query.toString()).toBe("tag=replacement&z=first&new=tail");
  expect(() => new RokuParams([["one-item"]])).toThrow(TypeError);
  expect(() => new RokuParams([["one", "two", "three"]])).toThrow(TypeError);
});
