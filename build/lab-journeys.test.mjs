import test from "node:test";
import assert from "node:assert/strict";
import {
  matchesExpectation,
  planJourneys,
  runJourney,
  runJourneys,
  summarizeSteps,
  validateJourneys,
} from "../scripts/lab/journeys.mjs";
import { parseFocusedControl } from "../scripts/lab/ecp.mjs";

const document = (journeys) => ({ schema: "react-native-roku-journeys/v1", journeys });

/**
 * A simulated device on a virtual clock. `moves` maps "focus/Key" to [target, delayMs];
 * a focus query takes `queryMs`, as an ECP round trip does.
 */
function simulatedDevice({ start, moves, queryMs = 6 }) {
  let time = 0,
    focus = start;
  const pending = [];
  const settle = () => {
    for (const change of pending.filter((entry) => entry.at <= time).sort((a, b) => a.at - b.at)) {
      focus = change.to;
      pending.splice(pending.indexOf(change), 1);
    }
  };
  const device = {
    pressed: [],
    queries: 0,
    now: () => time,
    async sleep(ms) {
      time += ms;
    },
    async focus() {
      device.queries++;
      time += queryMs / 2;
      settle();
      const seen = focus;
      time += queryMs / 2;
      return seen;
    },
    async key(name) {
      time += 3;
      settle();
      device.pressed.push({ key: name, focus, at: time });
      const move = moves[`${focus}/${name}`];
      if (move) pending.push({ at: time + move[1], to: move[0] });
    },
    mark: (event) => (device.marks ??= []).push(event),
  };
  return device;
}

test("an expectation is a name, a list of names or a pattern", () => {
  assert.equal(matchesExpectation("card:0:0", "card:0:0"), true);
  assert.equal(matchesExpectation("card:0:0", "card:0:1"), false);
  assert.equal(matchesExpectation(["a", "b"], "b"), true);
  assert.equal(matchesExpectation({ pattern: "^nav:" }, "nav:home"), true);
  assert.equal(matchesExpectation({ pattern: "^nav:" }, "xnav:home"), false);
  assert.equal(matchesExpectation("a", null), false);
});

test("the focused control is the deepest named node with focus, decoded", () => {
  const xml = `<app-ui><Scene focused="true" focusable="true"><Group name="reactRoot" focused="true">
    <RenderableNode name="_roku-r_1_" focused="true"><Rectangle name="decoration" color="#fff"/>
    <RenderableNode name="card%3A1%3A2" focused="true" focusable="true"/>
    <RenderableNode name="card%3A0%3A0" focused="false"/></RenderableNode></Group></Scene></app-ui>`;
  assert.equal(parseFocusedControl(xml), "card:1:2");
  assert.equal(parseFocusedControl("<app-ui/>"), null);
  assert.equal(parseFocusedControl('<A name="a&amp;b" focused="true"/>'), "a&b");
});

test("validation refuses Home, a Select with no named control and a repeat that does not return", () => {
  const ok = { start: "a", steps: [{ key: "Right", expect: "b" }] };
  assert.doesNotThrow(() => validateJourneys(document({ ok })));
  assert.throws(() => validateJourneys({ journeys: { ok } }), /schema/);
  assert.throws(
    () =>
      validateJourneys(document({ bad: { start: "a", steps: [{ key: "Home", expect: "a" }] } })),
    /never Home/,
  );
  assert.throws(
    () =>
      validateJourneys(
        document({
          bad: { start: { pattern: "^nav:" }, steps: [{ key: "Select", expect: "x" }] },
        }),
      ),
    /Select needs the focused control named exactly/,
  );
  // A step's own "from" names the control before a key that follows a pattern.
  assert.doesNotThrow(() =>
    validateJourneys(
      document({
        fine: {
          start: "a",
          steps: [
            { key: "Left", expect: { pattern: "^nav:" } },
            { key: "Select", from: ["nav:home", "nav:search"], expect: "x" },
          ],
        },
      }),
    ),
  );
  assert.throws(
    () =>
      validateJourneys(
        document({ loop: { start: "a", repeat: 2, steps: [{ key: "Right", expect: "b" }] } }),
      ),
    /repeats but ends on b, not its start a/,
  );
  assert.throws(
    () =>
      validateJourneys(
        document({ bad: { start: "a", requires: ["nope"], steps: [{ key: "Up", expect: "a" }] } }),
      ),
    /requires "nope"/,
  );
  assert.throws(
    () => validateJourneys(document({ bad: { start: "a", steps: [{ key: "Up", expect: 7 }] } })),
    /expect a control name/,
  );
  assert.throws(() => planJourneys(document({ ok }), ["missing"]), /No journey named "missing"/);
});

