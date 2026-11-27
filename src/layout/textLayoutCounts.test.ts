import { describe, expect, it } from "vitest";
import { catalogTitle } from "../../benchmarks/shelf/shared/shelf";
import { ParagraphLayoutCache } from "./paragraphCache";
import type { PreparedTextMetrics } from "./preparedTextMetrics";
import { layoutText } from "./textLayout";
import { segmentationControl, segmentationStats } from "./textSegmentation";

// The shelf benchmark's long title: 212 characters that wrap to three lines
// in the 1050 px title frame at font size 30. The widths are synthetic and
// additive, so the counts are the same on every machine.
const long = catalogTitle(1);
const style = { fontSize: 30 };

function metricsWithCounts(paragraphs?: ParagraphLayoutCache) {
  const counts = { widthCalls: 0, charactersMeasured: 0 };
  const metrics: PreparedTextMetrics = {
    lineHeight: 40,
    paragraphs,
    width(text) {
      counts.widthCalls++;
      counts.charactersMeasured += text.length;
      let width = 0;
      for (let index = 0; index < text.length; index++)
        width += 7 + ((text.charCodeAt(index) * 7) % 11);
      return width;
    },
  };
  return { metrics, counts };
}
const scans = () => ({ ...segmentationStats });
const difference = (before: ReturnType<typeof scans>) =>
  Object.fromEntries(
    Object.entries(segmentationStats).map(([key, value]) => [
      key,
      value - before[key as keyof typeof before],
    ]),
  );

describe("laying out the 212-character shelf title at 1050 px", () => {
  it("has the benchmark's size and wraps to three lines", () => {
    expect(long).toHaveLength(212);
    expect(layoutText(long, style, metricsWithCounts().metrics, 1050).lines).toHaveLength(3);
  });

  // Before this change a first visit and a revisit both cost 14 width calls
  // (1229 characters measured), 1 grapheme-boundary pass, 211 break-opportunity
  // checks and about 2000 character helper calls (space, glue, hyphen and
  // ideograph tests).
  it("scans the title once and reads widths once on a first visit, then nothing on a revisit", () => {
    const { metrics, counts } = metricsWithCounts(new ParagraphLayoutCache());
    const start = scans();
    const first = layoutText(long, style, metrics, 1050);
    expect(counts).toEqual({ widthCalls: 11, charactersMeasured: 1019 });
    // The Latin-1 pass covered all 212 characters with no Unicode scan.
    expect(difference(start)).toEqual({
      latin1Scans: 1,
      unicodeScans: 0,
      charactersScanned: 212,
    });
    const revisit = layoutText(long, style, metrics, 1050);
    expect(revisit).toBe(first);
    expect(counts).toEqual({ widthCalls: 11, charactersMeasured: 1019 });
    expect(difference(start)).toEqual({ latin1Scans: 1, unicodeScans: 0, charactersScanned: 212 });
  });

  it("makes the same width reads on the full Unicode path, only slower to scan", () => {
    const fast = metricsWithCounts();
    const full = metricsWithCounts();
    const fastLayout = layoutText(long, style, fast.metrics, 1050);
    segmentationControl.latin1 = false;
    const start = scans();
    let fullLayout;
    try {
      fullLayout = layoutText(long, style, full.metrics, 1050);
    } finally {
      segmentationControl.latin1 = true;
    }
    expect(fullLayout).toEqual(fastLayout);
    expect(full.counts).toEqual(fast.counts);
    expect(difference(start)).toEqual({ latin1Scans: 0, unicodeScans: 1, charactersScanned: 212 });
  });

  it("measures a title that fits on one line with a single width read", () => {
    const { metrics, counts } = metricsWithCounts();
    layoutText(catalogTitle(0), style, metrics, 1050);
    expect(counts.widthCalls).toBe(1);
  });
});

describe("a catalog of unique row titles next to one revisited wrapped title", () => {
  // Row titles are laid out once each, so every layout misses. A miss must stay
  // as cheap as before the cache: one width read per fitting title (it used to
  // be two), no scans, and nothing stored or built for a later hit.
  it("makes a one-off layout cost one width read and store nothing", () => {
    const cache = new ParagraphLayoutCache();
    const { metrics, counts } = metricsWithCounts(cache);
    const start = scans();
    for (let row = 0; row < 48; row++)
      layoutText(`Row ${row} · a card title of about forty`, style, metrics, 1050, 0);
    expect(counts.widthCalls).toBe(48);
    expect(cache.size).toBe(0);
    expect(difference(start)).toEqual({ latin1Scans: 0, unicodeScans: 0, charactersScanned: 0 });
  });

  it("still serves the wrapped title from the cache while the rows miss", () => {
    const cache = new ParagraphLayoutCache();
    const { metrics, counts } = metricsWithCounts(cache);
    const wrapped = layoutText(long, style, metrics, 1050);
    expect(counts.widthCalls).toBe(11);
    for (let row = 0; row < 48; row++) {
      layoutText(`Row ${row} · a card title of about forty`, style, metrics, 1050, 0);
      expect(layoutText(long, style, metrics, 1050)).toBe(wrapped);
    }
    expect(counts.widthCalls).toBe(11 + 48);
    expect(cache.size).toBe(1);
  });
});
