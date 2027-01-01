import { expect, it } from "vitest";
import { videoContentError } from "./videoContent";

const base = { uri: "pkg:/clip.mp4", format: "mp4" as const };

it("rejects invalid variant bounds instead of passing a different constraint", () => {
  for (const value of [0, -1, 1.5, Infinity, NaN, 2147483648]) {
    expect(videoContentError({ ...base, minBandwidth: value })?.code).toBe("C30_VIDEO_BANDWIDTH");
    expect(videoContentError({ ...base, maxBandwidth: value })?.code).toBe("C30_VIDEO_BANDWIDTH");
  }
  expect(videoContentError({ ...base, minBandwidth: 1500, maxBandwidth: 1500 })?.code).toBe(
    "C30_VIDEO_BANDWIDTH",
  );
  expect(videoContentError({ ...base, minBandwidth: 2500, maxBandwidth: 1500 })?.code).toBe(
    "C30_VIDEO_BANDWIDTH",
  );
});

it("accepts file and remote subtitle addresses without including rejected input in errors", () => {
  const track = {
    Language: "eng",
    Description: "English",
    TrackName: "https://fixture.invalid/s.srt?x=1",
  };
  expect(videoContentError({ ...base, subtitleTracks: [track] })).toBeUndefined();
  for (const invalid of [
    { Language: "en" },
    { Description: " " },
    { TrackName: "file:/private" },
    { TrackName: "https://" },
    { TrackName: "https://a\0b/s.srt" },
    { TrackName: "pkg:/\0b.srt" },
    { TrackName: "pkg://x" },
    { TrackName: "pkg:/a\nb" },
  ]) {
    const error = videoContentError({ ...base, subtitleTracks: [{ ...track, ...invalid }] });
    expect(error?.code).toBe("C30_VIDEO_SUBTITLES");
    expect(error?.message).not.toContain("private");
  }
});

it("accepts only native key systems and HTTP(S) license endpoints", () => {
  for (const invalid of [
    null,
    {},
    { keySystem: "fairplay", licenseServerURL: "https://fixture.invalid" },
    ...[
      "",
      "pkg:/key",
      "file:///key",
      "https://",
      "https://a\0b/key",
      "/relative",
      "https://x\nprivate",
    ].map((licenseServerURL) => ({ keySystem: "widevine", licenseServerURL })),
  ]) {
    const problem = videoContentError({ ...base, drmParams: invalid as never });
    expect(problem?.code).toBe("C30_VIDEO_DRM");
    expect(problem?.message).not.toMatch(/key\/|private|fixture/);
  }
});
