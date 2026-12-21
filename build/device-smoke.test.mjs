import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import {
  compareImages,
  decodeImage,
  decodePng,
  encodePng,
  runDeviceSmoke,
} from "../scripts/device-smoke.mjs";
import { packageRoot } from "./index.mjs";
import { lease } from "../benchmarks/navigation/lab.mjs";

const PASSWORD = "fixture-password";
const md5 = (value) => createHash("md5").update(value).digest("hex");

/** A ZIP with uncompressed entries, enough for `unzip -p` to read the manifest. */
function storedZip(files) {
  const locals = [],
    centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text),
      path = Buffer.from(name),
      crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x21, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(path.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(path.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, path, data);
    centrals.push(central, path);
    offset += local.length + path.length + data.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const WIDTH = 64,
  HEIGHT = 36;
/** The fake channel's screen: a dark background with a block whose shade follows the count. */
function screen(count, { background = [16, 16, 20] } = {}) {
  const rgb = Buffer.alloc(WIDTH * HEIGHT * 3);
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++) {
      const inBlock = x >= 8 && x < 40 && y >= 20 && y < 30;
      rgb.set(
        inBlock ? [52, 86, Math.min(255, 120 + count * 30)] : background,
        (y * WIDTH + x) * 3,
      );
    }
  return { width: WIDTH, height: HEIGHT, rgb };
}

/**
 * Minimal Roku: ECP, a digest-protected developer installer and a debug console.
 * Like a real channel, a launched app shows its Scene at once but drops keys
 * until it logs RNR_HOST_READY `readyDelayMs` later (never when null). The
 * channel the installer starts logs its marker straight away.
 */
