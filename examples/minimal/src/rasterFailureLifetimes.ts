import { createElement, Fragment } from "react";
import { createNativeRoot } from "react-native-roku";
import { TextRasterCache, type TextRasterTransport } from "react-native-roku/text-raster-cache";
import { Text } from "react-native";
import { RecordingSceneGraph } from "react-native-roku/testing";

/** Real cache ownership with explicit synthetic mask/write failure ports. */
export async function qualifyRasterFailureLifetimes() {
  const pending: { resolve(mask: Uint8Array): void; reject(error: unknown): void; size: number }[] =
      [],
    errors: string[] = [];
  let disposed = 0;
  const deleted: string[] = [];
  const transport: TextRasterTransport = {
    mask: (spec) =>
      new Promise((resolve, reject) =>
        pending.push({ resolve, reject, size: spec.width * spec.height }),
      ),
    write: async (name) => "fixture:/" + name,
    delete: async (uri) => {
      deleted.push(uri);
    },
    dispose: () => {
      disposed++;
    },
  };
  // Both replacements fit together and force eviction of the released predecessor.
  const cache = new TextRasterCache(transport, 80_000),
    scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    textRaster: cache,
    viewport: { width: 300, height: 100 },
    onError: (error) => errors.push(error.message),
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
    },
  });
  const demand = (condition: unknown, message: string) => {
    if (!condition) throw Error("Packed raster: " + message);
  };
  const text = (value: string) =>
    createElement(Text, { key: value, style: { width: 100, height: 20, letterSpacing: 1 } }, value);
  const waitFor = async (predicate: () => boolean, message: string) => {
    const deadline = Date.now() + 3000;
    while (!predicate() && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 0));
    demand(predicate(), message);
  };
  const bitmap = (text: string) => {
    const address = [...scene.nodes.values()].find(
      (node) => node.type === "label" && node.fields.text === text,
    )?.fields.rnrBitmap;
    return address &&
      typeof address === "object" &&
      "uri" in address &&
      typeof address.uri === "string"
      ? address.uri
      : undefined;
  };
  let heldAfterFailure = -1,
    liveAfterRecovery = -1;
  try {
    root.render(createElement(Fragment, {}, text("first"), text("second")));
    await waitFor(() => pending.length === 2, "both initial draws must start");
    pending[0].resolve(new Uint8Array(pending[0].size));
    await waitFor(() => !!bitmap("first"), "the first title must display its bitmap");
    demand(
      cache.diagnostics().leased === 2,
      "both preparing entries must own their work before failure",
    );
    pending[1].reject(Error("mask preparation failed"));
    await waitFor(() => pending.length === 3, "the failed entry must submit one retry");
    pending[2].reject(Error("mask retry failed"));
    await waitFor(
      () => cache.diagnostics().leased === 1,
      "only the visible sibling may keep its lease",
    );
    await root.whenCommitted();
    await waitFor(
      () =>
        [...scene.nodes.values()].some(
          (node) => node.type === "label" && node.fields.text === "second",
        ),
      "the refused entry must show its text",
    );
    heldAfterFailure = cache.diagnostics().leased;
    demand(
      heldAfterFailure === 1 && !!bitmap("first") && !bitmap("second") && errors.length === 0,
      "the usable sibling must stay leased and visible next to the native label",
    );
    root.render(null);
    await root.whenCommitted();
    demand(
      cache.diagnostics().leased === 0,
      "removing the content must release its retained sibling",
    );
    root.render(createElement(Fragment, {}, text("recovered"), text("other")));
    await waitFor(
      () => pending.length === 5,
      "both replacement headings must obtain their own masks",
    );
    for (const entry of pending.slice(3)) entry.resolve(new Uint8Array(entry.size));
    await root.whenCommitted();
    await waitFor(
      () => !!bitmap("recovered") && !!bitmap("other"),
      "both replacement addresses must reach their labels",
    );
    liveAfterRecovery = cache.diagnostics().leased;
    demand(
      liveAfterRecovery === 2 && errors.length === 0 && deleted.length === 1,
      "both replacements must publish and evict the retired predecessor",
    );
  } finally {
    root.unmount();
  }
  demand(
    disposed === 1 &&
      cache.diagnostics().entries === 0 &&
      scene.nodes.size === 1 &&
      scene.listenerCount === 0,
    "cache, transport and scene must retire completely",
  );
  const lateFailures = await qualifyLatePreparationRejections();
  return {
    retriedOnce: true,
    plainLabelAfterRefusal: true,
    heldAfterFailure,
    liveAfterRecovery,
    evictions: deleted.length,
    lateFailures,
    cleanup: true,
    scope:
      "Actual bounded cache and React owner, synthetic native mask/write transport; no firmware raster claim",
  };
}

async function qualifyLatePreparationRejections() {
  const outcomes = [];
  for (const kind of ["font", "raster"]) {
    const scene = new RecordingSceneGraph(),
      errors: string[] = [];
    let reject!: (error: unknown) => void;
    let issued = 0;
    const pending = () =>
      new Promise<never>((_resolve, rejectPromise) => {
        issued++;
        reject = rejectPromise;
      });
    const failure = Error("later synchronous layout failure");
    const root = createNativeRoot(scene, {
      viewport: { width: 300, height: 100 },
      onError: (error) => errors.push(error.message),
      text: {
        prepare() {},
        ...(kind === "font"
          ? { nativeLabelFont: () => "font:SmallSystemFont", measureSystemLabels: pending }
          : {}),
        metrics(style) {
          if (style.fontSize === 30) throw failure;
          return { lineHeight: 20, width: (value: string) => value.length * 8 };
        },
      },
      textRaster: { acquire: pending, dispose() {} },
    });
    let original: unknown;
    try {
      const first = createElement(
        Text,
        {
          style: { fontSize: 20, width: 100, height: 20, letterSpacing: kind === "raster" ? 1 : 0 },
        },
        "first",
      );
      // Direct starts asynchronous work after successful field preparation.
      // Fail the following commit while the first reply is outstanding.
      root.render(first);
      await root.whenCommitted();
      if (issued !== 1) throw Error("Expected one pending " + kind + " request");
      try {
        root.render(createElement(Text, { key: "replacement", style: { fontSize: 30 } }, "second"));
        await root.whenCommitted();
      } catch (error) {
        original = error;
      }
      if (original !== failure) throw Error("Packed late preparation must fail synchronously");
      reject(Error("retired " + kind + " failed late"));
      // A turn boundary makes an unobserved rejection fail the independent Node consumer.
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (errors.length !== 1 || errors[0] !== failure.message || issued !== 1)
        throw Error("A late preparation replaced its original failure");
    } finally {
      try {
        root.unmount();
      } catch (error) {
        if (error !== original) throw error;
      }
    }
    if (scene.nodes.size !== 1 || scene.listenerCount !== 0)
      throw Error("Late preparation cleanup failed");
    outcomes.push({ kind, originalPreserved: true, lateRejectionObserved: true, cleanup: true });
  }
  return outcomes;
}
