import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { mountApplication } from "../application/mountApplication";
import { RecordingSceneGraph, type RecordedSceneNode } from "../testing/RecordingSceneGraph";
import { Alert } from "./alert";
import { AlertHost, clearAlerts } from "./alertQueue";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Pressable, Text } from "./primitives";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
};
const all = (node: RecordedSceneNode): RecordedSceneNode[] => [node, ...node.children.flatMap(all)];
const labels = (scene: RecordingSceneGraph) =>
  all(scene.root)
    .map((node) => node.fields.text)
    .filter((value): value is string => typeof value === "string");
const buttons = (scene: RecordingSceneGraph) =>
  all(scene.root).filter((node) => node.type === "group" && "focusable" in node.fields);
const setup = () => {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput(),
    root = createNativeRoot(scene, { input, text, viewport: { width: 800, height: 600 } });
  return { scene, input, root };
};
const press = (input: NativeInput) => {
  input.dispatch({ key: "select", phase: "down" });
  input.dispatch({ key: "select", phase: "up" });
};
const focus = (scene: RecordingSceneGraph, label: string) => {
  const button = buttons(scene).find((node) => all(node).some((n) => n.fields.text === label));
  scene.emit(button!, "focusedChild", button!.fields.id);
  return button!;
};
const settle = async (root: ReturnType<typeof createNativeRoot>) => {
  for (let i = 0; i < 4; i++) {
    await root.whenCommitted();
    await Promise.resolve();
  }
};
afterEach(clearAlerts);
const warnings = developmentWarnings();

