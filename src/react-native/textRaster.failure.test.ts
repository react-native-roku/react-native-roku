import { createElement, Fragment } from "react";
import { expect, it, vi } from "vitest";
import { createNativeRoot } from "./createNativeRoot";
import { Text } from "./primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import type { TextRasterLease } from "../graphics/textRaster.types";

import { recordedBitmapUri } from "../testing/recordedBitmap.fixture";

const direct = process.env.RNR_TEST_ENGINE === "direct";

function fixture() {
  const pending: {
      text: string;
      resolve(lease: TextRasterLease): void;
      reject(error: unknown): void;
    }[] = [],
    scene = new RecordingSceneGraph(),
    errors = vi.fn(),
    dispose = vi.fn();
  const root = createNativeRoot(scene, {
    onError: errors,
    viewport: { width: 300, height: 100 },
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
    },
    textRaster: {
      acquire: (request) =>
        new Promise((resolve, reject) =>
          pending.push({ text: request.layout.text, resolve, reject }),
        ),
      dispose,
    },
  });
  const element = (text: string, key = text) =>
    createElement(Text, { key, style: { width: 100, height: 20, letterSpacing: 1 } }, text);
  const lease = (name: string) => ({
    image: { uri: "fixture:/" + name, width: 100, height: 20, inset: 0 },
    release: vi.fn(),
  });
  const tick = async () => {
    for (let index = 0; index < 6; index++) await Promise.resolve();
  };
  const cleanup = () => {
    try {
      root.unmount();
    } catch {
      /* The original failed generation remains observable during retirement. */
    }
    expect(scene.nodes.size).toBe(1);
    expect(scene.listenerCount).toBe(0);
    expect(dispose).toHaveBeenCalledTimes(1);
  };
  return { pending, scene, errors, root, element, lease, tick, cleanup };
}

it("plans only the latest replacement while a visible screen waits for new text", async () => {
  const f = fixture();
  if (direct) {
    const visible = f.lease("visible"),
      pending = f.lease("pending"),
      obsolete = f.lease("obsolete"),
      latest = f.lease("latest");
    try {
      f.root.render(f.element("visible", "caption"));
      f.pending[0].resolve(visible);
      await f.tick();
      const caption = f.scene.root.children[0];
      expect(recordedBitmapUri(caption)).toBe("fixture:/visible");
      for (const text of ["pending", "obsolete", "latest"]) {
        f.root.render(f.element(text, "caption"));
        expect(f.scene.root.children[0]).toBe(caption);
        expect(caption.fields.text).toBe(text);
      }
      expect(recordedBitmapUri(caption)).toBeUndefined();
      f.pending[3].resolve(latest);
      f.pending[2].resolve(obsolete);
      f.pending[1].resolve(pending);
      await f.tick();
      expect(recordedBitmapUri(caption)).toBe("fixture:/latest");
      expect(visible.release).toHaveBeenCalledOnce();
      expect(pending.release).toHaveBeenCalledOnce();
      expect(obsolete.release).toHaveBeenCalledOnce();
      expect(latest.release).not.toHaveBeenCalled();
    } finally {
      f.cleanup();
    }
    expect(latest.release).toHaveBeenCalledOnce();
    return;
  }
  try {
    f.root.render(f.element("visible"));
    const visible = f.lease("visible");
    f.pending[0].resolve(visible);
    await f.root.whenCommitted();
    f.root.render(f.element("pending"));
    f.root.render(f.element("obsolete"));
    f.root.render(f.element("latest"));
    await f.tick();
    expect(f.pending.map((request) => request.text)).toEqual(["visible", "pending", "latest"]);
    const late = f.lease("late");
    f.pending[1].resolve(late);
    await f.tick();
    expect(late.release).toHaveBeenCalledOnce();
    expect(visible.release).not.toHaveBeenCalled();
    expect(f.scene.root.children[0].fields.uri).toBe("fixture:/visible");
    f.pending[2].resolve(f.lease("latest"));
    await f.root.whenCommitted();
    expect(f.scene.root.children[0].fields.uri).toBe("fixture:/latest");
    expect(visible.release).toHaveBeenCalledOnce();
  } finally {
    f.cleanup();
  }
});

it("holds a ready sibling while a refused draw retries and releases both on unmount", async () => {
  const f = fixture(),
    first = f.lease("first"),
    retry = f.lease("retry");
  try {
    f.root.render(createElement(Fragment, {}, f.element("first"), f.element("second")));
    f.pending[0].resolve(first);
    f.pending[1].reject(Error("second preparation failed"));
    await f.tick();
    expect(first.release).not.toHaveBeenCalled();
    expect(f.pending.map((request) => request.text)).toEqual(["first", "second", "second"]);
    f.pending[2].resolve(retry);
    await f.root.whenCommitted();
    expect(f.scene.root.children.map(recordedBitmapUri)).toEqual([
      "fixture:/first",
      "fixture:/retry",
    ]);
    expect(f.errors).not.toHaveBeenCalled();
  } finally {
    f.cleanup();
  }
  expect(first.release).toHaveBeenCalledOnce();
  expect(retry.release).toHaveBeenCalledOnce();
});

