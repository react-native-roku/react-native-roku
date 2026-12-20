// Run with: node --test roku/*.test.mjs  (Node 24 or newer)
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  effectiveSrc,
  invalidHeader,
  resolveRokuFormat,
  resolveSource,
  sourceIdentity,
} from "./source.ts";
import { resetWarnings } from "./warn.ts";

let warnings;
beforeEach(() => {
  resetWarnings();
  warnings = [];
  console.warn = (...args) => warnings.push(args.join(" "));
});

// What src/Video.tsx sends for <Video source={{ uri }} /> with nothing else set.
const plain = (uri, extra = {}) => ({
  uri,
  isNetwork: true,
  isAsset: false,
  isLocalAssetFile: false,
  shouldCache: false,
  type: "",
  mainVer: 0,
  patchVer: 0,
  requestHeaders: [],
  startPosition: -1,
  ...extra,
});

test("finds the stream format from the type or the address", () => {
  assert.equal(resolveRokuFormat("https://cdn.invalid/a.m3u8"), "hls");
  assert.equal(resolveRokuFormat("https://cdn.invalid/a.mpd?token=1"), "dash");
  assert.equal(resolveRokuFormat("https://cdn.invalid/a.MP4#t=3"), "mp4");
  assert.equal(resolveRokuFormat("https://cdn.invalid/a.mkv"), "mkv");
  assert.equal(resolveRokuFormat("https://cdn.invalid/show.ism/manifest"), "ism");
  assert.equal(resolveRokuFormat("https://cdn.invalid/stream", "m3u8"), "hls");
  assert.equal(
    resolveRokuFormat("https://cdn.invalid/stream", "application/vnd.apple.mpegurl; charset=utf-8"),
    "hls",
  );
  assert.equal(resolveRokuFormat("https://cdn.invalid/stream", "mpd"), "dash");
  assert.equal(resolveRokuFormat("https://cdn.invalid/a.mp4", "auto"), "mp4");
  // A declared type that Roku cannot play wins over the address.
  assert.equal(resolveRokuFormat("https://cdn.invalid/a.mp4", "webm"), undefined);
  assert.equal(resolveRokuFormat("https://cdn.invalid/stream"), undefined);
  assert.equal(resolveRokuFormat("https://cdn.invalid/toString", "toString"), undefined);
});

