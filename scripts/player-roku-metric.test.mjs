import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import {
  appendRecord,
  classifyPath,
  countGaps,
  countLines,
  historySchema,
  isTestFile,
  main,
  measureFiles,
  measurePlayer,
} from "./player-roku-metric.mjs";

test("classifyPath puts each file in one category", () => {
  assert.equal(classifyPath("packages/input/src/focus.roku.ts"), "roku-suffixed");
  assert.equal(classifyPath("packages/api/stream.roku.test.ts"), "roku-suffixed");
  assert.equal(classifyPath("apps/roku/build-config/dev.roku.json"), "roku-suffixed");
  // A suffixed file under apps/roku-react counts once, as suffixed.
  assert.equal(classifyPath("apps/roku-react/src/x.roku.ts"), "roku-suffixed");
  assert.equal(classifyPath("apps/roku-react/src/react/entry.ts"), "tooling");
  assert.equal(classifyPath("apps/roku-react/compatibility-gaps.json"), "tooling");
  assert.equal(classifyPath("apps/roku/scripts/deploy-roku.mjs"), "tooling");
  assert.equal(classifyPath("scripts/tools/roku-dev.mjs"), "tooling");
  assert.equal(classifyPath("tools/Roku-Status.py"), "tooling");
});

test("classifyPath ignores what is not the app's Roku code", () => {
  assert.equal(classifyPath("packages/input/src/focus.ts"), null);
  assert.equal(classifyPath("scripts/build.mjs"), null, "a script that never says roku");
  assert.equal(classifyPath("src/roku-notes.md"), null, "outside scripts and tools");
  assert.equal(classifyPath("rokufile.ts"), null);
  assert.equal(classifyPath("vendor/react-native-roku/scripts/roku-x.mjs"), null);
  assert.equal(classifyPath("vendor/react-native-roku/src/a.roku.ts"), null);
  assert.equal(classifyPath("node_modules/pkg/index.roku.js"), null);
  assert.equal(classifyPath("apps/roku-reactor/x.ts"), null, "prefix needs the slash");
});

test("isTestFile", () => {
  assert.ok(isTestFile("a/b.roku.test.ts"));
  assert.ok(isTestFile("a/b.spec.tsx"));
  assert.ok(!isTestFile("a/test/b.roku.ts"));
});

test("countLines counts text lines and skips binary", () => {
  const text = (value) => Buffer.from(value);
  assert.equal(countLines(text("")), 0);
  assert.equal(countLines(text("a\n")), 1);
  assert.equal(countLines(text("a\nb")), 2, "a final line without a newline counts");
  assert.equal(countLines(text("a\n\nb\n")), 3);
  assert.equal(countLines(Buffer.from([0x61, 0, 0x62, 10])), null);
});

test("countGaps sums allowedOccurrences and defaults to one", () => {
  assert.deepEqual(
    countGaps({ gaps: [{ allowedOccurrences: 3 }, {}, { allowedOccurrences: 1 }] }),
    {
      entries: 3,
      occurrences: 5,
    },
  );
  assert.deepEqual(countGaps({}), { entries: 0, occurrences: 0 });
  assert.deepEqual(countGaps(null), { entries: 0, occurrences: 0 });
});

test("measureFiles counts each category and reads the gap file", () => {
  const files = {
    "packages/a/x.roku.ts": "1\n2\n3\n",
    "packages/a/x.roku.test.ts": "1\n2\n",
    "packages/a/x.ts": "ignored\n",
    "apps/roku-react/src/e.ts": "1\n",
    "apps/roku-react/pkg/video.mp4": Buffer.from([0, 1, 2]),
    "apps/roku-react/compatibility-gaps.json": JSON.stringify({
      gaps: [{ allowedOccurrences: 2 }, { allowedOccurrences: 1 }],
    }),
    "scripts/deploy-roku.mjs": "a\nb\nc\nd",
    "vendor/react-native-roku/src/y.roku.ts": "ignored\n",
  };
  const counts = measureFiles(Object.keys(files), (path) => Buffer.from(files[path]));
  assert.equal(counts.rokuSuffixed.files, 2);
  assert.equal(counts.rokuSuffixed.lines, 5);
  assert.deepEqual(counts.rokuSuffixed.tests, { files: 1, lines: 2, binaryFiles: 0 });
  // e.ts (1 line), the video (binary), the gap file (one JSON line) and the script (4 lines)
  assert.equal(counts.tooling.files, 4);
  assert.equal(counts.tooling.binaryFiles, 1);
  assert.equal(counts.tooling.lines, 6);
  assert.deepEqual(counts.gaps, { entries: 2, occurrences: 3 });
  assert.deepEqual(counts.total, { files: 6, lines: 11 });
});

test("measureFiles without a gap file reports no gaps", () => {
  const counts = measureFiles(["a.roku.ts"], () => Buffer.from("x\n"));
  assert.deepEqual(counts.gaps, { entries: 0, occurrences: 0 });
});

const record = (commit, lines) => ({
  date: "2026-11-30",
  definition: 1,
  player: { commit, branch: "main", dirty: false },
  counts: { total: { files: 1, lines } },
});

test("appendRecord appends, and skips an identical repeat", () => {
  const first = appendRecord({}, record("a", 10));
  assert.equal(first.added, true);
  assert.equal(first.schema, historySchema);
  assert.equal(first.records.length, 1);
  const again = appendRecord(first, record("a", 10));
  assert.equal(again.added, false);
  assert.equal(again.records.length, 1);
  assert.equal(appendRecord(first, record("a", 9)).added, true, "same commit, new counts");
  assert.equal(appendRecord(first, record("b", 10)).added, true, "new commit");
});

test("measurePlayer and main read a real git checkout and never write to it", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "player-metric-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const player = join(directory, "player");
  const files = {
    "packages/a/x.roku.ts": "1\n2\n",
    "packages/a/x.ts": "shared\n",
    "apps/roku-react/compatibility-gaps.json": JSON.stringify({
      gaps: [{ allowedOccurrences: 4 }],
    }),
    "vendor/react-native-roku/src/z.roku.ts": "vendored\n",
  };
  mkdirSync(player);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(player, dirname(path)), { recursive: true });
    writeFileSync(join(player, path), content);
  }
  const git = (...args) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@example.com",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      { cwd: player, stdio: "pipe" },
    );
  git("init", "-q", "-b", "trunk");
  git("add", "-A");
  git("commit", "-q", "-m", "files");
  // An untracked file is not the app's code yet and is not counted.
  writeFileSync(join(player, "untracked.roku.ts"), "x\n");
  const measured = measurePlayer(player, { date: "2026-01-02" });
  assert.equal(measured.player.branch, "trunk");
  assert.equal(measured.player.dirty, false);
  assert.equal(measured.counts.rokuSuffixed.files, 1);
  assert.equal(measured.counts.tooling.files, 1);
  assert.deepEqual(measured.counts.gaps, { entries: 1, occurrences: 4 });

  const history = join(directory, "history.json");
  const log = console.log;
  console.log = () => {};
  try {
    assert.equal(main([`--player=${player}`, `--history=${history}`, "--date=2026-01-02"]), 0);
    assert.equal(main([`--player=${player}`, `--history=${history}`, "--date=2026-01-03"]), 0);
  } finally {
    console.log = log;
  }
  const saved = JSON.parse(readFileSync(history, "utf8"));
  assert.equal(saved.records.length, 1, "the repeat at the same commit is not added");
  assert.equal(saved.records[0].date, "2026-01-02");
  assert.equal(git("status", "--porcelain").toString().trim(), "?? untracked.roku.ts");
});
