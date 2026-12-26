import { createElement, createRef, startTransition, Suspense, useState } from "react";
import { expect, it } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { TextInput, type NativeTextInputHandle } from "./textInput";
import { Keyboard } from "./keyboard";
import { findNodeHandle, viewForNativeTag } from "./nativeViewHandle";
import { createNativeRoot } from "./createNativeRoot";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import type { TextEntryPort } from "../services/DeviceServices";

const warnings = developmentWarnings();

function fixture(replay?: string, withCloseSignal = false) {
  const scene = new RecordingSceneGraph(),
    ref = createRef<NativeTextInputHandle>();
  const editors: {
    text: string;
    listeners: Set<(text: string) => void>;
    writes: string[];
    closes: number;
    finish(text: string | null): void;
    emit(text: string): void;
  }[] = [];
  const port: TextEntryPort = {
    open(request) {
      let finish!: (text: string | null) => void;
      const result = new Promise<string | null>((resolve) => {
        finish = resolve;
      });
      const editor = {
        text: request.text,
        listeners: new Set<(text: string) => void>(),
        writes: [] as string[],
        closes: 0,
        finish,
        emit(text: string) {
          editor.text = text;
          for (const listener of [...editor.listeners])
            if (editor.listeners.has(listener)) listener(text);
        },
      };
      editors.push(editor);
      return {
        result,
        closed: withCloseSignal ? result.then(() => false) : undefined,
        setText(text) {
          editor.text = text;
          editor.writes.push(text);
          return true;
        },
        subscribeText(listener) {
          editor.listeners.add(listener);
          if (replay !== undefined) {
            editor.text = replay;
            listener(replay);
          }
          return () => {
            editor.listeners.delete(listener);
          };
        },
        close() {
          editor.closes++;
          finish(null);
        },
      };
    },
  };
  const root = createNativeRoot(scene, {
    strictMode: true,
    viewport: { width: 800, height: 600 },
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (text: string) => text.length * 7 }),
    },
    textEntry: port,
  });
  return { scene, ref, root, editors };
}

it.each([false, true])("handles dismissal during keyboardDidShow, reopen %s", async (reopen) => {
  const f = fixture(undefined, true);
  let focuses = 0;
  const listener = Keyboard.addListener("keyboardDidShow", () => {
    if (f.editors.length !== 1) return;
    Keyboard.dismiss();
    if (reopen) f.ref.current!.focus();
  });
  try {
    f.root.render(createElement(TextInput, { ref: f.ref, onFocus: () => focuses++ }));
    await f.root.whenCommitted();
    f.ref.current!.focus();
    expect(f.editors[0].closes).toBe(1);
    expect(f.editors[0].listeners.size).toBe(0);
    expect(focuses).toBe(reopen ? 1 : 0);
    expect(Keyboard.isVisible()).toBe(reopen);
    expect(f.ref.current!.isFocused()).toBe(reopen);
    if (reopen) {
      expect(f.editors[1].listeners.size).toBe(1);
      Keyboard.dismiss();
      expect(f.editors[1].closes).toBe(1);
      expect(Keyboard.isVisible()).toBe(false);
    }
  } finally {
    listener.remove();
    f.root.unmount();
  }
});

it("explains only the effective submit and key label requests when editing", async () => {
  const f = fixture();
  const events: string[] = [];
  const edit = async (props: Record<string, unknown>) => {
    f.root.render(
      createElement(TextInput, {
        ...props,
        ref: f.ref,
        onSubmitEditing: () => events.push("submit"),
        onBlur: () => events.push("blur"),
      }),
    );
    await f.root.whenCommitted();
    f.ref.current!.focus();
    f.editors.at(-1)!.finish("value");
    await Promise.resolve();
    await f.root.whenCommitted();
    expect(events.splice(0)).toEqual(["submit", "blur"]);
  };
  try {
    await edit({
      submitBehavior: "newline",
      blurOnSubmit: false,
      enterKeyHint: "enter",
      returnKeyType: "next",
    });
    await edit({ multiline: true, submitBehavior: "blurAndSubmit", returnKeyType: "default" });
    expect(warnings.count("C03_IGNORED_PROP")).toBe(0);
    await edit({ multiline: true, submitBehavior: "newline", enterKeyHint: "search" });
    expect(warnings.count("C03_IGNORED_PROP")).toBe(2);
    await edit({ submitBehavior: "submit", returnKeyType: "go" });
    await edit({ blurOnSubmit: false, returnKeyType: "go" });
    expect(warnings.count("C03_IGNORED_PROP")).toBe(4);
    for (const name of ["submitBehavior", "enterKeyHint", "blurOnSubmit", "returnKeyType"])
      expect(warnings.all()).toContainEqual(expect.stringContaining("TextInput ignores " + name));
  } finally {
    f.root.unmount();
  }
});

