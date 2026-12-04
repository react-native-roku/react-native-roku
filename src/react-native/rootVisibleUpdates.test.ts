import {
  Component,
  createElement as h,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { expect, it, vi } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { Text, View } from "./primitives";

function fixture(onError?: (error: Error) => void) {
  const scene = new RecordingSceneGraph();
  const root = createNativeRoot(scene, {
    viewport: { width: 320, height: 180 },
    text: {
      prepare() {},
      metrics: () => ({ lineHeight: 20, width: (text) => text.length * 7 }),
    },
    onError,
  });
  const node = (id: string) => [...scene.nodes.values()].find((item) => item.fields.id === id)!;
  return { scene, root, node };
}

it("keeps the surviving labels and their field events when keyed siblings reorder", async () => {
  const { scene, root, node } = fixture();
  const events: string[] = [];
  const render = (ids: string[]) =>
    root.render(
      h(
        View,
        { nativeID: "row", style: { flexDirection: "row" } },
        ...ids.map((id) =>
          h(
            "label",
            {
              key: id,
              fields: { id },
              layout: { style: { width: 40, height: 20 } },
              events: { selected: () => events.push(id) },
            },
            id,
          ),
        ),
      ),
    );
  try {
    render(["a", "b", "c"]);
    await root.whenCommitted();
    const [a, b, c] = node("row").children;
    render(["c", "a"]);
    await root.whenCommitted();
    expect(node("row").children).toEqual([c, a]);
    expect(scene.nodes.has(b.id)).toBe(false);
    expect(c.fields.translation).toEqual([0, 0]);
    expect(a.fields.translation).toEqual([40, 0]);
    scene.emit(c, "selected", true);
    scene.emit(a, "selected", true);
    expect(events).toEqual(["c", "a"]);
  } finally {
    root.unmount();
  }
  expect(scene.listenerCount).toBe(0);
  expect(scene.nodes.size).toBe(1);
});

it("publishes an external-store notification on the mounted Label and disposes the subscription", async () => {
  const { root, node } = fixture();
  let content = "Initial";
  const subscribers = new Set<() => void>();
  const subscribe = vi.fn((publish: () => void) => {
    subscribers.add(publish);
    return () => subscribers.delete(publish);
  });
  function Caption() {
    const text = useSyncExternalStore(subscribe, () => content);
    return h(Text, { nativeID: "caption" }, text);
  }
  try {
    root.render(h(Caption));
    await root.whenCommitted();
    const caption = node("caption");
    expect(caption.fields.text).toBe("Initial");
    content = "Updated";
    root.runSync(() => {
      for (const publish of subscribers) publish();
    });
    await root.whenCommitted();
    expect(node("caption")).toBe(caption);
    expect(caption.fields.text).toBe("Updated");
    expect(subscribe).toHaveBeenCalledTimes(1);
  } finally {
    root.unmount();
  }
  expect(subscribers.size).toBe(0);
});

it("paints the nearest React error fallback when a descendant has an unsupported host type", async () => {
  const errors: string[] = [];
  const { root, scene, node } = fixture((error) => errors.push(error.message));
  class Boundary extends Component<{ children?: ReactNode }, { failed: boolean }> {
    state = { failed: false };
    static getDerivedStateFromError() {
      return { failed: true };
    }
    render() {
      return this.state.failed
        ? h(Text, { nativeID: "fallback" }, "This panel is unavailable")
        : this.props.children;
    }
  }
  try {
    root.render(
      h(Boundary, null, h(View, { nativeID: "abandoned" }, h("unsupported-native-widget"))),
    );
    await root.whenCommitted();
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("UNSUPPORTED_NODE");
    expect(node("fallback")?.fields.text).toBe("This panel is unavailable");
    expect(node("abandoned")).toBeUndefined();
    expect(scene.operations.filter((operation) => operation.operation === "create")).toHaveLength(
      1,
    );
  } finally {
    root.unmount();
  }
});

it("publishes an update queued by a throwing field observer and accepts the next event", async () => {
  const { root, scene, node } = fixture();
  const after = vi.fn();
  function Caption() {
    const [value, setValue] = useState(0);
    return h(
      "label",
      {
        fields: { id: "caption" },
        layout: { style: { width: 60, height: 20 } },
        events: {
          selected: () => {
            setValue(7);
            throw Error("observer failed");
          },
          activate: after,
        },
      },
      String(value),
    );
  }
  try {
    root.render(h(Caption));
    await root.whenCommitted();
    const caption = node("caption");
    expect(caption.fields.text).toBe("0");
    expect(() => root.runSync(() => scene.emit(caption, "selected", true))).toThrow(
      "observer failed",
    );
    await root.whenCommitted();
    expect(caption.fields.text).toBe("7");
    root.runSync(() => scene.emit(caption, "activate", true));
    expect(after).toHaveBeenCalledTimes(1);
  } finally {
    root.unmount();
  }
});
