import { expect, it, vi, type Mock } from "vitest";
import type { TextRasterLease } from "../../graphics/textRaster.types";
import type { SceneTreeElement } from "../../renderer/SceneRoot";
import { RasterLeases } from "./textRasters";

const node = (name: string) => ({ name }) as unknown as SceneTreeElement;
const lease = (): TextRasterLease & { release: Mock<() => void> } => ({
  image: { uri: "fixture:/x.png", width: 1, height: 1, inset: 0 },
  release: vi.fn<() => void>(),
});

/** Plan, accept and commit `bitmaps` in one pass over `tree`. */
function pass(
  leases: RasterLeases,
  options: {
    partial: boolean;
    planned: SceneTreeElement[];
    bitmaps: Map<SceneTreeElement, TextRasterLease>;
  },
) {
  const tree: SceneTreeElement[] = [];
  const started = leases.begin(tree, () => false);
  started.partial = options.partial;
  for (const entry of options.planned) started.plan(entry);
  for (const [entry, bitmap] of options.bitmaps) expect(started.accept(entry, bitmap)).toBe(true);
  leases.commit(tree);
}

it("replaces every lease on a full pass and keeps the new ones", () => {
  const leases = new RasterLeases();
  const [a, b] = [node("a"), node("b")];
  const first = [lease(), lease()];
  pass(leases, {
    partial: false,
    planned: [a, b],
    bitmaps: new Map([
      [a, first[0]],
      [b, first[1]],
    ]),
  });
  const second = lease();
  pass(leases, { partial: false, planned: [a], bitmaps: new Map([[a, second]]) });
  expect(first[0].release).toHaveBeenCalledTimes(1);
  // A full pass plans every node, so a node it leaves out has no bitmap.
  expect(first[1].release).toHaveBeenCalledTimes(1);
  expect(second.release).not.toHaveBeenCalled();
});

it("keeps the committed lease of a node that a partial pass did not plan", () => {
  const leases = new RasterLeases();
  const [a, b, c] = [node("a"), node("b"), node("c")];
  const first = [lease(), lease(), lease()];
  pass(leases, {
    partial: false,
    planned: [a, b, c],
    bitmaps: new Map([
      [a, first[0]],
      [b, first[1]],
      [c, first[2]],
    ]),
  });
  const replacement = lease();
  // b gets a new bitmap and c is planned without one (its text became empty).
  pass(leases, {
    partial: true,
    planned: [b, c],
    bitmaps: new Map([[b, replacement]]),
  });
  expect(first[0].release).not.toHaveBeenCalled();
  expect(first[1].release).toHaveBeenCalledTimes(1);
  expect(first[2].release).toHaveBeenCalledTimes(1);
  expect(replacement.release).not.toHaveBeenCalled();
  // The carried-over lease is still the committed one for the next pass.
  pass(leases, { partial: true, planned: [a], bitmaps: new Map() });
  expect(first[0].release).toHaveBeenCalledTimes(1);
  expect(replacement.release).not.toHaveBeenCalled();
});

it("does not release a lease that a node keeps when its plan reuses it", () => {
  const leases = new RasterLeases();
  const a = node("a");
  const only = lease();
  pass(leases, { partial: false, planned: [a], bitmaps: new Map([[a, only]]) });
  pass(leases, { partial: true, planned: [], bitmaps: new Map() });
  pass(leases, { partial: true, planned: [], bitmaps: new Map() });
  expect(only.release).not.toHaveBeenCalled();
  leases.releaseAll();
  expect(only.release).toHaveBeenCalledTimes(1);
});

it("releases an unfinished partial pass without touching committed leases", () => {
  const leases = new RasterLeases();
  const [a, b] = [node("a"), node("b")];
  const first = [lease(), lease()];
  pass(leases, {
    partial: false,
    planned: [a, b],
    bitmaps: new Map([
      [a, first[0]],
      [b, first[1]],
    ]),
  });
  const failing = leases.begin([], () => false);
  failing.partial = true;
  failing.plan(a);
  const pending = lease();
  failing.accept(a, pending);
  expect(() => failing.fail(new Error("raster failed"))).toThrow("raster failed");
  expect(pending.release).toHaveBeenCalledTimes(1);
  expect(first[0].release).not.toHaveBeenCalled();
  // A superseded preparation releases what it held when the next one begins.
  const superseded = leases.begin([], () => false);
  const stale = lease();
  superseded.accept(b, stale);
  leases.begin([], () => false);
  expect(stale.release).toHaveBeenCalledTimes(1);
  expect(first[1].release).not.toHaveBeenCalled();
  leases.releaseAll();
  expect(first[0].release).toHaveBeenCalledTimes(1);
  expect(first[1].release).toHaveBeenCalledTimes(1);
});

it("releases a lease that resolves after its preparation went stale", () => {
  const leases = new RasterLeases();
  const started = leases.begin([], () => false);
  leases.begin([], () => false);
  const late = lease();
  expect(started.accept(node("a"), late)).toBe(false);
  expect(late.release).toHaveBeenCalledTimes(1);
});

it("preserves the preparation error and retries a lease whose release failed", () => {
  const leases = new RasterLeases();
  const failed = lease();
  const sibling = lease();
  failed.release.mockImplementationOnce(() => {
    throw new Error("native lease release failed");
  });
  const started = leases.begin([], () => false);
  started.accept(node("failed"), failed);
  started.accept(node("sibling"), sibling);
  const original = new Error("bitmap preparation failed");
  expect(() => started.fail(original)).toThrow(original);
  expect(sibling.release).toHaveBeenCalledTimes(1);
  expect(failed.release).toHaveBeenCalledTimes(1);
  const next = leases.begin([], () => false);
  expect(next.current).toBe(true);
  expect(failed.release).toHaveBeenCalledTimes(2);
  leases.releaseAll();
  expect(failed.release).toHaveBeenCalledTimes(2);
  expect(sibling.release).toHaveBeenCalledTimes(1);
});

it("keeps a replacement preparation live when a superseded lease refuses disposal", () => {
  const leases = new RasterLeases();
  const failed = lease();
  const sibling = lease();
  failed.release.mockImplementationOnce(() => {
    throw new Error("native lease release failed");
  });
  const old = leases.begin([], () => false);
  old.accept(node("old-a"), failed);
  old.accept(node("old-b"), sibling);
  const next = leases.begin([], () => false);
  expect(next.current).toBe(true);
  expect(sibling.release).toHaveBeenCalledTimes(1);
  leases.releaseAll();
  expect(failed.release).toHaveBeenCalledTimes(2);
  expect(sibling.release).toHaveBeenCalledTimes(1);
});