it.each([3, 4096])("keeps whole characters at the %i-unit keyboard limit", async (limit) => {
  const f = fixture();
  const prefix = "a".repeat(limit - 2);
  const changes: string[] = [];
  const submitted: string[] = [];
  try {
    f.root.render(
      createElement(TextInput, {
        ref: f.ref,
        defaultValue: prefix + "b🙂",
        maxLength: limit === 4096 ? undefined : limit,
        onChangeText: (text) => changes.push(text),
        onSubmitEditing: (event) => submitted.push(event.nativeEvent.text),
      }),
    );
    await f.root.whenCommitted();
    f.ref.current!.focus();
    const editor = f.editors[0];
    expect(editor.text).toBe(prefix + "b");
    f.ref.current!.setNativeProps({ text: prefix + "🙂" });
    f.ref.current!.setNativeProps({ text: prefix + "c🙂" });
    expect(editor.writes).toEqual([prefix + "🙂", prefix + "c"]);
    editor.emit(prefix + "d🙂");
    await f.root.whenCommitted();
    editor.finish(prefix + "e\ud83d");
    await Promise.resolve();
    await f.root.whenCommitted();
    expect(changes).toEqual([prefix + "d", prefix + "e"]);
    expect(submitted).toEqual([prefix + "e"]);
    expect(warnings.count("C07_TEXT_ENTRY_MAX_LENGTH")).toBe(limit === 4096 ? 1 : 0);
  } finally {
    f.root.unmount();
  }
});

it("drops half a character when the limit grows while the keyboard is open", async () => {
  const f = fixture();
  const changes: string[] = [];
  const submitted: string[] = [];
  const render = async (maxLength: number) => {
    f.root.render(
      createElement(TextInput, {
        ref: f.ref,
        maxLength,
        onChangeText: (text) => changes.push(text),
        onSubmitEditing: (event) => submitted.push(event.nativeEvent.text),
      }),
    );
    await f.root.whenCommitted();
  };
  try {
    await render(3);
    f.ref.current!.focus();
    await render(4);
    // The open keyboard still cuts "ab🙂" at the three units it was opened with.
    f.editors[0].emit("ab\ud83d");
    await f.root.whenCommitted();
    f.editors[0].finish("cd\ud83d");
    await Promise.resolve();
    await f.root.whenCommitted();
    expect(changes).toEqual(["ab", "cd"]);
    expect(submitted).toEqual(["cd"]);
  } finally {
    f.root.unmount();
  }
});

it("counts edits across a label ID change and reports the new target on the same ref", async () => {
  const f = fixture();
  const changes: { eventCount: number; target: number | null; text: string }[] = [];
  try {
    f.root.render(createElement(TextInput, { ref: f.ref, nativeID: "initial" }));
    await f.root.whenCommitted();
    const field = f.ref.current!;
    const first = findNodeHandle(field)!;
    expect(first).toBeTypeOf("number");
    field.focus();
    f.editors[0].emit("a");
    await f.root.whenCommitted();
    f.root.render(
      createElement(TextInput, {
        ref: f.ref,
        nativeID: "updated",
        onChange: ({ nativeEvent }) => changes.push(nativeEvent),
      }),
    );
    await f.root.whenCommitted();
    expect(f.ref.current).toBe(field);
    expect(field.nativeID).toBe("updated");
    const target = findNodeHandle(field)!;
    expect(target).toBeTypeOf("number");
    expect(target).not.toBe(first);
    expect(viewForNativeTag(first)).toBeUndefined();
    expect(field.isFocused()).toBe(true);
    expect(f.editors).toHaveLength(1);
    field.setNativeProps({ text: "b" });
    f.editors[0].emit("bc");
    await f.root.whenCommitted();
    f.editors[0].finish("bcd");
    await Promise.resolve();
    await f.root.whenCommitted();
    expect(changes).toEqual([
      { eventCount: 2, target, text: "bc" },
      { eventCount: 3, target, text: "bcd" },
    ]);
  } finally {
    f.root.unmount();
  }
});

it("opens the visible field with its committed value and callbacks during a transition", async () => {
  const f = fixture();
  const events: string[] = [];
  let replace!: () => void;
  let pending!: () => void;
  const reachedBarrier = new Promise<void>((resolve) => {
    pending = resolve;
  });
  const suspended = new Promise<never>(() => {});
  function Barrier(): never {
    pending();
    throw suspended;
  }
  function Screen() {
    const [next, setNext] = useState(false);
    replace = () => setNext(true);
    const value = next ? "pending" : "visible";
    return createElement(
      Suspense,
      { fallback: null },
      createElement(TextInput, {
        ref: f.ref,
        value,
        onFocus: () => events.push("focus " + value),
        onBlur: () => events.push("blur " + value),
      }),
      next ? createElement(Barrier) : null,
    );
  }
  try {
    f.root.render(createElement(Screen));
    await f.root.whenCommitted();
    startTransition(replace);
    await reachedBarrier;
    f.ref.current!.focus();
    expect(f.editors[0].text).toBe("visible");
    f.ref.current!.blur();
    expect(events).toEqual(["focus visible", "blur visible"]);
  } finally {
    f.root.unmount();
  }
});

