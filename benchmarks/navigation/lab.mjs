import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import {
  captureRokuDiagnostics,
  createRokuDeviceClient,
  parseActiveApp,
  parseMediaPlayer,
} from "../../build/device.mjs";
import { holdDeviceLock } from "./deviceLock.mjs";

const hash = (bytes, algorithm = "sha256") => createHash(algorithm).update(bytes).digest("hex");

export function identify(path) {
  const bytes = readFileSync(path);
  const manifest = execFileSync("unzip", ["-p", path, "manifest"], { encoding: "utf8" });
  const title = /^title=(.+)$/m.exec(manifest)?.[1]?.trim();
  assert.ok(title, "Missing title in ZIP manifest");
  return {
    bytes,
    title,
    md5: hash(bytes, "md5"),
    sha256: hash(bytes),
    instantResume: /^sdk_instant_resume\s*=\s*1\s*$/m.test(manifest),
  };
}

/**
 * The channel a lab leaves installed between runs. Home suspends an instant-resume
 * channel instead of closing it, and a sideload over a suspended channel can leave the
 * Roku unable to start anything until someone power-cycles it.
 */
export function assertRestingChannel(channel) {
  assert.ok(
    !channel.instantResume,
    `The rollback ZIP (${channel.title}) uses instant resume. Use a channel without it, ` +
      "such as the lab idle channel from `node benchmarks/idle/build.mjs`.",
  );
}

export function installed(html, expected) {
  const plain = html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ");
  const explicit =
    /Currently Installed Application:\s*([a-f\d]{32})\s+zip file[^()]*\(([\d,]+) bytes\)/i.exec(
      plain,
    );
  if (explicit)
    return (
      explicit[1].toLowerCase() === expected.md5 &&
      Number(explicit[2].replaceAll(",", "")) === expected.bytes.length
    );
  // Other firmware renders the installed values as adjacent table cells.
  const digestValues = plain.match(/\b[a-f\d]{32}\b/gi) ?? [];
  if (
    new Set(digestValues.map((value) => value.toLowerCase())).size !== 1 ||
    digestValues[0]?.toLowerCase() !== expected.md5
  )
    return false;
  const normalized = plain.replace(/\d[\d,]*/g, (value) => value.replaceAll(",", ""));
  return new RegExp("\\b" + expected.bytes.length + "\\b").test(normalized);
}

/**
 * A batch keeps the fixtures it installs between launches instead of restoring the
 * rollback ZIP after each one: every restoration is a sideload and a cold start of
 * the rollback channel, and pressing Home on an instant-resume rollback suspends it,
 * which a following sideload can turn into a device that starts nothing until a
 * reboot. The state file names the rollback and each ZIP the batch installed, so a
 * later launch accepts them as the installed channel. `lab.mjs restore` ends it.
 */
/**
 * Journeys that record a Perfetto trace of their launches. Enabling tracing for a channel
 * lasts until the Roku reboots (there is no ECP request that turns it off), and with
 * tracing enabled and nothing reading it, the seventh launch never runs Main: the Roku
 * stops starting channels until a reboot (results/2026-11-28-yoga2). Tracing is enabled
 * only for these.
 */
export function recordsTrace(scenario) {
  return (
    [
      "warm",
      "warm-fields",
      "reversal",
      "scrolling",
      "holdout-timing",
      "holdout-fields",
      "holdout-startup",
    ].includes(scenario) || scenario.startsWith("deep-")
  );
}

/** Options the runner itself handles; suite.py rejects any it does not know. */
const runnerOptions = [
  "--batch",
  "--restore-dev",
  "--reboot-before",
  "--home-before-launch",
  "--cpu-profile",
  "--heap-snapshot",
  "--capture-settled",
];
export function journeyArgs(extra) {
  return extra.filter((arg) => !runnerOptions.includes(arg) && !arg.startsWith("--recover-run="));
}