async function startFakeRoku({ titles, installedZip, initialApp = "home", readyDelayMs = 40 }) {
  const state = {
    installed: installedZip ? { md5: md5(installedZip), size: installedZip.length } : null,
    active: initialApp,
    count: 0,
    ready: initialApp === "dev",
    launches: 0,
    keys: [],
    droppedKeys: [],
    exits: [],
    installs: 0,
    installRequests: [],
    onKey: () => {},
  };
  const consoles = new Set();
  const consoleServer = createTcpServer((socket) => {
    consoles.add(socket);
    socket.on("close", () => consoles.delete(socket));
  });
  const writeConsole = (line) => {
    for (const socket of consoles) socket.write(line + "\n");
  };
  const timers = new Set();
  const start = (delayMs) => {
    const launch = ++state.launches;
    state.active = "dev";
    state.count = 0;
    state.ready = false;
    const ready = () => {
      if (state.launches !== launch || state.active !== "dev") return;
      state.ready = true;
      writeConsole('[TS]: RNR_HOST_READY {"application":"Fixture"}');
    };
    if (delayMs === 0) ready();
    else if (delayMs !== null) {
      const timer = setTimeout(() => {
        timers.delete(timer);
        ready();
      }, delayMs);
      timers.add(timer);
    }
  };
  const title = () => titles[state.installed?.md5] ?? "Unknown";
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const url = new URL(request.url, "http://fake");
    const path = url.pathname;
    const send = (text, status = 200, type = "text/xml") =>
      response.writeHead(status, { "Content-Type": type }).end(text);
    if (path === "/query/device-info")
      return send(
        "<device-info><serial-number>FAKE12345678</serial-number><model-number>4850X</model-number>" +
          "<model-name>Roku Ultra</model-name><software-version>15.0.4</software-version>" +
          "<developer-enabled>true</developer-enabled></device-info>",
      );
    if (path === "/query/media-player") return send('<player state="close" error="false"/>');
    if (path === "/query/active-app")
      return send(
        state.active === "dev"
          ? `<active-app><app id="dev" type="appl">${title()}</app></active-app>`
          : "<active-app><app>Roku</app></active-app>",
      );
    if (path === "/query/app-ui")
      return send(
        state.active === "dev"
          ? `<app-ui><topscreen><plugin id="dev"/><Scene><Label text="Pressed ${state.count} times"/></Scene></topscreen></app-ui>`
          : "<app-ui/>",
      );
    if (path === "/launch/dev") {
      start(readyDelayMs);
      return send("");
    }
    if (path === "/exit-app/dev/true") {
      const running = state.active === "dev";
      state.active = "home";
      return send("", running ? 200 : 404);
    }
    if (path.startsWith("/keypress/")) {
      const key = path.slice("/keypress/".length);
      // Back on the channel's root screen is its own exit, as on a Roku.
      if (key === "Back" && state.active === "dev") {
        state.active = "home";
        state.exits.push("Back");
        return send("");
      }
      state.keys.push(key);
      if (key === "Home") state.active = "home";
      if (state.active === "dev" && !state.ready) state.droppedKeys.push(key);
      else if (key === "Select" && state.active === "dev") state.count++;
      state.onKey(key);
      return send("");
    }
    // Everything else is the developer installer, which needs digest auth.
    const header = request.headers.authorization;
    if (path === "/plugin_install" && request.method === "POST")
      state.installRequests.push(header ? "authenticated" : "unauthenticated");
    if (!header)
      return response
        .writeHead(401, {
          "WWW-Authenticate": 'Digest realm="rokudev", nonce="fixture", qop="auth", algorithm=MD5',
        })
        .end();
    const fields = Object.fromEntries(
      [...header.matchAll(/(\w+)=(?:"([^"]*)"|([^, ]+))/g)].map((m) => [m[1], m[2] ?? m[3]]),
    );
    const expected = md5(
      `${md5(`rokudev:rokudev:${PASSWORD}`)}:fixture:${fields.nc}:${fields.cnonce}:auth:${md5(`${request.method}:${fields.uri}`)}`,
    );
    if (fields.response !== expected) return send("bad credentials", 401);
    if (path === "/plugin_install" && request.method === "POST") {
      const form = await new Response(body, {
        headers: { "Content-Type": request.headers["content-type"] },
      }).formData();
      const archive = Buffer.from(await form.get("archive").arrayBuffer());
      state.installed = { md5: md5(archive), size: archive.length };
      state.installs++;
      start(0);
      return send("<html>Install Success.</html>", 200, "text/html");
    }
    if (path === "/plugin_install")
      return send(
        state.installed
          ? `<html>Currently Installed Application: ${state.installed.md5} zip file (${state.installed.size.toLocaleString("en-US")} bytes)</html>`
          : "<html>No application installed</html>",
        200,
        "text/html",
      );
    if (path === "/plugin_inspect")
      return send('<html><img src="pkgs/dev.png?time=1"></html>', 200, "text/html");
    if (path === "/pkgs/dev.png") {
      const { width, height, rgb } = screen(state.count);
      return send(encodePng(width, height, rgb), 200, "image/png");
    }
    return send("not found", 404);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  await new Promise((done) => consoleServer.listen(0, "127.0.0.1", done));
  return {
    state,
    ports: {
      ecpPort: server.address().port,
      installerPort: server.address().port,
      consolePort: consoleServer.address().port,
    },
    writeConsole,
    async close() {
      for (const timer of timers) clearTimeout(timer);
      for (const socket of consoles) socket.destroy();
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
      await new Promise((done) => consoleServer.close(done));
    },
  };
}

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), "roku-device-smoke-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const channel = storedZip({
    manifest: "title=Smoke Fixture\n",
    "source/main.brs": "sub main()\nend sub\n",
  });
  const rollback = storedZip({ manifest: "title=Lab Starter\n", "source/main.brs": "' starter\n" });
  writeFileSync(join(root, "channel.zip"), channel);
  writeFileSync(join(root, "rollback.zip"), rollback);
  return {
    root,
    channel,
    rollback,
    titles: { [md5(channel)]: "Smoke Fixture", [md5(rollback)]: "Lab Starter" },
    leases: join(root, "leases"),
  };
}

const quick = {
  pollMs: 5,
  keyDelayMs: 0,
  settleMs: 20,
  quietMs: 0,
  timeoutMs: 3000,
  log: () => {},
};

