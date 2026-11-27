export type DownloadedVideoRanges = ReadonlyArray<readonly [number, number]>;

const MAX_RANGES = 64;
const JOIN_TOLERANCE_SECONDS = 0.001;

function durationMilliseconds(value: unknown): number {
  if (typeof value === "number") return value;
  return typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : NaN;
}

/** Successful muxed HLS downloads establish source-local seek candidates.
 * Keep gaps and unknown renditions conservative. The owning Video node resets
 * the evidence when its content retires or its player stops. */
export function createDownloadedVideoRanges() {
  let ranges: DownloadedVideoRanges | undefined;
  return {
    observe(value: unknown) {
      if (!value || typeof value !== "object") return;
      const segment = Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key.toLowerCase(), item]),
      );
      if (
        segment.status !== 0 ||
        segment.segtype !== 0 ||
        typeof segment.segsize !== "number" ||
        !(segment.segsize > 0)
      )
        return;
      // The Ultra's SDK event reports segStartTime in milliseconds. The
      // documented SceneGraph SegStart field uses seconds.
      const start =
        typeof segment.segstarttime === "number" ? segment.segstarttime / 1000 : segment.segstart;
      const duration = durationMilliseconds(segment.segduration) / 1000;
      if (
        typeof start !== "number" ||
        !Number.isFinite(start) ||
        start < 0 ||
        !Number.isFinite(duration) ||
        duration <= 0
      )
        return;
      const end = start + duration;
      if (!Number.isFinite(end) || end <= start) return;
      const ordered = [...(ranges ?? []), [start, end] as const].sort(([a], [b]) => a - b);
      const merged: [number, number][] = [];
      for (const [from, to] of ordered) {
        const previous = merged.at(-1);
        if (previous && from <= previous[1] + JOIN_TOLERANCE_SECONDS) {
          previous[1] = Math.max(previous[1], to);
        } else {
          merged.push([from, to]);
        }
      }
      ranges = merged.slice(-MAX_RANGES);
    },
    snapshot: () => ranges,
    reset() {
      ranges = undefined;
    },
  };
}
