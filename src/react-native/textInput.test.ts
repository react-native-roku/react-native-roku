import { NativeInput } from "./NativeInput";
import { createElement, createRef } from "react";
import { developmentWarnings } from "../host/degrade.fixture";
import { expect, it, vi } from "vitest";
import { TextInput, type NativeTextInputHandle, type NativeTextInputProps } from "./textInput";
import { createNativeRoot } from "./createNativeRoot";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { validateTextEntryRequest } from "../services/textEntryRequest";
import { NativeSystemState } from "./NativeSystemState";

it("updates an imperative read-only clock label and masks secure values", async () => {
  const scene = new RecordingSceneGraph(),
    ref = createRef<NativeTextInputHandle>();
  const root = createNativeRoot(scene, {
    viewport: { width: 800, height: 600 },
    text: {
      prepare() {},
      metrics: () => ({
        lineHeight: 20,
        width: (value: string) => value.length * 7,
      }),
    },
  });
  try {
    root.render(
      createElement(TextInput, {
        ref,
        editable: false,
        defaultValue: "0:00",
        style: { width: 100, height: 30 },
      }),
    );
    await root.whenCommitted();
    ref.current!.setNativeProps({ text: "1:20" });
    await root.whenCommitted();
    expect([...scene.nodes.values()].some((node) => node.fields.text === "1:20")).toBe(true);
    root.render(createElement(TextInput, { ref, secureTextEntry: true, value: "secret" }));
    await root.whenCommitted();
    expect([...scene.nodes.values()].some((node) => node.fields.text === "••••••")).toBe(true);
    ref.current!.focus();
    expect(ref.current!.isFocused()).toBe(false);
    expect([...scene.nodes.values()].some((node) => node.fields.text === "••••••")).toBe(true);
  } finally {
    root.unmount();
  }
  expect(scene.nodes.size).toBe(1);
});

const warnings = developmentWarnings();

it("ignores non-string values and keeps an active draft editable", async () => {
  const scene = new RecordingSceneGraph();
  const ref = createRef<NativeTextInputHandle>();
  const updates: string[] = [];
  const root = createNativeRoot(scene, {
    viewport: { width: 800, height: 600 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 40 }) },
    textEntry: {
      open(request) {
        validateTextEntryRequest(request);
        updates.push(request.text);
        return {
          result: new Promise<string | null>(() => {}),
          setText(text) {
            updates.push(text);
            return true;
          },
          close() {},
        };
      },
    },
  });
  const render = async (key: string, props: Record<string, unknown>) => {
    root.render(createElement(TextInput, { ref, key, secureTextEntry: true, ...props }));
    await root.whenCommitted();
  };
  try {
    await render("first", { defaultValue: 123456 });
    ref.current!.focus();
    expect(updates).toEqual([""]);
    await render("second", { defaultValue: "safe", value: 123456 });
    ref.current!.focus();
    expect(updates).toEqual(["", "safe"]);
    ref.current!.setNativeProps({ text: 123456 });
    ref.current!.setNativeProps({ text: "draft" });
    await render("second", { value: null });
    expect(ref.current!.isFocused()).toBe(true);
    expect(updates).toEqual(["", "safe", "draft"]);
    expect([...scene.nodes.values()].some((node) => node.fields.text === "•••••")).toBe(true);
    await render("second", { value: "controlled" });
    expect(updates.at(-1)).toBe("controlled");
    expect(warnings.count("C04_INPUT_TEXT")).toBe(1);
    expect(warnings.all().join(" ")).not.toContain("123456");
  } finally {
    root.unmount();
  }
});

it("keeps a transparent numeric placeholder separate from the controlled text color", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 300, height: 120 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 40 }) },
  });
  const render = async (value: string) => {
    root.render(
      createElement(TextInput, {
        value,
        style: { color: "red" },
        placeholder: "Search",
        placeholderTextColor: 0,
      }),
    );
    await root.whenCommitted();
    const shown = value || "Search";
    return [...scene.nodes.values()].find((node) => node.fields.text === shown)?.fields.color;
  };
  try {
    expect(await render("")).toBe("0x00000000");
    expect(await render("Title")).toBe("0xFF0000FF");
    expect(await render("")).toBe("0x00000000");
    expect(warnings.count("C05_COLOR")).toBe(0);
  } finally {
    root.unmount();
  }
});

