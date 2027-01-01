import { describe, expect, it } from "vitest";
import {
  automaticFocusPresentation,
  registerAutomaticPresentation,
} from "./automaticFocusPresentation";
import type { PressableState } from "./primitives";

const resting: PressableState = { pressed: false, focused: false, hovered: false };

function card(
  style: (state: PressableState) => object,
  paint: object = { backgroundColor: "#222222" },
) {
  const view = {};
  const source = registerAutomaticPresentation(view);
  source.style = style as never;
  source.state = resting;
  source.paint = paint as never;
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

  describe("opacity and scale", () => {
    // The card's committed paint is its resting style, as in a mounted Pressable.
    const derived = (style: (state: PressableState) => object) => {
      let paint: object = {};
      try {
        paint = style(resting);
      } catch {
        // A style that throws has no paint to compare with.
      }
      return automaticFocusPresentation(card(style, paint).view);
    };

    it("qualifies a style that changes only opacity", () => {
      expect(derived(({ focused }) => ({ width: 10, opacity: focused ? 1 : 0.7 }))).toEqual({
        focused: { opacity: 1 },
        resting: { opacity: 0.7 },
      });
    });

    it("qualifies a style that changes only scale, without any background color", () => {
      expect(derived(({ focused }) => ({ transform: [{ scale: focused ? 1.08 : 1 }] }))).toEqual({
        focused: { transform: [{ scale: 1.08 }], transformOrigin: undefined },
        resting: { transform: [{ scale: 1 }], transformOrigin: undefined },
      });
    });

    it("qualifies scaleX, scaleY and several scale steps", () => {
      expect(
        derived(({ focused }) => ({
          transformOrigin: "left top",
          transform: focused ? [{ scaleX: 1.2 }, { scaleY: 1.1 }, { scale: 2 }] : [{ scale: 1 }],
        })),
      ).toMatchObject({ focused: { transformOrigin: "left top" } });
    });

    it("qualifies every combination of color, opacity and scale", () => {
      for (const color of [false, true])
        for (const opacity of [false, true])
          for (const scale of [false, true]) {
            const value = derived(({ focused }) => ({
              ...(color ? { backgroundColor: focused ? "#ffffff" : "#222222" } : {}),
              ...(opacity ? { opacity: focused ? 1 : 0.5 } : {}),
              ...(scale ? { transform: [{ scale: focused ? 1.1 : 1 }] } : {}),
            }));
            if (!color && !opacity && !scale) {
              expect(value).toBeUndefined();
              continue;
            }
            expect(value?.focusedColor !== undefined).toBe(color);
            expect(value?.restingColor !== undefined).toBe(color);
            expect(value?.focused?.opacity !== undefined).toBe(opacity);
            expect(value?.focused?.transform !== undefined).toBe(scale);
          }
    });

    it("ignores properties that do not differ, whatever they hold", () => {
      expect(
        derived(({ focused }) => ({
          width: 100,
          transform: [{ rotate: "3deg" }],
          opacity: focused ? 1 : 0.5,
        })),
      ).toEqual({ focused: { opacity: 1 }, resting: { opacity: 0.5 } });
    });

    it.each([
      [
        "a transform with rotate",
        ({ focused }: PressableState) => ({
          opacity: 1,
          transform: [{ rotate: focused ? "5deg" : "0deg" }],
        }),
      ],
      [
        "a transform with translate",
        ({ focused }: PressableState) => ({
          transform: [{ translateY: focused ? -4 : 0 }],
        }),
      ],
      [
        "a transform with scale and translate",
        ({ focused }: PressableState) => ({
          transform: [{ scale: focused ? 1.1 : 1 }, { translateY: focused ? -4 : 0 }],
        }),
      ],
      [
        "a transform step with two keys",
        ({ focused }: PressableState) => ({
          transform: [{ scale: focused ? 1.1 : 1, scaleX: 1 }],
        }),
      ],
      [
        "a non-finite scale",
        ({ focused }: PressableState) => ({
          transform: [{ scale: focused ? Number.NaN : 1 }],
        }),
      ],
      [
        "a transform only one state has",
        ({ focused }: PressableState) => (focused ? { transform: [{ scale: 1.1 }] } : {}),
      ],
      [
        "an opacity only one state has",
        ({ focused }: PressableState) => (focused ? { opacity: 1 } : {}),
      ],
      [
        "a non-number opacity",
        ({ focused }: PressableState) => ({
          opacity: focused ? "1" : 0.5,
        }),
      ],
      [
        "zIndex",
        ({ focused }: PressableState) => ({
          opacity: focused ? 1 : 0.5,
          zIndex: focused ? 1 : 0,
        }),
      ],
      [
        "width",
        ({ focused }: PressableState) => ({
          transform: [{ scale: focused ? 1.1 : 1 }],
          width: focused ? 110 : 100,
        }),
      ],
      [
        "position",
        ({ focused }: PressableState) => ({
          opacity: focused ? 1 : 0.5,
          top: focused ? 4 : 0,
        }),
      ],
      [
        "a rounded border",
        ({ focused }: PressableState) => ({
          borderWidth: 3,
          borderRadius: 4,
          borderColor: focused ? "white" : "black",
        }),
      ],
      [
        "a per-edge override",
        ({ focused }: PressableState) => ({
          borderWidth: 3,
          borderLeftColor: "red",
          borderColor: focused ? "white" : "black",
        }),
      ],
      [
        "a border color missing in one state",
        ({ focused }: PressableState) => ({
          borderWidth: 4,
          borderColor: focused ? "white" : undefined,
        }),
      ],
      [
        "a border",
        ({ focused }: PressableState) => ({
          opacity: focused ? 1 : 0.5,
          borderWidth: focused ? 2 : 0,
        }),
      ],
      [
        "the transform origin",
        ({ focused }: PressableState) => ({
          transform: [{ scale: focused ? 1.1 : 1 }],
          transformOrigin: focused ? "left top" : "center",
        }),
      ],
      [
        "a property only one state has",
        ({ focused }: PressableState) => ({
          opacity: focused ? 1 : 0.5,
          ...(focused ? { borderRadius: 4 } : {}),
        }),
      ],
    ])("does not qualify %s", (_name, style) => {
      expect(derived(style)).toBeUndefined();
    });

    it("never qualifies when the style reads hovered, however it uses opacity", () => {
      expect(derived((state) => ({ opacity: state.hovered ? 1 : 0.5 }))).toBeUndefined();
    });

    it("calls an opacity and scale style function once per function", () => {
      let calls = 0;
      const style = ({ focused }: PressableState) => {
        calls++;
        return { opacity: focused ? 1 : 0.5, transform: [{ scale: focused ? 1.1 : 1 }] };
      };
      const { view } = card(style, { opacity: 0.5, transform: [{ scale: 1 }] });
      expect(automaticFocusPresentation(view)).toBeDefined();
      const after = calls;
      expect(automaticFocusPresentation(view)).toBeDefined();
      expect(calls).toBe(after);
    });

    it("derives again after a throw, as for color", () => {
      let throwing = true;
      const { view, source } = card(({ focused }) => {
        if (throwing) throw new Error("data not loaded yet");
        return { opacity: focused ? 1 : 0.5 };
      }, {});
      expect(automaticFocusPresentation(view)).toBeUndefined();
      throwing = false;
      source.paint = { opacity: 0.5 };
      source.style = (({ focused }: PressableState) => ({ opacity: focused ? 1 : 0.5 })) as never;
      expect(automaticFocusPresentation(view)).toEqual({
        focused: { opacity: 1 },
        resting: { opacity: 0.5 },
      });
    });
  });
});
