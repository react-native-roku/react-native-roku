import { createElement, createRef, type ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDegradedForTests } from "../host/degrade";
import { normalizeAccessibility } from "./accessibility";
import { createNativeRoot } from "./createNativeRoot";
import { NativeSystemState } from "./NativeSystemState";
import { NativeInput } from "./NativeInput";
import { useNativeHost, type NativeHostContextValue } from "./nativeHostContext";
import { View, Text, Pressable } from "./primitives";
import { findNodeHandle, type NativeViewHandle } from "./nativeViewHandle";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { FlatList } from "./flatList";
import { Image } from "./image";
import { TextInput } from "./textInput";
import { ScrollView } from "./scrollView";
import { SectionList } from "./sectionList";
import { TouchableHighlight } from "./touchables";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
};
function fixture() {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const speech: { message: string; queue?: boolean }[] = [];
  const system = new NativeSystemState({ screenReader: true }, (message, options) =>
    speech.push({ message, queue: options?.queue }),
  );
  let host!: NativeHostContextValue;
  function Probe() {
    host = useNativeHost();
    return null;
  }
  const root = createNativeRoot(scene, {
    input,
    system,
    text,
    viewport: { width: 800, height: 600 },
  });
  return {
    scene,
    input,
    system,
    speech,
    root,
    get host() {
      return host;
    },
    async render(element: Parameters<typeof root.render>[0]) {
      root.render(createElement(View, {}, createElement(Probe), element));
      await root.whenCommitted();
    },
    focus(id: string) {
      const node = [...scene.nodes.values()].find((node) => node.fields.id === id)!;
      scene.emit(node, "focusedChild", id);
    },
    dispose() {
      root.unmount();
      input.dispose();
      expect(scene.nodes.size).toBe(1);
    },
  };
}