describe("Alert", () => {
  it("deduplicates prompt and button overflow separately", () => {
    const buttons = Array.from({ length: 4 }, () => ({ text: "Button" }));
    Alert.alert("Four", undefined, buttons);
    Alert.alert("Four again", undefined, buttons);
    Alert.prompt("Enter text");
    Alert.prompt("Enter text");
    expect(warnings.count("C03_ALERT")).toBe(2);
    expect(warnings.all()[0]).toContain("at most 3 buttons");
    expect(warnings.all()[1]).toContain("use TextInput");
  });
  it("continues queued alerts through button and Back callback failures", async () => {
    const { scene, input, root } = setup();
    const presses = vi.fn(),
      dismissals = vi.fn();
    try {
      root.render(createElement(AlertHost));
      await settle(root);
      Alert.alert("First", undefined, [
        {
          text: "Continue",
          onPress: () => {
            presses();
            throw new Error("alert button failed");
          },
        },
      ]);
      Alert.alert("Second", undefined, undefined, {
        cancelable: true,
        onDismiss: async () => {
          dismissals();
          throw new Error("alert dismissal rejected");
        },
      });
      Alert.alert("Third");
      await settle(root);
      focus(scene, "Continue");
      press(input);
      await settle(root);
      expect(labels(scene)).toContain("Second");
      input.dispatch({ key: "back", phase: "down" });
      await settle(root);
      expect(labels(scene)).toContain("Third");
      expect(presses).toHaveBeenCalledTimes(1);
      expect(dismissals).toHaveBeenCalledTimes(1);
      expect(warnings.count("C03_ALERT_CALLBACK")).toBe(1);
      focus(scene, "OK");
      press(input);
      await settle(root);
      expect(labels(scene)).toEqual([]);
    } finally {
      root.unmount();
      input.dispose();
    }
  });

  it("shows a default OK button for a plain alert and dismisses it", async () => {
    const { scene, input, root } = setup();
    try {
      root.render(createElement(AlertHost));
      await settle(root);
      expect(labels(scene)).toEqual([]);
      Alert.alert("Saved", "Your changes were saved.");
      await settle(root);
      expect(labels(scene)).toEqual(["Saved", "Your changes were saved.", "OK"]);
      expect(buttons(scene)[0].fields.gainFocus).toBe(true);
      focus(scene, "OK");
      press(input);
      await settle(root);
      expect(labels(scene)).toEqual([]);
    } finally {
      root.unmount();
      input.dispose();
    }
    expect(scene.nodes.size).toBe(1);
  });

  it("focuses the first non-cancel button and runs only the pressed button", async () => {
    const { scene, input, root } = setup(),
      cancel = vi.fn(),
      later = vi.fn(),
      confirm = vi.fn();
    try {
      root.render(createElement(AlertHost));
      Alert.alert("Delete?", undefined, [
        { text: "Cancel", style: "cancel", onPress: cancel },
        { text: "Delete", style: "destructive", onPress: confirm },
        { text: "Later", onPress: later },
      ]);
      await settle(root);
      expect(labels(scene)).toEqual(["Delete?", "Cancel", "Delete", "Later"]);
      const [first, second, third] = buttons(scene);
      expect(first.fields.gainFocus).toBeFalsy();
      expect(second.fields.gainFocus).toBe(true);
      expect(third.fields.gainFocus).toBeFalsy();
      focus(scene, "Delete");
      press(input);
      await settle(root);
      expect(confirm).toHaveBeenCalledTimes(1);
      expect(cancel).not.toHaveBeenCalled();
      expect(later).not.toHaveBeenCalled();
      expect(labels(scene)).toEqual([]);
    } finally {
      root.unmount();
      input.dispose();
    }
  });

  it("lets isPreferred choose the initially focused button", async () => {
    const { scene, input, root } = setup();
    try {
      root.render(createElement(AlertHost));
      Alert.alert("Pick", undefined, [{ text: "A" }, { text: "B", isPreferred: true }]);
      await settle(root);
      const [a, b] = buttons(scene);
      expect(a.fields.gainFocus).toBeFalsy();
      expect(b.fields.gainFocus).toBe(true);
    } finally {
      root.unmount();
      input.dispose();
    }
  });

  it("activates the cancel button on Back", async () => {
    const { scene, input, root } = setup(),
      cancel = vi.fn(),
      ok = vi.fn();
    try {
      root.render(createElement(AlertHost));
      Alert.alert("Leave?", "Unsaved work", [
        { text: "Stay", style: "cancel", onPress: cancel },
        { text: "Leave", onPress: ok },
      ]);
      await settle(root);
      expect(input.dispatch({ key: "back", phase: "down" })).toBe(true);
      await settle(root);
      expect(cancel).toHaveBeenCalledTimes(1);
      expect(ok).not.toHaveBeenCalled();
      expect(labels(scene)).toEqual([]);
    } finally {
      root.unmount();
      input.dispose();
    }
  });

  it("consumes Back without dismissing a non-cancelable alert", async () => {
    const { scene, input, root } = setup(),
      onPress = vi.fn(),
      onDismiss = vi.fn();
    try {
      root.render(createElement(AlertHost));
      Alert.alert("Required", undefined, [{ text: "OK", onPress }], { onDismiss });
      await settle(root);
      expect(input.dispatch({ key: "back", phase: "down" })).toBe(true);
      await settle(root);
      expect(labels(scene)).toContain("Required");
      expect(onPress).not.toHaveBeenCalled();
      expect(onDismiss).not.toHaveBeenCalled();
    } finally {
      root.unmount();
      input.dispose();
    }
  });

  it("dismisses a cancelable alert on Back and reports onDismiss", async () => {
    const { scene, input, root } = setup(),
      onPress = vi.fn(),
      onDismiss = vi.fn();
    try {
      root.render(createElement(AlertHost));
      Alert.alert("Optional", undefined, [{ text: "OK", onPress }], {
        cancelable: true,
        onDismiss,
      });
      await settle(root);
      input.dispatch({ key: "back", phase: "down" });
      await settle(root);
      expect(onDismiss).toHaveBeenCalledTimes(1);
      expect(onPress).not.toHaveBeenCalled();
      expect(labels(scene)).toEqual([]);
    } finally {
      root.unmount();
      input.dispose();
    }
  });

  it("shows queued alerts one at a time in order", async () => {
    const { scene, input, root } = setup();
    try {
      root.render(createElement(AlertHost));
      Alert.alert("First");
      Alert.alert("Second");
      await settle(root);
      expect(labels(scene)).toEqual(["First", "OK"]);
      focus(scene, "OK");
      press(input);
      await settle(root);
      expect(labels(scene)).toEqual(["Second", "OK"]);
      focus(scene, "OK");
      press(input);
      await settle(root);
      expect(labels(scene)).toEqual([]);
    } finally {
      root.unmount();
      input.dispose();
    }
  });

  it("shows the first three of more buttons and rejects non-string titles", () => {
    expect(() =>
      Alert.alert("Too many", undefined, [
        { text: "1" },
        { text: "2" },
        { text: "3" },
        { text: "4" },
      ]),
    ).not.toThrow();
    expect(() => Alert.alert(5 as never)).toThrow(/C03_ALERT/);
  });
});

