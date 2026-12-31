import { describe, expect, it, vi } from "vitest";
import {
  calculateFlexLayout,
  type LayoutInput,
  type LayoutRect,
  type LayoutStyle,
} from "../layout/flexLayout.fixture";
import { DirectLayout, type LayoutNode } from "./layout";
import Yoga, { setMeasureFunc, yogaMemory } from "../layout/yoga";

import { developmentWarnings } from "../host/degrade.fixture";

const viewport = { width: 640, height: 360 };
const warnings = developmentWarnings();

it("skips default Yoga edge lookups only while each edge group is unset", () => {
  const layout = new DirectLayout(viewport);
  const node = layout.create();
  const handle = (node.yoga as typeof node.yoga & { L: { N: number } }).L.N;
  const slot = yogaMemory.HEAP32[handle >> 2] >>> 5;
  const flags = () => yogaMemory.rnrDefaultEdges?.[slot];
  layout.insert(layout.root, node, 0);
  try {
    expect(flags()).toBe(7);
    layout.updateStyle(node, { width: 100, height: 60, marginLeft: 10 });
    expect(flags()).toBe(6);
    layout.calculate();
    expect(node.rect?.x).toBe(10);
    layout.updateStyle(node, { width: 100, height: 60, paddingLeft: 4, borderLeftWidth: 2 });
    expect(flags()).toBe(1);
    layout.calculate();
    expect(node.rect?.x).toBe(0);
    expect(node.yoga.getComputedPadding(Yoga.EDGE_LEFT)).toBe(4);
    expect(node.yoga.getComputedBorder(Yoga.EDGE_LEFT)).toBe(2);
    layout.updateStyle(node, { width: 100, height: 60 });
    expect(flags()).toBe(7);
    layout.calculate();
    expect(node.yoga.getComputedPadding(Yoga.EDGE_LEFT)).toBe(0);
    expect(node.yoga.getComputedBorder(Yoga.EDGE_LEFT)).toBe(0);
  } finally {
    layout.dispose();
  }
  expect(flags()).toBe(0);
});

const measure = (text: string, width?: number) => {
  const length = text.length * 7;
  const line = Math.max(1, width ?? length);
  return { width: Math.min(length, line), height: 16 * Math.max(1, Math.ceil(length / line)) };
};

interface Model extends LayoutInput {
  style: LayoutStyle;
  children: Model[];
  text?: string;
  node: LayoutNode;
}

function fixture(pointScaleFactor = 0) {
  const engine = new DirectLayout(viewport, pointScaleFactor);
  function create(style: LayoutStyle, text?: string, root = false): Model {
    const item: Model = { style, text, children: [], node: root ? engine.root : engine.create() };
    engine.updateStyle(item.node, style);
    if (text !== undefined) engine.setMeasure(item.node, (width) => measure(item.text!, width));
    return item;
  }
  const root = create({}, undefined, true);
  function insert(parent: Model, child: Model, index = parent.children.length) {
    parent.children.splice(index, 0, child);
    engine.insert(parent.node, child.node, index);
    return child;
  }
  function remove(parent: Model, child: Model) {
    parent.children.splice(parent.children.indexOf(child), 1);
    engine.remove(parent.node, child.node);
  }
  function style(item: Model, value: LayoutStyle) {
    item.style = value;
    engine.updateStyle(item.node, value);
  }
  function verify(step: string) {
    const fresh = calculateFlexLayout(root, viewport, (input, width) =>
      measure(input.text!, width),
    );
    const expected = new Set<LayoutNode>();
    const previous = new Map<Model, LayoutRect | undefined>();
    for (const entry of fresh.keys()) previous.set(entry as Model, (entry as Model).node.rect);
    const moved = engine.calculate();
    for (const [entry, rect] of fresh) {
      const item = entry as Model;
      const actual = item.node.rect!;
      const before = previous.get(item);
      for (const key of ["x", "y", "width", "height"] as const) {
        expect(actual[key], step + " " + JSON.stringify(entry.style) + " " + key).toBeCloseTo(
          rect[key],
          3,
        );
      }
      // Detect every actual change, including new nodes. Compare exact stored
      // rectangles here because incremental and cold Yoga can differ by a ULP.
      if (
        !before ||
        before.x !== actual.x ||
        before.y !== actual.y ||
        before.width !== actual.width ||
        before.height !== actual.height
      )
        expected.add(item.node);
    }
    expect(moved.length, step).toBe(expected.size);
    for (const node of moved) expect(expected.delete(node), step).toBe(true);
  }
  return { engine, create, root, insert, remove, style, verify };
}

it("solves only changed fixed boxes while covered and restores the full screen on Back", () => {
  const { engine, root, create, insert, style, verify, remove } = fixture();
  try {
    const visible = { width: 600, height: 320 };
    const screen = insert(root, create(visible));
    const list = insert(screen, create({ flexDirection: "row", flexWrap: "wrap" }));
    const cards = Array.from({ length: 18 }, () =>
      insert(list, create({ width: 90, height: 80, marginRight: 5 })),
    );
    const labels = cards.map((card) => insert(card, create({}, "item")));
    verify("initial");
    style(screen, { ...visible, display: "none" });
    engine.calculate();
    const covered = { node: screen.node, x: 0, y: 0 };
    function prepare() {
      engine.calculate(covered);
      const fresh = calculateFlexLayout({ ...screen, style: visible }, visible, (item, width) =>
        measure(item.text!, width),
      );
      for (const [item, rect] of fresh)
        if ((item as Model).node !== screen.node) expect((item as Model).node.rect).toEqual(rect);
    }
    prepare();
    const full = cards.length;
    style(labels[8], { width: 14 });
    const badge = insert(cards[14], create({ height: 12 }), 0);
    prepare();
    expect(engine.visits).toBeLessThan(full / 2);
    remove(cards[14], badge);
    insert(cards[9], badge);
    prepare();
    expect(engine.visits).toBeLessThan(full / 2);
    // A local edit to an already dirty ancestor must cancel both tentative solves.
    style(labels[8], { width: 28 });
    style(labels[9], { width: 35 });
    style(list, { ...list.style, paddingLeft: 8 });
    prepare();
    expect(engine.visits).toBeGreaterThanOrEqual(full);
    style(cards[4], { width: 100, height: 80 });
    prepare();
    style(labels[8], { width: 21 });
    prepare();
    expect(engine.visits).toBeLessThan(full / 2);
    style(screen, visible);
    verify("immediate reveal");
    style(list, { flexDirection: "row-reverse", flexWrap: "wrap" });
    verify("live relayout");
  } finally {
    engine.dispose();
  }
});

it("uses the last visible layout for the first covered paint at the same origin", () => {
  const { engine, create, insert, style, root } = fixture(2 / 3);
  try {
    const screen = insert(root, create({ width: 600, height: 320 }));
    const label = insert(screen, create({ width: 120 }, "Before"));
    engine.calculate();
    const original = label.node.rect;
    style(screen, { ...screen.style, display: "none" });
    engine.calculate();
    const before = engine.calculations;
    const covered = { node: screen.node, x: 0, y: 0 };
    engine.calculate(covered);
    expect(engine.calculations).toBe(before);
    expect(engine.visits).toBe(0);
    expect(label.node.rect).toBe(original);
    engine.setMeasure(label.node, () => ({ width: 120, height: 48 }));
    engine.calculate(covered);
    expect(engine.calculations).toBeGreaterThan(before);
    expect(label.node.logicalRect?.height).toBe(48);
  } finally {
    engine.dispose();
  }
});

it("keeps covered text aligned on the paint grid and falls back for changed constraints", () => {
  const engine = new DirectLayout(viewport, 2 / 3);
  try {
    function add(parent: LayoutNode, style: LayoutStyle) {
      const node = engine.create();
      engine.updateStyle(node, style);
      engine.insert(parent, node, parent.children.length);
      return node;
    }
    const screen = add(engine.root, { width: 600, height: 320, display: "none" });
    const row = add(screen, { width: 320, height: 120, marginLeft: 13 });
    const label = add(row, { marginLeft: 7 });
    engine.setMeasure(label, (width) => measure("short", width));
    for (let i = 0; i < 8; i++) add(screen, { width: 40, height: 16 });
    const covered = { node: screen, x: 0.25, y: 0 };
    engine.calculate(covered);
    const full = screen.children.length;
    engine.setMeasure(label, (width) => measure("a much longer title ".repeat(4), width));
    engine.calculate(covered);
    expect(engine.visits).toBeLessThan(full);
    const painted = label.rect;
    expect(label.absoluteX).toBe(20.25);
    const calculations = engine.calculations;
    // A paint-only preparation at the same origin already has the exact boxes.
    expect(engine.calculate(covered)).toHaveLength(0);
    expect(engine.calculations).toBe(calculations);
    expect(engine.visits).toBe(0);
    expect(label.rect).toBe(painted);
    engine.updateStyle(label, { width: "50%" });
    engine.calculate(covered);
    expect(engine.visits).toBeGreaterThanOrEqual(full);
    expect(label.logicalRect?.width).toBe(160);
    engine.updateStyle(label, { marginLeft: 7 });
    engine.calculate({ ...covered, x: 1.25 });
    expect(engine.visits).toBeGreaterThanOrEqual(full);
    expect(label.absoluteX).toBe(21.25);
    engine.updateStyle(screen, { width: 480, height: 320, display: "none" });
    engine.updateStyle(row, { width: 280, height: 120, marginLeft: 13 });
    engine.calculate(covered);
    expect(engine.visits).toBeGreaterThanOrEqual(full);
    expect(label.logicalRect?.width).toBe(273);
  } finally {
    engine.dispose();
  }
});