test("a journey measures from the key to the first poll that shows the expected focus", async () => {
  const device = simulatedDevice({
    start: "card:0:0",
    moves: { "card:0:0/Right": ["card:0:1", 100], "card:0:1/Left": ["card:0:0", 40] },
  });
  const journey = {
    start: "card:0:0",
    repeat: 3,
    steps: [
      { key: "Right", expect: "card:0:1", label: "right" },
      { key: "Left", expect: "card:0:0", label: "left" },
    ],
  };
  const result = await runJourney("walk", journey, device, { pollMs: 20 });
  assert.equal(result.status, "passed");
  assert.equal(result.steps.length, 6);
  const right = result.steps.find((step) => step.label === "right");
  // Polling every 20 ms (plus the 6 ms query): 100 ms is seen by the poll after it.
  assert.ok(right.ms >= 100 && right.ms <= 100 + 20 + 6, `right took ${right.ms}`);
  assert.ok(
    right.lowMs <= right.ms && right.lowMs >= right.ms - 40,
    "lower bound brackets the change",
  );
  assert.ok(right.polls > 2);
  assert.equal(result.summary.right.n, 3);
  assert.equal(result.summary.left.n, 3);
  assert.ok(result.summary.left.median < result.summary.right.median);
  assert.deepEqual(
    device.marks.map((mark) => [mark.key, mark.iteration]),
    [
      ["Right", 1],
      ["Left", 1],
      ["Right", 2],
      ["Left", 2],
      ["Right", 3],
      ["Left", 3],
    ],
  );
});

test("a key is never sent when focus is not where the journey expects it", async () => {
  const device = simulatedDevice({ start: "somewhere:else", moves: {} });
  const result = await runJourney(
    "lost",
    { start: "card:0:0", steps: [{ key: "Select", expect: "detail:play" }] },
    device,
  );
  assert.equal(result.status, "failed");
  assert.match(result.failure, /starts with card:0:0 focused but the screen shows somewhere:else/);
  assert.deepEqual(device.pressed, []);

  // Focus moves unexpectedly between steps: the next key is held back.
  const drift = simulatedDevice({ start: "a", moves: { "a/Right": ["surprise", 10] } });
  const second = await runJourney(
    "drift",
    {
      start: "a",
      steps: [
        { key: "Right", expect: ["surprise"], label: "first" },
        { key: "Select", from: "b", expect: "c", label: "second" },
      ],
    },
    drift,
  );
  assert.equal(second.status, "failed");
  assert.match(second.failure, /not pressing Select: focus should be b but is surprise/);
  assert.deepEqual(
    drift.pressed.map((press) => press.key),
    ["Right"],
  );
});

test("a step that never reaches its focus fails with what was found and stops the journey", async () => {
  const device = simulatedDevice({ start: "a", moves: { "a/Right": ["wrong", 20] } });
  const result = await runJourney(
    "stuck",
    {
      start: "a",
      steps: [
        { key: "Right", expect: "b", label: "move", timeoutMs: 300 },
        { key: "Right", expect: "c", label: "never-reached" },
      ],
    },
    device,
    { pollMs: 25 },
  );
  assert.equal(result.status, "failed");
  assert.match(result.failure, /Right did not reach b within 300 ms \(focus is wrong\)/);
  assert.equal(result.steps.at(-1).firstChange.focus, "wrong");
  assert.equal(device.pressed.length, 1, "nothing is pressed after a failure");
});

test("a wait step holds focus and fails when focus drifts", async () => {
  const device = simulatedDevice({ start: "a", moves: { "a/Down": ["b", 10] } });
  device.drift = true;
  const hold = {
    start: "a",
    steps: [
      { key: "Down", expect: "b" },
      { wait: 500, expect: "b" },
    ],
  };
  assert.equal((await runJourney("hold", hold, device)).status, "passed");

  const slipping = simulatedDevice({
    start: "a",
    moves: { "a/Down": ["b", 10], "b/Up": ["a", 10] },
  });
  const original = slipping.sleep;
  // Something outside the journey moves focus during the wait.
  slipping.sleep = async (ms) => {
    await original(ms);
    if (ms === 500) await slipping.key("Up");
    await original(30);
  };
  const result = await runJourney("slip", hold, slipping);
  assert.equal(result.status, "failed");
  assert.match(result.failure, /after 500 ms focus should be b but is a/);
});

