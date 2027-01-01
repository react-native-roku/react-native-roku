import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DomNode, TmNodeRef, TmStringRef, TreeManipulationApi } from "@roku-sdk/interfaces";

// These tests run SdkSceneGraph on the real SDK 2.19.1 transaction manager and
// Solid tree bookkeeping. Only two things are stand-ins, both unavoidable off
// device: the `roku` runtime globals the SDK logger reads at import time (the
// same stub the SDK's own Jest setup installs), and the native tree API, for
// which the SDK's own in-memory reference adapter is used and recorded.
vi.hoisted(() => {
  const runtime = globalThis as unknown as Record<string, unknown>;
  runtime.__BASE_LOG_LEVEL__ = "ERROR";
  runtime.__CURRENT_LOG_LEVEL__ = "ERROR";
  runtime.__DEV__ = false;
  runtime.roku = {
    getRuntimeSingletonSync: () => ({
      getLoggerRef: () => "test-logger",
      logDevConsole() {},
      logServer() {},
      logConsole() {},
      logScribe() {},
    }),
    LogLevel: { TRACE: 0, DEBUG: 1, INFO: 2, WARN: 3, ERROR: 4, FATAL: 5 },
  };
});
import { registerTransactionApi, transactionManager } from "@roku-sdk/common/transaction";
import { registerInternStringApi } from "@roku-sdk/common/string-interner";
import { makeReferenceAdapter } from "@roku-sdk/interfaces/tm/v1/conformance";
import { makeSolidRenderer, tmTransaction } from "@roku-sdk/solid";
import { createElement as h, useState } from "react";
import { sceneTransform } from "../layout/transform";
import { createRawSceneRoot as createSceneRoot } from "../direct/rawRoot";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { Text } from "../react-native/primitives";
import { TextRasterCache } from "../graphics/TextRasterCache";
import type { TextRasterLease } from "../graphics/textRaster.types";
import { SdkTextRasterTransport } from "./SdkTextRasterTransport";
import { acquireForCommit, decodedTextKey } from "../graphics/acquireRaster";
import { SdkSceneGraph } from "./SdkSceneGraph";

const adapter = makeReferenceAdapter();
const name = (ref: TmStringRef) => adapter.probe.resolveString(ref);
/** Native calls in order, plus the latest value written to each native field. */
const native = {
  calls: [] as string[],
  fields: new WeakMap<TmNodeRef, Record<string, unknown>>(),
  removed: [] as TmNodeRef[],
  /** Transaction boundaries and field writes in order, for ordering tests. */
  order: [] as string[],
};
const recordField = (node: TmNodeRef, field: TmStringRef, value: unknown) => {
  const fields = native.fields.get(node) ?? {};
  fields[name(field)] = value;
  native.order.push(`${name(field)}=${String(value)}`);
  native.fields.set(node, fields);
};
const tree: TreeManipulationApi = {
  ...adapter.tm,
  removeNode(anchor, parent, child) {
    native.removed.push(child);
    adapter.tm.removeNode(anchor, parent, child);
  },
  setNodePropNull: (_anchor, node, field) => recordField(node, field, null),
  setNodePropBool: (_anchor, node, field, value) => recordField(node, field, value),
  setNodePropInt: (_anchor, node, field, value) => recordField(node, field, value),
  setNodePropFloat: (_anchor, node, field, value) => recordField(node, field, value),
  setNodePropString: (_anchor, node, field, value) => recordField(node, field, value),
  setNodePropNodeRef: (_anchor, node, field, value) => recordField(node, field, value),
  setNodePropObject: (_anchor, node, field, value) => recordField(node, field, value),
  setNodePropArray: (_anchor, node, field, value) => recordField(node, field, value),
  registerFieldChangeHandler(anchor, node, field) {
    native.calls.push(`observe ${name(field)}`);
    adapter.tm.registerFieldChangeHandler(anchor, node, field);
  },
  unregisterFieldHandler(anchor, node, field) {
    native.calls.push(`unobserve ${name(field)}`);
    adapter.tm.unregisterFieldHandler(anchor, node, field);
  },
};
registerInternStringApi(adapter.intern);
roku.InternStringApi = adapter.intern;
roku.TreeManipulationApi = tree;
roku.StructuredDataApi = adapter.structuredData;
registerTransactionApi({
  start: () => (native.calls.push("start"), native.order.push("start")),
  end: () => (native.calls.push("end"), native.order.push("end")),
});
const { tmFieldChangeHandlerApi } = makeSolidRenderer(
  tree,
  adapter.structuredData,
  adapter.structuredData,
);
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const fieldsOf = (node: DomNode) => native.fields.get(node.r) ?? {};
const transactions = () => native.calls.filter((call) => call === "start" || call === "end");
const createScene = () => {
  transactionManager.startTransaction();
  return new SdkSceneGraph(tmTransaction.createElement("group"));
};

beforeEach(async () => {
  await settle();
  native.calls.length = 0;
  native.removed.length = 0;
});

