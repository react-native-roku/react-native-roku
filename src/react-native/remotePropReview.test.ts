import { createElement as h, type ElementType, type ReactElement } from "react";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import * as RN from "./index";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";

const read = (relative: string) =>
  JSON.parse(readFileSync(new URL(relative, import.meta.url), "utf8"));
interface ReviewGroup {
  components: string[];
  callbacks: string[];
  settings: Record<string, unknown>;
}
const review: ReviewGroup & { groups: ReviewGroup[] } = read(
  "../../scripts/fixtures/remote-prop-review.json",
);
const { line } = read("../../config/line.json");
const directory = `../../compatibility/react-native/${line}`;
const surface = read(`${directory}/surface.json`).exports;
const ledger = read(`${directory}/status.json`).exports;
const size = { width: 120, height: 40 };
const picture = { uri: "pkg:/images/poster.png", width: 20, height: 20 };
const item = () => h(RN.Text, {}, "Row");
const data = ["row"];
const sections = [{ data }];

function subject(name: string, props: Record<string, unknown>, press: () => void): ReactElement {
  const component = RN[name as keyof typeof RN] as ElementType;
  const target = { nativeID: "control", onPress: press, style: size };
  const control = h(RN.Pressable, target, item());
  const base = { nativeID: "subject", style: size, ...props };
  switch (name) {
    case "Pressable":
      return h(component, { ...base, ...target }, item());
    case "Modal":
      return h(component, { ...base, visible: true }, control);
    case "FlatList":
      return h(component, { ...base, data, renderItem: () => control, keyExtractor: () => "row" });
    case "VirtualizedList":
      return h(component, {
        ...base,
        data,
        getItem: (a: string[], i: number) => a[i],
        getItemCount: (a: string[]) => a.length,
        renderItem: () => control,
        keyExtractor: () => "row",
      });
    case "SectionList":
      return h(component, {
        ...base,
        sections,
        renderItem: () => control,
        keyExtractor: () => "row",
      });
    case "View":
    case "SafeAreaView":
    case "ScrollView":
    case "KeyboardAvoidingView":
    case "TVFocusGuideView":
    case "TVTextScrollView":
    case "ImageBackground":
      return h(
        component,
        { ...base, ...(name === "ImageBackground" ? { source: picture } : {}) },
        control,
      );
    case "TouchableOpacity":
    case "TouchableHighlight":
    case "TouchableWithoutFeedback":
      return h(component, { ...base, ...target }, h(RN.View, { style: size }, item()));
    default: {
      // The remote focuses the accessible control around a non-interactive leaf.
      const leaf =
        name === "Text"
          ? h(component, base, "Caption")
          : name === "Image"
            ? h(component, { ...base, source: picture })
            : name === "Button"
              ? h(component, { ...base, title: "Play", onPress: press })
              : h(component, base);
      return h(RN.Pressable, target, leaf);
    }
  }
}

it("lists every prop in the remote review components still needing a decision", () => {
  const pending = review.components.flatMap((name) =>
    Object.keys(surface[name].props)
      .filter((key) => {
        const status = ledger[name]?.props?.[key]?.status;
        return !status || status === "unclassified";
      })
      .map((key) => `${name}.${key}`),
  );
  // The strict TV declarations expose ScrollViewComponentStatics.Context as a prop.
  expect(pending).toEqual(["TVTextScrollView.Context"]);
});

describe.each(review.components)("%s platform-only input and drawing props", (name) => {
  it("keeps the recorded fields and remote activation for each accepted prop", async () => {
    const scene = new RecordingSceneGraph(),
      input = new NativeInput();
    const root = createNativeRoot(scene, {
      input,
      viewport: { width: 640, height: 360 },
      text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 30 }) },
    });
    const press = vi.fn();
    const render = async (props: Record<string, unknown>) => {
      root.render(subject(name, props, press));
      for (let i = 0; i < 3; i++) {
        await root.whenCommitted();
        root.flush();
      }
    };
    try {
      await render({});
      input.observeFocus("control", true);
      await render({});
      const original = scene.snapshot();
      expect(scene.nodes.size).toBeGreaterThan(1);
      const groups = [review, ...review.groups.filter((group) => group.components.includes(name))];
      const callbacks = new Set(groups.flatMap((group) => group.callbacks));
      const settings = Object.assign({}, ...groups.map((group) => group.settings));
      // Our TVTextScrollViewProps extends ScrollViewProps. The strict TV
      // surface only lists the additions, so keep testing inherited inputs.
      const props =
        name === "TVTextScrollView"
          ? { ...surface.ScrollView.props, ...surface[name].props }
          : surface[name].props;
      const names = Object.keys(props).filter(
        (key) => callbacks.has(key) || Object.hasOwn(settings, key),
      );
      expect(names.length).toBeGreaterThan(0);
      for (const key of names) {
        const handler = vi.fn();
        await render({ [key]: callbacks.has(key) ? handler : settings[key] });
        expect(scene.snapshot(), key).toEqual(original);
        press.mockClear();
        input.dispatch({ key: "select", phase: "down" });
        input.dispatch({ key: "select", phase: "up" });
        expect(press, key).toHaveBeenCalledTimes(1);
        expect(handler, key).not.toHaveBeenCalled();
      }
    } finally {
      root.unmount();
      input.dispose();
    }
    expect(scene.listenerCount).toBe(0);
  });
});