export function batchStatePath(directory, serial) {
  assert.match(serial, /^[\da-z-]{8,128}$/i);
  return join(directory, hash(serial.toLowerCase()) + ".batch.json");
}
export function readBatchState(path) {
  try {
    const state = JSON.parse(readFileSync(path, "utf8"));
    return typeof state?.rollbackSha256 === "string" && Array.isArray(state.installed)
      ? state
      : undefined;
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
}
export function recordBatchInstall(path, rollback, fixture) {
  const previous = readBatchState(path);
  const state =
    previous?.rollbackSha256 === rollback.sha256
      ? previous
      : { rollbackSha256: rollback.sha256, installed: [] };
  if (!state.installed.some((entry) => entry.sha256 === fixture.sha256))
    state.installed.push({
      sha256: fixture.sha256,
      md5: fixture.md5,
      size: fixture.bytes.length,
      title: fixture.title,
    });
  writeFileSync(path, JSON.stringify(state), { mode: 0o600 });
  return state;
}
/** The batch entry the installer page shows, if the batch installed it. */
export function batchInstalled(state, html, rollback) {
  if (!state || state.rollbackSha256 !== rollback.sha256) return undefined;
  return state.installed.find((entry) =>
    installed(html, { md5: entry.md5, bytes: { length: entry.size } }),
  );
}

export function leasePath(directory, serial) {
  assert.match(serial, /^[\da-z-]{8,128}$/i);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stat = lstatSync(directory);
  assert.ok(
    stat.isDirectory() && (!process.getuid || stat.uid === process.getuid()),
    "Unsafe lease directory",
  );
  return join(directory, hash(serial.toLowerCase()) + ".lock");
}

function removeOwnedFile(path, value) {
  assert.equal(readFileSync(path, "utf8"), value, "Device lease ownership changed");
  unlinkSync(path);
}

export function lease(directory, serial) {
  const path = leasePath(directory, serial);
  const value = JSON.stringify({
    runId: randomUUID(),
    pid: process.pid,
    started: new Date().toISOString(),
  });
  writeFileSync(path, value, { flag: "wx", mode: 0o600 });
  return () => removeOwnedFile(path, value);
}

export function recoverLease(directory, serial, runId) {
  const path = leasePath(directory, serial);
  const stat = lstatSync(path);
  assert.ok(
    stat.isFile() && (!process.getuid || stat.uid === process.getuid()),
    "Unsafe device lease",
  );
  const value = readFileSync(path, "utf8");
  const owner = JSON.parse(value);
  assert.equal(owner.runId, runId, "Refusing to recover a different device lease");
  assert.ok(
    typeof owner.started === "string" && Number.isInteger(owner.pid) && owner.pid > 1,
    "The retained lease was not created by the navigation lab",
  );
  assert.throws(
    () => process.kill(owner.pid, 0),
    { code: "ESRCH" },
    "The prior owner is still running",
  );
  const recoveryPath = path + ".recovering";
  const token = randomUUID();
  writeFileSync(recoveryPath, token, { flag: "wx", mode: 0o600 });
  try {
    assert.equal(readFileSync(path, "utf8"), value, "Device lease ownership changed");
  } catch (error) {
    removeOwnedFile(recoveryPath, token);
    throw error;
  }
  return (restored) => {
    try {
      if (restored) removeOwnedFile(path, value);
    } finally {
      removeOwnedFile(recoveryPath, token);
    }
  };
}

async function until(operation, timeout = 30000) {
  const deadline = Date.now() + timeout;
  let last;
  do {
    try {
      if (await operation()) return;
    } catch (error) {
      last = error;
    }
    await wait(300);
  } while (Date.now() < deadline);
  throw Error("Device state did not settle", { cause: last });
}

async function main() {
  const args = process.argv.slice(2);
  // `lab.mjs restore ROLLBACK_ZIP NEW_OUTPUT` reinstalls the rollback once and ends a batch.
  const restoreOnly = args[0] === "restore";
  const [scenario, renderer, zip, rollback, output, ...extra] = restoreOnly
    ? ["restore", "react", args[1], args[1], args[2], ...args.slice(3)]
    : args;
  const batch = extra.includes("--batch");
  const restoreDev = extra.includes("--restore-dev");
  const recoverOption = extra.find((option) => option.startsWith("--recover-run="));
  const recoverRun = recoverOption?.slice("--recover-run=".length);
  if (recoverOption) {
    assert.match(recoverRun, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
    assert.ok(restoreDev, "Recovery requires --restore-dev");
  }
  const homeBeforeLaunch = extra.includes("--home-before-launch");
  const captureCpuProfile = extra.includes("--cpu-profile");
  const captureHeap = extra.includes("--heap-snapshot");
  const captureSettled = extra.includes("--capture-settled");
  assert.ok(
    !captureCpuProfile || ["warm", "holdout-startup", "holdout-timing"].includes(scenario),
    "--cpu-profile applies to warm shelf and holdout timing or startup replays",
  );
  assert.ok(!captureHeap || scenario === "catalog", "--heap-snapshot applies to catalog replays");
  const host = process.env.ROKU_BENCHMARK_HOST,
    directory = process.env.ROKU_LEASE_DIR;
  assert.ok(
    host && directory && output,
    "Usage: set ROKU_BENCHMARK_HOST and ROKU_LEASE_DIR, then run lab.mjs SCENARIO react|solid ZIP ORIGINAL_ZIP NEW_OUTPUT [--batch] [suite options], and after a batch lab.mjs restore ORIGINAL_ZIP NEW_OUTPUT",
  );
  // Validate the journey before touching a device.
  const suite = join(import.meta.dirname, "suite.py");
  const choices = restoreOnly
    ? "{warm,restore}"
    : execFileSync("python3", [suite, "device", "--help"], { encoding: "utf8" });
  assert.ok(
    restoreOnly ||
      choices
        .match(/\{warm[^}]+\}/)?.[0]
        .slice(1, -1)
        .split(",")
        .includes(scenario),
    "Unknown journey",
  );
  assert.ok(["react", "solid"].includes(renderer), "Unknown renderer");
  const fixture = identify(resolve(zip)),
    original = identify(resolve(rollback));
  assertRestingChannel(original);
  const client = createRokuDeviceClient({ host });
  const sdkEntry = createRequire(import.meta.url).resolve("@roku-sdk/tooling");
  const sdkRequire = createRequire(sdkEntry);
  for (const loader of ["tsx/cjs/api", "tsx/esm/api"])
    (await import(pathToFileURL(sdkRequire.resolve(loader)))).register();
  const sdk = pathToFileURL(sdkEntry);
  const { resolveTargetDevice } = await import(new URL("./tooling-utils/devices-store.ts", sdk));
  const { RokuDevice } = await import(new URL("./tooling-utils/roku-device.ts", sdk));
  const target = await resolveTargetDevice({
    cwd: process.cwd(),
    deviceSelector: host,
    requirePassword: true,
    password: process.env.ROKU_DEV_PASSWORD,
  });
  const installer = new RokuDevice(host, target.password);
  const facts = await client.query("device-info");
  const serial = /<serial-number>([^<]+)<\/serial-number>/i.exec(facts)?.[1];
  const batchPath = batchStatePath(directory, serial);
  const folder = resolve(output);
  mkdirSync(folder, { mode: 0o700 });
  const save = (name, content) =>
    writeFileSync(join(folder, name), content, { flag: "wx", mode: 0o600 });
  const release = recoverRun
    ? recoverLease(directory, serial, recoverRun)
    : lease(directory, serial);
  let profiler;
  const matches = async (want) =>
    installed(await (await installer.fetchRoute("plugin_install")).text(), want);
  const active = async () => parseActiveApp(await client.query("active-app"));
  const home = async () => /<app\b[^>]*\btype="home"/i.test(await client.query("active-app"));
  const idle = async () =>
    ["close", "none"].includes(parseMediaPlayer(await client.query("media-player")).state);
  /** Installs `want` unless it is already installed; true when it uploaded. */
  const put = async (want) => {
    let uploaded = false;
    if (!(await matches(want))) {
      uploaded = true;
      // Never replace a running channel.
      await stopChannel();
      const form = new FormData();
      form.append("archive", new Blob([want.bytes], { type: "application/zip" }), "fixture.zip");
      form.append("mysubmit", "Install");
      form.append("passwd", "");
      // The installer can close the upload response as it restarts the channel.
      try {
        await (await installer._invokeRoku(form)).text();
      } catch (error) {
        await until(() => matches(want)).catch(() => {
          throw error;
        });
      }
    }
    await until(() => matches(want));
    // The installer launches what it installed.
    if (uploaded) started();
    return uploaded;
  };
  const foreground = async (want) => {
    const state = await active();
    return state.id === "dev" && state.name === want.title;
  };
  async function transition(label, command, observed) {
    try {
      await command();
    } catch (error) {
      console.error(label + " acknowledgement: " + error.name);
    }
    try {
      await until(observed, 40000);
    } catch (error) {
      throw Error(label + " state did not settle", { cause: error });
    }
  }
  // A launch or close that reaches the device while a developer channel is still
  // starting, or is still being ended, can leave the Ultra unable to start any channel
  // until a reboot (results/2026-11-28-stability). So a sideload waits for the
  // installer's own launch to draw, and a close waits for the channel to leave the
  // foreground and the device to settle before anything else is sent.
  const drawnNow = async () =>
    /<(?:RenderableNode|Scene|Label|Rectangle|Poster)\b/.test(await client.query("app-ui"));
  const settleInstallerLaunch = async (want) => {
    await until(async () => (await foreground(want)) && (await drawnNow()), 45000).catch(() =>
      console.error("Installer launch did not draw within 45 s"),
    );
  };
  // A channel this run started (its own launch or the installer's) is never closed or
  // replaced before it has had time to finish starting: closing a channel that is still
  // starting ends in a system kill, after which the Roku can stop starting channels.
  let startedAt = 0;
  const minimumAgeMs = 8000;
  const started = () => {
    startedAt = Date.now();
  };
  const stopChannel = async () => {
    const inactive = async () =>
      /<(?:state|channel-state)>\s*inactive\s*<\//i.test(await client.query("app-state/dev"));
    if (!(await inactive())) {
      const age = Date.now() - startedAt;
      if (age < minimumAgeMs) await wait(minimumAgeMs - age);
      // Back is the channel's own exit (Main returns in about 0.3 s). ECP exit-app ends in
      // a forced teardown about 5 s later, and a sideload or launch during that teardown
      // can leave the Roku unable to start channels, so it is the fallback and is waited out.
      for (let press = 0; press < 3 && !(await inactive()); press++) {
        await client.keypress("Back").catch(() => {});
        await until(inactive, 3000).catch(() => {});
      }
      if (!(await inactive())) {
        const sent = Date.now();
        await transition("Developer channel termination", () => client.terminate(), inactive);
        if (Date.now() - sent < 6000) await wait(6000 - (Date.now() - sent));
      }
      await until(async () => (await active()).id !== "dev", 20000).catch(() => {});
      // A relaunch 1.7 s after a clean exit once left the Roku unable to start channels.
      await wait(4000);
    }
  };
  let touched = false,
    restored = false,
    // The journey and its captures completed; a batch keeps the fixture installed.
    batchDone = false,
    child,
    interrupted = false,
    initial;
  const stop = () => {
    interrupted = true;
    if (child?.pid) {
      // Stop the Python replay, its Node runner and the SDK recorder together.
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch (error) {
        if (error.code !== "ESRCH") throw error;
      }
    }
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  try {
    const installerPage = await (await installer.fetchRoute("plugin_install")).text();
    const batchEntry = batchInstalled(readBatchState(batchPath), installerPage, original);
    assert.ok(
      // A restore puts the rollback back from whatever a lab run left installed.
      restoreOnly ||
        installed(installerPage, original) ||
        batchEntry ||
        (recoverRun && installed(installerPage, fixture)),
      recoverRun
        ? "Installed ZIP differs from the failed launch and rollback"
        : "Rollback ZIP differs from installed channel",
    );
    const initialXml = await client.query("active-app");
    // Home plays preview video when left idle; launching a channel stops it, so
    // only a channel's media session blocks a run.
    assert.ok(
      /<app\b[^>]*\btype="home"/i.test(initialXml) || (await idle()),
      "Device has an active media session",
    );
    initial = parseActiveApp(initialXml);
    assert.ok(
      initial.id === "dev" || /<app\b[^>]*\btype="home"/i.test(initialXml),
      "Use Home or the idle original developer channel",
    );
    if (initial.id === "dev")
      assert.ok(
        restoreOnly ||
          initial.name === original.title ||
          initial.name === batchEntry?.title ||
          (recoverRun && initial.name === fixture.title),
        "Unexpected foreground developer ZIP",
      );
    if (interrupted) throw Error("Interrupted");
    touched = true;
    if (recoverRun) return;
    // The finally block reinstalls the rollback and closes it.
    if (restoreOnly) return;
    if (extra.includes("--reboot-before")) {
      const uptime = (xml) => Number(/<uptime>(\d+)<\/uptime>/.exec(xml)?.[1]);
      const previous = uptime(facts);
      assert.ok(Number.isFinite(previous), "Device uptime missing");
      const rk = resolve(import.meta.dirname, "../../node_modules/.bin/rk");
      execFileSync(rk, ["device", "reboot", host, "--local", "--json"], {
        stdio: "pipe",
        timeout: 25000,
      });
      await until(async () => uptime(await client.query("device-info")) < previous, 180000);
      await until(() => matches(original), 60000);
      save("reboot.json", JSON.stringify({ confirmed: true }));
    }
    const toolIndex = extra.indexOf("--rk");
    if (toolIndex !== -1 && recordsTrace(scenario)) {
      assert.ok(extra[toolIndex + 1], "Missing rk executable");
      // `rk perfetto enable` is this one ECP request; starting the CLI took seconds.
      const response = await fetch(`http://${host}:8060/perfetto/enable/dev`, {
        method: "POST",
        signal: AbortSignal.timeout(15000),
      });
      save("perfetto-enable.log", `POST /perfetto/enable/dev ${response.status}\n`);
      assert.ok(response.ok, "Perfetto tracing could not be enabled");
    }
    if (homeBeforeLaunch && !(await home()))
      await transition("Home before fixture installation", () => client.keypress("Home"), home);
    await stopChannel();
    const uploaded = await put(fixture);
    console.log(uploaded ? "Fixture installation verified" : "Fixture already installed");
    // Only an upload makes the installer launch the channel.
    if (uploaded) await settleInstallerLaunch(fixture);
    if (homeBeforeLaunch && !(await home()))
      await transition("Home after fixture installation", () => client.keypress("Home"), home);
    await stopChannel();
    const diagnostics =
      process.env.ROKU_STARTUP_DIAGNOSTICS === "1" ? captureRokuDiagnostics(host) : null;
    let lastTree;
    let startupLaunchNs;
    try {
      if (diagnostics) await diagnostics.ready;
      if (scenario === "holdout-startup") startupLaunchNs = process.hrtime.bigint().toString();
      await transition(
        "Fresh launch",
        () => (started(), client.launch()),
        () => foreground(fixture),
      );
      await until(async () => {
        lastTree = await client.query("app-ui");
        return /<(?:RenderableNode|Scene|Label|Rectangle)\b/.test(lastTree);
      });
    } finally {
      if (lastTree) save("startup.xml", lastTree);
      if (diagnostics) {
        diagnostics.close();
        save("startup-log.json", JSON.stringify(diagnostics.snapshot()));
      }
    }
    const receipt = join(folder, "installer.txt");
    save(
      "installer.txt",
      "Currently Installed Application: " +
        fixture.md5 +
        " zip file (" +
        fixture.bytes.length +
        " bytes)\n",
    );
    save(
      "identity.json",
      JSON.stringify({
        sha256: fixture.sha256,
        rollbackSha256: original.sha256,
        model: /<model-number>([^<]+)/.exec(facts)?.[1],
        firmware: /<software-version>([^<]+)/.exec(facts)?.[1],
      }),
    );
    if (interrupted) throw Error("Interrupted");
    async function attachInspector() {
      const { CdpSession } = await import(new URL("./server/services/cdp-session-manager.ts", sdk));
      profiler = new CdpSession({
        sessionId: "navigation-hermes",
        projectRoot: process.cwd(),
        deviceIp: host,
        port: 9999,
        connectionMode: "manual",
        createdAt: Date.now(),
        attached: true,
      });
      await profiler.initialize();
    }
    let profile;
    if (captureCpuProfile) {
      await attachInspector();
      profile = await profiler.startCpuProfile({
        samplingHz: 1000,
        streamIntervalMs: 30000,
        stopTimeoutMs: 15000,
        outputPath: join(folder, "focus.cpuprofile"),
      });
      save("profile-start.json", JSON.stringify(profile));
    }
    const screenshots =
      scenario === "clipping" ||
      scenario === "adapters" ||
      (scenario === "catalog" && process.env.ROKU_CATALOG_SCREENSHOTS === "1");
    child = spawn(
      "python3",
      [
        suite,
        "device",
        scenario,
        renderer,
        resolve(zip),
        receipt,
        join(folder, "journey"),
        ...journeyArgs(extra),
      ],
      {
        stdio: "inherit",
        detached: true,
        ...((startupLaunchNs || screenshots) && {
          env: {
            ...process.env,
            ...(startupLaunchNs && { ROKU_HOLDOUT_STARTUP_LAUNCH_NS: startupLaunchNs }),
            // Only pass installer credentials when capturing device images.
            ...(screenshots && {
              ROKU_DEV_PASSWORD: target.password,
            }),
          },
        }),
      },
    );
    const code = await new Promise((res, rej) => {
      child.once("error", rej);
      child.once("close", res);
    });
    if (profile) {
      const capture = await profiler.stopCpuProfile(profile.captureId);
      save("profile-finished.json", JSON.stringify(capture));
    }
    assert.equal(code, 0, "Journey failed");
    if (captureSettled && !interrupted) {
      // This is a separate appearance observation. The native replay can settle
      // before the installer returns a capture with the same rendered state.
      const attempts = join(folder, "capture-attempts");
      mkdirSync(attempts, { mode: 0o700 });
      let previous;
      let count = 0;
      await until(async () => {
        assert.ok(await foreground(fixture), "Fixture left the foreground before capture");
        const { data, format } = await client.screenshot(target.password);
        const tree = await client.query("app-ui");
        assert.ok(await foreground(fixture), "Fixture left the foreground during capture");
        const attempt = ++count;
        save(join("capture-attempts", `${attempt}.${format}`), data);
        save(join("capture-attempts", `${attempt}.xml`), tree);
        const stable =
          previous?.format === format && previous.tree === tree && previous.data.equals(data);
        previous = { data, format, tree };
        return stable;
      }, 10000);
      const { data, format, tree } = previous;
      const file = "settled." + format;
      save(file, data);
      save("settled.xml", tree);
      save(
        "settled-capture.json",
        JSON.stringify({
          observedAt: new Date().toISOString(),
          fixtureSha256: fixture.sha256,
          file,
          bytes: data.length,
          screenshotSha256: hash(data),
          nativeTreeSha256: hash(tree),
          consecutiveIdenticalCaptures: 2,
          attempts: count,
        }),
      );
    }
    if (captureHeap && !interrupted) {
      async function captureInventory(stage) {
        for (const path of ["app-ui", "chanperf", "sgnodes/all", "sgnodes/roots"]) {
          const resource = path.replaceAll("/", "-");
          const query = path.startsWith("sgnodes/") ? path + "?count_only=true&sizes=true" : path;
          save(stage + "-" + resource + ".xml", await client.query(query));
        }
      }
      await captureInventory("before-inspector");
      await attachInspector();
      await captureInventory("before-heap");
      try {
        const snapshot = await profiler.takeHeapSnapshot({
          outputPath: join(folder, "catalog.heapsnapshot"),
        });
        save("heap-finished.json", JSON.stringify(snapshot));
      } finally {
        await captureInventory("after-heap");
      }
    }
    batchDone = !interrupted;
  } finally {
    try {
      await profiler?.end().catch((error) => console.error("CPU profiler cleanup:", error.message));
      if (touched && batch && batchDone) {
        // Leave the fixture installed and closed for the batch's next launch.
        await stopChannel();
        await until(idle);
        recordBatchInstall(batchPath, original, fixture);
        save(
          "restoration.json",
          JSON.stringify({ batch: true, installed: fixture.sha256, foreground: "home" }),
        );
        restored = true;
      } else if (touched) {
        if (await put(original)) await settleInstallerLaunch(original);
        if (initial.id === "dev" || restoreDev) {
          if (!(await foreground(original)))
            await transition(
              "Rollback launch",
              () => (started(), client.launch()),
              () => foreground(original),
            );
          await until(() => foreground(original));
        } else {
          // Home would suspend an instant-resume rollback; a later sideload over a
          // suspended channel could stop the device starting anything.
          await stopChannel();
        }
        await until(idle);
        if (restoreOnly) rmSync(batchPath, { force: true });
        save(
          "restoration.json",
          JSON.stringify({
            sha256: original.sha256,
            installed: true,
            foreground: initial.id === "dev" || restoreDev ? "rollback" : "home",
            playbackClosed: true,
          }),
        );
        restored = true;
      }
    } finally {
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
      if (recoverRun) release(restored);
      else if (!touched || restored) release();
      if ((touched || recoverRun) && !restored)
        console.error("Restoration unverified. The device lease is retained for recovery.");
    }
  }
}

if (import.meta.main) {
  const locked = await holdDeviceLock();
  if (locked === undefined) await main();
  else process.exitCode = locked;
}
