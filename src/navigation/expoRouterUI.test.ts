import { createElement } from "react";
import { expect, it } from "vitest";
import { developmentWarnings } from "../host/degrade.fixture";
import { createNativeRoot } from "../react-native/createNativeRoot";
import { Text } from "../react-native/primitives";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import {
  TabList,
  TabSlot,
  TabTrigger,
  Tabs,
  defaultTabsSlotRender,
  isTabList,
  isTabSlot,
  isTabTrigger,
  useTabTrigger,
  useTabsWithChildren,
} from "./expoRouterUI";

const warnings = developmentWarnings();

it("links headless tabs, retains their children and reports idle navigation", async () => {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 300, height: 200 },
    text: { prepare() {}, metrics: () => ({ lineHeight: 20, width: () => 10 }) },
  });
  function App({ label }: { label: string }) {
    const { state, navigation } = useTabsWithChildren({ children: label });
    expect(state.routes).toEqual([]);
    expect(navigation.canGoBack()).toBe(false);
    const trigger = useTabTrigger({ name: "home" });
    expect(trigger.triggerProps.isFocused).toBe(false);
    expect(trigger.getTrigger("home")).toBeUndefined();
    return createElement(
      Tabs,
      null,
      createElement(
        TabList,
        null,
        createElement(TabTrigger, null, createElement(Text, null, label)),
      ),
      createElement(TabSlot, null),
    );
  }
  try {
    root.render(createElement(App, { label: "Home" }));
    await root.whenCommitted();
    root.render(createElement(App, { label: "Shows" }));
    await root.whenCommitted();
    expect([...scene.nodes.values()].some((node) => node.fields.text === "Shows")).toBe(true);
    expect(isTabList(createElement(TabList))).toBe(true);
    expect(isTabSlot(createElement(TabSlot))).toBe(true);
    expect(isTabTrigger(createElement(TabSlot))).toBe(false);
    expect(defaultTabsSlotRender()).toBeNull();
    expect(defaultTabsSlotRender()).toBeNull();
    expect(warnings.all()).toHaveLength(7);
  } finally {
    root.unmount();
  }
});
