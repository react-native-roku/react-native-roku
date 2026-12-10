// Run with: node --test roku/*.test.mjs  (Node 24 or newer), from a folder that has
// react-native-video installed, or with REACT_NATIVE_VIDEO_DIR naming its folder.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, test } from "node:test";
import createVideoManager from "./VideoManager.ts";
import { clearPlayers, registerPlayer } from "./players.ts";
import { resetWarnings } from "./warn.ts";

const here = dirname(fileURLToPath(import.meta.url));
/**
 * Finds the real, installed library, so the checks read ITS spec files and not a copy.
 * Looks in the folder named by the environment variable, then in node_modules folders
 * above the current folder and above this file. Fails (never skips) when it is not found.
 */
function libraryFolder(name, variable) {
  const named = process.env[variable];
  if (named) {
    if (!existsSync(join(named, "package.json")))
      throw new Error(`${variable}=${named} has no package.json; name the folder of ${name}`);
    return resolve(named);
  }
  for (const start of [process.cwd(), here]) {
    for (let dir = resolve(start); ; dir = dirname(dir)) {
      const candidate = join(dir, "node_modules", name);
      if (existsSync(join(candidate, "package.json"))) return candidate;
      if (dirname(dir) === dir) break;
    }
  }
  throw new Error(
    `Cannot find ${name}. Run these tests from a folder that has it installed, or set ${variable} to its folder.`,
  );
}

const library = libraryFolder("react-native-video", "REACT_NATIVE_VIDEO_DIR");

/** A player that records every call. */
function fakePlayer({ position = 12.5 } = {}) {
  const calls = [];
  return {
    calls,
    seek: (...args) => calls.push(["seek", ...args]),
    setPaused: (...args) => calls.push(["setPaused", ...args]),
    setVolume: (...args) => calls.push(["setVolume", ...args]),
    setSource: (...args) => calls.push(["setSource", ...args]),
    getCurrentPosition: async () => position,
  };
}

let warnings;
beforeEach(() => {
  clearPlayers();
  resetWarnings();
  warnings = [];
  console.warn = (...args) => warnings.push(args.join(" "));
});

test("implements every command of the library's VideoManagerType", () => {
  const spec = readFileSync(join(library, "src/specs/NativeVideoManager.ts"), "utf8");
  const body = spec.slice(spec.indexOf("export interface VideoManagerType"));
  const wanted = [...body.matchAll(/^ {2}(\w+)\??:/gm)].map((match) => match[1]);
  const manager = createVideoManager();
  assert.deepEqual(
    wanted.filter((name) => typeof manager[name] !== "function"),
    [],
  );
  assert.deepEqual(
    Object.keys(manager).filter((name) => !wanted.includes(name)),
    [],
  );
});

test("runs commands on the player registered for the tag", async () => {
  const player = fakePlayer();
  registerPlayer(3, player);
  const manager = createVideoManager();
  manager.seekCmd(3, 30, 0);
  manager.setPlayerPauseStateCmd(3, true);
  manager.setPlayerPauseStateCmd(3, false);
  manager.setVolumeCmd(3, 0);
  manager.setSourceCmd(3, { uri: "https://cdn.invalid/a.m3u8" });
  manager.setSourceCmd(3, undefined);
  assert.deepEqual(player.calls, [
    ["seek", 30, 0],
    ["setPaused", true],
    ["setPaused", false],
    ["setVolume", 0],
    ["setSource", { uri: "https://cdn.invalid/a.m3u8" }],
    ["setSource", undefined],
  ]);
  assert.equal(await manager.getCurrentPosition(3), 12.5);
  assert.deepEqual(warnings, []);
});

test("keeps players apart by tag", () => {
  const first = fakePlayer();
  const second = fakePlayer();
  registerPlayer(1, first);
  registerPlayer(2, second);
  createVideoManager().seekCmd(2, 5);
  assert.deepEqual(first.calls, []);
  assert.deepEqual(second.calls, [["seek", 5, undefined]]);
});

test("a command for a tag nobody owns does nothing, says so once, and does not throw", () => {
  const manager = createVideoManager();
  manager.seekCmd(99, 1);
  manager.seekCmd(99, 2);
  manager.setPlayerPauseStateCmd(99, true);
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /seek ignored/);
});

test("getCurrentPosition for a tag nobody owns rejects", async () => {
  await assert.rejects(createVideoManager().getCurrentPosition(99), /No video is mounted/);
});

test("commands Roku cannot do change nothing and warn once", async () => {
  const player = fakePlayer();
  registerPlayer(3, player);
  const manager = createVideoManager();
  for (let round = 0; round < 2; round++) {
    manager.setFullScreenCmd(3, true);
    manager.enterPictureInPictureCmd(3);
    manager.exitPictureInPictureCmd(3);
    manager.setLicenseResultCmd(3, "x", "https://license.invalid");
    manager.setLicenseResultErrorCmd(3, "failed", "https://license.invalid");
  }
  assert.deepEqual(player.calls, []);
  // One warning each for full screen, picture in picture and DRM, however often they are called.
  assert.equal(warnings.length, 3);
});

test("save rejects because Roku cannot save a stream", async () => {
  await assert.rejects(createVideoManager().save(3, {}), /cannot save/);
});
