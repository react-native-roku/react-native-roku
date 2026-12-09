import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const zip = resolve("dist/roku-app-development.zip");
const profile = JSON.parse(
  execFileSync("unzip", ["-p", zip, "build-profile.json"], { encoding: "utf8" }),
);
assert.equal(profile.profile, "development");
const resources = [
  "media/qualification.mp3",
  "csfake/rnr-test-store.json",
  "csfake/GetCatalog.xml",
  "csfake/GetPurchases.xml",
  "csfake/PlaceOrder.xml",
  "csfake/CheckOrder.xml",
];
const config = JSON.parse(readFileSync(resources[1], "utf8"));
assert.equal(config.testMode, true);
assert.deepEqual(Object.keys(config.products), ["TS1"]);
execFileSync("zip", ["-q", "-X", zip, ...resources]);
execFileSync("unzip", ["-tq", zip]);
for (const resource of resources)
  assert.deepEqual(execFileSync("unzip", ["-p", zip, resource]), readFileSync(resource));