describe("committed accessibility semantics (host contracts; firmware speech pending)", () => {
  it("publishes and clears semantics when a plain container becomes interactive", async () => {
    const f = fixture();
    const style = { width: 180, height: 90 };
    const child = createElement(Text, { nativeID: "child" }, "Item");
    const plain = () => createElement(View, { style }, child);
    try {
      await f.render(plain());
      const initial = f.host.placement("child")!;
      expect(initial.accessibilityHidden).toBe(false);
      await f.render(createElement(View, { style, "aria-hidden": true }, child));
      expect(f.host.placement("child")?.accessibilityHidden).toBe(true);
      await f.render(
        createElement(
          View,
          { style, nativeID: "control", focusable: true, "aria-label": "Play" },
          child,
        ),
      );
      const parent = f.host.placement("control")!;
      expect(parent.accessibility?.label).toBe("Play");
      expect(parent.focusable).toBe(true);
      expect(f.host.placement("child")?.accessibilityHidden).toBe(false);
      await f.render(plain());
      expect(f.host.placement("control")).toBeUndefined();
      expect(f.host.placement("child")?.handle).toBe(initial.handle);
    } finally {
      f.dispose();
    }
  });
  it("uses ARIA range and disabled values on Text before their React Native aliases", async () => {
    const f = fixture();
    try {
      await f.render(
        createElement(
          Text,
          {
            nativeID: "range",
            accessibilityValue: { min: 0, now: 3, max: 10 },
            accessibilityState: { disabled: true },
            "aria-valuemax": 5,
            "aria-disabled": false,
          },
          "Progress",
        ),
      );
      const semantics = f.host.placement("range")?.accessibility;
      expect(semantics?.value).toMatchObject({ min: 0, now: 3, max: 5 });
      expect(semantics?.state.disabled).toBe(false);
    } finally {
      f.dispose();
    }
  });

  it("updates Text announcements using the React Native live-region modes", async () => {
    const f = fixture();
    const render = (mode: "polite" | "assertive" | "none", message: string) =>
      f.render(createElement(Text, { nativeID: "notice", accessibilityLiveRegion: mode }, message));
    try {
      await render("polite", "Ready");
      await render("polite", "Ready");
      await render("assertive", "Failed");
      await render("none", "Silent");
      expect(f.speech).toEqual([
        { message: "Ready", queue: true },
        { message: "Failed", queue: false },
      ]);
    } finally {
      f.dispose();
    }
  });

  it("keeps Image rendered while aria-hidden toggles its accessibility exposure", async () => {
    const f = fixture();
    const render = (hidden: boolean) =>
      f.render(
        createElement(
          View,
          { accessible: true },
          createElement(Image, {
            nativeID: "poster",
            source: "pkg:/poster.png",
            accessible: true,
            "aria-hidden": hidden,
            accessibilityElementsHidden: true,
            style: { width: 80, height: 60 },
          }),
        ),
      );
    try {
      await render(false);
      expect(f.host.placement("poster")?.accessibilityHidden).toBe(false);
      const poster = [...f.scene.nodes.values()].find((node) => node.type === "poster");
      expect(poster?.fields.uri).toBe("pkg:/poster.png");
      await render(true);
      expect(f.host.placement("poster")?.accessibilityHidden).toBe(true);
      await render(false);
      expect(f.host.placement("poster")?.accessibilityHidden).toBe(false);
      expect([...f.scene.nodes.values()].find((node) => node.type === "poster")).toBe(poster);
    } finally {
      f.dispose();
    }
  });

  it("parses ARIA IDREF whitespace separately from explicit RN label identities", () => {
    expect(
      normalizeAccessibility({
        "aria-labelledby": " \tsecond\nfirst\r\fmissing  second ",
        accessibilityLabelledBy: ["native"],
      }).labelledBy,
    ).toEqual(["second", "first", "missing", "second"]);
    expect(normalizeAccessibility({ "aria-labelledby": "first,second" }).labelledBy).toEqual([
      "first,second",
    ]);
    expect(normalizeAccessibility({ "aria-labelledby": "first\u00a0second" }).labelledBy).toEqual([
      "first\u00a0second",
    ]);
    expect(
      normalizeAccessibility({ "aria-labelledby": "", accessibilityLabelledBy: ["native"] })
        .labelledBy,
    ).toEqual([]);
    expect(normalizeAccessibility({ accessibilityLabelledBy: "first second" }).labelledBy).toEqual([
      "first second",
    ]);
    const ids = ["second", "first"];
    const normalized = normalizeAccessibility({ accessibilityLabelledBy: ids });
    ids.reverse();
    expect(normalized.labelledBy).toEqual(["second", "first"]);
    expect(Object.isFrozen(normalized.labelledBy)).toBe(true);
  });

  it("resolves ordered committed labels and retires missing or replaced sources", async () => {
    const f = fixture();
    const render = (first: string | null, second: string, sourceKey = "original") =>
      f.render(
        createElement(
          View,
          {},
          first === null ? null : createElement(Text, { key: sourceKey, nativeID: "first" }, first),
          createElement(Text, { key: "second", nativeID: "second" }, second),
          createElement(Pressable, {
            key: "control",
            nativeID: "relationship-control",
            role: "button",
            "aria-labelledby": " second\tmissing first second ",
            accessibilityLabel: "Fallback",
          }),
        ),
      );
    try {
      await render("Alpha", "Beta");
      expect(f.speech).toEqual([]);
      f.focus("relationship-control");
      expect(f.speech.at(-1)?.message).toBe("Beta Alpha Beta, button");
      await render("Updated", "Beta");
      await render("Updated", "Beta");
      expect(f.speech.map((entry) => entry.message)).toEqual([
        "Beta Alpha Beta, button",
        "Beta Updated Beta, button",
      ]);
      await render(null, "Beta");
      expect(f.speech.at(-1)?.message).toBe("Beta Beta, button");
      await render("Replacement", "Beta", "replacement");
      expect(f.speech.at(-1)?.message).toBe("Beta Replacement Beta, button");
      await render(null, "");
      expect(f.speech.at(-1)?.message).toBe("Fallback, button");
    } finally {
      f.dispose();
    }
  });

  it.each([false, true])(
    "resolves modal exposure before labels regardless of source order (%s)",
    async (sourceFirst) => {
      const f = fixture();
      const source = createElement(Text, { key: "source", nativeID: "outside-label" }, "Outside");
      const dialog = createElement(
        View,
        { key: "dialog", nativeID: "relationship-dialog", "aria-modal": true },
        createElement(Pressable, {
          nativeID: "relationship-control",
          role: "button",
          "aria-labelledby": "outside-label",
          accessibilityLabel: "Inside",
        }),
      );
      try {
        await f.render(
          createElement(View, {}, ...(sourceFirst ? [source, dialog] : [dialog, source])),
        );
        expect(f.host.placement("outside-label")?.accessibilityHidden).toBe(true);
        f.focus("relationship-control");
        expect(f.speech.at(-1)?.message).toBe("Inside, button");
      } finally {
        f.dispose();
      }
    },
  );

  it.each([false, true])(
    "bounds cyclic label relationships without tree-order-dependent chaining (%s)",
    async (reverse) => {
      const f = fixture();
      const labels = [
        createElement(
          Text,
          { key: "alpha", nativeID: "alpha", "aria-labelledby": "beta" },
          "Alpha",
        ),
        createElement(Text, { key: "beta", nativeID: "beta", "aria-labelledby": "alpha" }, "Beta"),
      ];
      if (reverse) labels.reverse();
      try {
        await f.render(
          createElement(
            View,
            {},
            ...labels,
            createElement(Pressable, {
              nativeID: "relationship-control",
              role: "button",
              "aria-labelledby": "alpha beta",
            }),
          ),
        );
        f.focus("relationship-control");
        expect(f.speech.at(-1)?.message).toBe("Alpha Beta, button");
      } finally {
        f.dispose();
      }
    },
  );

  it("keeps hidden label exposure, replacement live speech and stale native focus bounded", async () => {
    const f = fixture();
    const render = (hidden: boolean, identity = "first", text = "Caption") =>
      f.render(
        createElement(
          View,
          {},
          createElement(Text, { key: "caption", nativeID: "caption", "aria-hidden": hidden }, text),
          createElement(Pressable, {
            key: identity,
            nativeID: "relationship-control",
            role: "button",
            "aria-labelledby": "caption",
            "aria-live": "polite",
            accessibilityLabel: "Fallback",
          }),
        ),
      );
    try {
      await render(false);
      expect(f.speech).toEqual([{ message: "Caption, button", queue: true }]);
      f.focus("relationship-control");
      const old = [...f.scene.nodes.values()].find(
        (node) => node.fields.id === "relationship-control",
      )!;
      await render(true);
      expect(f.speech.at(-1)?.message).toBe("Fallback, button");
      await render(false, "replacement", "New caption");
      const before = f.speech.length;
      f.scene.emit(old, "focusedChild", "relationship-control");
      expect(f.speech).toHaveLength(before);
      f.focus("relationship-control");
      expect(f.speech.at(-1)?.message).toBe("New caption, button");
      await f.render(null);
      expect(f.input.targetCount).toBe(0);
    } finally {
      f.dispose();
    }
  });

  describe("two views with one nativeID (C03_VIEW_ID)", () => {
    const dev = globalThis as { __DEV__?: boolean };
    const warnings: unknown[][] = [];
    const warn = console.warn;
    beforeEach(() => {
      dev.__DEV__ = true;
      resetDegradedForTests();
      warnings.length = 0;
      console.warn = (...args: unknown[]) => void warnings.push(args);
    });
    afterEach(() => {
      console.warn = warn;
      delete dev.__DEV__;
      resetDegradedForTests();
    });
    const nodesWithId = (f: ReturnType<typeof fixture>, id: unknown) =>
      [...f.scene.nodes.values()].filter((node) => node.fields.id === id);

    it("renders both, warns once, and relations resolve to the first", async () => {
      const f = fixture();
      const tree = (second: string) =>
        createElement(
          View,
          {},
          createElement(Text, { nativeID: "duplicate" }, "First"),
          createElement(Text, { nativeID: "duplicate" }, second),
          createElement(Pressable, {
            nativeID: "control",
            role: "button",
            "aria-labelledby": "duplicate",
          }),
        );
      try {
        await f.render(tree("Second"));
        expect(nodesWithId(f, "duplicate")).toHaveLength(1);
        expect(nodesWithId(f, "duplicate~2")).toHaveLength(1);
        expect(f.host.placement("duplicate")?.accessibilityLabel).toBe("First");
        expect(f.host.placement("duplicate~2")?.accessibilityLabel).toBe("Second");
        f.focus("control");
        expect(f.speech.at(-1)?.message).toBe("First, button");
        // A later commit that changes the second one does not move the id or warn again.
        await f.render(tree("Changed"));
        expect(nodesWithId(f, "duplicate~2")).toHaveLength(1);
        expect(f.host.placement("duplicate")?.accessibilityLabel).toBe("First");
        expect(f.host.placement("duplicate~2")?.accessibilityLabel).toBe("Changed");
        expect(warnings).toHaveLength(1);
        expect(warnings[0][0]).toBe("C03_VIEW_ID");
        expect(String(warnings[0][1])).toContain('"duplicate"');
      } finally {
        f.dispose();
      }
    });

    it("gives the id back when the first view leaves, and does not warn for unique ids", async () => {
      const f = fixture();
      try {
        await f.render(
          createElement(
            View,
            {},
            createElement(Text, { key: "a", nativeID: "one" }, "A"),
            createElement(Text, { key: "b", nativeID: "two" }, "B"),
          ),
        );
        expect(warnings).toHaveLength(0);
        expect(nodesWithId(f, "one~2")).toHaveLength(0);
        await f.render(
          createElement(
            View,
            {},
            createElement(Text, { key: "a", nativeID: "two" }, "A"),
            createElement(Text, { key: "b", nativeID: "two" }, "B"),
          ),
        );
        expect(warnings).toHaveLength(1);
        expect(nodesWithId(f, "two")).toHaveLength(1);
        expect(nodesWithId(f, "two~2")).toHaveLength(1);
        await f.render(
          createElement(View, {}, createElement(Text, { key: "b", nativeID: "two" }, "B")),
        );
        expect(nodesWithId(f, "two")).toHaveLength(1);
        expect(f.host.placement("two")?.accessibilityLabel).toBe("B");
        expect(nodesWithId(f, "two~2")).toHaveLength(0);
      } finally {
        f.dispose();
      }
    });
  });

  it("normalizes ARIA token fallbacks without confusing current and selected states", () => {
    const result = normalizeAccessibility({
      "aria-current": "unrecognized-current-token",
      "aria-invalid": "unrecognized-invalid-token",
      "aria-haspopup": "tooltip",
      accessibilityState: { selected: false },
    });
    expect(result.state).toMatchObject({ current: true, invalid: true, selected: false });
    expect(result.popup).toBe(false);
    expect(Object.isFrozen(result.state)).toBe(true);
    for (const value of [false, "false", ""] as const) {
      const empty = normalizeAccessibility({
        "aria-current": value,
        "aria-invalid": value,
        "aria-haspopup": value,
      });
      expect(empty.state).toMatchObject({ current: false, invalid: false });
      expect(empty.popup).toBe(false);
    }
    for (const role of [undefined, "presentation", "none", "unknown-role"])
      expect(
        normalizeAccessibility({ role, "aria-roledescription": "override" }).roleDescription,
      ).toBeUndefined();
    for (const level of [0, -1, 1.5, Infinity, NaN])
      expect(normalizeAccessibility({ "aria-level": level }).level).toBeUndefined();
    expect(normalizeAccessibility({ "aria-level": 3 }).level).toBe(3);
    expect(
      normalizeAccessibility({ "aria-orientation": "diagonal" as never }).orientation,
    ).toBeUndefined();
  });

  it("uses descriptions in live regions and reports secure-field errors without exposing the value", async () => {
    const f = fixture();
    const renderInput = (value: string, invalid: boolean) =>
      f.render(
        createElement(TextInput, {
          nativeID: "secure-field",
          role: "textbox",
          accessibilityLabel: "Verification code",
          secureTextEntry: true,
          value,
          "aria-invalid": invalid,
          "aria-live": "assertive",
        }),
      );
    try {
      await f.render(
        createElement(View, {
          nativeID: "notice",
          role: "status",
          "aria-roledescription": "notification",
          accessibilityLabel: "Queue updated",
        }),
      );
      expect(f.speech).toEqual([{ message: "Queue updated, notification", queue: true }]);
      await renderInput("private value", true);
      expect(f.speech.at(-1)).toEqual({
        message: "Verification code, textbox, invalid entry",
        queue: false,
      });
      const count = f.speech.length;
      await renderInput("another private value", true);
      expect(f.speech).toHaveLength(count);
      await renderInput("another private value", false);
      expect(f.speech.at(-1)?.message).toBe("Verification code, textbox");
      expect(f.speech.every((entry) => !entry.message.includes("private value"))).toBe(true);
    } finally {
      f.dispose();
    }
  });

  it("announces current, invalid and popup changes only after observed focus and commit", async () => {
    const f = fixture();
    const render = (
      current: string | boolean | undefined,
      invalid: boolean | "spelling" | undefined,
      popup: string | boolean | undefined,
    ) =>
      f.render(
        createElement(Pressable, {
          nativeID: "state-control",
          role: "button",
          accessibilityLabel: "Browse",
          "aria-current": current,
          "aria-invalid": invalid,
          "aria-haspopup": popup,
        }),
      );
    try {
      await render("page", true, "dialog");
      expect(f.speech).toEqual([]);
      f.focus("state-control");
      expect(f.speech.at(-1)?.message).toBe(
        "Browse, button, current page, invalid entry, has popup dialog",
      );
      await render("date", "spelling", true);
      await render("date", "spelling", true);
      expect(f.speech.map((entry) => entry.message)).toEqual([
        "Browse, button, current page, invalid entry, has popup dialog",
        "Browse, button, current date, spelling error, has popup menu",
      ]);
      expect(f.host.placement("state-control")?.accessibility).toMatchObject({
        state: { current: "date", invalid: "spelling" },
        popup: "menu",
      });
      const node = [...f.scene.nodes.values()].find(
        (value) => value.fields.id === "state-control",
      )!;
      for (const field of ["aria-current", "aria-invalid", "aria-haspopup", "popup"])
        expect(node.fields).not.toHaveProperty(field);
      await render(false, false, false);
      expect(f.speech.at(-1)?.message).toBe("Browse, button");
      const count = f.speech.length;
      await f.render(null);
      await render("page", true, "dialog");
      expect(f.speech).toHaveLength(count);
      f.focus("state-control");
      expect(f.speech).toHaveLength(count + 1);
    } finally {
      f.dispose();
    }
  });

  it("preserves structural roles while announcing authored descriptions, levels and orientations", async () => {
    const f = fixture();
    const render = (
      role: string,
      description?: string,
      level?: number,
      orientation?: "horizontal" | "vertical",
    ) =>
      f.render(
        createElement(Pressable, {
          nativeID: "structure-control",
          role,
          accessibilityLabel: "Chapter",
          "aria-roledescription": description,
          "aria-level": level,
          "aria-orientation": orientation,
        }),
      );
    try {
      await render("heading", undefined, 3);
      f.focus("structure-control");
      expect(f.speech.at(-1)?.message).toBe("Chapter, heading, level 3");
      await render("region", "carousel");
      expect(f.speech.at(-1)?.message).toBe("Chapter, carousel");
      expect(f.host.placement("structure-control")?.accessibility).toMatchObject({
        role: "region",
        roleDescription: "carousel",
      });
      await render("region", "  ");
      expect(f.speech.at(-1)?.message).toBe("Chapter, region");
      await render("separator", "resize handle", undefined, "vertical");
      expect(f.speech.at(-1)?.message).toBe("Chapter, resize handle, vertical");
      await render("separator", undefined, undefined, "horizontal");
      expect(f.speech.at(-1)?.message).toBe("Chapter, separator, horizontal");
      await render("separator");
      expect(f.speech.at(-1)?.message).toBe("Chapter, separator");
    } finally {
      f.dispose();
    }
  });

  it("announces toggle pressed state on observed focus and committed changes without inventing native fields", async () => {
    const f = fixture();
    const render = (pressed: boolean | "mixed" | undefined, hidden = false) =>
      f.render(
        createElement(Pressable, {
          nativeID: "toggle",
          role: "button",
          accessibilityLabel: "Repeat",
          "aria-pressed": pressed,
          "aria-hidden": hidden,
        }),
      );
    try {
      await render(false);
      expect(f.speech).toEqual([]);
      f.focus("toggle");
      await render(true);
      await render(true);
      await render("mixed");
      expect(f.speech.map((entry) => entry.message)).toEqual([
        "Repeat, button, not pressed",
        "Repeat, button, pressed",
        "Repeat, button, mixed",
      ]);
      expect(f.host.placement("toggle")?.accessibility?.state).toMatchObject({ pressed: "mixed" });
      const node = [...f.scene.nodes.values()].find((node) => node.fields.id === "toggle")!;
      expect(node.fields).not.toHaveProperty("aria-pressed");
      expect(node.fields).not.toHaveProperty("accessibilityState");
      await render(false, true);
      expect(f.speech).toHaveLength(3);
      await f.render(null);
      await render(false);
      expect(f.speech).toHaveLength(3);
      f.focus("toggle");
      expect(f.speech.at(-1)?.message).toBe("Repeat, button, not pressed");
      await render(undefined);
      expect(f.speech.at(-1)?.message).toBe("Repeat, button");
    } finally {
      f.dispose();
    }
  });

  it("isolates nested modals according to the SceneGraph hierarchy rather than comparing unrelated z-index values", async () => {
    const f = fixture();
    try {
      await f.render(
        createElement(
          View,
          {},
          createElement(
            View,
            { nativeID: "outer", "aria-modal": true, style: { zIndex: 10 } },
            createElement(Pressable, { nativeID: "outer-button", accessibilityLabel: "Outer" }),
            createElement(
              View,
              { nativeID: "nested", "aria-modal": true, style: { zIndex: 0 } },
              createElement(Pressable, { nativeID: "nested-button", accessibilityLabel: "Nested" }),
            ),
          ),
          createElement(
            View,
            { nativeID: "behind", "aria-modal": true, style: { zIndex: 5 } },
            createElement(Pressable, { nativeID: "behind-button", accessibilityLabel: "Behind" }),
          ),
        ),
      );
      expect(f.host.placement("nested-button")?.accessibilityHidden).toBe(false);
      expect(f.input.isTargetEnabled("nested-button")).toBe(true);
      expect(f.host.placement("outer-button")?.accessibilityHidden).toBe(true);
      expect(f.host.placement("behind-button")?.accessibilityHidden).toBe(true);
      expect(f.input.isTargetEnabled("outer-button")).toBe(false);
    } finally {
      f.dispose();
    }
  });
  it("forwards shared accessibility metadata through lists, scroll hosts and text entry", async () => {
    const f = fixture();
    try {
      await f.render(
        createElement(
          View,
          {},
          createElement(FlatList<string>, {
            nativeID: "list",
            data: ["one"],
            role: "list",
            accessibilityLabel: "Results",
            accessibilityState: { busy: true },
            renderItem: ({ item }) => createElement(Text, {}, item),
          }),
          createElement(TextInput, {
            nativeID: "entry",
            role: "searchbox",
            "aria-label": "Search",
            accessibilityState: { disabled: true },
          }),
        ),
      );
      expect(f.host.placement("list")?.accessibility).toMatchObject({
        role: "list",
        label: "Results",
        state: { busy: true },
      });
      expect(f.host.placement("entry")?.accessibility).toMatchObject({
        role: "searchbox",
        label: "Search",
        state: { disabled: true },
      });
    } finally {
      f.dispose();
    }
  });
  it("uses RN alias precedence including false/zero/empty values and immutable state snapshots", () => {
    const state = { checked: true, expanded: true, disabled: true, busy: true, selected: true };
    const result = normalizeAccessibility({
      accessibilityRole: "button",
      role: "checkbox",
      accessibilityLabel: "old",
      "aria-label": "",
      accessibilityState: state,
      "aria-checked": false,
      "aria-expanded": false,
      "aria-disabled": false,
      "aria-selected": false,
      "aria-busy": false,
      accessibilityValue: { min: 1, max: 9, now: 5, text: "old" },
      "aria-valuemin": 0,
      "aria-valuenow": 0,
      "aria-valuetext": "",
      accessibilityLiveRegion: "assertive",
      "aria-live": "off",
      accessibilityViewIsModal: true,
      "aria-modal": false,
    });
    expect(result).toMatchObject({
      role: "checkbox",
      label: "",
      state: { checked: false, expanded: false, disabled: false, selected: false, busy: false },
      value: { min: 0, max: 9, now: 0, text: "" },
      live: "none",
      modal: false,
    });
    state.checked = false;
    expect(Object.isFrozen(result.state)).toBe(true);
    expect(normalizeAccessibility({ role: "alert" }).live).toBe("assertive");
    expect(normalizeAccessibility({ role: "status" }).live).toBe("polite");
  });

  it("announces observed focus, roles, states, values and hints; commits updates without fabricating fields", async () => {
    const f = fixture(),
      ref = createRef<NativeViewHandle>();
    const render = (checked: boolean) =>
      f.render(
        createElement(Pressable, {
          nativeID: "checkbox",
          ref,
          role: "checkbox",
          accessibilityLabel: "Include watched",
          accessibilityState: { checked },
          accessibilityHint: "Press OK to change",
        }),
      );
    try {
      await render(false);
      ref.current!.requestTVFocus();
      expect(f.speech).toEqual([]);
      f.focus("checkbox");
      await f.root.whenCommitted();
      expect(f.speech.map((value) => value.message)).toEqual([
        "Include watched, checkbox, not checked, Press OK to change",
      ]);
      await render(true);
      await render(true);
      expect(f.speech.map((value) => value.message)).toEqual([
        "Include watched, checkbox, not checked, Press OK to change",
        "Include watched, checkbox, checked, Press OK to change",
      ]);
      expect(f.host.placement("checkbox")?.accessibility?.state.checked).toBe(true);
      const native = [...f.scene.nodes.values()].find((node) => node.fields.id === "checkbox")!;
      expect(native.fields).not.toHaveProperty("accessibilityState");
      expect(native.fields).not.toHaveProperty("role");
      f.system.publish({ appState: "background" });
      await render(false);
      expect(f.speech).toHaveLength(2);
    } finally {
      f.dispose();
    }
  });

  it("resolves labelled-by against committed text, preserves value text and explicit disabled precedence", async () => {
    const f = fixture();
    try {
      await f.render(
        createElement(
          View,
          {},
          createElement(Text, { nativeID: "caption" }, "Playback speed"),
          createElement(Pressable, {
            nativeID: "slider",
            role: "slider",
            "aria-labelledby": "caption",
            accessibilityLabel: "fallback",
            accessibilityValue: { min: 0, max: 2, now: 1 },
            "aria-valuetext": "Normal",
            disabled: false,
            "aria-disabled": true,
          }),
        ),
      );
      f.focus("slider");
      expect(f.speech.map((value) => value.message)).toEqual(["Playback speed, slider, Normal"]);
      expect(f.host.placement("slider")?.accessibility?.state.disabled).toBe(false);
      await f.render(
        createElement(Pressable, {
          nativeID: "slider",
          accessibilityRole: "adjustable",
          accessibilityLabel: "Volume",
          accessibilityValue: { min: 0, max: 100, now: 25 },
        }),
      );
      f.focus("slider");
      expect(f.speech.at(-1)?.message).toBe("Volume, slider, 25, range 0 to 100");
    } finally {
      f.dispose();
    }
  });

  it("announces already-focused content when the screen reader becomes available", async () => {
    const f = fixture();
    try {
      f.system.publish({ screenReader: false, appState: "active" });
      await f.render(
        createElement(Pressable, {
          nativeID: "focused",
          accessibilityRole: "button",
          accessibilityLabel: "Open Library",
          onPress() {},
        }),
      );
      f.focus("focused");
      assertFocus();
      expect(f.speech).toEqual([]);

      f.system.publish({ screenReader: true });
      f.system.publish({ screenReader: true });
      assertFocus();
      expect(f.speech).toEqual([{ message: "Open Library, button", queue: false }]);

      f.system.publish({ screenReader: false, appState: "background" });
      f.system.publish({ screenReader: true });
      expect(f.speech).toHaveLength(1);
      f.system.publish({ appState: "active" });
      assertFocus();
      expect(f.speech).toHaveLength(2);
      expect(f.speech.at(-1)).toEqual({ message: "Open Library, button", queue: false });

      f.system.publish({ screenReader: false, appState: "background" });
      f.system.publish({ screenReader: true, appState: "active" });
      assertFocus();
      expect(f.speech).toHaveLength(3);
      expect(f.speech.at(-1)).toEqual({ message: "Open Library, button", queue: false });
    } finally {
      f.dispose();
    }

    function assertFocus() {
      expect(f.input.focusedID).toBe("focused");
    }
  });

  it("queues polite live updates, interrupts assertive ones, coalesces duplicates and retires removed regions", async () => {
    const f = fixture();
    const render = (value: string, busy = false, live: "polite" | "assertive" | "off" = "polite") =>
      f.render(
        createElement(Text, { nativeID: "notice", "aria-live": live, "aria-busy": busy }, value),
      );
    try {
      await render("Loading", true);
      expect(f.speech).toEqual([]);
      await render("Ready");
      await render("Ready");
      expect(f.speech).toEqual([{ message: "Ready", queue: true }]);
      await render("Failed", false, "assertive");
      expect(f.speech.at(-1)).toEqual({ message: "Failed", queue: false });
      await render("Hidden", false, "off");
      expect(f.speech).toHaveLength(2);
      await f.render(null);
      await render("Ready");
      expect(f.speech).toHaveLength(3);
      f.system.publish({ screenReader: false });
      await render("Silent");
      expect(f.speech).toHaveLength(3);
    } finally {
      f.dispose();
    }
  });

  it("isolates the top modal, blocks background activation and restores exposure when it closes", async () => {
    const f = fixture();
    let presses = 0;
    const render = (modal: boolean) =>
      f.render(
        createElement(
          View,
          {},
          createElement(Pressable, {
            nativeID: "background",
            accessibilityLabel: "Background",
            onPress: () => presses++,
          }),
          modal
            ? createElement(
                View,
                {
                  nativeID: "dialog",
                  role: "dialog",
                  "aria-modal": true,
                  accessibilityLabel: "Preferences",
                },
                createElement(Pressable, {
                  nativeID: "radio",
                  accessibilityRole: "radio",
                  accessibilityState: { checked: true },
                  accessibilityLabel: "Dark",
                }),
              )
            : null,
        ),
      );
    try {
      await render(false);
      f.focus("background");
      await f.root.whenCommitted();
      await render(true);
      expect(f.host.placement("background")?.accessibilityHidden).toBe(true);
      expect(f.input.isTargetEnabled("background")).toBe(false);
      f.input.dispatch({ key: "select", phase: "down" });
      f.input.dispatch({ key: "select", phase: "up" });
      expect(presses).toBe(0);
      f.focus("radio");
      await f.root.whenCommitted();
      expect(f.speech.at(-1)?.message).toBe("Dark, radio, checked");
      await render(false);
      expect(f.host.placement("background")?.accessibilityHidden).toBe(false);
      f.focus("background");
      expect(f.speech.at(-1)?.message).toBe("Background");
    } finally {
      f.dispose();
    }
  });

  it("honors aria-hidden precedence, presentation roles, unmount and stale focus callbacks", async () => {
    const f = fixture();
    try {
      await f.render(
        createElement(
          View,
          { accessibilityElementsHidden: true, "aria-hidden": false },
          createElement(Pressable, {
            nativeID: "control",
            role: "button",
            accessibilityLabel: "Visible",
          }),
        ),
      );
      f.focus("control");
      expect(f.speech.at(-1)?.message).toBe("Visible, button");
      await f.render(
        createElement(Pressable, {
          nativeID: "control",
          role: "presentation",
          accessibilityLabel: "Silent",
        }),
      );
      expect(f.speech).toHaveLength(1);
      await f.render(null);
      f.host.announceFocus("control");
      expect(f.speech).toHaveLength(1);
      expect(f.input.targetCount).toBe(0);
    } finally {
      f.dispose();
    }
  });
});

