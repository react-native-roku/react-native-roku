import assert from "node:assert/strict";
import test from "node:test";
import { checkTracks } from "./check-tracks.mjs";

// Synthetic parser inputs only.
test("the track checker distinguishes failed loads from actual ends", () => {
  const command = (value) => ({ event: "command", value });
  const select = (event, index, selected = true) => ({ event, value: [{ index, selected }] });
  const seek = (time) => ({ event: "seek", value: { currentTime: time, seekTime: time } });
  const events = [
    { event: "native", value: { kind: "error", code: -1 } },
    { event: "error", value: { code: -1 } },
    command("recover"),
    { event: "frame" },
    command("alternate"),
    select("audio", 1),
    select("captions", 0),
    command("disable"),
    select("audio", 0),
    select("captions", 0, false),
    command("seek"),
    seek(28),
    command("landed"),
    command("near-end"),
    seek(52),
    { event: "native", value: { kind: "state", state: "finished", rendered: 60 } },
    { event: "end" },
    command("disposed"),
  ];
  const playing = (stage, position) => ({
    stage,
    video: true,
    xml: `<player state="play"><position>${position} ms</position></player>`,
  });
  const rows = [
    playing("alternate", 4000),
    playing("landed", 29000),
    playing("near-end", 53000),
    { stage: "disposed", video: false, xml: '<player state="close" />' },
  ];
  checkTracks(events, rows);
  assert.throws(() => checkTracks([{ event: "end" }, ...events], rows), /one successful end/);
  assert.throws(
    () =>
      checkTracks(
        events.filter((e) => e.event !== "error"),
        rows,
      ),
    /lost or repeated/,
  );
  assert.throws(
    () =>
      checkTracks(
        events.filter((e) => e.event !== "audio"),
        rows,
      ),
    /audio/,
  );
  assert.throws(
    () =>
      checkTracks(
        events.filter((e) => e.event !== "captions"),
        rows,
      ),
    /caption/,
  );
  assert.throws(() => checkTracks(events, rows.slice(1)), /native playback/);
  assert.throws(() => checkTracks(events, rows.slice(0, -1)));
});
