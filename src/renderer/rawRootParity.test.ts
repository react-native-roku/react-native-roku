import {
  Activity,
  Fragment,
  createElement as h,
  createRef,
  useContext,
  createContext,
} from "react";
import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { createNativeRoot, createSceneRoot } from "../react-native/nativeRootEngine";
import { View } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import type { SceneHandle } from "./sceneElements";

const warnings = developmentWarnings();

it("mounts, updates, hides and unmounts retained raw nodes and keyed portals", async () => {
  const scene = new RecordingSceneGraph();
  const root = createSceneRoot(scene);
  const ref = createRef<SceneHandle>();
  const selected = vi.fn();
  const Tone = createContext("incorrect");
  function PortalLabel({ revision }: { revision: number }) {
    const color = useContext(Tone);
    return h(
      "label",
      { fields: { id: "portal", translation: [40, 60], width: 180, color } },
      "Portal ",
      revision,
    );
  }
  const render = async (revision: number, mode: "visible" | "hidden", portal = true) => {
    root.render(
      h(
        Tone.Provider,
        { value: "0xABCDEFff" },
        h(
          Fragment,
          null,
          h("rectangle", {
            ref,
            fields: {
              id: "main",
              translation: [12, 18],
              width: 80 + revision,
              height: 60,
              color: "0x123456ff",
            },
            events: { selected: () => selected(revision) },
          }),
          portal &&
            h(Activity, { mode, children: root.portal(h(PortalLabel, { revision }), "overlay") }),
        ),
      ),
    );
    await root.whenCommitted();
  };
  try {
    await render(1, "visible");
    const mounted = [...scene.root.children];
    const main = mounted.find((node) => node.fields.id === "main")!;
    const portal = mounted.find((node) => node.fields.id === "portal")!;
    expect(ref.current?.nativeRef).toBe(main);
    expect(main.fields).toEqual({
      id: "main",
      translation: [12, 18],
      width: 81,
      height: 60,
      color: "0x123456ff",
      visible: true,
    });
    expect(portal.fields).toMatchObject({
      id: "portal",
      text: "Portal 1",
      translation: [40, 60],
      width: 180,
      color: "0xABCDEFff",
      visible: true,
    });
    expect(scene.listenerCount).toBe(1);

    await render(2, "visible");
    expect(scene.root.children).toEqual(mounted);
    expect(main.fields.width).toBe(82);
    expect(portal.fields.text).toBe("Portal 2");
    scene.emit(main, "selected", true);
    expect(selected).toHaveBeenCalledExactlyOnceWith(2);

    await render(2, "hidden");
    expect(scene.root.children).toEqual(mounted);
    expect(portal.fields.visible).toBe(false);
    await render(3, "visible");
    expect(scene.root.children).toEqual(mounted);
    expect(portal.fields).toMatchObject({ text: "Portal 3", visible: true });

    await render(3, "visible", false);
    expect(scene.root.children).toEqual([main]);
    expect(scene.nodes.has(portal.id)).toBe(false);
  } finally {
    root.unmount();
  }
  expect(ref.current).toBeNull();
  expect(scene.listenerCount).toBe(0);
  expect(scene.nodes.size).toBe(1);
  expect(() => root.portal(null, "retired")).toThrow(/RETIRED_ROOT/);
});

it.each([
  [
    "a thrown string",
    () =>
      h(function ThrowsString() {
        throw "reconciler test error";
      }),
    "reconciler test error",
  ],
  [
    "unknown host type",
    () => h("unsupported-native-widget"),
    "[Roku UNSUPPORTED_NODE] Scene node unsupported-native-widget has no admitted renderer",
  ],
  [
    "text outside a label",
    () => h("group", null, "stray"),
    "[Roku RAW_TEXT] Scene text must be inside a label",
  ],
  [
    "element child inside a label",
    () => h("label", null, h("rectangle")),
    "[Roku LABEL_CHILD] Raw SceneGraph labels admit text children only",
  ],
  [
    "inlineText without a layout provider",
    () => h("inlineText"),
    "[Roku C04_INLINE_LAYOUT] Inline paragraphs require measured native lines",
  ],
] as const)("reports %s explicitly through a raw portal", async (_name, child, message) => {
  const scene = new RecordingSceneGraph();
  const onError = vi.fn();
  const root = createSceneRoot(scene, onError);
  try {
    await expect(
      (async () => {
        root.render(root.portal(child(), "invalid"));
        await root.whenCommitted();
      })(),
    ).rejects.toThrow(message);
    expect(onError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ message }),
      "uncaught",
    );
    expect(onError.mock.calls[0][0]).toBeInstanceOf(Error);
    expect(scene.root.children).toEqual([]);
  } finally {
    try {
      root.unmount();
    } catch (error) {
      // The planned root can repeat a pending native error when it retires.
      expect(error).toMatchObject({ message });
    }
    expect(root.mounted).toBe(false);
  }
});