it("commits label overrides for list and image and the scroll live region", async () => {
  const f = fixture();
  try {
    await f.render(
      createElement(
        View,
        {},
        createElement(FlatList<string>, {
          nativeID: "audit-list",
          data: ["row"],
          renderItem: ({ item }) => createElement(Text, {}, item),
          accessibilityLabel: "Long list label",
          "aria-label": "Results",
        }),
        createElement(Image, {
          nativeID: "audit-image",
          source: "pkg:/poster.png",
          accessibilityLabel: "Long image label",
          "aria-label": "Poster",
          style: { width: 30, height: 30 },
        }),
        createElement(ScrollView, {
          nativeID: "audit-scroll",
          accessibilityLiveRegion: "polite",
          style: { width: 100, height: 100 },
        }),
      ),
    );
    expect(f.host.placement("audit-list")?.accessibility?.label).toBe("Results");
    expect(f.host.placement("audit-image")?.accessibility?.label).toBe("Poster");
    expect(f.host.placement("audit-scroll")?.accessibility?.live).toBe("polite");
  } finally {
    f.dispose();
  }
});

it("updates Text exposure without removing its rendered label", async () => {
  const f = fixture();
  const render = (
    props: Pick<ComponentProps<typeof Text>, "accessible" | "importantForAccessibility">,
  ) => f.render(createElement(Text, { nativeID: "audit-text", ...props }, "Visible text"));
  try {
    await render({ accessible: false });
    expect(f.host.placement("audit-text")?.accessibilityHidden).toBe(true);
    await render({ accessible: true, importantForAccessibility: "no" });
    expect(f.host.placement("audit-text")?.accessibilityHidden).toBe(true);
    await render({ accessible: true, importantForAccessibility: "auto" });
    expect(f.host.placement("audit-text")?.accessibilityHidden).toBe(false);
    expect([...f.scene.nodes.values()].some((node) => node.fields.text === "Visible text")).toBe(
      true,
    );
  } finally {
    f.dispose();
  }
});

