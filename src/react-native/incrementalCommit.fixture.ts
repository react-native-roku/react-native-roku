import { createElement as h, Fragment, memo, type ReactNode } from "react";
import type { TextRasterLease, TextRasterProvider } from "../graphics/textRaster.types";
import { RecordingSceneGraph, type RecordedSceneNode } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Image } from "./image";
import { Pressable, ScrollViewLayer, Text, View } from "./primitives";
import { useNativeHost, type NativeHostContextValue } from "./nativeHostContext";

/**
 * A media-browsing screen for incremental-commit tests: a hero with a raster
 * title, and lanes of rounded, bordered, scaled Pressable cards holding a
 * rounded Image, a letter-spaced shadowed title and a plain label.
 */
export interface ScreenProps {
  readonly lanes: number;
  readonly perLane: number;
  /** Index of the focused card; its border, scale and title color change. */
  readonly focused: number;
  readonly borderWidth?: number;
  readonly borderColor?: string;
  readonly titles?: Readonly<Record<number, string>>;
  readonly labels?: Readonly<Record<number, string>>;
  readonly sources?: Readonly<Record<number, string>>;
  readonly dimmed?: Readonly<Record<number, boolean>>;
  /** Extra scale of single cards, which moves their descendants and nothing else. */
  readonly scales?: Readonly<Record<number, number>>;
  /** Horizontal scroll of each lane, which moves every descendant's window bounds. */
  readonly scroll?: Readonly<Record<number, number>>;
  readonly hero: {
    readonly title: string;
    readonly label: string;
    readonly opacity: number;
    readonly source: string;
    /** The styled part of the hero's mixed-style lines. */
    readonly accent: string;
  };
  readonly glow: boolean;
  /** Radius of every card's rounded corners. */
  readonly radius?: number;
  /** Told each lane's rectangle, as the lanes report their layout. */
  readonly onLaneLayout?: (lane: number, layout: { x: number; y: number }) => void;
  /** A lane of plain tiles that comes among the others, before the lane at `at`. */
  readonly promo?: {
    readonly at: number;
    readonly tiles: number;
    readonly title: string;
    /** A new number mounts the lane again, with the same identities. */
    readonly remount?: number;
  };
}

const heroId = "hero";

export function Screen(props: ScreenProps): ReactNode {
  const { hero } = props;
  const lanes: ReactNode[] = [];
  for (let lane = 0; lane < props.lanes; lane++) {
    const cards: ReactNode[] = [];
    for (let slot = 0; slot < props.perLane; slot++) {
      const index = lane * props.perLane + slot;
      cards.push(
        h(Card, {
          key: index,
          index,
          focused: props.focused === index,
          radius: props.radius ?? 10,
          borderWidth: props.borderWidth ?? 3,
          borderColor: props.focused === index ? (props.borderColor ?? "#ffffff") : "#303040",
          dimmed: props.dimmed?.[index] === true,
          scale: props.scales?.[index] ?? 1,
          title: props.titles?.[index] ?? `Title ${index}`,
          label: props.labels?.[index] ?? `Label ${index}`,
          source: props.sources?.[index] ?? `https://images.example/poster-${index}.jpg`,
        }),
      );
    }
    lanes.push(
      h(
        ScrollViewLayer,
        {
          key: lane,
          nativeID: `lane-${lane}`,
          scrollTranslation: [props.scroll?.[lane] ?? 0, 0],
          ...(props.onLaneLayout
            ? {
                onLayout: (event: unknown) =>
                  props.onLaneLayout!(
                    lane,
                    (event as { nativeEvent: { layout: { x: number; y: number } } }).nativeEvent
                      .layout,
                  ),
              }
            : {}),
          style: { flexDirection: "row", height: 280, marginBottom: 12 },
        },
        ...cards,
      ),
    );
  }
  if (props.promo) {
    const { at, tiles, title, remount = 0 } = props.promo;
    lanes.splice(
      Math.min(at, lanes.length),
      0,
      h(
        View,
        {
          key: `promo-${remount}`,
          nativeID: "promo-lane",
          style: {
            flexDirection: "row",
            height: 120,
            marginBottom: 12,
            backgroundColor: "#202030",
          },
        },
        ...Array.from({ length: tiles }, (_, tile) =>
          h(
            View,
            {
              key: tile,
              nativeID: `promo-${tile}`,
              style: {
                width: 160,
                height: 100,
                marginRight: 8,
                borderRadius: 6,
                backgroundColor: "#334455",
              },
            },
            h(Image, {
              nativeID: `promo-image-${tile}`,
              source: { uri: `https://images.example/promo-${tile}.jpg` },
              style: { width: 120, height: 50, borderRadius: 6 },
            }),
            h(
              Text,
              {
                nativeID: `promo-title-${tile}`,
                numberOfLines: 1,
                style: { width: 140, color: "#ffffff", letterSpacing: tile % 2 ? 1 : 0 },
              },
              `${title} ${tile}`,
            ),
            // A paragraph of runs in different styles, which is written as lines of its own.
            tile === 0
              ? h(
                  Text,
                  { nativeID: "promo-paragraph", style: { width: 140 } },
                  "About ",
                  h(Text, { style: { fontStyle: "italic" } }, title),
                  " the show",
                )
              : null,
          ),
        ),
      ),
    );
  }
  return h(
    View,
    { nativeID: "screen", style: { width: 1920, height: 1080, backgroundColor: "#101018" } },
    h(
      View,
      { nativeID: heroId, style: { height: 200, flexDirection: "row", opacity: hero.opacity } },
      h(Image, {
        nativeID: "hero-image",
        source: { uri: hero.source },
        style: { width: 300, height: 180, borderRadius: 12 },
      }),
      h(
        View,
        { style: { marginLeft: 20, width: 620, height: 190 } },
        h(
          Text,
          {
            nativeID: "hero-title",
            numberOfLines: 1,
            style: {
              width: 600,
              fontSize: 36,
              letterSpacing: 2,
              color: "#ffffff",
              textShadowColor: "#000000",
              textShadowRadius: 6,
              textShadowOffset: { width: 1, height: 2 },
            },
          },
          hero.title,
        ),
        h(Text, { nativeID: "hero-label", style: { width: 600, color: "#cccccc" } }, hero.label),
        h(MixedLines, { accent: hero.accent }),
      ),
      props.glow
        ? h(View, {
            nativeID: "glow",
            style: {
              position: "absolute",
              left: 0,
              top: 0,
              width: 40,
              height: 40,
              backgroundColor: "#ffffff",
              opacity: 0.5,
            },
          })
        : null,
    ),
    ...lanes,
  );
}

