import assert from "node:assert/strict";
import test from "node:test";
import { readPlayback } from "../scripts/lab/playback.mjs";
import { runJourney, validateJourneys } from "../scripts/lab/journeys.mjs";

const start = "resume-episode";
const journey = {
  start,
  steps: [
    { key: "Select", expect: { playback: "advancing" }, timeoutMs: 3500 },
    { key: "Back", expect: start, timeoutMs: 3000 },
    { playback: "closed", timeoutMs: 1000, label: "closed" },
  ],
};
const doc = (value) => ({ schema: "react-native-roku-journeys/v1", journeys: { movie: value } });

function simulated(modify = () => {}) {
  let time = 0,
    page = start;
  const keys = [];
  return {
    keys,
    now: () => time,
    sleep: async (ms) => {
      time += ms;
    },
    focus: async () => (page === start ? start : null),
    key: async (key) => {
      keys.push(key);
      page = key === "Select" ? "video" : start;
    },
    playback: async () => {
      const sample = {
        app: "dev",
        state: page === "video" ? "play" : "close",
        error: "false",
        positionSeconds: page === "video" ? 600 + time / 1000 : null,
        hdcp: false,
      };
      modify(sample, keys.length, time);
      return sample;
    },
  };
}
test("Select from an exact opener waits for advancing media; Back checks the active player again and verifies closure", async () => {
  validateJourneys(doc(journey));
  const driver = simulated();
  const result = await runJourney("resume", journey, driver);
  assert.equal(result.status, "passed", result.failure);
  assert.deepEqual(driver.keys, ["Select", "Back"]);
  assert.equal(result.steps[0].playbackBefore.last.state, "close");
  assert.equal(result.steps[0].playback.first.positionSeconds, 600);
  assert.equal(result.steps[0].playback.last.positionSeconds, 601);
  assert.equal(result.steps[1].playbackBefore.last.positionSeconds, 602);
  assert.equal(result.steps[1].observed, start);
  assert.equal(result.steps[2].playback.last.state, "close");
});
test("stall, buffer, HDCP, player error or leaving the channel fail before Back", async () => {
  for (const mutate of [
    (s) => {
      s.positionSeconds = 600;
    },
    (s) => {
      s.state = "buffer";
    },
    (s) => {
      s.hdcp = true;
    },
    (s) => {
      s.error = "true";
    },
    (s) => {
      s.app = "other";
    },
    (s, t) => {
      if (t > 1000) s.hdcp = true;
    },
  ]) {
    const d = simulated((s, keys, time) => {
      if (keys === 1) mutate(s, time);
    });
    const result = await runJourney("resume", journey, d);
    assert.equal(result.status, "failed");
    assert.deepEqual(d.keys, ["Select"]);
  }
});
test("existing play or unavailable media query blocks Select, and playback continuing on Home fails", async () => {
  const playing = simulated((s) => {
    s.state = "play";
  });
  const offline = simulated();
  delete offline.playback;
  for (const d of [playing, offline]) {
    const result = await runJourney("resume", journey, d);
    assert.equal(result.status, "failed");
    assert.deepEqual(d.keys, []);
  }
  const d = simulated((s, keys) => {
    if (keys === 2) s.state = "play";
  });
  const result = await runJourney("resume", journey, d);
  assert.equal(result.status, "failed");
  assert.deepEqual(d.keys, ["Select", "Back"]);
  assert.equal(result.steps.at(-1).playback.last.state, "play");
});
test("readPlayback parses real ECP documents, notices 020 and omits content URLs", async () => {
  const data = {
    "active-app": '<active-app><app id="dev">Example</app></active-app>',
    "media-player":
      '<player state="play" error="false"><position>4500 ms</position><duration>60 s</duration><content>https://example.invalid/video</content></player>',
    "app-ui": '<Scene><Label text="HDCP Error Detected: Error Code 020"/></Scene>',
  };
  const actual = await readPlayback({ query: (key) => data[key] });
  assert.deepEqual(actual, {
    app: "dev",
    state: "play",
    error: "false",
    positionSeconds: 4.5,
    durationSeconds: 60,
    hdcp: true,
  });
  data["app-ui"] = "<Scene/>";
  data["media-player"] = '<player state="none" error="true"><errorCode>020</errorCode></player>';
  assert.equal((await readPlayback({ query: (key) => data[key] })).hdcp, true);
});
test("a playback observation cannot authorize Select, substitute a later from or start on a pattern", () => {
  for (const bad of [
    { ...journey, start: { pattern: "resume" } },
    { ...journey, steps: [journey.steps[0], { key: "Select", expect: start }] },
    { ...journey, steps: [journey.steps[0], { key: "Back", from: start, expect: start }] },
    { ...journey, steps: [{ key: "Right", expect: { playback: "advancing" } }] },
    { ...journey, steps: [{ key: "Select", expect: { playback: "wrong" } }] },
    { ...journey, steps: [{ playback: "closed", key: "Select" }] },
  ])
    assert.throws(() => validateJourneys(doc(bad)));
});
test("a startup wait can find the registered setup screen without sending keys to a loading channel", async () => {
  const { runJourneys } = await import("../scripts/lab/journeys.mjs");
  const desired = {
    start: "card",
    requires: ["setup"],
    startTimeoutMs: 1500,
    steps: [{ wait: 0, expect: "card" }],
  };
  const setup = { start: "profile", steps: [{ key: "Select", expect: "card" }] };
  const document = validateJourneys({
    schema: "react-native-roku-journeys/v1",
    journeys: { desired, setup },
  });
  let time = 0,
    entered = false;
  const d = {
    now: () => time,
    sleep: async (ms) => {
      time += ms;
    },
    focus: async () => (time < 800 ? null : entered ? "card" : "profile"),
    key: async () => {
      assert.ok(time >= 800);
      entered = true;
    },
  };
  const results = await runJourneys(document, ["desired"], d);
  assert.deepEqual(
    results.map((r) => [r.name, r.status]),
    [
      ["setup", "passed"],
      ["desired", "passed"],
    ],
  );
});
