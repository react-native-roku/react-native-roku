import { expect, it } from "vitest";
import { SpeechChanges } from "./accessibility";
import type { NativePlacement } from "../react-native/nativeHostContext";
import { normalizeAccessibility } from "../react-native/accessibility";
import type { PlacedElement } from "./placements";

it("invalidates only the spoken views that read an edited source or its exposure", () => {
  const root = { children: [], props: {} } as unknown as PlacedElement;
  const placements = new Map<string, NativePlacement>();
  const lookup = (id: string) => placements.get(id);
  const node = (id: string, scalarText: string, ids?: string) => {
    const layout = {
      id,
      scalarText,
      accessibility: normalizeAccessibility({ "aria-describedby": ids }),
    };
    const value = {
      parent: root,
      placementID: id,
      children: [],
      props: { layout },
      publishedPlacement: { layout },
    } as unknown as PlacedElement;
    const rect = { x: 0, y: 0, width: 10, height: 10 };
    placements.set(id, { node: value, handle: value.handle, local: rect, global: rect });
    return value;
  };
  const speech = new SpeechChanges();
  const first = node("first", "one");
  const a = node("a", "A", "first missing");
  const b = node("b", "B", "second");
  const second = node("second", "two");
  expect(speech.track(a, lookup)?.semantics?.hint).toBe("one");
  expect(speech.track(b, lookup)?.semantics?.hint).toBe("two");
  speech.changed(first);
  speech.changed("missing");
  expect([...speech.pending]).toEqual([a]);
  speech.pending.clear();
  speech.changed(root);
  expect(speech.pending.size).toBe(0);
  speech.changed(root, true);
  expect(speech.pending).toEqual(new Set([a, b]));
  speech.pending.clear();
  speech.forget(b);
  speech.changed(second);
  expect(speech.pending.size).toBe(0);
});
