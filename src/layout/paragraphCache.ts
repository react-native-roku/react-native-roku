import type { TextLayout } from "./textLayout";

/** Most paragraph texts one font keeps. A shelf of titles revisits far fewer. */
export const cachedParagraphsPerFont = 256;
/** Longer text is laid out each time rather than held in memory. */
export const cacheableParagraphLength = 2048;
/** Layouts of one text at different widths or line limits. The oldest goes first. */
const variantsPerText = 8;

/** A layout and every input besides the text that can change it. */
interface Variant {
  readonly maxWidth: number;
  readonly numberOfLines: unknown;
  readonly ellipsizeMode: unknown;
  readonly letterSpacing: number;
  readonly textTransform: unknown;
  /** The authored line height, or undefined when the font's own is used. */
  readonly lineHeight: number | undefined;
  readonly fontLineHeight: number;
  readonly layout: TextLayout;
}

// A text is first only noted. It is stored on its second layout, or on its
// first when laying it out was expensive, so texts shown once cost almost nothing.
const SEEN_ONCE = 1;
const SEEN_TWICE = 2;
type Slot = number | Variant[];

/**
 * Complete text layouts for one prepared font. The font's owner creates the
 * cache with the font and retires it when the font is replaced, lost or
 * disposed, so a layout is only ever reused with the font whose widths
 * produced it.
 *
 * Layouts are found by the text string itself, then by comparing the other
 * inputs one by one, so a lookup builds no key. Recency uses two generations:
 * new and used entries go into the current one, and when it is full it
 * becomes the previous one and the old previous one is dropped. An entry
 * survives while it is used at least once per half capacity of new texts, and
 * no bookkeeping runs on a hit in the current generation.
 */
export class ParagraphLayoutCache {
  private current = new Map<string, Slot>();
  private previous?: Map<string, Slot>;
  private readonly half: number;
  private retired = false;
  private emptied = 0;
  private line?: { width: number; layout: TextLayout };

  /** At most one single-line presentation per font, separate from wrapped layouts. */
  get presentedLine() {
    return this.line;
  }
  rememberLine(generation: number, width: number, layout: TextLayout) {
    if (this.retired || generation !== this.emptied) return;
    Object.freeze(layout.lines);
    this.line = { width, layout: Object.freeze(layout) };
  }

  constructor(capacity = cachedParagraphsPerFont) {
    this.half = Math.max(1, Math.ceil(capacity / 2));
  }

  /** Changes whenever the cache is emptied, so a layout started before the
   * change is not stored after it. */
  get generation(): number {
    return this.emptied;
  }

  /** Number of stored layouts. */
  get size(): number {
    const slots = new Set<Slot>([...this.current.values(), ...(this.previous?.values() ?? [])]);
    let count = 0;
    for (const slot of slots) if (typeof slot !== "number") count += slot.length;
    return count;
  }

  /** A short title that wrapped may already have an exact layout. */
  hasLayout(text: string): boolean {
    return typeof (this.current.get(text) ?? this.previous?.get(text)) === "object";
  }

  /** The stored layout for these inputs. A text not seen before is noted. */
  find(
    text: string,
    maxWidth: number,
    numberOfLines: unknown,
    ellipsizeMode: unknown,
    letterSpacing: number,
    textTransform: unknown,
    lineHeight: number | undefined,
    fontLineHeight: number,
  ): TextLayout | undefined {
    let slot = this.current.get(text);
    if (slot === undefined && this.previous) {
      slot = this.previous.get(text);
      if (slot !== undefined) this.insert(text, slot);
    }
    if (slot === undefined) {
      if (!this.retired) this.insert(text, SEEN_ONCE);
      return undefined;
    }
    if (typeof slot === "number") {
      if (slot === SEEN_ONCE) this.insert(text, SEEN_TWICE);
      return undefined;
    }
    for (const variant of slot)
      if (
        Object.is(variant.maxWidth, maxWidth) &&
        variant.numberOfLines === numberOfLines &&
        variant.ellipsizeMode === ellipsizeMode &&
        Object.is(variant.letterSpacing, letterSpacing) &&
        variant.textTransform === textTransform &&
        Object.is(variant.lineHeight, lineHeight) &&
        Object.is(variant.fontLineHeight, fontLineHeight)
      )
        return variant.layout;
    return undefined;
  }

  /**
   * Stores the layout `find` missed, unless the text is still new and was
   * cheap to lay out, or the cache was emptied or retired since `generation`
   * was read. Callers share stored layouts, so they are frozen here.
   */
  store(
    generation: number,
    expensive: boolean,
    text: string,
    maxWidth: number,
    numberOfLines: unknown,
    ellipsizeMode: unknown,
    letterSpacing: number,
    textTransform: unknown,
    lineHeight: number | undefined,
    fontLineHeight: number,
    layout: TextLayout,
  ): void {
    if (this.retired || generation !== this.emptied) return;
    const slot = this.current.get(text) ?? this.previous?.get(text);
    if (typeof slot === "number" || slot === undefined) {
      if (slot !== SEEN_TWICE && !expensive) return;
    }
    Object.freeze(layout.lines);
    Object.freeze(layout);
    const variant: Variant = {
      maxWidth,
      numberOfLines,
      ellipsizeMode,
      letterSpacing,
      textTransform,
      lineHeight,
      fontLineHeight,
      layout,
    };
    if (typeof slot === "object") {
      if (slot.length >= variantsPerText) slot.shift();
      slot.push(variant);
      this.insert(text, slot);
    } else this.insert(text, [variant]);
  }

  clear(): void {
    this.emptied++;
    this.line = undefined;
    this.current.clear();
    this.previous = undefined;
  }

  /** Empties the cache for good. Later stores are ignored. */
  retire(): void {
    this.retired = true;
    this.clear();
  }

  private insert(text: string, slot: Slot): void {
    if (this.current.size >= this.half && !this.current.has(text)) {
      this.previous = this.current;
      this.current = new Map();
    }
    this.current.set(text, slot);
  }
}
