import { createElement, Fragment } from "react";
import { expect, it } from "vitest";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { TextInput } from "./textInput";
import { Pressable } from "./primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
};

function fixture() {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const opened: string[] = [];
  let publish: ((text: string) => void) | undefined;
  const root = createNativeRoot(scene, {
    input,
    text,
    viewport: { width: 800, height: 600 },
    services: {
      storage: { read: async () => null, write: async () => {} },
      randomUUID: () => "fixture",
      randomBytes: (length) => new Uint8Array(length),
      textEntry: {
        open: (request) => {
          opened.push(request.text ?? "");
          return {
            result: new Promise(() => {}),
            close() {},
            subscribeText(listener: (text: string) => void) {
              publish = listener;
              return () => {
                publish = undefined;
              };
            },
          };
        },
      },
    },
  });
  const settle = async () => {
    for (let index = 0; index < 4; index++) {
      await root.whenCommitted();
      root.flush();
    }
  };
  const focusRequests = () =>
    scene.operations
      .filter((operation) => operation.field === "gainFocus" && operation.value === true)
      .map((operation) => scene.nodes.get(operation.node)?.fields.id);
  return { root, input, opened, settle, focusRequests, type: (value: string) => publish?.(value) };
}

it("opens the keyboard when Select is pressed on a focused input, as on react-native-tvos", async () => {
  const f = fixture(),
    changes: string[] = [];
  try {
    f.root.render(
      createElement(TextInput, {
        nativeID: "search",
        onChange: (event) =>
          changes.push(`${event.nativeEvent.text}#${event.nativeEvent.eventCount}`),
      }),
    );
    await f.settle();
    f.input.observeFocus("search", true);
    f.input.dispatch({ key: "select", phase: "down" });
    f.input.dispatch({ key: "select", phase: "up" });
    await f.settle();
    expect(f.opened).toEqual([""]);
    f.type("ro");
    f.type("roku");
    await f.settle();
    expect(changes).toEqual(["ro#1", "roku#2"]);
  } finally {
    f.root.unmount();
    f.input.dispose();
  }
});

it("keeps a read-only input out of remote focus", async () => {
  const f = fixture();
  try {
    f.root.render(
      createElement(
        Fragment,
        null,
        createElement(TextInput, { nativeID: "locked", value: "x", editable: false }),
        createElement(Pressable, { nativeID: "other", style: { width: 10, height: 10 } }),
      ),
    );
    await f.settle();
    expect(f.input.isTargetEnabled("locked")).toBe(false);
    expect(f.input.isTargetEnabled("other")).toBe(true);
  } finally {
    f.root.unmount();
    f.input.dispose();
  }
});

it("asks for remote focus on mount with autoFocus, without opening the keyboard", async () => {
  const f = fixture();
  try {
    f.root.render(createElement(TextInput, { nativeID: "query", value: "", autoFocus: true }));
    await f.settle();
    expect(f.focusRequests()).toEqual(["query"]);
    expect(f.opened).toEqual([]);
  } finally {
    f.root.unmount();
    f.input.dispose();
  }
});