it("finishes horizontal cell layout in the covered row before Back", () => {
  const { engine, root, create, insert, style, verify } = fixture();
  try {
    const visible = { width: 600, height: 320 };
    const screen = insert(root, create(visible));
    const row = insert(screen, create({ width: 560, height: 96 }));
    const strip = insert(row, create({ flexDirection: "row" }));
    const labels = Array.from({ length: 4 }, () => {
      const cell = insert(
        strip,
        create({
          flexDirection: "row",
          flexShrink: 0,
          [Symbol.for("react-native-roku.horizontalCollectionCell")]: true,
        }),
      );
      const card = insert(cell, create({ width: 120, height: 90 }));
      return insert(card, create({ height: 24 }));
    });
    verify("mounted");
    style(screen, { ...visible, display: "none" });
    const covered = { node: screen.node, x: 0, y: 0 };
    engine.calculate(covered);
    const solves = engine.calculations;
    for (const label of labels) style(label, { height: 36 });
    engine.calculate(covered);
    expect(engine.calculations - solves).toBe(1);
    expect(row.node.yoga.isDirty()).toBe(false);
    expect(strip.node.yoga.isDirty()).toBe(false);
    for (const label of labels) expect(label.node.rect?.height).toBe(36);
    style(screen, visible);
    verify("reveal prepared cells");
  } finally {
    engine.dispose();
  }
});

describe("horizontal items filled after placement", () => {
  function staged(pointScaleFactor = 0) {
    const f = fixture(pointScaleFactor);
    const { create, root, insert, verify } = f;
    const visible = { width: 600, height: 320 };
    const screen = insert(root, create(visible));
    const row = insert(screen, create({ flexDirection: "row", width: 560, height: 100 }));
    const cell = insert(
      row,
      create({
        flexDirection: "row",
        flexShrink: 0,
        [Symbol.for("react-native-roku.horizontalCollectionCell")]: true,
      }),
    );
    const item = insert(
      cell,
      create({ width: 121, height: 91, marginLeft: 5, marginRight: 8, marginTop: 3 }),
    );
    insert(row, create({ width: 36, height: 80 }));
    verify("empty item");
    return { ...f, visible, screen, row, cell, item };
  }

  it("finishes a chain of covered edits without dirtying the row or deferring work to Back", () => {
    const { engine, style, insert, create, screen, visible, row, item, verify } = staged(1);
    try {
      const covered = { node: screen.node, x: 0, y: 0 };
      style(screen, { ...visible, display: "none" });
      engine.calculate(covered);
      const calls = vi.spyOn(row.node.yoga, "calculateLayout");
      const padded = insert(item, create({ padding: 6 }));
      engine.calculate(covered);
      const label = insert(padded, create({}, "a long item title that wraps"));
      expect(row.node.yoga.isDirty()).toBe(false);
      engine.calculate(covered);
      expect(label.node.absoluteX).toBe(11);
      expect(label.node.absoluteY).toBe(9);
      expect(label.node.rect?.width).toBe(109);
      expect(calls).not.toHaveBeenCalled();
      expect(item.node.contentRoot?.isDirty()).toBe(false);
      const measures = engine.measures;
      style(screen, visible);
      verify("immediate Back");
      expect(engine.measures).toBe(measures);
      label.text = "a much longer string that should wrap twice";
      engine.markTextDirty(label.node, true);
      verify("new label while visible");
      expect(label.node.rect?.height).toBe(48);
    } finally {
      engine.dispose();
    }
  });

  it("uses the checked text width once when another line is needed", () => {
    const { engine, create, insert, item, verify } = staged();
    try {
      const label = insert(item, create({}, "short"));
      const callback = vi.fn((width?: number) => measure(label.text!, width));
      engine.setMeasure(label.node, callback);
      verify("first line");
      callback.mockClear();
      label.text = "now the title occupies two lines";
      engine.markTextDirty(label.node, true);
      verify("wrapped");
      expect(callback).toHaveBeenCalledTimes(1);
    } finally {
      engine.dispose();
    }
  });

  it.each(["percentage", "baseline", "resize", "reparent"])(
    "rejoins ordinary layout for %s",
    (reason) => {
      const { engine, style, create, insert, remove, verify, row, item, cell } = staged();
      try {
        const first = insert(item, create({ height: 14 }));
        const last = insert(item, create({ height: 15 }));
        const middle = insert(item, create({ height: 12 }), 1);
        verify("fill");
        expect(item.node.contentRoot).toBeDefined();
        style(middle, { display: "none" });
        verify("hide");
        style(middle, { height: 8 });
        verify("show in order");
        remove(item, first);
        insert(item, first);
        verify("move to end");
        if (reason === "percentage") style(last, { width: "50%", height: 13 });
        if (reason === "baseline") style(row, { ...row.style, alignItems: "baseline" });
        if (reason === "resize") style(item, { width: 99, height: 81, padding: 5 });
        if (reason === "reparent") {
          remove(cell, item);
          insert(row, item);
        }
        verify(reason);
        expect(item.node.contentRoot).toBeUndefined();
        style(last, { height: 22 });
        verify("later sibling change");
      } finally {
        engine.dispose();
      }
    },
  );

  it("releases detached contents when an item is retired or becomes a measured leaf", () => {
    const { engine, create, insert, remove, verify, cell, item } = staged();
    try {
      const child = insert(item, create({ height: 2 }));
      verify("filled");
      remove(item, child);
      engine.destroy(child.node);
      engine.setMeasure(item.node, () => ({ width: 10, height: 20 }));
      expect(item.node.contentRoot).toBeUndefined();
      engine.clearMeasure(item.node);
      insert(item, create({ height: 4 }));
      verify("filled again");
      remove(cell, item);
      engine.destroy(item.node);
      expect(item.node.contentRoot).toBeUndefined();
      verify("retired");
    } finally {
      engine.dispose();
    }
  });
});

it.each([
  { property: "position", unsupported: "static", fallback: "relative", previous: "absolute" },
  { property: "display", unsupported: "contents", fallback: "flex", previous: "none" },
])(
  "uses $fallback for $property $unsupported on both layout paths",
  ({ property, unsupported, fallback, previous }) => {
    const { engine, create, root, insert, style, verify } = fixture();
    try {
      style(root, { flexDirection: "row" });
      insert(root, create({ width: 24, height: 20 }));
      const boxStyle = { width: 40, height: 20, left: 3, top: 2 };
      const box = insert(root, create({ ...boxStyle, [property]: previous }));
      const child = insert(box, create({ width: 12, height: 5 }));
      engine.calculate();
      style(box, { ...boxStyle, [property]: unsupported });
      verify("compatibility layout");
      expect(box.node.rect).toEqual({ x: 27, y: 2, width: 40, height: 20 });
      expect(child.node.rect?.width).toBe(12);
      style(box, { ...boxStyle, [property]: fallback });
      verify("native fallback style");
      expect(box.node.rect).toEqual({ x: 27, y: 2, width: 40, height: 20 });
      expect(warnings.all()).toEqual([
        expect.stringContaining(`C03_LAYOUT_VALUE ${property}: ${unsupported}`),
      ]);
    } finally {
      engine.dispose();
    }
  },
);

