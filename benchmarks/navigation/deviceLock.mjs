// An optional lock shared with other tools that drive the same Roku.
//
// The per-device lease (lab.mjs `lease`) stops two lab jobs from using one device. A
// machine can also have other tools that use the device (a sideload script, a job
// queue). `RNR_DEVICE_LOCK=/path/to/file` names a lock file that every one of them takes
// with the same OS file lock (`lockf` on macOS and BSD, `flock` from util-linux), so
// whichever starts second waits for the first. The lock is released by the OS when the
// holder exits, even if it crashes.
//
// Without a configured lock nothing changes. The lab commands call `holdDeviceLock()`
// first thing: it runs the same command again under the lock and resolves with its exit
// status, or resolves with `undefined` when the caller already holds the lock (or none is
// configured) and should simply continue.
//
// Configure the lock with, in order:
//   RNR_DEVICE_LOCK                  the lock file
//   <ROKU_LEASE_DIR>/external-lock   a file whose first line is the lock file
//                                    (default directory ~/.roku-leases)
// A parent that already holds the lock sets RNR_DEVICE_LOCK_HELD to the same path, so the
// command it starts does not wait for its own parent.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

/** Exit status the lock tools use when the lock is busy and they were told not to wait. */
const BUSY = 75;

/** The configured lock file, or undefined. */
export function deviceLockPath(env = process.env) {
  if (env.RNR_DEVICE_LOCK) return resolve(env.RNR_DEVICE_LOCK);
  const pointer = join(env.ROKU_LEASE_DIR || join(homedir(), ".roku-leases"), "external-lock");
  if (!existsSync(pointer)) return undefined;
  const line = readFileSync(pointer, "utf8").split("\n", 1)[0].trim();
  return line ? resolve(line) : undefined;
}

/** True when this process was started by a holder of the configured lock. */
export function deviceLockHeld(env = process.env) {
  const path = deviceLockPath(env);
  return (
    Boolean(path) && Boolean(env.RNR_DEVICE_LOCK_HELD) && resolve(env.RNR_DEVICE_LOCK_HELD) === path
  );
}

/** The lock tools to try, in order: (file, wait) to a command prefix. */
const tools = [
  (file, wait) => ["lockf", "-k", ...(wait ? [] : ["-s", "-t", "0"]), file],
  (file, wait) => ["flock", ...(wait ? [] : ["-n", "-E", String(BUSY)]), file],
];

function runUnder(prefix, command, args, env) {
  return new Promise((done, fail) => {
    const child = spawn(prefix[0], [...prefix.slice(1), command, ...args], {
      env,
      stdio: "inherit",
    });
    const forward = (signal) => child.kill(signal);
    const signals = ["SIGINT", "SIGTERM", "SIGHUP"];
    for (const signal of signals) process.on(signal, forward);
    const finish = () => signals.forEach((signal) => process.off(signal, forward));
    child.on("error", (error) => (finish(), fail(error)));
    child.on("close", (status, signal) => (finish(), done(status ?? (signal ? 128 : 1))));
  });
}

/**
 * Take the configured device lock for the rest of this command by running the command
 * again under it. Resolves with the command's exit status, or `undefined` when the caller
 * should carry on in this process (no lock configured, or already held).
 */
export async function holdDeviceLock({
  env = process.env,
  argv = process.argv,
  execArgv = process.execArgv,
  execPath = process.execPath,
  log = (line) => console.error(line),
} = {}) {
  const file = deviceLockPath(env);
  if (!file || deviceLockHeld(env)) return undefined;
  mkdirSync(dirname(file), { recursive: true });
  const childEnv = { ...env, RNR_DEVICE_LOCK: file, RNR_DEVICE_LOCK_HELD: file };
  const command = [...execArgv, ...argv.slice(1)];
  for (const tool of tools) {
    try {
      let status = await runUnder(tool(file, false), execPath, command, childEnv);
      if (status === BUSY) {
        log(`Waiting for the device lock ${file} (another job is using the Roku)`);
        status = await runUnder(tool(file, true), execPath, command, childEnv);
      }
      return status;
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  throw Error(`RNR_DEVICE_LOCK needs lockf or flock on the PATH to lock ${file}`);
}
