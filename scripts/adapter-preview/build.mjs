// Offline development builds of the JavaScript, declarations and Roku sources.
// Never use an installed copy of a fork as the package being tested.
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  unlinkSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, resolve } from "node:path";

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
const root = resolve("renderer");
const read = (f) => JSON.parse(readFileSync(f));
const write = (f, v) => writeFileSync(f, JSON.stringify(v, null, 2) + "\n");
const repositories = read(new URL("sources.json", import.meta.url));
mkdirSync("artifacts", { recursive: true });
const build = mkdtempSync(resolve("artifacts/sources-"));
assert.equal(dirname(build), resolve("artifacts"));
assert.match(basename(build), /^sources-[A-Za-z0-9]+$/);
console.log(build);
const inventory = [];
const env = {
  ...process.env,
  npm_config_cache: resolve("artifacts/pack-cache"),
  npm_config_offline: "true",
  GIT_CEILING_DIRECTORIES: build,
};
function compile(stage, out, module, declarations, types) {
  const options = {
    target: "ES2022",
    module,
    moduleResolution: "bundler",
    customConditions: ["react-native-legacy-deep-imports"],
    jsx: "react-jsx",
    rootDir: "src",
    outDir: out,
    noCheck: true,
    types: [],
    esModuleInterop: true,
    skipLibCheck: true,
    declaration: declarations,
    allowJs: false,
    resolveJsonModule: true,
    ignoreDeprecations: "6.0",
  };
  if (types) options.declarationDir = types;
  write(resolve(stage, "tsconfig.roku-local.json"), {
    compilerOptions: options,
    include: ["src/**/*"],
    exclude: ["src/**/__tests__/**", "src/**/*.test.*", "src/**/*.spec.*"],
  });
  execFileSync(
    resolve(root, "node_modules/@typescript/native/bin/tsc"),
    ["-p", "tsconfig.roku-local.json"],
    {
      cwd: stage,
      stdio: "inherit",
      env,
    },
  );
  for (const file of globSync("src/**/*.{json,d.ts,ttf,png}", { cwd: stage })) {
    const target = resolve(stage, file.endsWith(".d.ts") && types ? types : out, file.slice(4));
    mkdirSync(dirname(target), { recursive: true });
    cpSync(resolve(stage, file), target);
  }
}
for (const [repo, info] of Object.entries(repositories))
  for (const item of info.packages) {
    const { name, directory, manifestVersion, version } = item;
    const src = resolve("checkouts", repo, directory),
      key = basename(name);
    const stage = resolve(build, "source", key);
    const pkg = read(resolve(src, "package.json"));
    assert.equal(pkg.name, name);
    assert.equal(pkg.version, manifestVersion);
    assert.equal(pkg.peerDependencies?.["react-native-roku"], "0.88.4-rc.0");
    console.log("Building", name);
    cpSync(src, stage, {
      recursive: true,
      verbatimSymlinks: true,
      filter: (file) =>
        ![
          "node_modules",
          ".env",
          ".git",
          ".npmrc",
          ".gradle",
          "Pods",
          "example",
          "examples",
          "e2e",
          "__tests__",
          "DerivedData",
        ].includes(basename(file)),
    });
    // Frozen workspace ranges from the reviewed distribution, never its generated code.
    const upstream = read(resolve("metadata", name, "package.json"));
    assert.equal(upstream.version, version);
    for (const group of [
      "dependencies",
      "optionalDependencies",
      "peerDependencies",
      "devDependencies",
    ])
      for (const [dep, range] of Object.entries(pkg[group] ?? {})) {
        if (!/^(workspace:|catalog:)/.test(range)) continue;
        const concrete = upstream[group]?.[dep];
        if (!concrete && group === "devDependencies") {
          delete pkg[group][dep];
          continue;
        }
        assert.ok(concrete && !concrete.startsWith("workspace:"), name + " " + dep);
        pkg[group][dep] = concrete;
      }
    if (manifestVersion !== version && !manifestVersion.endsWith("-roku.1")) pkg.version = version;
    pkg.private = true;
    pkg.name = "@react-native-roku/" + key + "-roku";
    pkg.repository = {
      type: "git",
      url: "git+https://github.com/react-native-roku/" + repo + ".git",
      directory,
    };
    delete pkg.publishConfig;
    write(resolve(stage, "package.json"), pkg);
    if (repo === "expo") {
      compile(stage, "build", "ESNext", true);
      const plugin = resolve(stage, "plugin");
      if (existsSync(resolve(plugin, "src"))) {
        compile(plugin, "build", "CommonJS", true);
        unlinkSync(resolve(plugin, "tsconfig.roku-local.json"));
      }
      if (name === "expo") {
        const template = resolve(build, "template");
        cpSync(resolve("checkouts/expo/templates/expo-template-bare-minimum"), template, {
          recursive: true,
        });
        const manifest = read(resolve(template, "package.json"));
        for (const [id, spec] of Object.entries(manifest.dependencies)) {
          if (spec === "workspace:~")
            manifest.dependencies[id] =
              "~" + read(resolve("checkouts/expo/packages", id, "package.json")).version;
        }
        write(resolve(template, "package.json"), manifest);
        const [tar] = JSON.parse(
          execFileSync(
            "npm",
            [
              "pack",
              "--offline",
              "--workspaces=false",
              "--ignore-scripts",
              "--pack-destination",
              build,
              "--json",
            ],
            { cwd: template, env, encoding: "utf8" },
          ),
        );
        cpSync(resolve(build, tar.filename), resolve(stage, "template.tgz"));
      }
    } else if (repo === "nativewind") compile(stage, "dist", "CommonJS", true);
    else if (name === "react-native-video") compile(stage, "lib", "CommonJS", true);
    else {
      const types = pkg.types?.includes("/src/") ? "lib/typescript/src" : "lib/typescript";
      compile(stage, "lib/module", "ESNext", true, types);
      if (pkg.main?.includes("commonjs")) compile(stage, "lib/commonjs", "CommonJS", false);
    }
    unlinkSync(resolve(stage, "tsconfig.roku-local.json"));
    const [report] = JSON.parse(
      execFileSync(
        "npm",
        [
          "pack",
          "--offline",
          "--workspaces=false",
          "--ignore-scripts",
          "--pack-destination",
          build,
          "--json",
        ],
        { cwd: stage, env, encoding: "utf8", maxBuffer: 16 << 20 },
      ),
    );
    const files = new Set(report.files.map((f) => f.path));
    for (const path of [
      pkg.main,
      pkg.types ?? pkg.typings,
      pkg.module,
      pkg["react-native-roku"].entry,
      pkg["react-native-roku"].buildPlugin,
      ...Object.values(pkg["react-native-roku"].files ?? {}),
    ].filter(Boolean)) {
      const local = path.replace(/^\.\//, "");
      assert.ok(
        ["", ".js", "/index.js"].some((ext) => files.has(local + ext)),
        name + " missing " + local,
      );
    }
    function checkTarget(target) {
      if (typeof target === "object" && target !== null) {
        for (const branch of Object.values(target)) checkTarget(branch);
      } else if (typeof target === "string" && target.startsWith("./") && !target.includes("*")) {
        assert.ok(files.has(target.slice(2)), name + " exports missing " + target);
      }
    }
    checkTarget(pkg.exports);
    const archive = resolve(build, key + ".tgz");
    if (report.filename !== key + ".tgz") {
      const { renameSync } = await import("node:fs");
      renameSync(resolve(build, report.filename), archive);
    }
    if (repo === "expo") {
      const notice = execFileSync("tar", ["-xzOf", archive, "package/roku/LICENSE"], {
        encoding: "utf8",
      });
      assert.ok(
        notice.includes(readFileSync("checkouts/expo/LICENSE", "utf8").trim()),
        name + " missing Expo attribution",
      );
    }
    inventory.push({
      ...item,
      relative: directory,
      repo,
      packageName: pkg.name,
      stagedVersion: pkg.version,
      config: pkg["react-native-roku"],
      sha256: createHash("sha256").update(readFileSync(archive)).digest("hex"),
    });
  }
assert.equal(inventory.length, 25);
assert.equal(new Set(inventory.map((item) => item.packageName)).size, inventory.length);
const aliases = Object.fromEntries(
  inventory.map((item) => [item.name, "npm:" + item.packageName + "@" + item.stagedVersion]),
);
assert.equal(
  aliases["react-native-video"],
  "npm:@react-native-roku/react-native-video-roku@6.20.0-roku.1",
);
write(resolve(build, "aliases.json"), aliases);
write(resolve(build, "inventory.json"), inventory);
writeFileSync("artifacts/sources", build + "\n");
console.log("Packed", inventory.length);