it.each([
  { width: "100", expected: 100 },
  { width: "50px", expected: viewport.width },
  { width: "max-content", expected: viewport.width },
  { width: "calc(100% - 20px)", expected: viewport.width },
  { width: -12, expected: 0 },
  { width: "-10%", expected: 0 },
  { width: Number.MAX_VALUE, expected: viewport.width },
  { width: "1e80", expected: viewport.width },
  { width: "1e80%", expected: viewport.width },
])("updates a retained width to $width on both paths", ({ width, expected }) => {
  const { engine, create, root, insert, style, verify } = fixture();
  try {
    const box = insert(root, create({ width: 20, height: 8 }));
    engine.calculate();
    style(box, { width, height: 8 });
    verify("updated width");
    expect(box.node.rect?.width).toBe(expected);
    expect(warnings.count("C03_LAYOUT_VALUE")).toBe(1);
    style(box, { width: 80, height: 8 });
    verify("restored width");
    expect(box.node.rect?.width).toBe(80);
  } finally {
    engine.dispose();
  }
});

it.each([
  ["alignItems", "center", "unknown"],
  ["flexDirection", "row", "constructor"],
  ["padding", 10, "auto"],
  ["maxWidth", 42, "auto"],
  ["margin", 8, "10px"],
  ["left", 18, "auto"],
  ["flexGrow", 1, "unknown"],
  ["flexGrow", 1, "1e80"],
  ["aspectRatio", 2, "1/0"],
  ["aspectRatio", 2, 0],
  ["aspectRatio", 2, -1],
  ["aspectRatio", 2, Number.MIN_VALUE],
  ["aspectRatio", 2, "1e100"],
] as const)("clears unsupported %s on both paths", (key, previous, invalid) => {
  const { engine, create, root, insert, style, verify } = fixture();
  try {
    const box = insert(root, create({ [key]: previous }));
    insert(box, create({ height: 10 }));
    insert(box, create({ height: 8 }));
    engine.calculate();
    style(box, { [key]: invalid });
    verify("unsupported value");
    expect(box.node.rect).toEqual({ x: 0, y: 0, width: viewport.width, height: 18 });
    expect(warnings.count("C03_LAYOUT_VALUE")).toBe(1);
  } finally {
    engine.dispose();
  }
});

it("uses space-around for alignContent space-evenly on both paths", () => {
  const { engine, create, root, insert, style, verify } = fixture();
  try {
    const wrap = { flexDirection: "row", flexWrap: "wrap" };
    style(root, { ...wrap, alignContent: "space-evenly" });
    const first = insert(root, create({ width: 400, height: 20 }));
    const second = insert(root, create({ width: 400, height: 20 }));
    verify("space-evenly");
    const offsets = [first.node.rect?.y, second.node.rect?.y];
    expect(offsets).toEqual([80, 260]);
    style(root, { ...wrap, alignContent: "space-around" });
    verify("space-around");
    expect([first.node.rect?.y, second.node.rect?.y]).toEqual(offsets);
    expect(warnings.count("C03_LAYOUT_VALUE")).toBe(1);
  } finally {
    engine.dispose();
  }
});

it("resets a nonfinite layout style to the same value as an absent style", () => {
  const { engine, create, root, insert, style, verify } = fixture();
  try {
    const meter = insert(
      root,
      create({ width: 45, height: 24, margin: 8, alignSelf: "flex-start" }),
    );
    engine.calculate();
    expect(meter.node.rect?.width).toBe(45);
    const invalidStyle = {
      width: "NaN%",
      height: 24,
      alignSelf: "flex-start",
      margin: 8,
      marginLeft: NaN,
      paddingTop: Infinity,
      borderLeftWidth: NaN,
      flexGrow: Infinity,
      aspectRatio: NaN,
      gap: NaN,
      top: "Infinity%",
    };
    style(meter, invalidStyle);
    verify("nonfinite values in a retained box");
    const ignored = meter.node.rect;
    style(meter, { height: 24, margin: 8, alignSelf: "flex-start" });
    verify("the same values removed");
    expect(meter.node.rect).toEqual(ignored);
    style(meter, { width: 73, height: 24, margin: 8, alignSelf: "flex-start" });
    verify("finite width after recovery");
    expect(meter.node.rect?.width).toBe(73);
  } finally {
    engine.dispose();
  }
});

it.each([2 / 3, 1, 2])("preserves Yoga's native pixel grid at scale %s", (scale) => {
  const direct = new DirectLayout(viewport, scale);
  const group = direct.create();
  const label = direct.create();
  direct.insert(direct.root, group, 0);
  direct.insert(group, label, 0);
  direct.updateStyle(label, { marginLeft: 3.2, marginTop: -0.2 });
  direct.setMeasure(label, () => ({ width: 35.34, height: 11.72 }));

  const config = Yoga.Config.create();
  config.setPointScaleFactor(scale);
  const nativeRoot = Yoga.Node.createWithConfig(config);
  const nativeGroup = Yoga.Node.createWithConfig(config);
  const nativeLabel = Yoga.Node.createWithConfig(config);
  nativeRoot.setWidth(viewport.width);
  nativeRoot.setHeight(viewport.height);
  nativeRoot.insertChild(nativeGroup, 0);
  nativeGroup.insertChild(nativeLabel, 0);
  nativeLabel.setMargin(Yoga.EDGE_LEFT, 3.2);
  nativeLabel.setMargin(Yoga.EDGE_TOP, -0.2);
  setMeasureFunc(nativeLabel, () => ({ width: 35.34, height: 11.72 }));
  try {
    // Alter the ancestor's subpixel phase while the measured child's inputs stay fixed.
    for (const left of [-1.78, -0.32, 0, 0.12, 0.51, 1.24, 1.96, 3.3]) {
      direct.updateStyle(group, {
        alignItems: "flex-start",
        width: 82.75,
        height: 38.45,
        left,
      });
      nativeGroup.setAlignItems(Yoga.ALIGN_FLEX_START);
      nativeGroup.setWidth(82.75);
      nativeGroup.setHeight(38.45);
      nativeGroup.setPosition(Yoga.EDGE_LEFT, left);
      direct.calculate();
      nativeRoot.calculateLayout(viewport.width, viewport.height, Yoga.DIRECTION_LTR);
      for (const [actual, expected] of [
        [group, nativeGroup],
        [label, nativeLabel],
      ] as const) {
        const { left: x, top: y, width, height } = expected.getComputedLayout();
        expect(actual.rect).toEqual({ x, y, width, height });
      }
      expect(label.logicalRect?.width).toBeCloseTo(35.34);
    }
  } finally {
    nativeGroup.removeChild(nativeLabel);
    nativeRoot.removeChild(nativeGroup);
    Yoga.Node.destroy(nativeLabel);
    Yoga.Node.destroy(nativeGroup);
    Yoga.Node.destroy(nativeRoot);
    Yoga.Config.destroy(config);
    direct.dispose();
  }
});

it("keeps exact boxes shared and re-snaps when text measurement changes", () => {
  const direct = new DirectLayout(viewport, 1);
  const child = direct.create();
  const sibling = direct.create();
  try {
    direct.insert(direct.root, child, 0);
    direct.insert(direct.root, sibling, 1);
    const box = { width: 23, height: 12, left: -4 };
    direct.updateStyle(child, box);
    direct.calculate();
    const first = child.rect;
    expect(first).toEqual({ x: -4, y: 0, width: 23, height: 12 });
    expect(first).toBe(child.logicalRect);
    direct.updateStyle(child, { ...box, left: -3.25 });
    direct.calculate();
    const logical = child.logicalRect;
    expect(child.rect?.x).toBe(-3);
    expect(logical?.x).toBe(-3.25);
    direct.setMeasure(child, () => ({ width: 23, height: 12 }));
    direct.calculate();
    const measured = child.rect;
    expect(measured?.x).toBe(-4);
    direct.updateStyle(sibling, { height: 6 });
    direct.calculate();
    expect(child.rect).toBe(measured);
    direct.clearMeasure(child);
    direct.calculate();
    expect(child.logicalRect).toBe(logical);
    expect(child.rect?.x).toBe(-3);
    expect(first?.x).toBe(-4);
  } finally {
    direct.dispose();
  }
});

it("rounds both unit-scale endpoints beyond float32's consecutive integers", () => {
  const direct = new DirectLayout(viewport, 1);
  const child = direct.create();
  try {
    direct.insert(direct.root, child, 0);
    direct.updateStyle(child, { position: "absolute", left: 2 ** 24, width: 1, height: 1 });
    direct.calculate();
    expect(child.logicalRect?.width).toBe(1);
    expect(child.rect?.width).toBe(0);
  } finally {
    direct.dispose();
  }
});

