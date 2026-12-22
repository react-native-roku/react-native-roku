import test from "node:test";
import assert from "node:assert/strict";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
  readFileSync,
  rmSync,
  unlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { Program } from "brighterscript";
import { packageRoot } from "./index.mjs";
import { generatedChannel } from "./testing/generatedChannel.mjs";
import { ensureAppLinks } from "../scripts/lab/app.mjs";
import {
  readRokuConfig,
  rokuConfigWarnings,
  rokuSdkPipeline,
  doctorRokuProject,
  generateSdkEntry,
  prepareRokuProject,
  createRokuSdkConfiguration,
  buildRokuPreview,
  resolveProjectFont,
} from "./project.mjs";
/** Creates a temporary project root that is removed when the test finishes. */
function temporaryRoot(t, prefix) {
  const root = mkdtempSync(resolve(tmpdir(), prefix));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
test("migration: packages bundled fonts used through a computed Expo font map", async (t) => {
  const root = temporaryRoot(t, "roku-bundled-font-");
  writeFileSync(resolve(root, "package.json"), '{"name":"bundled-font-fixture"}');
  writeFileSync(
    resolve(root, "roku.config.json"),
    '{"name":"FontFixture","legacyAdapters":true,"entry":"App.tsx"}',
  );
  mkdirSync(resolve(root, "assets"));
  const face = resolve(packageRoot, "build/fonts/SourceCodePro-Bold.ttf");
  cpSync(face, resolve(root, "assets/display.ttf"));
  cpSync(face, resolve(root, "assets/unused.ttf"));
  writeFileSync(
    resolve(root, "App.tsx"),
    `import { useFonts } from "expo-font";
import display from "./assets/display.ttf";
const faces = Object.fromEntries([["WelcomeHeading", display]]);
export default function App() { return useFonts(faces)[0] ? "Loaded" : null; }`,
  );
  ensureAppLinks(root);
  const result = await prepareRokuProject(root);
  assert.equal(Object.keys(result.fonts.assets).length, 2);
  const packaged = result.fonts.assets["rnr-font:assets/display.ttf"];
  assert.ok(packaged);
  assert.deepEqual(readFileSync(packaged), readFileSync(face));
});

test("migration: the esbuild frontend registers NativeWind CSS with the native JSX runtime", async (t) => {
  const root = temporaryRoot(t, "roku-nativewind-css-");
  writeFileSync(
    resolve(root, "package.json"),
    JSON.stringify({ name: "nativewind-fixture", dependencies: { nativewind: "4.2.0" } }),
  );
  writeFileSync(
    resolve(root, "roku.config.json"),
    '{"name":"Styles","legacyAdapters":true,"entry":"App.tsx"}',
  );
  writeFileSync(
    resolve(root, "metro.config.js"),
    'const { withNativeWind } = require("nativewind/metro"); module.exports = withNativeWind({}, { input: "./global.css" });',
  );
  writeFileSync(
    resolve(root, "tailwind.config.js"),
    'module.exports = { content: ["./App.tsx"], presets: [require("nativewind/preset")] };',
  );
  writeFileSync(resolve(root, "global.css"), "@tailwind utilities;");
  writeFileSync(
    resolve(root, "App.tsx"),
    'import "./global.css"; import {Text, View} from "react-native"; export default () => <View className="h-[72px] bg-red-500"><Text>Styled</Text></View>;',
  );
  ensureAppLinks(root);
  // The CSS converter reads the app's installed React Native version. Copy
  // these two dependencies so Node sees the fixture's package next to them.
  for (const name of ["nativewind", "react-native-css-interop"]) {
    const destination = resolve(root, "node_modules", name);
    rmSync(destination, { force: true });
    cpSync(realpathSync(resolve(packageRoot, "node_modules", name)), destination, {
      recursive: true,
    });
  }
  const reactNative = resolve(root, "node_modules/react-native");
  if (!existsSync(reactNative)) {
    mkdirSync(reactNative);
    writeFileSync(
      resolve(reactNative, "package.json"),
      '{"name":"react-native","version":"0.85.0"}',
    );
  }
  const { generated } = await prepareRokuProject(root);
  const metadata = JSON.parse(readFileSync(resolve(generated, "frontend.metafile.json"), "utf8"));
  assert.ok(Object.keys(metadata.inputs).some((file) => /nativewind[/\\]jsx-runtime/.test(file)));
  assert.equal(existsSync(resolve(generated, "application.css")), false);
  const script = readFileSync(resolve(generated, "application.mjs"), "utf8");
  assert.match(script, /registerCompiled\(\{[^;]*"h-\[72px\]"/);
});

test("a project can select planned and a build environment can override it", async (t) => {
  const root = temporaryRoot(t, "roku-engine-");
  const config = resolve(root, "roku.config.json");
  writeFileSync(resolve(root, "App.tsx"), "export default 1;");
  const configure = (engine) =>
    writeFileSync(config, JSON.stringify({ name: "App", entry: "App.tsx", engine }));

  t.mock.property(process, "env", { ...process.env });
  delete process.env.RNR_ENGINE;
  configure("planned");
  assert.deepEqual(rokuConfigWarnings(root), []);
  assert.equal(readRokuConfig(root).engine, "planned");
  const result = await prepareRokuProject(root, { frontend: false });
  assert.deepEqual(
    result.warnings.filter((warning) => warning.includes("planned engine")),
    ["The planned engine is deprecated and will be removed in the next release."],
  );

  process.env.RNR_ENGINE = "direct";
  assert.equal(readRokuConfig(root).engine, "direct");
  configure("typo");
  assert.throws(() => readRokuConfig(root), /"engine" in roku.config.json/);
  configure(undefined);
  process.env.RNR_ENGINE = "typo";
  assert.throws(() => readRokuConfig(root), /RNR_ENGINE/);
});

test("an older app React produces the same warning in doctor and a build that completes", async (t) => {
  const root = temporaryRoot(t, "roku-older-app-react-");
  writeFileSync(resolve(root, "package.json"), '{"name":"older-app"}');
  writeFileSync(resolve(root, "App.tsx"), "export default function App() { return null; }");
  const config = resolve(root, "roku.config.json");
  writeFileSync(config, '{"name":"App","entry":"App.tsx","engine":"direct"}');
  ensureAppLinks(root);
  const react = resolve(root, "node_modules/react");
  const installed = realpathSync(react);
  unlinkSync(react);
  cpSync(installed, react, { recursive: true });
  const manifest = resolve(react, "package.json");
  const metadata = JSON.parse(readFileSync(manifest));
  writeFileSync(manifest, JSON.stringify({ ...metadata, version: "19.2.3" }));
  const automatic =
    "This app uses React 19.2.3, so the Roku build will use the renderer's React 19.3.0.";
  const optedOut =
    'This app uses React 19.2.3 and the Roku renderer is built for React 19.3.0, so update React, set "rendererReact": true in roku.config.json, or use react-native-roku@rn-0.86.';
  for (const [rendererReact, message] of [
    [undefined, automatic],
    [false, optedOut],
  ]) {
    writeFileSync(
      config,
      JSON.stringify({ name: "App", entry: "App.tsx", engine: "direct", rendererReact }),
    );
    const doctor = doctorRokuProject(root);
    assert.deepEqual(
      doctor.checks.find(({ name }) => name === "react"),
      {
        name: "react",
        status: "warning",
        message,
      },
    );
    const result = await prepareRokuProject(root);
    assert.deepEqual(
      result.warnings.filter((warning) => warning.includes("React 19.2.3")),
      [message],
    );
    assert.ok(existsSync(resolve(result.generated, "application.mjs")));
  }
  writeFileSync(config, '{"name":"App","entry":"App.tsx","rendererReact":true}');
  const bundledReact = doctorRokuProject(root).checks.find(({ name }) => name === "react");
  assert.deepEqual(bundledReact, { name: "react", status: "passed" });
});

test("SDK-loaded dependencies receive the channel build profile without a process global", async (t) => {
  const { build } = await import("esbuild");
  const { runInNewContext } = await import("node:vm");
  const contents = `
    globalThis.values = [process.env.NODE_ENV, process.env.MISSING_KEY, __DEV__,
      typeof process, ((process) => process.env.NODE_ENV)({ env: { NODE_ENV: "local" } })];
  `;
  const root = temporaryRoot(t, "roku-sdk-profile-");
  writeFileSync(resolve(root, "App.tsx"), "export default 1;");
  writeFileSync(
    resolve(root, "roku.config.json"),
    JSON.stringify({ name: "App", entry: "App.tsx" }),
  );
  const explicit = rokuSdkPipeline(undefined, {}, "production");
  const defaultCustom = createRokuSdkConfiguration(root, async () => {}).pipeline;
  const developmentCustom = createRokuSdkConfiguration(
    root,
    async () => {},
    "development",
  ).pipeline;
  for (const [stage, profile] of [
    [explicit.build, "production"],
    [explicit.startDev, "production"],
    [defaultCustom.build, "production"],
    [defaultCustom.startDev, "development"],
    [developmentCustom.build, "development"],
  ]) {
    const { plugin } = stage.plugins.find(
      ({ plugin }) => plugin.name === "react-native-roku:script-scope",
    );
    const result = await build({
      stdin: { contents },
      bundle: true,
      format: "iife",
      platform: "neutral",
      write: false,
      plugins: [plugin],
    });
    const values = runInNewContext(result.outputFiles[0].text + "\nvalues");
    assert.deepEqual(
      [...values],
      [profile, undefined, profile === "development", "undefined", "local"],
    );
  }
});
test("only explicit color defaults supply an appearance to the SDK", async (t) => {
  const root = temporaryRoot(t, "roku-appearance-default-");
  writeFileSync(resolve(root, "App.tsx"), "export default 1;");
  const { build } = await import("esbuild");
  const { runInNewContext } = await import("node:vm");
  for (const colorDefaults of [undefined, "dark", "light"]) {
    writeFileSync(
      resolve(root, "roku.config.json"),
      JSON.stringify({ name: "App", entry: "App.tsx", colorDefaults }),
    );
    const stage = createRokuSdkConfiguration(root).pipeline.build;
    const compiler = stage.plugins.find(
      ({ plugin }) => plugin.name === "react-native-roku:script-scope",
    );
    const result = await build({
      stdin: { contents: "globalThis.appearance = __RNR_APPEARANCE_DEFAULT__;" },
      format: "iife",
      write: false,
      plugins: [compiler.plugin],
    });
    assert.equal(
      runInNewContext(result.outputFiles[0].text + "\nappearance"),
      colorDefaults ?? null,
    );
  }
});
test("color defaults set the SDK scene, splash, and unset text colors as a pair", async (t) => {
  const root = temporaryRoot(t, "roku-color-defaults-");
  writeFileSync(resolve(root, "App.tsx"), "export default 1;");
  const config = resolve(root, "roku.config.json");
  const writeConfig = (colorDefaults, background) =>
    writeFileSync(
      config,
      JSON.stringify({ name: "App", entry: "App.tsx", colorDefaults, background }),
    );
  const { build } = await import("esbuild");
  for (const [choice, override, background, color] of [
    [undefined, undefined, "#101014", "white"],
    ["dark", undefined, "#101014", "white"],
    ["light", undefined, "#ffffff", "black"],
    ["light", "#534333", "#534333", "black"],
  ]) {
    writeConfig(choice, override);
    assert.deepEqual(rokuConfigWarnings(root), []);
    const { background: effective } = readRokuConfig(root);
    assert.equal(effective, background);
    const { app, pipeline } = createRokuSdkConfiguration(root);
    assert.equal(app.manifestEntries.splash_color, "0x" + background.slice(1) + "FF");
    const { generated, native } = await prepareRokuProject(root, { frontend: false });
    assert.ok(
      readFileSync(resolve(generated, "native", `${native.scene}.brs`), "utf8").includes(
        'm.top.backgroundColor = "0x' + background.slice(1) + 'FF"',
      ),
    );
    const lightText = pipeline.build.plugins.find(
      ({ plugin }) => plugin.name === "react-native-roku:light-text-defaults",
    );
    assert.equal(Boolean(lightText), color === "black");
    const source = await build({
      entryPoints: [resolve(packageRoot, "src/layout/nativeNodeFields.ts")],
      bundle: false,
      write: false,
      plugins: lightText ? [lightText.plugin] : [],
    });
    assert.match(source.outputFiles[0].text, new RegExp(`style\\.color \\?\\? "${color}"`));
  }
  for (const invalid of ["bright", null, 123]) {
    writeConfig(invalid);
    assert.throws(() => readRokuConfig(root), /"colorDefaults" must be "light" or "dark"/);
  }
});
test("the browser preview starts with the same unknown color scheme as Roku", async (t) => {
  const root = temporaryRoot(t, "roku-preview-appearance-");
  writeFileSync(resolve(root, "package.json"), '{"name":"preview-appearance"}');
  writeFileSync(
    resolve(root, "roku.config.json"),
    '{"name":"Appearance","entry":"App.tsx","colorDefaults":"light"}',
  );
  writeFileSync(
    resolve(root, "App.tsx"),
    'import {Text,useColorScheme} from "react-native"; export default function App() {return <Text>{String(useColorScheme())}</Text>;}',
  );
  ensureAppLinks(root);
  const output = await buildRokuPreview(root);
  const map = JSON.parse(readFileSync(resolve(output, "preview.js.map"), "utf8"));
  const script =
    map.sourcesContent[map.sources.findIndex((file) => file.endsWith("roku-preview-entry.ts"))];
  assert.equal(typeof script, "string");
  const previewState = /system\s*=\s*new NativeSystemState\w*\((\{[^}]+\})\)/.exec(script);
  assert.ok(previewState, "the preview initializes a system state");
  assert.doesNotMatch(previewState[1], /colorScheme:\s*['"](?:dark|light)['"]/);
});

test("text fidelity defaults to exact and reaches the SDK in custom channels", async (t) => {
  const root = temporaryRoot(t, "roku-text-fidelity-");
  writeFileSync(resolve(root, "App.tsx"), "export default 1;");
  const configure = (text) =>
    writeFileSync(
      resolve(root, "roku.config.json"),
      JSON.stringify({ name: "App", entry: "App.tsx", text }),
    );
  const { build } = await import("esbuild");
  const { runInNewContext } = await import("node:vm");
  for (const fidelity of [undefined, "exact", "native"]) {
    configure(fidelity && { fidelity, exactFaces: ["Body", "BodyItalic"] });
    assert.deepEqual(rokuConfigWarnings(root), []);
    const stage = createRokuSdkConfiguration(root).pipeline.build;
    const compiler = stage.plugins.find(
      ({ plugin }) => plugin.name === "react-native-roku:script-scope",
    ).plugin;
    const built = await build({
      stdin: {
        contents:
          "globalThis.native = __RNR_NATIVE_TEXT__; globalThis.faces = __RNR_EXACT_TEXT_FACES__;",
      },
      bundle: true,
      write: false,
      plugins: [compiler],
    });
    assert.equal(runInNewContext(built.outputFiles[0].text + "\nnative"), fidelity === "native");
    assert.equal(
      runInNewContext(built.outputFiles[0].text + "\nJSON.stringify(faces)"),
      JSON.stringify(fidelity ? ["Body", "BodyItalic"] : false),
    );
  }
  for (const exactFaces of ["Body", [null], [" "], {}]) {
    configure({ fidelity: "native", exactFaces });
    assert.throws(() => readRokuConfig(root), /text.exactFaces/);
  }
  for (const invalid of [null, "native", [], {}, { fidelity: false }, { fidelity: "fast" }]) {
    configure(invalid);
    assert.throws(() => readRokuConfig(root), /text.fidelity/);
  }
});

test("the SDK host leaves React and opt-in Intl out of its bundle", async () => {
  const { build } = await import("esbuild");
  const result = await build({
    absWorkingDir: packageRoot,
    entryPoints: ["src/scene/createRokuHost.ts"],
    external: ["@roku-sdk/*"],
    bundle: true,
    metafile: true,
    write: false,
  });
  const reactModules = Object.keys(result.metafile.inputs).filter((input) =>
    /(?:^|\/)node_modules\/(?:react|react-reconciler)\//.test(input),
  );
  assert.deepEqual(reactModules, []);
  const intlModules = Object.keys(result.metafile.inputs).filter((input) =>
    /(?:^|\/)@formatjs\/|\/services\/(?:intlEnglish(?:Format)?\.ts|intlTimeZoneData\.ts|vendor\/intlEnglish\/)/.test(
      input,
    ),
  );
  assert.deepEqual(intlModules, [], "English Intl and its zone data must remain opt-in");
});
test("channel policy compiles selected fallback codes into its production SDK program", async (t) => {
  const root = temporaryRoot(t, "roku-fallback-policy-");
  writeFileSync(resolve(root, "App.tsx"), "export default 1;");
  const configure = (strictFallbackCodes) =>
    writeFileSync(
      resolve(root, "roku.config.json"),
      JSON.stringify({ name: "App", entry: "App.tsx", strictFallbackCodes }),
    );
  const codes = [
    "C03_VIEW_ID",
    "C03_GAP",
    "C04_RASTER_SIZE",
    "C05_LIST_VIEWABILITY_PAIRS",
    "C21_MMKV_ENCRYPTION",
    "C03_NATIVE_COMPONENT",
  ];
  const { build } = await import("esbuild");
  const { runInNewContext } = await import("node:vm");
  for (const selected of [[], [codes[4]], codes]) {
    configure(selected);
    const { pipeline } = createRokuSdkConfiguration(root);
    const compiler = pipeline.build.plugins.find(
      ({ plugin }) => plugin.name === "react-native-roku:script-scope",
    ).plugin;
    const built = await build({
      stdin: {
        contents:
          'import {degraded} from "./src/host/degrade";globalThis.check = (code) => degraded(code, "used fallback");',
        resolveDir: packageRoot,
      },
      bundle: true,
      write: false,
      format: "iife",
      define: { __DEV__: "false" },
      plugins: [compiler],
    });
    const context = {};
    runInNewContext(built.outputFiles[0].text, context);
    for (const code of codes) {
      if (selected.includes(code))
        assert.throws(
          () => context.check(code),
          (err) => err.code === code,
        );
      else assert.doesNotThrow(() => context.check(code));
    }
    assert.doesNotThrow(() => context.check("C99_UNRELATED"));
  }
  for (const invalid of ["C03_GAP", ["typo"], [null], null]) {
    configure(invalid);
    assert.throws(() => readRokuConfig(root), /strictFallbackCodes/);
  }
});

test("the test store rejects non-object packets and manifests before native commands", (t) => {
  const source = generatedChannel(t).get("components/RNRTestChannelStore.brs");
  const submit = source.split("sub submit()")[1].split("end sub")[0];
  assert.match(
    submit,
    /if type\(req\) <> "roAssociativeArray"\s+refuse\("Invalid Roku ChannelStore test request"\)\s+return/,
  );
  assert.match(
    submit,
    /if GetInterface\(req\.op, "ifString"\) = invalid\s+refuse\("Missing ChannelStore test operation"\)\s+return/,
  );
  assert.match(
    submit,
    /if m\.store = invalid\s+refuse\("Roku ChannelStore test service is unavailable"\)\s+return/,
  );
  assert.match(
    submit,
    /if fs = invalid\s+refuse\("Roku ChannelStore tests require a file service"\)\s+return/,
  );
  assert.match(
    submit,
    /if type\(cfg\) <> "roAssociativeArray"\s+refuse\("Invalid Roku ChannelStore test manifest"\)\s+return/,
  );
});

test("the production esbuild frontend uses the inline requires setting", async (t) => {
  const root = temporaryRoot(t, "roku-inline-project-");
  const config = resolve(root, "roku.config.json");
  writeFileSync(resolve(root, "package.json"), '{"name":"roku-inline-project"}');
  writeFileSync(
    resolve(root, "App.tsx"),
    'import { text } from "./TextOnly"; import { version } from "./package.mjs"; export default function App() { return text + version; }',
  );
  writeFileSync(resolve(root, "TextOnly.ts"), 'export const text = "Deferred text";');
  writeFileSync(resolve(root, "package.mjs"), 'export const version = "Deferred version";');
  ensureAppLinks(root);
  for (const inlineRequires of [false, true]) {
    writeFileSync(config, JSON.stringify({ name: "App", entry: "App.tsx", inlineRequires }));
    const { generated } = await prepareRokuProject(root, { profile: "production" });
    const graph = JSON.parse(readFileSync(resolve(generated, "frontend.metafile.json"), "utf8"));
    const deferred = graph.inputs["App.tsx"].imports.filter(({ path }) =>
      path.startsWith("roku-inline-require:"),
    );
    assert.equal(deferred.length, inlineRequires ? 2 : 0);
    const originalImports = inlineRequires
      ? deferred.flatMap(({ path }) => graph.inputs[path].imports)
      : graph.inputs["App.tsx"].imports;
    assert.ok(originalImports.some(({ path }) => path === "package.mjs"));
  }
});

test("config rejects absent entry/assets and generates literal native registration from data", (t) => {
  const root = temporaryRoot(t, "roku-config-");
  writeFileSync(resolve(root, "App.tsx"), "export default 1;");
  writeFileSync(
    resolve(root, "roku.config.json"),
    JSON.stringify({ name: "App", entry: "App.tsx" }),
  );
  assert.equal(readRokuConfig(root).name, "App");
  assert.equal(readRokuConfig(root).bundler, "esbuild");
  assert.equal(readRokuConfig(root).inlineRequires, false);
  writeFileSync(
    resolve(root, "roku.config.json"),
    JSON.stringify({ name: "App", entry: "App.tsx", inlineRequires: true }),
  );
  assert.equal(readRokuConfig(root).inlineRequires, true);
  writeFileSync(
    resolve(root, "roku.config.json"),
    JSON.stringify({ name: "App", entry: "App.tsx", inlineRequires: "yes" }),
  );
  assert.throws(() => readRokuConfig(root), /"inlineRequires" must be a boolean/);
  writeFileSync(
    resolve(root, "roku.config.json"),
    JSON.stringify({ name: "App", entry: "App.tsx", bundler: "unknown" }),
  );
  assert.throws(() => readRokuConfig(root), /frontend bundler/);
  writeFileSync(
    resolve(root, "roku.config.json"),
    JSON.stringify({ name: "App", entry: "Missing.tsx" }),
  );
  assert.throws(() => readRokuConfig(root), /"entry" points to "Missing.tsx"/);
  const result = generateSdkEntry({
    directory: resolve(root, "generated"),
    name: "Consumer",
    staticAssetsModule: "./imageAssets",
  });
  assert.equal(result.scene, "ConsumerScene");
  assert.match(
    readFileSync(resolve(root, "generated/RokuAnchor.ts"), "utf8"),
    /componentName:"ConsumerAnchor"/,
  );
  assert.match(result.mainSource, /ConsumerScene/);
  const anchor = readFileSync(resolve(root, "generated/RokuAnchor.ts"), "utf8");
  assert.match(anchor, /import \{staticAssets\} from "\.\/imageAssets"/);
  assert.match(anchor, /staticAssets\.some/);
  assert.throws(
    () => generateSdkEntry({ directory: root, name: "bad-name" }),
    /native application identifier/,
  );
});
test("generated native startup exposes whitelisted identity and ready/memory/error diagnostics", () => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-build-identity-"));
  try {
    generateSdkEntry({
      directory: root,
      name: "Consumer",
      buildIdentity: {
        inputFingerprint: "a".repeat(64),
        runtimeSha256: "b".repeat(64),
        secret: "must-not-ship",
      },
    });
    const anchor = readFileSync(resolve(root, "RokuAnchor.ts"), "utf8");
    for (const marker of ["RNR_BUILD", "RNR_HOST_READY", "RNR_HOST_MEMORY", "ROKU_HOST_ERROR"])
      assert.ok(anchor.includes(marker), marker);
    const memory = /onMemorySnapshot:(info=>.+?),onError:/.exec(anchor)?.[1];
    assert.ok(memory, "Generated memory callback is missing");
    const messages = [];
    const emit = new Function("console", "return " + memory)({
      log: (marker, json) => messages.push([marker, JSON.parse(json)]),
    });
    emit({ availableKb: 2n ** 61n, usagePercent: 72, hermesHeap: { used: 42n } });
    assert.deepEqual(messages, [
      [
        "RNR_HOST_MEMORY",
        {
          availableKb: "2305843009213693952",
          usagePercent: 72,
          hermesHeap: { used: "42" },
        },
      ],
    ]);
    assert.ok(!anchor.includes("must-not-ship"));
    assert.throws(
      () => generateSdkEntry({ directory: root, buildIdentity: { inputFingerprint: "bad" } }),
      /Invalid build identity/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("standalone SDK preparation honors configured native identity and storage namespace", async () => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-configured-native-"));
  try {
    writeFileSync(resolve(root, "App.tsx"), "export default 1;");
    writeFileSync(resolve(root, "font.ttf"), "fixture-font");
    const config = {
      name: "ConfiguredApp",
      entry: "App.tsx",
      storageNamespace: "ConfiguredStorage",
      fonts: { defaultFamily: "Fixture", assets: { Fixture: "./font.ttf" } },
    };
    const writeConfig = (value) =>
      writeFileSync(resolve(root, "roku.config.json"), JSON.stringify(value));
    writeConfig(config);
    const result = await prepareRokuProject(root, { frontend: false });
    assert.equal(result.profile, "production");
    assert.equal(
      JSON.parse(readFileSync(resolve(result.directory, "build-profile.json"))).profile,
      "production",
    );
    const development = await prepareRokuProject(root, { frontend: false, profile: "development" });
    assert.equal(development.directory, resolve(root, ".roku/development"));
    assert.equal(development.profile, "development");
    assert.equal(
      JSON.parse(readFileSync(resolve(result.directory, "build-profile.json"))).profile,
      "production",
    );
    await assert.rejects(
      prepareRokuProject(root, { frontend: false, profile: "typo" }),
      /Choose Roku profile/,
    );
    assert.equal(result.native.scene, "ConfiguredAppScene");
    assert.match(
      readFileSync(resolve(result.generated, "RokuAnchor.ts"), "utf8"),
      /storageNamespace:"ConfiguredStorage"/,
    );
    for (const invalid of [
      { ...config, displayName: 7 },
      { ...config, displayName: "bad\ntitle" },
      { ...config, storageNamespace: "" },
    ]) {
      writeConfig(invalid);
      assert.throws(() => readRokuConfig(root), /single-line string/);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("logical font families survive standalone configuration and native generation", async () => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-configured-faces-"));
  try {
    writeFileSync(resolve(root, "App.tsx"), "export default 1;");
    writeFileSync(resolve(root, "regular.ttf"), "regular fixture");
    writeFileSync(resolve(root, "bold.ttf"), "bold fixture");
    const fonts = {
      defaultFamily: "Body",
      assets: { Regular: "./regular.ttf", Bold: "./bold.ttf" },
      families: { Body: { normal: { 400: "Regular", 700: "Bold" } } },
    };
    const writeConfig = () =>
      writeFileSync(
        resolve(root, "roku.config.json"),
        JSON.stringify({
          name: "FontConsumer",
          entry: "App.tsx",
          fonts,
        }),
      );
    writeConfig();
    const result = await prepareRokuProject(root, { frontend: false });
    assert.deepEqual(JSON.parse(JSON.stringify(result.fonts.families)), fonts.families);
    const anchor = readFileSync(resolve(result.generated, "RokuAnchor.ts"), "utf8");
    assert.ok(anchor.includes(`families:${JSON.stringify(fonts.families)}`));
    assert.deepEqual(
      readFileSync(result.fonts.assets.Bold),
      readFileSync(resolve(root, "bold.ttf")),
    );
    fonts.families.Body.normal[700] = "Missing";
    writeConfig();
    assert.throws(() => readRokuConfig(root), /C04_FONT_FACE_CONFIG/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the esbuild React Compiler is on by default and Metro retains its Babel configuration", () => {
  const root = mkdtempSync(resolve(tmpdir(), "roku-react-compiler-"));
  const config = (options) => {
    writeFileSync(
      resolve(root, "roku.config.json"),
      JSON.stringify({ name: "App", entry: "App.tsx", ...options }),
    );
    return readRokuConfig(root);
  };
  try {
    writeFileSync(resolve(root, "App.tsx"), "export default function App() { return null; }");
    assert.equal(config({}).reactCompiler, true);
    assert.equal(config({ reactCompiler: true }).reactCompiler, true);
    assert.equal(config({ reactCompiler: false }).reactCompiler, false);
    assert.equal(config({ bundler: "metro" }).reactCompiler, false);
    assert.equal(config({ reactCompiler: false, bundler: "metro" }).reactCompiler, false);
    assert.throws(() => config({ reactCompiler: "true" }), /boolean/);
    assert.throws(() => config({ reactCompiler: true, bundler: "metro" }), /Metro Babel/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the channel version comes from roku.config.json, then package.json, then 0.1.0", (t) => {
  const root = temporaryRoot(t, "roku-channel-version-");
  writeFileSync(resolve(root, "App.tsx"), "export default 1;");
  const version = (config, packageJson) => {
    writeFileSync(
      resolve(root, "roku.config.json"),
      JSON.stringify({ name: "App", entry: "App.tsx", ...config }),
    );
    if (packageJson === undefined) rmSync(resolve(root, "package.json"), { force: true });
    else writeFileSync(resolve(root, "package.json"), JSON.stringify(packageJson));
    return readRokuConfig(root).version;
  };
  assert.equal(version({}, undefined), "0.1.0");
  assert.equal(version({}, { name: "app" }), "0.1.0");
  assert.equal(version({}, { version: "not-a-version" }), "0.1.0");
  assert.equal(version({}, { version: "2.7.31" }), "2.7.31");
  assert.equal(version({}, { version: "1.4.0-beta.2" }), "1.4.0");
  assert.equal(version({}, { version: "1.4.0+build.9" }), "1.4.0");
  assert.equal(version({ version: "3.0.12" }, { version: "2.7.31" }), "3.0.12");
  assert.equal(version({ version: "0.0.0" }, undefined), "0.0.0");
  for (const invalid of ["1.2", "1.2.3.4", "1.2.3-beta", "01.2.3", "v1.2.3", "", 123, null])
    assert.throws(() => version({ version: invalid }, undefined), /MAJOR\.MINOR\.BUILD/);
  assert.throws(
    () => version({ version: "1.2.99999999999999999999" }, undefined),
    /MAJOR\.MINOR\.BUILD/,
  );
});

test("both build paths write the same manifest entries, including the configured version", async (t) => {
  const root = temporaryRoot(t, "roku-manifest-");
  writeFileSync(resolve(root, "App.tsx"), "export default 1;");
  writeFileSync(resolve(root, "font.ttf"), "fixture-font");
  writeFileSync(resolve(root, "package.json"), JSON.stringify({ version: "4.5.6" }));
  const config = {
    name: "VersionedApp",
    entry: "App.tsx",
    displayName: "Versioned App",
    background: "#123456",
    fonts: { defaultFamily: "Fixture", assets: { Fixture: "./font.ttf" } },
  };
  const writeConfig = (value) =>
    writeFileSync(resolve(root, "roku.config.json"), JSON.stringify(value));
  const generatedManifest = async () => {
    const result = await prepareRokuProject(root, { frontend: false });
    const source = readFileSync(resolve(result.directory, "roku-config.ts"), "utf8");
    assert.match(
      source,
      /^import \{ rokuSdkPipeline \} from "react-native-roku\/build\/project";$/m,
    );
    const body =
      /export default \{ \.\.\.([\s\S]+), pipeline: rokuSdkPipeline\(undefined, \{"experiments":\["direct-commit"\],"perfTrace":false,"engine":"direct"\}, "production"\) \} satisfies RokuConfig;\n$/.exec(
        source,
      )?.[1];
    assert.ok(body, source);
    return JSON.parse(body).app.manifestEntries;
  };
  writeConfig(config);
  const expected = {
    title: "Versioned App",
    major_version: 4,
    minor_version: 5,
    build_version: 6,
    ui_resolutions: "hd,fhd",
    rsg_version: "2.0",
    run_as_process: 1,
    splash_color: "0x123456FF",
    splash_min_time: 0,
  };
  assert.deepEqual(await generatedManifest(), expected);
  const prepared = [];
  const preBuild = async (context) => void prepared.push(context);
  const custom = createRokuSdkConfiguration(root, preBuild);
  assert.deepEqual(custom.app.manifestEntries, expected);
  // The application's preBuild still runs, with the SDK's context.
  const context = { config: { rootDir: root }, isRebuild: false };
  await custom.pipeline.build.preBuild(context);
  assert.deepEqual(prepared, [context]);
  // Both rk commands emit a classic script rather than one IIFE, and answer unchanged
  // files from the compile cache just before the SDK's own compiler.
  for (const stage of [custom.pipeline.build, custom.pipeline.startDev])
    assert.deepEqual(
      stage.plugins.map(({ plugin, position }) => [plugin.name, position]),
      [
        ["react-native-roku:script-scope", "first"],
        ["react-native-roku:shared-sdk-packages", "first"],
        ["react-native-roku:sdk-transform-cache", { before: "solid" }],
      ],
    );
  assert.equal(custom.app.entryPoint, "src/generated/entry.ts");
  writeConfig({ ...config, inputLaunch: true });
  assert.deepEqual(await generatedManifest(), { ...expected, supports_input_launch: 1 });
  writeConfig({ ...config, inputLaunch: "yes" });
  await assert.rejects(generatedManifest(), /"inputLaunch" must be a boolean/);

  writeConfig({ ...config, nativeUiResolution: false });
  assert.equal((await generatedManifest()).ui_resolutions, "fhd");
  writeConfig({ ...config, nativeUiResolution: "yes" });
  await assert.rejects(generatedManifest(), /"nativeUiResolution" must be a boolean/);
  writeConfig({ ...config, instantResume: true });
  assert.deepEqual(await generatedManifest(), { ...expected, sdk_instant_resume: 1 });
  writeConfig({ ...config, instantResume: "yes" });
  await assert.rejects(generatedManifest(), /"instantResume" must be a boolean/);
  writeConfig({ ...config, version: "10.0.123" });
  const bumped = { ...expected, major_version: 10, minor_version: 0, build_version: 123 };
  assert.deepEqual(await generatedManifest(), bumped);
  assert.deepEqual(createRokuSdkConfiguration(root, preBuild).app.manifestEntries, bumped);
});

test("stages artwork referenced by CLI and custom SDK manifests and removes deleted slots", async (t) => {
  const root = temporaryRoot(t, "roku-artwork-");
  const configFile = resolve(root, "roku.config.json");
  const pictures = resolve(packageRoot, "examples/tv-reference/src/assets/channel");
  const icon = readFileSync(resolve(pictures, "icon-hd.png"));
  const splash = readFileSync(resolve(pictures, "splash-fhd.png"));
  writeFileSync(resolve(root, "App.tsx"), "export default 1;");
  writeFileSync(resolve(root, "icon.png"), icon);
  writeFileSync(resolve(root, "splash.png"), splash);
  const configure = (artwork) =>
    writeFileSync(configFile, JSON.stringify({ name: "App", entry: "App.tsx", ...artwork }));
  const prepare = () => prepareRokuProject(root, { frontend: false });
  configure({ icon: { hd: "icon.png" }, splash: { fhd: "splash.png" } });
  const { directory } = await prepare();
  const custom = createRokuSdkConfiguration(root);
  for (const [key, bytes] of [
    ["mm_icon_focus_hd", icon],
    ["splash_screen_fhd", splash],
  ]) {
    const uri = `pkg:/images/rnr-channel/${key}.png`;
    assert.equal(custom.app.manifestEntries[key], uri);
    assert.match(readFileSync(resolve(directory, "roku-config.ts"), "utf8"), new RegExp(key));
    assert.deepEqual(readFileSync(resolve(directory, "pkg", uri.slice(5))), bytes);
  }
  await custom.pipeline.build.preBuild({ config: { rootDir: root }, isRebuild: false });
  const staged = "pkg/images/rnr-channel/mm_icon_focus_hd.png";
  assert.deepEqual(readFileSync(resolve(root, staged)), icon);
  configure({ icon: { hd: "splash.png" } });
  await assert.rejects(prepare(), /icon\.hd expects a static 290x218 png/);
  assert.deepEqual(readFileSync(resolve(directory, staged)), icon);
  configure({ splash: { fhd: "splash.png" } });
  await prepare();
  assert.equal(existsSync(resolve(directory, staged)), false);
});

/** The generated entry, scene and every native component, validated as one channel. */
test("the generated BrightScript channel has no diagnostics, including the exit handshake", (t) => {
  const program = new Program({
    rootDir: packageRoot,
    minFirmwareVersion: "16.0.0",
    logLevel: "error",
  });
  t.after(() => program.dispose());
  for (const [path, source] of generatedChannel(t)) program.setFile(path, source);
  program.validate();
  assert.deepEqual(
    program
      .getDiagnostics()
      .map((d) => `${d.file?.pkgPath}:${(d.range?.start.line ?? 0) + 1}: ${d.message}`),
    [],
  );
});

test("Main leaves its loop on every exit signal and gives the Scene a bounded time to answer", (t) => {
  const main = generatedChannel(t).get("source/Main.brs");
  // Home and Back both end the loop with "exit while", never a bare return, so the
  // Scene is always told the channel is closing before Main returns.
  assert.equal((main.match(/exit while/g) ?? []).length, 2);
  assert.match(main, /isScreenClosed\(\) then exit while/);
  assert.match(main, /getField\(\)="exitRequested" and message\.getData\(\)=true then exit while/);
  // Roku OS 16 drops a Scene observer registered before show(), so the exit request is
  // observed after it, and a request made earlier is read before the first wait.
  assert.match(
    main,
    /screen\.show\(\)\n\s*scene\.observeField\("exitRequested",port\)\n\s*while scene\.exitRequested<>true/,
  );
  assert.ok(main.indexOf('observeField("exitRequested"') > main.indexOf("screen.show()"));
  assert.match(main, /scene\.setField\("exiting",true\)/);
  assert.match(main, /observeField\("exitAcknowledged",port\)/);
  // A wait of 0 never times out, so the remaining time is clamped to at least 1 ms.
  assert.doesNotMatch(main, /wait\(0,port\)\n\s*end sub/);
  assert.match(main, /if remaining<1 then remaining=1\n\s*message=wait\(remaining,port\)/);
  const limit = Number(/TotalMilliseconds\(\)<(\d+)/.exec(main)?.[1]);
  assert.ok(limit > 0 && limit <= 500, "The exit wait must be short and fixed");
  // An older Scene without the field must still exit at once.
  assert.match(main, /if not scene\.hasField\("exiting"\) then return/);
});

test("the fake store reads its fixtures on the request Task before dispatching a command", (t) => {
  const files = generatedChannel(t);
  const xml = files.get("components/RNRTestChannelStore.xml");
  const source = files.get("components/RNRTestChannelStore.brs");
  assert.match(xml, /extends="Task"/);
  assert.doesNotMatch(xml, /onChange=/i);
  assert.match(source, /sub init\(\)\s+m\.top\.functionName = "submit"\s+end sub/i);
  assert.match(
    source,
    /sub submit\(\)[\s\S]+createObject\("roFileSystem"\)[\s\S]+readAsciiFile\(/i,
  );
  assert.match(
    source,
    /m\.store\.observeField\(resultFields\[req\.op\], port\)[\s\S]+m\.store\.command = "getCatalog"/i,
  );
  assert.match(
    source,
    /event = wait\(0, port\)\s+if type\(event\) <> "roSGNodeEvent"\s+refuse\("[^"]+"\)\s+return\s+end if\s+emitResult\(event\.getData\(\)\)/i,
  );
  assert.match(
    source,
    /if GetInterface\(result, "ifSGNodeChildren"\) = invalid[\s\S]+return\s+end if[\s\S]+result\.getChildCount\(\)/i,
  );
});

test("generated startup reports unavailable native nodes before dereferencing them", (t) => {
  const files = generatedChannel(t);
  const source = files.get("source/Main.brs");
  const scene = files.get("components/ConsumerScene.brs");
  assert.match(
    source,
    /if screen=invalid or port=invalid\n\s*print "react-native-roku:[^"]+"\n\s*return\n\s*end if\n\s*screen\.setMessagePort\(port\)/,
  );
  assert.match(
    source,
    /scene=screen\.CreateScene\("ConsumerScene"\)\n\s*if scene=invalid\n\s*print "react-native-roku:[^"]+"\n\s*return\n\s*end if\n\s*screen\.show\(\)/,
  );
  assert.match(
    scene,
    /root = m\.top\.findNode\("reactRoot"\)\n\s*if root = invalid\n\s*print "react-native-roku:[^"]+"\n\s*else\n\s*root\.setFocus\(true\)\n\s*end if\n\s*m\.top\.observeField\("exiting", "onExiting"\)/,
  );
});

test("an invalid firmware buffer report cannot compare with a number or pause audio", (t) => {
  const audio = generatedChannel(t).get("components/RNRAudio.brs");
  const buffering = /sub onSeekBufferStatus\(\)[\s\S]*?\nend sub/.exec(audio)?.[0];
  assert.ok(buffering);
  assert.match(buffering, /if status = invalid then return\n\s*percentage = status\.percentage/);
  assert.match(buffering, /if percentage = invalid then return/);
  for (const type of ["Int", "LongInt", "Float", "Double"]) {
    assert.ok(buffering.includes('GetInterface(percentage, "if' + type + '") = invalid'));
  }
  assert.match(
    buffering,
    /if m\.warnedBufferPercentage <> true\n\s*m\.warnedBufferPercentage = true\n\s*print "react-native-roku:[^"]+"\n\s*end if\n\s*return\n\s*end if\n\s*if percentage >= 100 then reassertSeekPause\(\)/,
  );
});

test("the Scene answers the exit signal and owners of native tasks watch it", (t) => {
  const files = generatedChannel(t);
  const scene = files.get("components/ConsumerScene.brs");
  assert.match(scene, /observeField\("exiting", "onExiting"\)/);
  assert.match(scene, /if m\.top\.exiting then m\.top\.exitAcknowledged = true/);
  for (const field of ["exiting", "exitAcknowledged"])
    assert.match(
      files.get("components/ConsumerScene.xml"),
      new RegExp(`id="${field}" type="boolean"`),
    );
  // Each component that starts a task or a decoder stops it when the Scene announces the exit.
  for (const name of ["RNRTextRaster", "RNRDeviceFacts", "RNRAudio"]) {
    const source = files.get(`components/${name}.brs`);
    assert.match(source, /observeFieldScoped\("exiting", "onSceneExiting"\)/, name);
  }
});

test("a missing native keyboard returns an unconfirmed close before opening a session", (t) => {
  const source = generatedChannel(t).get("components/RNRAppControl.brs");
  const open = source.split("sub openTextEntryDialog(request as object)")[1].split("end sub")[0];
  assert.match(
    open,
    /dialog = CreateObject\("roSGNode", "StandardKeyboardDialog"\)\s+editor = invalid\s+if dialog <> invalid then editor = dialog\.textEditBox\s+if editor = invalid\s+publishTextEntryReply\(request\.id, invalid, false, 0\)\s+return\s+end if/,
  );
});

test("the raster render wrapper only parses small disposal-sized packets", (t) => {
  const files = generatedChannel(t);
  const wrapper = files.get("components/RNRTextRaster.brs");
  const worker = files.get("components/RNRTextRasterTask.brs");
  assert.match(
    wrapper,
    /function isDisposeRequest\(request as string\) as boolean\s+(?:'[^\n]+\s+)*if request\.Len\(\) > 128 then return false\s+parsed = ParseJson\(request\)/,
  );
  assert.match(wrapper, /m\.task\.command = request/);
  assert.match(
    worker,
    /function handleCommand\(command as string\)[\s\S]*request = ParseJson\(command\)/,
  );
});

test("the raster render wrapper refuses an unobservable task and retires its partial observers", (t) => {
  const source = generatedChannel(t).get("components/RNRTextRaster.brs");
  const startup = source.split("sub onRequest()")[1].split("end sub")[0];
  assert.match(
    startup,
    /if not observeRasterTask\(m\.task\)\s+retireRasterTask\("Native text raster task observers are unavailable"\)\s+return\s+end if\s+m\.task\.command = request\s+m\.task\.control = "RUN"/,
  );
  const observe = source.split("function observeRasterTask")[1].split("end function")[0];
  assert.match(observe, /if not task\.observeField\("reply", "onReply"\) then return false/);
  assert.match(observe, /return task\.observeField\("state", "onTaskState"\)/);
  assert.match(observe, /catch failure\s+return false/);
  const retire = source.split("sub retireRasterTask")[1].split("end sub")[0];
  assert.match(
    retire,
    /task = m\.task\s+m\.task = invalid\s+id = m\.lastRequestId\s+m\.lastRequestId = invalid\s+releaseRasterObservers\(task\)\s+if id <> invalid then m\.top\.reply = FormatJson\(\{ id: id, version: 3, error: message \}\)/,
  );
  assert.match(
    source,
    /for each field in \["reply", "state"\]\s+try\s+task\.unobserveField\(field\)\s+catch failure/,
  );
});

test("a dispose request never starts a task, and a closing channel never restarts one", (t) => {
  const files = generatedChannel(t);
  const raster = files.get("components/RNRTextRaster.brs");
  const facts = files.get("components/RNRDeviceFacts.brs");
  // Starting a thread to dispose of a thread that never existed costs time at exit.
  assert.match(
    raster,
    /if m\.task = invalid\n\s+'[^\n]*\n\s+'[^\n]*\n\s+if isDisposeRequest\(request\) then return\n\s+m\.task = CreateObject/,
  );
  assert.match(facts, /if m\.disposing = true and m\.task = invalid then return/);
  assert.match(facts, /sub startTask\(command as string\)\n\s+if m\.disposing = true then return/);
  // The restart after an unexpected stop already respects disposal; keep it that way.
  assert.match(
    facts,
    /state <> "stop" and state <> "done" then return[\s\S]*if m\.disposing = true then return[\s\S]*startTask\(""\)/,
  );
  assert.match(raster, /if not isCurrentTask\(event\) or m\.exiting = true then return/);
  // Every exit-time command still reaches the task's own dispose branch.
  for (const [name, source] of [
    ["raster", raster],
    ["facts", facts],
  ])
    assert.match(source, /m\.task\.command = FormatJson\(\{ type: "dispose"/, name);
});

test("the packaged file task replies on malformed requests and firmware failures", (t) => {
  const task = generatedChannel(t).get("components/RNRFileTask.brs");
  const dispatch = task.split("sub runFileRequest()")[1].split("end sub")[0];
  assert.match(dispatch, /try\s+packet = ParseJson\(m\.top\.request\)/);
  assert.match(
    dispatch,
    /if type\(packet\) <> "roAssociativeArray"\s+m\.top\.reply = FormatJson\(\{ ok: false, error: "Invalid file request" \}\)\s+return/,
  );
  assert.match(
    dispatch,
    /m\.top\.reply = FormatJson\(performFileRequest\(packet\)\)\s+catch failure/,
  );
  assert.match(
    dispatch,
    /catch failure\s+'[^\n]*\n\s+m\.top\.reply = FormatJson\(\{ ok: false, error: "Roku file request failed" \}\)/,
  );
  assert.match(task, /GetInterface\(op, "ifString"\) = invalid then return \{ ok: false/);
  assert.match(
    task,
    /if fs = invalid then return \{ ok: false, error: "Roku file service is unavailable" \}/,
  );
});

test("generated task wrappers refuse failed allocation and ignore events from retired tasks", (t) => {
  const files = generatedChannel(t);
  for (const kind of ["DeviceFacts", "TextRaster"]) {
    const source = files.get(`components/RNR${kind}.brs`);
    const fields =
      kind === "DeviceFacts" ? ["Reply", "Event", "TaskState"] : ["Reply", "TaskState"];
    assert.match(
      source,
      /m\.task = CreateObject\("roSGNode", "[^"]+"\)\n\s*if m\.task = invalid\n\s*if m\.lastRequestId <> invalid then m\.top\.reply = FormatJson\([^\n]+unavailable[^\n]+\n\s*m\.lastRequestId = invalid\n\s*return\n\s*end if/,
    );
    assert.match(
      source,
      /function isCurrentTask\(event as object\) as boolean\n\s*if m\.task = invalid then return false\n\s*source = event\.getRoSGNode\(\)\n\s*if source = invalid then return false\n\s*return m\.task\.isSameNode\(source\)/,
    );
    for (const field of fields)
      assert.match(
        source,
        new RegExp(`sub on${field}\\(event as object\\)\\n\\s*if not isCurrentTask\\(event\\)`),
      );
  }
});

test("the device-facts Task checks startup resources and contains missing network facts", (t) => {
  const source = generatedChannel(t).get("components/RNRDeviceFactsTask.brs");
  assert.match(
    source,
    /m\.device = CreateObject\("roDeviceInfo"\)\s+if m\.device = invalid then return/,
  );
  assert.match(
    source,
    /port = CreateObject\("roMessagePort"\)\s+if port = invalid then return\s+if not m\.top\.observeField\("command", port\) then return\s+m\.memoryUsagePercent = 0\s+monitor = invalid\s+enabledEvents = \[\]/,
  );
  assert.match(
    source,
    /sub publishNetwork\(\)\s+try\s+linked = m\.device\.getLinkStatus\(\)\s+catch failure\s+linked = invalid\s+end try\s+if GetInterface\(linked, "ifBoolean"\) = invalid\s+if m\.warnedNetwork <> true\s+m\.warnedNetwork = true[^]*?return\s+end if/,
  );
  assert.match(
    source,
    /display = m\.device\.getDisplayProperties\(\)\s+if type\(display\) <> "roAssociativeArray" then display = \{\}/,
  );
});

test("the generated device facts bridge publishes valid link status without optional network facts", (t) => {
  const source = generatedChannel(t).get("components/RNRDeviceFactsTask.brs");
  const network = source.split("sub publishNetwork()")[1].split("end sub")[0];
  assert.match(
    network,
    /network = \{ connected: linked \}\s+try\s+connection = m\.device\.getConnectionType\(\)/,
  );
  assert.match(
    network,
    /if isString\(connection\)\s+network\["connectionType"\] = connection\s+else if m\.warnedConnection <> true/,
  );
  assert.match(
    network,
    /internet = m\.device\.getInternetStatus\(\)\s+catch failure\s+internet = invalid\s+end try\s+if GetInterface\(internet, "ifBoolean"\) <> invalid\s+network\.internet = internet/,
  );
  assert.match(
    network,
    /m\.top\.event = FormatJson\(\{ type: "system", snapshot: \{ network: network \} \}\)/,
  );
});

test("the generated device facts bridge bounds render and Task parsing", (t) => {
  const files = generatedChannel(t);
  const wrapper = files.get("components/RNRDeviceFacts.brs");
  const worker = files.get("components/RNRDeviceFactsTask.brs");
  assert.match(wrapper, /if request\.Len\(\) <= 128\s+parsed = ParseJson\(request\)/);
  assert.match(
    worker,
    /if command\.Len\(\) > 65536\s+m\.top\.reply = FormatJson\(\{ id: id, error: "Device facts request exceeds the bridge limit" \}\)\s+return true\s+end if\s+request = ParseJson\(command\)/,
  );
});

test("generated request identifiers guard regex allocation and matching", (t) => {
  const files = generatedChannel(t);
  for (const name of ["DeviceFacts", "DeviceFactsTask", "TextRaster", "TextRasterTask"]) {
    const source = files.get(`components/RNR${name}.brs`);
    const id = source
      .split("function requestId(command as string) as dynamic")[1]
      .split("end function")[0];
    assert.match(
      id,
      /pattern = CreateObject\("roRegex"[^\n]+\n\s*if pattern = invalid then return invalid\s+match = pattern\.match\(Right\(command, 32\)\)\s+if type\(match\) <> "roArray" then return invalid\s+if match\.count\(\) = 2 then return ParseJson\(match\[1\]\)/,
      name,
    );
  }
});

test("the generated DeviceFacts Task validates optional firmware fields independently", (t) => {
  const source = generatedChannel(t).get("components/RNRDeviceFactsTask.brs");
  const publish = source.split("sub publishDeviceEvent(info as dynamic)")[1].split("end sub")[0];
  assert.match(
    publish,
    /audioChanged = eventBoolean\(info, "audioCodecCapabilityChanged"\)\s+videoChanged = eventBoolean\(info, "videoCodecCapabilityChanged"\)\s+if audioChanged = true or videoChanged = true/,
  );
  assert.match(
    publish,
    /screenReader = eventBoolean\(info, "audioGuideEnabled"\)\s+if screenReader <> invalid/,
  );
  assert.match(publish, /focused = eventBoolean\(info, "appFocused"\)\s+if focused <> invalid/);
  assert.match(
    publish,
    /if isString\(memoryLevel\) or GetInterface\(memoryLevel, "ifInt"\) <> invalid or GetInterface\(memoryLevel, "ifLongInt"\) <> invalid/,
  );
  assert.match(
    publish,
    /if info\.doesExist\("linkStatus"\) or info\.doesExist\("internetStatus"\) then publishNetwork\(\)/,
  );
  assert.match(
    source,
    /if GetInterface\(value, "ifBoolean"\) <> invalid then return value\s+warnInvalidDeviceEvent\(\)\s+return invalid/,
  );
  assert.match(
    source,
    /if m\.warnedMalformedEvent = true then return\s+m\.warnedMalformedEvent = true/,
  );
});

test("the DeviceFacts Task answers its first request before registering firmware events", (t) => {
  const source = generatedChannel(t).get("components/RNRDeviceFactsTask.brs");
  const run = source.split("sub runDeviceFacts()")[1].split("end sub")[0];
  const at = (text) => {
    const index = run.indexOf(text);
    assert.notEqual(index, -1, text);
    return index;
  };
  // Registering the event ports blocks the Task thread. Launch waits on the first reply, so
  // nothing but reading the request and the cheap screen reader state may precede it.
  const firstReply = at("running = handleCommand(command)");
  assert.ok(at('observeField("command", port)') < firstReply);
  assert.ok(at("publishInitialScreenReader()") < firstReply);
  for (const slow of [
    "startMemoryMonitor(port)",
    "attachDeviceEventPort(port)",
    "configureDeviceEvent(eventName, true)",
    "publishNetwork()",
  ])
    assert.ok(firstReply < at(slow), slow);
  // A retired or failed first request must still skip the registrations and release cleanly.
  assert.match(run, /if running and setupPending\s+setupPending = false/);
  assert.ok(at("setupPending = false") < at("for each eventName in enabledEvents"));
});

test("the DeviceFacts Task can answer queries when optional firmware event registration fails", (t) => {
  const source = generatedChannel(t).get("components/RNRDeviceFactsTask.brs");
  const run = source.split("sub runDeviceFacts()")[1].split("end sub")[0];
  assert.match(
    run,
    /publishInitialScreenReader\(\)\s+command = m\.top\.command[\s\S]+monitor = startMemoryMonitor\(port\)\s+if attachDeviceEventPort\(port\)\s+deviceEvents = \["codec", "audioGuide", "focus", "link", "internet"\]\s+if monitor = invalid then deviceEvents\.push\("memory"\)\s+for each eventName in deviceEvents\s+if configureDeviceEvent\(eventName, true\) then enabledEvents\.push\(eventName\)\s+end for\s+end if\s+(?:'[^\n]*\s+)?republishScreenReader\(\)/,
  );
  assert.match(
    run,
    /while running[\s\S]+handleCommand\(command\)[\s\S]+for each eventName in enabledEvents\s+configureDeviceEvent\(eventName, false\)\s+end for/,
  );
  assert.match(
    source,
    /function attachDeviceEventPort\(port as object\) as boolean\s+try\s+m\.device\.setMessagePort\(port\)\s+return true\s+catch failure\s+print .+\s+return false/,
  );
  const configure = source.split("function configureDeviceEvent(")[1].split("end function")[0];
  assert.match(
    configure,
    /try\s+[\s\S]+catch failure\s+accepted = false\s+end try\s+if enabled and not accepted then print .+\s+return accepted/,
  );
  assert.match(configure, /accepted = m\.device\.enableLinkStatusEvent\(enabled\)/);
  assert.match(configure, /accepted = m\.device\.enableInternetStatusEvent\(enabled\)/);
  for (const name of [
    "CodecCapChanged",
    "AudioGuideChanged",
    "AppFocus",
    "LowGeneralMemory",
    "LinkStatus",
    "InternetStatus",
  ])
    assert.match(configure, new RegExp("enable" + name + "Event[(]enabled[)]"));
  assert.match(
    source,
    /sub publishInitialScreenReader\(\)\s+try\s+m\.screenReader = m\.device\.isAudioGuideEnabled\(\)\s+m\.top\.event = .+m\.screenReader.+\s+catch failure/,
  );
});

test("the DeviceFacts Task subscribes to app-memory events and retires the subscription", (t) => {
  const source = generatedChannel(t).get("components/RNRDeviceFactsTask.brs");
  assert.match(
    source,
    /CreateObject\("roAppMemoryMonitor"\)\s+if monitor <> invalid\s+monitor\.setMessagePort\(port\)\s+if monitor\.EnableMemoryWarningEvent\(true\) = true then return monitor/,
  );
  assert.match(
    source,
    /type\(message\) = "roAppMemoryNotificationEvent"\s+try\s+publishAppMemoryEvent\(message\.getInfo\(\)\)\s+catch failure\s+warnInvalidDeviceEvent\(\)/,
  );
  assert.match(source, /if monitor <> invalid\s+try\s+monitor\.EnableMemoryWarningEvent\(false\)/);
});

test("the generated device facts bridge starts a task only with working observers", (t) => {
  const source = generatedChannel(t).get("components/RNRDeviceFacts.brs");
  const startup = source.split("sub startTask(command as string)")[1].split("end sub")[0];
  const refusal = startup.split("if not observeDeviceFactsTask(m.task)")[1];
  assert.ok(refusal, "DeviceFacts checks observer admission before issuing RUN");
  assert.match(
    refusal,
    /failedTask = m\.task\s+m\.task = invalid\s+request = m\.lastRequestId\s+m\.lastRequestId = invalid\s+releaseDeviceFactsObservers\(failedTask\)/,
  );
  assert.match(
    refusal,
    /if request <> invalid\s+m\.top\.reply = FormatJson\(\{ id: request, error: "Device facts task observers are unavailable" \}\)/,
  );
  assert.match(
    refusal,
    /end if\s+return\s+end if\s+m\.task\.command = command\s+m\.task\.control = "RUN"/,
  );
  const observe = source.split("function observeDeviceFactsTask")[1].split("end function")[0];
  for (const [field, callback] of [
    ["reply", "onReply"],
    ["event", "onEvent"],
    ["state", "onTaskState"],
  ]) {
    assert.ok(
      observe.includes(`if not task.observeField("${field}", "${callback}") then return false`),
    );
  }
  assert.match(observe, /catch failure\s+return false\s+end try\s+return true/);
  assert.match(
    source,
    /for each field in \["reply", "event", "state"\]\s+try\s+task\.unobserveField\(field\)\s+catch failure[^]*?end try\s+end for/,
  );
});

test("the focus router keeps the table logic to lookups, setFocus and field writes, and sends every key on", (t) => {
  const files = generatedChannel(t);
  const router = files.get("components/RNRFocusRouter.brs");
  const xml = files.get("components/RNRFocusRouter.xml");
  for (const field of ["focusTable", "keyEvent"])
    assert.match(xml, new RegExp(`<field id="${field}" `));
  assert.match(xml, /onChange="onFocusTable"/);
  // Every key ends in keyEvent and is consumed, as KeyHandler does with handleAllKeys.
  assert.match(
    router,
    /function onKeyEvent\(key as string, press as boolean\) as boolean[\s\S]*m\.top\.keyEvent = event\n\s+return true\nend function/,
  );
  assert.match(xml, /id="selectHoldCheck" type="integer" onChange="onSelectHoldCheck"/);
  assert.match(router, /if key = "OK" or key = "enter" then timeSelect\(event, press\)/);
  assert.match(router, /event\["heldms"\] = m\.selectClock\.totalMilliseconds\(\)/);
  assert.match(router, /if not press then m\.selectClock = invalid/);
  assert.match(
    router,
    /if m\.selectClock = invalid or event\.getData\(\) <> m\.selectserial then return/,
  );
  // Only a press that is an arrow with a table is routed; a release never is.
  assert.match(router, /if press and index <> invalid then routeArrow\(event, index\)/);
  // A move needs a prepared target for the node that has focus, a node that took focus, and
  // keys JavaScript has finished with; everything else is counted for JavaScript.
  assert.match(router, /m\.forwarded <= m\.acknowledged/);
  assert.match(router, /target\.setFocus\(true\)\n\s+if target\.hasFocus\(\)/);
  assert.match(router, /m\.forwarded = m\.forwarded \+ 1\n\s+event\["forwarded"\] = m\.forwarded/);
  // The router reads nothing but the table; it computes no direction itself.
  assert.doesNotMatch(router, /\.translation|\.boundingRect|sgDirection/);
  // Focus falling out of the router's tree must not lose every later key: the router takes it
  // back unless the keyboard dialog holds it, and again when that dialog closes.
  assert.match(router, /m\.top\.observeFieldScoped\("focusedChild", "onFocusedChild"\)/);
  assert.match(
    router,
    /sub retakeFocus\(\)\n\s+if m\.top\.isInFocusChain\(\) then return[\s\S]*if scene\.dialog <> invalid then return\n\s+m\.top\.setFocus\(true\)/,
  );
  assert.match(router, /scene\.observeFieldScoped\("dialog", "onDialogChanged"\)/);
  // The router outlives a reloaded app: a table of another session resets it, and every key says which.
  assert.match(router, /if session <> m\.session then resetSession\(session\)/);
  assert.match(
    router,
    /sub resetSession\(session as string\)[\s\S]*m\.sequence = 0\n\s+m\.forwarded = 0\nend sub/,
  );
  assert.match(router, /event\["session"\] = m\.session/);
  // A table older than the router's own moves puts the device's focus back on top of a stale commit.
  assert.match(router, /if table\.seq < m\.sequence/);
  // Detached nodes retain their owning Scene. A full table may reuse their IDs.
  assert.match(
    router,
    /if table\.full = true or m\.nodes = invalid\s+m\.nodes = \{\}[\s\S]*?m\.found = \{\}\s+end if/,
  );
});

test("the text raster returns mask pixels with native calls only, never a regex over the bitmap", (t) => {
  const task = generatedChannel(t).get("components/RNRTextRasterTask.brs");
  // On a Roku Ultra (OS 16.0.4), roRegex.replaceAll over the hex text of a 764x58
  // mask took 74 s, past the 20 s request deadline, so an app whose first screen
  // had letter-spaced text never started. getByteArray plus toBase64String took
  // 3-6 ms for masks up to 365,632 bytes.
  assert.doesNotMatch(task, /replaceAll|alphaBase64|toHexString/);
  assert.match(task, /return \{ format: "rgba8", pixels: rgba\.toBase64String\(\) \}/);
});

test("the raster Task requires working filename checks, filesystem and input observer before waiting", (t) => {
  const task = generatedChannel(t).get("components/RNRTextRasterTask.brs");
  assert.match(
    task,
    /namespacePattern = CreateObject\("roRegex"[^\n]+\n\s*if namespacePattern = invalid then return\s+if not namespacePattern\.isMatch\(namespace\) then return\s+m\.assetName = CreateObject\("roRegex"[^\n]+\n\s*if m\.assetName = invalid then return\s+m\.directory = /,
  );
  assert.match(
    task,
    /m\.fs = CreateObject\("roFileSystem"\)\s+if m\.fs = invalid then return\s+if not m\.fs\.createDirectory\(m\.directory\)\s+stat = m\.fs\.stat\(m\.directory\)\s+if stat = invalid then return\s+if stat\.type <> "directory" then return/,
  );
  assert.match(
    task,
    /port = CreateObject\("roMessagePort"\)\s+if port = invalid then return\s+if not m\.top\.observeField\("command", port\) then return[\s\S]+message = wait\(0, port\)/,
  );
  assert.match(
    task,
    /registry = CreateObject\("roFontRegistry"\)\s+if registry = invalid then return \{ error: "[^"]+" \}\s+if not registry\.register\(textRun\.font\)/,
  );
});

test("the raster Task declines a shadow when native region allocation or drawing is refused", (t) => {
  const task = generatedChannel(t).get("components/RNRTextRasterTask.brs");
  assert.match(
    task,
    /region = CreateObject\("roRegion", [^\n]+\)\s+if region = invalid then return false\s+region\.setScaleMode\(1\)/,
  );
  assert.match(
    task,
    /if not target\.drawScaledObject\(0, 0, scaleX, scaleY, region\) then return false\s+target\.finish\(\)\s+return true/,
  );
  const shadow = task.split("function drawTextShadow(")[1].split("end function")[0];
  assert.equal(
    [...shadow.matchAll(/if not scaleSmoothly\([^\n]+ then return \{ error: "[^"]+" \}/g)].length,
    2,
  );
  assert.match(
    shadow,
    /if not canvas\.bitmap\.drawObject\(0, 0, layer\) then return \{ error: "[^"]+" \}/,
  );
});

test("the raster Task checks the PNG transfer buffer before decoding", (t) => {
  const task = generatedChannel(t).get("components/RNRTextRasterTask.brs");
  const write = task.split("function writeTextAsset(")[1].split("end function")[0];
  assert.match(
    write,
    /bytes = CreateObject\("roByteArray"\)\s+if bytes = invalid then return \{ error: "Native text asset buffer is unavailable" \}\s+bytes\.fromBase64String\(request\.data\)/,
  );
  assert.match(write, /if not bytes\.writeFile\(path\) then return \{ error: "[^"]+" \}/);
});

test("the raster Task validates native font-family metadata before selecting a font", (t) => {
  const task = generatedChannel(t).get("components/RNRTextRasterTask.brs");
  const prepare = task.split("function prepareTextRun(")[1].split("end function")[0];
  assert.match(
    prepare,
    /families = registry\.getFamilies\(\)\s+if GetInterface\(families, "ifArray"\) = invalid or GetInterface\(families, "ifArrayGet"\) = invalid then return \{ error: "[^"]+" \}\s+if families\.count\(\) <> 1 then return \{ error: "[^"]+" \}/,
  );
  assert.match(
    prepare,
    /family = families\[0\]\s+if not isString\(family\) then return \{ error: "[^"]+" \}\s+font = registry\.getFont\(family, textRun\.size, false, false\)/,
  );
});

test("the text raster draws runs and their shadows in their colours and writes the PNG natively", (t) => {
  const files = generatedChannel(t);
  const task = files.get("components/RNRTextRasterTask.brs");
  assert.match(task, /if request\.type = "draw" then return drawTextAsset\(request\)/);
  // The bitmap starts as the first ink's RGB with zero alpha, so antialiased
  // edges do not darken, and the PNG is encoded and written on the device.
  assert.match(task, /background = runs\[0\]\.color and &hFFFFFF00/);
  // With a shadow, edges blend towards the shadow's RGB, which the ink sits over.
  assert.match(task, /background = textRun\.shadow\.color and &hFFFFFF00/);
  assert.match(task, /canvas = newTextBitmap\(request, background\)/);
  assert.match(task, /png = canvas\.bitmap\.getPng\(0, 0, canvas\.width, canvas\.height\)/);
  assert.match(task, /if not png\.writeFile\(path\) then return/);
  // Every run, and a mask's single run, is validated before a bitmap of up to
  // 16 MB is allocated.
  for (const operation of ["rasterMask", "drawTextAsset"]) {
    const body = task.slice(task.indexOf(`function ${operation}(`));
    assert.ok(body.indexOf("prepareTextRun(") < body.indexOf("newTextBitmap("), operation);
  }
  // A run's shadow is validated with it, drawn under every run's ink, and
  // blurred with smoothly scaled (bilinear) halvings and doublings.
  const draw = task.slice(task.indexOf("function drawTextAsset("));
  assert.ok(draw.indexOf("isShadow(") < draw.indexOf("newTextBitmap("));
  assert.ok(draw.indexOf("drawTextShadow(") < draw.indexOf("drawTextRun(canvas.bitmap"));
  assert.match(task, /region\.setScaleMode\(1\)/);
  assert.match(task, /sigma = shadow\.radius \/ 2/);
  // A run whose lines overflow their measured widths at the bitmap size is
  // drawn smaller, with its baselines kept, before any shadow or ink.
  const prepare = task.slice(task.indexOf("function prepareTextRun("));
  assert.match(prepare, /return fitTextRun\(registry, family, font, textRun\.size, commands\)/);
  assert.match(task, /font\.getOneLineWidth\(draw\.text, 100000\) > draw\.width \+ 0\.5/);
  assert.match(task, /lowered = font\.getAscent\(\) - fitted\.getAscent\(\)/);
  // Both sides of the wire protocol name the same version.
  const native = Number(/function rasterProtocol\(\) as integer\n\s+return (\d+)/.exec(task)[1]);
  const script = readFileSync(resolve(packageRoot, "src/scene/SdkTextRasterTransport.ts"), "utf8");
  assert.equal(Number(/const textRasterProtocol = (\d+);/.exec(script)[1]), native);
  for (const literal of files.get("components/RNRTextRaster.brs").matchAll(/version: (\d+)/g))
    assert.equal(Number(literal[1]), native);
});

test("the generated keyboard tolerates an editor that retires before the dialog", (t) => {
  const source = generatedChannel(t).get("components/RNRAppControl.brs");
  const prefix = source.split("function textEntryPrefix() as dynamic")[1].split("end function")[0];
  const caret = source.split("sub onTextEntryCaret(event as object)")[1].split("end sub")[0];
  const close = source.split("sub onTextEntryClosed(event as object)")[1].split("end sub")[0];
  assert.match(
    prefix,
    /editor = m\.textEntryDialog\.textEditBox\s+if editor = invalid then return invalid/,
  );
  assert.match(
    prefix,
    /cursor = editor\.cursorPosition\s+if not isTextEntryInteger\(cursor\) then return invalid/,
  );
  assert.match(caret, /editor = m\.textEntryDialog\.textEditBox\s+if editor = invalid then return/);
  assert.match(
    caret,
    /owner = event\.getRoSGNode\(\)\s+if owner = invalid then return\s+if not editor\.isSameNode\(owner\) then return/,
  );
  assert.match(
    close,
    /m\.textEntryDialog = invalid[^]*?releaseTextEntryFields\(dialog, \["buttonSelected", "wasClosed", "text"\]\)/,
  );
  assert.match(
    close,
    /try\s+editor = dialog\.textEditBox\s+if editor <> invalid then releaseTextEntryFields\(editor, \["cursorPosition", "text"\]\)\s+catch failure[^]*?end try/,
  );
  assert.match(
    close,
    /try\s+dialog\.text = ""\s+catch failure[^]*?end try[^]*?publishTextEntryReply\(id, value, true, revision\)[^]*?openTextEntryDialog\(nextRequest\)/,
  );
});

test("the generated keyboard requires button and close observations before opening", (t) => {
  const source = generatedChannel(t).get("components/RNRAppControl.brs");
  const open = source.split("sub openTextEntryDialog(request as object)")[1].split("end sub")[0];
  assert.match(
    open,
    /if not observeTextEntryLifecycle\(dialog\)\s+releaseTextEntryFields\(dialog, \["buttonSelected", "wasClosed"\]\)\s+publishTextEntryReply\(request\.id, invalid, false, 0\)\s+return\s+end if\s+m\.textEntryId = request\.id/,
  );
  assert.match(open, /m\.textEntryDialog = dialog\s+scene\.dialog = dialog/);
  const observe = source.split("function observeTextEntryLifecycle(")[1].split("end function")[0];
  assert.match(
    observe,
    /if not observeTextEntryField\(dialog, "buttonSelected", "onTextEntryButton"\) then return false\s+return observeTextEntryField\(dialog, "wasClosed", "onTextEntryClosed"\)/,
  );
  assert.match(
    source,
    /function observeTextEntryField[^\n]+\s+try\s+return node\.observeFieldScoped\(field, callback\)\s+catch failure\s+return false/,
  );
  assert.match(
    source,
    /sub releaseTextEntryFields[^\n]+\s+for each field in fields\s+try\s+node\.unobserveFieldScoped\(field\)\s+catch failure/,
  );
});

test("optional keyboard observation refusal leaves native editing available", (t) => {
  const source = generatedChannel(t).get("components/RNRAppControl.brs");
  const open = source.split("sub openTextEntryDialog(request as object)")[1].split("end sub")[0];
  assert.match(
    open,
    /m\.textEntryObserveChanges = observeTextEntryField\(dialog, "text", "onTextEntryText"\)\s+if not m\.textEntryObserveChanges then warnTextEntryObservation\(\)/,
  );
  assert.match(
    open,
    /cursorObserved = observeTextEntryField\(editor, "cursorPosition", "onTextEntryCaret"\)/,
  );
  assert.match(open, /textObserved = observeTextEntryField\(editor, "text", "onTextEntryCaret"\)/);
  assert.match(
    open,
    /m\.textEntryObserveSelection = cursorObserved or textObserved\s+if not cursorObserved or not textObserved then warnTextEntryObservation\(\)\s+end if\s+m\.textEntryDialog = dialog\s+scene\.dialog = dialog/,
  );
  assert.match(
    source,
    /sub warnTextEntryObservation\(\)\s+if m\.warnedTextEntryObservation = true then return\s+m\.warnedTextEntryObservation = true/,
  );
});

test("the generated keyboard validates wire packets before updating or closing a dialog", (t) => {
  const source = generatedChannel(t).get("components/RNRAppControl.brs");
  assert.match(
    source,
    /if Len\(payload\) <= 32768 then request = ParseJson\(payload\)\s+if not validTextEntryPacket\(request\)\s+if m\.warnedTextEntryPacket <> true[\s\S]+return\s+end if[\s\S]+if request\.update = true/,
  );
  const validation = /function validTextEntryPacket[\s\S]+?end function/.exec(source)?.[0];
  assert.ok(validation);
  assert.match(
    validation,
    /if not isTextEntryInteger\(request\.id\) or request\.id < 1 then return false/,
  );
  assert.match(
    validation,
    /if not isTextEntryInteger\(request\.revision\) or request\.revision < 0 then return false/,
  );
  assert.match(validation, /if request\.close = true then return request\.update <> true/);
  assert.match(
    validation,
    /GetInterface\(request\.text, "ifString"\) = invalid or Len\(request\.text\) > 4096 then return false\s+if request\.update = true then return true/,
  );
  assert.match(
    validation,
    /GetInterface\(request\.secure, "ifBoolean"\) = invalid then return false/,
  );
  assert.match(
    validation,
    /if not isTextEntryInteger\(request\.maxLength\) or request\.maxLength < 1 or request\.maxLength > 4096 then return false/,
  );
});

test("configuration errors name the file, the field and the offending value", (t) => {
  const root = temporaryRoot(t, "roku-config-messages-");
  const file = resolve(root, "roku.config.json");
  writeFileSync(resolve(root, "App.tsx"), "export default 1;");
  const read = (config) => {
    writeFileSync(file, typeof config === "string" ? config : JSON.stringify(config));
    return () => readRokuConfig(root);
  };
  const base = { name: "App", entry: "App.tsx" };
  assert.throws(
    () => readRokuConfig(root),
    (error) => error.name === "RokuUserError" && error.message.includes(file),
  );
  assert.throws(read({ entry: "App.tsx" }), (error) => {
    assert.ok(error.message.includes(file));
    assert.match(error.message, /"name" is required/);
    return true;
  });
  assert.throws(read({ ...base, name: "Bad Name" }), (error) => {
    assert.ok(error.message.includes(file));
    assert.match(error.message, /"name" is "Bad Name"/);
    return true;
  });
  assert.throws(read({ ...base, name: 7 }), /"name" is 7/);
  assert.throws(read({ ...base, entry: "Missing.tsx" }), (error) => {
    assert.match(error.message, /"entry" points to "Missing.tsx"/);
    assert.ok(error.message.includes(resolve(root, "Missing.tsx")));
    return true;
  });
  assert.throws(read({ ...base, bundler: "webpack" }), /"bundler": "webpack"/);
  assert.throws(read({ ...base, entryMode: "x" }), /"entryMode" is "x"/);
  assert.throws(
    read({ ...base, reactCompiler: "yes" }),
    /"reactCompiler" must be a boolean.*"yes"/,
  );
  assert.throws(read({ ...base, background: "red" }), /"background".*"red"/);
  assert.throws(read({ ...base, viewport: { width: 0, height: 1 } }), /"viewport".*"width":0/);
  assert.throws(read({ ...base, version: "1.2" }), /"version" must be.*"1\.2"/);
  assert.throws(read({ ...base, device: "192.168.1.5" }), (error) => {
    assert.ok(error.message.includes(file));
    assert.match(error.message, /"device" must be an object.*"192\.168\.1\.5"/);
    return true;
  });
  assert.throws(read({ ...base, device: { host: "http://192.168.1.5:8060/" } }), (error) => {
    assert.ok(error.message.includes(file));
    assert.match(error.message, /"device\.host" must be.*"http:\/\/192\.168\.1\.5:8060\/"/);
    return true;
  });
  assert.throws(read({ ...base, device: { host: 5 } }), /"device\.host" must be.*got 5/);
  assert.throws(read({ ...base, displayName: 5 }), /"displayName" must be a nonempty.*5/);
  assert.throws(read("{ not json"), (error) => {
    assert.ok(error.message.includes(file));
    assert.match(error.message, /not valid JSON/);
    return true;
  });
  assert.throws(read("[]"), /must contain a JSON object/);
});

test("unknown configuration keys produce a warning that suggests the closest known key", (t) => {
  const root = temporaryRoot(t, "roku-config-warnings-");
  const file = resolve(root, "roku.config.json");
  writeFileSync(resolve(root, "App.tsx"), "export default 1;");
  const warnings = (config) => {
    writeFileSync(file, JSON.stringify({ name: "App", entry: "App.tsx", ...config }));
    return rokuConfigWarnings(root);
  };
  assert.deepEqual(warnings({}), []);
  assert.deepEqual(
    warnings({ $schema: "x", version: "1.0.0", displayName: "A", dev: { port: 1 } }),
    [],
  );
  assert.deepEqual(warnings({ versoin: "1.0.0" }), [
    `${file}: unknown key "versoin" is ignored; did you mean "version"?`,
  ]);
  assert.deepEqual(warnings({ device: { host: "192.168.1.5" } }), []);
  assert.deepEqual(warnings({ device: { hots: "192.168.1.5" } }), [
    `${file}: unknown key "device.hots" is ignored. Known keys: host.`,
  ]);
  assert.match(warnings({ backgroud: "#000000" })[0], /did you mean "background"\?/);
  assert.match(warnings({ displayname: "A" })[0], /did you mean "displayName"\?/);
  const unrelated = warnings({ somethingElseEntirely: 1 });
  assert.equal(unrelated.length, 1);
  assert.match(unrelated[0], /"somethingElseEntirely" is ignored\. Known keys: name, /);
  // Unknown keys do not stop a build; the config still loads.
  assert.equal(readRokuConfig(root).name, "App");
  writeFileSync(file, "{ not json");
  assert.deepEqual(rokuConfigWarnings(root), []);
  writeFileSync(file, JSON.stringify({ name: "App", entry: "App.tsx", versoin: "1.0.0" }));
  const doctor = doctorRokuProject(root);
  const check = doctor.checks.find((value) => value.name === "configuration keys");
  assert.match(check.message, /unknown key "versoin"/);
});

test("a font package that cannot be resolved names the asset and the fix", (t) => {
  const root = temporaryRoot(t, "rnr-font-");
  writeFileSync(resolve(root, "package.json"), "{}");
  assert.throws(() => resolveProjectFont(root, "@fontsource/missing/files/a.ttf"), {
    name: "RokuUserError",
    message:
      /"@fontsource\/missing\/files\/a.ttf" in roku.config.json fonts.assets cannot be found\. Run pnpm install/,
  });
  assert.equal(resolveProjectFont(root, "./fonts/a.ttf"), resolve(root, "fonts/a.ttf"));
});

test("the generated entry signals the launch beacon unless launchCompleteBeacon is false", async (t) => {
  const { generateSdkEntry, readRokuConfig } = await import("./project.mjs");
  const directory = mkdtempSync(resolve(tmpdir(), "rnr-beacon-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const entry = (options) => {
    generateSdkEntry({ directory, name: "Beacon", ...options });
    return readFileSync(resolve(directory, "RokuAnchor.ts"), "utf8");
  };
  assert.doesNotMatch(entry({}), /launchCompleteBeacon/);
  assert.match(entry({ launchCompleteBeacon: false }), /launchCompleteBeacon:false,/);
  // The focus engine is off unless the app asks for it.
  assert.doesNotMatch(entry({}), /focusEngine/);
  assert.match(entry({ focusEngine: true }), /focusEngine:true,/);
  const root = mkdtempSync(resolve(tmpdir(), "rnr-beacon-config-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(resolve(root, "src"));
  writeFileSync(resolve(root, "src/App.tsx"), "export default function App() { return null; }\n");
  writeFileSync(
    resolve(root, "roku.config.json"),
    JSON.stringify({ name: "Beacon", entry: "src/App.tsx", launchCompleteBeacon: "no" }),
  );
  assert.throws(() => readRokuConfig(root), /"launchCompleteBeacon" must be a boolean/);
  writeFileSync(
    resolve(root, "roku.config.json"),
    JSON.stringify({ name: "Beacon", entry: "src/App.tsx", focusEngine: "yes" }),
  );
  assert.throws(() => readRokuConfig(root), /"focusEngine" must be a boolean/);
});

test("the secure text task reports terminal closure even if native Close throws", (t) => {
  const source = generatedChannel(t).get("components/RNRSecureTextSocketTask.brs");
  const run = source.split("sub runSecureTextSocket()")[1].split("end sub")[0];
  assert.match(run, /if socket <> invalid\s+try\s+socket\.Close\(\)\s+catch failure/);
  assert.match(
    run,
    /end try\s+end if\s+if observing\s+try\s+m\.top\.unobserveField\("command"\)\s+catch failure\s+print [^\n]+\s+end try\s+end if\s+m\.top\.event = FormatJson\(\{ type: "closed" \}\)/,
  );
});

test("the secure text task validates command observation before opening and closes on startup failure", (t) => {
  const source = generatedChannel(t).get("components/RNRSecureTextSocketTask.brs");
  const run = source.split("sub runSecureTextSocket()")[1].split("end sub")[0];
  assert.match(
    run,
    /try\s+port = CreateObject\("roMessagePort"\)\s+if port <> invalid\s+observing = m\.top\.observeField\("command", port\)\s+end if\s+if observing\s+request = parseSocketCommand\(m\.top\.command\)\s+socket = configureTextSocket\(request, port\)/,
  );
  assert.match(run, /catch failure\s+print "react-native-roku: secure text socket failed"/);
  assert.doesNotMatch(run, /failure\.message/);
  assert.match(run, /end if\s+m\.top\.event = FormatJson\(\{ type: "closed" \}\)/);
});

test("the secure text task retains the socket across a refused native Open", (t) => {
  const source = generatedChannel(t).get("components/RNRSecureTextSocketTask.brs");
  const run = source.split("sub runSecureTextSocket()")[1].split("end sub")[0];
  assert.match(
    run,
    /socket = configureTextSocket\(request, port\)\s+if socket <> invalid\s+socket\.Open\(\)\s+handleSocketEvents\(socket, request, port\)/,
  );
  assert.match(
    run,
    /catch failure\s+print [^\n]+\s+end try\s+if socket <> invalid\s+try\s+socket\.Close\(\)/,
  );
  const configure = source.split("function configureTextSocket(")[1].split("end function")[0];
  assert.doesNotMatch(configure, /\.Open\(/);
});

test("the secure text task validates native event data before comparing or forwarding fields", (t) => {
  const source = generatedChannel(t).get("components/RNRSecureTextSocketTask.brs");
  const parser = source.split("function parseSocketCommand(")[1].split("end function")[0];
  const events = source.split("sub handleSocketEvents(")[1].split("end sub")[0];
  assert.match(
    events,
    /clock = CreateObject\("roTimespan"\)\s+if clock = invalid then return\s+clock\.Mark\(\)/,
  );
  assert.match(
    parser,
    /if len\(value\) = 0 or len\(value\) > 1573120 then return invalid\s+command = ParseJson\(value\)\s+if type\(command\) <> "roAssociativeArray" then return invalid\s+if not isSocketString\(command\.type\) then return invalid/,
  );
  assert.match(
    events,
    /if kind = 2 or kind = 3 or kind = 6 then exit while\s+if kind = 1 or \(kind = 4 and sendPending\) or kind = 5\s+info = message\.GetInfo\(\)\s+if type\(info\) <> "roAssociativeArray" then exit while/,
  );
  assert.match(
    events,
    /if not isSocketString\(info\.EffectiveUrl\) or not isSocketString\(info\.Protocol\) then exit while\s+if verified or info\.EffectiveUrl <> request\.url/,
  );
  assert.match(
    events,
    /if not isSocketInteger\(info\.Opcode\) then exit while\s+if info\.Opcode = 1/,
  );
  assert.match(
    events,
    /if not verified or not isSocketString\(info\.Text\) then exit while\s+if len\(info\.Text\) > 1048576 then exit while/,
  );
});

test("the native file task guards byte allocation and admits append before decoding", (t) => {
  const source = generatedChannel(t).get("components/RNRFileTask.brs");
  assert.match(
    source,
    /if op = "read"\s+bytes = CreateObject\("roByteArray"\)\s+if bytes = invalid then return \{ ok: false, error: "Roku file buffer is unavailable" \}\s+if bytes\.ReadFile\(path\)/,
  );
  assert.match(
    source,
    /append = false\s+if packet\.DoesExist\("append"\)\s+kind = type\(packet\.append\)\s+if kind <> "Boolean" and kind <> "roBoolean" then return \{ ok: false, error: "Expected a boolean append option" \}\s+append = packet\.append\s+end if\s+bytes = CreateObject\("roByteArray"\)\s+if bytes = invalid then return \{ ok: false, error: "Roku file buffer is unavailable" \}\s+bytes\.FromBase64String\(packet\.base64\)/,
  );
  assert.match(
    source,
    /if append\s+success = bytes\.AppendFile\(path\)\s+else\s+success = bytes\.WriteFile\(path\)/,
  );
});

test("the native file task separates an absent file from a malformed stat snapshot", (t) => {
  const source = generatedChannel(t).get("components/RNRFileTask.brs");
  const info = source.split('if op = "info"')[1].split('else if op = "list"')[0];
  assert.match(
    info,
    /if info = invalid then return \{ ok: true, value: \{ exists: false, uri: path \} \}/,
  );
  assert.match(
    info,
    /if type\(info\) <> "roAssociativeArray" then return \{ ok: false, error: "Invalid Roku file metadata" \}\s+if GetInterface\(info\.type, "ifString"\) = invalid then return \{ ok: false, error: "Invalid Roku file metadata" \}\s+details = \{ exists: true,/,
  );
  assert.match(
    info,
    /kind = type\(info\.size\)\s+if kind = "Integer" or kind = "roInt" or kind = "LongInteger" or kind = "roLongInteger"\s+if info\.size >= 0 then details\.size = info\.size/,
  );
});

test("production removes native test-store assets even after a development build", async (t) => {
  const root = temporaryRoot(t, "roku-test-store-profile-");
  writeFileSync(resolve(root, "App.tsx"), "export default function App() { return null; }");
  writeFileSync(resolve(root, "roku.config.json"), '{"name":"App","entry":"App.tsx"}');
  const outputDirectory = resolve(root, "scratch-channel");
  const development = await prepareRokuProject(root, {
    outputDirectory,
    profile: "development",
    frontend: false,
  });
  const entry = resolve(development.generated, "nativeComponents.ts");
  const component = resolve(development.generated, "native-components/RNRTestChannelStore.xml");
  assert.match(readFileSync(entry, "utf8"), /TestChannelStore/);
  assert.ok(existsSync(component));
  await prepareRokuProject(root, { outputDirectory, profile: "production", frontend: false });
  assert.doesNotMatch(readFileSync(entry, "utf8"), /TestChannelStore/);
  assert.equal(existsSync(component), false);
});

test("production rejects a project with reserved test-store resources", async (t) => {
  const root = temporaryRoot(t, "roku-test-store-resources-");
  writeFileSync(resolve(root, "App.tsx"), "export default function App() { return null; }");
  writeFileSync(resolve(root, "roku.config.json"), '{"name":"App","entry":"App.tsx"}');
  mkdirSync(resolve(root, "pkg/csfake"), { recursive: true });
  await assert.rejects(
    prepareRokuProject(root, { profile: "production", frontend: false }),
    /csfake/,
  );
});

test("real fonts outside a workspace app can be packaged through relative, absolute and linked paths", async (t) => {
  const directory = temporaryRoot(t, "roku-font-contained-");
  const root = resolve(directory, "apps/tv");
  const fonts = resolve(directory, "packages/ui/fonts");
  const brand = resolve(fonts, "Brand.data");
  const invalid = resolve(fonts, "invalid.ttf");
  mkdirSync(root, { recursive: true });
  mkdirSync(fonts, { recursive: true });
  const bytes = readFileSync(
    resolve(packageRoot, "node_modules/@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf"),
  );
  writeFileSync(brand, bytes);
  writeFileSync(invalid, "synthetic font input");
  symlinkSync(fonts, resolve(root, "linked-fonts"));
  for (const specifier of [
    "../../packages/ui/fonts/invalid.ttf",
    invalid,
    "./linked-fonts/invalid.ttf",
  ])
    assert.throws(() => resolveProjectFont(root, specifier), { name: "RokuUserError" });
  for (const specifier of [
    "../../packages/ui/fonts/Brand.data",
    brand,
    "./linked-fonts/Brand.data",
  ])
    assert.equal(resolveProjectFont(root, specifier), realpathSync(brand));

  writeFileSync(resolve(root, "App.tsx"), "export default function App() { return null; }");
  writeFileSync(
    resolve(root, "roku.config.json"),
    JSON.stringify({
      name: "FontWorkspace",
      entry: "App.tsx",
      fonts: { defaultFamily: "Brand", assets: { Brand: "./linked-fonts/Brand.data" } },
    }),
  );
  const project = await prepareRokuProject(root, { frontend: false });
  assert.deepEqual(readFileSync(project.fonts.assets.Brand), bytes);
});

test("migration: the default frontend preserves SVG component imports selected by the app's Metro config", async (t) => {
  const root = temporaryRoot(t, "roku-metro-svg-");
  ensureAppLinks(root);
  const library = resolve(root, "node_modules/react-native-svg-transformer");
  mkdirSync(library, { recursive: true });
  writeFileSync(resolve(library, "package.json"), '{"name":"react-native-svg-transformer"}');
  const { fileURLToPath } = await import("node:url");
  const babel = fileURLToPath(import.meta.resolve("@babel/core"));
  writeFileSync(
    resolve(library, "index.js"),
    `const { parseSync } = require(${JSON.stringify(babel)});
exports.transform = async ({ src, filename, options }) => {
  if (!src.includes("<path") || !filename.endsWith(".svg") || options.platform !== "roku")
    throw new Error("Unexpected SVG transformer input");
  const output = "import Svg, { Path } from 'react-native-svg'; export default function StockComponent() { return <Svg accessibilityLabel='stock-svg-component'><Path d='M0 0L16 0L16 16Z'/></Svg>; }";
  return { ast: parseSync(output, {
    babelrc: false,
    configFile: false,
    parserOpts: { plugins: ["jsx"] }
  }) };
};`,
  );
  writeFileSync(
    resolve(root, "metro.config.js"),
    `module.exports = {
      transformer: { babelTransformerPath: require.resolve("react-native-svg-transformer") },
      resolver: { assetExts: ["png"], sourceExts: ["js", "svg"] }
    };`,
  );
  writeFileSync(resolve(root, "package.json"), '{"name":"svg-consumer"}');
  writeFileSync(
    resolve(root, "App.tsx"),
    'import Icon from "./icon.svg"; export default function App() { return <Icon/>; }',
  );
  writeFileSync(
    resolve(root, "icon.svg"),
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><path d="M0 0L16 0L16 16Z"/></svg>',
  );
  writeFileSync(
    resolve(root, "roku.config.json"),
    '{"name":"SvgConsumer","legacyAdapters":true,"entry":"App.tsx","reactCompiler":false}',
  );
  const prepared = await prepareRokuProject(root);
  assert.match(
    readFileSync(resolve(prepared.generated, "application.mjs"), "utf8"),
    /stock-svg-component/,
  );
});
