import { describe, expect, it } from "vitest";
import {
  automaticFocusPresentation,
  registerAutomaticPresentation,
} from "./automaticFocusPresentation";
import type { PressableState } from "./primitives";

const resting: PressableState = { pressed: false, focused: false, hovered: false };

function card(style: (state: PressableState) => object) {
  const view = {};
  const source = registerAutomaticPresentation(view);
  source.style = style as never;
  source.state = resting;
  source.paint = { backgroundColor: "#222222" };
  return { view, source };
}
const highlight = (state: PressableState) => ({
  backgroundColor: state.focused ? "#ffffff" : "#222222",
});

describe("automatic focus presentation", () => {
  it("derives a highlight from a style function that only changes the background", () => {
    const { view } = card(highlight);
    expect(automaticFocusPresentation(view)).toEqual({
      focusedColor: "#ffffff",
      restingColor: "#222222",
    });
  });

  it("never qualifies a Pressable whose style reads hovered, even for a later function", () => {
    const { view, source } = card((state) => ({
      backgroundColor: state.hovered ? "#ffffff" : "#222222",
    }));
    expect(automaticFocusPresentation(view)).toBeUndefined();
    source.style = highlight as never;
    expect(automaticFocusPresentation(view)).toBeUndefined();
  });

  it("derives the next new style function again after one threw", () => {
    let throwing = true;
    const { view, source } = card((state) => {
      if (throwing) throw new Error("data not loaded yet");
      return highlight(state);
    });
    expect(automaticFocusPresentation(view)).toBeUndefined();
    // The same function is not tried twice.
    throwing = false;
    expect(automaticFocusPresentation(view)).toBeUndefined();
    // An inline style is a new function on the next render.
    source.style = ((state: PressableState) => highlight(state)) as never;
    expect(automaticFocusPresentation(view)).toEqual({
      focusedColor: "#ffffff",
      restingColor: "#222222",
    });
  });

  it("keeps a Pressable ineligible when the style reads hovered and then throws", () => {
    const { view, source } = card((state) => {
      void state.hovered;
      throw new Error("after reading hovered");
    });
    expect(automaticFocusPresentation(view)).toBeUndefined();
    source.style = highlight as never;
    expect(automaticFocusPresentation(view)).toBeUndefined();
  });
});
