import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fixture } from "../navigation/device-fixture.mjs";

import { decode } from "../clipping/score.mjs";
import { verifySavedLayout } from "./settings-storage.mjs";
import { screenBox, tourPixels } from "./tourPixels.mjs";

const [mode, zip, receipt, output] = process.argv.slice(2);
assert.ok(
  [
    "images",
    "settings",
    "settings-storage",
    "settings-typing",
    "dense",
    "adapters",
    "large",
    "stack",
    "stack-soak",
  ].includes(mode),
);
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
    const { data, format } = await client.screenshot(process.env.ROKU_DEV_PASSWORD);
    writeFileSync(join(output, "results." + format), data, { flag: "wx" });
    checks = {
      ...Object.fromEntries(
        [...xml.matchAll(/text="([a-z0-9-]+): ((?:PASS|FAIL)[^"]*)"/g)].map(([, name, result]) => [
          name,
          result,
        ]),
      ),
      ...tourPixels(decode(data), xml),
    };
    const failed = Object.entries(checks)
      .filter(([, result]) => result.startsWith("FAIL"))
      .map(([name, result]) => `${name} (${result.slice(5)})`);
    assert.deepEqual(failed, [], "Adapters failed on the device: " + failed.join(", "));
    assert.match(xml, /text="Adapters: 23\/23 passed"/);
    assert.equal(screenBox(xml, "tour-animated")?.width, 200, "The animated box did not widen");
    assert.ok(text(xml, "Tile 0") && text(xml, "Tile 2"), "FlashList drew no tiles");
  } else if (mode === "stack-soak") {
    // Repeated pushes and pops: open two screens of 12 cards and go back twice,
    // ROKU_SOAK_ROUNDS times (default 100). Every 10 rounds record the
    // channel's memory and SceneGraph node count; after the first 10 rounds the
    // node count must return to the same value and memory must not keep growing.
    const rounds = Number(process.env.ROKU_SOAK_ROUNDS ?? 100);
    let step = 0;
    const at = async (key, level, card) => {
      await client.keypress(key);
      await expect(`${++step}-s${level}-c${card}`, (xml) => focus(xml, `s${level}-c${card}`));
    };
    const count = (xml) => (xml.match(/<[A-Za-z][^<>]*>/g) ?? []).length;
    const sample = async (round) => {
      const perf = await client.query("chanperf");
      const number = (tag) => Number(new RegExp(`<${tag}>(\\d+)</${tag}>`).exec(perf)?.[1]);
      // app-ui is the rendered tree; sgnodes/all also lists detached nodes that
      // SceneGraph has not collected yet, so it is recorded but not compared.
      const all = await client.query("sgnodes/all");
      return {
        round,
        anon: number("anon"),
        used: number("used"),
        tree: count(await client.query("app-ui")),
        allNodes: count(all),
        all,
      };
    };
    const samples = [];
    await expect("start", (xml) => focus(xml, "s1-c0"));
    for (let round = 1; round <= rounds; round++) {
      await at("Select", 2, 0);
      await at("Select", 3, 0);
      await at("Back", 2, 0);
      await at("Back", 1, 0);
      if (round % 10 === 0) samples.push(await sample(round));
    }
    writeFileSync(join(output, "sgnodes-last.xml"), samples.at(-1)?.all ?? "", { flag: "wx" });
    writeFileSync(
      join(output, "soak.json"),
      JSON.stringify(
        samples.map(({ all: _all, ...entry }) => entry),
        null,
        2,
      ),
    );
    assert.ok(samples.length >= 2, "Too few memory samples");
    // Back on the first screen the rendered tree is the same every round.
    for (const entry of samples)
      assert.equal(entry.tree, samples[0].tree, `The tree changed by round ${entry.round}`);
    // Memory grows while caches warm up; over the second half it must stay flat.
    const middle = samples[Math.floor(samples.length / 2) - 1],
      last = samples.at(-1);
    const growth = (last.anon || last.used) - (middle.anon || middle.used);
    assert.ok(
      growth < 2 * 1024 * 1024,
      `Memory grew ${Math.round(growth / 1024)} KiB from round ${middle.round} to ${last.round}`,
    );
  } else if (mode === "stack") {
    // Three screens of 4 × 3 cards: browse each, open the next from a card, then
    // Back twice. Focus must return to each opener, though the viewer focused
    // 29 cards in all, more than focus recovery once remembered.
    let step = 0;
    const move = async (key, level, card) => {
      await client.keypress(key);
      await expect(`${++step}-s${level}-c${card}`, (xml) => focus(xml, `s${level}-c${card}`));
    };
    // From the first card, across the top row, down, back along the middle
    // row, down, and across the bottom row: every card once.
    const everyCard = [
      ["Right", 1],
      ["Right", 2],
      ["Right", 3],
      ["Down", 7],
      ["Left", 6],
      ["Left", 5],
      ["Left", 4],
      ["Down", 8],
      ["Right", 9],
      ["Right", 10],
      ["Right", 11],
    ];
    await expect("start", (xml) => focus(xml, "s1-c0"));
    for (const [key, card] of [
      ["Right", 1],
      ["Right", 2],
      ["Down", 6],
      ["Right", 7],
    ])
      await move(key, 1, card);
    await move("Select", 2, 0);
    for (const [key, card] of everyCard) await move(key, 2, card);
    await move("Select", 3, 0);
    for (const [key, card] of everyCard) await move(key, 3, card);
    await move("Back", 2, 11);
    await move("Back", 1, 7);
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
  } else if (mode === "settings-typing") {
    // Typing through Roku's keyboard dialog: open the profile modal, select the
    // name field, replace "Guest" with "Ana" using ECP's literal keys, choose
    // OK, close the modal, and read the new name on the screen.
    await expect("initial", (xml) => focus(xml, "settings-edit") && text(xml, "Guest"));
    await client.keypress("Select");
    await expect("opened", (xml) => text(xml, "Profile name") && focus(xml, "settings-done"));
    await client.keypress("Up");
    await expect("field", (xml) => focus(xml, "settings-name"));
    await client.keypress("Select");
    const dialog = (xml) => /name="rnr-text-entry-\d+"/.test(xml);
    await expect("keyboard", dialog);
    for (let index = 0; index < "Guest".length; index++) await client.keypress("Backspace");
    for (const letter of "Ana") await client.keypress("Lit_" + letter);
    await expect("typed", (xml) => dialog(xml) && text(xml, "Ana"));
    // Down moves from the keys to the dialog's buttons; OK is the first.
    const okFocused = (xml) =>
      /<StdDlgButton[^<>]*focused="true"[^<>]*>(?:(?!<\/StdDlgButton>)[\s\S])*?text="OK"/.test(xml);
    let found = false;
    for (let index = 0; index < 8 && !found; index++) {
      await client.keypress("Down");
      await wait(400);
      const xml = await client.query("app-ui");
      writeFileSync(join(output, `down-${index}.xml`), xml, { flag: "wx" });
      found = okFocused(xml);
    }
    assert.ok(found, "The keyboard dialog's OK button never took focus");
    await client.keypress("Select");
    await expect(
      "entered",
      (xml) => !dialog(xml) && text(xml, "Ana") && focus(xml, "settings-name"),
    );
    await client.keypress("Down");
    await expect("done-focused", (xml) => focus(xml, "settings-done"));
    await client.keypress("Select");
    await expect(
      "closed",
      (xml) => !text(xml, "Profile name") && text(xml, "Ana") && focus(xml, "settings-edit"),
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
