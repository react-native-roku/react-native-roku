import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fixture } from "../navigation/device-fixture.mjs";

import { verifySavedLayout } from "./settings-storage.mjs";

const [mode, zip, receipt, output] = process.argv.slice(2);
assert.ok(["images", "settings", "settings-storage", "dense", "adapters", "large"].includes(mode));
mkdirSync(output, { mode: 0o700 });
const { client, sha256 } = await fixture(zip, receipt, process.env.ROKU_BENCHMARK_HOST);
const steps = [];
// Milliseconds from the key (or the launch) to each state, by step name.
const timings = {};
// The adapter tour's result for each check, by name ("PASS …" or "FAIL …").
let checks;
let since = Date.now();
async function expect(name, predicate) {
  const deadline = Date.now() + 12000;
  let xml = "";
  do {
    try {
      xml = await client.query("app-ui");
    } catch (error) {
      // A cold launch can temporarily lose the ECP tree. Preserve the last error.
      xml = "";
      if (Date.now() >= deadline) throw error;
      await wait(100);
      continue;
    }
    if (predicate(xml)) {
      writeFileSync(join(output, name + ".xml"), xml, { flag: "wx" });
      steps.push(name);
      timings[name] = Date.now() - since;
      return xml;
    }
    await wait(100);
  } while (Date.now() < deadline);
  writeFileSync(join(output, name + "-failed.xml"), xml, { flag: "wx" });
  throw Error("Expected native state: " + name);
}
const text = (xml, value) => xml.includes('text="' + value + '"');
const focus = (xml, name) =>
  [...xml.matchAll(/<[A-Za-z][^<>]*>/g)].some(
    ([tag]) => tag.includes('name="' + name + '"') && tag.includes('focused="true"'),
  );
try {
  if (mode === "images") {
    const image = (label, status) => (xml) =>
      text(xml, label) && text(xml, status) && focus(xml, "gallery-next");
    await expect("loaded", image("Packaged image", "loaded"));
    for (const [name, label, status] of [
      ["missing", "Missing image", "failed"],
      ["unmounted", "Unmounted image", "removed"],
      ["reloaded", "Packaged image", "loaded"],
    ]) {
      await client.keypress("Select");
      await expect(name, image(label, status));
    }
  } else if (mode === "adapters") {
    // Each library adapter called as an app would; the screen lists results.
    const xml = await expect("results", (xml) => /text="Adapters: \d+\/\d+ passed"/.test(xml));
    checks = Object.fromEntries(
      [...xml.matchAll(/text="([a-z-]+): ((?:PASS|FAIL)[^"]*)"/g)].map(([, name, result]) => [
        name,
        result,
      ]),
    );
    const failed = Object.entries(checks)
      .filter(([, result]) => result.startsWith("FAIL"))
      .map(([name, result]) => `${name} (${result.slice(5)})`);
    assert.deepEqual(failed, [], "Adapters failed on the device: " + failed.join(", "));
    assert.match(xml, /text="Adapters: 12\/12 passed"/);
    for (const name of ["tour-gradient", "tour-expo-gradient", "tour-svg", "tour-fast-image"])
      assert.ok(xml.includes(`name="${name}"`), `${name} is not in the scene`);
  } else if (mode === "large") {
    // A 1,500-module app: the first screen, then two screens opened from the
    // navigator, each with a dozen cards and five lists. Each screen shows its
    // own title, so a screen React.lazy is still loading does not count.
    const press = async (key) => {
      since = Date.now();
      await client.keypress(key);
    };
    await expect("initial", (xml) => text(xml, "Large app ready") && focus(xml, "large-open"));
    for (const index of [1, 2]) {
      await press("Select");
      await expect(
        `screen-${index}`,
        (xml) => text(xml, `Screen ${index}`) && !text(xml, "Loading") && focus(xml, "large-open"),
      );
    }
    for (const [step, ms] of Object.entries(timings))
      if (step !== "initial") assert.ok(ms <= 2500, `${step} took ${ms} ms, over its budget`);
  } else if (mode === "dense") {
    // A text-dense settings screen (about 300 layout nodes): the first frame,
    // focus moves along a row and down the rows, and a choice that changes a
    // row's layout in the middle of the screen.
    const press = async (key) => {
      since = Date.now();
      await client.keypress(key);
    };
    await expect("initial", (xml) => text(xml, "Dense settings") && focus(xml, "dense-0-0-0"));
    await press("Right");
    await expect("right-1", (xml) => focus(xml, "dense-0-0-1"));
    await press("Right");
    await expect("right-2", (xml) => focus(xml, "dense-0-0-2"));
    await press("Select");
    await expect(
      "chosen",
      (xml) => text(xml, "Chosen: Large") && !xml.includes('name="dense-0-0-2"'),
    );
    for (let row = 1; row <= 4; row++) {
      await press("Down");
      await expect("down-" + row, (xml) =>
        [0, 1, 2].some((index) => focus(xml, `dense-0-${row}-${index}`)),
      );
    }
    // Loose budgets that a screen laid out again in full on every commit
    // exceeds; ECP polling adds up to about 150 ms to each.
    for (const [step, ms] of Object.entries(timings))
      if (step !== "initial")
        assert.ok(
          ms <= (step === "chosen" ? 2500 : 1000),
          `${step} took ${ms} ms, over its budget`,
        );
  } else if (mode === "settings-storage") {
    await verifySavedLayout(client, expect, (name, value) =>
      writeFileSync(join(output, name + ".json"), value, { flag: "wx" }),
    );
  } else {
    // The letter-spaced and the shadowed lines are Posters drawn by the native
    // text raster; a raster that stalls leaves the screen blank, so both must
    // have loaded.
    const raster = (xml) =>
      ["settings-tracked", "settings-shadowed"].every((name) =>
        [...xml.matchAll(/<Poster\b[^<>]*>/g)].some(
          ([tag]) =>
            tag.includes(`name="${name}"`) &&
            /uri="tmp:\/react-native-roku-text-[^"]+\.png"/.test(tag) &&
            tag.includes('loadStatus="3"'),
        ),
      );
    const closed = (xml) =>
      focus(xml, "settings-edit") &&
      text(xml, "Guest") &&
      !text(xml, "Profile name") &&
      raster(xml);
    await expect("initial", closed);
    for (const key of ["Back", "Select"]) {
      await client.keypress("Select");
      await expect(
        "opened-" + key,
        (xml) => text(xml, "Profile name") && focus(xml, "settings-done"),
      );
      await client.keypress(key);
      await expect("restored-" + key, closed);
    }
  }
  writeFileSync(
    join(output, "summary.json"),
    JSON.stringify({ sha256, steps, timings, ...(checks ? { checks } : {}), passed: true }),
    {
      flag: "wx",
    },
  );
} catch (error) {
  writeFileSync(
    join(output, "summary.json"),
    JSON.stringify({
      sha256,
      steps,
      ...(checks ? { checks } : {}),
      passed: false,
      error: error.message,
    }),
    { flag: "wx" },
  );
  throw error;
}
