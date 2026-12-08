import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createFakeRoku } from "./fake-roku.mjs";
import {
  CONTROL_ORDER,
  advanced,
  focusKeys,
  focusedControl,
  judgeSeek,
  parseAppUi,
  parseCli,
  parseMediaPlayerXml,
  runJourney,
  seekWindow,
  stationary,
  summarize,
  textOf,
  unescapeXml,
  wholeSeconds,
} from "./video-journey.mjs";

// Shaped like a real ECP /query/app-ui reply (see a captured starter app): Text
// nativeIDs are Label `name`s with `text`; a focused Pressable and all its
// ancestors carry focused="true".
const appUi = `<?xml version="1.0" encoding="UTF-8" ?>
<app-ui>
	<status>OK</status>
	<topscreen>
		<plugin id="dev" name="React Native Roku Video" />
		<screen type="SGScreen" focused="true">
			<VideoScene children="0" extends="Scene" focused="true" focusable="true" rcid="0" bounds="{0, 0, 1920, 1080}">
				<RenderableNode children="3" focused="true" rcid="0" bounds="{0, 0, 1920, 1080}" index="0">
					<Video rcid="0" bounds="{0, 0, 1920, 1080}" state="play" />
					<Label name="video-state" rcid="0" translation="{300, 50}" bounds="{300, 50, 400, 40}" text="playing" color="#ffffffff" index="0" />
					<Label name="video-position" rcid="0" bounds="{300, 90, 400, 40}" text="17" color="#ffffffff" index="1" />
					<Label name="video-source" rcid="0" bounds="{300, 130, 400, 40}" text="hls" color="#ffffffff" index="2" />
					<Label name="video-buffering" rcid="0" bounds="{300, 170, 400, 40}" text="-" color="#ffffffff" index="3" />
					<Label name="video-error" rcid="0" bounds="{300, 210, 400, 40}" text="category=http native=-3 &amp; &quot;x&quot;" color="#ff8080ff" index="4" />
					<RenderableNode children="5" name="_roku-r_9_" focused="true" rcid="0" index="5">
						<RenderableNode children="2" name="video-toggle" rcid="0" focusable="true" bounds="{40, 940, 300, 90}" index="0">
							<Label rcid="0" text="Pause" index="0" />
						</RenderableNode>
						<RenderableNode children="2" name="video-forward" focused="true" focusable="true" rcid="0" bounds="{364, 940, 300, 90}" index="1">
							<Label rcid="0" text="+20 s" index="0" />
						</RenderableNode>
						<RenderableNode children="2" name="video-back" focusable="true" rcid="0" index="2" />
					</RenderableNode>
				</RenderableNode>
			</VideoScene>
		</screen>
	</topscreen>
</app-ui>`;

test("app-ui text extraction by nativeID, with entity decoding", () => {
  const ui = parseAppUi(appUi);
  assert.equal(textOf(ui, "video-state"), "playing");
  assert.equal(wholeSeconds(textOf(ui, "video-position")), 17);
  assert.equal(textOf(ui, "video-source"), "hls");
  assert.equal(textOf(ui, "video-buffering"), "-");
  assert.equal(textOf(ui, "video-error"), 'category=http native=-3 & "x"');
  assert.equal(textOf(ui, "video-missing"), "");
  assert.equal(ui.hasScene, true);
});

test("focused control is the named control, not its focused ancestors", () => {
  const ui = parseAppUi(appUi);
  assert.deepEqual(ui.focused, ["video-forward"]);
  assert.equal(focusedControl(ui), "video-forward");
  assert.equal(focusedControl(parseAppUi("<app-ui></app-ui>")), null);
});

test("empty or non-app-ui replies parse to nothing", () => {
  const ui = parseAppUi("");
  assert.deepEqual(ui.texts, {});
  assert.equal(ui.hasScene, false);
  assert.equal(wholeSeconds("12.5"), null);
  assert.equal(wholeSeconds(""), null);
  assert.equal(unescapeXml("&lt;a&gt;&#65;&#x42;&amp;amp;"), "<a>AB&amp;");
});

test("media-player XML: state, millisecond position and duration, format", () => {
  const xml = `<?xml version="1.0" encoding="UTF-8" ?>
<player state="play" error="false">
	<plugin bandwidth="12345 bps" id="dev" name="React Native Roku Video" />
	<format audio="aac" captions="none" container="hls" drm="none" video="mpeg4_10" video_res="1920x1080" />
	<buffering current="1000" max="1000" target="0" />
	<position>12345 ms</position>
	<duration>60000 ms</duration>
	<is_live>false</is_live>
</player>`;
  assert.deepEqual(parseMediaPlayerXml(xml), {
    present: true,
    state: "play",
    error: "false",
    positionS: 12.345,
    durationS: 60,
    container: "hls",
    video: "mpeg4_10",
    audio: "aac",
  });
  const idle = parseMediaPlayerXml(
    '<player state="none" error="false"><plugin id="dev" /></player>',
  );
  assert.equal(idle.state, "none");
  assert.equal(idle.positionS, null);
  assert.equal(parseMediaPlayerXml("").present, false);
  assert.equal(
    parseMediaPlayerXml('<player state="pause" error="false"><position>2 s</position></player>')
      .positionS,
    2,
  );
});

test("focusKeys walks the single row with Left/Right", () => {
  assert.deepEqual(focusKeys("video-toggle", "video-forward"), ["Right"]);
  assert.deepEqual(focusKeys("video-source-switch", "video-toggle"), ["Left", "Left", "Left"]);
  assert.deepEqual(focusKeys("video-stop", "video-stop"), []);
  assert.equal(focusKeys(null, "video-toggle"), null);
  assert.throws(() => focusKeys("video-toggle", "nope"));
  assert.equal(CONTROL_ORDER[0], "video-toggle");
});