it("resolves TextInput label references and forwards explicit checked state", async () => {
  const f = fixture();
  try {
    await f.render(
      createElement(
        View,
        {},
        createElement(Text, { nativeID: "audit-entry-label" }, "Type your answer"),
        createElement(TextInput, {
          nativeID: "audit-entry",
          "aria-labelledby": "audit-entry-label",
          "aria-checked": "mixed",
          accessibilityLabel: "Fallback label",
          accessibilityState: { checked: false },
        }),
      ),
    );
    const entry = f.host.placement("audit-entry");
    expect(entry?.accessibility?.labelledBy).toEqual(["audit-entry-label"]);
    expect(entry?.accessibilityLabel).toBe("Type your answer");
    expect(entry?.accessibility?.state.checked).toBe("mixed");
  } finally {
    f.dispose();
  }
});

it("keeps TouchableHighlight's ARIA metadata and authored remote focus policy", async () => {
  const f = fixture();
  const render = (focusable: boolean) =>
    f.render(
      createElement(
        TouchableHighlight,
        {
          nativeID: "audit-touchable",
          onPress: () => {},
          role: "checkbox",
          accessibilityState: { checked: false },
          accessibilityValue: { max: 10 },
          "aria-checked": true,
          "aria-valuemax": 5,
          focusable,
          style: { width: 100, height: 40 },
        },
        createElement(View, {}),
      ),
    );
  try {
    await render(false);
    const placement = f.host.placement("audit-touchable");
    expect(placement?.accessibility?.state.checked).toBe(true);
    expect(placement?.accessibility?.value.max).toBe(5);
    expect(f.input.isTargetEnabled("audit-touchable")).toBe(false);
    await render(true);
    expect(f.input.isTargetEnabled("audit-touchable")).toBe(true);
  } finally {
    f.dispose();
  }
});

