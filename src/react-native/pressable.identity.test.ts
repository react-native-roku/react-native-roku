import { createElement as h, StrictMode } from "react";
import { expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { findNodeHandle, type NativeViewHandle } from "./nativeViewHandle";
import { Pressable, Text, View, type PressableState } from "./primitives";

const metrics = () => ({ lineHeight: 20, width: (value: string) => value.length * 7 });
function fixture(strictMode: boolean) {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const root = createNativeRoot(scene, {
    viewport: { width: 1280, height: 720 },
    input,
    strictMode,
    text: { prepare() {}, metrics },
  });
  return {
    scene,
    input,
    root,
    field: (id: string, name: string) =>
      [...scene.nodes.values()].find((node) => node.fields.id === id)?.fields[name],
    dispose() {
      root.unmount();
      input.dispose();
      expect(scene.nodes.size).toBe(1);
      expect(scene.listenerCount).toBe(0);
      expect(input.targetCount).toBe(0);
    },
  };
}

it.each([false, true])(
  "moves the ref, target and handlers to the new identity when nativeID changes (StrictMode %s)",
  async (strictMode) => {
    const f = fixture(strictMode);
    const refs: Array<NativeViewHandle | null> = [];
    const first = vi.fn(),
      second = vi.fn();
    const render = (nativeID: string, onPress: () => void) => {
      const card = h(
        Pressable,
        {
          ref: (node: NativeViewHandle | null) => {
            refs.push(node);
          },
          nativeID,
          onPress,
        },
        h(Text, null, "Card"),
      );
      f.root.render(strictMode ? h(StrictMode, null, card) : card);
    };
    try {
      render("one", first);
      await f.root.whenCommitted();
      f.input.observeFocus("one", true);
      await f.root.whenCommitted();
      const firstHandle = refs.at(-1)!;
      expect(firstHandle.nativeID).toBe("one");
      const firstTag = findNodeHandle(firstHandle);
      f.input.dispatch({ key: "select", phase: "down" });
      f.input.dispatch({ key: "select", phase: "up" });
      expect(first).toHaveBeenCalledTimes(1);

      // Same identity, new handler: the committed handler is the one that runs.
      render("one", second);
      await f.root.whenCommitted();
      f.input.dispatch({ key: "select", phase: "down" });
      f.input.dispatch({ key: "select", phase: "up" });
      expect(first).toHaveBeenCalledTimes(1);
      expect(second).toHaveBeenCalledTimes(1);
      expect(findNodeHandle(refs.at(-1))).toBe(firstTag);

      // A new identity gets its own handle and target; the old one is released.
      render("two", second);
      await f.root.whenCommitted();
      const secondHandle = refs.filter(Boolean).at(-1)!;
      expect(secondHandle.nativeID).toBe("two");
      expect(findNodeHandle(secondHandle)).not.toBe(firstTag);
      expect(findNodeHandle(firstHandle)).toBeNull();
      expect(refs.at(-1)).toBe(secondHandle);
      expect(f.input.targetCount).toBe(1);
      f.input.observeFocus("two", true);
      await f.root.whenCommitted();
      f.input.dispatch({ key: "select", phase: "down" });
      f.input.dispatch({ key: "select", phase: "up" });
      expect(second).toHaveBeenCalledTimes(2);
    } finally {
      f.dispose();
    }
  },
);

it.each([false, true])(
  "keeps native focus and Select working after toggling disabled (initially disabled %s)",
  async (initiallyDisabled) => {
    const f = fixture(false);
    const onPress = vi.fn();
    const render = async (disabled: boolean) => {
      f.root.render(h(Pressable, { nativeID: "toggle", disabled, onPress }, h(Text, null, "Card")));
      await f.root.whenCommitted();
      expect(f.field("toggle", "focusable")).toBe(!disabled);
    };
    try {
      await render(initiallyDisabled);
      const target = [...f.scene.nodes.values()].find((node) => node.fields.id === "toggle")!;
      await render(!initiallyDisabled);
      await render(initiallyDisabled);
      if (initiallyDisabled) await render(false);

      // Deliver focus through the original node so a lost observer fails the test.
      expect(f.input.focusedID).not.toBe("toggle");
      f.scene.emit(target, "focusedChild", "toggle");
      expect(f.input.focusedID).toBe("toggle");
      f.input.dispatch({ key: "select", phase: "down" });
      f.input.dispatch({ key: "select", phase: "up" });
      expect(onPress).toHaveBeenCalledTimes(1);
    } finally {
      f.dispose();
    }
  },
);

it.each([false, true])(
  "gives Pressables without a nativeID separate identities that keep working (StrictMode %s)",
  async (strictMode) => {
    const f = fixture(strictMode);
    const pressed: string[] = [];
    const handles: Array<NativeViewHandle | null> = [];
    const card = (name: string) =>
      h(
        Pressable,
        {
          ref: (node: NativeViewHandle | null) => {
            if (name === "a") handles.push(node);
          },
          onPress: () => pressed.push(name),
        },
        h(Text, null, name),
      );
    try {
      f.root.render(strictMode ? h(StrictMode, null, card("a")) : card("a"));
      await f.root.whenCommitted();
      expect(f.input.targetCount).toBe(1);
      const first = handles.filter(Boolean).at(-1)!;
      expect(first.nativeID).toMatch(/^:rp\d+:$/);
      f.input.observeFocus(first.nativeID, true);
      f.input.dispatch({ key: "select", phase: "down" });
      f.input.dispatch({ key: "select", phase: "up" });
      expect(pressed).toEqual(["a"]);
      // Re-rendering keeps the same identity, so focus and the target survive.
      f.root.render(strictMode ? h(StrictMode, null, card("a")) : card("a"));
      await f.root.whenCommitted();
      expect(handles.filter(Boolean).at(-1)).toBe(first);
      expect(f.input.focusedID).toBe(first.nativeID);
      expect(f.input.targetCount).toBe(1);
    } finally {
      f.dispose();
    }
  },
);

it.each([false, true])(
  "routes duplicate Pressables by placement through focus, press and retirement (StrictMode %s)",
  async (strictMode) => {
    const f = fixture(strictMode);
    const handles = new Map<string, NativeViewHandle>();
    const hits: string[] = [];
    const card = (name: string, children?: ReturnType<typeof h>) =>
      h(
        Pressable,
        {
          key: name,
          nativeID: "card",
          ref: (handle: NativeViewHandle | null) => {
            if (handle) handles.set(name, handle);
          },
          onPress: () => hits.push(name),
          style: { width: 90, height: 30 },
        },
        children,
      );
    const render = (nested: boolean) =>
      f.root.render(h(View, {}, card("outer", nested ? card("inner") : undefined), card("last")));
    const observe = (name: string) => {
      const handle = handles.get(name)!;
      const node = [...f.scene.nodes.values()].find((node) => node.fields.id === handle.nativeID)!;
      handle.requestTVFocus();
      expect(node.fields.gainFocus).toBe(true);
      f.scene.emit(node, "focusedChild", handle.nativeID);
      expect(f.input.focusedID).toBe(handle.nativeID);
    };
    try {
      render(true);
      await f.root.whenCommitted();
      expect(["outer", "inner", "last"].map((name) => handles.get(name)?.nativeID)).toEqual([
        "card",
        "card~2",
        "card~3",
      ]);
      for (const name of ["inner", "outer", "last", "inner"]) {
        observe(name);
        f.input.dispatch({ key: "select", phase: "down" });
        f.input.dispatch({ key: "select", phase: "up" });
        await f.root.whenCommitted();
      }
      expect(hits).toEqual(["inner", "outer", "last", "inner"]);
      f.input.dispatch({ key: "select", phase: "down" });
      render(false);
      await f.root.whenCommitted();
      f.input.dispatch({ key: "select", phase: "up" });
      expect(hits).toHaveLength(4);
      expect(findNodeHandle(handles.get("inner"))).toBeNull();
      observe("last");
      f.input.dispatch({ key: "select", phase: "down" });
      f.input.dispatch({ key: "select", phase: "up" });
      expect(hits.at(-1)).toBe("last");
    } finally {
      f.dispose();
    }
  },
);

it("keeps a held press with its native control when a sibling frees its authored ID", async () => {
  const f = fixture(false);
  const activated: string[] = [];
  const handles = new Map<string, NativeViewHandle>();
  const render = (names: string[]) =>
    f.root.render(
      h(
        View,
        {},
        ...names.map((name) =>
          h(Pressable, {
            key: name,
            nativeID: "shared",
            ref: (view: NativeViewHandle | null) => {
              if (view) handles.set(name, view);
            },
            onPress: () => activated.push(name),
          }),
        ),
      ),
    );
  try {
    render(["a", "b", "c"]);
    await f.root.whenCommitted();
    f.input.observeFocus(handles.get("b")!.nativeID, true);
    f.input.dispatch({ key: "select", phase: "down" });
    render(["b", "c"]);
    await f.root.whenCommitted();
    expect(handles.get("b")!.nativeID).toBe("shared");
    expect(f.input.focusedID).toBe("shared");
    f.input.dispatch({ key: "select", phase: "up" });
    expect(activated).toEqual(["b"]);
  } finally {
    f.dispose();
  }
});

it("keeps duplicate native IDs distinct across authored suffixes and sibling moves", async () => {
  const f = fixture(false);
  const handles = new Map<string, NativeViewHandle>();
  const labels: Record<string, string> = { a: "tile", b: "tile", c: "tile~2", d: "tile" };
  const render = async (keys: string[]) => {
    f.root.render(
      h(
        View,
        {},
        ...keys.map((key) =>
          h(Pressable, {
            key,
            nativeID: labels[key],
            ref: (node: NativeViewHandle | null) => {
              if (node) handles.set(key, node);
            },
          }),
        ),
      ),
    );
    await f.root.whenCommitted();
    const ids = keys.map((key) => handles.get(key)!.nativeID);
    expect(new Set(ids).size).toBe(keys.length);
    expect(f.input.targetCount).toBe(keys.length);
    for (const id of ids) expect(f.field(id, "focusable")).toBe(true);
    return ids;
  };
  try {
    expect(await render(["a", "c", "b", "d"])).toEqual(["tile", "tile~2", "tile~3", "tile~4"]);
    await render(["d", "c", "b", "a"]);
    expect(await render(["c", "b"])).toEqual(["tile~2", "tile"]);
    expect(await render(["c"])).toEqual(["tile~2"]);
    expect(await render(["a", "c", "b"])).toEqual(["tile", "tile~2", "tile~3"]);
  } finally {
    f.dispose();
  }
});

it.each(["disabled", "focusable"] as const)(
  "does not reassert preferred focus when %s changes after focus moved",
  async (gate) => {
    const f = fixture(false);
    const render = async (eligible: boolean, preferred = true) => {
      f.root.render(
        h(
          View,
          null,
          h(Pressable, {
            nativeID: "preferred",
            hasTVPreferredFocus: preferred,
            ...(gate === "disabled" ? { disabled: !eligible } : { focusable: eligible }),
            style: { width: 100, height: 40 },
          }),
          h(Pressable, { nativeID: "other", style: { width: 100, height: 40 } }),
        ),
      );
      await f.root.whenCommitted();
      f.root.flush();
    };
    const requested = () =>
      f.scene.operations.some(
        (op) =>
          op.field === "gainFocus" &&
          op.value === true &&
          f.scene.nodes.get(op.node)?.fields.id === "preferred",
      );
    try {
      await render(true);
      expect(requested()).toBe(true);
      f.input.observeFocus("preferred", true);
      f.input.observeFocus("other", true);
      await f.root.whenCommitted();
      f.scene.operations.length = 0;
      await render(false);
      await render(true);
      expect(requested()).toBe(false);
      await render(true, false);
      await render(true, true);
      expect(requested()).toBe(true);
    } finally {
      f.dispose();
    }
  },
);

it("applies testOnly_pressed to render props independently of remote input", async () => {
  const f = fixture(false);
  const events: string[] = [];
  const render = async (forced: boolean) => {
    f.root.render(
      h(Pressable, {
        nativeID: "card",
        ...{ testOnly_pressed: forced },
        style: ({ pressed }: PressableState) => ({
          width: 120,
          height: 40,
          opacity: pressed ? 0.5 : 1,
        }),
        children: ({ pressed, focused }: PressableState) =>
          h(Text, { nativeID: "state" }, `${focused}/${pressed}`),
        onPressIn: () => events.push("in"),
        onPressOut: () => events.push("out"),
        onPress: () => events.push("press"),
      }),
    );
    await f.root.whenCommitted();
  };
  try {
    await render(true);
    expect(f.field("state", "text")).toBe("false/true");
    expect(f.field("card", "opacity")).toBe(0.5);
    await render(false);
    expect(f.field("state", "text")).toBe("false/false");
    expect(events).toEqual([]);
    f.input.observeFocus("card", true);
    await render(true);
    f.input.dispatch({ key: "select", phase: "down" });
    await render(false);
    expect(f.field("state", "text")).toBe("true/true");
    f.input.dispatch({ key: "select", phase: "up" });
    await f.root.whenCommitted();
    expect(f.field("state", "text")).toBe("true/false");
    expect(events).toEqual(["in", "out", "press"]);
  } finally {
    f.dispose();
  }
});

it("resets focused and pressed presentation when a Pressable changes nativeID", async () => {
  const f = fixture(false);
  const content = ({ focused, pressed }: { focused: boolean; pressed: boolean }) =>
    h(Text, { nativeID: "indicator" }, `${focused}/${pressed}`);
  const render = (nativeID: string) => f.root.render(h(Pressable, { nativeID, children: content }));
  try {
    render("one");
    await f.root.whenCommitted();
    f.input.observeFocus("one", true);
    await f.root.whenCommitted();
    expect(f.field("indicator", "text")).toBe("true/false");
    render("two");
    await f.root.whenCommitted();
    expect(f.field("indicator", "text")).toBe("false/false");
    f.input.observeFocus("two", true);
    await f.root.whenCommitted();
    expect(f.field("indicator", "text")).toBe("true/false");
  } finally {
    f.dispose();
  }
});
