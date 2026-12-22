import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, realpathSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { storeAndCrashEntry } from "../legacy/storeAndCrashEntries.mjs";
test("Roku retains upstream exports and overrides only named platform exports", (t) => {
  const dir = mkdtempSync(resolve(tmpdir(), "roku-overlay-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, method] of [
    ["@sentry/react-native", "nativeCrash"],
    ["react-native-iap", "requestPurchase"],
    ["@datadog/mobile-react-native", "DatadogProvider"],
  ]) {
    const pkgDir = resolve(dir, "node_modules", name);
    mkdirSync(pkgDir, { recursive: true });
    writeFileSync(resolve(pkgDir, "package.json"), JSON.stringify({ name, main: "index.js" }));
    writeFileSync(resolve(pkgDir, "index.js"), "export const retained = 1");
    const entry = storeAndCrashEntry(name, resolve(dir, "app.js"), dir);
    const text = readFileSync(entry, "utf8");
    assert.ok(
      text.includes("export * from " + JSON.stringify(realpathSync(resolve(pkgDir, "index.js")))),
    );
    assert.ok(text.includes(method));
    assert.equal(storeAndCrashEntry(name, resolve(dir, "app.js"), dir), entry);
  }
  assert.equal(storeAndCrashEntry("other", "", dir), undefined);
});