describe("Alert host ownership", () => {
  it("is rendered next to the application by mountApplication and retired with it", async () => {
    const scene = new RecordingSceneGraph(),
      app = mountApplication(
        {
          scene,
          viewport: { width: 640, height: 360 },
          text,
          onError() {},
        },
        { createContent: () => ({ element: createElement(Text, {}, "App") }) },
      );
    try {
      await app.whenCommitted();
      expect(labels(scene)).toEqual(["App"]);
      Alert.alert("From the app", "Hello");
      await app.whenCommitted();
      await Promise.resolve();
      expect(labels(scene)).toEqual(expect.arrayContaining(["App", "From the app", "Hello", "OK"]));
      // Back belongs to the alert while it is up.
      expect(app.input.dispatch({ key: "back", phase: "down" })).toBe(true);
      Alert.alert("Pending");
    } finally {
      await app.dispose();
    }
    expect(scene.nodes.size).toBe(1);
    // A pending alert does not leak into the next application.
    const next = new RecordingSceneGraph(),
      second = mountApplication(
        { scene: next, viewport: { width: 640, height: 360 }, text, onError() {} },
        { createContent: () => ({ element: createElement(Text, {}, "Again") }) },
      );
    try {
      await second.whenCommitted();
      await Promise.resolve();
      expect(labels(next)).toEqual(["Again"]);
    } finally {
      await second.dispose();
    }
  });
});

describe("Alert focus return", () => {
  const opener = (scene: RecordingSceneGraph) =>
    all(scene.root).find((node) => node.fields.id === "opener")!;
  const focusWrites = (scene: RecordingSceneGraph, id: number) =>
    scene.operations.filter(
      (operation) =>
        operation.field === "gainFocus" && operation.value === true && operation.node === id,
    ).length;

  for (const [name, raise] of [
    ["queued alerts", () => (Alert.alert("First"), Alert.alert("Second"))],
    [
      "an alert raised by another alert's button",
      () => Alert.alert("Confirm", undefined, [{ text: "OK", onPress: () => Alert.alert("Done") }]),
    ],
  ] as const)
    it(`returns focus to the opener after ${name}`, async () => {
      const { scene, input, root } = setup();
      try {
        root.render(
          createElement(
            "group" as never,
            null,
            createElement(Pressable, { nativeID: "opener", style: { width: 10, height: 10 } }),
            createElement(AlertHost),
          ),
        );
        await settle(root);
        input.observeFocus("opener", true);
        await settle(root);
        raise();
        await settle(root);
        const before = focusWrites(scene, opener(scene).id);
        for (const label of [labels(scene).at(-1)!, "OK"]) {
          focus(scene, label);
          press(input);
          await settle(root);
        }
        expect(labels(scene)).toEqual([]);
        expect(focusWrites(scene, opener(scene).id) - before).toBe(1);
      } finally {
        root.unmount();
        input.dispose();
      }
    });
});
