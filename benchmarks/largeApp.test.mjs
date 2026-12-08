import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, normalize, resolve } from "node:path";
import test from "node:test";
import { largeAppModules, writeLargeApp } from "./consumers/largeApp.mjs";

test("the large app has 1,500 modules, all reachable from the navigator and the frame, eager or lazy", () => {
  const directory = mkdtempSync(join(tmpdir(), "roku-large-app-"));
  try {
    const files = writeLargeApp(directory);
    assert.equal(files.size, 1500);
    assert.equal(largeAppModules, 1500);
    const size = [...files.values()].reduce((sum, source) => sum + source.length, 0);
    assert.ok(size > 1_500_000 && size < 2_500_000, `${size} bytes`);
    // The same source every time, so the fixture cache key and the bundle are stable.
    assert.deepEqual(writeLargeApp(directory), files);

    const resolveImport = (from, specifier) => {
      const base = normalize(join(dirname(from), specifier));
      const found = [".ts", ".tsx"]
        .map((extension) => base + extension)
        .find((name) => files.has(name));
      assert.ok(found, `${from} imports missing ${specifier}`);
      return found;
    };
    const reached = new Set();
    const visit = (name) => {
      if (reached.has(name)) return;
      reached.add(name);
      for (const [, specifier] of files.get(name).matchAll(/(?:from |import\()"(\.[^"]+)"/g))
        visit(resolveImport(name, specifier));
    };
    // Large.tsx imports these two.
    visit("screens.ts");
    visit("Frame.tsx");
    assert.equal(reached.size, files.size);
    assert.match(readFileSync(resolve(directory, "screens/Screen0.tsx"), "utf8"), /large-open/);
    // The lazy variant reaches the same modules, 39 screens through React.lazy.
    const lazy = writeLargeApp(directory, { lazy: true });
    assert.equal(lazy.size, files.size);
    assert.equal(lazy.get("screens.ts").match(/lazy\(\(\) => import\(/g).length, 39);
    files.clear();
    for (const [name, source] of lazy) files.set(name, source);
    reached.clear();
    visit("screens.ts");
    visit("Frame.tsx");
    assert.equal(reached.size, files.size);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