it("resolves TextInput alignment for the placeholder and entered text in either direction", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 300, height: 120 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: (v: string) => v.length * 8 }) },
  });
  const render = async (props: NativeTextInputProps, shown: string) => {
    root.render(createElement(TextInput, { ...props, placeholder: "Search" }));
    await root.whenCommitted();
    return [...scene.nodes.values()].find((node) => node.fields.text === shown)?.fields.horizAlign;
  };
  try {
    expect(await render({ textAlign: "start", style: { direction: "ltr" } }, "Search")).toBe(
      "left",
    );
    expect(
      await render({ textAlign: "end", style: { direction: "ltr" }, value: "Title" }, "Title"),
    ).toBe("right");
    expect(
      await render({ textAlign: "end", style: { direction: "rtl" }, value: "Title" }, "Title"),
    ).toBe("left");
    expect(await render({ textAlign: "start", style: { writingDirection: "rtl" } }, "Search")).toBe(
      "right",
    );
    expect(await render({ textAlign: "right", style: { textAlign: "center" } }, "Search")).toBe(
      "right",
    );
    expect(await render({ style: { textAlign: "center" } }, "Search")).toBe("center");
  } finally {
    root.unmount();
  }
});

it("retains the native editor and accepted text through notification callback faults", async () => {
  const scene = new RecordingSceneGraph();
  const ref = createRef<NativeTextInputHandle>();
  const calls: string[] = [];
  let finish!: (value: string | null) => void;
  const root = createNativeRoot(scene, {
    viewport: { width: 800, height: 600 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: (v: string) => v.length * 8 }) },
    services: {
      storage: { read: async () => null, write: async () => {} },
      randomUUID: () => "fixture",
      randomBytes: (size) => new Uint8Array(size),
      textEntry: {
        open() {
          return { result: new Promise((resolve) => (finish = resolve)), close() {} };
        },
      },
    },
  });
  try {
    root.render(
      createElement(TextInput, {
        ref,
        onFocus: () => {
          calls.push("focus");
          throw new Error("focus callback threw");
        },
        onChangeText: () => {
          calls.push("text");
          throw new Error("change text callback threw");
        },
        onChange: ({ nativeEvent }) => calls.push("change " + nativeEvent.text),
        onSubmitEditing: async ({ nativeEvent }) => {
          calls.push("submit " + nativeEvent.text);
          throw new Error("submit callback rejected");
        },
        onEndEditing: () => calls.push("end"),
        onBlur: () => calls.push("blur"),
      }),
    );
    await root.whenCommitted();
    ref.current!.focus();
    expect(ref.current!.isFocused()).toBe(true);
    finish("accepted");
    await Promise.resolve();
    await root.whenCommitted();
    expect(calls).toEqual(["focus", "text", "change accepted", "submit accepted", "end", "blur"]);
    expect(ref.current!.isFocused()).toBe(false);
    expect([...scene.nodes.values()].some((node) => node.fields.text === "accepted")).toBe(true);
    expect(warnings.count("C07_TEXT_INPUT_CALLBACK")).toBe(1);
  } finally {
    root.unmount();
  }
});

it("uses the admitted keyboard and fences canceled or unmounted results", async () => {
  const scene = new RecordingSceneGraph(),
    ref = createRef<NativeTextInputHandle>();
  const changes: string[] = [],
    submitted: string[] = [],
    requests: unknown[] = [];
  let finish!: (value: string | null) => void;
  let closes = 0,
    blurs = 0;
  const root = createNativeRoot(scene, {
    viewport: { width: 800, height: 600 },
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
    },
    services: {
      storage: { read: async () => null, write: async () => {} },
      randomUUID: () => "fixture",
      randomBytes: (length) => new Uint8Array(length),
      textEntry: {
        open(request) {
          requests.push(request);
          return {
            result: new Promise((resolve) => {
              finish = resolve;
            }),
            close() {
              closes++;
            },
          };
        },
      },
    },
  });
  try {
    root.render(
      createElement(TextInput, {
        ref,
        defaultValue: "before",
        accessibilityLabel: "Name",
        maxLength: 5,
        onChangeText: (text) => changes.push(text),
        onSubmitEditing: (event) => submitted.push(event.nativeEvent.text),
        onBlur: () => {
          blurs++;
        },
      }),
    );
    await root.whenCommitted();
    ref.current!.focus();
    ref.current!.focus();
    expect(requests).toHaveLength(1);
    expect(ref.current!.isFocused()).toBe(true);
    finish("Guest!");
    await Promise.resolve();
    await root.whenCommitted();
    expect(changes).toEqual(["Guest"]);
    expect(submitted).toEqual(["Guest"]);
    expect(blurs).toBe(1);
    expect(ref.current!.isFocused()).toBe(false);
    expect([...scene.nodes.values()].some((node) => node.fields.text === "Guest")).toBe(true);
    ref.current!.focus();
    ref.current!.blur();
    finish("canceled");
    await Promise.resolve();
    expect(changes).toEqual(["Guest"]);
    expect(closes).toBe(1);
    ref.current!.focus();
    root.unmount();
    finish("retired");
    await Promise.resolve();
    expect(changes).toEqual(["Guest"]);
    expect(closes).toBe(2);
    expect(scene.nodes.size).toBe(1);
  } finally {
    root.unmount();
  }
});

