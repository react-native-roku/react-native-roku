import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { installerPageNames, parseRunArguments, runRokuDeviceCommand } from "./deviceRun.mjs";
import { RokuUserError } from "./errors.mjs";

const password = "fixture-password";
const title = "Fixture App";
const md5 = (bytes) => createHash("md5").update(bytes).digest("hex");
const quick = {
  consoleConnectMs: 200,
  consoleBacklogMs: 5,
  hostReadyMs: 150,
  installerLaunchMs: 100,
  settleMs: 5,
  pollMs: 10,
  launchMs: 500,
  installConfirmMs: 500,
  installerReadyMs: 500,
  rebootDownMs: 1000,
  rebootUpMs: 2000,
};

function project(t, config = {}) {
  const root = mkdtempSync(resolve(tmpdir(), "roku-run-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(resolve(root, "App.tsx"), "export default 1;");
  writeFileSync(
    resolve(root, "roku.config.json"),
    JSON.stringify({ name: "Fixture", displayName: title, entry: "App.tsx", ...config }),
  );
  mkdirSync(resolve(root, "dist"));
  const archive = Buffer.from("PK-fixture-" + Math.random());
  writeFileSync(resolve(root, "dist/roku-app.zip"), archive);
  return { root, archive };
}

/** A Roku's ECP and developer installer on one HTTP port, plus its console on a TCP port. */
async function fakeRoku({
  mode = "success",
  startDelayMs = 20,
  drawDelayMs = 40,
  restartMs = 150,
  consoleText = "",
  afterInstall = "",
} = {}) {
  const state = {
    requests: [],
    events: [],
    installed: null,
    app: { id: "home", name: "Roku", type: "home" },
    drawn: false,
    down: false,
  };
  const timers = [];
  const later = (milliseconds, action) => timers.push(setTimeout(action, milliseconds));
  const server = createServer((request, response) => {
    const path = request.url.split("?")[0];
    state.requests.push(`${request.method} ${path}`);
    if (state.down) return request.socket.destroy();
    const body = [];
    request.on("data", (chunk) => body.push(chunk));
    request.on("end", () => {
      const send = (text, status = 200) => response.writeHead(status).end(text);
      if (path.startsWith("/query/")) {
        const name = path.slice("/query/".length);
        if (name === "device-info")
          return send(
            "<device-info><developer-enabled>true</developer-enabled><model-name>Fake</model-name></device-info>",
          );
        if (name === "active-app")
          return send(
            `<active-app><app id="${state.app.id}"${state.app.type ? ` type="${state.app.type}"` : ""}>${state.app.name}</app></active-app>`,
          );
        if (name === "app-ui")
          return send(state.drawn ? "<app-ui><Scene><Label/></Scene></app-ui>" : "<app-ui/>");
        return send("", 404);
      }
      if (request.method === "POST" && path === "/launch/dev") {
        state.events.push("launch");
        later(startDelayMs, () => {
          state.app = { id: "dev", name: title, type: "appl" };
          later(drawDelayMs, () => {
            state.drawn = true;
            for (const socket of consoles) socket.write(afterInstall);
          });
        });
        return send("");
      }
      if (request.method === "POST" && path.startsWith("/exit-app/dev")) {
        state.events.push("exit");
        state.app = { id: "home", name: "Roku", type: "home" };
        state.drawn = false;
        return send("");
      }
      if (!request.headers.authorization)
        return response
          .writeHead(401, {
            "WWW-Authenticate": 'Digest realm="roku", nonce="n", qop="auth", algorithm=MD5',
          })
          .end();
      if (mode === "wrong-password") return send("", 401);
      if (request.method === "GET" && path === "/plugin_install")
        return send(
          state.installed
            ? `<html>Currently Installed Application: ${state.installed.md5} zip file (${state.installed.bytes.toLocaleString("en-US")} bytes)</html>`
            : "<html>No application installed</html>",
        );
      if (request.method === "POST" && path === "/plugin_swup") {
        state.events.push("reboot");
        if (mode === "no-restart") return send("<html>Rebooting</html>");
        state.down = true;
        state.app = { id: "home", name: "Roku", type: "home" };
        state.drawn = false;
        send("<html>Rebooting</html>");
        later(restartMs, () => {
          state.down = false;
          state.events.push("home");
        });
        return;
      }
      if (request.method === "POST" && path === "/plugin_install") {
        if (mode === "refuse")
          return send("<html><font color=red>Install Failure: Compilation Failed.</font></html>");
        const raw = Buffer.concat(body),
          text = raw.toString("latin1");
        const start = text.indexOf("\r\n\r\n", text.indexOf('name="archive"')) + 4;
        const end = text.indexOf("\r\n--", start);
        const archive = raw.subarray(start, end);
        if (state.installed?.md5 === md5(archive)) {
          state.events.push("identical");
          if (mode === "lose-reply") return request.socket.destroy();
          return send("<html>Received: Identical to previous version -- not replacing.</html>");
        }
        state.events.push("install");
        state.installed = { md5: md5(archive), bytes: archive.length };
        later(startDelayMs, () => {
          state.app = { id: "dev", name: title, type: "appl" };
          if (mode !== "never-drawn")
            later(drawDelayMs, () => {
              state.drawn = true;
              for (const socket of consoles) socket.write(afterInstall);
            });
        });
        if (mode === "lose-reply") return request.socket.destroy();
        return send("<html>Install Success.</html>");
      }
      return send("not found", 404);
    });
  });
  const consoles = new Set();
  const consoleServer = createTcpServer((socket) => {
    consoles.add(socket);
    socket.on("error", () => {});
    socket.write(consoleText);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  await new Promise((done) => consoleServer.listen(0, "127.0.0.1", done));
  return {
    state,
    transport: {
      ecpPort: server.address().port,
      installerPort: server.address().port,
      consolePort: consoleServer.address().port,
      timeoutMs: 500,
    },
    async close() {
      for (const timer of timers) clearTimeout(timer);
      for (const socket of consoles) socket.destroy();
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
      await new Promise((done) => consoleServer.close(done));
    },
  };
}

function capture() {
  const out = { text: "", write: (chunk) => void (out.text += chunk) };
  const err = { text: "", write: (chunk) => void (err.text += chunk) };
  return { out, err };
}

async function run(t, roku, files, args, { human = false, env = {}, ...rest } = {}) {
  const { out, err } = capture();
  const call = runRokuDeviceCommand(["--device", "127.0.0.1", "--no-build", ...args], {
    root: files.root,
    env: { ROKU_DEV_PASSWORD: password, ...env },
    human,
    stdout: out,
    stderr: err,
    transport: roku.transport,
    timing: quick,
    ...rest,
  });
  return { call, out, err };
}

test("run installs, confirms an installer reply that was lost, and reports the app running as JSON", async (t) => {
  const files = project(t);
  const roku = await fakeRoku({ mode: "lose-reply" });
  t.after(() => roku.close());
  const { call, out, err } = await run(t, roku, files, []);
  const result = await call;
  assert.equal(roku.state.installed.md5, md5(files.archive));
  assert.equal(result.status, "running");
  assert.equal(result.installerReplyLost, true);
  const printed = JSON.parse(out.text);
  assert.deepEqual(Object.keys(printed).sort(), [
    "app",
    "bytes",
    "device",
    "hostReady",
    "identical",
    "installerReplyLost",
    "md5",
    "profile",
    "rebooted",
    "seconds",
    "status",
    "zip",
  ]);
  assert.equal(printed.device, "127.0.0.1");
  assert.equal(printed.app, title);
  assert.equal(printed.md5, md5(files.archive));
  assert.equal(printed.bytes, files.archive.length);
  assert.equal(printed.profile, "production");
  assert.equal(printed.rebooted, false);
  assert.equal(typeof printed.seconds, "number");
  assert.equal(out.text.trim().split("\n").length, 1);
  assert.equal(err.text, "");
  assert.ok(!(out.text + err.text).includes(password));
  // The installer launches the channel; run never closes or relaunches it.
  assert.deepEqual(
    roku.state.requests.filter((value) => /launch|exit-app|keypress/.test(value)),
    [],
  );
});

test("an identical ZIP, which the installer does not replace, is started or restarted", async (t) => {
  const files = project(t);
  const roku = await fakeRoku();
  t.after(() => roku.close());
  await (
    await run(t, roku, files, [])
  ).call;
  assert.deepEqual(roku.state.events, ["install"]);
  // Running already: close it, wait for it to leave, then launch.
  const again = await (await run(t, roku, files, [], { human: true })).call;
  assert.equal(again.identical, true);
  assert.equal(again.status, "running");
  assert.deepEqual(roku.state.events.slice(1), ["identical", "exit", "launch"]);
  // Not running: launch it without closing anything.
  roku.state.app = { id: "home", name: "Roku", type: "home" };
  roku.state.drawn = false;
  const { call, out } = await run(t, roku, files, [], { human: true });
  await call;
  assert.deepEqual(roku.state.events.slice(4), ["identical", "launch"]);
  assert.match(out.text, /The same build is already on 127\.0\.0\.1; starting it\./);
});

test("a lost reply for an identical ZIP launches the app once nothing has started", async (t) => {
  const files = project(t);
  const roku = await fakeRoku({ mode: "lose-reply" });
  t.after(() => roku.close());
  await (
    await run(t, roku, files, [])
  ).call;
  roku.state.app = { id: "home", name: "Roku", type: "home" };
  roku.state.drawn = false;
  const result = await (await run(t, roku, files, [])).call;
  assert.equal(result.status, "running");
  assert.equal(result.installerReplyLost, true);
  assert.deepEqual(roku.state.events, ["install", "identical", "launch"]);
});

test("run waits for the React host and reports a host that failed to start", async (t) => {
  const files = project(t);
  const ready = await fakeRoku({
    consoleText: "[TS]: ROKU_HOST_ERROR startup an earlier launch\n",
    afterInstall: '[TS]: RNR_HOST_READY {"application":"App"}\n',
  });
  t.after(() => ready.close());
  const result = await (await run(t, ready, files, [])).call;
  assert.equal(result.hostReady, true);
  const failed = await fakeRoku({
    afterInstall:
      "[TS]: ROKU_HOST_ERROR startup [Roku C04_FONT_TIMEOUT] Font did not become measurable\n",
  });
  t.after(() => failed.close());
  await assert.rejects(
    (await run(t, failed, files, [])).call,
    (error) =>
      error.name === "RokuUserError" &&
      /React host failed: ROKU_HOST_ERROR startup \[Roku C04_FONT_TIMEOUT\]/.test(error.message),
  );
  const silent = await fakeRoku();
  t.after(() => silent.close());
  const { call, out } = await run(t, silent, files, [], { human: true });
  assert.equal((await call).hostReady, false);
  assert.match(out.text, /has not reported ready/);
});

test("run prints sentences in a terminal and takes the device from ROKU_HOST", async (t) => {
  const files = project(t);
  const roku = await fakeRoku({ afterInstall: "[TS]: RNR_HOST_READY {}\n" });
  t.after(() => roku.close());
  const { out } = capture();
  await runRokuDeviceCommand(["--no-build"], {
    root: files.root,
    env: { ROKU_DEV_PASSWORD: password, ROKU_HOST: "127.0.0.1" },
    human: true,
    stdout: out,
    transport: roku.transport,
    timing: quick,
  });
  const lines = out.text.trim().split("\n");
  assert.match(lines[0], /^Using dist\/roku-app\.zip \(production profile\)\.$/);
  assert.equal(lines[1], `Installed on 127.0.0.1 (md5 ${md5(files.archive)}).`);
  assert.match(lines[2], /^Running in \d+\.\d s\.$/);
  assert.equal(lines.length, 3);
});

test("run builds first unless --no-build is given and reports the build", async (t) => {
  const files = project(t);
  const roku = await fakeRoku();
  t.after(() => roku.close());
  const builds = [];
  const { out } = capture();
  await runRokuDeviceCommand(["--profile=development"], {
    root: files.root,
    env: { ROKU_DEV_PASSWORD: password, ROKU_HOST: "127.0.0.1" },
    human: true,
    stdout: out,
    transport: roku.transport,
    timing: quick,
    build: async (root, options) => {
      builds.push(options.profile);
      const zip = resolve(root, "dist/roku-app-development.zip");
      writeFileSync(zip, files.archive);
      return { zip, profile: options.profile };
    },
  });
  assert.deepEqual(builds, ["development"]);
  assert.match(out.text, /^Built dist\/roku-app-development\.zip \(development profile\)\.$/m);
});

test("run reports the installer's refusal message in one line", async (t) => {
  const files = project(t);
  const roku = await fakeRoku({ mode: "refuse" });
  t.after(() => roku.close());
  const { call } = await run(t, roku, files, []);
  await assert.rejects(call, (error) => {
    assert.ok(error instanceof RokuUserError);
    assert.match(error.message, /^Developer installer refused the channel: Install Failure/);
    assert.ok(!error.message.includes("\n"));
    return true;
  });
});

test("run says the password was rejected without printing it", async (t) => {
  const files = project(t);
  const roku = await fakeRoku({ mode: "wrong-password" });
  t.after(() => roku.close());
  const { call } = await run(t, roku, files, []);
  await assert.rejects(call, (error) => {
    assert.match(error.message, /rejected ROKU_DEV_PASSWORD/);
    assert.ok(!error.message.includes(password));
    return true;
  });
});

test("an app that is in the foreground but never draws gets one actionable message", async (t) => {
  const files = project(t);
  const roku = await fakeRoku({ mode: "never-drawn" });
  t.after(() => roku.close());
  const { call } = await run(t, roku, files, [], { timing: { ...quick, launchMs: 300 } });
  await assert.rejects(call, (error) => {
    assert.ok(error instanceof RokuUserError);
    assert.ok(!error.message.includes("\n"));
    assert.match(error.message, /^The app did not start on 127\.0\.0\.1: it is in the foreground/);
    assert.match(error.message, /stops starting apps until it restarts/);
    assert.match(error.message, /--reboot/);
    assert.match(error.message, /Settings > System > Power > System restart/);
    assert.match(error.message, /console is on port 8085/);
    return true;
  });
  // It does not retry blindly: one install, no relaunch.
  assert.equal(roku.state.events.filter((value) => value === "install").length, 1);
  assert.deepEqual(
    roku.state.requests.filter((value) => /launch|exit-app/.test(value)),
    [],
  );
});

test("run asks for the password, and for a device, before touching anything", async (t) => {
  const files = project(t);
  const roku = await fakeRoku();
  t.after(() => roku.close());
  const { call } = await run(t, roku, files, [], { env: { ROKU_DEV_PASSWORD: "" } });
  await assert.rejects(call, /^RokuUserError: Set ROKU_DEV_PASSWORD in the environment/);
  assert.deepEqual(roku.state.requests, []);
  await assert.rejects(
    runRokuDeviceCommand(["--no-build"], {
      root: files.root,
      env: { ROKU_DEV_PASSWORD: password },
    }),
    /There is no device address\. Pass --device <ip>, set ROKU_HOST, or add "device"/,
  );
  await assert.rejects(
    runRokuDeviceCommand(["--no-build"], {
      root: files.root,
      env: { ROKU_DEV_PASSWORD: password, ROKU_HOST: "http://user:private-value@10.0.0.5:8060/" },
    }),
    (error) => {
      assert.match(error.message, /ROKU_HOST is not a valid device address/);
      assert.doesNotMatch(error.message, /private-value/);
      return true;
    },
  );
});

test("the device address comes from --device, then ROKU_HOST, then roku.config.json", async (t) => {
  const roku = await fakeRoku();
  t.after(() => roku.close());
  const configured = project(t, { device: { host: "127.0.0.1" } });
  // The configured host is used when nothing else is given.
  const first = await runRokuDeviceCommand(["--no-build"], {
    root: configured.root,
    env: { ROKU_DEV_PASSWORD: password },
    stdout: capture().out,
    transport: roku.transport,
    timing: quick,
  });
  assert.equal(first.device, "127.0.0.1");
  // ROKU_HOST beats the file and --device beats ROKU_HOST.
  await assert.rejects(
    runRokuDeviceCommand(["--no-build"], {
      root: configured.root,
      env: { ROKU_DEV_PASSWORD: password, ROKU_HOST: "bad host" },
    }),
    /ROKU_HOST is not a valid device address/,
  );
  const second = await runRokuDeviceCommand(["--device=127.0.0.1", "--no-build"], {
    root: configured.root,
    env: { ROKU_DEV_PASSWORD: password, ROKU_HOST: "bad host" },
    stdout: capture().out,
    transport: roku.transport,
    timing: quick,
  });
  assert.equal(second.device, "127.0.0.1");
});

test("--no-build without a ZIP says what to do, and an unreachable device is named", async (t) => {
  const files = project(t);
  rmSync(resolve(files.root, "dist/roku-app.zip"));
  const roku = await fakeRoku();
  t.after(() => roku.close());
  const { call } = await run(t, roku, files, []);
  await assert.rejects(
    call,
    /^RokuUserError: dist\/roku-app\.zip does not exist, so --no-build has nothing to install\./,
  );
  assert.deepEqual(roku.state.requests, []);
  const { call: development } = await run(t, roku, files, ["--profile=development"]);
  await assert.rejects(development, /dist\/roku-app-development\.zip does not exist/);
  writeFileSync(resolve(files.root, "dist/roku-app.zip"), "x");
  const closed = await fakeRoku();
  const transport = closed.transport;
  await closed.close();
  await assert.rejects(
    runRokuDeviceCommand(["--device", "127.0.0.1", "--no-build"], {
      root: files.root,
      env: { ROKU_DEV_PASSWORD: password },
      transport,
      timing: quick,
    }),
    /Cannot reach a Roku at 127\.0\.0\.1:\d+/,
  );
});

test("--reboot restarts the device, waits for Home, then sideloads", async (t) => {
  const files = project(t);
  const roku = await fakeRoku({ restartMs: 200 });
  t.after(() => roku.close());
  roku.state.app = { id: "dev", name: "Old channel", type: "appl" };
  const { call, out } = await run(t, roku, files, ["--reboot"], { human: true });
  const result = await call;
  assert.equal(result.rebooted, true);
  assert.deepEqual(roku.state.events, ["reboot", "home", "install"]);
  assert.match(out.text, /^Restarting 127\.0\.0\.1\.\.\.$/m);
  assert.match(out.text, /^Device is back at Home\.$/m);
  assert.ok(out.text.indexOf("Device is back at Home.") < out.text.indexOf("Installed on"));
});

test("--reboot fails clearly when the device never goes down", async (t) => {
  const files = project(t);
  const roku = await fakeRoku({ mode: "no-restart" });
  t.after(() => roku.close());
  const { call } = await run(t, roku, files, ["--reboot"], {
    timing: { ...quick, rebootDownMs: 100 },
  });
  await assert.rejects(call, /127\.0\.0\.1 did not restart\. Restart it from Settings/);
});

test("--logs prints the device console after the app runs, until interrupted", async (t) => {
  const files = project(t);
  const roku = await fakeRoku({
    consoleText: "old backlog line\n",
    afterInstall: "first console line\nsecond console line\n",
  });
  t.after(() => roku.close());
  const controller = new AbortController();
  const { call, out } = await run(t, roku, files, ["--logs"], {
    signal: controller.signal,
  });
  let finished = false;
  call.then(() => (finished = true));
  for (let index = 0; index < 200 && !out.text.includes("second console line"); index++)
    await new Promise((resolve) => setTimeout(resolve, 10));
  assert.match(out.text, /first console line\nsecond console line\n/);
  // Lines the device replays on connect belong to earlier launches.
  assert.doesNotMatch(out.text, /old backlog line/);
  assert.equal(JSON.parse(out.text.split("\n")[0]).status, "running");
  assert.equal(finished, false, "the stream keeps going until Ctrl+C");
  controller.abort();
  assert.equal((await call).status, "running");
});

test("--logs warns and still succeeds when the console cannot be opened", async (t) => {
  const files = project(t);
  const roku = await fakeRoku();
  const dead = createTcpServer();
  await new Promise((done) => dead.listen(0, "127.0.0.1", done));
  const unused = dead.address().port;
  await new Promise((done) => dead.close(done));
  t.after(() => roku.close());
  const { call, err } = await run(t, roku, files, ["--logs"], {
    transport: { ...roku.transport, consolePort: unused },
  });
  assert.equal((await call).status, "running");
  assert.match(err.text, /Warning: could not open the device console on 127\.0\.0\.1:\d+/);
});

test("run arguments reject unknown, repeated and incomplete options with the usage", () => {
  assert.deepEqual(parseRunArguments([]), {
    device: undefined,
    profile: "production",
    build: true,
    reboot: false,
    logs: false,
    watch: false,
  });
  assert.deepEqual(
    parseRunArguments([
      "--device",
      "10.0.0.2",
      "--profile=development",
      "--no-build",
      "--reboot",
      "--logs",
    ]),
    {
      device: "10.0.0.2",
      profile: "development",
      build: false,
      reboot: true,
      logs: true,
      watch: false,
    },
  );
  for (const [args, message] of [
    [["--wat"], /^Unknown option "--wat"\./],
    [["--logs", "--logs"], /only once/],
    [["--device"], /--device needs the Roku's address/],
    [["--device", "--logs"], /--device needs the Roku's address/],
    [["--profile=release"], /Choose Roku profile production or development; got "release"/],
  ])
    assert.throws(
      () => parseRunArguments(args),
      (error) =>
        error instanceof RokuUserError && message.test(error.message) && Boolean(error.usage),
      args.join(" "),
    );
});

test("the installer page check needs both the MD5 and the byte count", () => {
  const want = { md5: "a".repeat(32), bytes: 1234 };
  assert.equal(
    installerPageNames(
      `<b>Currently Installed Application:</b> ${want.md5} zip file (1,234 bytes)`,
      want,
    ),
    true,
  );
  assert.equal(
    installerPageNames(`Currently Installed Application: ${want.md5} zip file (99 bytes)`, want),
    false,
  );
  assert.equal(installerPageNames(`<td>${"b".repeat(32)}</td><td>1,234</td>`, want), false);
  assert.equal(installerPageNames(`<td>${want.md5}</td><td>1,234</td>`, want), true);
  assert.equal(installerPageNames("No application installed", want), false);
});

test("run declines a configured destination outside the local network before requesting a password", async (t) => {
  const { root } = project(t, { device: { host: "192.0.2.10" } });
  await assert.rejects(
    runRokuDeviceCommand([], { root, env: {} }),
    /device.host.*private or link-local.*--device/,
  );
});

test("run accepts a private configured destination without confirmation", async (t) => {
  const { root } = project(t, { device: { host: "192.168.1.125" } });
  await assert.rejects(runRokuDeviceCommand([], { root, env: {} }), /ROKU_DEV_PASSWORD/);
});

test("run prints a discovered Roku label on one terminal line", async (t) => {
  const { root } = project(t);
  const { out } = capture();
  await assert.rejects(
    runRokuDeviceCommand([], {
      root,
      env: {},
      human: true,
      stdout: out,
      discover: async () => [{ host: "192.168.1.125", name: "Living room\rRoku", developer: true }],
    }),
    /ROKU_DEV_PASSWORD/,
  );
  assert.match(out.text, /Using the Roku at 192\.168\.1\.125 \(Living roomRoku\)/);
  assert.doesNotMatch(out.text, /\r/);
});

test("run gives its build a credential-free environment", async (t) => {
  const { root } = project(t);
  const env = { ROKU_HOST: "127.0.0.1", ROKU_DEV_PASSWORD: "fixture-only", RNR_ENGINE: "direct" };
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response("<device-info><developer-enabled>true</developer-enabled></device-info>"),
  );
  await assert.rejects(
    runRokuDeviceCommand([], {
      root,
      env,
      build: async (_root, { env: buildEnv }) => {
        assert.equal(Object.hasOwn(buildEnv, "ROKU_DEV_PASSWORD"), false);
        assert.equal(buildEnv.RNR_ENGINE, "direct");
        throw new Error("Build boundary reached");
      },
    }),
    /Build boundary reached/,
  );
  assert.equal(Object.hasOwn(env, "ROKU_DEV_PASSWORD"), true);
});

test("installer reads only data even for no-build and watch", async (t) => {
  const { root } = project(t, { buildPlugins: ["fixture-hooks"], device: { host: "127.0.0.1" } });
  const dir = resolve(root, "node_modules/fixture-hooks");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    resolve(dir, "package.json"),
    JSON.stringify({ "react-native-roku": { buildPlugin: "./index.cjs" } }),
  );
  writeFileSync(resolve(dir, "index.cjs"), 'throw new Error("plugin loaded in installer")');
  for (const args of [[], ["--no-build"], ["--watch"]])
    await assert.rejects(runRokuDeviceCommand(args, { root, env: {} }), /Set ROKU_DEV_PASSWORD/);
});
