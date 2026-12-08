import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import test from "node:test";
import {
  deviceLockHeld,
  deviceLockPath,
  holdDeviceLock,
} from "../benchmarks/navigation/deviceLock.mjs";

const fixture = join(import.meta.dirname, "device-lock-fixture.mjs");
const hasTool = ["lockf", "flock"].some((tool) => spawnSync(tool, ["-h"]).error === undefined);
const lockTest = hasTool ? test : test.skip;

function folder() {
  const directory = mkdtempSync(join(tmpdir(), "rnr-device-lock-"));
  return {
    directory,
    lock: join(directory, "locks", "device.lock"),
    clean: () => rmSync(directory, { recursive: true, force: true }),
  };
}

/** Run the fixture; it prints `ran`, then (with HOLD=1) waits for stdin to close. */
function startFixture(env, extra = {}) {
  const child = spawn(process.execPath, [fixture], {
    env: { ...process.env, ROKU_LEASE_DIR: "/nonexistent", ...env, ...extra },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const out = { text: "", err: "" };
  child.stdout.on("data", (chunk) => (out.text += chunk));
  child.stderr.on("data", (chunk) => (out.err += chunk));
  const exited = new Promise((done) => child.on("close", (status) => done(status)));
  return { child, out, exited };
}

async function until(condition, label) {
  for (let i = 0; i < 100; i++) {
    if (condition()) return;
    await sleep(50);
  }
  assert.fail(`Timed out waiting for ${label}`);
}

/** Take `lock` the way `heavy` does: lockf or flock around a command that waits on stdin. */
function startHolder(lock) {
  mkdirSync(join(lock, ".."), { recursive: true });
  const script = "echo held; read line";
  const [program, ...args] = spawnSync("lockf", ["-h"]).error
    ? ["flock", lock, "sh", "-c", script]
    : ["lockf", "-k", lock, "sh", "-c", script];
  const child = spawn(program, args, { stdio: ["pipe", "pipe", "inherit"] });
  const out = { text: "" };
  child.stdout.on("data", (chunk) => (out.text += chunk));
  const exited = new Promise((done) => child.on("close", done));
  return { child, out, exited, release: () => child.stdin.end() };
}

/** A non-blocking attempt, like heavy's polling: true when the lock was free. */
function tryLock(lock) {
  const program = spawnSync("lockf", ["-h"]).error
    ? ["flock", "-n", lock, "true"]
    : ["lockf", "-k", "-s", "-t", "0", lock, "true"];
  return spawnSync(program[0], program.slice(1)).status === 0;
}

test("no configured lock, or a lock the parent holds, runs in place", async () => {
  const { directory, lock, clean } = folder();
  try {
    const env = { ROKU_LEASE_DIR: directory };
    assert.equal(deviceLockPath(env), undefined);
    assert.equal(await holdDeviceLock({ env }), undefined);
    const held = { ...env, RNR_DEVICE_LOCK: lock, RNR_DEVICE_LOCK_HELD: lock };
    assert.equal(deviceLockHeld(held), true);
    assert.equal(await holdDeviceLock({ env: held }), undefined);
    // A different lock held by a parent does not count.
    assert.equal(deviceLockHeld({ ...held, RNR_DEVICE_LOCK_HELD: lock + "2" }), false);
  } finally {
    clean();
  }
});

test("the lock file comes from RNR_DEVICE_LOCK, then from the lease directory", () => {
  const { directory, lock, clean } = folder();
  try {
    writeFileSync(join(directory, "external-lock"), `${lock}\nignored\n`);
    assert.equal(deviceLockPath({ ROKU_LEASE_DIR: directory }), lock);
    assert.equal(
      deviceLockPath({ ROKU_LEASE_DIR: directory, RNR_DEVICE_LOCK: join(directory, "x") }),
      join(directory, "x"),
    );
  } finally {
    clean();
  }
});

lockTest(
  "a job waits for a holder of the lock file, then runs and passes its status on",
  async () => {
    const { lock, clean } = folder();
    const holder = startHolder(lock);
    try {
      await until(() => holder.out.text.includes("held"), "the holder");
      const job = startFixture({ RNR_DEVICE_LOCK: lock }, { EXIT: "3" });
      await until(() => job.out.err.includes("Waiting for the device lock"), "the wait notice");
      await sleep(500);
      assert.equal(job.out.text, "", "the job must not run while the lock is held");
      holder.release();
      assert.equal(await job.exited, 3);
      assert.match(job.out.text, /^ran held=1$/m);
      await holder.exited;
    } finally {
      holder.release();
      clean();
    }
  },
);

lockTest("a running job holds the lock file against another holder", async () => {
  const { lock, clean } = folder();
  const job = startFixture({ RNR_DEVICE_LOCK: lock }, { HOLD: "1" });
  try {
    await until(() => job.out.text.includes("ran"), "the job");
    assert.equal(tryLock(lock), false, "another tool must not get the lock while the job runs");
    // A second job waits as well.
    const second = startFixture({ RNR_DEVICE_LOCK: lock });
    await until(() => second.out.err.includes("Waiting for the device lock"), "the wait notice");
    assert.equal(second.out.text, "");
    job.child.stdin.end();
    assert.equal(await job.exited, 0);
    assert.equal(await second.exited, 0);
    assert.equal(tryLock(lock), true, "the lock is released when the jobs end");
  } finally {
    job.child.stdin.end();
    clean();
  }
});

lockTest("a job started by the holder does not wait for its own parent", async () => {
  const { lock, clean } = folder();
  const holder = startHolder(lock);
  try {
    await until(() => holder.out.text.includes("held"), "the holder");
    const job = startFixture({ RNR_DEVICE_LOCK: lock, RNR_DEVICE_LOCK_HELD: lock });
    assert.equal(await job.exited, 0);
    assert.match(job.out.text, /^ran held=1$/m);
  } finally {
    holder.release();
    clean();
  }
});
