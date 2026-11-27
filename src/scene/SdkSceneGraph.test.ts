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
import { SdkSceneGraph } from "./SdkSceneGraph";

const adapter = makeReferenceAdapter();
const name = (ref: TmStringRef) => adapter.probe.resolveString(ref);
/** Native calls in order, plus the latest value written to each native field. */
const native = {
  calls: [] as string[],
  fields: new WeakMap<TmNodeRef, Record<string, unknown>>(),
  removed: [] as TmNodeRef[],
};
const recordField = (node: TmNodeRef, field: TmStringRef, value: unknown) => {
  const fields = native.fields.get(node) ?? {};
  fields[name(field)] = value;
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
registerTransactionApi({
  start: () => native.calls.push("start"),
  end: () => native.calls.push("end"),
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
  it("restores visible opacity when a translucent or hidden style is removed", () => {
    const scene = createScene();
    const node = scene.create("group");
    scene.set(node, "opacity", 0);
    expect(fieldsOf(scene.native(node)).opacity).toBe(0);
    scene.set(node, "opacity", null);
    expect(fieldsOf(scene.native(node)).opacity).toBe(1);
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
    scene.batch(() => {
      scene.insert(scene.root, node);
      scene.batch(() => scene.set(node, "visible", false));
    });
    scene.set(node, "opacity", 0.5);
    await settle();
    expect(transactions()).toEqual(["start", "end"]);
  });

  it("commits the transaction a handler's writes opened when the handler returns", async () => {
    const scene = createScene();
    await settle();
    native.calls.length = 0;
    const node = scene.create("group");
    scene.batch(() => scene.insert(scene.root, node));
    await settle();
    native.calls.length = 0;
    scene.commitWrites(() => scene.set(node, "opacity", 0.4));
    // Committed already, before the queued microtask or any timer could run.
    expect(transactionManager.inTransaction()).toBeFalsy();
    expect(native.calls).toEqual(["start", "end"]);
    // A write made right after, as a render in a timer would, is a new transaction.
    scene.batch(() => scene.set(node, "opacity", 0.8));
    expect(native.calls).toEqual(["start", "end", "start"]);
    await settle();
    // The stale microtask ended the new transaction; nothing ended twice.
    expect(native.calls).toEqual(["start", "end", "start", "end"]);
    expect(fieldsOf(scene.native(node)).opacity).toBeCloseTo(0.8);
  });

  it("leaves a transaction that was already open to its owner", async () => {
    const scene = createScene();
    await settle();
    native.calls.length = 0;
    const node = scene.create("group");
    scene.batch(() => scene.insert(scene.root, node));
    scene.commitWrites(() => scene.set(node, "visible", false));
    expect(transactionManager.inTransaction()).toBe(true);
    expect(native.calls).toEqual(["start"]);
    await settle();
    expect(native.calls).toEqual(["start", "end"]);
  });

  it("commits writes made before a handler throws and rethrows", async () => {
    const scene = createScene();
    await settle();
    const node = scene.create("group");
    scene.batch(() => scene.insert(scene.root, node));
    await settle();
    native.calls.length = 0;
    expect(() =>
      scene.commitWrites(() => {
        scene.set(node, "visible", false);
        throw Error("handler failed");
      }),
    ).toThrow("handler failed");
    expect(native.calls).toEqual(["start", "end"]);
    await settle();
    expect(native.calls).toEqual(["start", "end"]);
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
