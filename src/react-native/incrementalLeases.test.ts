import { expect, it, vi } from "vitest";
import {
  defaultScreen,
  screenFixture,
  screenIds,
  type ScreenProps,
} from "./incrementalCommit.fixture";

type Fixture = ReturnType<typeof screenFixture>;

/** Every bitmap a node shows is held, and every held bitmap is shown. */
function expectBalanced(f: Fixture) {
  let shown = 0;
  for (const node of f.scene.nodes.values())
    for (const field of ["uri", "maskUri"] as const) {
      const uri = node.fields[field];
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

it("keeps the committed bitmaps when an incremental commit cannot draw its text, and recovers", async () => {
  const onError = vi.fn();
  const f = screenFixture({ onError });
  try {
    let props: ScreenProps = defaultScreen;
    await f.render(props);
    const committed = f.snapshot();
    f.rasters.failing.add("Cannot draw");
    await expect(f.render({ ...props, titles: { 3: "Cannot draw" } })).rejects.toThrow(
      "cannot draw Cannot draw",
    );
    expect(onError).toHaveBeenCalled();
    // Nothing shown was released and the native tree is unchanged.
    expectBalanced(f);
    expect(f.snapshot()).toEqual(committed);
    f.rasters.failing.clear();
    props = { ...props, titles: { 3: "Drawn now" }, focused: 1 };
    // The root reports the failed commit once more on its next render.
    await f.render(props).catch(() => undefined);
    await f.render(props);
    expectBalanced(f);
    await matchesFresh(f, props);
  } finally {
    try {
      f.root.unmount();
    } catch {
      // Retirement reports the failed generation again.
    }
    f.input.dispose();
  }
  expect(f.rasters.live).toBe(0);
  expect(f.rasters.doubleReleases).toBe(0);
});