it("releases a late sibling and ignores a pending retry after unmount", async () => {
  const f = fixture(),
    late = f.lease("late"),
    retry = f.lease("retry");
  f.root.render(createElement(Fragment, {}, f.element("first"), f.element("second")));
  f.pending[0].reject(Error("first preparation failed"));
  await f.tick();
  expect(f.pending).toHaveLength(3);
  f.cleanup();
  f.pending[1].resolve(late);
  f.pending[2].resolve(retry);
  await f.tick();
  expect(f.errors).not.toHaveBeenCalled();
  expect(late.release).toHaveBeenCalledOnce();
  expect(retry.release).toHaveBeenCalledOnce();
  expect(f.scene.nodes.size).toBe(1);
});

it("retires pending rasters when a later synchronous layout walk fails", async () => {
  const f = fixture(),
    late = f.lease("walk");
  try {
    f.root.render(
      createElement(
        Fragment,
        {},
        f.element("tracked"),
        createElement(
          Text,
          { style: { width: 100, height: 20 } },
          "a",
          createElement(Text, { style: { color: "red" } }, "b"),
        ),
      ),
    );
    await expect(f.root.whenCommitted()).rejects.toThrow(
      "Mixed text requires the exact packaged font",
    );
    expect(f.pending).toHaveLength(1);
    f.pending[0].resolve(late);
    await f.tick();
    expect(late.release).toHaveBeenCalledTimes(1);
  } finally {
    f.cleanup();
  }
});

it("observes a late rejected raster after a synchronous walk failure without a second error", async () => {
  const f = fixture();
  try {
    f.root.render(
      createElement(
        Fragment,
        {},
        f.element("tracked"),
        createElement(
          Text,
          { style: { width: 100, height: 20 } },
          "a",
          createElement(Text, { style: { color: "red" } }, "b"),
        ),
      ),
    );
    await expect(f.root.whenCommitted()).rejects.toThrow(
      "Mixed text requires the exact packaged font",
    );
    f.pending[0].reject(Error("late raster failure"));
    await f.tick();
    expect(f.errors).toHaveBeenCalledTimes(1);
    await expect(f.root.whenCommitted()).rejects.toThrow(
      "Mixed text requires the exact packaged font",
    );
  } finally {
    f.cleanup();
  }
});

it("keeps obsolete failures from releasing a newer committed raster cohort", async () => {
  const f = fixture(),
    stale = f.lease("stale"),
    current = f.lease("current");
  try {
    f.root.render(createElement(Fragment, {}, f.element("old-a"), f.element("old-b")));
    f.root.render(f.element("new"));
    f.pending[2].resolve(current);
    await f.root.whenCommitted();
    f.pending[0].reject(Error("obsolete failure"));
    f.pending[1].resolve(stale);
    await f.tick();
    await f.root.whenCommitted();
    expect(f.errors).not.toHaveBeenCalled();
    expect(stale.release).toHaveBeenCalledTimes(1);
    expect(current.release).not.toHaveBeenCalled();
    expect(
      [...f.scene.nodes.values()].map(recordedBitmapUri).filter((uri) => uri !== undefined),
    ).toEqual(["fixture:/current"]);
  } finally {
    f.cleanup();
  }
  expect(current.release).toHaveBeenCalledTimes(1);
});

