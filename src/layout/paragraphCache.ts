import type { TextLayout } from "./textLayout";

/** Most paragraph layouts one font keeps. A shelf of titles revisits far fewer. */
export const cachedParagraphsPerFont = 256;
/** Longer text is laid out each time rather than held in memory. */
export const cacheableParagraphLength = 2048;

/**
 * Complete text layouts for one prepared font, most recently used last. The
 * font's owner creates the cache with the font and retires it when the font is
 * replaced, lost or disposed, so a layout is only ever reused with the font
 * whose widths produced it.
 */
export class ParagraphLayoutCache {
  private readonly layouts = new Map<string, TextLayout>();
  private retired = false;
  /** Changes whenever the cache is emptied, so a layout started before the
   * change is not stored after it. */
  generation = 0;

  constructor(private readonly capacity = cachedParagraphsPerFont) {}

  get size(): number {
    return this.layouts.size;
  }

  get(key: string): TextLayout | undefined {
    const layout = this.layouts.get(key);
    if (layout !== undefined) {
      // Map keeps insertion order; moving a hit to the end makes the first
      // key the least recently used one.
      this.layouts.delete(key);
      this.layouts.set(key, layout);
    }
    return layout;
  }

  /** Stores a layout unless the cache was emptied or retired since `generation` was read. */
  set(key: string, layout: TextLayout, generation: number): void {
    if (this.retired || generation !== this.generation) return;
    if (this.layouts.size >= this.capacity && !this.layouts.has(key)) {
      const leastRecent = this.layouts.keys().next().value;
      if (leastRecent !== undefined) this.layouts.delete(leastRecent);
    }
    this.layouts.set(key, layout);
  }

  clear(): void {
    this.generation++;
    this.layouts.clear();
  }

  /** Empties the cache for good. Later stores are ignored. */
  retire(): void {
    this.retired = true;
    this.clear();
  }
}
