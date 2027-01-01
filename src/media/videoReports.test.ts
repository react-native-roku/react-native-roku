import { expect, it, vi } from "vitest";
import {
  createVideoFailureReporter,
  createVideoStateTracker,
  videoTracks,
  videoEndedBeforePlayback,
  videoReady,
  videoBufferingStatus,
} from "./videoReports";
import { resolveVideoFormat } from "./videoFormat";
import { videoSourceError } from "./SceneGraphVideo";
import { createVideoSession } from "./videoSession";

it("uses the declared format before the path or a known fallback", () => {
  expect(resolveVideoFormat("pkg:/x.m3u8")).toBe("hls");
  expect(resolveVideoFormat("https://fixture.invalid/a.MP4#t=3")).toBe("mp4");
  expect(resolveVideoFormat("https://fixture.invalid/x.ism/manifest")).toBe("ism");
  expect(resolveVideoFormat("pkg:/x.mkv", "auto")).toBe("mkv");
  expect(resolveVideoFormat("pkg:/x", "application/vnd.apple.mpegurl; charset=utf-8")).toBe("hls");
  expect(resolveVideoFormat("pkg:/x.mp4", "mpd")).toBe("dash");
  expect(resolveVideoFormat("pkg:/x.mp4", "webm", "mp4")).toBeUndefined();
  expect(resolveVideoFormat("pkg:/x", "toString")).toBeUndefined();
  expect(resolveVideoFormat("pkg:/x", undefined, "dash")).toBe("dash");
  expect(resolveVideoFormat("pkg:/x?file=a.mp4")).toBeUndefined();
  const valid = { uri: "https://fixture.invalid/movie", format: "mp4" as const };
  expect(videoSourceError(valid)).toBeUndefined();
  expect(videoSourceError({ ...valid, uri: "http:/x" })?.code).toBe("C30_VIDEO_URI");
  expect(videoSourceError({ ...valid, startPosition: -1 })?.code).toBe("C30_VIDEO_START");
  expect(videoSourceError({ ...valid, headers: { Name: "x\0x" } })?.code).toBe("C30_VIDEO_HEADER");
});

it("keeps selectable IDs and string metadata only", () => {
  const bad = [42, {}, null, { Track: "", TrackName: 3 }];
  expect(
    videoTracks("audio", [
      ...bad,
      { Track: "a", Language: "eng", Name: "English", Format: "aac", url: "private" },
    ]),
  ).toEqual([{ id: "a", language: "eng", title: "English", format: "aac" }]);
  expect(
    videoTracks("subtitle", [
      ...bad,
      { TrackName: "cc", Description: "CC", Language: 42, Format: "other" },
    ]),
  ).toEqual([{ id: "cc", title: "CC" }]);
  expect(videoTracks("subtitle", null)).toEqual([]);
  expect(videoBufferingStatus(null)).toBeUndefined();
  expect(
    videoBufferingStatus({ percentage: -1, prebufferDone: "true", actualStart: NaN }),
  ).toBeUndefined();
  expect(videoReady({ kind: "duration", snapshot: { state: "none", duration: 10 } })).toBe(false);
  expect(videoEndedBeforePlayback({ state: "finished", duration: 7 })).toBe(true);
  expect(videoEndedBeforePlayback({ state: "finished", duration: 7, renderedPosition: 0 })).toBe(
    false,
  );
  expect(videoEndedBeforePlayback({ state: "finished", position: 1, duration: 7 })).toBe(false);
  expect(videoEndedBeforePlayback({ state: "finished" })).toBe(false);
});

it("reports one terminal error after the native fields settle, unless retired", async () => {
  const report = vi.fn();
  const first = createVideoFailureReporter(report);
  const second = createVideoFailureReporter(report);
  const session = createVideoSession((event) => {
    first.observe(event);
    second.observe(event);
  });
  session.observe("state", "playing");
  session.observe("state", "error");
  session.observe("errorCode", -3);
  first.retire();
  session.observe("errorInfo", { category: "http", errcode: 404, message: "private" });
  expect(report).not.toHaveBeenCalled();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(report.mock.calls).toEqual([[{ nativeCode: -3, category: "http", internalCode: 404 }]]);
});

it("isolates state edges per source and rearms finish only on play", () => {
  const update = createVideoStateTracker();
  expect(update("none")).toEqual({
    playing: false,
    buffering: false,
    playingChanged: false,
    bufferingChanged: false,
    finished: false,
  });
  expect(update("buffering")).toMatchObject({ buffering: true, bufferingChanged: true });
  expect(update("buffering").bufferingChanged).toBe(false);
  expect(update("playing")).toMatchObject({
    playing: true,
    playingChanged: true,
    bufferingChanged: true,
  });
  expect(update("playing").playingChanged).toBe(false);
  expect(update("paused").playingChanged).toBe(true);
  expect(update("playing").playingChanged).toBe(true);
  expect(update("finished")).toMatchObject({ playingChanged: true, finished: true });
  expect(update("finished").finished).toBe(false);
  expect(createVideoStateTracker()("finished").finished).toBe(true);
  update("stopped");
  expect(update("finished").finished).toBe(false);
  update("playing");
  expect(update("finished").finished).toBe(true);
  expect(update("buffering").bufferingChanged).toBe(true);
  expect(update("error").bufferingChanged).toBe(true);
});