test("device smoke sideloads, launches, presses keys, compares the screenshot and restores the rollback channel", async (t) => {
  const files = workspace(t);
  const roku = await startFakeRoku({
    titles: files.titles,
    installedZip: files.rollback,
    initialApp: "dev",
  });
  t.after(() => roku.close());
  roku.state.onKey = () => roku.writeConsole("ordinary app output");
  // One strongly changed pixel stays well inside the 1% tolerance.
  const reference = screen(2);
  reference.rgb.set([255, 255, 255], 0);
  writeFileSync(
    join(files.root, "reference.png"),
    encodePng(reference.width, reference.height, reference.rgb),
  );
  const report = await runDeviceSmoke({
    ...quick,
    ...roku.ports,
    host: "127.0.0.1",
    password: PASSWORD,
    zip: join(files.root, "channel.zip"),
    rollback: join(files.root, "rollback.zip"),
    reference: join(files.root, "reference.png"),
    expectText: ["Pressed 2 times"],
    output: join(files.root, "out"),
    leaseDirectory: files.leases,
  });
  assert.deepEqual(report.failures, []);
  assert.equal(report.status, "passed");
  assert.deepEqual(
    report.steps.map((step) => [step.name, step.status]),
    [
      ["check device", "passed"],
      ["connect debug console", "passed"],
      ["sideload channel", "passed"],
      ["launch channel", "passed"],
      ["send keys", "passed"],
      ["check rendered text", "passed"],
      ["take screenshot", "passed"],
    ],
  );
  // Only the actual install and rollback should send an archive.
  assert.deepEqual(roku.state.installRequests, ["authenticated", "authenticated"]);
  assert.deepEqual(roku.state.keys, ["Down", "Select", "Select"]);
  assert.deepEqual(roku.state.droppedKeys, [], "No key arrives before the channel is ready");
  assert.equal(report.screenshot.comparison.differentPixels, 1);
  assert.equal(report.console.available, true);
  assert.deepEqual(report.console.errors, []);
  assert.equal(report.device.model, "4850X");
  assert.ok(!JSON.stringify(report).includes("FAKE12345678"), "The serial number stays private");
  // The rollback channel is reinstalled and back in the foreground.
  assert.equal(roku.state.installs, 2);
  assert.equal(roku.state.installed.md5, md5(files.rollback));
  assert.equal(roku.state.active, "dev");
  assert.equal(report.restoration.foreground, "rollback channel");
  assert.deepEqual(readdirSync(files.leases), [], "The device lease is released");
  for (const name of ["report.json", "screenshot.png", "difference.png", "console.json"])
    assert.ok(existsSync(join(files.root, "out", name)), name);
  assert.equal(JSON.parse(readFileSync(join(files.root, "out/report.json"))).status, "passed");
});

test("device smoke reports console crashes, missing text and screenshot differences, then returns Home", async (t) => {
  const files = workspace(t);
  const roku = await startFakeRoku({ titles: files.titles });
  t.after(() => roku.close());
  roku.state.onKey = (key) => {
    if (key === "Select") roku.writeConsole("BRIGHTSCRIPT: ERROR: roSGNode: fixture crash");
  };
  const white = screen(0, { background: [255, 255, 255] });
  writeFileSync(join(files.root, "white.png"), encodePng(white.width, white.height, white.rgb));
  const report = await runDeviceSmoke({
    ...quick,
    ...roku.ports,
    host: "127.0.0.1",
    password: PASSWORD,
    zip: join(files.root, "channel.zip"),
    reference: join(files.root, "white.png"),
    keys: ["Select"],
    expectText: ["Pressed 5 times"],
    timeoutMs: 200,
    output: join(files.root, "out"),
    leaseDirectory: files.leases,
  });
  assert.equal(report.status, "failed");
  assert.equal(report.failures.length, 3, report.failures.join("\n"));
  assert.match(report.failures[0], /check rendered text: Text never appeared.*Pressed 5 times/);
  assert.match(report.failures[1], /take screenshot: Screenshot differs from the reference/);
  assert.match(report.failures[2], /debug console reported 1 error line.*fixture crash/);
  assert.ok(report.screenshot.comparison.differentRatio > 0.5);
  assert.equal(roku.state.active, "home");
  assert.equal(report.restoration.foreground, "home");
  assert.deepEqual(readdirSync(files.leases), []);
});

