import { createElement as h, useRef, useState } from "react";
import { expect, it, vi } from "vitest";
import { RokuKeySession } from "../services/RokuKeySession";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { FlatList, type FlatListHandle } from "./flatList";
import { NativeInput } from "./NativeInput";
import { Pressable, Text, View, type PressableState } from "./primitives";

// The catalog of examples/hello-roku: a windowed 4-column grid of 72 cards, one
// of them disabled, that scrolls from each card's focus handler.
const columns = 4;
const rowHeight = 200;
const viewportHeight = 680;
const catalog = Array.from({ length: 72 }, (_, index) => ({
  id: `catalog-card-${index}`,
  index,
  title: `Mountain route ${index + 1}`,
  disabled: index === 1,
}));
type Direction = "left" | "right" | "up" | "down";

async function mountCatalog({
  readHovered,
  nativeDelay,
}: {
  readHovered: boolean;
  nativeDelay: number;
}) {
  const scene = new RecordingSceneGraph();
  const input = new NativeInput();
  const font = scene.create("font");
  const text = {
    prepare() {},
    font: () => font,
    preparedFieldFont: () => font,
    readRetainedFontLineHeight: () => 29,
    metrics: () => ({ lineHeight: 29, width: (value: string) => value.length * 12 }),
  };
  const root = createNativeRoot(scene, { viewport: { width: 1920, height: 1080 }, input, text });
  // The device applies a focus request some time after it is sent, then reports it.
  const set = scene.set.bind(scene);
  const requested: string[] = [];
  vi.spyOn(scene, "set").mockImplementation((ref, name, value) => {
    set(ref, name, value);
    if (name === "gainFocus" && value === true) {
      const id = String(scene.nodes.get(ref.id)?.fields.id);
      requested.push(id);
      setTimeout(() => scene.emit(ref, "focusedChild", id), nativeDelay);
    }
  });
  const pressed: string[] = [];
  function Grid() {
    const list = useRef<FlatListHandle>(null);
    const offset = useRef(0);
    const [focused, setFocused] = useState(0);
    const moveList = (next: number) => {
      offset.current = next;
      list.current?.scrollToOffset({ offset: next, animated: false });
    };
    return h(
      View,
      { style: { width: 1920, height: 1080, padding: 80 } },
      h(
        Text,
        { nativeID: "catalog-position", style: { fontSize: 27, height: 54 } },
        `${focused + 1}`,
      ),
      h(FlatList<(typeof catalog)[number]>, {
        ref: list,
        nativeID: "catalog-grid",
        data: catalog,
        numColumns: columns,
        style: { width: 1560, height: viewportHeight, flexGrow: 0 },
        initialNumToRender: 5,
        windowSize: 3,
        getItemLayout: (_: unknown, index: number) => ({
          index,
          length: rowHeight,
          offset: index * rowHeight,
        }),
        keyExtractor: (item) => item.id,
        onScroll: (event) => {
          offset.current = event.nativeEvent.contentOffset.y;
        },
        renderItem: ({ item }) =>
          h(
            Pressable,
            {
              nativeID: item.id,
              disabled: item.disabled,
              onFocus: () => {
                setFocused(item.index);
                const top = Math.floor(item.index / columns) * rowHeight;
                if (top < offset.current) moveList(top);
                else if (top + rowHeight > offset.current + viewportHeight)
                  moveList(top + rowHeight - viewportHeight);
              },
              onPress: () => pressed.push(item.id),
              style: (state: PressableState) => {
                // Reading `hovered` keeps a card out of automatic presentation.
                if (readHovered) void state.hovered;
                return {
                  width: 366,
                  height: rowHeight - 12,
                  marginRight: 16,
                  marginBottom: 12,
                  padding: 12,
                  backgroundColor: item.disabled
                    ? "#202027"
                    : state.focused
                      ? "#3456c0"
                      : "#303040",
                };
              },
            },
            h(
              Text,
              { nativeID: item.id + "-title", style: { fontSize: 24, lineHeight: 29 } },
              item.title,
            ),
          ),
      }),
    );
  }
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      await root.whenCommitted();
      root.flush();
    }
  };
  root.render(h(Grid));
  await settle();
  const first = [...scene.nodes.values()].find((native) => native.fields.id === "catalog-card-0")!;
  scene.emit(first, "focusedChild", "catalog-card-0");
  await settle();
  const keys = new RokuKeySession();
  const press = (key: Direction | "select") => {
    const native = key === "select" ? "OK" : key;
    keys.handle(native, true, (event) => input.dispatch(event));
    keys.handle(native, false, (event) => input.dispatch(event));
  };
  return {
    press,
    pressed,
    requested,
    settle,
    presented: () =>
      scene.operations.filter(
        ({ field }, index) =>
          field === "gainFocus" && scene.operations[index - 1]?.field === "color",
      ).length,
    dispose() {
      root.unmount();
      input.dispose();
    },
  };
}

async function longRoute(readHovered: boolean, nativeDelay: number) {
  vi.useFakeTimers();
  const catalog = await mountCatalog({ readHovered, nativeDelay });
  try {
    const advance = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      await catalog.settle();
    };
    for (const key of ["right", "right", ...Array(6).fill("down")] as Direction[]) {
      catalog.press(key);
      await advance(1000);
    }
    // Nine Downs 200 ms apart, each reported by the device after `nativeDelay`.
    for (let i = 0; i < 9; i++) {
      catalog.press("down");
      await advance(200);
    }
    await advance(3000);
    catalog.press("select");
    await advance(100);
    return {
      pressed: [...catalog.pressed],
      requested: [...catalog.requested],
      presented: catalog.presented(),
    };
  } finally {
    catalog.dispose();
    vi.useRealTimers();
  }
}

it.each([0, 90, 200, 240])(
  "requests every card of the long route and opens the same one (device delay %s ms)",
  async (delay) => {
    const reference = await longRoute(true, delay);
    const automatic = await longRoute(false, delay);
    expect(reference.pressed).toEqual(["catalog-card-63"]);
    expect(automatic.pressed).toEqual(reference.pressed);
    expect(automatic.requested).toEqual(reference.requested);
    // The early highlight was really in use on the automatic run.
    expect(automatic.presented).toBeGreaterThan(reference.presented);
  },
);