/** Mixed-style lines: a one-line label, a paragraph and a tracked bitmap. They
 * render again only when the styled part changes. */
const MixedLines = memo(function MixedLines({ accent }: { accent: string }) {
  return h(
    Fragment,
    null,
    h(
      Text,
      { nativeID: "hero-mixed", numberOfLines: 1, style: { width: 600 } },
      "Season ",
      h(Text, { style: { fontWeight: "bold" } }, accent),
    ),
    h(
      Text,
      { nativeID: "hero-paragraph", style: { width: 600 } },
      "About ",
      h(Text, { style: { fontStyle: "italic" } }, accent),
      " the show",
    ),
    h(
      Text,
      { nativeID: "hero-tracked", numberOfLines: 1, style: { width: 600, letterSpacing: 1 } },
      "Tracked ",
      h(Text, { style: { fontWeight: "bold" } }, accent),
    ),
  );
});

interface CardProps {
  readonly index: number;
  readonly focused: boolean;
  readonly radius: number;
  readonly borderWidth: number;
  readonly borderColor: string;
  readonly dimmed: boolean;
  readonly scale: number;
  readonly title: string;
  readonly label: string;
  readonly source: string;
}

/** Only a card whose own values changed renders again, as in a real catalog. */
const Card = memo(function Card(card: CardProps) {
  const { index, focused } = card;
  return h(
    Pressable,
    {
      nativeID: `card-${index}`,
      style: {
        width: 180,
        height: 270,
        marginRight: 16,
        borderRadius: card.radius,
        borderWidth: card.borderWidth,
        borderColor: card.borderColor,
        backgroundColor: focused ? "#334466" : "#222233",
        overflow: "hidden",
        opacity: card.dimmed ? 0.6 : 1,
        transform: [{ scale: (focused ? 1.08 : 1) * card.scale }],
      },
    },
    h(Image, {
      nativeID: `poster-${index}`,
      source: { uri: card.source },
      style: { width: 168, height: 200, borderRadius: 8 },
    }),
    h(
      Text,
      {
        nativeID: `title-${index}`,
        numberOfLines: 1,
        style: {
          width: 168,
          fontSize: 18,
          letterSpacing: 1,
          color: focused ? "#ffffff" : "#aaaabb",
          ...(index % 2 ? { textShadowColor: "#000000", textShadowRadius: 3 } : {}),
        },
      },
      card.title,
    ),
    h(Text, { nativeID: `label-${index}`, style: { width: 168, color: "#888899" } }, card.label),
  );
});

export const defaultScreen: ScreenProps = {
  lanes: 3,
  perLane: 8,
  focused: 0,
  hero: {
    title: "The hero title",
    label: "A hero label",
    opacity: 1,
    source: "hero-a.jpg",
    accent: "bold",
  },
  glow: false,
};