test("device smoke presses keys only after this launch logs RNR_HOST_READY", async (t) => {
  const files = workspace(t);
  // The Scene is up at once, the installer's channel has already logged a
  // marker, and this launch becomes ready well after the first poll.
  const roku = await startFakeRoku({ titles: files.titles, readyDelayMs: 300 });
  t.after(() => roku.close());
  const report = await runDeviceSmoke({
    ...quick,
    ...roku.ports,
    host: "127.0.0.1",
    password: PASSWORD,
    zip: join(files.root, "channel.zip"),
    expectText: ["Pressed 2 times"],
    output: join(files.root, "out"),
    leaseDirectory: files.leases,
  });
  assert.deepEqual(report.failures, []);
  assert.deepEqual(roku.state.droppedKeys, []);
  assert.ok(report.steps.find((step) => step.name === "launch channel").ms >= 250);
});

test("device smoke fails before pressing keys when the channel never logs RNR_HOST_READY", async (t) => {
  const files = workspace(t);
  const roku = await startFakeRoku({ titles: files.titles, readyDelayMs: null });
  t.after(() => roku.close());
  const report = await runDeviceSmoke({
    ...quick,
    ...roku.ports,
    host: "127.0.0.1",
    password: PASSWORD,
    zip: join(files.root, "channel.zip"),
    timeoutMs: 200,
    output: join(files.root, "out"),
    leaseDirectory: files.leases,
  });
  assert.equal(report.status, "failed");
  assert.match(report.failures[0], /launch channel: .*RNR_HOST_READY after its first React commit/);
  // Restoration closes the channel; Home would suspend an instant-resume channel.
  assert.deepEqual(roku.state.keys, [], "No key is pressed");
  assert.equal(roku.state.active, "home");
  assert.deepEqual(readdirSync(files.leases), []);
  await assert.rejects(
    runDeviceSmoke({
      ...quick,
      host: "127.0.0.1",
      password: PASSWORD,
      zip: "x.zip",
      readyMarker: "READY",
    }),
    /must contain "RNR_"/,
  );
});

test("device smoke refuses a device whose installed channel is not the rollback ZIP", async (t) => {
  const files = workspace(t);
  const roku = await startFakeRoku({ titles: files.titles, installedZip: files.channel });
  t.after(() => roku.close());
  const report = await runDeviceSmoke({
    ...quick,
    ...roku.ports,
    host: "127.0.0.1",
    password: PASSWORD,
    zip: join(files.root, "channel.zip"),
    rollback: join(files.root, "rollback.zip"),
    output: join(files.root, "out"),
    leaseDirectory: files.leases,
  });
  assert.equal(report.status, "failed");
  assert.match(report.failures[0], /does not match the rollback ZIP/);
  assert.equal(roku.state.installs, 0, "Nothing is sideloaded");
  assert.equal(report.restoration, null);
  assert.deepEqual(readdirSync(files.leases), []);
});