describe("direct layout", () => {
  it("gives a flex section usable height inside a centered intrinsic parent", () => {
    const { engine, create, root, insert } = fixture();
    try {
      const screen = insert(
        root,
        create({ flex: 1, width: 640, alignItems: "center", justifyContent: "center" }),
      );
      const content = insert(
        screen,
        create({
          alignItems: "center",
          justifyContent: "flex-end",
          marginTop: 24,
          marginBottom: 8,
          paddingHorizontal: 16,
          gap: 12,
        }),
      );
      const hero = insert(
        content,
        create({
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          paddingHorizontal: 12,
          marginBottom: 12,
          gap: 4,
        }),
      );
      insert(hero, create({ width: 54, height: 54 }));
      const titleHolder = insert(hero, create({ marginTop: 8 }));
      const title = insert(titleHolder, create({}, "Welcome"));
      insert(content, create({ width: 70, height: 16 }));
      const card = insert(content, create({ width: 280, height: 96 }));
      insert(content, create({ width: 100, height: 38 }));

      engine.calculate();
      const fresh = calculateFlexLayout(root, viewport, (input, width) =>
        measure(input.text!, width),
      );
      for (const [section, headline] of [
        [hero.node.rect!, title.node.rect!],
        [fresh.get(hero)!, fresh.get(title)!],
      ]) {
        expect(section.height).toBeGreaterThan(54);
        expect(headline.height).toBe(16);
      }
      expect(card.node.rect!.y).toBeGreaterThan(hero.node.rect!.y + hero.node.rect!.height);
      expect(fresh.get(card)!.y).toBeGreaterThan(fresh.get(hero)!.y + fresh.get(hero)!.height);
    } finally {
      engine.dispose();
    }
  });

  it("shares a definite item box across cells but snaps each position independently", () => {
    const { engine, root, insert, create, style } = fixture(2 / 3);
    try {
      const row = insert(root, create({ width: 600, height: 100, flexDirection: "row" }));
      const cells = Array.from({ length: 2 }, () =>
        insert(
          row,
          create({
            flexDirection: "row",
            flexShrink: 0,
            [Symbol.for("react-native-roku.horizontalCollectionCell")]: true,
          }),
        ),
      );
      const items = cells.map((cell) =>
        insert(cell, create({ width: 100, height: 65, marginLeft: 1 })),
      );
      const read = vi.spyOn(items[1].node.yoga, "getComputedLayout");
      engine.calculate();
      expect(cells[0].node.itemBox).toEqual({ left: 1, top: 0, width: 100, height: 65 });
      expect(cells[1].node.itemBox).toBe(cells[0].node.itemBox);
      expect(read).not.toHaveBeenCalled();
      expect(items[0].node.rect?.width).not.toBe(items[1].node.rect?.width);
      style(items[1], { ...items[1].style, alignSelf: "center" });
      engine.calculate();
      expect(cells[1].node.itemBox).toBeUndefined();
      expect(read).toHaveBeenCalled();
    } finally {
      engine.dispose();
    }
  });

  it("preserves horizontal cell layout across size, constraint and child changes", () => {
    const horizontalCollectionCellStyle: LayoutStyle = {
      flexDirection: "row",
      flexShrink: 0,
      [Symbol.for("react-native-roku.horizontalCollectionCell")]: true,
    };
    const { engine, create, root, insert, remove, style, verify } = fixture();
    const row = insert(root, create({ width: 520, height: 200, flexDirection: "row" }));
    const cell = insert(row, create(horizontalCollectionCellStyle));
    const card = insert(cell, create({ width: 260, height: 100, marginRight: 24 }));
    insert(card, create({ marginLeft: 3 }, "The width of a measured descendant"));
    verify("definite card and a nonbinding limit");
    expect(cell.node.knownCellPointer).toBeDefined();
    const second = insert(row, create(horizontalCollectionCellStyle));
    const otherCard = insert(second, create({ width: 60, height: 130, marginTop: 4 }));
    verify("append a cell");
    style(row, { ...row.style, width: 100, height: 80 });
    verify("both limits bind");
    style(row, { ...row.style, width: 550, height: 200 });
    style(card, { width: 178, height: 85, marginLeft: 5, marginBottom: 20 });
    verify("resize the card and expand the viewport");
    style(cell, { ...horizontalCollectionCellStyle, paddingRight: 7 });
    verify("an additional wrapper style disables the shortcut");
    expect(cell.node.knownCellPointer).toBeUndefined();
    style(cell, horizontalCollectionCellStyle);
    style(card, { ...card.style, minWidth: 220 });
    verify("additional style disables the shortcut");
    expect(cell.node.knownCellPointer).toBeUndefined();
    style(card, { width: 130, height: 74, marginRight: 12 });
    style(otherCard, { ...otherCard.style, display: "none" });
    verify("restore the simple card and hide the other one");
    remove(second, otherCard);
    remove(cell, card);
    insert(second, card);
    verify("reparent the card");
    engine.destroy(otherCard.node);
    engine.dispose();
  });

  for (let seed = 1; seed <= 32; seed++) {
    it("matches fresh layout and changed rectangles after mutations, seed " + seed, () => {
      let state = seed;
      function random(n: number) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return Math.floor((state / 0x100000000) * n);
      }
      const { engine, create, root, insert, remove, style, verify } = fixture();
      const groups = [root];
      const leaves: { parent: Model; item: Model }[] = [];
      const leafStyles: LayoutStyle[] = [
        { width: "40%", height: 24 },
        { flex: 1, minWidth: 8 },
        { width: 52, height: 22 },
        { position: "absolute", inset: 2, insetInlineStart: 5 },
        { flexBasis: "25%", height: 14 },
        { marginLeft: 4, maxWidth: 83 },
        { width: "auto", paddingHorizontal: 3 },
        { minWidth: "25%", flexShrink: 1 },
        { alignSelf: "baseline", width: 36, height: 21 },
        { padding: "15%", left: "5%" },
        { width: "30%", aspectRatio: 1.5 },
        { height: "35%", flexGrow: 1 },
        { borderWidth: 2, maxWidth: "55%", marginRight: 7 },
      ];
      const groupStyles: LayoutStyle[] = [
        { width: 160, height: 80, flexDirection: "row", alignItems: "flex-end" },
        { flexDirection: "row", alignItems: "baseline", gap: 2 },
        { width: "80%", flexDirection: "row-reverse", gap: 3, flexWrap: "wrap" },
        { width: 200, height: 100, padding: 5, rowGap: 4 },
        { padding: "5%", flexDirection: "row", alignItems: "center" },
        { maxWidth: "60%", minHeight: 16, flex: 1 },
        { flexDirection: "column-reverse", paddingTop: "6%" },
        { width: 100, flexDirection: "row", justifyContent: "center", columnGap: "3%" },
      ];
      function addLeaf() {
        const parent = groups[random(groups.length)];
        const item = create(
          leafStyles[random(leafStyles.length)],
          random(2) ? "small title" : undefined,
        );
        insert(parent, item, random(parent.children.length + 1));
        leaves.push({ parent, item });
      }
      try {
        for (let i = 0; i < 6; i++) {
          const parent = groups[random(groups.length)];
          groups.push(insert(parent, create(groupStyles[random(groupStyles.length)])));
        }
        for (let i = 0; i < 12; i++) addLeaf();
        verify("seed " + seed + " mount");
        for (let i = 0; i < 40; i++) {
          const index = random(leaves.length);
          const leaf = leaves[index];
          switch (random(6)) {
            case 0:
              addLeaf();
              break;
            case 1:
              if (leaves.length > 1) {
                remove(leaf.parent, leaf.item);
                engine.destroy(leaf.item.node);
                leaves.splice(index, 1);
              }
              break;
            case 2:
              remove(leaf.parent, leaf.item);
              leaf.parent = groups[random(groups.length)];
              insert(leaf.parent, leaf.item, random(leaf.parent.children.length + 1));
              break;
            case 3:
              style(leaf.item, leafStyles[random(leafStyles.length)]);
              break;
            case 4:
              style(groups[1 + random(groups.length - 1)], groupStyles[random(groupStyles.length)]);
              break;
            case 5:
              if (leaf.item.text !== undefined) {
                leaf.item.text = "a longer wrapping title ".repeat(1 + random(5));
                engine.markTextDirty(leaf.item.node, true);
              }
              break;
          }
          verify("seed " + seed + " step " + i);
        }
      } finally {
        engine.dispose();
      }
    });
  }

  it("reads the same number of rectangles after a local edit at 500 and 5,000 unrelated leaves", () => {
    const counts = [500, 5000].map((size) => {
      const { engine, root, create, insert, style } = fixture();
      try {
        const branch = insert(root, create({ width: 64, height: 64 }));
        const leaf = insert(branch, create({ width: 20, height: 20 }));
        const unrelated = insert(root, create({ width: 32, height: 32 }));
        for (let i = 0; i < size; i++)
          insert(unrelated, create({ height: 1, marginRight: 2 }, "label"));
        engine.calculate();
        style(leaf, { width: 21, height: 20 });
        expect(engine.calculate()).toEqual([leaf.node]);
        const editVisits = engine.visits;
        const subtree = create({ width: 10 });
        insert(subtree, create({ height: 5 }));
        insert(subtree, create({ height: 8 }));
        insert(branch, subtree);
        expect(engine.calculate()).toHaveLength(3);
        expect(engine.visits).toBe(7);
        return editVisits;
      } finally {
        engine.dispose();
      }
    });
    expect(counts).toEqual([4, 4]);
  });
});