/** A raster provider that records every lease it hands out. */
export function recordingRasters(deferred = false) {
  let sequence = 0;
  /** With `deferred`, bitmaps resolve only when the test says so. */
  const waiting: Array<() => void> = [];
  const requests: Array<() => void> = [];
  const ready = (): Promise<void> => {
    if (!deferred) return Promise.resolve();
    for (const notify of requests.splice(0)) notify();
    return new Promise((resolve) => waiting.push(resolve));
  };
  const resolvePending = (order: "oldest-first" | "newest-first" = "oldest-first") => {
    const replies = waiting.splice(0);
    if (order === "newest-first") replies.reverse();
    for (const resolve of replies) resolve();
  };
  const leases = new Map<
    string,
    { released: boolean; key: string; width: number; height: number }
  >();
  const releases = { count: 0, double: 0 };
  /** Texts whose bitmap cannot be drawn. */
  const failing = new Set<string>();
  const requested: string[] = [];
  const lease = (key: string, width: number, height: number, inset = 0): TextRasterLease => {
    requested.push(key);
    const uri = `fixture:/${key}#${++sequence}`;
    const state = { released: false, key, width, height };
    leases.set(uri, state);
    return {
      image: { uri, width, height, inset },
      release() {
        if (state.released) releases.double++;
        else releases.count++;
        state.released = true;
      },
    };
  };
  const provider: TextRasterProvider = {
    async acquire(request) {
      await ready();
      const { layout, style, width, height } = request;
      if (failing.has(layout.text)) throw new Error(`cannot draw ${layout.text}`);
      const key = `text:${JSON.stringify({ text: layout.text, style, width, height })}`;
      return lease(key, width + 4, height + 4, 2);
    },
    async acquireInline(request) {
      await ready();
      const { runs, width, height } = request;
      return lease(
        `inline:${JSON.stringify({ runs: runs.map((run) => [run.text, run.style]), width, height })}`,
        width + 4,
        height + 4,
        2,
      );
    },
    async acquirePixels(request) {
      await ready();
      return lease(`mask:${request.key}`, request.width, request.height);
    },
    dispose() {},
  };
  return {
    provider,
    failing,
    /** Resolve every bitmap that was asked for and is still waiting. */
    resolve: resolvePending,
    /** Hold bitmaps until resume and signal when the renderer requests the first. */
    pause() {
      deferred = true;
      return waiting.length
        ? Promise.resolve()
        : new Promise<void>((notify) => requests.push(notify));
    },
    resume() {
      deferred = false;
      resolvePending();
    },
    get pending() {
      return waiting.length;
    },
    get acquired() {
      return sequence;
    },
    /** What each lease was for, in the order they were asked for. */
    get requested(): readonly string[] {
      return requested;
    },
    get released() {
      return releases.count;
    },
    get doubleReleases() {
      return releases.double;
    },
    /** Leases handed out and not yet released. */
    get live() {
      return [...leases.values()].filter((state) => !state.released).length;
    },
    bitmapSize(uri: unknown) {
      return typeof uri === "string" ? leases.get(uri) : undefined;
    },
    isReleased(uri: string): boolean {
      return leases.get(uri)?.released ?? false;
    },
    isProvided(uri: unknown): uri is string {
      return typeof uri === "string" && leases.has(uri);
    },
  };
}

