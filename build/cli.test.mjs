import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  cpSync,
  readFileSync,
  writeFileSync,
  existsSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { packageRoot } from "./index.mjs";
import { toolchain } from "./environment.mjs";
const cli = resolve(packageRoot, "bin/react-native-roku.mjs");
/** Runs Node with the CLI. On a Node newer than the tested one the CLI warns on
 * its first line; these assertions concern what follows. */
const nodeCli = (...args) => {
  const result = spawnSync(process.execPath, ...args);
  return typeof result.stderr === "string"
    ? {
        ...result,
        stderr: result.stderr.replace(
          /^Warning: Node \S+ is newer than the tested Node[^\n]*\n/,
          "",
        ),
      }
    : result;
};
test("Metro initialization selects its optional cohort and rejects invalid flags before mutation", () => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-init-metro-"));
  try {
    const app = resolve(root, "app");
    execFileSync(process.execPath, [
      cli,
      "init",
      app,
      "--bundler=metro",
      "--template=counter",
      "--package=file:/tmp/platform.tgz",
    ]);
    const manifest = JSON.parse(readFileSync(resolve(app, "package.json")));
    for (const [name, version] of Object.entries(toolchain.optionalPackages.metro))
      assert.equal(manifest.devDependencies[name], version);
    assert.equal(JSON.parse(readFileSync(resolve(app, "roku.config.json"))).bundler, "metro");
    assert.equal(JSON.parse(readFileSync(resolve(app, "roku.config.json"))).entry, "src/App.tsx");
    assert.match(
      readFileSync(resolve(app, "babel.config.cjs"), "utf8"),
      /@react-native\/babel-preset/,
    );
    for (const flags of [
      ["--template=unknown"],
      ["--template=counter", "--template=catalog"],
      ["--bundler=unknown"],
      ["--bundler=metro", "--bundler=esbuild"],
      ["--package=1", "--package=2"],
    ]) {
      const bad = resolve(root, "invalid");
      assert.throws(() =>
        execFileSync(process.execPath, [cli, "init", bad, ...flags], { stdio: "pipe" }),
      );
      assert.ok(!existsSync(bad));
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("build/dev profiles reject unknown or repeated flags before creating a project", () => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-profile-cli-"));
  try {
    for (const command of ["build", "dev"])
      for (const flags of [
        ["--profile=release"],
        ["--profile=constructor"],
        ["--profile="],
        ["--profile=production", "--profile=development"],
        ["--unknown"],
      ]) {
        assert.throws(
          () =>
            execFileSync(process.execPath, [cli, command, ...flags], { cwd: root, stdio: "pipe" }),
          (error) => /Choose Roku profile|accepts only --profile/.test(String(error.stderr)),
        );
        assert.ok(!existsSync(resolve(root, ".roku")));
      }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("project initialization keeps existing files intact and creates an app with explicit package selection", (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-init-")),
    target = resolve(root, "new-app");
  t.after(() => rmSync(root, { recursive: true, force: true }));
  execFileSync(process.execPath, [cli, "init", target, "--package=file:/tmp/platform.tgz"]);
  const manifest = JSON.parse(readFileSync(resolve(target, "package.json")));
  assert.equal(
    JSON.parse(readFileSync(resolve(target, "roku.config.json"))).colorDefaults,
    "light",
  );
  assert.equal(manifest.dependencies["react-native-roku"], "file:/tmp/platform.tgz");
  assert.equal(manifest.name, "new-app");
  assert.equal(manifest.scripts.device, "react-native-roku run");
  assert.equal(
    JSON.parse(readFileSync(resolve(target, "roku.config.json"))).entry,
    "src/Catalog.tsx",
  );
  for (const name of ["Catalog", "Stream", "Settings", "App"])
    assert.ok(existsSync(resolve(target, "src/" + name + ".tsx")));
  assert.ok(!existsSync(resolve(target, "node_modules")));
  assert.ok(!existsSync(resolve(target, "package.template.json")));
  assert.doesNotMatch(
    readFileSync(resolve(target, "src/App.tsx"), "utf8"),
    /from ["\x27](?:\.\.\/\.\.\/|\/)/,
  );
  writeFileSync(resolve(target, "keep.txt"), "preserve");
  assert.throws(() => execFileSync(process.execPath, [cli, "init", target], { stdio: "pipe" }));
  assert.equal(readFileSync(resolve(target, "keep.txt"), "utf8"), "preserve");
  assert.throws(() =>
    execFileSync(process.execPath, [cli, "init", resolve(root, "bad"), "--unknown"], {
      stdio: "pipe",
    }),
  );
  assert.ok(!existsSync(resolve(root, "bad")));
});

test("an installed CLI copies the starter and skips generated starter directories", (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-installed-init-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const installed = resolve(root, "node_modules/react-native-roku");
  for (const file of [
    "package.json",
    "bin",
    "config",
    "compatibility/registry.json",
    "build/environment.mjs",
    "build/errors.mjs",
    "build/expoPlatformName.mjs",
    "build/registry.mjs",
    "build/runUsage.mjs",
    "build/toolchain.cjs",
    "examples/hello-roku",
  ]) {
    cpSync(resolve(packageRoot, file), resolve(installed, file), { recursive: true });
  }
  const generated = ["node_modules", "dist", ".roku", "src/generated"];
  for (const directory of generated) {
    const path = resolve(installed, "examples/hello-roku", directory);
    mkdirSync(path, { recursive: true });
    writeFileSync(resolve(path, "fixture"), "generated");
  }
  const app = resolve(root, "my-app");
  execFileSync(process.execPath, [resolve(installed, "bin/react-native-roku.mjs"), "init", app]);
  assert.ok(existsSync(resolve(app, "src/App.tsx")));
  const manifest = JSON.parse(readFileSync(resolve(app, "package.json")));
  assert.equal(
    manifest.dependencies["react-native-roku"],
    JSON.parse(readFileSync(resolve(installed, "package.json"))).version,
  );
  for (const directory of generated) assert.ok(!existsSync(resolve(app, directory)), directory);
});

const run = (args, options = {}) => {
  const result = nodeCli([cli, ...args], { encoding: "utf8", ...options });
  return { ...result, output: `${result.stdout}${result.stderr}` };
};
test("help and version flags print usage or the version without creating anything", (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-help-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const version = JSON.parse(readFileSync(resolve(packageRoot, "package.json"))).version;
  for (const args of [["-h"], ["--help"], []]) {
    const result = run(args, { cwd: root });
    assert.equal(result.status, 0);
    assert.match(result.stdout, /^Usage: react-native-roku <command>/);
    assert.doesNotMatch(result.output, /\n\s+at /);
  }
  const versionResult = run(["--version"], { cwd: root });
  assert.equal(versionResult.status, 0);
  assert.equal(versionResult.stdout.trim(), version);
  for (const command of ["init", "build", "run", "dev", "doctor", "check-library"])
    for (const flag of ["-h", "--help"]) {
      const result = run([command, flag], { cwd: root });
      assert.equal(result.status, 0);
      assert.match(result.stdout, new RegExp(`^Usage: react-native-roku ${command}`));
    }
  assert.deepEqual(readdirSync(root), []);
});
test("user mistakes print one error line and the relevant usage, without a stack trace", (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-errors-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cases = [
    [["frobnicate"], /^Error: Unknown command "frobnicate"\./, /Commands:/],
    [["init"], /^Error: init needs a new directory/, /Usage: react-native-roku init/],
    [["init", "--bundler=metro"], /^Error: "--bundler=metro" is an option/, /init <new-directory>/],
    [["init", "-x"], /^Error: "-x" is an option/, /init <new-directory>/],
    [["init", "app", "--nope"], /^Error: Unknown option "--nope"/, /init <new-directory>/],
    [
      ["build", "--profile=release"],
      /^Error: Choose Roku profile/,
      /Usage: react-native-roku build/,
    ],
    [
      ["check-library", "--install"],
      /^Error: Choose one library directory/,
      /Usage: react-native-roku check-library/,
    ],
    [["doctor", "extra"], /^Error: doctor takes no arguments/, /Usage: react-native-roku doctor/],
    [["run", "--wat"], /^Error: Unknown option "--wat"/, /Usage: react-native-roku run/],
  ];
  for (const [args, first, usage] of cases) {
    const result = run(args, { cwd: root });
    assert.equal(result.status, 2, args.join(" "));
    assert.match(result.stderr, first, args.join(" "));
    assert.match(result.stderr, usage, args.join(" "));
    assert.doesNotMatch(result.stderr, /\n\s+at /, args.join(" "));
  }
  assert.deepEqual(readdirSync(root), [], "no directory such as --help is created");
  const debug = run(["frobnicate"], { cwd: root, env: { ...process.env, ROKU_DEBUG: "1" } });
  assert.match(debug.stderr, /\n\s+at /);
});

test("doctor outside an app says so in one error line and exits non-zero", (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-doctor-outside-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  // In a terminal; through a pipe doctor reports the same failure as JSON.
  const terminal = (cwd) =>
    spawnSync(
      process.execPath,
      [
        '--import=data:text/javascript,Object.defineProperty(process.stdout,"isTTY",{value:true})',
        cli,
        "doctor",
      ],
      { cwd, encoding: "utf8" },
    );
  const result = terminal(root);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /^Error: There is no roku\.config\.json or package\.json in /);
  assert.match(result.stderr, /Run it inside an app created by react-native-roku init\./);
  assert.equal(result.stderr.trim().split("\n").length, 1);
  assert.doesNotMatch(result.stderr, /Require stack/);
  writeFileSync(resolve(root, "package.json"), "{}");
  assert.match(terminal(root).stderr, /no roku\.config\.json in /);
  const build = run(["build"], { cwd: root });
  assert.equal(build.status, 1);
  assert.match(build.stderr, /^Error: Missing .*roku\.config\.json/);
  assert.doesNotMatch(build.stderr, /\n\s+at /);
});

test("init completion output lists install, doctor, typecheck, dev and build", (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-init-output-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const result = run(["init", resolve(root, "app")]);
  assert.equal(result.status, 0);
  for (const step of [
    "pnpm install",
    "pnpm run doctor",
    "pnpm typecheck",
    "pnpm dev",
    "pnpm build",
  ])
    assert.ok(result.stdout.includes(step), step);
  const readme = readFileSync(resolve(root, "app/README.md"), "utf8");
  assert.doesNotMatch(readme, /platform repository|Before publication/);
  for (const step of [
    "pnpm install",
    "pnpm run doctor",
    "pnpm typecheck",
    "pnpm dev",
    "pnpm build",
  ])
    assert.ok(readme.includes(step), `README mentions ${step}`);
  assert.match(readme, /127\.0\.0\.1:9389/);
  assert.doesNotMatch(
    readFileSync(resolve(root, "app/pnpm-workspace.yaml"), "utf8"),
    /peerDependencyRules:/,
  );
});

test("doctor prints one line per check in a terminal and JSON through a pipe", (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-doctor-tty-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(resolve(root, "package.json"), "{}");
  writeFileSync(resolve(root, "roku.config.json"), "{}");
  const terminal = spawnSync(
    process.execPath,
    [
      '--import=data:text/javascript,Object.defineProperty(process.stdout,"isTTY",{value:true})',
      cli,
      "doctor",
    ],
    { cwd: root, encoding: "utf8" },
  );
  assert.equal(terminal.status, 1);
  assert.match(terminal.stdout, /^✓ Node$/m);
  assert.match(terminal.stdout, /^✗ configuration and entry$/m);
  assert.match(terminal.stdout, /Doctor failed \d+ of \d+ checks; fix the items marked ✗\.$/m);
  const piped = nodeCli([cli, "doctor"], { cwd: root, encoding: "utf8" });
  assert.equal(piped.status, 1);
  assert.equal(JSON.parse(piped.stdout).status, "failed");
});

test("ROKU_JSON keeps JSON in a terminal, and doctor outside an app reports JSON through a pipe", (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-doctor-json-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const tty =
    '--import=data:text/javascript,Object.defineProperty(process.stdout,"isTTY",{value:true})';
  const outside = nodeCli([cli, "doctor"], { cwd: root, encoding: "utf8" });
  assert.equal(outside.status, 1);
  const report = JSON.parse(outside.stdout);
  assert.equal(report.status, "failed");
  assert.match(report.checks[0].message, /no roku.config.json or package.json/);
  const terminal = nodeCli([tty, cli, "doctor"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(terminal.status, 1);
  assert.match(terminal.stderr, /^Error: There is no roku.config.json or package.json/m);
  writeFileSync(resolve(root, "package.json"), "{}");
  writeFileSync(resolve(root, "roku.config.json"), "{}");
  const forced = nodeCli([tty, cli, "doctor"], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, ROKU_JSON: "1" },
  });
  assert.equal(JSON.parse(forced.stdout).status, "failed");
});

test("run lists its options in help and stops before any network use when it cannot proceed", (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-run-cli-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const top = run([], { cwd: root });
  assert.match(top.stdout, /^ {2}run {20}Build, sideload and launch on a Roku/m);
  const help = run(["run", "--help"], { cwd: root });
  for (const option of ["--device <ip>", "--profile=", "--no-build", "--reboot", "--logs"])
    assert.ok(help.stdout.includes(option), option);
  assert.match(help.stdout, /ROKU_DEV_PASSWORD/);
  writeFileSync(resolve(root, "App.tsx"), "export default 1;");
  writeFileSync(
    resolve(root, "roku.config.json"),
    JSON.stringify({ name: "App", entry: "App.tsx", device: { host: "127.0.0.1" } }),
  );
  const env = { ...process.env };
  delete env.ROKU_DEV_PASSWORD;
  const noPassword = run(["run", "--no-build"], { cwd: root, env });
  assert.equal(noPassword.status, 1);
  assert.equal(noPassword.stdout, "");
  assert.match(noPassword.stderr, /^Error: Set ROKU_DEV_PASSWORD in the environment/);
  assert.equal(noPassword.stderr.trim().split("\n").length, 1);
  const noZip = run(["run", "--no-build"], { cwd: root, env: { ...env, ROKU_DEV_PASSWORD: "x" } });
  assert.equal(noZip.status, 1);
  assert.match(noZip.stderr, /^Error: dist\/roku-app\.zip does not exist, so --no-build/);
});

test("check-library reads local bindings without running package code", (t) => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-library-check-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const check = (...args) =>
    nodeCli([cli, "check-library", ...args], { cwd: root, encoding: "utf8" });
  assert.equal(check().status, 1);
  const manifest = (field) =>
    writeFileSync(
      resolve(root, "package.json"),
      JSON.stringify({
        name: "example",
        main: "index.js",
        "react-native-roku": field,
      }),
    );
  manifest();
  writeFileSync(
    resolve(root, "index.js"),
    'throw Error("must never run"); // NativeModules.Ignored',
  );
  assert.match(check().stdout, /ordinary import/);
  writeFileSync(
    resolve(root, "views.ts"),
    `
    // requireNativeModule("Comment")
    const label = 'NativeModules.Label';
    export const get = () => TurboModuleRegistry.get<Spec>("Caption");
    NativeModules["Legacy"];
    requireOptionalNativeModule(name);
    codegenNativeComponent<Props>("CaptionView");
  `,
  );
  manifest({ nativeModules: { Legacy: null }, nativeComponents: { CaptionView: "./views.ts" } });
  const result = check(".", "--json");
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.deepEqual(report.review, { nativeModules: ["Caption"], nativeComponents: [] });
  assert.equal(report.dynamic, true);
  assert.equal(report.declarations[0].absent, true);
  manifest();
  assert.match(check().stdout, /optional factory in the library/);
  const file = "./views.ts";
  manifest({
    libraries: { captions: { entry: file, subpaths: { ui: file }, files: { "src/view": file } } },
  });
  assert.deepEqual(JSON.parse(check("--json").stdout).replacements, [
    { library: "captions", kind: "entry", name: "captions" },
    { library: "captions", kind: "subpaths", name: "ui" },
    { library: "captions", kind: "files", name: "src/view" },
  ]);
  assert.match(check().stdout, /Disable each replacement/);
  manifest({ buildPlugin: "./index.js", libraries: { captions: { setup: file } } });
  assert.deepEqual(JSON.parse(check("--json").stdout).declarations, [
    { library: "example", kind: "buildPlugin", name: "./index.js", absent: false },
    { library: "captions", kind: "setup", name: file, absent: false },
  ]);
  for (const key of ["setup", "buildPlugin"]) {
    manifest({ [key]: "./missing.ts" });
    assert.match(check().stderr, /not a file inside the package/);
  }
  manifest({ for: "captions", files: { "src/view": "./missing.ts" } });
  assert.match(check().stderr, /not a file inside the package/);
  manifest({ nativeModules: { Caption: "./../outside.ts" } });
  assert.match(check().stderr, /not a file inside the package/);
  assert.deepEqual(readdirSync(root).sort(), ["index.js", "package.json", "views.ts"]);
});