it("recomputes a wrapping label's measurement when its margin changes the available width", () => {
  const { engine, create, insert, root, style, verify } = fixture();
  try {
    const parent = insert(root, create({ width: 72, alignItems: "flex-start" }));
    insert(parent, create({ marginRight: 7 }, "short title"));
    verify("narrow parent");
    style(parent, { width: 78, alignItems: "flex-start" });
    verify("wider parent");
  } finally {
    engine.dispose();
  }
});

it("diffs in-place style edits and leaves Yoga idle for paint-only changes", () => {
  const { engine, create, insert, root, style, verify } = fixture();
  const authored = { width: 42, height: 21, color: "red" };
  try {
    const leaf = insert(root, create(authored));
    verify("initial style");
    authored.width = 59;
    style(leaf, authored);
    verify("same style object edited");
    const before = engine.calculations;
    authored.color = "blue";
    style(leaf, authored);
    expect(engine.calculate()).toEqual([]);
    expect(engine.calculations).toBe(before);
    expect(engine.visits).toBe(0);
  } finally {
    engine.dispose();
  }
});

it("reveals lower-priority insets when an edge value becomes unreadable", () => {
  const { engine, create, root, insert, style, verify } = fixture();
  try {
    const base = { position: "absolute", inset: 4, insetInline: 8 };
    const box = insert(root, create({ ...base, left: 24, top: 10 }));
    verify("explicit offsets");
    expect(box.node.rect).toEqual({ x: 24, y: 10, width: 608, height: 346 });
    const overrides = { left: "12px", top: "invalid", insetBlockStart: "auto" };
    style(box, { ...base, ...overrides });
    verify("fall through to axis and overall insets");
    expect(box.node.rect).toEqual({ x: 8, y: 4, width: 624, height: 352 });
    style(box, { ...overrides, ...base, insetInline: "10%", insetBlockStart: 12 });
    verify("shorthand changed behind an invalid edge");
    expect(box.node.rect).toEqual({ x: 64, y: 12, width: 512, height: 344 });
    style(box, { ...base, insetInlineStart: "bad", start: 12 });
    verify("logical start");
    expect(box.node.rect).toEqual({ x: 12, y: 4, width: 620, height: 352 });
    expect(warnings.count("C03_LAYOUT_VALUE")).toBe(1);
  } finally {
    engine.dispose();
  }
});

it.each([
  ["row", "columnGap", "x"],
  ["column", "rowGap", "y"],
] as const)("reveals the current gap under an invalid %s gutter", (flexDirection, key, axis) => {
  const { engine, create, insert, root, style, verify } = fixture();
  try {
    const box = insert(root, create({ flexDirection, gap: 3, [key]: 8 }));
    insert(box, create({ width: 10, height: 10 }));
    const second = insert(box, create({ width: 10, height: 10 }));
    verify("valid override");
    expect(second.node.rect?.[axis]).toBe(18);
    for (const gap of [3, 7, undefined]) {
      style(box, { flexDirection, gap, [key]: "12px" });
      verify("gap changed under an invalid override");
      expect(second.node.rect?.[axis]).toBe(10 + (gap ?? 0));
    }
    expect(warnings.count("C03_LAYOUT_VALUE")).toBe(1);
    style(box, { flexDirection, gap: 7, [key]: "2%" });
    verify("unsupported percentage still means zero");
    expect(second.node.rect?.[axis]).toBe(10);
    expect(warnings.count("C03_GAP")).toBe(1);
  } finally {
    engine.dispose();
  }
});

it("resolves edge aliases, gap overrides and flex basis resets on the same Yoga nodes", () => {
  const { engine, create, insert, root, style, verify } = fixture();
  try {
    const group = insert(
      root,
      create({ width: 160, height: 100, flexDirection: "row", flexWrap: "wrap", gap: 2 }),
    );
    const overlay = insert(
      group,
      create({ position: "absolute", inset: 1, insetInline: "5%", start: 8, insetBlockEnd: 12 }),
    );
    for (let i = 0; i < 4; i++) insert(group, create({ width: 70, height: 9, flexBasis: "auto" }));
    verify("initial aliases");
    style(overlay, { position: "absolute", insetInlineStart: 12, start: 9, inset: 8, bottom: 1 });
    verify("replace aliases");
    style(overlay, { position: "absolute", inset: 8, left: 12 });
    verify("remove logical aliases");
    style(group, {
      width: 150,
      height: 100,
      flexDirection: "row",
      flexWrap: "wrap",
      gap: "4%",
      columnGap: 7,
    });
    verify("replace gutters");
    style(group.children[1], { width: 74, height: 12, flexBasis: 90 });
    verify("explicit basis");
    style(group.children[1], { width: 74, height: 12, flexBasis: "auto" });
    verify("automatic basis");
  } finally {
    engine.dispose();
  }
});

it("keeps last visible rectangles under a hidden owner and applies edits when shown", () => {
  const { engine, create, insert, remove, root, style, verify } = fixture();
  try {
    const home = insert(root, create({ width: 200, height: 110 }));
    const title = insert(home, create({ width: "60%" }, "title"));
    insert(root, create({ width: 240, height: 125 }));
    verify("visible home");
    const previous = title.node.rect;
    style(home, { width: 200, height: 110, display: "none" });
    expect(engine.calculate()).toContain(home.node);
    expect(home.node.rect?.height).toBe(0);
    expect(title.node.rect).toBe(previous);
    const solves = engine.calculations;
    style(title, { width: "45%" });
    const added = insert(home, create({ width: 100, height: 20 }));
    remove(home, title);
    insert(home, title);
    expect(engine.calculate()).toEqual([]);
    expect(engine.calculations).toBe(solves);
    expect(added.node.rect).toBeUndefined();
    style(home, { width: 200, height: 110 });
    verify("shown after edits");
  } finally {
    engine.dispose();
  }
});

it("reflows percentage minimums when a sibling joins a wrapping line", () => {
  const { engine, create, insert, root, style, verify } = fixture();
  try {
    const row = insert(root, create({ flexDirection: "row", flexWrap: "wrap", gap: 6 }));
    const relative = insert(row, create({ minWidth: "25%" }));
    insert(
      relative,
      create({ width: "auto", maxWidth: 80, position: "absolute" }, "a longer wrapping title"),
    );
    const sibling = insert(row, create({ position: "absolute", width: 120, height: 44 }));
    insert(sibling, create({}, "a"));
    verify("absolute sibling");
    style(sibling, { width: 120, height: 20, marginLeft: 5, marginTop: 3 });
    verify("sibling in flow");
  } finally {
    engine.dispose();
  }
});

it("reads percentage offsets below an unchanged-size child when its owner's constraints move", () => {
  const { engine, create, insert, root, style, verify } = fixture();
  try {
    const row = insert(root, create({ flexDirection: "row", alignItems: "center" }));
    const spacer = insert(row, create({ width: 50, height: 200 }));
    const box = insert(row, create({ width: 100, flexDirection: "row", justifyContent: "center" }));
    const label = insert(box, create({ padding: "15%", left: "5%" }, "small title"));
    verify("taller row");
    const before = label.node.rect!;
    const beforeBox = box.node.rect!;
    style(spacer, { width: 50, height: 160 });
    verify("shorter row");
    expect(box.node.rect?.width).toBe(beforeBox.width);
    expect(box.node.rect?.height).toBe(beforeBox.height);
    expect(label.node.rect?.x).not.toBe(before.x);
  } finally {
    engine.dispose();
  }
});

it("matches fresh layout after concealed row changes, owner resizes and nested percentage edits", () => {
  const { engine, create, insert, style, root, verify } = fixture();
  try {
    const frame = insert(root, create({ width: 260, height: 140 }));
    const home = insert(frame, create({ width: "85%", height: 110, flexDirection: "row" }));
    const item = insert(home, create({ width: "25%", height: 30 }));
    insert(home, create({ flex: 1, height: 25 }));
    const sibling = insert(root, create({ width: 10, height: 20 }));
    verify("before first cover");
    for (let i = 1; i <= 32; i++) {
      const inner = {
        width: i % 2 ? "80%" : "65%",
        height: 110,
        paddingLeft: i % 9,
        flexDirection: "row" as const,
      };
      style(home, { ...inner, display: "none" });
      engine.calculate();
      style(item, { width: i % 2 ? "45%" : "10%", height: 20 + i });
      style(frame, { width: 200 + i, height: 140 });
      style(sibling, { width: 15, height: 30 + i });
      engine.calculate();
      style(home, inner);
      verify("rows changed while hidden " + i);
    }
  } finally {
    engine.dispose();
  }
});

