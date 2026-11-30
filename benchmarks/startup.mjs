// node benchmarks/startup.mjs OUT_DIR LAUNCHES label=channel.zip [label=channel.zip ...]
//   [--blocks=2] [--dwell=3] [--budget=label:MS ...]
//
// Cold-start comparison on one Roku. Each block installs each ZIP once, then launches it
// LAUNCHES times from Home and closes it with Back, so every launch is the start a viewer
// gets. The device console (port 8085, one client) is recorded whole, and each launch is
// read from it: Roku's AppLaunchChainComplete and AppLaunchComplete beacons, the time from
// `Main` to RNR_HOST_READY (after the first React commit), and the host's startup phases
// when the build has them (RNR_T markers). Blocks alternate the ZIPs so drift during the
// run affects them alike. Writes launches.jsonl, console.log and summary.json.
// A budget fails the run (exit 1) when that label's median from `Main` to host
// ready is over MS or any of its launches froze; budgets.json records each.
//
// Needs ROKU_HOST, ROKU_DEV_PASSWORD and ROKU_LEASE_DIR (see benchmarks/navigation/lab.mjs).
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { createRokuDeviceClient, parseActiveApp } from "../build/device.mjs";
import { reboot as rebootDevice } from "./navigation/deviceHealth.mjs";
import { identify, installed, lease } from "./navigation/lab.mjs";

