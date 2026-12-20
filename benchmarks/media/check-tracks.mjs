import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseMediaPlayerXml, playerPlaying } from "./video-journey.mjs";

/** Require the native failure, subsequent playback, observed selections and final disposal. */
export function checkTracks(events, samples) {
  const all = (name) => events.filter((e) => e.event === name);
  const commands = all("command");
  assert.deepEqual(
    commands.map((e) => e.value),
    ["recover", "alternate", "disable", "seek", "landed", "near-end", "disposed"],
  );
  const at = (name) => events.indexOf(commands.find((e) => e.value === name));
  const native = all("native").map((e) => e.value);
  const failure = native.find((e) => e.kind === "error");
  assert(failure && typeof failure.code === "number", "no native failure code");
  assert.deepEqual(
    all("error").map((e) => e.value.code),
    [failure.code],
    "lost or repeated error",
  );
  assert(events.indexOf(all("error")[0]) < at("recover"));
  assert.equal(all("frame").length, 1);
  assert(events.indexOf(all("frame")[0]) > at("recover"));
  const first = events.slice(at("alternate") + 1, at("disable"));
  const second = events.slice(at("disable") + 1, at("seek"));
  const selected = (part, name, index) =>
    part.some(
      (e) => e.event === name && e.value.some((t) => t.index === index && t.selected === true),
    );
  assert(selected(first, "audio", 1) && selected(second, "audio", 0), "missing audio switch");
  assert(selected(first, "captions", 0), "missing caption selection");
  assert(
    second.some(
      (e) => e.event === "captions" && e.value.length && e.value.every((t) => !t.selected),
    ),
    "captions still selected",
  );
  const seeks = all("seek").map((e) => e.value);
  assert.deepEqual(
    seeks.map((e) => e.seekTime),
    [28, 52],
  );
  assert(
    seeks.every((e) => Math.abs(e.currentTime - e.seekTime) <= 0.5),
    "seek did not land",
  );
  assert.equal(all("end").length, 1, "expected one successful end");
  const end = events.indexOf(all("end")[0]);
  assert(end > at("near-end") && end < at("disposed"));
  assert(
    events
      .slice(at("near-end"), end)
      .some((e) => e.event === "native" && e.value.state === "finished" && e.value.rendered >= 59),
    "missing rendered finish",
  );
  const rows = samples.map((s) => ({ ...s, media: parseMediaPlayerXml(s.xml) }));
  for (const [stage, min, max] of [
    ["alternate", 0, 10],
    ["landed", 27, 32],
    ["near-end", 51, 61],
  ]) {
    assert(
      rows.some(
        (s) =>
          s.stage === stage &&
          playerPlaying(s.media) &&
          s.media.positionS > min &&
          s.media.positionS < max,
      ),
      "missing native playback at " + stage,
    );
  }
  const last = rows.at(-1);
  assert.equal(last.stage, "disposed");
  assert.equal(last.video, false);
  assert(["none", "close"].includes(last.media.state), "media remains active");
}

if (import.meta.main) {
  const [events, samples] = process.argv.slice(2);
  assert(events && samples, "Usage: node check-tracks.mjs EVENTS.json ECP.jsonl");
  checkTracks(
    JSON.parse(readFileSync(events, "utf8")),
    readFileSync(samples, "utf8").trim().split("\n").map(JSON.parse),
  );
}
