// Install the real tarballs outside any workspace, using only public peer/tool packages.
import { checkAPIs } from "./api-parity.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, realpathSync } from "node:fs";
import { basename, resolve } from "node:path";
import { tmpdir } from "node:os";
const read = (file) => JSON.parse(readFileSync(file));
const root = realpathSync(mkdtempSync(resolve(tmpdir(), "independent-roku-")));
console.log(root);
console.log(process.argv.includes("--tv") ? "React Native TV" : "React Native");
const write = (name, contents) => writeFileSync(resolve(root, name), contents);
const sources = readFileSync("artifacts/sources", "utf8").trim();
const deps = Object.fromEntries(
  read(resolve(sources, "inventory.json")).map((p) => [
    p.name,
    "file:" + resolve(sources, basename(p.name) + ".tgz"),
  ]),
);
Object.assign(deps, {
  "react-native-roku": "file:" + resolve("artifacts/renderer.tgz"),
  react: "19.3.0",
  "react-dom": "19.3.0",
  ...JSON.parse(
    execFileSync("tar", [
      "-xOzf",
      resolve("artifacts/renderer.tgz"),
      "package/config/toolchain.json",
    ]),
  ).optionalPackages.metro,
  ...(process.argv.includes("--tv") ? {} : { "react-native": "0.88.1" }),
  esbuild: "0.28.1",

  nativewind: "4.2.7",

  tailwindcss: "3.4.19",
  "@types/react": "19.2.14",
});
const run = (cmd, args) =>
  execFileSync(cmd, args, { cwd: root, env: { ...process.env, NODE_PATH: "" }, stdio: "inherit" });
{
  write(
    "package.json",
    JSON.stringify({ name: "independent-roku", private: true, dependencies: deps }),
  );
  write(
    "pnpm-workspace.yaml",
    JSON.stringify({
      overrides: {
        ...deps,
        "babel-plugin-jsx-dom-expressions>parse5": "8.1.1",
        "jest-junit>uuid": "11.1.1",
        "test-exclude>glob": "14.0.6",
        "jest-runtime>glob": "14.0.6",
        "jest-config>glob": "14.0.6",
        "@jest/reporters>glob": "14.0.6",
        "test-exclude>minimatch": "11.0.10",
        "@expo/fingerprint>minimatch": "11.0.10",
        "css-select>css-what": "8.1.0",
        "simple-plist>plist": "5.0.1",
        "baseline-browser-mapping@>=2 <3": "2.11.0",
        "lru-cache@>=11 <12": "11.5.3",
        "minimatch@>=11 <12": "11.0.10",
      },
      nodeLinker: "hoisted",
      autoInstallPeers: false,
    }),
  );
  if (process.argv.includes("--tv"))
    write(".pnpmfile.cjs", readFileSync(new URL("tv-hook.cjs", import.meta.url)));
  run("pnpm", [
    "install",
    "--ignore-scripts",
    "--strict-peer-dependencies",
    "--prefer-offline",
    "--registry=https://registry.npmjs.org",
  ]);
}
run("pnpm", ["peers", "check"]);
run("pnpm", ["audit", "--registry=https://registry.npmjs.org"]);
const digest = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
const req = createRequire(resolve(root, "package.json"));
const nm = resolve(root, "node_modules");
for (const name of Object.keys(deps)) {
  const file = resolve(nm, name, "package.json");
  assert.ok(realpathSync(file).startsWith(realpathSync(root) + "/"), name);
  if (deps[name].startsWith("file:")) {
    const archive = deps[name].slice(5);
    const expected = JSON.parse(execFileSync("tar", ["-xOzf", archive, "package/package.json"]));
    assert.equal(read(file).version, expected.version, name);
    assert.equal(read(file).name, expected.name, name);
    if (name !== "react-native-roku") {
      assert.equal(expected.private, true);
      assert.equal(expected.name, "@react-native-roku/" + basename(name) + "-roku");
      const item = read(resolve(sources, "inventory.json")).find((x) => x.name === name);
      assert.equal(digest(archive), item.sha256);
      assert.equal(
        expected.peerDependencies["react-native-roku"],
        read(resolve(nm, "react-native-roku/package.json")).version,
      );
    }
    assert.deepEqual(read(file)["react-native-roku"], expected["react-native-roku"], name);
    console.log("Installed", name, digest(archive));
  }
}
const { prepareLibraryBindings, prepareRokuProject } = req("react-native-roku/build/project");
const config = {
  name: "Example",
  trustedLibraries: ["expo-constants@58.0.16", "expo-modules-core@58.2.1"],
  buildPlugins: ["expo-router", "react-native-css-interop", "expo-font"],
  entry: "expo-router/entry",
};
write("roku.config.json", JSON.stringify(config));
const ports = prepareLibraryBindings(root);
assert.equal(ports.library.packages.size, 25);
let plugins = 0;
for (const name of ports.library.packages) {
  const manifest = read(resolve(nm, name, "package.json"));
  if (manifest.exports?.["./plugin"]) {
    assert.ok(req(name + "/plugin"));
    plugins++;
  }
}
assert.equal(plugins, 8);
run("tar", ["-tzf", resolve(nm, "expo/template.tgz"), "package/package.json"]);
write(
  "consumer.ts",
  `
import Video, {Video as NamedVideo, type RokuVideoRef,resolveRokuVideoFormat} from "react-native-video";
import { RouterStore, RokuRouterProvider, useCanGoBack, useCanDismiss, router, useRouter } from "expo-router";
import {File, FileMode} from "expo-file-system";
void [FileMode.ReadOnly, FileMode.ReadWrite, FileMode.WriteOnly, FileMode.Append, FileMode.Truncate];
declare const file: File;
file.open(FileMode.ReadOnly).readBytes(file.size);
router.push("/");
useRouter().back();
// @ts-expect-error The Roku router cannot reload server components.
router.reload();
// @ts-expect-error The Roku router cannot set a native transition mode.
useRouter().setTransitionMode;
// @ts-expect-error The Roku file stub cannot pick files.
File.pickFileAsync;
// @ts-expect-error The Roku file stub cannot write files.
file.write;
import { ImageBackground } from "expo-image";
import { getStaticFeatureFlag } from "react-native-worklets";
void [useCanGoBack, useCanDismiss, ImageBackground, getStaticFeatureFlag];
// @ts-expect-error This router hook has no Roku implementation.
import {usePreventRemove} from "expo-router";
// @ts-expect-error The Roku animation subset does not expose withClamp.
import {withClamp} from "react-native-reanimated";
// @ts-expect-error The Roku file API has no directory support.
import {Directory} from "expo-file-system";
import { Image, ImageNativeModule, ImageRef, useImage } from "react-native-roku/image";
import type {ComponentProps} from "react";
type Assert<T extends true> = T;
type Typed<T> = 0 extends (1 & T) ? false : true;
type CheckVideo = Assert<Typed<RokuVideoRef>>;
type CheckRouter = Assert<Typed<typeof RouterStore>>;
declare const ref: RokuVideoRef;
const active:boolean = ref.hasActiveSource();
ref.seek(1);
const props:ComponentProps<typeof Video> = {onRokuBufferingProgress: percent => percent.toFixed()};
const named: typeof Video = NamedVideo;
resolveRokuVideoFormat("x.mp4");
const store:ComponentProps<typeof RokuRouterProvider>["store"] = new RouterStore();
Image.loadAsync("x.jpg");
Image.clearMemoryCache();
Image.clearDiskCache();
void [ImageNativeModule, ImageRef, useImage];
`,
);
write(
  "tsconfig.json",
  JSON.stringify({
    extends: "./node_modules/react-native-roku/tsconfig.consumer.json",
    compilerOptions: { types: ["react"] },
    files: ["consumer.ts"],
  }),
);
run(resolve("renderer/node_modules/@typescript/native/bin/tsc"), ["-p", root]);
checkAPIs(root);
write(
  "standard.ts",
  `
import Video, {type VideoRef} from "react-native-video";
import {usePreventRemove,router,useRouter} from "expo-router";
import {File} from "expo-file-system";
void [router.reload, useRouter().setTransitionMode, File.pickFileAsync, File.prototype.write];
import {withClamp} from "react-native-reanimated";
import {Directory, Paths} from "expo-file-system";
void [Video, usePreventRemove, withClamp, Directory, Paths];
// @ts-expect-error Roku-only video helper
import {resolveRokuVideoFormat} from "react-native-video";
// @ts-expect-error Roku-only video handle
import type {RokuVideoRef} from "react-native-video";
// @ts-expect-error Roku-only store
import {RouterStore} from "expo-router";
// @ts-expect-error Roku-only provider
import {RokuRouterProvider} from "expo-router";
`,
);
write(
  "tsconfig.standard.json",
  JSON.stringify({
    compilerOptions: {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "bundler",
      types: ["react"],
      strict: true,
      skipLibCheck: true,
      noEmit: true,
      jsx: "react-jsx",
    },
    files: ["standard.ts"],
  }),
);
run(resolve("renderer/node_modules/@typescript/native/bin/tsc"), [
  "-p",
  resolve(root, "tsconfig.standard.json"),
]);
console.log("Standard and Roku declarations isolated");
console.log("Public declarations, template and eight Expo plugins passed");
mkdirSync(resolve(root, "app"), { recursive: true });
// Invalid font bytes reach the plugin but cannot be automatically packaged.
write("heading.ttf", "invalid font");
write(
  "app/index.tsx",
  'import {Text} from "react-native"; import {useFonts} from "expo-font"; export default function Screen(){useFonts({Heading:require("../heading.ttf")}); return <Text>Ready</Text>;}',
);
write("tailwind.config.js", 'module.exports={content:[{raw:"<View className=\\"p-4\\"/>"}]};');
write("style.css", "@tailwind utilities;");
const css = req(resolve(nm, "react-native-css-interop/roku/project.mjs")).esbuildPlugin(root);
const compiled = await req("esbuild").build({
  absWorkingDir: root,
  entryPoints: ["style.css"],
  plugins: [css],
  bundle: true,
  external: ["nativewind"],
  write: false,
});
assert.match(compiled.outputFiles[0].text, /registerCompiled/);
assert.match(compiled.outputFiles[0].text, /p-4/);
for (const bundler of ["esbuild", "metro"]) {
  write("roku.config.json", JSON.stringify({ ...config, bundler }));
  const result = await prepareRokuProject(root, {
    outputDirectory: resolve(root, ".roku", bundler),
  });
  assert.match(readFileSync(resolve(result.generated, "generated-app.js"), "utf8"), /index.tsx/);
  assert.ok(
    result.warnings.some((warning) => warning.includes('asks expo-font for "Heading"')),
    bundler + " font plugin",
  );
  console.log(bundler, "independent consumer passed");
}