/** Reads one launch's measurements from console lines that follow its launch request. */
export function readLaunch(lines) {
  const result = { marks: {} };
  for (const { t, text } of lines) {
    let match;
    if (result.mainAt === undefined && /------ Running dev '.*' main/.test(text)) result.mainAt = t;
    else if (
      (match = /sdkl \[beacon\.signal\] \|AppLaunchChainComplete -+> Duration\((\d+) ms/.exec(text))
    )
      result.chainMs ??= Number(match[1]);
    else if (
      (match = /sdkl \[beacon\.signal\] \|AppLaunchComplete -+> Duration\((\d+) ms/.exec(text))
    )
      result.launchCompleteMs ??= Number(match[1]);
    else if (text.includes("RNR_HOST_READY") && result.readyAt === undefined) result.readyAt = t;
    else if ((match = /RNR_T ([a-z0-9-]+) (\d+)/.exec(text)) && !(match[1] in result.marks))
      result.marks[match[1]] = Number(match[2]);
  }
  if (result.mainAt !== undefined && result.readyAt !== undefined)
    result.mainToReadyMs = result.readyAt - result.mainAt;
  const base = result.marks["host-create"];
  result.phases =
    base === undefined
      ? undefined
      : Object.fromEntries(Object.entries(result.marks).map(([name, at]) => [name, at - base]));
  return result;
}

/** Checks `label:ms` budgets against each label's median from Main to host ready. */
export function checkBudgets(summary, budgets) {
  return Object.fromEntries(
    budgets.map((spec) => {
      const [label, value] = spec.split(":");
      const budgetMs = Number(value);
      assert.ok(label && budgetMs > 0, `A budget is label:MS; got ${spec}`);
      const row = summary[label];
      return [
        label,
        {
          budgetMs,
          mainToReadyMs: row?.mainToReadyMs ?? null,
          frozen: row?.frozen ?? null,
          passed:
            row !== undefined &&
            row.frozen === 0 &&
            typeof row.mainToReadyMs === "number" &&
            row.mainToReadyMs <= budgetMs,
        },
      ];
    }),
  );
}

export function median(values) {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function summarize(launches) {
  const byLabel = {};
  for (const launch of launches) (byLabel[launch.label] ??= []).push(launch);
  return Object.fromEntries(
    Object.entries(byLabel).map(([label, list]) => {
      const ok = list.filter((launch) => !launch.frozen);
      const phases = {};
      for (const launch of ok)
        for (const [name, value] of Object.entries(launch.phases ?? {}))
          (phases[name] ??= []).push(value);
      return [
        label,
        {
          launches: list.length,
          frozen: list.length - ok.length,
          launchCompleteMs: median(ok.map((launch) => launch.launchCompleteMs)),
          chainMs: median(ok.map((launch) => launch.chainMs)),
          mainToReadyMs: median(ok.map((launch) => launch.mainToReadyMs)),
          phases: Object.keys(phases).length
            ? Object.fromEntries(
                Object.entries(phases).map(([name, values]) => [name, median(values)]),
              )
            : undefined,
        },
      ];
    }),
  );
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (name, fallback) =>
    Number(args.find((arg) => arg.startsWith(`--${name}=`))?.split("=")[1] ?? fallback);
  const [output, count, ...appArgs] = args.filter((arg) => !arg.startsWith("--"));
  const host = process.env.ROKU_HOST,
    password = process.env.ROKU_DEV_PASSWORD,
    directory = process.env.ROKU_LEASE_DIR;
  assert.ok(
    output && Number(count) > 0 && appArgs.length,
    "Usage: see the header of benchmarks/startup.mjs",
  );
  assert.ok(host && password && directory, "Set ROKU_HOST, ROKU_DEV_PASSWORD and ROKU_LEASE_DIR");
  // Relaunching 1.7 s after a clean Back exit once left the Roku unable to start
  // channels; launches are spaced by `gap` seconds after each exit.
  const blocks = flag("blocks", 2),
    dwell = flag("dwell", 3),
    gap = flag("gap", 8);
  const apps = appArgs.map((arg) => {
    const [label, zip] = arg.split("=");
    return { label, ...identify(resolve(zip)) };
  });
  const out = resolve(output);
  mkdirSync(out, { recursive: true });
  const client = createRokuDeviceClient({ host });
  const serial = /<serial-number>([^<]+)</.exec(await client.query("device-info"))?.[1];
  const release = lease(directory, serial);
  const started = performance.now();
  const now = () => Math.round(performance.now() - started);
  const lines = [];
  let buffer = "",
    socket;
  const openConsole = () => {
    socket = connect(8085, host);
    socket.on("data", (data) => {
      buffer += data.toString("utf8");
      let index;
      while ((index = buffer.indexOf("\n")) >= 0) {
        const text = buffer
          .slice(0, index)
          .replace(/\r$/, "")
          .replace(/\x1b\[[0-9;]*m/g, "");
        buffer = buffer.slice(index + 1);
        const line = { t: now(), text };
        lines.push(line);
        appendFileSync(join(out, "console.log"), `${line.t}\t${text}\n`);
      }
    });
    socket.on("error", () => {});
    socket.on("close", () => setTimeout(openConsole, 2000));
  };
  openConsole();
  const query = (path) => client.query(path).catch(() => "");
  const post = (path) =>
    fetch(`http://${host}:8060${path}`, {
      method: "POST",
      signal: AbortSignal.timeout(15000),
    }).catch((error) => ({ error: error.name }));
  const until = async (check, ms, step = 250) => {
    const begin = performance.now();
    while (performance.now() - begin < ms) {
      if (await check().catch(() => false)) return Math.round(performance.now() - begin);
      await sleep(step);
    }
    return null;
  };
  const home = async () => /type="home"/.test(await query("active-app"));
  const running = async () =>
    !/<(?:state|channel-state)>\s*inactive\s*</i.test(await query("app-state/dev"));
  const foreground = async (app) => {
    const active = parseActiveApp(await query("active-app"));
    return active.id === "dev" && active.name === app.title;
  };
  const drawn = async () =>
    /<(?:RenderableNode|Scene|Label|Rectangle|Poster)\b/.test(await query("app-ui"));
  // A launch that reaches the device while an instance is still starting or ending can
  // leave it unable to start anything; every close waits for the channel to leave.
  // A channel is never closed before it can have finished starting: closing one that
  // is still starting ends in a system kill, after which the Roku can stop starting apps.
  let startedAt = 0;
  const close = async (path) => {
    if (!(await running())) return;
    const age = Date.now() - startedAt;
    if (age < 8000) await sleep(8000 - age);
    // Back is the channel's own exit; ECP exit-app (`path`) ends in a forced teardown
    // about 5 s later, so it is the fallback and is waited out.
    for (let press = 0; press < 3 && (await running()); press++) {
      await post("/keypress/Back");
      await until(async () => !(await running()), 3000);
    }
    if (await running()) {
      await post(path);
      await until(async () => !(await running()), 20000);
      await sleep(6000);
    }
    await until(home, 10000);
    await sleep(1500);
  };
  const install = async (app) => {
    if (installed(await client.installerPage(password), app)) return false;
    await close("/exit-app/dev/true");
    // An install that did not take would leave the previous channel installed,
    // and its launches would be timed under this label: try twice, then stop.
    let done = null;
    for (let attempt = 1; attempt <= 2 && done === null; attempt++) {
      await client.install(app.bytes, password).catch(() => {});
      done = await until(
        async () => installed(await client.installerPage(password), app),
        60000,
        500,
      );
    }
    assert.ok(
      done !== null,
      `Installing ${app.label} did not take; stopping rather than timing another channel`,
    );
    startedAt = Date.now();
    // The installer launches the channel; let it draw before closing it.
    await until(async () => (await foreground(app)) && (await drawn()), 45000);
    await sleep(1000);
    await close("/exit-app/dev/true");
    return true;
  };
  const launches = [];
  try {
    await sleep(500);
    for (let block = 1; block <= blocks; block++)
      for (const app of apps) {
        await install(app);
        for (let index = 1; index <= Number(count); index++) {
          await until(home, 20000, 500);
          const from = lines.length;
          const launchAt = now();
          startedAt = Date.now();
          // The installed channel must still be this one when it launches.
          assert.ok(
            installed(await client.installerPage(password), app),
            `${app.label} is no longer the installed channel`,
          );
          await post("/launch/dev");
          const ready = await until(
            async () => lines.slice(from).some((line) => line.text.includes("RNR_HOST_READY")),
            30000,
          );
          await sleep(dwell * 1000);
          const record = {
            label: app.label,
            block,
            index,
            launchAt,
            frozen: ready === null,
            ...readLaunch(lines.slice(from)),
          };
          if (record.frozen) {
            // Only a reboot clears a Roku that stopped starting channels; Home still works
            // on one, so it proves nothing.
            await post("/keypress/Home");
            await sleep(2000);
            record.recovery = (await rebootDevice(host)) ? "reboot" : "reboot failed";
            if (record.recovery === "reboot failed") {
              launches.push(record);
              appendFileSync(join(out, "launches.jsonl"), JSON.stringify(record) + "\n");
              throw Error("The Roku did not come back from a reboot; power-cycle it");
            }
          } else {
            const backAt = now();
            await post("/keypress/Back");
            record.backExitMs = await until(async () => !(await running()), 10000);
            const exit = lines.find((line) => line.t >= backAt && /UI: Exiting '/.test(line.text));
            record.exitReason = exit ? /(EXIT_[A-Z_]+)/.exec(exit.text)?.[1] : undefined;
            if (record.backExitMs === null) await close("/exit-app/dev/true");
            await sleep(gap * 1000);
          }
          delete record.marks;
          launches.push(record);
          appendFileSync(join(out, "launches.jsonl"), JSON.stringify(record) + "\n");
          console.log(
            `${app.label} b${block} #${index} ${record.frozen ? "FROZEN" : `launch complete ${record.launchCompleteMs} ms, main to ready ${record.mainToReadyMs} ms`}`,
          );
        }
      }
  } finally {
    socket.removeAllListeners("close");
    socket.destroy();
    release();
  }
  const summary = summarize(launches);
  writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
  console.log(JSON.stringify(summary));
  const budgets = args.filter((arg) => arg.startsWith("--budget=")).map((arg) => arg.slice(9));
  if (budgets.length) {
    const checked = checkBudgets(summary, budgets);
    writeFileSync(join(out, "budgets.json"), JSON.stringify(checked, null, 2) + "\n");
    for (const [label, row] of Object.entries(checked))
      console.log(
        `${label}: main to ready ${row.mainToReadyMs} ms, budget ${row.budgetMs} ms, ${row.passed ? "pass" : "FAIL"}`,
      );
    if (!Object.values(checked).every((row) => row.passed)) process.exitCode = 1;
  }
}

if (import.meta.main) await main();
