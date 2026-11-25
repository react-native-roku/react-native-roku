import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createRokuDeviceClient, parseActiveApp, parseMediaPlayer } from "../../build/device.mjs";
import { identify, installed } from "./lab.mjs";

const [rollback, output] = process.argv.slice(2);
const host = process.env.ROKU_BENCHMARK_HOST;
const leaseDirectory = process.env.ROKU_LEASE_DIR;
assert.ok(
  rollback && output && host && leaseDirectory,
  "Set ROKU_BENCHMARK_HOST and ROKU_LEASE_DIR. Run verify-restoration.mjs ORIGINAL.zip NEW.json.",
);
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
const original = identify(resolve(rollback));
const installer = new RokuDevice(host, target.password);
const client = createRokuDeviceClient({ host });
const [page, app, media, facts] = await Promise.all([
  installer.fetchRoute("plugin_install").then((response) => response.text()),
  client.query("active-app"),
  client.query("media-player"),
  client.query("device-info"),
]);
assert.ok(installed(page, original), "Restored installer digest or byte count differs");
assert.deepEqual(parseActiveApp(app), { id: "dev", name: original.title });
const playback = parseMediaPlayer(media).state;
assert.ok(["close", "none"].includes(playback), "Playback remains active");
const serial = /<serial-number>([^<]+)<\/serial-number>/.exec(facts)?.[1];
assert.match(serial ?? "", /^[\da-z-]{8,128}$/i, "Missing device serial for lease verification");
const leaseKey = createHash("sha256").update(serial.toLowerCase()).digest("hex");
assert.ok(!existsSync(join(leaseDirectory, leaseKey + ".lock")), "The device lease is still held");
const receipt = {
  observedAt: new Date().toISOString(),
  rollbackSha256: original.sha256,
  installedDigestAndBytesMatch: true,
  foreground: "rollback",
  playback,
  leaseReleased: true,
};
writeFileSync(output, JSON.stringify(receipt, null, 2) + "\n", { flag: "wx", mode: 0o600 });
