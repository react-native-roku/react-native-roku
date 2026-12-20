import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fixtureLock } from "../shelf/runtimeLock.mjs";
import { writeLargeApp } from "./largeApp.mjs";

const [archive, directory, screen = "catalog"] = process.argv.slice(2);
assert.ok(
  archive &&
    directory &&
    [
      "catalog",
      "images",
      "settings",
      "clipping",
      "video",
      "expo-video",
      "tracks",
      "dense",
      "adapters",
      "large",
      "large-lazy",
      "stack",
    ].includes(screen),
  "Usage: node prepare.mjs RENDERER.tgz NEW_DIRECTORY [catalog|images|settings|clipping|video|expo-video|tracks|dense|adapters|large|large-lazy|stack]",
);
const output = resolve(directory);
const app = join(output, "app"),
  extracted = join(output, "tool");
mkdirSync(output, { mode: 0o700 });
mkdirSync(extracted);
const bytes = readFileSync(archive);
const hash = (data) => createHash("sha256").update(data).digest("hex");
writeFileSync(join(output, "runtime.tgz"), bytes);
execFileSync("tar", ["-xf", join(output, "runtime.tgz"), "-C", extracted]);
execFileSync(
  process.execPath,
  [
    join(extracted, "package/bin/react-native-roku.mjs"),
    "init",
    app,
    "--package=file:../runtime.tgz",
  ],
  { stdio: "inherit" },
);
const entry = {
  catalog: "Catalog.tsx",
  images: "Gallery.tsx",
  settings: "Settings.tsx",
  clipping: "Clipping.tsx",
  video: "Video.tsx",
  "expo-video": "ExpoVideo.tsx",
  tracks: "Tracks.tsx",
  dense: "Dense.tsx",
  adapters: "Adapters.tsx",
  large: "Large.tsx",
  "large-lazy": "Large.tsx",
  stack: "Stack.tsx",
}[screen];
if (screen === "clipping") {
  for (const file of [entry, "coreUiFixture.tsx"])
    copyFileSync(
      join(import.meta.dirname, "../../examples/minimal/src", file),
      join(app, "src", file),
    );
} else if (screen !== "catalog") {
  copyFileSync(join(import.meta.dirname, entry), join(app, "src", entry));
}
if (screen.startsWith("large"))
  writeLargeApp(join(app, "src", "large"), { lazy: screen === "large-lazy" });
if (["video", "expo-video", "tracks"].includes(screen)) {
  // The media server (benchmarks/media/serve.mjs) must be reachable from the Roku.
  const origin = process.env.ROKU_MEDIA_ORIGIN;
  assert.match(
    origin ?? "",
    /^https?:\/\/[^/]+$/,
    "Set ROKU_MEDIA_ORIGIN, e.g. http://192.168.1.15:8099",
  );
  writeFileSync(
    join(app, "src", "videoOrigin.ts"),
    "export const MEDIA_ORIGIN = " + JSON.stringify(origin) + ";\n",
  );
}
const config = join(app, "roku.config.json");
const manifest = JSON.parse(readFileSync(config));
if (screen === "settings") manifest.storageNamespace = "rnr_settings_fixture";
manifest.entry = "src/" + entry;
writeFileSync(config, JSON.stringify(manifest, null, 2) + "\n");
// Use the same reviewed overrides for both old and new initializer archives.
copyFileSync(
  join(import.meta.dirname, "../shelf/react/pnpm-workspace.yaml"),
  join(app, "pnpm-workspace.yaml"),
);
// The lockfile names the renderer as file:../runtime.tgz; pin it to this
// archive's integrity and version so a frozen install accepts it.
writeFileSync(join(app, "pnpm-lock.yaml"), fixtureLock(join(output, "runtime.tgz")));
for (const args of [
  ["install", "--frozen-lockfile"],
  ["run", "typecheck"],
  ["run", "build"],
])
  execFileSync("pnpm", args, { cwd: app, stdio: "inherit" });
const zip = join(app, "dist/roku-app.zip");
execFileSync("unzip", ["-tq", zip]);
copyFileSync(zip, join(output, "fixture.zip"));
writeFileSync(
  join(output, "inputs.json"),
  JSON.stringify(
    {
      archiveSha256: hash(bytes),
      zipSha256: hash(readFileSync(zip)),
      screen,
      entrySha256: hash(readFileSync(join(app, "src", entry))),
      lockSha256: hash(readFileSync(join(app, "pnpm-lock.yaml"))),
    },
    null,
    2,
  ) + "\n",
);