test("plays a plain address", () => {
  const resolved = resolveSource(plain("https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8"));
  assert.deepEqual(resolved, {
    kind: "ready",
    uri: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8",
    type: "",
    isNetwork: true,
    source: { uri: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8", format: "hls" },
  });
});

test("turns the library's header list into a record, sorted, with lowercase names", () => {
  const resolved = resolveSource(
    plain("https://cdn.invalid/a.mp4", {
      requestHeaders: [
        { key: "X-Token", value: "abc" },
        { key: "Authorization", value: "Bearer 1" },
      ],
    }),
  );
  assert.equal(resolved.kind, "ready");
  assert.deepEqual(Object.entries(resolved.source.headers), [
    ["authorization", "Bearer 1"],
    ["x-token", "abc"],
  ]);
});

test("converts the start position from milliseconds and ignores the library's -1", () => {
  assert.equal(
    resolveSource(plain("https://cdn.invalid/a.mp4", { startPosition: 90_500 })).source
      .startPosition,
    90.5,
  );
  assert.equal(
    resolveSource(plain("https://cdn.invalid/a.mp4", { startPosition: 0 })).source.startPosition,
    0,
  );
  assert.equal("startPosition" in resolveSource(plain("https://cdn.invalid/a.mp4")).source, false);
  assert.equal(
    "startPosition" in
      resolveSource(plain("https://cdn.invalid/a.mp4", { startPosition: NaN })).source,
    false,
  );
});

test("accepts a packaged file", () => {
  const resolved = resolveSource(plain("pkg:/videos/intro.mp4", { isNetwork: false }));
  assert.equal(resolved.kind, "ready");
  assert.equal(resolved.isNetwork, false);
});

test("an empty or missing source plays nothing and is not an error", () => {
  assert.deepEqual(resolveSource(undefined), { kind: "empty" });
  assert.deepEqual(resolveSource(null), { kind: "empty" });
  assert.deepEqual(resolveSource(plain("")), { kind: "empty" });
});

test("reports content Roku cannot play as an error, not a crash", () => {
  const code = (src) => resolveSource(src).code;
  assert.equal(code(plain("file:///data/a.mp4")), "C30_VIDEO_URI");
  assert.equal(code(plain("https://cdn.invalid/stream")), "C30_VIDEO_FORMAT");
  assert.equal(code(plain("https://cdn.invalid/a.mp4", { type: "webm" })), "C30_VIDEO_FORMAT");
  assert.equal(
    code(
      plain("https://cdn.invalid/a.m3u8", {
        drm: { type: "widevine", licenseServer: "https://l.invalid" },
      }),
    ),
    "C30_VIDEO_DRM",
  );
  assert.equal(
    code(
      plain("https://cdn.invalid/a.m3u8", { requestHeaders: [{ key: "Bad Name", value: "x" }] }),
    ),
    "C30_VIDEO_HEADER",
  );
  assert.equal(
    code(
      plain("https://cdn.invalid/a.m3u8", {
        requestHeaders: [{ key: "X", value: "a\r\nInjected: 1" }],
      }),
    ),
    "C30_VIDEO_HEADER",
  );
});

test("an empty drm object is not DRM", () => {
  assert.equal(resolveSource(plain("https://cdn.invalid/a.m3u8", { drm: {} })).kind, "ready");
});

test("validates headers the way the Video element does", () => {
  assert.equal(invalidHeader("Accept-Language", "en"), false);
  assert.equal(invalidHeader("a b", "x"), true);
  assert.equal(invalidHeader("a", "x\ny"), true);
});

test("warns once about parts of the source Roku ignores, and still plays", () => {
  const src = plain("https://cdn.invalid/a.m3u8", {
    textTracks: [
      { title: "en", language: "en", type: "text/vtt", uri: "https://cdn.invalid/en.vtt" },
    ],
    ad: { type: "csai", adTagUrl: "https://ads.invalid/tag" },
    cropStart: 5,
  });
  assert.equal(resolveSource(src).kind, "ready");
  resolveSource(src);
  assert.equal(warnings.length, 3);
});

test("the identity ignores incidental fields and tracks the playing content", () => {
  const a = sourceIdentity(
    resolveSource(
      plain("https://cdn.invalid/a.m3u8", {
        metadata: { title: "A" },
        bufferConfig: { minBufferMs: 1 },
      }),
    ),
  );
  const b = sourceIdentity(
    resolveSource(plain("https://cdn.invalid/a.m3u8", { metadata: { title: "B" } })),
  );
  const c = sourceIdentity(resolveSource(plain("https://cdn.invalid/b.m3u8")));
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.equal(sourceIdentity({ kind: "empty" }), "");
});

test("setSourceCmd's replacement lasts only until the app's own source changes", () => {
  const declared = plain("https://cdn.invalid/a.m3u8");
  const replacement = plain("https://cdn.invalid/b.m3u8");
  const override = { declared: sourceIdentity(resolveSource(declared)), src: replacement };
  assert.equal(effectiveSrc(declared, override), replacement);
  // Re-rendering with the same declared source keeps the replacement...
  assert.equal(
    effectiveSrc(plain("https://cdn.invalid/a.m3u8", { metadata: {} }), override),
    replacement,
  );
  // ...and the app changing its source drops it.
  const changed = plain("https://cdn.invalid/c.m3u8");
  assert.equal(effectiveSrc(changed, override), changed);
  assert.equal(effectiveSrc(declared, undefined), declared);
  // A replacement that clears the source is a replacement too.
  assert.equal(effectiveSrc(declared, { declared: override.declared, src: undefined }), undefined);
});