it("preserves the preceding visible cohort until a failed replacement is recovered", async () => {
  const f = fixture(),
    previous = f.lease("previous"),
    partial = f.lease("partial"),
    recovered = f.lease("recovered");
  try {
    f.root.render(f.element("previous"));
    f.pending[0].resolve(previous);
    await f.root.whenCommitted();
    if (direct) {
      await f.tick();
      expect(recordedBitmapUri(f.scene.root.children[0])).toBe("fixture:/previous");
      f.root.render(createElement(Fragment, {}, f.element("partial"), f.element("failed")));
      const [readyLabel, failedLabel] = f.scene.root.children;
      f.pending[1].resolve(partial);
      f.pending[2].reject(Error("replacement failed"));
      await f.tick();
      expect(recordedBitmapUri(readyLabel)).toBe("fixture:/partial");
      expect(failedLabel.fields.text).toBe("failed");
      expect(failedLabel.fields.visible).not.toBe(false);
      expect(recordedBitmapUri(failedLabel)).toBeUndefined();
      expect(previous.release).toHaveBeenCalledOnce();
      expect(f.pending[3].text).toBe("failed");
      f.pending[3].resolve(recovered);
      await f.tick();
      expect(f.scene.root.children).toEqual([readyLabel, failedLabel]);
      expect(f.scene.root.children.map(recordedBitmapUri)).toEqual([
        "fixture:/partial",
        "fixture:/recovered",
      ]);
      expect(partial.release).not.toHaveBeenCalled();
      expect(recovered.release).not.toHaveBeenCalled();
      expect(f.errors).not.toHaveBeenCalled();
    } else {
      const node = [...f.scene.nodes.values()].find((node) => node.type === "poster")!;
      f.root.render(createElement(Fragment, {}, f.element("partial"), f.element("failed")));
      f.pending[1].resolve(partial);
      await f.tick();
      f.pending[2].reject(Error("replacement failed"));
      await f.tick();
      expect(f.pending[3].text).toBe("failed");
      expect(partial.release).not.toHaveBeenCalled();
      expect(previous.release).not.toHaveBeenCalled();
      expect(f.scene.nodes.get(node.id)).toBe(node);
      f.pending[3].resolve(recovered);
      await f.root.whenCommitted();
      expect(f.scene.root.children.map((child) => child.fields.uri)).toEqual([
        "fixture:/partial",
        "fixture:/recovered",
      ]);
      expect(previous.release).toHaveBeenCalledOnce();
      expect(recovered.release).not.toHaveBeenCalled();
      expect(f.errors).not.toHaveBeenCalled();
    }
  } finally {
    f.cleanup();
  }
  expect(previous.release).toHaveBeenCalledTimes(1);
  expect(partial.release).toHaveBeenCalledTimes(1);
  expect(recovered.release).toHaveBeenCalledTimes(1);
});

it("reports the native paint error and retries disposal of the retired bitmap", async () => {
  const f = fixture();
  const retired = f.lease("retired");
  const sibling = f.lease("sibling");
  if (direct)
    retired.release.mockImplementationOnce(() => {
      throw Error("lease deletion refused");
    });
  const paint = (text: string) =>
    createElement(Text, { key: "foreground", style: { width: 160, height: 30 } }, text);
  const screen = (...items: ReturnType<typeof createElement>[]) =>
    f.root.render(createElement(Fragment, null, ...items));
  const write = f.scene.set.bind(f.scene);
  try {
    screen(paint("Previous"), f.element("retired"), f.element("sibling"));
    f.pending[0].resolve(retired);
    f.pending[1].resolve(sibling);
    await f.root.whenCommitted();
    await f.tick();
    expect(f.scene.root.children.map(recordedBitmapUri).filter(Boolean)).toEqual([
      "fixture:/retired",
      "fixture:/sibling",
    ]);
    const refuse = vi.spyOn(f.scene, "set").mockImplementation((node, key, value) => {
      if (key === "text" && value === "Replacement") throw Error("native paint refused");
      write(node, key, value);
    });
    try {
      await expect(async () => {
        screen(paint("Replacement"));
        await f.root.whenCommitted();
      }).rejects.toThrow("native paint refused");
    } finally {
      refuse.mockRestore();
    }
    if (direct) {
      screen(paint("Recovered"));
      await f.root.whenCommitted();
      expect(f.scene.root.children.map((child) => child.fields.text)).toEqual(["Recovered"]);
      f.root.refreshNative();
      await f.root.whenCommitted();
    }
  } finally {
    f.cleanup();
  }
  expect(retired.release).toHaveBeenCalledTimes(direct ? 2 : 1);
  expect(sibling.release).toHaveBeenCalledOnce();
});

it("publishes the replacement after a stale bitmap refuses disposal and then retries disposal", async () => {
  const f = fixture();
  const stale = f.lease("stale");
  const replacement = f.lease("replacement");
  if (direct)
    stale.release.mockImplementationOnce(() => {
      throw Error("stale bitmap deletion refused");
    });
  const caption = f.element("Replacement", "caption");
  const render = (label: typeof caption, status: string) =>
    f.root.render(createElement(Fragment, null, label, createElement(Text, {}, status)));
  try {
    render(f.element("Stale", "caption"), "Waiting");
    render(caption, "Waiting");
    expect(f.pending.map(({ text }) => text)).toEqual(["Stale", "Replacement"]);
    f.pending[0].resolve(stale);
    await f.tick();
    f.pending[1].resolve(replacement);
    await f.tick();
    expect(recordedBitmapUri(f.scene.root.children[0])).toBe("fixture:/replacement");
    await f.root.whenCommitted();
    expect(stale.release).toHaveBeenCalled();
    expect(replacement.release).not.toHaveBeenCalled();
    if (direct) {
      render(caption, "Ready");
      await f.root.whenCommitted();
      expect(f.scene.root.children[1].fields.text).toBe("Ready");
      expect(recordedBitmapUri(f.scene.root.children[0])).toBe("fixture:/replacement");
    }
    expect(stale.release).toHaveBeenCalledTimes(direct ? 2 : 1);
  } finally {
    f.cleanup();
  }
  expect(replacement.release).toHaveBeenCalledOnce();
});
