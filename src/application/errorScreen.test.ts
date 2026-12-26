import { createElement, useState } from "react";
import { expect, it } from "vitest";
import { mountApplication, type RokuApplicationContext } from "./mountApplication";
import { errorCode } from "./errorScreen";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { NativeSystemState } from "../react-native/NativeSystemState";
import { Pressable, Text, View } from "../react-native/primitives";

function fixture() {
  const scene = new RecordingSceneGraph(),
    errors: string[] = [];
  const context: RokuApplicationContext = {
    scene,
    system: new NativeSystemState({ appState: "active" }),
    viewport: { width: 640, height: 360 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: (value) => value.length * 8 }) },
    onError: (error, kind) => errors.push(`${kind}: ${error.message}`),
  };
  const texts = () =>
    [...scene.nodes.values()]
      .filter((node) => node.type === "label" && typeof node.fields.text === "string")
      .map((node) => node.fields.text as string);
  return { scene, context, errors, texts };
}
const settle = async (app: { whenCommitted(): Promise<void> }) => {
  for (let index = 0; index < 6; index++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    // A failed commit rejects until a later commit (the error screen) succeeds.
    await app.whenCommitted().catch(() => undefined);
  }
};

it("shows an error screen instead of a blank one after a render error, and reloads the app", async () => {
  const f = fixture();
  let broken = true;
  function Screen() {
    if (broken) throw Error("[Roku C99_TEST_FAILURE] the screen broke");
    return createElement(Text, null, "Recovered screen");
  }
  const app = mountApplication(f.context, {
    webRuntime: "host",
    createContent: () => ({ element: createElement(Screen) }),
  });
  try {
    await settle(app);
    expect(f.errors.some((error) => error.startsWith("uncaught: [Roku C99_TEST_FAILURE]"))).toBe(
      true,
    );
    expect(f.texts()).toEqual(
      expect.arrayContaining(["Something went wrong", "Error C99_TEST_FAILURE", "Reload"]),
    );
    broken = false;
    app.input.observeFocus("roku-error-reload", true);
    app.remote({ key: "select", phase: "down" });
    app.remote({ key: "select", phase: "up" });
    await settle(app);
    expect(f.texts()).toEqual(["Recovered screen"]);
  } finally {
    await app.dispose();
  }
  expect(f.scene.nodes.size).toBe(1);
});

it("keeps drawing the app when a border width is negative", async () => {
  const f = fixture();
  const app = mountApplication(f.context, {
    webRuntime: "host",
    createContent: () => ({
      element: createElement(View, {
        style: { width: 20, height: 20, borderWidth: -1, backgroundColor: "red" },
      }),
    }),
  });
  try {
    await settle(app);
    expect(f.errors).toEqual([]);
    expect(f.texts()).toEqual([]);
    expect([...f.scene.nodes.values()].some((node) => node.fields.color === "0xFF0000FF")).toBe(
      true,
    );
  } finally {
    await app.dispose();
  }
});

it("shows the error screen for a failure in the native commit too", async () => {
  const f = fixture();
  const set = f.scene.set.bind(f.scene);
  f.scene.set = (node, field, value) => {
    if (field === "color" && value === "0xFF0000FF")
      throw Error("[Roku C99_NATIVE_WRITE] native color write failed");
    set(node, field, value);
  };
  const app = mountApplication(f.context, {
    webRuntime: "host",
    createContent: () => ({
      element: createElement(View, {
        style: { width: 20, height: 20, backgroundColor: "red" },
      }),
    }),
  });
  try {
    await settle(app);
    expect(f.errors.some((error) => /^uncaught: .*C99_NATIVE_WRITE/.test(error))).toBe(true);
    expect(f.texts()).toEqual(
      expect.arrayContaining(["Something went wrong", "Error C99_NATIVE_WRITE"]),
    );
  } finally {
    await app.dispose();
  }
});

it("keeps the app running when a key handler's update fails to render", async () => {
  const f = fixture();
  function Crash(): never {
    throw Error("[Roku C99_KEY_FAILURE] the press broke");
  }
  function Screen() {
    const [crashed, setCrashed] = useState(false);
    return createElement(
      View,
      null,
      createElement(Pressable, {
        nativeID: "crash",
        hasTVPreferredFocus: true,
        onPress: () => setCrashed(true),
        style: { width: 100, height: 40 },
      }),
      crashed ? createElement(Crash) : null,
    );
  }
  const app = mountApplication(f.context, {
    webRuntime: "host",
    createContent: () => ({ element: createElement(Screen) }),
  });
  try {
    await settle(app);
    app.input.observeFocus("crash", true);
    // Roku closes a channel whose input handler throws.
    expect(() => {
      app.remote({ key: "select", phase: "down" });
      app.remote({ key: "select", phase: "up" });
    }).not.toThrow();
    await settle(app);
    expect(f.errors.some((error) => /^uncaught: .*C99_KEY_FAILURE/.test(error))).toBe(true);
    expect(f.texts()).toEqual(
      expect.arrayContaining(["Something went wrong", "Error C99_KEY_FAILURE"]),
    );
  } finally {
    await app.dispose();
  }
});

it("reads the error code from a host error message", () => {
  expect(errorCode(Error("[Roku C04_FONT_FACE] Physical family Inter"))).toBe("C04_FONT_FACE");
  expect(errorCode(Error("C04_FONT_FACE: No configured faces"))).toBe("C04_FONT_FACE");
  expect(errorCode(Error("plain failure"))).toBeUndefined();
});