it("preserves wrapping gaps and sibling order while detached hidden children move", () => {
  const { engine, create, insert, remove, root, style, verify } = fixture();
  try {
    const row = insert(
      root,
      create({ width: 120, flexDirection: "row-reverse", flexWrap: "wrap", gap: 7 }),
    );
    const size = { width: 46, height: 30 };
    const cells = Array.from({ length: 6 }, () => insert(row, create(size)));
    verify("all cells visible");
    for (let i = 0; i < cells.length; i++) {
      style(cells[i], { ...size, display: "none" });
      const next = cells[(i + 2) % cells.length];
      remove(row, next);
      insert(row, next, 1);
      verify("conceal and reorder " + i);
    }
    for (let i = cells.length - 1; i >= 0; i--) {
      style(cells[i], size);
      verify("restore sibling " + i);
    }
  } finally {
    engine.dispose();
  }
});

it("includes both ascent and descent in an auto-height baseline row", () => {
  const { engine, create, insert, root, verify } = fixture();
  try {
    const row = insert(root, create({ flexDirection: "row", alignItems: "baseline" }));
    const group = insert(row, create({ width: 50, height: 40 }));
    insert(group, create({ width: 25, height: 10 }));
    insert(row, create({ width: 30, height: 35 }));
    verify("baseline row");
  } finally {
    engine.dispose();
  }
});

it("keeps a single baseline label measured while an adjacent shelf changes", () => {
  const { engine, create, insert, remove, root, style, verify } = fixture();
  try {
    const row = insert(
      root,
      create({ flexDirection: "row", alignItems: "baseline", marginLeft: 8 }),
    );
    insert(row, create({}, "Library heading"));
    insert(row, create({ alignSelf: "center", width: 8, height: 8 }));
    const shelf = insert(root, create({ width: 120, height: 64 }));
    verify("layout with one baseline participant");
    const initialBaselineSolves = engine.baselineSolves;

    const measures = engine.measures;
    const solves = engine.calculations;
    style(shelf, { width: 130, height: 64 });
    verify("adjacent shelf changes");
    const warm = {
      solves: engine.calculations - solves,
      baselineSolves: engine.baselineSolves,
      measurements: engine.measures - measures,
    };

    const second = insert(row, create({ width: 30, height: 25 }));
    insert(second, create({}, "B"));
    verify("second baseline participant needs convergence");
    expect(engine.baselineSolves).toBeGreaterThan(0);
    remove(row, second);
    engine.destroy(second.node);
    verify("single baseline participant restored");
    expect(engine.baselineSolves).toBe(0);
    expect(initialBaselineSolves).toBe(0);
    expect(warm).toEqual({ solves: 1, baselineSolves: 0, measurements: 0 });
  } finally {
    engine.dispose();
  }
});

it("converges a baseline line only in the changed formatting scope", () => {
  const work = [];
  for (const size of [500, 5000]) {
    const { engine, create, insert, root, style } = fixture();
    try {
      const row = insert(root, create({ flexDirection: "row", alignItems: "baseline" }));
      const group = insert(row, create({ width: 50, height: 40 }));
      insert(group, create({ width: 25, height: 10 }));
      const sibling = insert(row, create({ width: 30, height: 35 }));
      const elsewhere = insert(root, create({ width: 50, height: 50 }));
      const change = insert(elsewhere, create({ width: 3, height: 3 }));
      for (let i = 0; i < size; i++) insert(elsewhere, create({ width: 1, height: 1 }));
      engine.calculate();
      expect(row.node.rect?.height).toBe(65);
      style(change, { width: 6, height: 3 });
      engine.calculate();
      expect(engine.baselineSolves).toBe(0);
      style(sibling, { width: 30, height: 45 });
      engine.calculate();
      expect(row.node.rect?.height).toBe(75);
      expect(engine.baselineSolves).toBeGreaterThan(0);
      expect(engine.baselineSolves).toBeLessThanOrEqual(8);
      work.push([engine.visits, engine.baselineSolves]);
    } finally {
      engine.dispose();
    }
  }
  expect(work[0]).toEqual(work[1]);
});

it("retains unrelated text measurements when a stretched fixed-height shelf adds a footer", () => {
  const { engine, create, insert, root, verify } = fixture();
  try {
    const heading = insert(root, create({ flexDirection: "row", alignItems: "baseline" }));
    insert(heading, create({ marginLeft: 3 }, "Kept catalog heading"));
    const shelf = insert(root, create({ height: 110, overflow: "hidden" }));
    const content = insert(shelf, create({ flexDirection: "row" }));
    for (let i = 0; i < 8; i++) insert(content, create({ width: 64, height: 96 }));
    verify("shelf before its footer");

    const measures = engine.measures;
    const solves = engine.calculations;
    const footer = insert(content, create({ flexShrink: 0, flexGrow: 1 }));
    insert(footer, create({ flex: 1 }));
    verify("footer added inside the shelf");
    expect(engine.calculations - solves).toBe(1);
    expect(engine.measures - measures).toBe(0);
  } finally {
    engine.dispose();
  }
});

it("remeasures a percentage minimum across an auto ancestor when a fixed row's available width changes", () => {
  const { engine, root, create, insert, style, verify } = fixture();
  try {
    const owner = insert(root, create({ width: 200, height: 100, padding: 5 }));
    const column = insert(owner, create({ flexDirection: "column-reverse", paddingTop: "6%" }));
    const row = insert(
      column,
      create({ width: 160, height: 80, flexDirection: "row", alignItems: "flex-end" }),
    );
    insert(row, create({ minWidth: "25%", flexShrink: 1 }, "small title"));
    verify("fixed owner");
    style(owner, { maxWidth: "60%", minHeight: 16, flex: 1 });
    verify("wider formatting context");
  } finally {
    engine.dispose();
  }
});

it("updates the baseline index across mutable styles, cover, reparenting and retirement", () => {
  const { engine, root, create, insert, remove, style, verify } = fixture();
  try {
    const home = insert(root, create({ width: 180, height: 90 }));
    const row = insert(home, create({ flexDirection: "row" }));
    const live = insert(root, create({ width: 180, height: 90 }));
    const aligned: LayoutStyle = { width: 36, height: 35, alignSelf: "baseline" };
    const title = insert(row, create(aligned));
    const card = insert(row, create({ width: 40, height: 40 }));
    insert(card, create({ width: 12, height: 10 }));
    verify("baseline self initially in home");
    expect(engine.baselineSolves).toBeGreaterThan(0);
    Object.assign(aligned, { alignSelf: "center" });
    style(title, aligned);
    verify("same style object releases last baseline");
    expect(engine.baselineSolves).toBe(0);
    style(home, { width: 180, height: 90, display: "none" });
    engine.calculate();
    style(title, { ...aligned, alignSelf: "baseline" });
    engine.calculate();
    expect(engine.baselineSolves).toBe(0);
    remove(home, row);
    insert(live, row);
    style(home, { width: 180, height: 90 });
    verify("moved subtree restores baseline in the new location");
    expect(engine.baselineSolves).toBeGreaterThan(0);
    remove(live, row);
    engine.destroy(row.node);
    verify("retired final line");
    expect(engine.baselineSolves).toBe(0);
  } finally {
    engine.dispose();
  }
});

it("keeps margin-free text aligned with a fresh screen as its ancestors resize", () => {
  const f = fixture();
  try {
    const container = f.insert(f.root, f.create({ width: 280, padding: 9 }));
    const row = f.insert(container, f.create({ flexDirection: "row", flexWrap: "wrap", gap: 6 }));
    f.insert(row, f.create({ width: "57%", flexShrink: 1 }, "A changing catalog heading"));
    f.insert(row, f.create({ maxWidth: "50%" }, "A longer subtitle wraps onto the next line"));
    const nested = f.insert(row, f.create({ flexGrow: 1, minWidth: 44 }));
    f.insert(nested, f.create({ width: "100%" }, "The final card under the same row"));
    for (const width of [280, 170, 480, 99, 210, 280]) {
      f.style(container, { width, padding: 9 });
      f.verify(`ancestor width ${width}`);
    }
  } finally {
    f.engine.dispose();
  }
});

