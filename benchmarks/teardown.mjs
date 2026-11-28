// node benchmarks/teardown.mjs OUT label=channel.zip [label=channel.zip ...]
//   [--gaps=4,1,0] [--cycles=10] [--dwell=2]
//
// How long a channel keeps running after it exits, and whether relaunching inside that
// time stops the Roku from starting channels. For each ZIP and each gap: launch from
// Home, wait for the channel's scene, wait `dwell` s, exit with Back, then sample every
// 100 ms what the Roku still holds for the channel (app-state, its SceneGraph nodes and
// its memory in chanperf) until all of it is gone or 10 s pass, relaunching after `gap`
// seconds. A launch whose scene never appears is a freeze; the Roku is rebooted and the
// run continues. The device console is recorded whole. Writes cycles.jsonl, console.log
// and summary.json. Needs ROKU_HOST, ROKU_DEV_PASSWORD and ROKU_LEASE_DIR.
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { createRokuDeviceClient } from "../build/device.mjs";
import { closeChannel, reboot } from "./navigation/deviceHealth.mjs";
import { identify, installed, lease } from "./navigation/lab.mjs";

const args = process.argv.slice(2);
const option = (name, fallback) =>
  args.find((arg) => arg.startsWith(`--${name}=`))?.split("=")[1] ?? fallback;
const [output, ...appArgs] = args.filter((arg) => !arg.startsWith("--"));
const host = process.env.ROKU_HOST,
  password = process.env.ROKU_DEV_PASSWORD,
  directory = process.env.ROKU_LEASE_DIR;
assert.ok(output && appArgs.length && host && password && directory, "See the header for usage");
const gaps = option("gaps", "4,1,0").split(",").map(Number);
const cycles = Number(option("cycles", "10")),
  dwell = Number(option("dwell", "2")),
  // off | enable | session: enable Perfetto for the channel before each launch, and
  // with session also keep a recording session open until it closes (as the lab does).
  perfetto = option("perfetto", "off");
const apps = appArgs.map((arg) => {
  const [label, zip] = arg.split("=");
  return { label, ...identify(resolve(zip)) };
});
const out = resolve(output);
mkdirSync(out, { recursive: true });
const client = createRokuDeviceClient({ host });
const ecp = (path, method = "GET") =>
  fetch(`http://${host}:8060${path}`, { method, signal: AbortSignal.timeout(4000) })
    .then((response) => response.text())
    .catch(() => "");
const serial = /<serial-number>([^<]+)</.exec(await ecp("/query/device-info"))?.[1];
const release = lease(directory, serial);
const started = performance.now();
const now = () => Math.round(performance.now() - started);
const lines = [];
let socket,
  buffer = "";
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
      lines.push({ t: now(), text });
      appendFileSync(join(out, "console.log"), `${now()}\t${text}\n`);
    }
  });
  socket.on("error", () => {});
  socket.on("close", () => setTimeout(openConsole, 2000));
};
openConsole();
const until = async (check, ms, step = 100) => {
  const begin = performance.now();
  while (performance.now() - begin < ms) {
    if (await check().catch(() => false)) return Math.round(performance.now() - begin);
    await sleep(step);
  }
  return null;
};
const active = async () =>
  !/<(?:state|channel-state)>\s*inactive\s*</i.test(await ecp("/query/app-state/dev"));
const drawn = async () =>
  /<(?:[A-Za-z]*Scene|Label|Rectangle|Poster|RenderableNode)\b/.test(await ecp("/query/app-ui"));
/** What ECP still reports for the developer channel: chanperf and sgnodes answer
 * "Channel not running" once the Roku considers it gone. */
