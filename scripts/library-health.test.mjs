import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { formatHealth, libraryHealth } from "./library-health.mjs";

/** A temporary packages folder. `files` are paths inside it. */
function packages(t, files) {
  const root = mkdtempSync(resolve(tmpdir(), "rnr-library-health-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, contents] of Object.entries(files)) {
    const target = resolve(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, typeof contents === "string" ? contents : JSON.stringify(contents));
  }
  return root;
}
test("lists observed operations from a packed companion and a library's own binding", async (t) => {
  const devices = [
    { model: "4850X", os: "16.0.4" },
    { model: "3840R", os: "16.0.4" },
  ];
  const root = packages(t, {
    "family/package.json": {
      name: "companion-family",
      version: "0.2.0",
      peerDependencies: { "@scope/lib-one": "~1.0.0", "lib-b": "~2.1.0" },
      "react-native-roku": {
        binding: 1,
        libraries: { "@scope/lib-one": {}, "lib-b": { files: { "src/search": "./search.ts" } } },
      },
    },
    "family/roku-inventory.json": {
      "@scope/lib-one": { class: "binding", lines: 32, tested: "1.0.0", privateImports: [] },
      "lib-b": {
        class: "replacement",
        lines: 9,
        tested: "2.1.1",
        privateImports: ["lib-b/src/api"],
      },
    },
    "family/roku-support.json": {
      "@scope/lib-one": {
        read: { status: "tv", devices, cost: "Stick +1 MiB | Ultra +2 MiB" },
        write: { status: "host" },
      },
      "lib-b": { pick: { status: "unsupported", reason: "ERR_UNAVAILABLE | pick" } },
    },
    "own/package.json": {
      name: "example",
      version: "1.2.3",
      "react-native-roku": { nativeModules: { Example: "./roku/Example.ts" } },
    },
    "own/roku-support.json": { example: { create: { status: "host" } } },
    "old/package.json": { name: "old", "react-native-roku": { for: "old-library" } },
    "old/roku/coverage.ts": 'throw Error("Do not execute library code")',
  });
  const rows = await libraryHealth(root);
  assert.deepEqual(
    rows.map(({ library, operation, status }) => [library, operation, status]),
    [
      ["@scope/lib-one", "read", "tv"],
      ["@scope/lib-one", "write", "host"],
      ["lib-b", "pick", "unsupported"],
      ["example", "create", "host"],
    ],
  );
  assert.deepEqual(rows[0].devices, devices);
  assert.equal(rows[0].range, "~1.0.0");
  assert.equal(rows[3].range, "1.2.3");
  assert.deepEqual(await libraryHealth(resolve(root, "own")), [rows[3]]);
  const table = formatHealth(rows);
  assert.equal(rows[0].cost, "Stick +1 MiB | Ultra +2 MiB");
  assert.match(table, /Measured cost/);
  assert.ok(table.includes("| @scope/lib-one | binding | 32 | 1.0.0 |"));
  assert.ok(table.includes("| lib-b | replacement | 9 | 2.1.1 |"));
  assert.ok(table.includes("lib-b/src/api"));
  assert.equal(rows[3].class, "binding");
  assert.match(table, /Stick \+1 MiB &#124; Ultra \+2 MiB/);
  assert.match(table, /4850X \(Roku OS 16\.0\.4\), 3840R/);
  assert.match(table, /ERR_UNAVAILABLE &#124; pick/);
  assert.doesNotMatch(table, /works|partial|old-library/i);
});

test("requires evidence for the named operation", async (t) => {
  const root = packages(t, {
    "package.json": { name: "companion", "react-native-roku": { for: "example" } },
  });
  const check = (result, message, name = "example") => {
    writeFileSync(resolve(root, "roku-support.json"), JSON.stringify({ [name]: { open: result } }));
    return assert.rejects(libraryHealth(root), message);
  };
  await check({ status: "tv" }, /model and OS/);
  await check({ status: "tv", devices: [{ model: "4850X" }] }, /model and OS/);
  await check({ status: "works" }, /tv, host or unsupported/);
  await check({ status: "unsupported" }, /documented error/);
  await check({ status: "host", cost: 0 }, /measured cost/);
  await check({ status: "host" }, /undeclared library/, "other");
});

test("distinguishes a platform file from a replacement of shared code", async (t) => {
  const inventory = {
    class: "platform file",
    lines: 12,
    tested: "2.0.0",
    privateImports: [],
    platformFiles: { "src/Button": "src/Button.roku.tsx" },
  };
  const root = packages(t, {
    "views/package.json": {
      name: "views",
      "react-native-roku": { libraries: { buttons: { files: { "src/Button": "./Button.tsx" } } } },
    },
    "views/roku-support.json": { buttons: { render: { status: "host" } } },
    "views/roku-inventory.json": { buttons: inventory },
  });
  assert.equal((await libraryHealth(root))[0].class, "platform file");
  writeFileSync(
    resolve(root, "views/roku-inventory.json"),
    JSON.stringify({ buttons: { ...inventory, platformFiles: { other: "other.roku.ts" } } }),
  );
  await assert.rejects(libraryHealth(root), /invalid platform file/);
});
