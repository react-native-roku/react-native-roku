import type { ParagraphLayoutCache } from "./paragraphCache";
import type { TextMetrics } from "./textLayout";

/**
 * Metrics as the renderer's own providers hand them to `layoutText`. The
 * public `TextMetrics` stays a width and a line height; the layout cache is
 * internal plumbing between `FontResources` and `layoutText`, so it lives
 * here and is not part of any package export.
 */
export interface PreparedTextMetrics extends TextMetrics {
  /**
   * Complete layouts for the font behind these metrics. A provider offers one
   * only while the font's widths cannot change, and empties it when the font
   * is replaced or lost. Without it, every layout is computed.
   */
  readonly paragraphs?: ParagraphLayoutCache;
}
