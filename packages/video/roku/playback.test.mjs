// Run with: node --test roku/*.test.mjs  (Node 24 or newer)
// Drives the event translator with the observations a Roku Video node makes and
// checks the library's native events that come out, in order.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createPlayback } from "./playback.ts";
import { resolveSource } from "./source.ts";
import { resetWarnings } from "./warn.ts";

const src = (extra = {}) => ({
  uri: "https://cdn.invalid/clip.m3u8",
  type: "",
  requestHeaders: [],
  startPosition: -1,
  ...extra,
});
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A translator whose events land in `events` as [name, payload]. Every event handler is registered. */
function setup({ source = src(), ranges, captionsOn } = {}) {
  const events = [];
  const names = [
    "onVideoLoadStart",
    "onVideoLoad",
    "onVideoProgress",
    "onVideoSeek",
    "onVideoEnd",
    "onVideoBuffer",
    "onVideoError",
    "onVideoPlaybackStateChanged",
    "onPlaybackRateChange",
    "onReadyForDisplay",
    "onAudioTracks",
    "onTextTracks",
    "onVolumeChange",
  ];
  const handlers = Object.fromEntries(
    names.map((name) => [name, (event) => events.push([name, event.nativeEvent])]),
  );
  const changes = [];
  const playback = createPlayback({
    resolved: resolveSource(source),
    handlers: () => handlers,
    downloadedRanges: ranges ? () => ranges : undefined,
    captionsOn,
    changed: () => changes.push(1),
    defer: (run) => run(),
  });
  const names_ = () => events.map(([name]) => name);
  const state = (value, extra = {}) =>
    playback.observe({ kind: "state", snapshot: { state: value, ...extra } });
  const progress = (position, duration = 600) =>
    playback.observe({ kind: "progress", snapshot: { state: "playing", position, duration } });
  const duration = (value) =>
    playback.observe({ kind: "duration", snapshot: { state: "buffering", duration: value } });
  const frame = (position = 0, duration = 600) =>
    playback.observe({
      kind: "frame",
      snapshot: { state: "playing", position, duration, renderedPosition: position },
    });
  return { playback, events, names: names_, state, progress, duration, frame, changes };
}

beforeEach(() => {
  resetWarnings();
  console.warn = () => {};
});

test("a normal start: load start, buffering, load, ready for display, playing", () => {
  const t = setup();
  t.playback.start();
  t.state("buffering");
  t.duration(596.5);
  t.state("playing", { duration: 596.5, position: 0 });
  t.frame(0, 596.5);
  t.progress(0.25, 596.5);
  assert.deepEqual(t.names(), [
    "onVideoLoadStart",
    "onVideoBuffer", // true
    "onVideoBuffer", // false
    "onVideoPlaybackStateChanged",
    "onPlaybackRateChange",
    "onVideoLoad",
    "onReadyForDisplay",
    "onVideoProgress",
  ]);
  assert.deepEqual(t.events[0], [
    "onVideoLoadStart",
    { isNetwork: true, type: "", uri: "https://cdn.invalid/clip.m3u8" },
  ]);
  assert.deepEqual(t.events[1], ["onVideoBuffer", { isBuffering: true }]);
  assert.deepEqual(t.events[3], [
    "onVideoPlaybackStateChanged",
    { isPlaying: true, isSeeking: false },
  ]);
  assert.equal(t.events[5][1].duration, 596.5);
  assert.deepEqual(t.events[7][1], {
    currentTime: 0.25,
    playableDuration: 0.25,
    seekableDuration: 596.5,
  });
});

test("load is reported once, and not before a duration, progress or frame", () => {
  const t = setup();
  t.playback.start();
  t.state("playing");
  assert.equal(t.names().includes("onVideoLoad"), false);
  t.duration(100);
  t.state("playing", { duration: 100, position: 0 });
  t.progress(1, 100);
  t.progress(2, 100);
  assert.equal(t.names().filter((name) => name === "onVideoLoad").length, 1);
});

test("a seek reports isSeeking, then the seek once Roku confirms the position", () => {
  const t = setup();
  t.playback.start();
  t.state("playing", { duration: 600, position: 4 });
  t.events.length = 0;
  const asked = [];
  t.playback.seek(30, (time) => asked.push(time));
  assert.deepEqual(asked, [30]);
  assert.deepEqual(t.events, [
    ["onVideoPlaybackStateChanged", { isPlaying: true, isSeeking: true }],
  ]);
  t.playback.observe({
    kind: "seek",
    seekTime: 30,
    snapshot: { state: "playing", position: 30.04 },
  });
  assert.deepEqual(t.events.slice(1), [
    ["onVideoSeek", { currentTime: 30.04, seekTime: 30 }],
    ["onVideoPlaybackStateChanged", { isPlaying: true, isSeeking: false }],
  ]);
});