it("lays out auto-margin text beside a resized aspect-ratio sibling in a wrapping row", () => {
  const f = fixture();
  try {
    const row = f.insert(
      f.root,
      f.create({ width: 135, flexDirection: "row", flexWrap: "wrap", gap: 6 }),
    );
    f.insert(row, f.create({ maxHeight: 30, marginLeft: "auto", width: "40%" }, "a"));
    const flexible = f.insert(
      row,
      f.create({ flex: 1, width: 40, height: 44, alignSelf: "center" }),
    );
    f.insert(
      flexible,
      f.create({
        minWidth: "25%",
        aspectRatio: 1.5,
        borderWidth: 2,
        width: 50,
        height: 44,
        flexShrink: 1,
      }),
    );
    f.verify("initial wrapping row");
    f.style(flexible, { flex: 1, width: 50, height: 20, alignSelf: "center", flexShrink: 0 });
    f.verify("replacement width and height");
    f.style(flexible, { flex: 1, width: 40, height: 44, alignSelf: "center" });
    f.verify("resized sibling restored");
  } finally {
    f.engine.dispose();
  }
});

it("keeps text at the fresh baseline when an aspect-ratio sibling shrinks or changes order", () => {
  const f = fixture();
  try {
    const row = f.insert(
      f.root,
      f.create({ width: 145, flexDirection: "row", alignItems: "baseline" }),
    );
    const box = f.insert(row, f.create({ aspectRatio: 1.5 }));
    f.insert(box, f.create({ width: 50, height: 44, flexShrink: 1 }, "a"));
    f.insert(row, f.create({}, "a"));
    f.verify("two baseline items");
    const inserted = f.insert(
      row,
      f.create({ width: 40, height: 44, alignSelf: "center" }, "a"),
      0,
    );
    f.verify("clamped aspect ratio after inserting the centered leaf");
    f.remove(row, inserted);
    f.insert(row, inserted);
    f.verify("centered leaf moves after the baseline items");

    const clipped = f.insert(
      row,
      f.create({ width: 50, height: 20, flexShrink: 0, overflow: "hidden" }),
      0,
    );
    f.verify("clipped baseline box without hidden content");
    const visibleBounds = row.children.map((item) => ({ ...item.node.rect }));
    const hidden = f.insert(clipped, f.create({ display: "none" }));
    const hiddenRow = f.insert(hidden, f.create({}));
    const text = f.insert(hiddenRow, f.create({}, "a"));
    f.insert(hiddenRow, f.create({ position: "absolute", width: 30 }));
    f.engine.calculate();
    expect(row.children.map((item) => item.node.rect)).toEqual(visibleBounds);
    f.remove(hiddenRow, text);
    f.insert(hiddenRow, text);
    f.engine.calculate();
    expect(row.children.map((item) => item.node.rect)).toEqual(visibleBounds);
  } finally {
    f.engine.dispose();
  }
});

it("keeps a stretched text box when height is unchanged and refreshes Yoga at the next constraint change", () => {
  const { engine, create, root, insert, style, verify } = fixture();
  const group = insert(root, create({ width: 120 }));
  const text = insert(group, create({}, "short"));
  try {
    verify("initial stretch");
    const solves = engine.calculations;
    text.text = "longer title";
    engine.markTextDirty(text.node, true);
    verify("same height with new text");
    expect(engine.calculations).toBe(solves);
    expect(text.node.rect).toMatchObject({ width: 120, height: 16 });

    style(group, { width: 120, alignItems: "flex-start" });
    verify("owner changes the width mode");
    expect(text.node.rect).toMatchObject({ width: 84, height: 16 });

    style(group, { width: 120 });
    verify("restored stretch");
    const withMixedMeasurements = engine.calculations;
    text.text = "another title";
    engine.markTextDirty(text.node, true);
    verify("refresh the at-most cache before keeping exact measurements");
    expect(engine.calculations).toBe(withMixedMeasurements + 1);

    const beforeWrap = engine.calculations;
    text.text = "title with more than seventeen letters";
    engine.markTextDirty(text.node, true);
    verify("new height needs Yoga");
    expect(engine.calculations).toBeGreaterThan(beforeWrap);
    expect(text.node.rect!.height).toBeGreaterThan(16);
  } finally {
    engine.dispose();
  }
});

it("rechecks a fixed label's ancestors after unrelated layout work starts", () => {
  const { engine, create, insert, style, verify, root } = fixture();
  const other = insert(root, create({ height: 60 }));
  const card = insert(root, create({ width: 148, height: 100 }));
  const pad = insert(card, create({ padding: 14 }));
  const title = insert(pad, create({}, "short"));
  try {
    verify("initial placement");
    const dirty = vi.spyOn(title.node.yoga, "markDirty");
    style(other, { height: 75 });
    title.text = "longer title";
    engine.markTextDirty(title.node, true);
    verify("sibling moves the card");
    expect(dirty).not.toHaveBeenCalled();
    expect(title.node.rect).toMatchObject({ width: 120, height: 16 });

    style(other, { height: 80 });
    title.text = "a title that now needs a second line";
    engine.markTextDirty(title.node, true);
    verify("different height");
    expect(dirty).toHaveBeenCalledOnce();
    dirty.mockClear();

    style(other, { height: 90 });
    title.text = "another title";
    engine.markTextDirty(title.node, true);
    style(pad, { padding: 40 });
    verify("a later change to an intermediate constraint");
    expect(dirty).toHaveBeenCalledOnce();
    expect(title.node.rect?.width).toBe(68);
  } finally {
    engine.dispose();
  }
});

it("keeps an exact-width sibling cached when the first edited label wraps", () => {
  const { engine, create, root, insert, style, verify } = fixture();
  const column = insert(root, create({ width: 120 }));
  const wrapping = insert(column, create({}, "short"));
  const stable = insert(column, create({}, "another"));
  try {
    verify("initial exact boxes");
    const measureWrapping = vi.spyOn(wrapping.node, "measure");
    const invalidateStable = vi.spyOn(stable.node.yoga, "markDirty");
    const solves = engine.calculations;

    wrapping.text = "this title now crosses the exact width";
    stable.text = "same line";
    engine.markTextDirty(wrapping.node, true);
    engine.markTextDirty(stable.node, true);
    verify("wrap moves the exact sibling without changing its size");
    expect(engine.calculations).toBe(solves + 1);
    expect(measureWrapping).toHaveBeenCalledExactlyOnceWith(120);
    expect(stable.node.rect).toMatchObject({ width: 120, height: 16 });
    expect(invalidateStable).not.toHaveBeenCalled();

    style(column, { width: 56 });
    stable.text = "different line";
    engine.markTextDirty(stable.node, true);
    verify("a layout constraint change invalidates the cached sibling");
    expect(invalidateStable).toHaveBeenCalled();
  } finally {
    engine.dispose();
  }
});

it("keeps in-flow text cached when a retained absolute overlay moves or changes children", () => {
  const f = fixture();
  const frame = f.insert(f.root, f.create({ width: "75%", height: "80%" }));
  const stable = f.insert(frame, f.create({ minWidth: "40%", marginLeft: 6 }, "stable"));
  const overlayStyle: LayoutStyle = { position: "absolute", left: 8, top: 12, width: "50%" };
  const overlay = f.insert(frame, f.create(overlayStyle));
  const initial = f.insert(overlay, f.create({}, "one line"));
  try {
    f.verify("initial frame");
    const stableRect = stable.node.rect;
    const stableMeasure = vi.spyOn(stable.node, "measure");
    const stableInvalidation = vi.spyOn(stable.node.yoga, "markDirty");
    f.style(overlay, { ...overlayStyle, left: 16 });
    f.verify("updated absolute offset");
    expect(stable.node.rect).toBe(stableRect);
    expect(stableMeasure).not.toHaveBeenCalled();
    expect(stableInvalidation).not.toHaveBeenCalled();

    f.remove(overlay, initial);
    f.insert(overlay, f.create({}, "a much wider replacement label wraps in the overlay"));
    f.verify("replacement inside the absolute box");
    expect(stable.node.rect).toBe(stableRect);
    expect(stableMeasure).not.toHaveBeenCalled();
    expect(stableInvalidation).not.toHaveBeenCalled();

    f.style(frame, { width: "65%", height: "80%" });
    f.verify("the containing block changes constraints");
    expect(stable.node.rect).not.toEqual(stableRect);
    expect(stableMeasure).toHaveBeenCalled();
    f.style(overlay, { ...overlayStyle, position: "relative" });
    f.verify("the overlay joins normal flow");
  } finally {
    f.engine.destroy(initial.node);
    f.engine.dispose();
  }
});

