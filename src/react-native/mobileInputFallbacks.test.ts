import { createElement, Fragment } from "react";
import { expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import * as gesture from "./gestureHandler";
import * as keyboard from "./keyboardController";
import { Text } from "./primitives";

const warnings = developmentWarnings();

function preview() {
  const graph = new RecordingSceneGraph();
  const root = createNativeRoot(graph, {
    viewport: { width: 420, height: 260 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 100 }) },
  });
  return { graph, root };
}

it("keeps touch-specific gesture handlers idle while a TV screen renders", async () => {
  const { graph, root } = preview();
  const onUpdate = vi.fn();
  const registered = vi.fn();
  const options = { onUpdate, onBegin: onUpdate, onEnd: onUpdate };
  function Screen() {
    const fling = gesture.useFlingGesture(options);
    const hover = gesture.useHoverGesture(options);
    const longPress = gesture.useLongPressGesture(options);
    const manual = gesture.useManualGesture(options);
    const native = gesture.useNativeGesture(options);
    const pan = gesture.usePanGesture(options);
    const pinch = gesture.usePinchGesture(options);
    const rotation = gesture.useRotationGesture(options);
    const tap = gesture.useTapGesture(options);
    const race = gesture.useCompetingGestures(tap, pan);
    const exclusive = gesture.useExclusiveGestures(longPress, tap);
    const simultaneous = gesture.useSimultaneousGestures(pinch, rotation);
    registered(
      [fling, hover, longPress, manual, native, pan, pinch, rotation, tap],
      [race, exclusive, simultaneous],
    );
    return createElement(
      gesture.VirtualGestureDetector,
      { gesture: race, onUpdate },
      createElement(Text, null, "Touch-free screen"),
    );
  }
  try {
    root.render(createElement(Screen));
    await root.whenCommitted();
    type Single = ReturnType<typeof gesture.useTapGesture>;
    type Composite = ReturnType<typeof gesture.useCompetingGestures>;
    const [singles, composites] = registered.mock.calls[0] as [Single[], Composite[]];
    for (const single of singles) {
      expect(single.handlerTag).toBe(0);
      expect(single.gestureRelations).toEqual({
        simultaneousHandlers: [],
        waitFor: [],
        blocksHandlers: [],
      });
      expect(single.detectorCallbacks.jsEventHandler()).toBeUndefined();
      expect(single.detectorCallbacks.reanimatedEventHandler()).toBeUndefined();
    }
    for (const combined of composites) {
      expect(combined.handlerTags).toEqual([]);
      expect(combined.gestures).toEqual([]);
      expect(combined.config).toMatchObject({ dispatchesAnimatedEvents: false });
      expect(combined.detectorCallbacks.jsEventHandler()).toBeUndefined();
      expect(combined.detectorCallbacks.reanimatedEventHandler()).toBeUndefined();
    }
    expect(gesture.GestureStateManager.begin()).toBeUndefined();
    expect(gesture.GestureStateManager.activate()).toBeUndefined();
    expect(gesture.GestureStateManager.fail()).toBeUndefined();
    expect(gesture.GestureStateManager.end()).toBeUndefined();
    expect(onUpdate).not.toHaveBeenCalled();
    expect([...graph.nodes.values()].some((node) => node.fields.text === "Touch-free screen")).toBe(
      true,
    );
    expect(warnings.count("C01_ADAPTER_EXPORT")).toBe(13);
  } finally {
    root.unmount();
  }
});

