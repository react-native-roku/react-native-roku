import assert from "node:assert/strict";
import { test } from "node:test";
import { insetStyle, readEdges, readMode } from "./edges.ts";

const ALL = { top: "additive", right: "additive", bottom: "additive", left: "additive" };
const NONE = { top: "off", right: "off", bottom: "off", left: "off" };
const INSETS = { top: 20, right: 30, bottom: 40, left: 50 };
const ZERO = { top: 0, right: 0, bottom: 0, left: 0 };
const quiet = () => {};
const collect = () => {
  const reports = [];
  return { reports, report: (key, message) => reports.push([key, message]) };
};

test("missing edges means all four additive, as in the library", () => {
  assert.deepEqual(readEdges(undefined, quiet), ALL);
  assert.deepEqual(readEdges(null, quiet), ALL);
});

test("an array lists the additive edges; a record gives each mode, missing ones are off", () => {
  assert.deepEqual(readEdges(["top", "left"], quiet), {
    ...NONE,
    top: "additive",
    left: "additive",
  });
  assert.deepEqual(readEdges([], quiet), NONE);
  assert.deepEqual(readEdges({ top: "maximum", left: "additive" }, quiet), {
    ...NONE,
    top: "maximum",
    left: "additive",
  });
});

test("a mode that is not off, additive or maximum is off, with one report", () => {
  const { reports, report } = collect();
  assert.deepEqual(
    readEdges({ top: "sideways", right: 3, bottom: "off", left: "off" }, report),
    NONE,
  );
  assert.equal(reports.length, 2);
  assert.deepEqual(readEdges("top", report), NONE);
  assert.equal(reports.length, 3);
});

test("mode is padding unless it is margin; anything else is padding with a report", () => {
  const { reports, report } = collect();
  assert.equal(readMode(undefined, report), "padding");
  assert.equal(readMode("padding", report), "padding");
  assert.equal(readMode("margin", report), "margin");
  assert.equal(reports.length, 0);
  assert.equal(readMode("border", report), "padding");
  assert.equal(reports.length, 1);
});

test("additive adds the inset to the authored padding of the edge", () => {
  assert.deepEqual(insetStyle({ paddingTop: 10, paddingLeft: 5 }, "padding", ALL, INSETS, quiet), {
    paddingTop: 30,
    paddingRight: 30,
    paddingBottom: 40,
    paddingLeft: 55,
  });
});

test("the authored value is read per edge, then per axis, then the shorthand, then 0", () => {
  const changes = insetStyle(
    { padding: 1, paddingVertical: 2, paddingTop: 3, paddingHorizontal: 4 },
    "padding",
    ALL,
    INSETS,
    quiet,
  );
  assert.deepEqual(changes, {
    paddingTop: 3 + 20, // the edge wins
    paddingBottom: 2 + 40, // then the axis
    paddingLeft: 4 + 50,
    paddingRight: 4 + 30,
  });
  assert.deepEqual(
    insetStyle({ padding: 7 }, "padding", { ...NONE, top: "additive" }, INSETS, quiet),
    {
      paddingTop: 27,
    },
  );
  assert.deepEqual(insetStyle({}, "padding", { ...NONE, top: "additive" }, INSETS, quiet), {
    paddingTop: 20,
  });
});

test("maximum is the larger of the authored value and the inset", () => {
  const edges = { top: "maximum", right: "maximum", bottom: "off", left: "off" };
  assert.deepEqual(
    insetStyle({ paddingTop: 100, paddingRight: 1 }, "padding", edges, INSETS, quiet),
    {
      paddingRight: 30,
    },
  );
});

test("off edges are left alone", () => {
  assert.equal(insetStyle({ paddingTop: 5 }, "padding", NONE, INSETS, quiet), null);
});

test("mode margin writes margins, from the authored margins", () => {
  assert.deepEqual(
    insetStyle(
      { margin: 5, padding: 99 },
      "margin",
      { ...NONE, top: "additive", left: "maximum" },
      INSETS,
      quiet,
    ),
    {
      marginTop: 25,
      marginLeft: 50,
    },
  );
});

test("with no insets nothing changes, except a negative margin that maximum lifts to 0", () => {
  assert.equal(insetStyle({ padding: 10 }, "padding", ALL, ZERO, quiet), null);
  assert.equal(insetStyle({ margin: 10 }, "margin", ALL, ZERO, quiet), null);
  assert.equal(insetStyle(undefined, "padding", ALL, ZERO, quiet), null);
  assert.deepEqual(
    insetStyle({ marginTop: -5 }, "margin", { ...NONE, top: "maximum" }, ZERO, quiet),
    {
      marginTop: 0,
    },
  );
});

test("a value an inset cannot be added to is left as authored, with one report", () => {
  const { reports, report } = collect();
  const changes = insetStyle({ paddingTop: "10%", paddingLeft: 5 }, "padding", ALL, INSETS, report);
  assert.equal("paddingTop" in changes, false);
  assert.equal(changes.paddingLeft, 55);
  assert.equal(reports.length, 1);
  assert.match(reports[0][1], /paddingTop/);
});

test("an edge authored with start or end keeps its value, with a report", () => {
  const { reports, report } = collect();
  const changes = insetStyle({ paddingStart: 3, paddingEnd: 4 }, "padding", ALL, INSETS, report);
  assert.deepEqual(changes, { paddingTop: 20, paddingBottom: 40 });
  assert.equal(reports.length, 2);
});

test("with zero insets a relative value or start/end is not worth a report", () => {
  const { reports, report } = collect();
  assert.equal(
    insetStyle({ paddingTop: "10%", paddingStart: 3 }, "padding", ALL, ZERO, report),
    null,
  );
  assert.equal(reports.length, 0);
});

test("an inset that is not a finite number >= 0 is ignored", () => {
  assert.equal(
    insetStyle({}, "padding", ALL, { top: NaN, right: -1, bottom: "3", left: undefined }, quiet),
    null,
  );
});
