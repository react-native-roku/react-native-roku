import { createElement, Fragment, type ReactNode } from "react";
import { expect, it } from "vitest";
import { RecordingSceneGraph } from "../testing/RecordingSceneGraph";
import { createNativeRoot } from "./createNativeRoot";
import { NativeInput } from "./NativeInput";
import { Pressable, View } from "./primitives";

const text = {
  prepare() {},
  metrics: () => ({ lineHeight: 20, width: (value: string) => value.length * 8 }),
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function fixture() {
  const scene = new RecordingSceneGraph(),
    input = new NativeInput();
  const root = createNativeRoot(scene, { input, text, viewport: { width: 800, height: 600 } });
  const settle = async () => {
    for (let index = 0; index < 4; index++) {
      await root.whenCommitted();
      root.flush();
      await tick();
    }
  };
  const requests = () =>
    scene.operations
      .filter((operation) => operation.field === "gainFocus" && operation.value === true)
      .map((operation) => scene.nodes.get(operation.node)?.fields.id);
  const render = async (element: ReactNode) => {
    root.render(element);
    await settle();
  };
  const close = () => {
    root.unmount();
    input.dispose();
  };
  return { scene, input, root, settle, requests, render, close };
}
const button = (id: string, x: number, y: number, extra: object = {}) =>
  createElement(Pressable, {
    key: id,
    nativeID: id,
    style: { position: "absolute", left: x, top: y, width: 100, height: 40 },
    ...extra,
  });
const screen = (id: string, hidden: boolean, ...children: ReactNode[]) =>
  createElement(
    View,
    {
      key: id,
      nativeID: id,
      style: {
        position: "absolute",
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
        ...(hidden ? { display: "none" } : {}),
      },
    },
    ...children,
  );

it("focuses the top-left control at launch when the app asks for none, as tvOS and Android TV do", async () => {
  const f = fixture();
  try {
    await f.render(
      createElement(
        Fragment,
        null,
        button("right", 300, 20),
        button("below", 20, 200),
        button("first", 20, 20),
      ),
    );
    expect(f.requests()).toEqual(["first"]);
  } finally {
    f.close();
  }
});

it("leaves the choice to hasTVPreferredFocus", async () => {
  const f = fixture();
  try {
    await f.render(
      createElement(
        Fragment,
        null,
        button("first", 20, 20),
        button("chosen", 20, 200, { hasTVPreferredFocus: true }),
      ),
    );
    expect(f.requests()).toEqual(["chosen"]);
  } finally {
    f.close();
  }
});

it("moves focus into a pushed screen and back to the opener when it closes", async () => {
  const f = fixture();
  try {
    const home = (hidden: boolean) =>
      screen(
        "home",
        hidden,
        button("item-1", 20, 20),
        button("item-2", 20, 80, { hasTVPreferredFocus: true }),
      );
    await f.render(createElement(Fragment, null, home(false)));
    f.input.observeFocus("item-2", true);
    await f.settle();
    // A navigator hides the screen below and shows the new one.
    await f.render(
      createElement(
        Fragment,
        null,
        home(true),
        screen("details", false, button("more", 20, 20), button("back", 20, 80)),
      ),
    );
    expect(f.requests()).toEqual(["item-2", "more"]);
    f.input.observeFocus("more", true);
    await f.settle();
    // Back: the new screen unmounts and the one below shows again.
    await f.render(createElement(Fragment, null, home(false)));
    // The node "more" was removed with its screen; the third request is the opener.
    expect(f.requests()).toHaveLength(3);
    expect(f.requests()[2]).toBe("item-2");
  } finally {
    f.close();
  }
});

it("focuses a pushed screen, not a tab bar that had focus earlier, and returns to the opener", async () => {
  const f = fixture();
  try {
    const home = (hidden: boolean) =>
      screen("home", hidden, button("item-1", 20, 20, { hasTVPreferredFocus: true }));
    const tabs = button("tab", 20, 540);
    await f.render(createElement(Fragment, null, home(false), tabs));
    f.input.observeFocus("item-1", true);
    await f.settle();
    // The user visits the tab bar, which stays on screen, then comes back.
    f.input.observeFocus("tab", true);
    await f.settle();
    f.input.observeFocus("item-1", true);
    await f.settle();
    await f.render(
      createElement(
        Fragment,
        null,
        home(true),
        screen("details", false, button("more", 20, 20)),
        tabs,
      ),
    );
    expect(f.requests().at(-1)).toBe("more");
    f.input.observeFocus("more", true);
    await f.settle();
    await f.render(createElement(Fragment, null, home(false), tabs));
    expect(f.requests().at(-1)).toBe("item-1");
  } finally {
    f.close();
  }
});

it("returns to an opener that the next commit hid as soon as it took focus", async () => {
  const f = fixture();
  try {
    const home = (hidden: boolean) =>
      screen(
        "home",
        hidden,
        button("item-1", 20, 20, { hasTVPreferredFocus: true }),
        button("item-2", 20, 80),
      );
    await f.render(createElement(Fragment, null, home(false)));
    f.input.observeFocus("item-1", true);
    await f.settle();
    // Focus reaches item-2 and the push renders before any commit of its own.
    f.input.observeFocus("item-2", true);
    await f.render(
      createElement(Fragment, null, home(true), screen("details", false, button("more", 20, 20))),
    );
    expect(f.requests().at(-1)).toBe("more");
    f.input.observeFocus("more", true);
    await f.settle();
    await f.render(createElement(Fragment, null, home(false)));
    expect(f.requests().at(-1)).toBe("item-2");
  } finally {
    f.close();
  }
});

it("keeps a direction key pressed while the app's own first focus request is on its way", async () => {
  const f = fixture();
  try {
    await f.render(
      createElement(
        Fragment,
        null,
        button("a", 20, 20, { hasTVPreferredFocus: true }),
        button("b", 20, 80),
        button("c", 20, 140),
      ),
    );
    expect(f.requests()).toEqual(["a"]);
    // Two keys arrive before the device reports focus on "a", as when a screen
    // has just mounted and the user is already pressing Down.
    expect(f.input.dispatch({ key: "down", phase: "down" })).toBe(true);
    expect(f.input.dispatch({ key: "down", phase: "down" })).toBe(true);
    expect(f.requests()).toEqual(["a"]);
    f.input.observeFocus("a", true);
    await f.settle();
    expect(f.requests()).toEqual(["a", "b"]);
    f.input.observeFocus("b", true);
    await f.settle();
    expect(f.requests()).toEqual(["a", "b", "c"]);
  } finally {
    f.close();
  }
});

it("does not take focus back when native focus moves outside the app's controls", async () => {
  const f = fixture();
  try {
    await f.render(
      createElement(
        Fragment,
        null,
        button("search", 20, 20, { hasTVPreferredFocus: true }),
        button("other", 20, 80),
      ),
    );
    f.input.observeFocus("search", true);
    await f.settle();
    // Roku's keyboard dialog takes focus; the app keeps rendering behind it.
    f.input.observeFocus("search", false);
    await f.render(
      createElement(
        Fragment,
        null,
        button("search", 20, 20),
        button("other", 20, 80),
        button("new", 20, 140),
      ),
    );
    expect(f.requests()).toEqual(["search"]);
  } finally {
    f.close();
  }
});

it("gives a direction key with no usable focused control to the top-left control", async () => {
  const f = fixture();
  try {
    await f.render(
      createElement(
        Fragment,
        null,
        button("a", 20, 20, { hasTVPreferredFocus: true }),
        button("b", 200, 20),
      ),
    );
    f.input.observeFocus("a", true);
    f.input.observeFocus("b", true);
    await f.settle();
    // "b" becomes disabled while it has focus, and a key arrives before the next check.
    f.root.render(
      createElement(Fragment, null, button("a", 20, 20), button("b", 200, 20, { disabled: true })),
    );
    await f.root.whenCommitted();
    f.root.flush();
    expect(f.input.dispatch({ key: "left", phase: "down" })).toBe(true);
    expect(f.requests().at(-1)).toBe("a");
  } finally {
    f.close();
  }
});

it("lets a direction key wait for the app's own pending focus request", async () => {
  const f = fixture();
  try {
    f.root.render(
      createElement(
        Fragment,
        null,
        button("first", 20, 20),
        button("chosen", 20, 200, { hasTVPreferredFocus: true }),
      ),
    );
    await f.root.whenCommitted();
    f.root.flush();
    expect(f.input.focusRequestPending).toBe(true);
    expect(f.input.dispatch({ key: "down", phase: "down" })).toBe(true);
    await f.settle();
    expect(f.requests()).toEqual(["chosen"]);
  } finally {
    f.close();
  }
});