it("does not manufacture keyboard geometry or focus changes through native controller methods", async () => {
  const commands = keyboard.KeyboardController;
  const native = keyboard.KeyboardControllerNative;
  const onChange = vi.fn();
  const invoke = (operation: (...args: unknown[]) => unknown, ...args: unknown[]) =>
    operation(...args);
  for (const controller of [commands, native]) {
    expect(
      invoke(controller.setInputMode, keyboard.AndroidSoftInputModes.SOFT_INPUT_ADJUST_RESIZE),
    ).toBeUndefined();
    expect(invoke(controller.setDefaultMode)).toBeUndefined();
    expect(invoke(controller.preload)).toBeUndefined();
    expect(invoke(controller.setTranslucent, true)).toBeUndefined();
    expect(invoke(controller.setFocusTo, "next")).toBeUndefined();
    expect(await invoke(controller.dismiss)).toBeUndefined();
  }
  expect(commands.isVisible()).toBe(false);
  expect(commands.state()).toMatchObject({ height: 0, duration: 0, target: 0 });
  expect(await invoke(native.viewPositionInWindow, 42)).toBeNull();
  expect(invoke(native.addListener, "keyboardDidShow", onChange)).toBeUndefined();
  expect(invoke(native.removeListeners, 1)).toBeUndefined();
  expect(native.getConstants()).toEqual({ keyboardBorderRadius: 0 });
  expect(keyboard.KeyboardControllerViewCommands.synchronizeFocusedInputLayout()).toBeUndefined();
  for (const events of [
    keyboard.FocusedInputEvents,
    keyboard.KeyboardEvents,
    keyboard.WindowDimensionsEvents,
  ]) {
    expect(invoke(events.addListener, "change", onChange)).toBeUndefined();
  }
  expect(onChange).not.toHaveBeenCalled();
});

it("keeps a form visible while the mobile keyboard observation hooks are idle", async () => {
  const { graph, root } = preview();
  const reported = vi.fn();
  const attempted = vi.fn();
  type Observers = {
    animation: ReturnType<typeof keyboard.useKeyboardAnimation>;
    context: ReturnType<typeof keyboard.useKeyboardContext>;
    controller: ReturnType<typeof keyboard.useKeyboardController>;
    input: ReturnType<typeof keyboard.useReanimatedFocusedInput>;
  };
  function Form() {
    const animated = keyboard.useAnimatedKeyboard();
    const state = keyboard.useKeyboardState();
    const animation = keyboard.useKeyboardAnimation();
    const context = keyboard.useKeyboardContext();
    const controller = keyboard.useKeyboardController();
    const input = keyboard.useReanimatedFocusedInput();
    const reanimated = keyboard.useReanimatedKeyboardAnimation();
    const layout = keyboard.useWindowDimensions();
    keyboard.useFocusedInputHandler({ onChange: attempted });
    keyboard.useGenericKeyboardHandler({ onMove: attempted });
    keyboard.useKeyboardHandler({ onMove: attempted });
    keyboard.useResizeMode();
    reported({ animation, context, controller, input }, animated, state, reanimated, layout);
    return createElement(Fragment, null, createElement(Text, null, "Server address"));
  }
  try {
    root.render(createElement(Form));
    await root.whenCommitted();
    const [observers, animated, state, reanimated, layout] = reported.mock.calls[0];
    const { animation, context, controller, input } = observers as Observers;
    expect(animated).toEqual({ height: { value: 0 }, state: { value: 0 } });
    expect(state).toMatchObject({ height: 0, progress: 0, isVisible: false });
    expect(reanimated).toEqual({ progress: { value: 0 }, height: { value: 0 } });
    expect(layout).toEqual({ width: 0, height: 0 });
    expect(animation.height.setValue()).toBeUndefined();
    expect(animation.progress.setValue()).toBeUndefined();
    expect(context.setEnabled()).toBeUndefined();
    expect(context.enabled).toBe(false);
    expect(controller.setEnabled()).toBeUndefined();
    expect(controller.isEnabled).toBe(false);
    expect(input.input.value).toBeNull();
    await expect(input.update()).resolves.toBeUndefined();
    expect(attempted).not.toHaveBeenCalled();
    expect([...graph.nodes.values()].some((node) => node.fields.text === "Server address")).toBe(
      true,
    );
  } finally {
    root.unmount();
  }
});
