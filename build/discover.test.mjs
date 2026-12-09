import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describeDevices, parseDeviceInfo, ssdpRokuHost } from "./discover.mjs";
import { runRokuDeviceCommand } from "./deviceRun.mjs";

test("accepts Roku ECP replies from a local sender and ignores other devices", () => {
  assert.equal(
    ssdpRokuHost(
      "HTTP/1.1 200 OK\r\nCache-Control: max-age=3600\r\nST: roku:ecp\r\nLOCATION: http://192.168.1.125:8060/\r\nUSN: uuid:roku:ecp:X0000\r\n\r\n",
      "192.168.1.125",
    ),
    "192.168.1.125",
  );
  assert.equal(
    ssdpRokuHost(
      "HTTP/1.1 200 OK\r\nST: urn:dial-multiscreen-org:service:dial:1\r\nLOCATION: http://10.0.0.9:8008/\r\n",
      "10.0.0.9",
    ),
    undefined,
  );
  assert.equal(
    ssdpRokuHost("HTTP/1.1 200 OK\r\nST: roku:ecp\r\nLOCATION: not a url\r\n", "192.168.1.125"),
    undefined,
  );
});

test("summarizes device-info and says how to turn on developer mode", () => {
  const ultra = parseDeviceInfo(
    "192.168.1.125",
    "<device-info><friendly-device-name>Roku Ultra</friendly-device-name><model-name>Ultra</model-name><model-number>4850X</model-number><software-version>16.0.4</software-version><developer-enabled>true</developer-enabled></device-info>",
  );
  assert.deepEqual(ultra, {
    host: "192.168.1.125",
    name: "Roku Ultra",
    model: "Ultra 4850X",
    os: "16.0.4",
    developer: true,
  });
  const text = describeDevices([
    ultra,
    { host: "192.168.1.40", name: "Bedroom", developer: false },
  ]);
  assert.match(text, /^Found 2 Rokus:/);
  assert.match(
    text,
    /192\.168\.1\.125 +Roku Ultra \(Ultra 4850X, Roku OS 16\.0\.4\) +developer mode on/,
  );
  assert.match(text, /run --device 192\.168\.1\.125/);
  assert.match(text, /Home ×3, Up ×2, Right, Left, Right, Left, Right/);
  assert.match(describeDevices([]), /No Roku answered/);
});

test("run uses the one Roku in developer mode when no address is configured", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "roku-run-discover-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "package.json"), "{}");
  writeFileSync(join(root, "roku.config.json"), JSON.stringify({ name: "T", entry: "App.tsx" }));
  writeFileSync(join(root, "App.tsx"), "export default () => null;");
  const output = [];
  const stdout = { write: (text) => output.push(text) };
  const run = (devices) =>
    runRokuDeviceCommand([], { root, env: {}, human: true, stdout, discover: async () => devices });
  await assert.rejects(
    run([
      { host: "192.168.1.40", developer: false },
      { host: "192.168.1.125", name: "Roku Ultra", developer: true },
    ]),
    /ROKU_DEV_PASSWORD/,
  );
  assert.match(output.join(""), /Using the Roku at 192\.168\.1\.125 \(Roku Ultra\)/);
  await assert.rejects(
    run([
      { host: "192.168.1.40", developer: true },
      { host: "192.168.1.125", developer: true },
    ]),
    /2 Rokus in developer mode .*Pass --device/,
  );
  await assert.rejects(run([]), /react-native-roku devices lists the Rokus/);
});

test("a local discovery result uses the sender address", () => {
  assert.equal(
    ssdpRokuHost(
      "HTTP/1.1 200 OK\r\nST: roku:ecp\r\nLOCATION: http://roku.local:8060/\r\n",
      "192.168.1.125",
    ),
    "192.168.1.125",
  );
});

test("device names are printed on a single terminal line", () => {
  const device = { host: "192.168.1.125", name: "Living room\rRoku", developer: false };
  const output = describeDevices([device]);
  assert.match(output, /Living room Roku/);
  assert.doesNotMatch(output, /\r/);
});
