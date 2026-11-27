import { expect, it } from "vitest";
import { createDownloadedVideoRanges } from "./downloadedVideoRanges";

it("normalizes reported segment times and preserves gaps", () => {
  const download = createDownloadedVideoRanges();
  const segment = { status: 0, segType: 0, segSize: 640 };
  download.observe({ ...segment, segStartTime: 2500, segDuration: 500 });
  download.observe({ ...segment, segStartTime: 9000, segDuration: 3000 });
  download.observe({ Status: 0, SegType: 0, SegSize: 640, SegStart: 6, SegDuration: "3000" });
  expect(download.snapshot()).toEqual([
    [2.5, 3],
    [6, 12],
  ]);
  download.observe({ ...segment, segStartTime: 12000, segDuration: 3000, status: 1 });
  download.observe({ ...segment, segStartTime: 12000, segDuration: 3000, segType: 2 });
  download.observe({ ...segment, segStartTime: 12000, segDuration: 3000, segSize: 0 });
  download.observe({ ...segment, segStartTime: 12000, segDuration: "" });
  expect(download.snapshot()).toEqual([
    [2.5, 3],
    [6, 12],
  ]);
});

it("bounds disjoint observations and clears them on content retirement", () => {
  const download = createDownloadedVideoRanges();
  for (let index = 0; index < 100; index++) {
    download.observe({
      status: 0,
      segType: 0,
      segSize: 640,
      segStartTime: index * 4000,
      segDuration: 3000,
    });
  }
  expect(download.snapshot()).toHaveLength(64);
  expect(download.snapshot()?.[0]).toEqual([144, 147]);
  expect(download.snapshot()?.at(-1)).toEqual([396, 399]);
  download.reset();
  expect(download.snapshot()).toBeUndefined();
});