test("device smoke waits its turn when another job holds the device lease", async (t) => {
  const files = workspace(t);
  const roku = await startFakeRoku({ titles: files.titles });
  t.after(() => roku.close());
  const held = lease(files.leases, "FAKE12345678");
  const report = await runDeviceSmoke({
    ...quick,
    ...roku.ports,
    host: "127.0.0.1",
    password: PASSWORD,
    zip: join(files.root, "channel.zip"),
    output: join(files.root, "out"),
    leaseDirectory: files.leases,
  });
  assert.equal(report.status, "failed");
  assert.match(report.failures[0], /Another job holds this device's lease/);
  assert.equal(roku.state.installs, 0);
  held(); // Throws if the smoke touched the other job's lease file.
});

test("the device smoke command explains missing device settings", () => {
  const env = { ...process.env };
  delete env.ROKU_HOST;
  delete env.ROKU_DEV_PASSWORD;
  const result = spawnSync(
    process.execPath,
    [resolve(packageRoot, "scripts/device-smoke.mjs"), "--zip=channel.zip"],
    { env, encoding: "utf8" },
  );
  assert.equal(result.status, 2);
  assert.match(result.stderr, /needs ROKU_HOST and ROKU_DEV_PASSWORD/);
  const zipless = spawnSync(process.execPath, [resolve(packageRoot, "scripts/device-smoke.mjs")], {
    env: { ...env, ROKU_HOST: "127.0.0.1", ROKU_DEV_PASSWORD: "x" },
    encoding: "utf8",
  });
  assert.equal(zipless.status, 2);
  assert.match(zipless.stderr, /--zip=PATH/);
});

/** Encode with every PNG row filter so the decoder's unfiltering is exercised. */
function filteredPng(width, height, rgb) {
  const stride = width * 3,
    rows = [];
  const at = (y, x) => (y < 0 || x < 0 ? 0 : rgb[y * stride + x]);
  for (let y = 0; y < height; y++) {
    const filter = y % 5,
      row = Buffer.alloc(stride + 1);
    row[0] = filter;
    for (let x = 0; x < stride; x++) {
      const left = at(y, x - 3),
        up = at(y - 1, x),
        corner = at(y - 1, x - 3);
      const estimate = left + up - corner;
      const [a, b, c] = [left, up, corner].map((v) => Math.abs(estimate - v));
      const paeth = a <= b && a <= c ? left : b <= c ? up : corner;
      const predictor = [0, left, up, (left + up) >> 1, paeth][filter];
      row[x + 1] = (at(y, x) - predictor) & 255;
    }
    rows.push(row);
  }
  const plain = encodePng(width, height, rgb);
  // Swap the IDAT chunk of the plain encoding for the filtered rows.
  const idat = deflateSync(Buffer.concat(rows));
  const header = plain.subarray(0, 33);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(idat.length);
  const chunk = Buffer.concat([Buffer.from("IDAT"), idat]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(chunk));
  return Buffer.concat([header, length, chunk, crc, plain.subarray(plain.length - 12)]);
}

test("screenshots decode from PNG and compare with a per-pixel tolerance", () => {
  const image = screen(3);
  for (let i = 0; i < image.rgb.length; i++) image.rgb[i] = (image.rgb[i] + i * 7) & 255;
  assert.deepEqual(decodePng(encodePng(WIDTH, HEIGHT, image.rgb)), image);
  assert.deepEqual(decodePng(filteredPng(WIDTH, HEIGHT, image.rgb)), image);
  const base = screen(1),
    nudged = screen(1);
  for (let i = 0; i < nudged.rgb.length; i++) nudged.rgb[i] = Math.min(255, nudged.rgb[i] + 10);
  const close = compareImages(nudged, base, { channelTolerance: 12, maxDifferentRatio: 0 });
  assert.equal(close.passed, true);
  assert.equal(close.differentPixels, 0);
  const far = compareImages(screen(5), base, { channelTolerance: 12, maxDifferentRatio: 0.1 });
  assert.equal(far.differentPixels, 32 * 10);
  assert.equal(far.passed, false, "The changed block covers about 14% of the screen");
  assert.match(
    compareImages({ width: 1, height: 1, rgb: Buffer.alloc(3) }, base).reason,
    /1x1 but the reference is 64x36/,
  );
  assert.throws(() => decodeImage(Buffer.from("GIF89a")), /PNG or JPEG/);
});

const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;
test(
  "JPEG screenshots decode through ffmpeg",
  { skip: !hasFfmpeg && "ffmpeg is not installed" },
  (t) => {
    const directory = mkdtempSync(join(tmpdir(), "roku-device-smoke-jpeg-"));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    const image = screen(2);
    writeFileSync(join(directory, "screen.png"), encodePng(WIDTH, HEIGHT, image.rgb));
    const converted = spawnSync("ffmpeg", [
      "-nostdin",
      "-v",
      "error",
      "-i",
      join(directory, "screen.png"),
      "-q:v",
      "2",
      join(directory, "screen.jpg"),
    ]);
    assert.equal(converted.status, 0);
    const jpeg = decodeImage(readFileSync(join(directory, "screen.jpg")));
    assert.equal(jpeg.width, WIDTH);
    assert.ok(compareImages(jpeg, image).passed, "JPEG noise stays inside the default tolerance");
  },
);
