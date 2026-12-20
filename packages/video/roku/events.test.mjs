// Run with: node --test roku/*.test.mjs  (Node 24 or newer)
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  chooseAudioTrack,
  chooseTextTrack,
  describeAudioTracks,
  describeTextTracks,
  errorEvent,
  hostErrorEvent,
  loadEvent,
  loadStartEvent,
  playbackRateEvent,
  progressEvent,
  rokuAudioTracks,
  rokuTextTracks,
} from "./events.ts";

test("progress reports the playhead, the duration and how far the download reaches", () => {
  assert.deepEqual(progressEvent(5, 100, undefined), {
    currentTime: 5,
    playableDuration: 5,
    seekableDuration: 100,
  });
  assert.deepEqual(progressEvent(5, undefined, undefined), {
    currentTime: 5,
    playableDuration: 5,
    seekableDuration: 0,
  });
  assert.deepEqual(
    progressEvent(5, 100, [
      [0, 20],
      [40, 60],
    ]),
    { currentTime: 5, playableDuration: 20, seekableDuration: 100 },
  );
  assert.equal(
    progressEvent(30, 100, [
      [0, 20],
      [40, 60],
    ]).playableDuration,
    0,
  );
});

test("load carries the size Roku does not report as zero and no video tracks", () => {
  const event = loadEvent({ currentTime: 0, duration: 596.5, audioTracks: [], textTracks: [] });
  assert.deepEqual(event.naturalSize, { width: 0, height: 0, orientation: "landscape" });
  assert.deepEqual(event.videoTracks, []);
  assert.equal(event.duration, 596.5);
});

test("load start and playback rate events", () => {
  assert.deepEqual(loadStartEvent("https://a.invalid/x.m3u8", "m3u8", true), {
    isNetwork: true,
    type: "m3u8",
    uri: "https://a.invalid/x.m3u8",
  });
  assert.deepEqual(playbackRateEvent(true), { playbackRate: 1 });
  assert.deepEqual(playbackRateEvent(false), { playbackRate: 0 });
});

test("a decoder error carries Roku's code and category", () => {
  assert.deepEqual(errorEvent({ nativeCode: -3, category: "http", internalCode: 404 }), {
    error: {
      errorString: "Roku video playback failed (code -3, http, internal 404)",
      errorCode: "-3",
      code: -3,
      domain: "http",
      roku: { nativeCode: -3, category: "http", internalCode: 404 },
    },
  });
  assert.deepEqual(errorEvent(undefined), { error: { errorString: "Roku video playback failed" } });
});

test("a host error names the code", () => {
  assert.deepEqual(hostErrorEvent("DRM is not available", "C30_VIDEO_DRM"), {
    error: {
      errorString: "DRM is not available",
      errorCode: "C30_VIDEO_DRM",
      domain: "react-native-roku",
    },
  });
});

const roku = [
  { Track: "audio_eng_1", Language: "eng", Name: "English", Format: "aac" },
  { Track: "audio_fre_1", Language: "fre", Name: "Francais", Format: "ac3" },
];

test("describes audio tracks and marks the current one", () => {
  assert.deepEqual(describeAudioTracks(rokuAudioTracks(roku), "audio_fre_1"), [
    { index: 0, title: "English", language: "eng", type: "aac", selected: false },
    { index: 1, title: "Francais", language: "fre", type: "ac3", selected: true },
  ]);
  assert.deepEqual(rokuAudioTracks("nope"), []);
  assert.equal(
    describeAudioTracks(rokuAudioTracks(roku), undefined).some((t) => t.selected),
    false,
  );
});

test("chooses an audio track the way the library names it (the value is always a string)", () => {
  const tracks = rokuAudioTracks(roku);
  assert.equal(chooseAudioTrack(tracks, { type: "language", value: "fr" }), "audio_fre_1");
  assert.equal(chooseAudioTrack(tracks, { type: "language", value: "fre" }), "audio_fre_1");
  assert.equal(chooseAudioTrack(tracks, { type: "language", value: "en" }), "audio_eng_1");
  assert.equal(chooseAudioTrack(tracks, { type: "title", value: "francais" }), "audio_fre_1");
  assert.equal(chooseAudioTrack(tracks, { type: "index", value: "1" }), "audio_fre_1");
  assert.equal(chooseAudioTrack(tracks, { type: "index", value: 0 }), "audio_eng_1");
  assert.equal(chooseAudioTrack(tracks, { type: "language", value: "de" }), undefined);
  assert.equal(chooseAudioTrack(tracks, { type: "system" }), undefined);
  assert.equal(chooseAudioTrack(tracks, { type: "disabled" }), undefined);
  assert.equal(chooseAudioTrack(tracks, undefined), undefined);
});

const text = rokuTextTracks([
  { TrackName: "eia608/1", Language: "eng", Description: "English CC" },
  { TrackName: "webvtt/es", Language: "es-MX", Description: "Spanish" },
  { TrackName: "" },
  null,
  { Language: "fr" },
]);

test("keeps only text tracks that have an id", () => {
  assert.deepEqual(
    text.map((t) => t.id),
    ["eia608/1", "webvtt/es"],
  );
  assert.deepEqual(rokuTextTracks(undefined), []);
});

test("chooses a text track by index, title or language", () => {
  assert.equal(chooseTextTrack(text, { type: "index", value: "1" }), "webvtt/es");
  assert.equal(chooseTextTrack(text, { type: "index", value: "7" }), undefined);
  assert.equal(chooseTextTrack(text, { type: "index", value: "undefined" }), undefined);
  assert.equal(chooseTextTrack(text, { type: "title", value: "spanish" }), "webvtt/es");
  assert.equal(chooseTextTrack(text, { type: "language", value: "es" }), "webvtt/es");
  assert.equal(chooseTextTrack(text, { type: "language", value: "es-mx" }), "webvtt/es");
  assert.equal(chooseTextTrack(text, { type: "language", value: "de" }), undefined);
  assert.equal(chooseTextTrack(text, { type: "disabled" }), undefined);
  assert.equal(chooseTextTrack(text, { type: "system" }), undefined);
  assert.equal(chooseTextTrack(text, undefined), undefined);
});

test("describes text tracks and marks the one that shows", () => {
  assert.deepEqual(describeTextTracks(text, "webvtt/es"), [
    { index: 0, language: "eng", title: "English CC", selected: false },
    { index: 1, language: "es-MX", title: "Spanish", selected: true },
  ]);
});