const holdings = async () => {
  const perf = await ecp("/query/chanperf");
  const roots = await ecp("/query/sgnodes/roots?count_only=true");
  const running = (xml) => xml.length > 0 && !/<status>FAILED<\/status>/.test(xml);
  return {
    perfDev: running(perf),
    nodesDev: running(roots),
    memory: Number(/<res>(\d+)</.exec(perf)?.[1] ?? /<used>(\d+)</.exec(perf)?.[1] ?? NaN),
    nodes: Number(/count="(\d+)"/.exec(roots)?.[1] ?? /<NodeCount>(\d+)</i.exec(roots)?.[1] ?? NaN),
    perfRaw: perf.slice(0, 600),
    rootsRaw: roots.slice(0, 400),
  };
};
const records = [];
try {
  await sleep(500);
  for (const app of apps) {
    if (!installed(await client.installerPage(password), app)) {
      await closeChannel(host);
      await client.install(app.bytes, password).catch(() => {});
      await until(async () => installed(await client.installerPage(password), app), 60000, 500);
      await until(drawn, 30000, 250);
      await sleep(8000);
      await closeChannel(host);
    }
    for (const gap of gaps)
      for (let cycle = 1; cycle <= cycles; cycle++) {
        const record = { app: app.label, gap, cycle, at: new Date().toISOString().slice(11, 19) };
        let trace;
        if (perfetto === "enable")
          // Tracing enabled for the channel with nothing reading the trace.
          record.perfettoEnable = (
            await fetch(`http://${host}:8060/perfetto/enable/dev`, { method: "POST" }).catch(
              () => ({ status: 0 }),
            )
          ).status;
        if (perfetto === "session") {
          record.perfettoEnable = (
            await fetch(`http://${host}:8060/perfetto/enable/dev`, { method: "POST" }).catch(
              () => ({ status: 0 }),
            )
          ).status;
          trace = { bytes: 0, opened: false };
          trace.ws = new WebSocket(`ws://${host}:8060/perfetto-session`);
          trace.ws.binaryType = "arraybuffer";
          trace.ws.onopen = () => (trace.opened = true);
          trace.ws.onmessage = (event) =>
            (trace.bytes += event.data.byteLength ?? String(event.data).length);
          trace.ws.onerror = () => (trace.error = true);
          await until(async () => trace.opened, 5000, 100);
        }
        const from = lines.length;
        const launchAt = now();
        await ecp("/launch/dev", "POST");
        record.drawnMs = await until(drawn, 15000, 100);
        record.mainSeen = lines
          .slice(from)
          .some((line) => /------ Running dev .* main ------/.test(line.text));
        if (record.drawnMs === null) {
          record.frozen = true;
          record.console = lines
            .slice(from)
            .map((line) => `${line.t - launchAt}\t${line.text}`)
            .slice(-30);
          await ecp("/keypress/Home", "POST");
          record.rebooted = await reboot(host);
        } else {
          await sleep(dwell * 1000);
          const before = await holdings();
          record.before = before;
          const exitAt = now();
          await ecp("/keypress/Back", "POST");
          const samples = [];
          let inactiveAt = null,
            clearAt = null;
          const relaunchAt = exitAt + gap * 1000;
          while (now() - exitAt < 10000) {
            const t = now() - exitAt;
            const isActive = await active();
            const held = await holdings();
            samples.push({
              t,
              active: isActive,
              perf: held.perfDev,
              nodes: held.nodesDev,
              memory: held.memory,
            });
            if (!isActive && inactiveAt === null) inactiveAt = t;
            if (!isActive && !held.perfDev && !held.nodesDev && clearAt === null) clearAt = t;
            if (clearAt !== null && now() >= relaunchAt) break;
            if (
              now() >= relaunchAt &&
              gap < 10 &&
              clearAt === null &&
              samples.length > 1 &&
              now() - exitAt >= gap * 1000
            )
              break;
            await sleep(100);
          }
          record.inactiveMs = inactiveAt;
          record.clearMs = clearAt;
          record.samples = samples;
          const exit = lines.slice(from).find((line) => /UI: Exiting '/.test(line.text));
          record.exitReason = exit ? /(EXIT_[A-Z_]+)/.exec(exit.text)?.[1] : undefined;
          if (await active()) await closeChannel(host);
          const wait = relaunchAt - now();
          if (wait > 0) await sleep(wait);
        }
        if (trace) {
          trace.ws.close();
          record.trace = { opened: trace.opened, bytes: trace.bytes, error: trace.error ?? false };
        }
        records.push(record);
        appendFileSync(join(out, "cycles.jsonl"), JSON.stringify(record) + "\n");
        console.log(
          `${record.at} ${app.label} gap ${gap}s #${cycle}: ${record.frozen ? `FROZEN (reboot ${record.rebooted})` : `drawn ${record.drawnMs} ms, inactive ${record.inactiveMs} ms, clear ${record.clearMs ?? ">sampled"} ms, ${record.exitReason ?? "?"}`}`,
        );
      }
    await closeChannel(host);
  }
} finally {
  socket.removeAllListeners("close");
  socket.destroy();
  release();
}
const summary = {};
for (const record of records) {
  const key = `${record.app} gap ${record.gap}s perfetto ${perfetto}`;
  const entry = (summary[key] ??= { cycles: 0, frozen: 0, clearMs: [] });
  entry.cycles++;
  if (record.frozen) entry.frozen++;
  else if (record.clearMs !== null) entry.clearMs.push(record.clearMs);
}
writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
console.log(JSON.stringify(summary));
