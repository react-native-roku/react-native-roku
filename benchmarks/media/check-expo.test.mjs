import assert from "node:assert/strict";
import test from "node:test";
import { checkExpo } from "./check-expo.mjs";

// Parser test inputs only. No captured device sessions are needed for this test.
function fixture() {
  const events = [];
  const start = (session) => {
    const emit = (event, value) => events.push({ session, event, value });
    if (session > 1) emit("command", session === 2 ? "replace" : "retry");
    emit("playing", true);
    emit("duration", 60);
    emit("frame");
    emit("seconds", 1);
    emit("seconds", 4);
    return emit;
  };
  const first = start(1);
  first("command", "pause");
  first("playing", false);
  first("command", "hold");
  first("command", "resume");
  first("playing", true);
  first("command", "seek");
  first("seconds", 26);
  start(2);
  const last = start(3);
  last("command", "near-end");
  last("seconds", 53);
  last("end");
  last("command", "release");
  const sample = (at, stage, state, seconds) => ({
    at,
    stage,
    video: stage !== "release",
    xml: `<player state="${state}"><position>${seconds * 1000} ms</position></player>`,
  });
  const rows = [
    sample(4000, "hold", "pause", 4),
    sample(5500, "hold", "pause", 4),
    sample(8200, "resume", "play", 5),
    sample(13400, "replace", "play", 3),
    sample(19700, "retry", "play", 2),
    sample(30900, "release", "none", 0),
  ];
  return { events, rows };
}

test("checks Expo events against independent native observations", () => {
  const { events, rows } = fixture();
  checkExpo(events, rows);
  assert.throws(() => checkExpo(events, rows.slice(1)), /pause/);
  assert.throws(
    () =>
      checkExpo(
        events,
        rows.filter((s) => s.stage !== "retry"),
      ),
    /native playback/,
  );
  assert.throws(
    () =>
      checkExpo(
        events,
        rows.map((s) => ({ ...s, video: true })),
      ),
    /Video remains/,
  );
});

test("rejects stale ends, missing first frames and missing seek observations", () => {
  const { events, rows } = fixture();
  assert.throws(() => checkExpo([...events, { event: "end", session: 1 }], rows));
  assert.throws(
    () =>
      checkExpo(
        events.filter((e) => e.event !== "frame" || e.session !== 2),
        rows,
      ),
    /frame/,
  );
  assert.throws(
    () =>
      checkExpo(
        events.filter((e) => e.value !== 26),
        rows,
      ),
    /final seek/,
  );
  assert.throws(
    () =>
      checkExpo(
        events.filter((e) => e.value !== 53),
        rows,
      ),
    /near-end/,
  );
});
