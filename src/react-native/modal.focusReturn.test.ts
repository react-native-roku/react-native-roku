import { createElement, createRef, Fragment, useState, type ReactElement } from "react";
import { expect, it } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import type { NativeFocusHandlers } from "./focusEvents";
import { createNativeRoot } from "./createNativeRoot";
import { Modal } from "./modal";
import { Pressable } from "./primitives";
import { NativeInput } from "./NativeInput";
import type { NativeViewHandle } from "./nativeViewHandle";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";

const warnings = developmentWarnings();
const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
};
const settle = async (root: ReturnType<typeof createNativeRoot>) => {
  for (let index = 0; index < 6; index++) {
    await root.whenCommitted();
    root.flush();
  }
};

async function scenario(options: {
  onDismissFocus?: boolean;
  moveOutside?: boolean;
  onFocusCapture?: NativeFocusHandlers["onFocusCapture"];
}) {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const root = createNativeRoot(scene, { input, text, viewport: { width: 800, height: 600 } });
  const elsewhere = createRef<NativeViewHandle>();
  let setVisible!: (visible: boolean) => void;
  function App() {
    const [visible, show] = useState(false);
    setVisible = show;
    return createElement(
      Fragment,
      {},
      createElement(Pressable, { nativeID: "opener", style: { width: 100, height: 40 } }),
      createElement(Pressable, {
        ref: elsewhere,
        nativeID: "elsewhere",
        style: { width: 100, height: 40 },
      }),
      createElement(
        Modal,
        {
          visible,
          transparent: true,
          onFocusCapture: options.onFocusCapture,
          onDismiss: options.onDismissFocus ? () => elsewhere.current?.requestTVFocus() : undefined,
        },
        createElement(Pressable, {
          nativeID: "inside",
          hasTVPreferredFocus: true,
          style: { width: 100, height: 40 },
        }),
      ),
    );
  }
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id);
  const focusWrites = (id: string) =>
    scene.operations.filter(
      (operation) =>
        operation.field === "gainFocus" &&
        operation.value === true &&
        operation.node === node(id)?.id,
    ).length;
  try {
    root.render(createElement(App));
    await settle(root);
    input.observeFocus("opener", true);
    await settle(root);
    root.runSync(() => setVisible(true));
    await settle(root);
    input.observeFocus("inside", true);
    await settle(root);
    if (options.moveOutside) {
      input.observeFocus("elsewhere", true);
      await settle(root);
    }
    const before = { opener: focusWrites("opener"), elsewhere: focusWrites("elsewhere") };
    root.runSync(() => setVisible(false));
    await settle(root);
    return {
      opener: focusWrites("opener") - before.opener,
      elsewhere: focusWrites("elsewhere") - before.elsewhere,
    };
  } finally {
    root.unmount();
    input.dispose();
  }
}

it("returns focus to the control that opened a modal when it closes", async () => {
  expect(await scenario({})).toEqual({ opener: 1, elsewhere: 0 });
});

it("restores the opener after a modal focus-capture rejection", async () => {
  const targets: string[] = [];
  expect(
    await scenario({
      onFocusCapture: async (event) => {
        targets.push(event.target.nativeID);
        throw new Error("modal focus observer unavailable");
      },
    }),
  ).toEqual({ opener: 1, elsewhere: 0 });
  expect(targets).toEqual(["inside"]);
  expect(warnings.count("C07_FOCUS_CALLBACK")).toBe(1);
});

it("leaves focus that onDismiss moved itself", async () => {
  expect(await scenario({ onDismissFocus: true })).toEqual({ opener: 0, elsewhere: 1 });
});

it("leaves focus that already moved outside the modal", async () => {
  expect(await scenario({ moveOutside: true })).toEqual({ opener: 0, elsewhere: 0 });
});

it("returns focus through two nested modals after browsing every control in each", async () => {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const root = createNativeRoot(scene, { input, text, viewport: { width: 1280, height: 720 } });
  const show: Array<(visible: boolean) => void> = [];
  const buttons = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, index) =>
      createElement(Pressable, {
        key: index,
        nativeID: `${prefix}-${index}`,
        style: { width: 60, height: 30 },
      }),
    );
  function Layer({ level }: { level: number }): ReactElement {
    const [visible, setVisible] = useState(false);
    show[level] = setVisible;
    return createElement(
      Modal,
      { visible, transparent: true },
      ...buttons(`m${level}`, 12),
      level === 1 ? createElement(Layer, { level: 2 }) : null,
    );
  }
  const node = (id: string) => [...scene.nodes.values()].find((entry) => entry.fields.id === id);
  const focusWrites = (id: string) =>
    scene.operations.filter(
      (operation) =>
        operation.field === "gainFocus" &&
        operation.value === true &&
        operation.node === node(id)?.id,
    ).length;
  const browse = async (prefix: string, count: number) => {
    for (let index = 0; index < count; index++) {
      input.observeFocus(`${prefix}-${index}`, true);
      await settle(root);
    }
  };
  try {
    root.render(
      createElement(Fragment, {}, ...buttons("screen", 20), createElement(Layer, { level: 1 })),
    );
    await settle(root);
    await browse("screen", 10);
    root.runSync(() => show[1]!(true));
    await settle(root);
    await browse("m1", 12);
    root.runSync(() => show[2]!(true));
    await settle(root);
    await browse("m2", 12);
    const before = { inner: focusWrites("m1-11"), outer: focusWrites("screen-9") };
    root.runSync(() => show[2]!(false));
    await settle(root);
    expect(focusWrites("m1-11") - before.inner).toBe(1);
    input.observeFocus("m1-11", true);
    await settle(root);
    root.runSync(() => show[1]!(false));
    await settle(root);
    expect(focusWrites("screen-9") - before.outer).toBe(1);
  } finally {
    root.unmount();
    input.dispose();
  }
});
