import assert from "node:assert/strict";
import test from "node:test";
import { editProfile, initialProfile, profileNameOnSave } from "./hello-roku/src/profile.ts";
import { isPlayPausePress, togglePause, transport } from "./hello-roku/src/transport.ts";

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

test("a refused Play/Pause write offers Retry without waiting for a seek or onError", () => {
  const event = { eventType: "playPause", eventKeyAction: 0, repeat: false };
  for (const paused of [false, true]) {
    const writes = [];
    const refuse = (control) => {
      writes.push(control);
      throw new Error("decoder refused " + control);
    };
    const video = { pause: () => refuse("pause"), resume: () => refuse("resume") };
    const snapshot = { state: paused ? "paused" : "playing", position: 12 };
    const next = isPlayPausePress(event) ? togglePause(video, paused) : paused;
    assert.deepEqual(writes, [paused ? "resume" : "pause"]);
    assert.equal(next, undefined);
    const failed = transport(snapshot, next ?? paused, next === undefined);
    assert.equal(failed.action, "Retry");
    assert.equal(failed.restart, true);
    assert.equal(failed.rewindTo, undefined);
  }
});

test("a successful toggle changes the request without manufacturing a player sample", () => {
  const writes = [];
  const video = { pause: () => writes.push("pause"), resume: () => writes.push("resume") };
  const paused = togglePause(video, false);
  assert.equal(paused, true);
  assert.equal(transport({ state: "playing" }, paused, false).status, "playing");
  assert.equal(togglePause(video, paused), false);
  assert.deepEqual(writes, ["pause", "resume"]);
  assert.equal(togglePause(null, false), undefined);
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

test("a late playback category updates the recovery advice without exposing diagnostics", () => {
  const initial = transport({ state: "error" }, false, false);
  assert.match(initial.status, /Retry or choose another episode/);
  for (const [category, advice] of [
    ["http", /server address and clip path/],
    ["mediaerror", /clip format/],
    ["drm", /unprotected test clip/],
    ["mediaplayer", /Retry or choose another episode/],
  ]) {
    const error = { category, internalCode: 503, dbgmsg: "diagnostic text" };
    const late = transport({ state: "error", error }, false, false);
    assert.match(late.status, advice);
    assert.doesNotMatch(late.status, /503|diagnostic text/);
    assert.equal(late.action, "Retry");
    assert.equal(late.restart, true);
    assert.equal(late.rewindTo, undefined);
    const playing = transport({ state: "playing", position: 12, error }, false, false);
    assert.equal(playing.restart, false);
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

test("the Save action names the submitted profile even after another keyboard edit", () => {
  const opened = editProfile({ saved: "River" }, { type: "open" });
  for (const [text, expected] of [
    ["  Lake  ", "Lake"],
    ["   ", "Guest"],
    ["", "Guest"],
  ]) {
    const submitted = editProfile(opened, { type: "submit", text });
    const typing = editProfile(submitted, { type: "change", text: "Ridge" });
    const closed = editProfile(typing, { type: "blur" });
    for (const state of [submitted, typing, closed]) {
      assert.equal(profileNameOnSave(state), expected);
      assert.equal(editProfile(state, { type: "save" }).saved, expected);
    }
    assert.equal(profileNameOnSave(editProfile(closed, { type: "cancel" })), "River");
  }
});