it("keeps one public ref, reads current text and retires keyboard requests on background/replacement", async () => {
  const scene = new RecordingSceneGraph(),
    ref = createRef<NativeTextInputHandle>();
  const system = new NativeSystemState({ appState: "active" });
  const requests: { text: string; title: string }[] = [];
  const replies: ((value: string | null) => void)[] = [];
  const changes: string[] = [];
  let closes = 0;
  const root = createNativeRoot(scene, {
    system,
    viewport: { width: 800, height: 600 },
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
    },
    services: {
      storage: { read: async () => null, write: async () => {} },
      randomUUID: () => "fixture",
      randomBytes: (length) => new Uint8Array(length),
      textEntry: {
        open(request) {
          requests.push(request);
          return {
            result: new Promise((resolve) => replies.push(resolve)),
            close() {
              closes++;
            },
          };
        },
      },
    },
  });
  try {
    const render = (key: string) =>
      root.render(
        createElement(TextInput, {
          key,
          ref,
          nativeID: "same-entry",
          defaultValue: "Initial",
          "aria-label": "Current name",
          onChangeText: (value) => changes.push(value),
        }),
      );
    render("old");
    await root.whenCommitted();
    const old = ref.current!;
    old.focus();
    replies[0]("Updated");
    await Promise.resolve();
    await root.whenCommitted();
    expect(ref.current).toBe(old);
    old.focus();
    expect(requests[1]).toMatchObject({ text: "Updated", title: "Current name" });
    system.publish({ appState: "background" });
    expect(closes).toBe(1);
    expect(old.isFocused()).toBe(false);
    replies[1]("Late background edit");
    await Promise.resolve();
    old.focus();
    expect(requests).toHaveLength(2);
    expect(changes).toEqual(["Updated"]);
    system.publish({ appState: "active" });
    old.focus();
    expect(requests).toHaveLength(3);
    render("replacement");
    await root.whenCommitted();
    expect(closes).toBe(2);
    old.focus();
    old.clear();
    expect(old.isFocused()).toBe(false);
    const before = scene.operations.length;
    old.setNativeProps({ text: "stale" });
    old.setNativeProps({ text: "stale", style: { opacity: 0 } });
    expect(scene.operations).toHaveLength(before);
    expect(warnings.count("RETIRED_VIEW")).toBe(1);
    replies[2]("Late replacement edit");
    await Promise.resolve();
    await root.whenCommitted();
    expect(requests).toHaveLength(3);
    expect(changes).toEqual(["Updated"]);
    ref.current!.focus();
    expect(requests.at(-1)?.text).toBe("Initial");
  } finally {
    root.unmount();
  }
  expect(scene.nodes.size).toBe(1);
  expect(scene.listenerCount).toBe(0);
  expect(system.listenerCount).toBe(0);
});

