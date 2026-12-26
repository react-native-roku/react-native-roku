import assert from "node:assert/strict";
import test from "node:test";
import { transport } from "./hello-roku/src/transport.ts";

test("the clock and rewind wait for a sample, including after a restart", () => {
  const initial = transport(undefined, false, false);
  assert.equal(initial.status, "Waiting for video");
  assert.equal(initial.rewindTo, undefined);
  const buffering = transport({ state: "buffering" }, false, false);
  assert.equal(buffering.status, "buffering");
  assert.equal(buffering.rewindTo, undefined);
  const start = transport({ state: "playing", position: 0 }, false, false);
  assert.match(start.status, /0 s$/);
  assert.equal(start.rewindTo, 0);
});

test("rewind uses seconds from the observation even while a pause is pending", () => {
  const pending = transport({ state: "playing", position: 14.5 }, true, false);
  assert.match(pending.status, /^playing.*14 s$/);
  assert.equal(pending.action, "Resume");
  assert.equal(pending.rewindTo, 4.5);
  assert.equal(pending.restart, false);
  assert.equal(transport({ state: "paused", position: 3 }, true, false).rewindTo, 0);
});

test("a failed command and an observed error have distinct retry messages", () => {
  const rejected = transport({ state: "playing", position: 7 }, true, true);
  const failed = transport({ state: "error", position: 7 }, false, false);
  assert.match(rejected.status, /control failed/);
  assert.match(failed.status, /Playback failed/);
  for (const result of [rejected, failed]) {
    assert.equal(result.action, "Retry");
    assert.equal(result.restart, true);
    assert.equal(result.rewindTo, undefined);
  }
});

test("terminal observations offer replay without a seek into the old session", () => {
  for (const state of ["finished", "stopped"]) {
    const ended = transport({ state, position: 47 }, true, false);
    assert.equal(ended.action, "Replay");
    assert.equal(ended.restart, true);
    assert.equal(ended.rewindTo, undefined);
  }
});