export function screenFixture(
  options: {
    stableFont?: boolean;
    deferRasters?: boolean;
    onError?: (error: Error) => unknown;
  } = {},
) {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput(),
    rasters = recordingRasters(options.deferRasters);
  const root = createNativeRoot(scene, {
    viewport: { width: 1920, height: 1080 },
    input,
    ...(options.onError ? { onError: options.onError } : {}),
    graphics: { effects: true, composedMasks: true },
    textRaster: rasters.provider,
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
      fontAsset: (style) => `fixture:/${String(style.fontWeight ?? "regular")}.ttf`,
      ...(options.stableFont === false
        ? {}
        : { preparedFieldFont: () => scene.root, readRetainedFontLineHeight: () => 20 }),
    },
  });
  let host: NativeHostContextValue | undefined;
  const observed = new WeakMap<RecordedSceneNode, string>();
  const Probe = () => {
    host = useNativeHost();
    return null;
  };
  async function settlePaint() {
    // A public commit can precede an independent mask reply on the direct engine.
    await new Promise<void>((resolve) => setImmediate(resolve));
    let reported = false;
    for (const node of scene.nodes.values()) {
      const uri = node.fields.maskUri;
      if (node.type !== "maskGroup" || typeof uri !== "string" || observed.get(node) === uri)
        continue;
      const bitmap = rasters.bitmapSize(uri);
      if (!bitmap) continue;
      observed.set(node, uri);
      reported = true;
      root.runSync(() => {
        scene.emit(node, "maskBitmapWidth", bitmap.width);
        scene.emit(node, "maskBitmapHeight", bitmap.height);
      });
    }
    if (reported) await root.whenCommitted();
  }
  return {
    scene,
    input,
    root,
    rasters,
    get host() {
      return host!;
    },
    /** Render without waiting for the commit. */
    start(props: ScreenProps) {
      root.render(h(View, null, h(Probe), h(Screen, props)));
    },
    async render(props: ScreenProps) {
      root.render(h(View, null, h(Probe), h(Screen, props)));
      await root.whenCommitted();
      await settlePaint();
    },
    settlePaint,
    node: (id: string) => [...scene.nodes.values()].find((node) => node.fields.id === id)!,
    /** Native tree with node references and lease numbers made comparable. */
    snapshot: () => normalizedSnapshot(scene),
    /** Placements of every id, without handles and nodes. */
    placements: (ids: readonly string[]) =>
      ids.map((id) => {
        const placement = host?.placement(id);
        if (!placement) return { id };
        const { local, global, focusable, accessibilityLabel, visible, parentID } = placement;
        // Bounds moved from where they were differ from those made afresh by rounding errors.
        const rounded = (rect: typeof local) =>
          Object.fromEntries(
            Object.entries(rect).map(([key, value]) => [key, Math.round(value * 1e5) / 1e5]),
          ) as unknown as typeof local;
        return {
          id,
          local: rounded(local),
          global: rounded(global),
          focusable,
          accessibilityLabel,
          visible,
          parentID: parentID?.replace(/^_roku-r_\w+_$/, "auto-id"),
        };
      }),
    dispose() {
      root.unmount();
      input.dispose();
    },
  };
}

/** Plain-data copy of a native tree: references become DFS indices and leases lose their number. */
export function normalizedSnapshot(scene: RecordingSceneGraph, visualFonts = false): unknown {
  const children = (node: RecordedSceneNode) =>
    node === scene.root
      ? node.children.filter(
          (child) => child.type !== "effect" && (!visualFonts || child.type !== "font"),
        )
      : node.children;
  const order = new Map<RecordedSceneNode, number>();
  const index = (node: RecordedSceneNode) => {
    order.set(node, order.size);
    for (const child of children(node)) index(child);
  };
  index(scene.root);
  const value = (field: unknown, owner?: RecordedSceneNode): unknown => {
    // React's generated ids and lease numbers differ between roots.
    if (typeof field === "string")
      return field.replace(/(fixture:\/.*)#\d+$/, "$1").replace(/^_roku-r_\w+_$/, "auto-id");
    if (Array.isArray(field)) return field.map((item) => value(item));
    if (field && typeof field === "object") {
      const node = field as RecordedSceneNode;
      if (visualFonts && node.type === "font" && scene.nodes.get(node.id) === node)
        return { type: "font", fields: value(node.fields) };
      // A shared resource has no visual order of its own. Compare its actual
      // properties at each surface, independent of when other surfaces mounted.
      if (node.type === "effect" && node.parent === scene.root && scene.nodes.get(node.id) === node)
        return { type: "effect", fields: value(node.fields) };
      // The visible tree omits retained hidden descendants. A rectangle's
      // Effect is its own child even when another, hidden page precedes it.
      if (visualFonts && node.type === "effect" && owner && node.parent === owner) {
        const child = owner.children.indexOf(node);
        if (child >= 0) return { child, type: node.type };
      }
      if (order.has(node)) return { node: order.get(node) };
      return Object.fromEntries(Object.entries(field).map(([key, item]) => [key, value(item)]));
    }
    return field;
  };
  const copy = (node: RecordedSceneNode): unknown => ({
    type: node.type,
    // A focus request depends on when it was sent, not on what is laid out.
    fields: Object.fromEntries(
      Object.entries(node.fields)
        .filter(([key]) => key !== "gainFocus")
        .map(([key, item]) => [key, value(item, node)]),
    ),
    children: children(node).map(copy),
  });
  return copy(scene.root);
}

export function screenIds(props: ScreenProps): string[] {
  const ids = [
    "screen",
    heroId,
    "hero-image",
    "hero-title",
    "hero-label",
    "hero-mixed",
    "hero-paragraph",
    "hero-tracked",
    "glow",
  ];
  for (let lane = 0; lane < props.lanes; lane++) ids.push(`lane-${lane}`);
  if (props.promo) {
    ids.push("promo-lane", "promo-paragraph");
    for (let tile = 0; tile < props.promo.tiles; tile++)
      ids.push(`promo-${tile}`, `promo-image-${tile}`, `promo-title-${tile}`);
  }
  for (let index = 0; index < props.lanes * props.perLane; index++)
    ids.push(`card-${index}`, `poster-${index}`, `title-${index}`, `label-${index}`);
  return ids;
}