it("honors editing gates, input-mode precedence and observed editor completion", async () => {
  const scene = new RecordingSceneGraph();
  const ref = createRef<NativeTextInputHandle>();
  const close = vi.fn();
  const domains: string[] = [],
    ended: string[] = [];
  let finish!: (value: string | null) => void;
  const root = createNativeRoot(scene, {
    viewport: { width: 640, height: 360 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 80 }) },
    services: {
      storage: { read: async () => null, write: async () => {} },
      randomUUID: () => "fixture",
      randomBytes: (size) => new Uint8Array(size),
      textEntry: {
        open(request) {
          domains.push(request.domain ?? "");
          return {
            result: new Promise<string | null>((done) => {
              finish = done;
            }),
            close,
          };
        },
      },
    },
  });
  async function render(props: Record<string, unknown>) {
    root.render(
      createElement(TextInput, {
        ref,
        defaultValue: "initial",
        onEndEditing: (event) => ended.push(event.nativeEvent.text),
        ...props,
      }),
    );
    await root.whenCommitted();
  }
  try {
    for (const props of [
      { readOnly: true, editable: true },
      { showSoftInputOnFocus: false },
      { inputMode: "none" },
    ]) {
      await render(props);
      ref.current!.focus();
      expect(domains).toEqual([]);
    }
    await render({
      readOnly: false,
      editable: false,
      inputMode: "email",
      keyboardType: "number-pad",
    });
    ref.current!.focus();
    expect(domains).toEqual(["email"]);
    finish("final");
    await Promise.resolve();
    await root.whenCommitted();
    expect(ended).toEqual(["final"]);
    await render({ inputMode: "tel" });
    ref.current!.focus();
    expect(domains.at(-1)).toBe("numeric");
    await render({ inputMode: "tel", readOnly: true });
    expect(close).toHaveBeenCalledOnce();
    expect(ref.current!.isFocused()).toBe(false);
    expect(ended).toEqual(["final", "final"]);
    finish("stale");
    await Promise.resolve();
    expect(ended).toEqual(["final", "final"]);
  } finally {
    root.unmount();
  }
});

it("distinguishes remote press events and dialog facts from mobile keyboard properties", async () => {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const requests: unknown[] = [],
    seen: string[] = [];
  let finish!: (text: string | null) => void;
  const root = createNativeRoot(scene, {
    input,
    viewport: { width: 300, height: 120 },
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 15, width: (text: string) => text.length * 6 }),
    },
    services: {
      storage: { read: async () => null, write: async () => {} },
      randomUUID: () => "fixture",
      randomBytes: (n) => new Uint8Array(n),
      textEntry: {
        open(request) {
          requests.push(request);
          return {
            result: new Promise<string | null>((done) => {
              finish = done;
            }),
            close() {},
          };
        },
      },
    },
  });
  const ref = createRef<NativeTextInputHandle>();
  const mobile: Record<string, unknown> = {
    blurOnSubmit: false,
    enterKeyHint: "search",
    forwardedRef: () => seen.push("forwardedRef"),
    hasTVPreferredFocus: true,
    numberOfLines: 4,
    rows: 3,
    onContentSizeChange: () => seen.push("contentSize"),
    onKeyPress: () => seen.push("key"),
    onScroll: () => seen.push("scroll"),
    rejectResponderTermination: true,
    removeClippedSubviews: true,
    returnKeyType: "search",
    scrollEnabled: false,
    selection: { start: 1, end: 2 },
    submitBehavior: "newline",
  };
  async function run(props: Record<string, unknown>) {
    root.render(
      createElement(TextInput, {
        ...props,
        ref,
        nativeID: "editor",
        value: "sample",
        multiline: true,
        onPressIn: () => seen.push("in"),
        onPressOut: () => seen.push("out"),
        onPress: () => seen.push("press"),
        onSubmitEditing: () => seen.push("submit"),
        onEndEditing: () => seen.push("end"),
      }),
    );
    await root.whenCommitted();
    root.flush();
    input.observeFocus("editor", true);
    await root.whenCommitted();
    const fields = scene.snapshot();
    const start = requests.length;
    input.dispatch({ key: "select", phase: "down" });
    input.dispatch({ key: "select", phase: "up" });
    expect(ref.current!.isFocused()).toBe(true);
    expect(requests.length).toBe(start + 1);
    finish("sample");
    await Promise.resolve();
    await root.whenCommitted();
    expect(seen.splice(0)).toEqual(["in", "out", "press", "submit", "end"]);
    return { fields, request: requests.at(-1) };
  }
  try {
    const baseline = await run({});
    for (const [key, value] of Object.entries(mobile))
      expect(await run({ [key]: value }), key).toEqual(baseline);
  } finally {
    root.unmount();
    input.dispose();
  }
});