it("respects the text height available in an explicitly collapsed flex section", () => {
  const { engine, create, insert, root } = fixture();
  try {
    const column = insert(
      root,
      create({ maxWidth: 512, alignSelf: "center", alignItems: "center", gap: 12 }),
    );
    const hero = insert(
      column,
      create({ height: 0, alignItems: "center", justifyContent: "center", gap: 4 }),
    );
    insert(hero, create({ width: 50, height: 50 }));
    const caption = insert(hero, create({ alignItems: "center", marginTop: 8 }));
    const title = insert(caption, create({}, "A headline"));
    insert(column, create({}, "Get started"));
    insert(column, create({ width: 250, height: 90 }));
    engine.calculate();
    const fresh = calculateFlexLayout(root, viewport, (input, width) =>
      measure(input.text!, width),
    );
    expect(hero.node.rect?.height).toBe(0);
    expect([title.node.rect?.height, fresh.get(title)?.height]).toEqual([0, 0]);
  } finally {
    engine.dispose();
  }
});

describe("replacing an absolutely positioned leaf", () => {
  const cover = { position: "absolute", left: 4, top: 6, width: 200, height: 100 } as const;
  function hero() {
    const f = fixture();
    const column = f.insert(f.root, f.create({ width: 300, paddingLeft: 3, borderTopWidth: 2 }));
    const first = f.insert(column, f.create(cover));
    const caption = f.insert(column, f.create({ marginTop: 5 }, "A headline"));
    f.verify("first layout");
    return { ...f, column, first, caption };
  }

  it("places an identical replacement without a calculation, as the oracle would", () => {
    const f = hero();
    try {
      f.remove(f.column, f.first);
      f.engine.destroy(f.first.node);
      const next = f.insert(f.column, f.create(cover), 0);
      const calculations = f.engine.calculations;
      const rect = f.first.node.rect;
      f.verify("replacement");
      expect(f.engine.calculations).toBe(calculations);
      expect(next.node.rect).toEqual(rect);
      // A later change in the same parent still sees the right box for it.
      f.style(f.caption, { marginTop: 9 });
      f.verify("later edit");
      expect(f.engine.calculations).toBe(calculations + 1);
      expect(next.node.rect).toEqual(rect);
    } finally {
      f.engine.dispose();
    }
  });

  it("keeps replacing it on every turn", () => {
    const f = hero();
    try {
      let current = f.first;
      const calculations = f.engine.calculations;
      for (let turn = 0; turn < 4; turn++) {
        f.remove(f.column, current);
        f.engine.destroy(current.node);
        current = f.insert(f.column, f.create(cover), 0);
        f.verify("turn " + turn);
        expect(current.node.rect).toEqual({ x: 4, y: 8, width: 200, height: 100 });
      }
      expect(f.engine.calculations).toBe(calculations);
    } finally {
      f.engine.dispose();
    }
  });

  it("does not invalidate the layout of a parent retired in the same commit", () => {
    const f = fixture();
    const retired = f.insert(f.root, f.create({ width: "50%", height: 120 }));
    const leaf = f.insert(retired, f.create(cover));
    f.insert(f.root, f.create({ width: "50%", height: 80 }));
    try {
      f.verify("initial layout");
      f.remove(retired, leaf);
      f.engine.destroy(leaf.node);
      // Record any deferred invalidation without invoking the retired Yoga node.
      const invalidate = vi.spyOn(retired.node.yoga, "setDisplay").mockImplementation(() => {});
      f.remove(f.root, retired);
      f.engine.destroy(retired.node);
      f.verify("leaf and parent removed in one commit");
      expect(invalidate).not.toHaveBeenCalled();
    } finally {
      f.engine.dispose();
    }
  });

  it("calculates when the replacement has another style or place", () => {
    const f = hero();
    try {
      f.remove(f.column, f.first);
      f.engine.destroy(f.first.node);
      const next = f.insert(f.column, f.create({ ...cover, left: 12 }), 0);
      const calculations = f.engine.calculations;
      f.verify("moved replacement");
      expect(f.engine.calculations).toBe(calculations + 1);
      expect(next.node.rect?.x).toBe(12);
    } finally {
      f.engine.dispose();
    }
  });

  it("calculates when nothing replaces it, or when it is not a plain leaf", () => {
    const f = hero();
    try {
      f.remove(f.column, f.first);
      f.engine.destroy(f.first.node);
      let calculations = f.engine.calculations;
      f.verify("removed alone");
      expect(f.engine.calculations).toBe(calculations + 1);

      // The commit adds the children after it places the replacement.
      const overlay = f.insert(f.column, f.create(cover), 0);
      f.verify("overlay");
      f.remove(f.column, overlay);
      f.engine.destroy(overlay.node);
      const nested = f.insert(f.column, f.create(cover), 0);
      f.insert(nested, f.create({ width: 40, height: 20, marginLeft: 6 }));
      calculations = f.engine.calculations;
      f.verify("replacement with a child");
      expect(f.engine.calculations).toBe(calculations + 1);
      expect(nested.children[0].node.rect).toEqual({ x: 6, y: 0, width: 40, height: 20 });
    } finally {
      f.engine.dispose();
    }
  });

  it("reads the replacement from the calculation when its parent also changes", () => {
    const f = hero();
    try {
      f.remove(f.column, f.first);
      f.engine.destroy(f.first.node);
      const next = f.insert(f.column, f.create(cover), 0);
      f.style(f.column, { width: 300, paddingLeft: 11, borderTopWidth: 4 });
      f.verify("parent restyled");
      expect(next.node.rect).toEqual({ x: 4, y: 10, width: 200, height: 100 });
    } finally {
      f.engine.dispose();
    }
  });

  it("does not treat a flowing leaf as a replacement", () => {
    const f = hero();
    try {
      const flowing = { width: 50, height: 20 };
      const old = f.insert(f.column, f.create(flowing), 1);
      f.verify("flowing leaf");
      f.remove(f.column, old);
      f.engine.destroy(old.node);
      f.insert(f.column, f.create(flowing), 1);
      const calculations = f.engine.calculations;
      f.verify("flowing replacement");
      expect(f.engine.calculations).toBe(calculations + 1);
    } finally {
      f.engine.dispose();
    }
  });
});

it("keeps the matched prefix and pending retirements attached during a partial reorder", () => {
  const { engine, create, root, insert, remove, verify } = fixture();
  try {
    const prefix = insert(root, create({ height: 10 }));
    const retiring = insert(root, create({ height: 15 }));
    const a = insert(root, create({ height: 18 }));
    const b = insert(root, create({ height: 24 }));
    verify("mount");

    engine.reorder(root.node, 1, [b.node, a.node]);
    root.children = [prefix, b, a, retiring];
    expect(root.node.children[3]).toBe(retiring.node);
    verify("pending retirement");
    remove(root, retiring);
    engine.destroy(retiring.node);
    verify("retired");
  } finally {
    engine.dispose();
  }
});

it("matches a fresh layout after moving measured and percentage-sized siblings around a new child", () => {
  const { engine, create, root, insert, style, verify } = fixture();
  try {
    style(root, { flexDirection: "row", alignItems: "baseline" });
    const prefix = insert(root, create({ width: 10, height: 10 }));
    const label = insert(root, create({ width: "10%" }, "wrap this title"));
    const a = insert(root, create({ width: 20, height: 24 }));
    const b = insert(root, create({ width: "15%", height: 12 }));
    const c = insert(root, create({ width: 24, height: 10 }));
    const d = insert(root, create({ width: 50, height: 20 }));
    verify("mount");

    const added = create({ width: 5, height: 10 });
    const suffix = [b, added, c, d, label, a];
    root.children = [prefix, ...suffix];
    engine.reorder(
      root.node,
      1,
      suffix.map((child) => child.node),
    );
    verify("reorder");
    style(root, { flexDirection: "row", alignItems: "baseline", paddingLeft: 80 });
    verify("resize");
  } finally {
    engine.dispose();
  }
});

it("matches a fresh solve when a fixed box gains children and changes constraints before layout", () => {
  const { engine, create, insert, root, style, verify } = fixture();
  try {
    const box = insert(root, create({ width: 240, height: 90 }));
    const first = insert(box, create({ width: "50%" }, "first"));
    verify("initial size");
    const second = create({ width: "75%" }, "second");
    style(second, { width: "25%" });
    insert(box, second);
    style(first, { width: "30%" });
    style(box, { height: 90, width: "50%" });
    insert(box, create({ height: 12, width: "15%" }));
    verify("relative width after several changes");
    style(box, { width: 200, height: 90 });
    style(first, { width: "62%" });
    style(second, { width: "89%" });
    verify("fixed width restored");
  } finally {
    engine.dispose();
  }
});