for (const mode of ["format", "reject"] as const) {
  it(`reconciles a controlled ${mode} after each observed draft without fabricating programmatic changes`, async () => {
    const f = fixture(),
      changes: string[] = [],
      submits: string[] = [];
    let blurs = 0;
    function App() {
      const [value, setValue] = useState("seed");
      return createElement(TextInput, {
        ref: f.ref,
        value,
        onChangeText(text) {
          changes.push(text);
          if (mode === "format") setValue(text.toUpperCase());
        },
        onSubmitEditing: (event) => submits.push(event.nativeEvent.text),
        onBlur: () => {
          blurs++;
        },
      });
    }
    try {
      f.root.render(createElement(App));
      await f.root.whenCommitted();
      f.ref.current!.focus();
      f.editors[0].emit("changed");
      await f.root.whenCommitted();
      const controlled = mode === "format" ? "CHANGED" : "seed";
      expect(f.editors[0].text).toBe(controlled);
      expect(changes).toEqual(["changed"]);
      expect(submits).toEqual([]);
      expect(f.ref.current!.isFocused()).toBe(true);
      f.editors[0].finish(controlled);
      await Promise.resolve();
      await f.root.whenCommitted();
      expect(changes).toEqual(["changed"]);
      expect(submits).toEqual([controlled]);
      expect(blurs).toBe(1);
      expect(f.editors[0].listeners.size).toBe(0);
    } finally {
      f.root.unmount();
    }
    expect(f.scene.listenerCount).toBe(0);
    expect(f.scene.nodes.size).toBe(1);
  });
}

it("publishes uncontrolled edits before Cancel, keeps edited text, and fences replaced sessions", async () => {
  const f = fixture(),
    changes: string[] = [],
    submits: string[] = [];
  const render = (key: string) =>
    f.root.render(
      createElement(TextInput, {
        key,
        ref: f.ref,
        defaultValue: "seed",
        onChangeText: (text) => changes.push(text),
        onSubmitEditing: (event) => submits.push(event.nativeEvent.text),
      }),
    );
  try {
    render("first");
    await f.root.whenCommitted();
    f.ref.current!.focus();
    f.editors[0].emit("draft");
    await f.root.whenCommitted();
    expect(changes).toEqual(["draft"]);
    expect([...f.scene.nodes.values()].some((node) => node.fields.text === "draft")).toBe(true);
    f.editors[0].finish(null);
    await Promise.resolve();
    await f.root.whenCommitted();
    expect(submits).toEqual([]);
    expect(f.editors[0].listeners.size).toBe(0);
    f.ref.current!.focus();
    expect(f.editors[1].text).toBe("draft");
    render("replacement");
    await f.root.whenCommitted();
    f.editors[1].emit("retired");
    f.editors[1].finish("retired");
    await Promise.resolve();
    expect(changes).toEqual(["draft"]);
    expect(f.editors[1].listeners.size).toBe(0);
    expect(f.editors[1].closes).toBe(1);
  } finally {
    f.root.unmount();
  }
});

it("cleans a synchronous draft replay that retires its input before subscription returns", async () => {
  const f = fixture("observed early"),
    changes: string[] = [],
    targets: (number | null)[] = [],
    submits: string[] = [];
  try {
    f.root.render(
      createElement(TextInput, {
        ref: f.ref,
        onChangeText(text) {
          changes.push(text);
          f.root.unmount();
        },
        onChange: (event) => targets.push(event.nativeEvent.target),
        onSubmitEditing: (event) => submits.push(event.nativeEvent.text),
      }),
    );
    await f.root.whenCommitted();
    const target = findNodeHandle(f.ref.current);
    expect(target).toBeTypeOf("number");
    f.ref.current!.focus();
    expect(changes).toEqual(["observed early"]);
    expect(targets).toEqual([target]);
    expect(f.editors[0].listeners.size).toBe(0);
    expect(f.editors[0].closes).toBe(1);
    f.editors[0].emit("late");
    f.editors[0].finish("late");
    await Promise.resolve();
    expect(changes).toEqual(["observed early"]);
    expect(targets).toEqual([target]);
    expect(submits).toEqual([]);
    expect(f.scene.nodes.size).toBe(1);
    expect(f.scene.listenerCount).toBe(0);
  } finally {
    f.root.unmount();
  }
});
