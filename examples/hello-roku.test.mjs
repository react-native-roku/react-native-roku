import assert from "node:assert/strict";
import test from "node:test";
import { editProfile, initialProfile } from "./hello-roku/src/profile.ts";
import { isPlayPausePress, transport } from "./hello-roku/src/transport.ts";

test("a held Play/Pause toggles once and leaves Select and Back alone", () => {
  const down = { eventType: "playPause", eventKeyAction: 0, repeat: false };
  const events = [
    down,
    { ...down, repeat: true },
    { ...down, eventType: "longPlayPause" },
    { ...down, eventKeyAction: 1 },
    { ...down, eventType: "select" },
    { ...down, eventType: "back" },
    { ...down, eventType: "cancel" },
  ];
  assert.deepEqual(events.filter(isPlayPausePress), [down]);
});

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

test("cancelling the keyboard rolls back live text to the last submitted name", () => {
  const opened = editProfile(initialProfile, { type: "open" });
  const submitted = editProfile(opened, { type: "submit", text: "River" });
  const typing = editProfile(submitted, { type: "change", text: "Lake" });
  assert.equal(typing.draft.text, "Lake");
  const cancelled = editProfile(typing, { type: "blur" });
  assert.equal(cancelled.draft.text, "River");
  assert.equal(cancelled.saved, "Guest");
  assert.deepEqual(editProfile(cancelled, { type: "save" }), { saved: "River" });
});

test("only Save commits an edit and closing the form retires the draft", () => {
  const opened = editProfile(initialProfile, { type: "open" });
  const submitted = editProfile(opened, { type: "submit", text: "  Lake  " });
  const ended = editProfile(submitted, { type: "blur" });
  const cancelled = editProfile(ended, { type: "cancel" });
  assert.deepEqual(cancelled, initialProfile);
  assert.equal(editProfile(cancelled, { type: "blur" }), cancelled);
  const saved = editProfile(ended, { type: "save" });
  assert.deepEqual(saved, { saved: "Lake" });
  const again = editProfile(saved, { type: "open" });
  assert.equal(again.draft.text, "Lake");
  const blank = editProfile(again, { type: "submit", text: "   " });
  assert.deepEqual(editProfile(blank, { type: "save" }), initialProfile);
});