test("seek windows and judgement", () => {
  const w = seekWindow({ before: 10, delta: 20, elapsedS: 1.5 });
  assert.deepEqual(w, { target: 30, min: 27.5, max: 34.5 });
  // Clamped near the end like the fixture (duration - 2) and at zero.
  assert.equal(seekWindow({ before: 50, delta: 20, durationS: 60, elapsedS: 0 }).target, 58);
  assert.equal(seekWindow({ before: 4, delta: -10, elapsedS: 0 }).target, 0);

  // Forward: ongoing playback samples first, then the jump.
  const forward = judgeSeek({
    before: 10,
    delta: 20,
    samples: [
      { atMs: 200, position: 10.2 },
      { atMs: 700, position: 10.7 },
      { atMs: 1200, position: 31.4 },
    ],
  });
  assert.equal(forward.pass, true);
  assert.equal(forward.landing.atMs, 1200);
  assert.equal(forward.offsetFromTarget, 1.4);

  // A jump of only 5 s is not a +20 s seek.
  const small = judgeSeek({
    before: 10,
    delta: 20,
    samples: [
      { atMs: 500, position: 16 },
      { atMs: 1000, position: 25 },
    ],
  });
  assert.equal(small.landing.position, 25); // 25 >= 10 + 10: counted as the jump, but is 5 s short of target
  assert.equal(small.pass, false);

  // No jump at all.
  const none = judgeSeek({
    before: 10,
    delta: 20,
    samples: [
      { atMs: 500, position: 10.5 },
      { atMs: 1000, position: 11 },
    ],
  });
  assert.equal(none.pass, false);
  assert.equal(none.landing, null);

  // Back: landing around before - 10 plus elapsed playback.
  const back = judgeSeek({
    before: 40,
    delta: -10,
    samples: [
      { atMs: 300, position: 40.3 },
      { atMs: 1000, position: 31.2 },
    ],
  });
  assert.equal(back.pass, true);
  assert.equal(back.target, 30);
  // Unreadable samples are skipped.
  assert.equal(
    judgeSeek({ before: 40, delta: -10, samples: [{ atMs: 1, position: null }] }).landing,
    null,
  );
});

test("advanced and stationary", () => {
  const s = (...positions) => positions.map((position) => ({ position }));
  assert.equal(advanced(s(1, 1.5, 3.2), 2), true);
  assert.equal(advanced(s(1, 1.5), 2), false);
  assert.equal(advanced(s(1), 0), false);
  assert.equal(advanced(s(null, 2, 4), 2), true);
  assert.equal(stationary(s(12.1, 12.2, 12.3), 0.5), true);
  assert.equal(stationary(s(12.1, 13.2), 0.5), false);
  assert.equal(stationary(s(5), 1), false);
});

test("summary line lists failed steps", () => {
  const steps = [
    { name: "a", status: "passed" },
    { name: "b", status: "failed" },
    { name: "c", status: "skipped" },
  ];
  const summary = summarize(steps, 12_400);
  assert.equal(summary.passed, 1);
  assert.equal(summary.failed, 1);
  assert.equal(
    summary.line,
    "VIDEO JOURNEY: 1/3 steps passed, 1 failed, 1 skipped in 12 s [failed: b]",
  );
});

test("command line parsing", () => {
  const cli = parseCli(["app.zip", "out", "--console", "--phases=hls"], {
    ROKU_HOST: "10.0.0.2",
    ROKU_DEV_PASSWORD: "pw",
  });
  assert.deepEqual(
    {
      zip: cli.zip,
      out: cli.out,
      console: cli.console,
      phases: cli.phases,
      host: cli.host,
      skipInstall: cli.skipInstall,
    },
    {
      zip: "app.zip",
      out: "out",
      console: true,
      phases: ["hls"],
      host: "10.0.0.2",
      skipInstall: false,
    },
  );
  assert.equal(parseCli(["a", "b"], {}).console, false);
  assert.deepEqual(parseCli(["a", "b"], {}).phases, ["hls", "mp4"]);
  assert.throws(() => parseCli(["a", "b", "--phases=mp4"], {}));
});

// End to end against fake-roku.mjs on localhost (about 30 s). This exercises
// the journey's own logic only; it says nothing about a real Roku.
test("journey runs to completion against the local fake device", { timeout: 180_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "video-journey-"));
  const fake = createFakeRoku({ startupMs: 300, loadMs: 600, seekStallMs: 300 });
  await new Promise((resolve) => fake.server.listen(0, "127.0.0.1", resolve));
  try {
    mkdirSync(join(dir, "zip"));
    writeFileSync(join(dir, "zip", "manifest"), "title=Fake Video Fixture\n");
    execFileSync("zip", ["-q", "-j", join(dir, "app.zip"), join(dir, "zip", "manifest")]);
    const report = await runJourney(
      {
        host: "127.0.0.1",
        password: "unused",
        zip: join(dir, "app.zip"),
        out: join(dir, "out"),
        skipInstall: true,
        noLease: true,
        console: false,
        phases: ["hls", "mp4"],
        ecpPort: fake.server.address().port,
      },
      { log: () => {} },
    );
    assert.equal(report.summary.failed, 0, JSON.stringify(report.summary.failedSteps));
    assert.ok(
      report.steps.some((s) => s.name === "[mp4] d1 forward +20 s" && s.status === "passed"),
    );
    assert.ok(report.snapshots.every((s) => s.xml.includes("<player")));
    assert.equal(
      JSON.parse(readFileSync(join(dir, "out", "report.json"), "utf8")).schema,
      "react-native-roku-video-journey/v1",
    );
  } finally {
    fake.server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