test("a confirmation for a seek that was replaced is not reported", () => {
  const t = setup();
  t.playback.start();
  t.state("playing");
  t.playback.seek(30, () => {});
  t.playback.seek(60, () => {});
  t.events.length = 0;
  t.playback.observe({ kind: "seek", seekTime: 30, snapshot: { state: "playing", position: 30 } });
  assert.deepEqual(t.events, []);
  t.playback.observe({ kind: "seek", seekTime: 60, snapshot: { state: "playing", position: 60 } });
  assert.equal(t.names()[0], "onVideoSeek");
});

test("a seek the Video node refuses is forgotten and the error goes to the caller", () => {
  const t = setup();
  t.playback.start();
  t.state("playing");
  t.events.length = 0;
  assert.throws(
    () =>
      t.playback.seek(30, () => {
        throw new Error("refused");
      }),
    /refused/,
  );
  assert.deepEqual(t.events, []);
});

test("bad seek targets and seeks after retirement are ignored", () => {
  const t = setup();
  t.playback.start();
  let called = 0;
  for (const time of [-1, NaN, Infinity]) t.playback.seek(time, () => called++);
  t.playback.retire();
  t.playback.seek(5, () => called++);
  assert.equal(called, 0);
});

test("the end of the stream reports onVideoEnd once and playing again re-arms it", () => {
  const t = setup();
  t.playback.start();
  t.state("playing", { position: 590, duration: 600, renderedPosition: 590 });
  t.state("finished", { position: 600, duration: 600, renderedPosition: 600 });
  t.state("finished", { position: 600, duration: 600, renderedPosition: 600 });
  assert.equal(t.names().filter((name) => name === "onVideoEnd").length, 1);
  assert.deepEqual(
    t.events.find(([name]) => name === "onVideoEnd"),
    ["onVideoEnd", {}],
  );
  t.state("playing", { position: 0, duration: 600, renderedPosition: 0 });
  t.state("finished", { position: 600, duration: 600, renderedPosition: 600 });
  assert.equal(t.names().filter((name) => name === "onVideoEnd").length, 2);
});

test("a stream that finishes without ever showing a frame is an error, not an end", () => {
  const t = setup();
  t.playback.start();
  t.state("finished", { position: 0, duration: 600 });
  assert.equal(t.names().includes("onVideoEnd"), false);
  const error = t.events.find(([name]) => name === "onVideoError")[1].error;
  assert.equal(error.errorCode, "ROKU_VIDEO");
  assert.match(error.errorString, /HLS ended before playback started/);
  // Nothing more is reported for this source.
  t.progress(1);
  assert.equal(t.names().at(-1), "onVideoError");
});

test("a decoder error is reported once, after Roku's code and details arrive", () => {
  const events = [];
  const deferred = [];
  const playback = createPlayback({
    resolved: resolveSource(src()),
    handlers: () => ({
      onVideoError: (event) => events.push(event.nativeEvent),
      onVideoPlaybackStateChanged: () => {},
    }),
    defer: (run) => deferred.push(run),
  });
  playback.start();
  playback.observe({ kind: "state", snapshot: { state: "error" } });
  playback.observe({ kind: "error", snapshot: { state: "error" } });
  playback.observe({ kind: "error", snapshot: { state: "error" } });
  playback.observe({
    kind: "error-details",
    snapshot: { state: "error", error: { nativeCode: -3, category: "http" } },
  });
  assert.equal(deferred.length, 1);
  assert.deepEqual(events, []);
  deferred[0]();
  assert.equal(events.length, 1);
  assert.equal(events[0].error.errorCode, "-3");
  assert.equal(events[0].error.domain, "http");
});

test("an error ends the playing state and any seek in progress", () => {
  const t = setup();
  t.playback.start();
  t.state("playing");
  t.playback.seek(30, () => {});
  t.events.length = 0;
  t.playback.observe({ kind: "error", snapshot: { state: "error" } });
  assert.deepEqual(t.events[0], [
    "onVideoPlaybackStateChanged",
    { isPlaying: false, isSeeking: false },
  ]);
  assert.equal(t.events[1][0], "onPlaybackRateChange");
});

test("a source that cannot play reports onVideoError at start and warns once", () => {
  const warnings = [];
  console.warn = (...args) => warnings.push(args.join(" "));
  for (let i = 0; i < 2; i++) {
    const t = setup({
      source: src({ drm: { type: "widevine", licenseServer: "https://l.invalid" } }),
    });
    t.playback.start();
    assert.equal(t.events.length, 1);
    assert.equal(t.events[0][1].error.errorCode, "C30_VIDEO_DRM");
  }
  assert.equal(warnings.length, 1);
});

