import { createElement, createRef } from "react";
import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { Keyboard } from "./keyboard";
import { TextInput, type NativeTextInputHandle } from "./textInput";

const warnings = developmentWarnings();

it("retires a rejected editor session and permits opening another editor", async () => {
  let reject!: (error: unknown) => void;
  const failed = new Promise<string | null>((_resolve, fail) => {
    reject = fail;
  });
  const close = vi.fn(),
    unsubscribe = vi.fn();
  const open = vi
    .fn()
    .mockReturnValueOnce({
      result: failed,
      closed: Promise.resolve(false),
      close,
      subscribeText: () => unsubscribe,
    })
    .mockReturnValue({ result: new Promise(() => {}), close: vi.fn() });
  const root = createNativeRoot(new RecordingSceneGraph(), {
    textEntry: { open },
    viewport: { width: 800, height: 600 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: (value) => value.length * 8 }) },
  });
  const ref = createRef<NativeTextInputHandle>();
  const onBlur = vi.fn(),
    onSubmitEditing = vi.fn();
  try {
    root.render(createElement(TextInput, { ref, onBlur, onSubmitEditing }));
    await root.whenCommitted();
    ref.current!.focus();
    expect(Keyboard.isVisible()).toBe(true);
    reject(new Error("editor unavailable"));
    await vi.waitFor(() => expect(ref.current!.isFocused()).toBe(false));
    expect(Keyboard.isVisible()).toBe(false);
    expect(close).toHaveBeenCalledOnce();
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(onBlur).toHaveBeenCalledOnce();
    expect(onSubmitEditing).not.toHaveBeenCalled();
    expect(warnings.count("RNR_TEXT_ENTRY_RESULT")).toBe(1);
    ref.current!.focus();
    expect(open).toHaveBeenCalledTimes(2);
    expect(ref.current!.isFocused()).toBe(true);
  } finally {
    root.unmount();
  }
});
