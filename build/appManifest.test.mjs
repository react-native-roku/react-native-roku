import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import test from "node:test";
test("static Expo config excludes private fields before code generation", async (t) => {
  const { expoAppConfig } = await import("./appManifest.mjs");
  const root = mkdtempSync(resolve(tmpdir(), "roku-public-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const secret = "private-marker";
  writeFileSync(
    resolve(root, "app.json"),
    JSON.stringify({
      expo: {
        name: "App",
        extra: { public: true },
        _internal: secret,
        mods: secret,
        hooks: secret,
        ios: { config: secret, bundleIdentifier: "id" },
        android: { config: secret },
        updates: {
          url: "https://example.org",
          codeSigningCertificate: secret,
          codeSigningMetadata: secret,
        },
      },
    }),
  );
  assert.deepEqual(expoAppConfig(root), {
    name: "App",
    extra: { public: true },
    ios: { bundleIdentifier: "id" },
    android: {},
    updates: { url: "https://example.org" },
  });
});