it("merges synchronous prepared fields and retires caller-supplied inline lines", async () => {
  const scene = new RecordingSceneGraph();
  const afterCommit = vi.fn();
  const beforeRemove = vi.fn();
  const afterIdle = vi.fn();
  const root = createSceneRoot(scene, undefined, {
    prepareFields: (tree) => new Map(tree.map((node) => [node, { opacity: 0.5 }])),
    inlineTextLines: (node) => [{ text: String(node.props.fields?.id) }],
    handover: (tree) => beforeRemove(tree.map((node) => node.handle.nativeRef)),
    afterCommit: (tree) => afterCommit(tree.map((node) => node.handle.nativeRef)),
    afterIdleCommit: afterIdle,
  });
  const render = (value: string) => root.render(h("inlineText", { fields: { id: value } }));
  try {
    render("first");
    await root.whenCommitted();
    const [paragraph] = scene.root.children;
    const [line] = paragraph.children;
    expect(paragraph.fields.opacity).toBe(0.5);
    expect(line.type).toBe("multiStyleLabel");
    expect(line.fields.text).toBe("first");
    expect(beforeRemove).toHaveBeenCalledWith([paragraph]);
    expect(afterCommit).toHaveBeenCalledWith([paragraph]);
    render("first");
    await root.whenCommitted();
    expect(afterIdle).toHaveBeenCalledTimes(1);
    render("second");
    await root.whenCommitted();
    expect(paragraph.children).toEqual([line]);
    expect(line.fields.text).toBe("second");
    root.render(null);
    await root.whenCommitted();
    expect(scene.nodes.size).toBe(1);
  } finally {
    root.unmount();
  }
});

it("keeps ordinary raw content usable when optional preparation is asynchronous", async () => {
  const direct = process.env.RNR_TEST_ENGINE === "direct";
  const scene = new RecordingSceneGraph();
  const root = createSceneRoot(scene, undefined, {
    prepareFields: (tree) => Promise.resolve(new Map(tree.map((node) => [node, { opacity: 0.5 }]))),
  });
  try {
    for (const value of ["first", "second"]) {
      root.render(h("label", { fields: { text: value } }));
      if (direct) expect(scene.root.children[0].fields.text).toBe(value);
      await root.whenCommitted();
      expect(scene.root.children[0].fields.text).toBe(value);
      expect(scene.root.children[0].fields.opacity).toBe(direct ? undefined : 0.5);
    }
    expect(warnings.count("DIRECT_RAW_ROOT")).toBe(direct ? 1 : 0);
  } finally {
    root.unmount();
  }
});

it("reports text updated from blank to nonblank outside a label", async () => {
  const onError = vi.fn();
  const root = createSceneRoot(new RecordingSceneGraph(), onError);
  try {
    root.render(h("group", null, " "));
    await root.whenCommitted();
    await expect(
      (async () => {
        root.render(h("group", null, "stray"));
        await root.whenCommitted();
      })(),
    ).rejects.toThrow(/RAW_TEXT/);
    expect(onError).toHaveBeenCalledExactlyOnceWith(expect.any(Error), "uncaught");
  } finally {
    try {
      root.unmount();
    } catch (error) {
      expect(error).toMatchObject({ message: expect.stringContaining("RAW_TEXT") });
    }
  }
});

it("reports text updated from blank to nonblank in a native View", async () => {
  const onError = vi.fn();
  const root = createNativeRoot(new RecordingSceneGraph(), {
    onError,
    viewport: { width: 100, height: 100 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 16, width: () => 10 }) },
  });
  try {
    root.render(h(View, null, " "));
    await root.whenCommitted();
    await expect(
      (async () => {
        root.render(h(View, null, "stray"));
        await root.whenCommitted();
      })(),
    ).rejects.toThrow(/RAW_TEXT/);
    expect(onError).toHaveBeenCalledExactlyOnceWith(expect.any(Error), "uncaught");
  } finally {
    try {
      root.unmount();
    } catch (error) {
      expect(error).toMatchObject({ message: expect.stringContaining("RAW_TEXT") });
    }
  }
});
