import { createElement as h, Fragment, useLayoutEffect, type ReactNode } from "react";
import { expect, it } from "vitest";
import type { SceneNodeRef, SceneValue } from "../scene/sceneGraph.types";
import { RecordingSceneGraph, type RecordedSceneNode } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { recordingRasters } from "./incrementalCommit.fixture";
import { NativeInput } from "./NativeInput";
import { useNativeHost, type NativeHostContextValue } from "./nativeHostContext";
import { Pressable, Text, View } from "./primitives";

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * A scene graph that knows what the Roku does with focus: a node holds it from the write that
 * gives it focus until it, or something above it, is removed or hidden, or another node is given
 * focus. `gaps` counts, for each time focus was lost, the native batches that went by before it
 * was given again.
 */
class FocusModelGraph extends RecordingSceneGraph {
  focused: RecordedSceneNode | undefined;
  readonly gaps: number[] = [];
  /** How many times focus was lost, to a removal or a hide that nothing had taken it from. */
  losses = 0;
  /** Native batches applied so far; a nested batch is part of the one around it. */
  batches = 0;
  private depth = 0;
  private holders = new Set<number>();
  private lostIn: number | undefined;

  override batch(work: () => void): void {
    this.depth++;
    try {
      super.batch(work);
    } finally {
      if (--this.depth === 0) this.batches++;
    }
  }

  override set(ref: SceneNodeRef, field: string, value: SceneValue): void {
    super.set(ref, field, value);
    if (field === "gainFocus" && value === true) {
      const node = this.nodes.get(ref.id)!;
      this.focused = node;
      this.holders = new Set();
      for (let at: RecordedSceneNode | null = node; at; at = at.parent) this.holders.add(at.id);
      if (this.lostIn !== undefined) this.gaps.push(this.batches - this.lostIn);
      this.lostIn = undefined;
    } else if (field === "visible" && value === false && this.holders.has(ref.id)) this.lose();
  }

  override remove(parentRef: SceneNodeRef, childRef: SceneNodeRef): void {
    const holds = this.holders.has(childRef.id);
    super.remove(parentRef, childRef);
    if (holds) this.lose();
  }

  private lose() {
    this.losses++;
    this.focused = undefined;
    this.holders = new Set();
    this.lostIn ??= this.batches;
  }

  /** The id of the control that holds focus. */
  get focusedID(): unknown {
    return this.focused?.fields.id;
  }
}

function fixture() {
  const scene = new FocusModelGraph();
  const input = new NativeInput();
  const rasters = recordingRasters(true);
  const font = scene.create("font");
  const text = {
    prepare() {},
    font: () => font,
    preparedFieldFont: () => font,
    readRetainedFontLineHeight: () => 20,
    metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
  };
  const root = createNativeRoot(scene, {
    viewport: { width: 1920, height: 1080 },
    input,
    graphics: { effects: true, composedMasks: true },
    textRaster: rasters.provider,
    text,
  });
  let host: NativeHostContextValue | undefined;
  const Probe = () => {
    host = useNativeHost();
    return null;
  };
  const drain = async () => {
    for (let round = 0; round < 8; round++) {
      rasters.resolve();
      await Promise.race([root.whenCommitted(), tick(5)]);
      await tick();
    }
  };
  /** The device reports what it did: the control that got focus is the one that has it. */
  const report = () => {
    if (scene.focusedID) input.observeFocus(String(scene.focusedID), true);
  };
  return {
    scene,
    input,
    Probe,
    get host() {
      return host!;
    },
    async render(element: ReactNode) {
      root.render(element);
      await drain();
      report();
      await drain();
    },
    close() {
      root.unmount();
      input.dispose();
    },
  };
}

const card = (id: string, x: number, extra: Record<string, unknown> = {}) =>
  h(Pressable, {
    key: id,
    nativeID: id,
    style: { position: "absolute", left: x, top: 100, width: 100, height: 60 },
    ...extra,
  });

/** Asks for focus when it mounts, as an application restoring where the user was does. */
function Restore({ id }: { readonly id: string }) {
  const host = useNativeHost();
  useLayoutEffect(() => {
    host.requestFocus(id);
  }, [host, id]);
  return null;
}

/** A screen of cards that is only hidden while a page covers it, as a stack keeps its screens. */
const home = (hidden: boolean, rows = 3) =>
  h(
    View,
    {
      key: "home",
      nativeID: "home",
      style: {
        position: "absolute",
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
        ...(hidden ? { display: "none" } : {}),
      },
    },
    ...Array.from({ length: rows * 6 }, (_, index) =>
      card(`card-${index}`, 20 + 120 * (index % 6)),
    ),
    // Letter spacing makes it a bitmap, which the fixture resolves on demand: the commit waits.
    h(
      Text,
      { key: "title", nativeID: "title", style: { width: 300, height: 30, letterSpacing: 2 } },
      "Home",
    ),
  );

const page = () =>
  h(
    View,
    {
      key: "page",
      nativeID: "page",
      style: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 },
    },
    card("play", 20),
    card("more", 140),
  );