test("an empty source reports nothing", () => {
  const t = setup({ source: null });
  t.playback.start();
  assert.deepEqual(t.events, []);
});

test("progress uses the download ranges when Roku reports them", () => {
  const t = setup({ ranges: [[0, 40]] });
  t.playback.start();
  t.progress(10);
  assert.deepEqual(t.events.at(-1)[1], {
    currentTime: 10,
    playableDuration: 40,
    seekableDuration: 600,
  });
});

test("after retirement nothing more is reported for the source", () => {
  const t = setup();
  t.playback.start();
  t.playback.retire();
  t.state("playing");
  t.progress(3);
  t.playback.audioTracks([{ Track: "a" }]);
  assert.deepEqual(
    t.events.map(([name]) => name),
    ["onVideoLoadStart"],
  );
});

test("audio tracks are reported when they arrive and when the current one changes", () => {
  const t = setup();
  t.playback.start();
  t.events.length = 0;
  t.playback.audioTracks([
    { Track: "a1", Language: "eng", Name: "English" },
    { Track: "a2", Language: "fre", Name: "Francais" },
  ]);
  t.playback.currentAudioTrack("a1");
  t.playback.currentAudioTrack("a1");
  t.playback.currentAudioTrack("a2");
  assert.deepEqual(
    t.events.map(([, payload]) => payload.audioTracks.map((track) => track.selected)),
    [
      [false, false],
      [true, false],
      [false, true],
    ],
  );
  assert.equal(t.playback.audio.length, 2);
  assert.ok(t.changes.length >= 3);
});

test("the load event lists the tracks known by then", () => {
  const t = setup();
  t.playback.start();
  t.playback.audioTracks([{ Track: "a1", Language: "eng" }]);
  t.playback.currentAudioTrack("a1");
  t.playback.subtitleTracks([{ TrackName: "t1", Language: "eng", Description: "English" }]);
  t.playback.currentSubtitleTrack("t1");
  t.state("playing", { position: 0, duration: 10 });
  t.progress(0.1, 10);
  const load = t.events.find(([name]) => name === "onVideoLoad")[1];
  assert.deepEqual(load.audioTracks, [{ index: 0, language: "eng", selected: true }]);
  assert.deepEqual(load.textTracks, [
    { index: 0, language: "eng", title: "English", selected: true },
  ]);
});

test("text tracks are reported when the list or the selection changes, not on repeats", () => {
  let captions = true;
  const t = setup({ captionsOn: () => captions });
  t.playback.start();
  t.playback.textTracks(); // nothing known yet
  assert.deepEqual(
    t.events.filter(([name]) => name === "onTextTracks"),
    [],
  );
  t.playback.subtitleTracks([
    { TrackName: "t1", Language: "eng" },
    { TrackName: "t2", Language: "spa" },
  ]);
  t.playback.textTracks();
  t.playback.textTracks();
  t.playback.currentSubtitleTrack("t2");
  t.playback.textTracks();
  captions = false; // the app turned captions off: nothing counts as selected
  t.playback.textTracks();
  const reported = t.events
    .filter(([name]) => name === "onTextTracks")
    .map(([, payload]) => payload.textTracks.map((track) => track.selected));
  assert.deepEqual(reported, [
    [false, false],
    [false, true],
    [false, false],
  ]);
});

test("a handler that throws or rejects does not stop later events", async () => {
  const warnings = [];
  console.warn = (...args) => warnings.push(args.join(" "));
  const seen = [];
  const playback = createPlayback({
    resolved: resolveSource(src()),
    handlers: () => ({
      onVideoLoadStart: () => {
        throw new Error("handler threw");
      },
      onVideoBuffer: async () => {
        throw new Error("handler rejected");
      },
      onVideoPlaybackStateChanged: (event) => seen.push(event.nativeEvent),
    }),
  });
  playback.start();
  playback.observe({ kind: "state", snapshot: { state: "buffering" } });
  playback.observe({ kind: "state", snapshot: { state: "playing" } });
  await tick();
  assert.deepEqual(seen, [{ isPlaying: true, isSeeking: false }]);
  assert.equal(warnings.length, 1);
});

test("the volume event reports what was applied", () => {
  const t = setup();
  t.playback.start();
  t.playback.volume(0);
  assert.deepEqual(t.events.at(-1), ["onVolumeChange", { volume: 0 }]);
});

test("a command error from the Video element is reported with its code", () => {
  const t = setup();
  t.playback.start();
  const error = Object.assign(new Error("Seek targets must be finite"), { code: "C30_VIDEO_SEEK" });
  t.playback.hostError(error);
  assert.deepEqual(t.events.at(-1)[1], {
    error: {
      errorString: "Seek targets must be finite",
      errorCode: "C30_VIDEO_SEEK",
      domain: "react-native-roku",
    },
  });
});