it("shortens only the dialog title and keeps the draft and Unicode clusters intact", async () => {
  const scene = new RecordingSceneGraph();
  const ref = createRef<NativeTextInputHandle>();
  const titles: string[] = [];
  const root = createNativeRoot(scene, {
    viewport: { width: 800, height: 600 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 40 }) },
    textEntry: {
      open(request) {
        validateTextEntryRequest(request);
        titles.push(request.title);
        expect(request.text).toBe("draft");
        return { result: new Promise<string | null>(() => {}), close() {} };
      },
    },
  });
  const prefix = "a".repeat(254);
  const render = async (props: NativeTextInputProps) => {
    root.render(createElement(TextInput, { ref, defaultValue: "draft", ...props }));
    await root.whenCommitted();
    ref.current!.focus();
    expect(ref.current!.isFocused()).toBe(true);
    ref.current!.blur();
  };
  try {
    await render({ "aria-label": prefix + "🙂", accessibilityLabel: "Other" });
    expect(warnings.count("C07_TEXT_ENTRY")).toBe(0);
    await render({ accessibilityLabel: prefix + "🙂 more" });
    await render({ placeholder: prefix + "e\u0301 more" });
    expect(titles).toEqual([prefix + "🙂", prefix + "…", prefix + "…"]);
    expect(warnings.count("C07_TEXT_ENTRY")).toBe(1);
  } finally {
    root.unmount();
  }
});

it.each([
  { maxLength: 0, nativeLimit: 1, logicalLimit: 0 },
  { maxLength: 5000, nativeLimit: 4096, logicalLimit: 4096 },
  { maxLength: "auto" as unknown as number, nativeLimit: 4096, logicalLimit: 4096 },
])(
  "keeps the keyboard usable with maxLength $maxLength",
  async ({ maxLength, nativeLimit, logicalLimit }) => {
    const ref = createRef<NativeTextInputHandle>();
    const limits: number[] = [];
    const submitted: string[] = [];
    let finish!: (value: string | null) => void;
    const root = createNativeRoot(new RecordingSceneGraph(), {
      viewport: { width: 800, height: 600 },
      text: {
        prepare() {},
        metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 7 }),
      },
      services: {
        storage: { read: async () => null, write: async () => {} },
        randomUUID: () => "fixture",
        randomBytes: (length) => new Uint8Array(length),
        textEntry: {
          open(request) {
            validateTextEntryRequest(request);
            limits.push(request.maxLength);
            return {
              result: new Promise((resolve) => {
                finish = resolve;
              }),
              close() {},
            };
          },
        },
      },
    });
    try {
      root.render(
        createElement(TextInput, {
          ref,
          maxLength,
          onSubmitEditing: ({ nativeEvent }) => submitted.push(nativeEvent.text),
        }),
      );
      await root.whenCommitted();
      ref.current!.focus();
      expect(limits).toEqual([nativeLimit]);
      expect(ref.current!.isFocused()).toBe(true);
      finish("x".repeat(5001));
      await Promise.resolve();
      await root.whenCommitted();
      expect(submitted).toEqual(["x".repeat(logicalLimit)]);
    } finally {
      root.unmount();
    }
  },
);

it("reports keyboard focus and blur only once per edit with a remote focus target", async () => {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const ref = createRef<NativeTextInputHandle>();
  const calls: string[] = [];
  let finish!: (value: string | null) => void;
  const root = createNativeRoot(scene, {
    input,
    viewport: { width: 800, height: 600 },
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
    },
    services: {
      storage: { read: async () => null, write: async () => {} },
      randomUUID: () => "fixture",
      randomBytes: (size) => new Uint8Array(size),
      textEntry: {
        open() {
          return {
            result: new Promise((resolve) => {
              finish = resolve;
            }),
            close() {},
          };
        },
      },
    },
  });
  try {
    root.render(
      createElement(TextInput, {
        nativeID: "editor",
        ref,
        onFocus: () => calls.push("focus"),
        onBlur: () => calls.push("blur"),
      }),
    );
    await root.whenCommitted();
    input.observeFocus("editor", true);
    await root.whenCommitted();
    input.dispatch({ key: "select", phase: "down" });
    input.dispatch({ key: "select", phase: "up" });
    expect(ref.current!.isFocused()).toBe(true);
    input.observeFocus("editor", false);
    await root.whenCommitted();
    finish("accepted");
    await Promise.resolve();
    await root.whenCommitted();
    expect(ref.current!.isFocused()).toBe(false);
    expect(calls).toEqual(["focus", "blur"]);
  } finally {
    root.unmount();
    input.dispose();
  }
});
