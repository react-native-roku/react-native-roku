import assert from "node:assert/strict";
import test from "node:test";
import { runJourney, validateJourneys } from "../scripts/lab/journeys.mjs";
import document from "./stream.journeys.json" with { type: "json" };

const journey = validateJourneys(document).journeys["play-episodes"];

// A virtual clock exercises the journey's stopping conditions without a player or TV.
async function simulate({ stalled, stillPlaying, loseSelection } = {}) {
  const keys = [];
  let time = 0;
  let episode = 0;
  let started;
  const driver = {
    now: () => time,
    sleep: async (ms) => {
      time += ms;
    },
    focus: async () => (started === undefined ? "episode-" + episode : "transport"),
    async key(name) {
      keys.push(name);
      if (name === "Down") episode++;
      if (name === "Select") started = time;
      if (name === "Back") {
        started = undefined;
        if (loseSelection) episode = 0;
      }
    },
    async playback() {
      const active = started !== undefined || (stillPlaying && keys.at(-1) === "Back");
      return {
        app: "dev",
        state: active ? "play" : "close",
        error: "false",
        positionSeconds: started === undefined || stalled ? 0 : (time - started) / 1000,
      };
    },
  };
  const result = await runJourney("play-episodes", journey, driver);
  return { result, keys };
}

test("both episodes require new playback, restored focus and a closed player", async () => {
  const { result, keys } = await simulate();
  assert.equal(result.status, "passed", result.failure);
  assert.deepEqual(keys, ["Select", "Back", "Down", "Select", "Back"]);
  for (const [index, label] of ["hls", "mp4"].entries()) {
    const [start, back, stop] = result.steps.slice(index * 4);
    assert.equal(start.label, label + "-advance");
    assert.equal(start.playbackBefore.last.state, "close");
    assert.ok(start.playback.last.positionSeconds - start.playback.first.positionSeconds >= 1);
    assert.equal(back.observed, "episode-" + index);
    assert.equal(stop.playback.last.state, "close");
  }
});

test("a stalled first episode or failed stop prevents the second selection", async () => {
  const stalled = await simulate({ stalled: true });
  assert.equal(stalled.result.status, "failed");
  assert.deepEqual(stalled.keys, ["Select"]);
  const continuing = await simulate({ stillPlaying: true });
  assert.equal(continuing.result.status, "failed");
  assert.equal(continuing.result.steps.at(-1).label, "hls-stop");
  assert.deepEqual(continuing.keys, ["Select", "Back"]);
});

test("returning to the first episode after MP4 fails the focus check", async () => {
  const { result } = await simulate({ loseSelection: true });
  assert.equal(result.status, "failed");
  assert.equal(result.steps.at(-1).label, "mp4-return");
  assert.equal(result.steps.at(-1).observed, "episode-0");
});