it("hands focus to the control Back returns to in the batch that removes the page", async () => {
  const f = fixture();
  try {
    await f.render(h(Fragment, null, h(f.Probe, { key: "probe" }), home(true), page()));
    f.host.requestFocus("play");
    await tick(10);
    f.input.observeFocus("play", true);
    await f.render(h(Fragment, null, h(f.Probe, { key: "probe" }), home(true), page()));
    expect(f.scene.focusedID).toBe("play");
    f.scene.gaps.length = 0;
    f.scene.losses = 0;
    // Back: the page goes, the screen under it is shown, and focus returns to the card it was on.
    await f.render(
      h(
        Fragment,
        null,
        h(f.Probe, { key: "probe" }),
        home(false),
        h(Restore, { key: "restore", id: "card-7" }),
      ),
    );
    expect(f.scene.focusedID).toBe("card-7");
    // Focus is given to the card before the page goes, so it is never without one.
    expect(f.scene.losses).toBe(0);
    expect(f.scene.gaps).toEqual([]);
  } finally {
    f.close();
  }
});

it("hands focus to the preferred control of a screen that replaces the one that has focus", async () => {
  const f = fixture();
  try {
    const picker = () =>
      h(
        View,
        {
          key: "picker",
          nativeID: "picker",
          style: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 },
        },
        card("profile-0", 20),
        card("profile-1", 140),
      );
    await f.render(h(Fragment, null, h(f.Probe, { key: "probe" }), picker()));
    f.host.requestFocus("profile-0");
    await tick(10);
    f.input.observeFocus("profile-0", true);
    await f.render(h(Fragment, null, h(f.Probe, { key: "probe" }), picker()));
    expect(f.scene.focusedID).toBe("profile-0");
    f.scene.gaps.length = 0;
    f.scene.losses = 0;
    // The picker is replaced by a screen whose control asks for focus as it mounts.
    await f.render(
      h(
        Fragment,
        null,
        h(f.Probe, { key: "probe" }),
        h(
          View,
          {
            key: "landing",
            nativeID: "landing",
            style: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0 },
          },
          card("landing-0", 20, { hasTVPreferredFocus: true }),
          card("landing-1", 140),
          h(
            Text,
            {
              key: "title",
              nativeID: "title",
              style: { width: 300, height: 30, letterSpacing: 2 },
            },
            "Landing",
          ),
        ),
      ),
    );
    expect(f.scene.focusedID).toBe("landing-0");
    expect(f.scene.losses).toBe(0);
    expect(f.scene.gaps).toEqual([]);
  } finally {
    f.close();
  }
});

it("hands focus over in the batch that hides the page, and not for a request that was cancelled", async () => {
  const f = fixture();
  try {
    const coveredPage = (hidden: boolean) =>
      h(
        View,
        {
          key: "page",
          nativeID: "page",
          style: {
            position: "absolute",
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
            ...(hidden ? { display: "none" } : {}),
          },
        },
        card("play", 20),
      );
    const app = (hidden: boolean, restore?: ReactNode) =>
      h(
        Fragment,
        null,
        h(f.Probe, { key: "probe" }),
        home(!hidden),
        coveredPage(hidden),
        restore ?? null,
      );
    await f.render(app(false));
    f.host.requestFocus("play");
    await tick(10);
    f.input.observeFocus("play", true);
    await f.render(app(false));
    expect(f.scene.focusedID).toBe("play");
    f.scene.gaps.length = 0;
    f.scene.losses = 0;
    // The page is hidden, not removed: focus leaves it and lands on the card in the same batch.
    await f.render(app(true, h(Restore, { key: "restore", id: "card-4" })));
    expect(f.scene.focusedID).toBe("card-4");
    expect(f.scene.gaps).toEqual([0]);
    // A request that is no longer wanted by the time its commit is written is not sent.
    f.input.observeFocus("card-4", true);
    const before = f.scene.operations.length;
    const Cancelled = () => {
      const host = useNativeHost();
      useLayoutEffect(() => {
        host.requestFocus("card-9", undefined, () => false);
      }, [host]);
      return null;
    };
    await f.render(app(true, h(Cancelled, { key: "cancelled" })));
    expect(
      f.scene.operations
        .slice(before)
        .some((operation) => operation.field === "gainFocus" && operation.value === true),
    ).toBe(false);
    expect(f.scene.focusedID).toBe("card-4");
  } finally {
    f.close();
  }
});

it("sends only the newest of several requests that wait for the same commit", async () => {
  const f = fixture();
  try {
    await f.render(h(Fragment, null, h(f.Probe, { key: "probe" }), home(true), page()));
    f.host.requestFocus("play");
    await tick(10);
    f.input.observeFocus("play", true);
    await f.render(h(Fragment, null, h(f.Probe, { key: "probe" }), home(true), page()));
    const before = f.scene.operations.length;
    // The application asks for a card, then for another one, before the commit is written.
    await f.render(
      h(
        Fragment,
        null,
        h(f.Probe, { key: "probe" }),
        home(false),
        h(Restore, { key: "first", id: "card-2" }),
        h(Restore, { key: "second", id: "card-7" }),
      ),
    );
    const given = f.scene.operations
      .slice(before)
      .filter((operation) => operation.field === "gainFocus" && operation.value === true)
      .map((operation) => f.scene.nodes.get(operation.node)?.fields.id);
    expect(given).toEqual(["card-7"]);
    expect(f.scene.losses).toBe(0);
  } finally {
    f.close();
  }
});