it("publishes declared Image and SectionList directions on their outer nodes", async () => {
  const f = fixture();
  const target = createRef<NativeViewHandle>();
  const render = (tag: number | null) =>
    f.render([
      createElement(Pressable, {
        key: "target",
        nativeID: "audit-focus-target",
        ref: target,
        style: { width: 40, height: 40 },
      }),
      createElement(Image, {
        key: "image",
        nativeID: "audit-poster",
        source: "pkg:/poster.png",
        style: { width: 20, height: 20 },
        nextFocusDown: tag,
      }),
      createElement(SectionList<string>, {
        key: "section",
        nativeID: "audit-section",
        sections: [{ data: ["row"] }],
        renderItem: ({ item }) => createElement(Text, {}, item),
        nextFocusRight: tag,
        style: { width: 150, height: 80 },
      }),
    ]);
  try {
    await render(null);
    expect(f.host.placement("audit-poster")?.focusTargets?.down).toBeNull();
    expect(f.host.placement("audit-section")?.focusTargets?.right).toBeNull();
    const tag = findNodeHandle(target.current);
    expect(typeof tag).toBe("number");
    await render(tag);
    expect(f.host.placement("audit-poster")?.focusTargets?.down).toBe(tag);
    expect(f.host.placement("audit-section")?.focusTargets?.right).toBe(tag);
  } finally {
    f.dispose();
  }
});