test("required journeys run first, only when the start is not on screen", async () => {
  const doc = document({
    enter: { start: "profile", steps: [{ key: "Select", expect: "home" }] },
    work: { start: "home", requires: ["enter"], steps: [{ key: "Right", expect: "home2" }] },
    more: { start: "home2", requires: ["enter"], steps: [{ key: "Left", expect: "home" }] },
  });
  validateJourneys(doc);
  const moves = {
    "profile/Select": ["home", 10],
    "home/Right": ["home2", 10],
    "home2/Left": ["home", 10],
  };
  const device = simulatedDevice({ start: "profile", moves });
  const results = await runJourneys(doc, ["work", "more"], device, { pollMs: 5 });
  assert.deepEqual(
    results.map((result) => [result.name, result.status, Boolean(result.setup)]),
    [
      ["enter", "passed", true],
      ["work", "passed", false],
      ["more", "passed", false],
    ],
  );
  // The setup ran once: the second journey started where the first left off.
  assert.equal(device.pressed.filter((press) => press.key === "Select").length, 1);

  // Unreachable start: reported as a failure, with no key pressed.
  const stranded = simulatedDevice({ start: "nowhere", moves });
  const failed = await runJourneys(doc, ["work"], stranded, { pollMs: 5 });
  assert.equal(failed.at(-1).status, "failed");
  assert.match(failed.at(-1).failure, /start home is not on screen/);
  assert.deepEqual(stranded.pressed, []);
});

test("step summaries give count, min, median, p95 and max per label", () => {
  const steps = [10, 20, 30, 40, 100].map((ms) => ({ label: "move", status: "passed", ms }));
  steps.push({ label: "move", status: "failed", ms: 9999 }, { label: "wait-1", status: "passed" });
  assert.deepEqual(summarizeSteps(steps), {
    move: { n: 5, min: 10, median: 30, p95: 100, max: 100 },
  });
});

test("lab selectors require the current channel, launch and focus source", async () => {
  const { createFocusReader } = await import("../scripts/lab/ecp.mjs");
  let xml = '<app-ui><plugin id="dev"/><Node name=":r3:" focused="true"/></app-ui>';
  const client = { query: async () => xml };
  let stamp = 50,
    source = "native",
    id = ":r3:",
    selector = "Home";
  const read = (mode) =>
    createFocusReader(client, {
      mode,
      launched: () => 50,
      observation: () => [
        {
          t: stamp,
          text: "RNR_LAB_FOCUS " + JSON.stringify({ mode: source, focus: { id, selector } }),
        },
      ],
    })();
  assert.equal(await read("native"), "Home");
  stamp = 49;
  assert.equal(await read("native"), null);
  stamp = 51;
  id = "other";
  assert.equal(await read("native"), null);
  source = "selected-button";
  assert.equal(await read("selected-button"), "Home");
  assert.equal(await read("native"), null);
  xml = '<app-ui><plugin id="dev"/><Node name="roku-error-reload" focused="true"/></app-ui>';
  assert.equal(await read("selected-button"), null);
  xml = '<app-ui><plugin id="home"/></app-ui>';
  assert.equal(await read("selected-button"), null);
});

test("a spatial journey must actually change controls and return to the same start", async () => {
  const d = document({
    browse: {
      start: { pattern: "^card" },
      steps: [
        { key: "Right", expect: { relative: "changed" } },
        { key: "Left", expect: { relative: "start" } },
      ],
    },
  });
  validateJourneys(d);
  const run = async (right, left) => {
    const device = simulatedDevice({
      start: "card0",
      moves: { "card0/Right": [right, 10], "card1/Left": [left, 10] },
    });
    return (await runJourneys(d, ["browse"], device, { defaultTimeoutMs: 40 }))[0];
  };
  assert.equal((await run("card1", "card0")).status, "passed");
  assert.equal((await run("card0", "card0")).status, "failed");
  assert.equal((await run("card1", "card2")).status, "failed");
  assert.equal((await run("roku-error-reload", "card0")).status, "failed");
  const unsafe = structuredClone(d);
  unsafe.journeys.browse.steps[1].key = "Select";
  assert.throws(() => validateJourneys(unsafe), /Select needs/);
});

