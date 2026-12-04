import { expect, it, vi } from "vitest";
import {
  defaultScreen,
  screenFixture,
  screenIds,
  type ScreenProps,
} from "./incrementalCommit.fixture";

import { recordedBitmapUri } from "../testing/recordedBitmap.fixture";

type Fixture = ReturnType<typeof screenFixture>;

/** Every bitmap a node shows is held, and every held bitmap is shown. */
function expectBalanced(f: Fixture) {
  let shown = 0;
  for (const node of f.scene.nodes.values())
    for (const field of ["uri", "maskUri"] as const) {
      const uri = field === "uri" ? recordedBitmapUri(node) : node.fields.maskUri;
      if (!f.rasters.isProvided(uri)) continue;
      shown++;
      expect(f.rasters.isReleased(uri), `${node.type} ${String(node.fields.id)} ${field}`).toBe(
        false,
      );
    }
  expect(f.rasters.live).toBe(shown);
  expect(f.rasters.doubleReleases).toBe(0);
}

/** Answer bitmap requests as they arrive until the work has finished. */
async function pumped<T>(f: Fixture, work: Promise<T>): Promise<T> {
  let done = false;
  const result = work.finally(() => (done = true));
  result.catch(() => undefined);
  while (!done) {
    f.rasters.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return result;
}

async function matchesFresh(f: Fixture, props: ScreenProps) {
  const fresh = screenFixture();
  try {
    await fresh.render(props);
    expect(f.snapshot()).toEqual(fresh.snapshot());
    expect(f.placements(screenIds(props))).toEqual(fresh.placements(screenIds(props)));
  } finally {
    fresh.dispose();
  }
}

it("keeps every shown bitmap when a commit is superseded before its bitmaps arrive", async () => {
  const f = screenFixture({ deferRasters: true });
  try {
    let props: ScreenProps = defaultScreen;
    await pumped(f, f.render(props));
    // An incremental commit asks for one new bitmap and waits for it.
    props = { ...props, titles: { 3: "First change" } };
    f.start(props);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(f.rasters.pending).toBeGreaterThan(0);
    // A newer commit replaces it before it arrives; the late bitmap is released.
    props = { ...props, titles: { 3: "First change", 4: "Second change" }, focused: 2 };
    f.start(props);
    await pumped(f, f.root.whenCommitted());
    expectBalanced(f);
    await pumped(f, f.render({ ...props, focused: 5 }));
    props = { ...props, focused: 5 };
    expectBalanced(f);
    await matchesFresh(f, props);
  } finally {
    f.dispose();
  }
  expect(f.rasters.live).toBe(0);
  expect(f.rasters.released).toBe(f.rasters.acquired);
  expect(f.rasters.doubleReleases).toBe(0);
});

it("releases bitmaps that arrive after the screen was unmounted", async () => {
  const f = screenFixture({ deferRasters: true });
  let props: ScreenProps = defaultScreen;
  await pumped(f, f.render(props));
  props = { ...props, focused: 3, titles: { 6: "Changed" } };
  f.start(props);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(f.rasters.pending).toBeGreaterThan(0);
  f.dispose();
  f.rasters.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(f.rasters.live).toBe(0);
  expect(f.rasters.released).toBe(f.rasters.acquired);
  expect(f.rasters.doubleReleases).toBe(0);
  expect(f.scene.nodes.size).toBe(1);
});

it("replaces a failed text bitmap with its label and draws a later title normally", async () => {
  const onError = vi.fn();
  const f = screenFixture({ onError });
  try {
    await f.render(defaultScreen);
    f.rasters.failing.add("Cannot draw");
    await f.render({ ...defaultScreen, titles: { 3: "Cannot draw" } });
    await vi.waitFor(() =>
      expect(
        [...f.scene.nodes.values()].some(
          (node) => node.type === "label" && node.fields.text === "Cannot draw",
        ),
      ).toBe(true),
    );
    expectBalanced(f);
    expect(onError).not.toHaveBeenCalled();
    f.rasters.failing.clear();
    const props = { ...defaultScreen, titles: { 3: "Drawn now" }, focused: 1 };
    await f.render(props);
    await matchesFresh(f, props);
    expectBalanced(f);
    expect(onError).not.toHaveBeenCalled();
  } finally {
    f.dispose();
  }
  expect(f.rasters.live).toBe(0);
  expect(f.rasters.released).toBe(f.rasters.acquired);
  expect(f.rasters.doubleReleases).toBe(0);
});
