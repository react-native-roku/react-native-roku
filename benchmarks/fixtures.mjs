// node benchmarks/fixtures.mjs RUNTIME.tgz OUT_DIR [--only=shelf,holdout,...] [--no-cache]
//
// Builds the device fixtures that the gates, A/B comparisons, clipping check and soak
// use, all at once, and keeps only what a device run reads: each fixture's top-level
// files (ZIPs, inputs.json, zips.json) and the starter's dist/roku-app.zip. The build
// trees (a few hundred MB each) are deleted. Results are cached under
// .local/fixture-cache/<key>, keyed by the runtime archive and every fixture source,
// so an unchanged candidate is not rebuilt.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { networkInterfaces } from "node:os";
import { dirname, join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");

/** Where the Roku reaches benchmarks/media/serve.mjs: ROKU_MEDIA_ORIGIN, else this host's LAN address. */
export function mediaOrigin() {
  if (process.env.ROKU_MEDIA_ORIGIN) return process.env.ROKU_MEDIA_ORIGIN;
  const address = Object.values(networkInterfaces())
    .flat()
    .find((entry) => entry?.family === "IPv4" && !entry.internal)?.address;
  assert.ok(address, "No LAN address for the media server; set ROKU_MEDIA_ORIGIN");
  return `http://${address}:8099`;
}
const shelfEnv = {
  ROKU_SHELF_WORKLOAD: "catalog",
  ROKU_SHELF_MARKS: "0",
  ROKU_SHELF_ACTIVATION: "0",
};

const media = ["video", "expo-video", "tracks"];

/** Every fixture: how to build it into `dir`, and which nested files a run reads. */
export const fixtures = {
  shelf: {
    command: (tgz, dir) => ["node", ["benchmarks/shelf/prepare.mjs", tgz, dir, "react"], shelfEnv],
  },
  holdout: {
    command: (tgz, dir) => ["node", ["benchmarks/navigation/holdout/prepare.mjs", tgz, dir]],
  },
  hello: { nested: ["dist/roku-app.zip"], starter: true },
  // The starter with the host's startup phase markers (src/scene/startupTrace.ts).
  "hello-trace": {
    nested: ["dist/roku-app.zip"],
    starter: true,
    env: { RNR_STARTUP_TRACE: "1" },
  },
  images: {
    command: (tgz, dir) => ["node", ["benchmarks/consumers/prepare.mjs", tgz, dir, "images"]],
  },
  settings: {
    command: (tgz, dir) => ["node", ["benchmarks/consumers/prepare.mjs", tgz, dir, "settings"]],
  },
  catalog: {
    command: (tgz, dir) => ["node", ["benchmarks/consumers/prepare.mjs", tgz, dir, "catalog"]],
  },
  dense: {
    command: (tgz, dir) => ["node", ["benchmarks/consumers/prepare.mjs", tgz, dir, "dense"]],
  },
  adapters: {
    command: (tgz, dir) => ["node", ["benchmarks/consumers/prepare.mjs", tgz, dir, "adapters"]],
  },
  large: {
    command: (tgz, dir) => ["node", ["benchmarks/consumers/prepare.mjs", tgz, dir, "large"]],
  },
  "large-lazy": {
    command: (tgz, dir) => ["node", ["benchmarks/consumers/prepare.mjs", tgz, dir, "large-lazy"]],
  },
  stack: {
    command: (tgz, dir) => ["node", ["benchmarks/consumers/prepare.mjs", tgz, dir, "stack"]],
  },
  ...Object.fromEntries(
    media.map((name) => [
      name,
      {
        command: (tgz, dir) => [
          "node",
          ["benchmarks/consumers/prepare.mjs", tgz, dir, name],
          { ROKU_MEDIA_ORIGIN: mediaOrigin() },
        ],
      },
    ]),
  ),
  clipping: {
    command: (tgz, dir) => ["node", ["benchmarks/consumers/prepare.mjs", tgz, dir, "clipping"]],
  },
};

/** Sources whose change changes a fixture; the key also covers the runtime archive. */
const sourceRoots = [
  "benchmarks/shelf",
  "benchmarks/navigation/holdout",
  "benchmarks/consumers",
  "examples/minimal/src",
];

export function cacheKey(runtimeBytes, names) {
  const hash = createHash("sha256")
    .update(runtimeBytes)
    .update(
      JSON.stringify({
        names,
        shelfEnv,
        media: names.some((name) => media.includes(name)) ? mediaOrigin() : null,
      }),
    );
  const files = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard", ...sourceRoots],
    {
      cwd: root,
      encoding: "utf8",
    },
  )
    .split("\0")
    .filter(Boolean)
    .sort();
  for (const file of files) {
    const path = join(root, file);
    if (!existsSync(path)) continue;
    hash.update(file + "\0").update(readFileSync(path));
  }
  return hash.digest("hex").slice(0, 24);
}

