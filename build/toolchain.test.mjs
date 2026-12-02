import assert from "node:assert/strict";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { installedPackage } from "./environment.mjs";
import { packageRoot } from "./index.mjs";
import { prepareRokuProject, resolveProjectFont, rokuSdkPipeline } from "./project.mjs";
import { locateSdk } from "./sdkTransformCache.mjs";
import toolchain from "./toolchain.cjs";

// An application that adds only react-native-roku: no @roku-sdk packages and no font
// package of its own. The build takes them from react-native-roku's own install.
function bareApplication(t) {
  const root = mkdtempSync(resolve(tmpdir(), "roku-bare-app-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(resolve(root, "package.json"), '{"name":"bare","private":true}');
  writeFileSync(resolve(root, "App.tsx"), "export default 1;");
  writeFileSync(
    resolve(root, "roku.config.json"),
    JSON.stringify({ name: "Bare", entry: "App.tsx" }),
  );
  return root;
}
const own = (name) => resolve(packageRoot, "node_modules", name);

test("react-native-roku declares the SDK stage packages as its own dependencies", () => {
  const { dependencies } = JSON.parse(readFileSync(resolve(packageRoot, "package.json"), "utf8"));
  for (const name of [
    "@roku-sdk/rsg-ts",
    "@roku-sdk/tooling",
    "@roku-sdk/dev-tools",
    "@expo-google-fonts/inter",
  ])
    assert.ok(dependencies[name], name);
});

test("an application without the SDK packages gets react-native-roku's copies", (t) => {
  const root = bareApplication(t);
  for (const name of ["@roku-sdk/tooling", "@roku-sdk/rsg-ts", "@expo-google-fonts/inter"])
    assert.equal(
      realpathSync(toolchain.toolchainDirectory(root, name)),
      realpathSync(own(name)),
      name,
    );
  assert.equal(installedPackage(root, "@roku-sdk/tooling").name, "@roku-sdk/tooling");
  assert.match(
    resolveProjectFont(root, "@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf"),
    /Inter_400Regular\.ttf$/,
  );
  assert.equal(typeof toolchain.toolchainRequire(root, "@roku-sdk/tooling")("sharp"), "function");
  // Packages that are not part of the toolchain are not found this way.
  assert.throws(() => installedPackage(root, "left-pad-not-here"), /not installed|Cannot locate/);
});

test("the application's own copy wins over react-native-roku's", (t) => {
  const root = bareApplication(t);
  const mine = resolve(root, "node_modules/@roku-sdk/tooling");
  mkdirSync(mine, { recursive: true });
  writeFileSync(resolve(mine, "package.json"), '{"name":"@roku-sdk/tooling","version":"9.9.9"}');
  assert.equal(installedPackage(root, "@roku-sdk/tooling").version, "9.9.9");
  assert.equal(
    realpathSync(toolchain.toolchainDirectory(root, "@roku-sdk/tooling")),
    realpathSync(mine),
  );
});

test("both SDK commands share one renderer instance across separately installed app and runtime packages", async (t) => {
  const root = bareApplication(t);
  const runtime = join(root, "node_modules", "runtime");
  const write = (path, contents) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
  };
  for (const parent of [root, runtime]) {
    const sdk = join(parent, "node_modules", "@roku-sdk", "solid");
    write(
      join(sdk, "package.json"),
      JSON.stringify({
        name: "@roku-sdk/solid",
        type: "module",
        exports: { ".": "./index.js", "./render": "./render.js" },
      }),
    );
    const source = parent === root ? "app" : "runtime";
    write(join(sdk, "index.js"), `export const renderer = { ready: false, source: "${source}" };`);
    write(
      join(sdk, "render.js"),
      'import {renderer} from "./index.js"; export const render = () => renderer.ready;',
    );
  }
  write(join(runtime, "node_modules/@roku-sdk/private/index.js"), "export const enabled = true;");
  write(
    join(runtime, "index.js"),
    [
      'import {render as fromSdk} from "@roku-sdk/solid/render";',
      'import {enabled} from "@roku-sdk/private";',
      "export const render = () => enabled && fromSdk();",
    ].join("\n"),
  );
  write(
    join(root, "entry.js"),
    [
      'import {renderer} from "@roku-sdk/solid";',
      'import {render} from "runtime";',
      "renderer.ready = true;",
      "globalThis.ready = render();",
      "globalThis.source = renderer.source;",
    ].join("\n"),
  );
  const pipeline = rokuSdkPipeline();
  for (const stage of [pipeline.build, pipeline.startDev]) {
    const output = await build({
      absWorkingDir: root,
      entryPoints: ["entry.js"],
      bundle: true,
      write: false,
      plugins: stage.plugins.map(({ plugin }) => plugin),
    });
    const host = {};
    runInNewContext(output.outputFiles[0].text, host);
    assert.equal(host.ready, true);
    assert.equal(host.source, "app");
  }
});

test("the generated host links only what the application lacks", (t) => {
  const root = bareApplication(t);
  const mine = resolve(root, "node_modules/@roku-sdk/rsg-ts");
  mkdirSync(mine, { recursive: true });
  writeFileSync(resolve(mine, "package.json"), '{"name":"@roku-sdk/rsg-ts","version":"9.9.9"}');
  const host = resolve(root, ".roku");
  const linked = toolchain.linkToolchain(root, host);
  assert.ok(linked.includes("@roku-sdk/tooling"));
  assert.ok(linked.includes("@roku-sdk/interfaces"));
  assert.ok(linked.includes("@expo-google-fonts/inter"));
  assert.ok(!linked.includes("@roku-sdk/rsg-ts"), "the application's rsg-ts stays its own");
  assert.ok(lstatSync(resolve(host, "node_modules/@roku-sdk/tooling")).isSymbolicLink());
  assert.equal(
    JSON.parse(readFileSync(resolve(host, "node_modules/@roku-sdk/tooling/package.json"))).name,
    "@roku-sdk/tooling",
  );
  assert.ok(!existsSync(resolve(host, "node_modules/@roku-sdk/rsg-ts")));
  // Running again replaces the links without failing.
  assert.deepEqual(toolchain.linkToolchain(root, host), linked);
  // An application that has everything gets no links.
  const full = mkdtempSync(resolve(tmpdir(), "roku-full-app-"));
  t.after(() => rmSync(full, { recursive: true, force: true }));
  writeFileSync(resolve(full, "package.json"), "{}");
  mkdirSync(resolve(full, "node_modules"), { recursive: true });
  for (const scope of ["@roku-sdk", "@expo-google-fonts"])
    mkdirSync(resolve(full, "node_modules", scope), { recursive: true });
  for (const name of [...linked, "@roku-sdk/rsg-ts"]) {
    mkdirSync(resolve(full, "node_modules", name), { recursive: true });
    writeFileSync(resolve(full, "node_modules", name, "package.json"), JSON.stringify({ name }));
  }
  assert.deepEqual(toolchain.linkToolchain(full, resolve(full, ".roku")), []);
});

test("a rebuilt host uses the application's newly installed SDK renderer", (t) => {
  const root = bareApplication(t);
  const host = resolve(root, ".roku");
  const name = "@roku-sdk/solid";
  assert.ok(toolchain.linkToolchain(root, host).includes(name));
  const fromHost = resolve(host, "node_modules", name);
  assert.equal(realpathSync(fromHost), realpathSync(own(name)));

  // Adding an application-visible SDK after the initial build must retire the
  // generated fallback. Two Solid modules hold two independent renderer hooks.
  const installed = resolve(root, "node_modules", name);
  mkdirSync(installed, { recursive: true });
  writeFileSync(resolve(installed, "package.json"), JSON.stringify({ name }));
  assert.ok(!toolchain.linkToolchain(root, host).includes(name));
  assert.equal(existsSync(fromHost), false);
  assert.equal(realpathSync(toolchain.toolchainDirectory(host, name)), realpathSync(installed));
});

test("preparing a project in an application without the SDK packages makes the SDK stage resolvable", async (t) => {
  const root = bareApplication(t);
  const result = await prepareRokuProject(root, { frontend: false });
  const host = result.directory;
  // The tsconfig extends @roku-sdk/rsg-ts, found through the host's node_modules.
  const tsconfig = JSON.parse(readFileSync(resolve(host, "tsconfig.json"), "utf8"));
  assert.equal(tsconfig.extends, "@roku-sdk/rsg-ts/tsconfig.json");
  assert.ok(existsSync(resolve(host, "node_modules", tsconfig.extends)));
  for (const name of ["tooling", "rsg-ts", "interfaces", "solid"])
    assert.ok(existsSync(resolve(host, "node_modules/@roku-sdk", name, "package.json")), name);
  assert.ok(existsSync(resolve(host, "node_modules/@roku-sdk/tooling/bin/rk.mjs")));
  // The default Inter face was packaged from react-native-roku's own copy.
  assert.ok(Object.keys(result.fonts.assets).length > 0);
  // The transform cache belongs to the application, not to the generated host.
  const located = locateSdk(join(host, "src/generated"));
  assert.equal(located.project, root);
});
