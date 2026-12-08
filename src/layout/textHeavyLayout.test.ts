import { expect, it } from "vitest";
import {
  calculateFlexLayout,
  FlexLayoutTree,
  flexLayoutStatistics,
  type LayoutInput,
  type LayoutStyle,
  type TextMeasure,
} from "./flexLayout";

// A settings screen shaped like a large app's: sections of rows, each with a title, a
// wrapped description and a segmented control, plus absolute focus rings,
// percentage widths, gaps and `flex: 1`. About 300 layout nodes, 10 levels deep.
const viewport = { width: 1920, height: 1080 };
const measure: TextMeasure = (input, width) => {
  const lines: string[] = [];
  let line = "";
  for (const word of input.text!.split(" ")) {
    const candidate = line ? `${line} ${word}` : word;
    if (!line || width == null || candidate.length * 9 <= width) line = candidate;
    else {
      lines.push(line);
      line = word;
    }
  }
  lines.push(line);
  const longest = Math.max(...lines.map((value) => value.length * 9));
  return { width: Math.min(longest, width ?? longest), height: lines.length * 22 };
};

type Edit = { readonly section: number; readonly row: number };
function screen(keys: Map<string, object>, edit?: Edit): LayoutInput {
  const node = (name: string, style: LayoutStyle, children: LayoutInput[] = [], text?: string) => {
    if (!keys.has(name)) keys.set(name, {});
    return {
      key: keys.get(name)!,
      style,
      children,
      ...(text === undefined ? {} : { text }),
    } as LayoutInput;
  };
  const ring = (name: string) =>
    node(name, { position: "absolute", top: -4, left: -4, right: -4, bottom: -4, borderWidth: 2 });
  const segment = (name: string, label: string) =>
    node(
      name,
      { paddingHorizontal: 16, paddingVertical: 8, alignItems: "center", borderRadius: 8 },
      [ring(name + ".ring"), node(name + ".label", { fontSize: 16 }, [], label)],
    );
  const row = (s: number, r: number) => {
    const id = `s${s}.r${r}`;
    const edited = edit && edit.section === s && edit.row === r;
    return node(id, { flexDirection: "row", alignItems: "center", gap: 24, paddingVertical: 12 }, [
      node(id + ".text", { flex: 1, gap: 4 }, [
        node(id + ".title", { fontSize: 18, fontWeight: "600" }, [], `Setting ${s}.${r}`),
        node(
          id + ".description",
          { fontSize: 14, color: "#aaa" },
          [],
          edited
            ? "A shorter description"
            : "A longer description of what this setting changes, which wraps onto a second line",
        ),
      ]),
      node(
        id + ".control",
        { flexDirection: "row", width: "40%", justifyContent: "flex-end", gap: 8 },
        [
          segment(id + ".a", "Small"),
          segment(id + ".b", "Medium"),
          ...(edited ? [] : [segment(id + ".c", "Large")]),
        ],
      ),
    ]);
  };
  return node("root", { width: 1920, height: 1080, flexDirection: "row" }, [
    node("rail", { width: 120 }),
    node("content", { flex: 1, padding: 48, gap: 32 }, [
      node("heading", { fontSize: 40, marginBottom: 8 }, [], "Playback"),
      ...[0, 1, 2, 3].map((s) =>
        node(`s${s}`, { gap: 8, borderRadius: 12, padding: 16 }, [
          node(`s${s}.title`, { fontSize: 22, letterSpacing: 1 }, [], `Section ${s}`),
          ...[0, 1, 2, 3, 4].map((r) => row(s, r)),
        ]),
      ),
    ]),
  ]);
}

const count = (input: LayoutInput): number => 1 + input.children.reduce((n, c) => n + count(c), 0);
function expectFresh(actual: Map<LayoutInput, unknown>, input: LayoutInput) {
  const fresh = calculateFlexLayout(input, viewport, measure);
  expect([...actual.values()]).toEqual([...fresh.values()]);
}

it("lays out a text-heavy screen and an edit to one row without measuring every text again", () => {
  const keys = new Map<string, object>();
  const tree = new FlexLayoutTree();
  const measured = (run: () => Map<LayoutInput, unknown>) => {
    const before = flexLayoutStatistics.measures;
    const result = run();
    return { result, measures: flexLayoutStatistics.measures - before };
  };
  const first = screen(keys);
  expect(count(first)).toBeGreaterThan(250);
  const initial = measured(() => tree.layout(first, viewport, measure));
  expectFresh(initial.result, first);
  expect(initial.measures).toBeGreaterThan(100);

  // One row loses a segment and gets a shorter description, as a large app's
  // settings change after their first commit: only the edited text and the
  // text with a margin are measured again, not the whole screen.
  const second = screen(keys, { section: 1, row: 2 });
  const edited = measured(() => tree.layout(second, viewport, measure, { remeasure: false }));
  expectFresh(edited.result, second);
  expect(edited.measures).toBeLessThanOrEqual(4);

  // Nothing changed: only the text with a margin.
  const unchanged = measured(() => tree.layout(second, viewport, measure, { remeasure: false }));
  expectFresh(unchanged.result, second);
  expect(unchanged.measures).toBeLessThanOrEqual(1);
});
