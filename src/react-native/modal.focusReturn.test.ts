import { createElement, createRef, Fragment, useState } from "react";
import { expect, it } from "vitest";
import { createNativeRoot } from "./createNativeRoot";
import { Modal } from "./modal";
import { Pressable } from "./primitives";
import { NativeInput } from "./NativeInput";
import type { NativeViewHandle } from "./nativeViewHandle";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";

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

async function scenario(options: { onDismissFocus?: boolean; moveOutside?: boolean }) {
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

it("leaves focus that onDismiss moved itself", async () => {
  expect(await scenario({ onDismissFocus: true })).toEqual({ opener: 0, elsewhere: 1 });
});

it("leaves focus that already moved outside the modal", async () => {
  expect(await scenario({ moveOutside: true })).toEqual({ opener: 0, elsewhere: 0 });
});