describe("SdkSceneGraph on the SDK tree and transaction manager", () => {
  it("attaches the rotation keyframes before starting and stops the detached spinner", () => {
    const scene = createScene();
    const target = scene.create("group");
    scene.set(target, "id", "spinner");
    scene.insert(scene.root, target);
    const nativeTarget = scene.native(target);
    const written = vi.spyOn(tmTransaction, "setProperty");
    const inserted = vi.spyOn(tmTransaction, "insertNode");
    try {
      const stop = scene.startSpinner(target, "spinner", 0.9, [18, 18]);
      const animation = nativeTarget.c![0]!;
      const interpolation = animation.c![0]!;
      expect(written).toHaveBeenCalledWith(interpolation, "fieldToInterp", "spinner.rotation");
      expect(written).toHaveBeenCalledWith(interpolation, "keyValue", [0, -2 * Math.PI]);
      expect(written).toHaveBeenCalledWith(animation, "duration", 0.9);
      expect(written).toHaveBeenCalledWith(nativeTarget, "scaleRotateCenter", [18, 18]);
      expect(written).toHaveBeenLastCalledWith(animation, "control", "start");
      expect(inserted.mock.invocationCallOrder.at(-1)).toBeLessThan(
        written.mock.invocationCallOrder.at(-1)!,
      );
      stop();
      expect(written).toHaveBeenCalledWith(animation, "control", "stop");
      expect(written).toHaveBeenLastCalledWith(nativeTarget, "rotation", 0);
      expect(nativeTarget.c).toHaveLength(0);
    } finally {
      inserted.mockRestore();
      written.mockRestore();
    }
  });

  it("keeps the focus box and installs each image directly on a regular Poster", async () => {
    const ordinary = createScene();
    expect(ordinary.createBitmapLabel).toBeUndefined();
    const control = tmTransaction.createElement("RNRAppControl");
    const port = new SdkSceneGraph(
      tmTransaction.createElement("group"),
      control,
      undefined,
      undefined,
      true,
    );
    const first = port.createBitmapLabel!();
    const second = port.createBitmapLabel!();
    const owner = port.native(first);
    const fallback = owner.c![0];
    port.insert(port.root, first);
    port.insert(port.root, second);
    port.set(first, "id", "title");
    port.set(first, "translation", [17, 20]);
    port.set(first, "text", "Preface");
    port.set(first, "width", 40);
    port.set(first, "rnrBitmap", {});
    expect(owner.c).toEqual([fallback]);
    expect(fallback.t).toBe("label");
    expect(fieldsOf(owner)).toMatchObject({ id: "title", translation: [17, 20] });
    expect(fieldsOf(fallback)).toMatchObject({ text: "Preface", width: 40 });
    expect(first.type).toBe("label");
    expect(owner.t).toBe("group");

    await settle();
    native.calls.length = 0;
    const image = { uri: "tmp:/preface.png", width: 48, height: 19, x: -1, y: -2 };
    port.batch(() => {
      port.set(first, "rnrBitmap", image);
      const poster = owner.c![1];
      expect(poster.t).toBe("poster");
      expect(fieldsOf(poster)).toEqual({
        loadSync: true,
        loadDisplayMode: "scaleToFill",
        visible: false,
        uri: image.uri,
        width: image.width,
        height: image.height,
        translation: [image.x, image.y],
      });
      const other = port.native(second);
      port.set(second, "rnrBitmap", { ...image, uri: "tmp:/contents.png" });
      expect(fieldsOf(other.c![1])).toEqual({
        loadSync: true,
        loadDisplayMode: "scaleToFill",
        visible: false,
        uri: "tmp:/contents.png",
        width: image.width,
        height: image.height,
        translation: [image.x, image.y],
      });
      expect(fieldsOf(control).bitmapLabelPresentation).toBeUndefined();
    });
    await settle();
    expect(transactions()).toEqual(["start", "end"]);
    const poster = owner.c![1];
    native.order.length = 0;
    port.set(first, "rnrBitmap", { ...image });
    await settle();
    expect(native.order).toEqual([]);
    port.set(first, "rnrBitmap", { ...image, width: 52 });
    await settle();
    expect(native.order).toEqual(["start", "width=52", "end"]);
    expect(owner.c![1]).toBe(poster);
    expect(fieldsOf(poster).width).toBe(52);
    port.set(first, "rnrBitmap", {});
    expect(owner.c).toEqual([fallback]);
    port.set(first, "rnrBitmap", { ...image, uri: "tmp:/revised.png" });
    expect(owner.c![1]).not.toBe(poster);
    expect(fieldsOf(owner.c![1]).uri).toBe("tmp:/revised.png");
    port.remove(port.root, first);
    await settle();
    expect(native.removed).toContain(owner.r);
    expect(() => port.set(first, "rnrBitmap", image)).toThrow(/retired/);
  });

  it("skips the default shader flag and placeholder only on initial Poster assignment", async () => {
    const port = createScene(),
      poster = port.create("poster");
    port.setInitial(poster, "shaderCompatible", false);
    expect(fieldsOf(port.native(poster)).shaderCompatible).toBeUndefined();
    port.setInitial(poster, "shaderCompatible", true);
    expect(fieldsOf(port.native(poster)).shaderCompatible).toBe(true);
    port.set(poster, "shaderCompatible", false);
    expect(fieldsOf(port.native(poster)).shaderCompatible).toBe(false);
    port.setInitial(poster, "loadingBitmapUri", "");
    expect(fieldsOf(port.native(poster)).loadingBitmapUri).toBeUndefined();
    port.set(poster, "loadingBitmapUri", "pkg:/placeholder.png");
    port.set(poster, "loadingBitmapUri", "");
    expect(fieldsOf(port.native(poster)).loadingBitmapUri).toBe("");
    await settle();
  });

  it("batches current mask measurements and cancels pending observations", async () => {
    const port = createScene(),
      mask = port.create("maskGroup");
    const width = vi.fn(),
      height = vi.fn();
    const off = port.subscribe(mask, "maskBitmapWidth", width);
    const offHeight = port.subscribe(mask, "maskBitmapHeight", height);
    const emit = (name: string, value: string) =>
      tmFieldChangeHandlerApi.onNodeStringFieldChange(
        {},
        port.native(mask).r,
        adapter.intern.internString(name),
        value,
      );
    emit("maskBitmapWidth", "0");
    emit("maskBitmapWidth", "32");
    emit("maskBitmapHeight", "16");
    expect(width).not.toHaveBeenCalled();
    await settle();
    expect(width).toHaveBeenCalledExactlyOnceWith("32");
    expect(height).toHaveBeenCalledExactlyOnceWith("16");
    emit("maskBitmapWidth", "44");
    off();
    offHeight();
    await settle();
    expect(width).toHaveBeenCalledTimes(1);
  });

  function decodedFixture() {
    transactionManager.startTransaction();
    const control = tmTransaction.createElement("RNRAppControl");
    const port = new SdkSceneGraph(
      tmTransaction.createElement("group"),
      control,
      undefined,
      undefined,
      true,
    );
    const ref = port.createBitmapLabel!();
    const owner = port.native(ref);
    port.insert(port.root, ref);
    const report = (poster: DomNode, status: string) =>
      tmFieldChangeHandlerApi.onNodeStringFieldChange(
        control.r,
        poster.r,
        adapter.intern.internString("loadStatus"),
        status,
      );
    const show = (uri: string, key: { bytes: number }, target = ref) => {
      port.set(
        target,
        "rnrBitmap",
        Object.defineProperty({ uri, width: 48, height: 19, x: 0, y: 0 }, decodedTextKey, {
          value: key,
        }),
      );
    };
    return { port, ref, owner, show, report };
  }

  it("joins a title to a mask reveal and cancels a superseded decode", async () => {
    const { port, owner, ref, report, show } = decodedFixture();
    const mask = port.create("maskGroup");
    const off = port.subscribe(mask, "maskBitmapWidth", () => {
      port.batch(() => port.set(mask, "visible", true));
    });
    const measure = () =>
      tmFieldChangeHandlerApi.onNodeStringFieldChange(
        {},
        port.native(mask).r,
        adapter.intern.internString("maskBitmapWidth"),
        "48",
      );
    const listener = vi.fn();
    const stop = port.subscribe(ref, "loadStatus", listener);
    show("tmp:/one", { bytes: 1024 });
    const first = owner.c![1];
    await settle();
    native.calls.length = 0;
    measure();
    report(first, "ready");
    expect(fieldsOf(first).visible).toBe(false);
    await settle();
    expect(fieldsOf(first).visible).toBe(true);
    expect(listener).toHaveBeenCalledExactlyOnceWith("ready");
    expect(transactions()).toEqual(["start", "end"]);
    listener.mockClear();
    show("tmp:/two", { bytes: 1024 });
    measure();
    report(owner.c!.at(-1)!, "ready");
    show("tmp:/three", { bytes: 1024 });
    await settle();
    expect(listener).not.toHaveBeenCalled();
    expect(fieldsOf(owner.c![0]).visible).toBe(true);
    off();
    stop();
    port.remove(port.root, ref);
    await settle();
  });

  it("groups concurrent title decodes even without a subsequent commit and keeps a failed label visible", async () => {
    const { port, owner, ref, report, show } = decodedFixture();
    const other = port.createBitmapLabel!();
    port.insert(port.root, other);
    show("tmp:/one", { bytes: 1024 });
    show("tmp:/two", { bytes: 1024 }, other);
    const first = owner.c![1],
      second = port.native(other).c![1];
    await settle();
    native.calls.length = 0;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      report(first, "ready");
      report(second, "ready");
      expect(transactions()).toEqual([]);
      vi.advanceTimersByTime(4);
      await Promise.resolve();
      expect(transactions()).toEqual(["start", "end"]);
      expect(fieldsOf(first).visible).toBe(true);
      expect(fieldsOf(second).visible).toBe(true);
      show("tmp:/three", { bytes: 1024 });
      show("tmp:/four", { bytes: 1024 }, other);
      const third = owner.c!.at(-1)!;
      report(third, "ready");
      report(third, "failed");
      expect(vi.getTimerCount()).toBe(0);
      expect(fieldsOf(third).visible).toBe(false);
      expect(fieldsOf(owner.c![0]).visible).toBe(true);
      port.remove(port.root, other);
      show("tmp:/single", { bytes: 1024 });
      const single = owner.c!.at(-1)!;
      report(single, "ready");
      expect(fieldsOf(single).visible).toBe(true);
    } finally {
      vi.useRealTimers();
      port.remove(port.root, ref);
      await settle();
    }
  });

  it("reuses only a decoded title with the same cache identity and suppresses retired readiness", async () => {
    const { port, owner, ref, show, report } = decodedFixture();
    const key = { bytes: 4096 };
    const listener = vi.fn();
    const off = port.subscribe(ref, "loadStatus", listener);
    show("tmp:/a", key);
    const a = owner.c![1];
    report(a, "ready");
    show("tmp:/b", { bytes: 4096 });
    expect(fieldsOf(a).visible).toBe(false);
    const b = owner.c![2];
    report(b, "ready");
    listener.mockClear();
    const start = native.order.length;
    show("tmp:/a", key);
    expect(
      native.order.slice(start).filter((write) => /^(width|height|translation|uri)=/.test(write)),
    ).toEqual([]);
    expect(fieldsOf(a).visible).toBe(true);
    expect(fieldsOf(b).visible).toBe(false);
    expect(owner.c).toHaveLength(3);
    await settle();
    expect(listener).toHaveBeenCalledExactlyOnceWith("ready");
    port.releaseDecodedText();
    expect(owner.c).toHaveLength(2);
    expect(owner.c![1]).toBe(a);
    port.set(ref, "rnrBitmap", null);
    show("tmp:/a", { bytes: 4096 });
    expect(owner.c![2]).not.toBe(a);
    show("tmp:/a2", { bytes: 4096 });
    show("tmp:/a", key);
    expect(fieldsOf(a).visible).toBe(true);
    port.remove(port.root, ref);
    off();
    await settle();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(() => port.releaseDecodedText()).not.toThrow();
  });

  it("bounds idle titles by count and bytes and discards a lost decode", async () => {
    const { port, owner, ref, show, report } = decodedFixture();
    for (let i = 0; i < 12; i++) {
      show("tmp:/" + i, { bytes: 4096 });
      report(owner.c!.at(-1)!, "ready");
    }
    expect(owner.c).toHaveLength(10);
    port.releaseDecodedText();
    for (let i = 0; i < 3; i++) {
      show("tmp:/big" + i, { bytes: 600 * 1024 });
      report(owner.c!.at(-1)!, "ready");
    }
    expect(owner.c).toHaveLength(3);
    report(owner.c![1], "failed");
    expect(owner.c).toHaveLength(2);
    show("tmp:/oversize", { bytes: 1024 * 1024 + 1 });
    report(owner.c!.at(-1)!, "ready");
    port.releaseDecodedText();
    port.set(ref, "rnrBitmap", null);
    expect(owner.c).toHaveLength(1);
    port.remove(port.root, ref);
    await settle();
  });

  it("shows a ready text Poster and ignores status from a retired source", async () => {
    transactionManager.startTransaction();
    const control = tmTransaction.createElement("RNRAppControl");
    const port = new SdkSceneGraph(
      tmTransaction.createElement("group"),
      control,
      undefined,
      undefined,
      true,
    );
    const ref = port.createBitmapLabel!();
    const owner = port.native(ref);
    const fallback = owner.c![0];
    port.insert(port.root, ref);
    const listener = vi.fn();
    const unsubscribe = port.subscribe(ref, "loadStatus", listener);
    const field = adapter.intern.internString("loadStatus");
    const report = (node: DomNode, status: string) =>
      tmFieldChangeHandlerApi.onNodeStringFieldChange(control.r, node.r, field, status);
    const image = { uri: "tmp:/first.png", width: 48, height: 19, x: 0, y: 0 };
    port.set(ref, "rnrBitmap", image);
    const first = owner.c![1];
    expect(fieldsOf(first).visible).toBe(false);
    report(first, "ready");
    expect(fieldsOf(first).visible).toBe(true);
    expect(fieldsOf(fallback).visible).toBe(false);
    expect(listener).toHaveBeenCalledExactlyOnceWith("ready");
    await settle();
    const writes = native.order.length;
    report(first, "ready");
    await settle();
    expect(native.order).toHaveLength(writes);
    expect(listener).toHaveBeenCalledTimes(2);
    listener.mockClear();
    transactionManager.startTransaction();

    port.set(ref, "rnrBitmap", { ...image, uri: "tmp:/second.png" });
    const second = owner.c![1];
    report(first, "ready");
    expect(fieldsOf(second).visible).toBe(false);
    expect(fieldsOf(fallback).visible).toBe(true);
    expect(listener).not.toHaveBeenCalled();
    report(second, "failed");
    expect(listener).toHaveBeenLastCalledWith("failed");
    unsubscribe();
    report(second, "ready");
    expect(listener).toHaveBeenCalledTimes(1);
    port.remove(port.root, ref);
    await settle();
  });

  it("submits the first restored title at the end of the existing tree transaction", async () => {
    const port = createScene();
    const control = tmTransaction.createElement("RNRTextRasterTask");
    const transport = new SdkTextRasterTransport(
      control,
      { RokuDefault: "pkg:/test.ttf" },
      "restore",
    );
    const cache = new TextRasterCache(transport, undefined, undefined, true);
    const slots = Reflect.get(
      cache.resumeQueued!,
      Symbol.for("react-native-roku.pendingBitmapSlots"),
    );
    let visible = false;
    const title = (text: string) => {
      const priority = () => (visible ? ("visible" as const) : ("covered" as const));
      slots.set(priority, { kind: "text" });
      return Promise.resolve(
        cache[acquireForCommit]({
          priority,
          width: 24,
          height: 12,
          style: { fontSize: 10 },
          layout: { text, lines: [text], width: 24, height: 12 },
          metrics: { lineHeight: 10, width: () => 10 },
        }),
      );
    };
    const reply = (id: number) =>
      tmFieldChangeHandlerApi.onNodeStringFieldChange(
        {},
        control.r,
        adapter.intern.internString("reply"),
        JSON.stringify({ id, version: 3, uri: "tmp:/react-native-roku-text-" + id + ".png" }),
      );
    const first = title("a"),
      second = title("b");
    const done = Promise.allSettled([first, second]);
    try {
      await settle();
      expect(fieldsOf(control).request).toBeUndefined();
      const from = native.order.length;
      visible = true;
      port.batch(() => {
        port.set(port.root, "opacity", 1);
        cache.resumeQueued!();
        expect(fieldsOf(control).request).toBeUndefined();
        port.set(port.root, "visible", true);
        cache.resumeQueued!();
      });
      await settle();
      expect(native.order.slice(from)).toEqual([
        "start",
        "opacity=1",
        "visible=true",
        expect.stringContaining('request={"type":"draw"'),
        "end",
      ]);
      reply(1);
      await settle();
      expect(JSON.parse(String(fieldsOf(control).request)).id).toBe(2);
      reply(2);
      (await first).release();
      (await second).release();
    } finally {
      cache.dispose();
      await done;
    }
  });

  it("assigns a cached title and its fallback in one SDK transaction on return", async () => {
    transactionManager.startTransaction();
    const control = tmTransaction.createElement("RNRAppControl");
    const port = new SdkSceneGraph(
      tmTransaction.createElement("group"),
      control,
      undefined,
      undefined,
      true,
    );
    const draw = vi.fn(async (_runs: unknown, name: string) => "tmp:/" + name);
    const textRaster = new TextRasterCache(
      { draw, mask: vi.fn(), write: vi.fn(), delete: vi.fn(), dispose() {} },
      undefined,
      undefined,
      true,
    );
    const root = createNativeRoot(port, {
      textRaster,
      viewport: { width: 300, height: 200 },
      text: {
        prepare() {},
        metrics: () => ({ lineHeight: 20, width: (value) => value.length * 10 }),
      },
    });
    const title = (text: string) =>
      h(Text, { style: { fontSize: 20, letterSpacing: 1, width: 100, height: 20 } }, text);
    try {
      for (const text of ["First", "Next"]) {
        root.render(title(text));
        await settle();
      }
      native.calls.length = 0;
      const from = native.order.length;
      root.render(title("First"));
      await settle();
      expect(native.order.slice(from)).toContain("uri=tmp:/text-1.png");
      expect(transactions()).toEqual(["start", "end"]);
      expect(draw).toHaveBeenCalledTimes(2);
    } finally {
      root.unmount();
    }
  });

  it("presents tracked text through the selected renderer's native image path", async () => {
    transactionManager.startTransaction();
    const control = tmTransaction.createElement("RNRAppControl");
    const port = new SdkSceneGraph(
      tmTransaction.createElement("group"),
      control,
      undefined,
      undefined,
      true,
    );
    const pending: Array<(lease: TextRasterLease) => void> = [];
    const textRaster = {
      acquire: () => new Promise<TextRasterLease>((resolve) => pending.push(resolve)),
      dispose: vi.fn(),
    };
    const root = createNativeRoot(port, {
      textRaster,
      viewport: { width: 300, height: 200 },
      text: {
        prepare() {},
        metrics: () => ({ lineHeight: 20, width: (value) => value.length * 10 }),
      },
    });
    const release = vi.fn();
    try {
      root.render(
        h(
          Text,
          {
            nativeID: "tracked",
            style: { fontSize: 20, letterSpacing: 1, width: 100, height: 20 },
          },
          "Text",
        ),
      );
      await vi.waitFor(() => expect(pending).toHaveLength(1));

      const visible = port.native(port.root).c![0];
      expect(visible.t).toBe("group");
      expect(fieldsOf(visible.c![0])).toMatchObject({ text: "Text" });
      expect(visible.c).toHaveLength(1);

      pending[0]({
        image: { uri: "tmp:/tracked.png", width: 120, height: 26, inset: 3 },
        release,
      });
      await root.whenCommitted();
      await vi.waitFor(() => {
        const owner = port.native(port.root).c![0];

        expect(owner.c?.map((node) => node.t)).toEqual(["label", "poster"]);
        expect(fieldsOf(owner.c![1])).toEqual({
          loadSync: true,
          loadDisplayMode: "scaleToFill",
          visible: false,
          uri: "tmp:/tracked.png",
          width: 120,
          height: 26,
          translation: [-3, -3],
        });
      });
      expect(release).not.toHaveBeenCalled();
    } finally {
      root.unmount();
    }
    expect(release).toHaveBeenCalledTimes(1);
    expect(textRaster.dispose).toHaveBeenCalledTimes(1);
  });

  it("leaves out a new node's first fields that repeat SceneGraph's defaults", () => {
    const scene = createScene();
    const label = scene.create("label");
    scene.insert(scene.root, label);
    const first = {
      visible: true,
      opacity: 1,
      rotation: 0,
      scale: [1, 1],
      horizAlign: "left",
      vertAlign: "top",
      translation: [0, 0],
    };
    for (const [field, value] of Object.entries(first)) scene.setInitial(label, field, value);
    expect(fieldsOf(scene.native(label))).toEqual({});
    const component = scene.create("RNRAnimatedImage");
    scene.setInitial(component, "visible", true);
    expect(fieldsOf(scene.native(component)).visible).toBe(true);
    const other = {
      visible: false,
      opacity: 0,
      rotation: 1,
      scale: [1, 1.5],
      horizAlign: "right",
      vertAlign: "center",
      translation: [0, 8],
    };
    for (const [field, value] of Object.entries(other)) scene.setInitial(label, field, value);
    scene.setInitial(label, "lineSpacing", 0);
    expect(fieldsOf(scene.native(label))).toEqual({ ...other, lineSpacing: 0 });
    for (const [field, value] of Object.entries(first)) scene.set(label, field, value);
    expect(fieldsOf(scene.native(label))).toEqual({ ...first, lineSpacing: 0 });
  });

  it("restores visible opacity when a translucent or hidden style is removed", () => {
    const scene = createScene();
    const node = scene.create("group");
    scene.set(node, "opacity", 0);
    expect(fieldsOf(scene.native(node)).opacity).toBe(0);
    scene.set(node, "opacity", null);
    expect(fieldsOf(scene.native(node)).opacity).toBe(1);
  });

  it("sets and reports counterclockwise SceneGraph rotation fields", () => {
    const scene = createScene();
    const node = scene.create("group");
    const frame = { x: 96, y: 88, width: 1728, height: 1080 };
    const fields = sceneTransform([{ rotate: "-90deg" }], frame, [1296, 270]);
    for (const [field, value] of Object.entries(fields)) scene.set(node, field, value);
    expect(fieldsOf(scene.native(node)).rotation).toBeCloseTo(Math.PI / 2);
    const report = vi.fn();
    const unsubscribe = scene.subscribe(node, "rotation", report);
    tmFieldChangeHandlerApi.onNodeFloatFieldChange(
      {},
      scene.native(node).r,
      adapter.intern.internString("rotation"),
      Math.PI / 3,
    );
    expect(report).toHaveBeenLastCalledWith(Math.PI / 3);
    unsubscribe();
  });

  it("restores SceneGraph's defaults when a transform or clip is removed", () => {
    const scene = createScene();
    const node = scene.create("group");
    scene.set(node, "scale", [1.05, 1.05]);
    scene.set(node, "rotation", 0.5);
    scene.set(node, "scaleRotateCenter", [140, 80]);
    scene.set(node, "clippingRect", [0, 0, 100, 50]);
    const written = vi.spyOn(tmTransaction, "setProperty");
    try {
      for (const field of ["scale", "rotation", "scaleRotateCenter", "clippingRect"])
        scene.set(node, field, null);
      expect(
        Object.fromEntries(written.mock.calls.map(([, field, value]) => [field, value])),
      ).toEqual({
        scale: [1, 1],
        rotation: 0,
        scaleRotateCenter: [0, 0],
        clippingRect: [0, 0, 0, 0],
      });
    } finally {
      written.mockRestore();
    }
  });

  it("clears string and mask fields to typed defaults, never to null", () => {
    const scene = createScene();
    const node = scene.create("poster");
    scene.set(node, "uri", "pkg:/a.png");
    scene.set(node, "loadDisplayMode", "scaleToFill");
    scene.set(node, "maskUri", "pkg:/m.png");
    scene.set(node, "maskSize", [4, 4]);
    scene.set(node, "maskOffset", [1, 1]);
    const written = vi.spyOn(tmTransaction, "setProperty");
    try {
      for (const field of ["uri", "loadDisplayMode", "maskUri", "maskSize", "maskOffset"])
        scene.set(node, field, null);
      expect(
        Object.fromEntries(written.mock.calls.map(([, field, value]) => [field, value])),
      ).toEqual({
        uri: "",
        loadDisplayMode: "noScale",
        maskUri: "",
        maskSize: [0, 0],
        maskOffset: [0, 0],
      });
    } finally {
      written.mockRestore();
    }
  });

  it("preserves a moved subtree when its old parent is removed", async () => {
    const scene = createScene();
    const first = scene.create("group"),
      second = scene.create("group"),
      label = scene.create("label");
    const nativeFirst = scene.native(first);
    scene.batch(() => {
      scene.insert(scene.root, first);
      scene.insert(scene.root, second);
      scene.insert(first, label);
      scene.insert(second, label);
      scene.remove(scene.root, first);
    });
    expect(scene.native(second).c).toEqual([scene.native(label)]);
    expect(() => scene.native(first)).toThrow(/retired/);
    await settle();
    // Only the removed parent leaves the native tree; the moved label stays.
    expect(native.removed).toEqual([nativeFirst.r]);
    scene.batch(() => scene.remove(scene.root, second));
    expect(() => scene.native(label)).toThrow(/retired/);
  });

  it("translates live node references and rejects removed ones in nested fields", () => {
    const scene = createScene();
    const label = scene.create("label"),
      font = scene.create("font");
    scene.insert(scene.root, font);
    scene.set(label, "font", font);
    expect(fieldsOf(scene.native(label)).font).toBe(scene.native(font).r);
    scene.remove(scene.root, font);
    expect(() => scene.set(label, "content", { nested: [font] })).toThrow(/retired/);
  });

  it("delivers native field changes and stops after unsubscribing", async () => {
    const scene = createScene();
    const poster = scene.create("poster"),
      listener = vi.fn();
    const unsubscribe = scene.subscribe(poster, "loadStatus", listener);
    const field = adapter.intern.internString("loadStatus");
    const emit = (value: string) =>
      tmFieldChangeHandlerApi.onNodeStringFieldChange({}, scene.native(poster).r, field, value);
    emit("loading");
    expect(listener).toHaveBeenCalledWith("loading");
    await settle();
    native.calls.length = 0;
    // Unsubscribing usually happens outside a render batch; it still needs a
    // transaction so the native side applies it.
    unsubscribe();
    expect(native.calls).toEqual(["start", "unobserve loadStatus"]);
    await settle();
    expect(native.calls.at(-1)).toBe("end");
    emit("ready");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("converts SDK video observations to seconds and sends seeks in seconds", async () => {
    const scene = createScene();
    const video = scene.create("video"),
      position = vi.fn(),
      duration = vi.fn(),
      positionInfo = vi.fn();
    const unsubscribe = scene.subscribe(video, "position", position);
    scene.subscribe(video, "duration", duration);
    scene.subscribe(video, "positionInfo", positionInfo);
    const ref = scene.native(video).r;
    const field = (value: string) => adapter.intern.internString(value);
    tmFieldChangeHandlerApi.onNodeIntFieldChange({}, ref, field("position"), 12520);
    tmFieldChangeHandlerApi.onNodeIntFieldChange({}, ref, field("duration"), 30000);
    const sample = (value: Record<string, number>) => {
      // The reference adapter keeps structured values as plain objects.
      const object = adapter.structuredData.createObject() as object;
      for (const [key, item] of Object.entries(value))
        adapter.structuredData.insertInt(object, field(key), item);
      tmFieldChangeHandlerApi.onNodeObjectFieldChange({}, ref, field("positionInfo"), object);
    };
    sample({ epoch: 0, video: 14000, clip_id: 5 });
    // UTC frame samples keep their own clock.
    sample({ epoch: 1, video: 1795210000123 });
    expect(position).toHaveBeenCalledWith(12.52);
    expect(duration).toHaveBeenCalledWith(30);
    expect(positionInfo.mock.calls[0][0]).toEqual({ epoch: 0, video: 14, clip_id: 5 });
    expect(positionInfo.mock.calls[1][0]).toEqual({ epoch: 1, video: 1795210000123 });
    scene.set(video, "seek", 14);
    expect(fieldsOf(scene.native(video)).seek).toBe(14);
    await settle();
    native.calls.length = 0;
    unsubscribe();
    expect(native.calls).toContain("unobserve position");
    tmFieldChangeHandlerApi.onNodeIntFieldChange({}, ref, field("position"), 15000);
    expect(position).toHaveBeenCalledTimes(1);
  });

  it("converts SDK audio observations to seconds without scaling seek commands", () => {
    const scene = createScene();
    const audio = scene.create("audio");
    const position = vi.fn(),
      duration = vi.fn(),
      state = vi.fn();
    scene.subscribe(audio, "position", position);
    scene.subscribe(audio, "duration", duration);
    scene.subscribe(audio, "state", state);
    const ref = scene.native(audio).r;
    const field = (value: string) => adapter.intern.internString(value);
    tmFieldChangeHandlerApi.onNodeIntFieldChange({}, ref, field("position"), 2414);
    tmFieldChangeHandlerApi.onNodeIntFieldChange({}, ref, field("duration"), 16000);
    tmFieldChangeHandlerApi.onNodeStringFieldChange({}, ref, field("state"), "playing");
    expect(position).toHaveBeenCalledExactlyOnceWith(2.414);
    expect(duration).toHaveBeenCalledExactlyOnceWith(16);
    expect(state).toHaveBeenCalledExactlyOnceWith("playing");
    scene.set(audio, "seek", 2);
    expect(fieldsOf(scene.native(audio)).seek).toBe(2);
  });

  it("maps only Audio to its native control component and keeps seconds and mute requests", async () => {
    transactionManager.startTransaction();
    const scene = new SdkSceneGraph(tmTransaction.createElement("group"), undefined, "RNRAudio");
    await settle();
    native.calls.length = 0;
    const audio = scene.create("audio");
    const video = scene.create("video");
    const position = vi.fn(),
      state = vi.fn();
    scene.subscribe(audio, "position", position);
    scene.subscribe(audio, "state", state);
    scene.set(audio, "mute", true);
    scene.set(audio, "control", "pause");
    scene.setPausedAudioSeek(audio, 9.125);
    scene.set(audio, "seek", 5);
    scene.set(video, "control", "pause");
    const node = scene.native(audio);
    expect(node.t).toBe("RNRAudio");
    expect(audio.type).toBe("audio");
    expect(fieldsOf(node)).toEqual({
      rnrRequestedMute: true,
      rnrAudioControl: "pause",
      rnrPausedSeek: 9.125,
      rnrPlayingSeek: 5,
    });
    // The component republishes the decoder state; the SDK field is not observed.
    expect(native.calls).toContain("observe rnrAudioState");
    expect(native.calls).not.toContain("observe state");
    const field = (value: string) => adapter.intern.internString(value);
    tmFieldChangeHandlerApi.onNodeStringFieldChange({}, node.r, field("rnrAudioState"), "paused");
    expect(state).toHaveBeenCalledExactlyOnceWith("paused");
    tmFieldChangeHandlerApi.onNodeIntFieldChange({}, node.r, field("position"), 9125);
    expect(position).toHaveBeenCalledExactlyOnceWith(9.125);
    expect(fieldsOf(scene.native(video)).control).toBe("pause");
    expect(() => scene.setPausedAudioSeek(video, 1)).toThrow("C31_AUDIO_SEEK");
  });

  it("seeks a paused Audio node through the SDK field when no component is registered", () => {
    const scene = createScene();
    const audio = scene.create("audio");
    scene.setPausedAudioSeek(audio, 3);
    expect(scene.native(audio).t).toBe("audio");
    expect(fieldsOf(scene.native(audio)).seek).toBe(3);
  });

  it("commits a batch whose callback throws, keeping the changes made before the error", async () => {
    const scene = createScene();
    await settle();
    native.calls.length = 0;
    const node = scene.create("group");
    expect(() =>
      scene.batch(() => {
        scene.set(node, "visible", false);
        scene.set(node, "translation", [1, 2]);
        throw Error("render failure");
      }),
    ).toThrow("render failure");
    expect(transactionManager.inTransaction()).toBe(true);
    await settle();
    expect(transactionManager.inTransaction()).toBeFalsy();
    expect(transactions()).toEqual(["start", "end"]);
    // The SDK has no rollback: work done before the error still reached the tree.
    scene.batch(() => scene.set(node, "visible", true));
    await settle();
    expect(transactions()).toEqual(["start", "end", "start", "end"]);
  });

  it("joins nested batches and plain operations into one transaction per turn", async () => {
    const scene = createScene();
    await settle();
    native.calls.length = 0;
    const node = scene.create("group");
    const joins = vi.spyOn(transactionManager, "startTransaction");
    try {
      scene.batch(() => {
        scene.insert(scene.root, node);
        scene.batch(() => scene.set(node, "visible", false));
      });
      expect(joins).toHaveBeenCalledTimes(1);
      scene.set(node, "opacity", 0.5);
      expect(joins).toHaveBeenCalledTimes(2);
    } finally {
      joins.mockRestore();
    }
    await settle();
    expect(transactions()).toEqual(["start", "end"]);
  });

  it("renders a deferred observation's updates only after the handlers' transaction committed", async () => {
    // Timers are frozen: the render must not depend on one, and the SDK's queued
    // commit and the root's queued render must run in the order they were queued.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const scene = createScene();
      await Promise.resolve();
      const root = createSceneRoot(scene);
      let select: (value: number) => void = () => undefined;
      function Screen() {
        const [selected, setSelected] = useState(0);
        select = setSelected;
        return h("group", { fields: { opacity: selected ? 0.75 : 0.5 } });
      }
      root.render(h(Screen));
      await Promise.resolve();
      const handled = scene.create("group");
      scene.batch(() => scene.insert(scene.root, handled));
      await Promise.resolve();
      native.order.length = 0;
      // The handler writes a native field (a scroll) and sets state.
      root.runDeferred(() => {
        scene.batch(() => scene.set(handled, "opacity", 0.25));
        select(1);
      });
      // Nothing rendered yet and the handlers' transaction is still open.
      expect(native.order).toEqual(["start", "opacity=0.25"]);
      expect(transactionManager.inTransaction()).toBe(true);
      await Promise.resolve();
      await Promise.resolve();
      // The handlers' transaction ended first; the render is a transaction of its own.
      expect(native.order).toEqual([
        "start",
        "opacity=0.25",
        "end",
        "start",
        "opacity=0.75",
        "end",
      ]);
      root.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders an observation's updates after the transactions of every handler in the same drain", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const scene = createScene();
      await Promise.resolve();
      const root = createSceneRoot(scene);
      let select: (value: number) => void = () => undefined;
      function Screen() {
        const [selected, setSelected] = useState(0);
        select = setSelected;
        return h("group", { fields: { opacity: selected ? 0.75 : 0.5 } });
      }
      root.render(h(Screen));
      await Promise.resolve();
      const first = scene.create("group");
      scene.batch(() => scene.insert(scene.root, first));
      await Promise.resolve();
      native.order.length = 0;
      // Blur and focus of one move: the first handler only sets state; the
      // second writes natively after a microtask boundary was queued.
      root.runDeferred(() => select(1));
      root.runDeferred(() => scene.batch(() => scene.set(first, "opacity", 0.25)));
      await Promise.resolve();
      await Promise.resolve();
      expect(native.order).toEqual(["start", "opacity=0.25", "opacity=0.75", "end"]);
      root.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it("forgets only the removed subtree, in time proportional to its size", async () => {
    const scene = createScene();
    const groups = Array.from({ length: 200 }, () => scene.create("group"));
    const leaves = groups.map(() => Array.from({ length: 100 }, () => scene.create("rectangle")));
    scene.batch(() => {
      groups.forEach((group, index) => {
        scene.insert(scene.root, group);
        for (const leaf of leaves[index]) scene.insert(group, leaf);
      });
    });
    await settle();
    // Removing a whole group forgets the group and its 100 leaves only.
    scene.batch(() => scene.remove(scene.root, groups[0]));
    expect(() => scene.native(groups[0])).toThrow(/retired/);
    for (const leaf of leaves[0]) expect(() => scene.native(leaf)).toThrow(/retired/);
    expect(scene.native(groups[1])).toBeDefined();
    // 19,900 single removals among 20,000 live nodes. Scanning every live node
    // per removal costs about 2e8 steps and takes seconds; the reverse map
    // keeps this to milliseconds. The bound leaves a wide margin for slow CI.
    const started = performance.now();
    scene.batch(() => {
      groups.slice(1).forEach((group, index) => {
        for (const leaf of leaves[index + 1]) scene.remove(group, leaf);
      });
    });
    expect(performance.now() - started).toBeLessThan(1000);
    groups.slice(1).forEach((group, index) => {
      expect(scene.native(group).c).toEqual([]);
      expect(() => scene.native(leaves[index + 1][99])).toThrow(/retired/);
    });
    await settle();
    expect(native.removed).toHaveLength(1 + 199 * 100);
  });
});