function run(program, args, env, log) {
  return new Promise((resolvePromise, reject) => {
    const out = [];
    const child = spawn(program, args, { cwd: root, env: { ...process.env, ...env } });
    child.stdout.on("data", (chunk) => out.push(chunk));
    child.stderr.on("data", (chunk) => out.push(chunk));
    child.once("error", reject);
    child.once("close", (code) => {
      writeFileSync(log, Buffer.concat(out));
      if (code === 0) resolvePromise();
      else reject(Error(`${program} ${args.join(" ")} exited ${code}; see ${log}`));
    });
  });
}

async function buildOne(name, tgz, dir, logs) {
  const log = join(logs, name + ".log");
  if (fixtures[name].starter) {
    const tool = join(dirname(dir), name + "-tool");
    mkdirSync(tool, { recursive: true });
    execFileSync("tar", ["-xzf", tgz, "-C", tool]);
    await run(
      "node",
      [join(tool, "package/bin/react-native-roku.mjs"), "init", dir, "--package=file:" + tgz],
      {},
      log + ".init",
    );
    // Both versions of init include the counter. Keep the startup workload fixed.
    const config = join(dir, "roku.config.json");
    const manifest = JSON.parse(readFileSync(config, "utf8"));
    manifest.entry = "src/App.tsx";
    writeFileSync(config, JSON.stringify(manifest, null, 2) + "\n");
    for (const step of ["install", "build"])
      await new Promise((resolvePromise, reject) => {
        const out = [];
        const child = spawn("pnpm", [step], {
          cwd: dir,
          env: { ...process.env, ...fixtures[name].env },
        });
        child.stdout.on("data", (chunk) => out.push(chunk));
        child.stderr.on("data", (chunk) => out.push(chunk));
        child.once("error", reject);
        child.once("close", (code) => {
          writeFileSync(log + "." + step, Buffer.concat(out));
          code === 0
            ? resolvePromise()
            : reject(Error(`pnpm ${step} for ${name} exited ${code}; see ${log}.${step}`));
        });
      });
    return;
  }
  const [program, args, env] = fixtures[name].command(tgz, dir);
  await run(program, args, env, log);
}

/** Copies what a device run reads from a build tree into `target`. */
function keepArtifacts(name, built, target) {
  mkdirSync(target, { recursive: true });
  for (const entry of readdirSync(built)) {
    const path = join(built, entry);
    if (statSync(path).isFile()) copyFileSync(path, join(target, entry));
  }
  for (const nested of fixtures[name].nested ?? []) {
    mkdirSync(dirname(join(target, nested)), { recursive: true });
    copyFileSync(join(built, nested), join(target, nested));
  }
}

export async function buildFixtures(runtime, output, { only, cache = true } = {}) {
  const names = only ?? Object.keys(fixtures);
  for (const name of names) assert.ok(fixtures[name], "Unknown fixture: " + name);
  const tgz = resolve(runtime);
  const bytes = readFileSync(tgz);
  const key = cacheKey(bytes, names);
  const cacheRoot = join(root, ".local/fixture-cache");
  const cached = join(cacheRoot, key);
  const started = Date.now();
  let hit = cache && existsSync(join(cached, "manifest.json"));
  if (!hit) {
    const work = join(cacheRoot, "build-" + randomUUID());
    const staged = join(work, "artifacts");
    const logs = join(staged, "logs");
    mkdirSync(logs, { recursive: true });
    try {
      // Each prepare script installs its own app; they share pnpm's store, so they run together.
      const results = await Promise.allSettled(
        names.map((name) => buildOne(name, tgz, join(work, "trees", name), logs)),
      );
      const failed = results
        .map((result, index) => [names[index], result])
        .filter(([, result]) => result.status === "rejected");
      if (failed.length)
        throw Error(failed.map(([name, result]) => `${name}: ${result.reason.message}`).join("\n"));
      for (const name of names) keepArtifacts(name, join(work, "trees", name), join(staged, name));
      writeFileSync(
        join(staged, "manifest.json"),
        JSON.stringify(
          {
            key,
            runtimeSha256: createHash("sha256").update(bytes).digest("hex"),
            names,
            builtAt: new Date().toISOString(),
            seconds: Math.round((Date.now() - started) / 1000),
          },
          null,
          2,
        ) + "\n",
      );
      if (cache) {
        rmSync(cached, { recursive: true, force: true });
        renameSync(staged, cached);
      } else {
        cpSync(staged, output, { recursive: true });
      }
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }
  if (cache) cpSync(cached, output, { recursive: true });
  copyFileSync(tgz, join(output, "runtime.tgz"));
  return { key, hit, seconds: Math.round((Date.now() - started) / 1000), output: resolve(output) };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const [runtime, output] = args.filter((arg) => !arg.startsWith("--"));
  assert.ok(
    runtime && output,
    "Usage: node benchmarks/fixtures.mjs RUNTIME.tgz OUT_DIR [--only=a,b] [--no-cache]",
  );
  const only = args
    .find((arg) => arg.startsWith("--only="))
    ?.slice(7)
    .split(",");
  const result = await buildFixtures(runtime, output, {
    only,
    cache: !args.includes("--no-cache"),
  });
  console.log(JSON.stringify(result));
}