test("a cold device waits only for its first physical focus and rejects a different control immediately", async () => {
  const plan = document({
    enter: { start: "Poster", steps: [{ key: "Down", expect: "Portrait" }] },
  });
  for (const first of ["Poster", "Retry", null]) {
    let ms = 0,
      acted = false;
    const [row] = await runJourneys(
      plan,
      ["enter"],
      {
        now: () => ms,
        sleep: async (delay) => {
          ms += delay;
        },
        focus: async () => (acted ? "Portrait" : ms < 200 ? null : first),
        key: async () => {
          assert.equal(first, "Poster");
          acted = true;
        },
      },
      { initialFocusTimeoutMs: 2000 },
    );
    assert.equal(row.status, first === "Poster" ? "passed" : "failed");
    assert.equal(acted, first === "Poster");
    assert.equal(ms, first === null ? 2000 : 200);
  }
});

test("a screenshot checkpoint captures only settled focus and rechecks it before the next key", async () => {
  const journey = {
    start: "home",
    steps: [{ wait: 10000, expect: "home", screenshot: "tight-labels" }],
  };
  assert.doesNotThrow(() => validateJourneys(document({ shapes: journey })));
  assert.throws(
    () =>
      validateJourneys(
        document({
          shapes: { ...journey, steps: [{ ...journey.steps[0], screenshot: "../labels" }] },
        }),
      ),
    /screenshot needs a lowercase name/,
  );
  const device = simulatedDevice({ start: "home", moves: {} });
  device.screenshot = async (name) => {
    assert.equal(name, "shapes-1-1-tight-labels");
    assert.ok(device.now() >= 10000);
    return name + ".jpg";
  };
  const captured = await runJourney("shapes", journey, device);
  assert.equal(captured.status, "passed");
  assert.equal(captured.steps[0].screenshot, "shapes-1-1-tight-labels.jpg");
  assert.equal(device.queries, 3);
  device.screenshot = async (name) => name + ".jpg";
  const escaped = await runJourney("../shapes", journey, device);
  assert.equal(escaped.steps[0].screenshot, "..%2Fshapes-1-1-tight-labels.jpg");
  const wrong = simulatedDevice({ start: "home", moves: {} });
  wrong.screenshot = async () => {
    wrong.focus = async () => "wrong";
    return "wrong.jpg";
  };
  const lost = await runJourney("shapes", journey, wrong);
  assert.equal(lost.status, "failed");
  assert.match(lost.failure, /Focus changed during tight-labels/);
});

test("the prerequisite runs before timing and the focus capture runs before the next key", async () => {
  const device = simulatedDevice({
    start: "card:0:0",
    moves: { "card:0:0/Select": ["detail:play", 40], "detail:play/Back": ["card:0:0", 40] },
  });
  device.beforeKey = async ({ step }) => {
    if (step.key === "Select") {
      await device.sleep(500);
      return { drained: true };
    }
  };
  device.afterFocus = async ({ step, observedAt }) => {
    assert.equal(observedAt, device.now());
    await device.sleep(2000);
    assert.equal(await device.focus(), step.observed);
    return ["500.png", "2000.png"];
  };
  const first = await runJourney(
    "open",
    {
      start: "card:0:0",
      steps: [
        { key: "Select", expect: "detail:play" },
        { key: "Back", expect: "card:0:0" },
      ],
    },
    device,
  );
  assert.equal(first.status, "passed");
  assert.equal(first.steps[0].prerequisite.drained, true);
  assert.ok(first.steps.every((step) => step.ms < 100 && step.focusCapture.length === 2));
  assert.ok(device.marks[1].at - device.marks[0].at >= 2000);
  assert.ok(device.marks[0].at >= 500);
});

test("a prerequisite that loses focus prohibits Select", async () => {
  const device = simulatedDevice({ start: "card:0:0", moves: {} });
  let sent = 0;
  device.key = async () => {
    sent++;
  };
  device.beforeKey = async () => {
    device.focus = async () => "other-card";
    return { drained: true };
  };
  const result = await runJourney(
    "open",
    {
      start: "card:0:0",
      steps: [{ key: "Select", expect: "detail:play" }],
    },
    device,
  );
  assert.match(result.failure, /Focus changed from card:0:0 to other-card/);
  assert.equal(sent, 0);
});
