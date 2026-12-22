import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import ts from "@typescript/typescript6";
import { buildDeclarations } from "./declarations.mjs";
import { acceptsVersion } from "../build/environment.mjs";
import { Parser, ParseMode, Program } from "brighterscript";
import {
  packageRoot,
  runtimeInputs,
  resolveRuntime,
  adapterModules,
  packagedReactNativeMinor,
} from "../build/index.mjs";
const manifest = JSON.parse(readFileSync(resolve(packageRoot, "package.json")));
assert.equal(manifest.name, "react-native-roku");
// Installed versions are exact; peer ranges are checked against the cohort by
// inspectPublicApi below.
for (const [name, spec] of Object.entries({
  ...manifest.dependencies,
  ...manifest.devDependencies,
}))
  assert.match(
    spec,
    /^(?:npm:(?:@[^/]+\/)?[^@]+@)?\d+\.\d+\.\d+(?:[-+][a-z\d.-]+)?$/i,
    `Expected a pinned registry package for ${name}`,
  );
// The package ships the status ledger of its own React Native line, and neither
// the generated surfaces nor the diffs (see docs/rn-surface.md).
assert.deepEqual(
  manifest.files.filter((entry) => entry.startsWith("compatibility/react-native")),
  [`compatibility/react-native/${packagedReactNativeMinor()}/status.json`],
  "package.json files must list the ledger of the React Native minor the registry pins, and nothing else of compatibility/react-native",
);
assert.ok(!manifest.files.includes("compatibility"), "Do not pack all of compatibility/");
for (const key of Object.keys(manifest.exports)) resolveRuntime(key === "." ? "" : key.slice(2));
for (const specifier of Object.values(adapterModules))
  assert.ok(specifier.startsWith("react-native-roku/"));
const sources = runtimeInputs();
// Parse authored helpers before packing or installing an SDK consumer. The
// independent SDK lane separately parses the actual generated package too.
for (const entry of sources.filter((entry) => entry.path.endsWith(".brs")))
  assert.deepEqual(
    Parser.parse(readFileSync(resolve(packageRoot, entry.path), "utf8"), {
      mode: ParseMode.BrightScript,
      minFirmwareVersion: "16.0.0",
    }).diagnostics,
    [],
    entry.path,
  );
// Then validate the components as one BrightScript project. This catches what
// parsing cannot: unknown functions or variables, wrong argument counts, XML
// callbacks and script references that do not exist. It takes well under a second.
const components = new Program({
  rootDir: packageRoot,
  minFirmwareVersion: "16.0.0",
  logLevel: "error",
});
for (const entry of sources.filter((entry) => entry.path.startsWith("native/components/")))
  components.setFile(
    `components/${basename(entry.path)}`,
    readFileSync(resolve(packageRoot, entry.path), "utf8"),
  );
components.validate();
const componentDiagnostics = components
  .getDiagnostics()
  .map(
    (diagnostic) =>
      `${diagnostic.file?.pkgPath}:${diagnostic.range?.start.line + 1}: ${diagnostic.message}`,
  );
components.dispose();
assert.deepEqual(componentDiagnostics, [], "BrightScript component diagnostics");
assert.ok(sources.length > 100);
console.log(
  JSON.stringify({
    status: "passed",
    exports: Object.keys(manifest.exports).length,
    inputs: sources.length,
  }),
);

// A link in a packaged Markdown file must work from the installed package. A
// relative link has to name a file that the `files` field packs; anything else
// (benchmark reports, campaign plans) is linked by its absolute repository URL.
{
  const packed = (path) =>
    path === "package.json" ||
    manifest.files.some((entry) => path === entry || path.startsWith(entry + "/"));
  const markdown = [];
  const collect = (directory) => {
    for (const entry of readdirSync(resolve(packageRoot, directory), { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) collect(path);
      else if (path.endsWith(".md")) markdown.push(path);
    }
  };
  for (const entry of manifest.files) {
    if (!existsSync(resolve(packageRoot, entry))) continue;
    if (statSync(resolve(packageRoot, entry)).isDirectory()) collect(entry);
    else if (entry.endsWith(".md")) markdown.push(entry);
  }
  const broken = [];
  for (const file of markdown)
    for (const match of readFileSync(resolve(packageRoot, file), "utf8").matchAll(
      /\]\(([^)\s]+)\)/g,
    )) {
      const link = match[1];
      if (/^(?:[a-z][a-z\d+.-]*:|#)/i.test(link)) continue;
      const target = relative(packageRoot, resolve(packageRoot, dirname(file), link.split("#")[0]));
      if (!existsSync(resolve(packageRoot, target)) || !packed(target))
        broken.push(`${file} -> ${link}`);
    }
  assert.deepEqual(
    broken,
    [],
    "Packaged Markdown links must name packaged files; use the repository URL for the rest",
  );
}

const consumerConfig = JSON.parse(readFileSync(resolve(packageRoot, "tsconfig.consumer.json")));
// Third-party declarations must come from the installed packages.
assert.deepEqual(
  consumerConfig.compilerOptions.paths,
  Object.fromEntries(
    Object.entries(adapterModules)
      .filter(([name]) => name === "react-native")
      .map(([name, specifier]) => [
        name,
        [manifest.exports["." + specifier.slice("react-native-roku".length)].types],
      ]),
  ),
);

const template = JSON.parse(
  readFileSync(resolve(packageRoot, "examples/hello-roku/package.template.json")),
);
assert.equal(template.dependencies[manifest.name], manifest.version);
assert.equal(
  template.dependencies.react,
  manifest.dependencies.react,
  "Template React must match the tested platform cohort",
);
assert.equal(
  template.devDependencies.esbuild,
  manifest.devDependencies.esbuild,
  "Template esbuild must match the tested platform cohort",
);
assert.ok(
  acceptsVersion(manifest.peerDependencies.esbuild, manifest.devDependencies.esbuild),
  "esbuild",
);
assert.equal(
  manifest.peerDependenciesMeta?.esbuild?.optional,
  true,
  "Metro-only apps omit esbuild",
);

for (const name of ["@roku-sdk/tooling", "@roku-sdk/dev-tools"])
  assert.equal(
    template.devDependencies[name],
    manifest.dependencies["@roku-sdk/runtime"],
    "Template SDK tooling must match the platform cohort",
  );
assert.equal(template.dependencies["@roku-sdk/rsg-ts"], manifest.dependencies["@roku-sdk/runtime"]);

const { inspectPublicApi } = await import("../build/release.mjs");
assert.deepEqual(inspectPublicApi(packageRoot).failures, []);

assert.equal(template.engines.node, manifest.engines.node);
assert.equal(template.packageManager, manifest.packageManager);

// Consumers with stricter flags than this package uses must compile against
// every export while reading only declarations, never the TypeScript source.
const declarations = buildDeclarations(packageRoot);
// The stable focus presentation prop and its deprecated alias are in the declarations
// consumers compile against.
{
  const read = (path) => readFileSync(resolve(declarations.directory, path), "utf8");
  assert.match(
    read("react-native/primitives.d.ts"),
    /readonly tvFocusPresentation\?: TVFocusPresentation/,
  );
  assert.match(
    read("react-native/primitives.d.ts"),
    /@deprecated[^\n]*\n\s*readonly unstable_tvFocusPresentation\?: TVFocusPresentation/,
  );
  assert.match(read("react-native/index.d.ts"), /TVFocusPresentation/);
  assert.match(
    read("react-native/image.d.ts"),
    /@deprecated[^\n]*\*\/\nexport declare const ImageBackground\b/,
  );
  const platformOnly = read("react-native/platformOnly.d.ts");
  assert.match(platformOnly, /@deprecated[^\n]*\n \*\/\nexport declare const Clipboard\b/);
  assert.match(
    platformOnly,
    /@deprecated[^\n]*\n \*\/\nexport declare function InputAccessoryView\b/,
  );
}
// Declarations may only name packages that consumers install with this one,
// which is why type-only packages such as @types/react-reconciler stay dev-only.
const shipped = new Set([
  ...Object.keys(manifest.dependencies),
  ...Object.keys(manifest.peerDependencies),
]);
const undeclared = new Set();
for (const entry of readdirSync(declarations.directory, { recursive: true }))
  if (/\.d\.[cm]?ts$/.test(entry))
    for (const [, specifier] of readFileSync(
      resolve(declarations.directory, entry),
      "utf8",
    ).matchAll(/(?:from |import\()"([^".][^"]*)"/g))
      if (!shipped.has(specifier.match(/^(?:@[^/]+\/)?[^/]+/)[0])) undeclared.add(specifier);
assert.deepEqual([...undeclared], [], "Declarations reference packages consumers do not install");
const strictFlags = {
  strict: true,
  noUncheckedIndexedAccess: true,
  exactOptionalPropertyTypes: true,
  skipLibCheck: true,
};
function typedConsumer({ links, files, compilerOptions }) {
  const consumer = mkdtempSync(resolve(tmpdir(), "roku-typed-consumer-"));
  try {
    for (const [name, target] of Object.entries({ [manifest.name]: packageRoot, ...links })) {
      mkdirSync(dirname(resolve(consumer, "node_modules", name)), { recursive: true });
      symlinkSync(target, resolve(consumer, "node_modules", name), "dir");
    }
    for (const [name, text] of Object.entries(files)) writeFileSync(resolve(consumer, name), text);
    writeFileSync(resolve(consumer, "tsconfig.json"), JSON.stringify(compilerOptions));
    const config = ts.getParsedCommandLineOfConfigFile(
      resolve(consumer, "tsconfig.json"),
      {},
      {
        ...ts.sys,
        onUnRecoverableConfigFileDiagnostic(diagnostic) {
          throw Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
        },
      },
    );
    const program = ts.createProgram(config.fileNames, config.options);
    const root = realpathSync(packageRoot) + sep;
    const diagnostics = [...config.errors, ...ts.getPreEmitDiagnostics(program)].map((value) => ({
      file: value.file && realpathSync(value.file.fileName),
      text: ts.formatDiagnostic(value, {
        getCanonicalFileName: (name) => name,
        getCurrentDirectory: () => consumer,
        getNewLine: () => "\n",
      }),
    }));
    const sources = program
      .getSourceFiles()
      .filter((file) => !file.isDeclarationFile && /\.[cm]?tsx?$/.test(file.fileName))
      .map((file) => realpathSync(file.fileName))
      .filter((path) => path.startsWith(root) && !path.startsWith(root + "node_modules" + sep));
    assert.deepEqual(sources, [], "Consumers must read package declarations, not its source");
    return diagnostics;
  } finally {
    rmSync(consumer, { recursive: true, force: true });
  }
}
const sdkSide = (key) =>
  /^\.\/src\/scene\/(?:Sdk[^/]*|createRokuHost)\.ts$/.test(manifest.exports[key].default ?? "");
const importAll = (keys) =>
  keys
    .map((key, index) => `import * as entry${index} from "${manifest.name}${key.slice(1)}";`)
    .join("\n") +
  `\nexport const entries = [${keys.map((_, index) => `entry${index}`).join(", ")}];\n`;
const reactExports = Object.keys(manifest.exports).filter(
  (key) => !/\.json$/.test(manifest.exports[key]) && key !== "./tsconfig" && !sdkSide(key),
);
const reactDiagnostics = typedConsumer({
  links: { "@types/react": resolve(packageRoot, "node_modules/@types/react") },
  files: {
    "index.tsx": `${importAll(reactExports)}
import manifest from "${manifest.name}/package.json";
import { Text, View } from "react-native";
import { Image } from "react-native";
const names: Record<string, string> = { app: manifest.name };
export function App({ title }: { title?: string }) {
  return (
    <View style={{ flexDirection: "row" }}>
      <Text>{title ?? names["app"] ?? "missing"}</Text>
      <Image source={{ uri: "pkg:/images/poster.png" }} style={{ width: 10, height: 10 }} />
    </View>
  );
}
`,
    "library.tsx": `
import {
  registerNativeModule, registerNativeComponent, runNativeSetup, provideAppManifest,
  declareNativeModuleAbsent, type RokuPlatform, type RokuNativeComponentFactory,
  type RokuNativeModuleFactory, type RokuSetup,
} from "${manifest.name}/native";
const makeModule: RokuNativeModuleFactory = (platform: RokuPlatform) => ({
  read: (key: string) => platform.storage("preferences").read(key),
});
const makeView: RokuNativeComponentFactory = () => () => null;
const setup: RokuSetup = () => provideAppManifest(() => ({ name: "Example" }));
registerNativeModule("Example", makeModule);
registerNativeComponent("ExampleView", makeView);
runNativeSetup("Example", () => setup);
declareNativeModuleAbsent("OptionalExample");
// @ts-expect-error Native modules must return objects.
registerNativeModule("Invalid", () => 1);
`,
    "rn-088.tsx": `
import { createRef } from "react";
import {
  Pressable,
  StatusBar,
  codegenNativeComponent,
  type FlatListHandle,
  type NativeViewHandle,
  type PressableStateCallbackType,
  type ScrollViewInstance,
  type VirtualizedListHandle,
} from "react-native";
const Badge = codegenNativeComponent<{ readonly count: number }>("Badge");
const Fallback = codegenNativeComponent("Fallback");
export function App() {
  const ref = createRef<NativeViewHandle>();
  const label = ({ pressed, focused }: PressableStateCallbackType) => String(pressed || focused);
  const entry = StatusBar.pushStackEntry({ barStyle: "auto" });
  StatusBar.replaceStackEntry(entry, { barStyle: "auto" });
  StatusBar.setBarStyle("auto");
  // @ts-expect-error The generic component still requires numeric count.
  const invalid = <Badge count="1" />;
  return (
    <>
      <Badge count={1} ref={ref} />
      <Fallback style={{ width: 1 }}>{invalid}</Fallback>
      <StatusBar barStyle="auto" />
      <Pressable style={(state) => ({ opacity: state.focused ? 1 : 0.5 })}>{label}</Pressable>
    </>
  );
}
export function getScroll(
  list: FlatListHandle,
  virtualized: VirtualizedListHandle,
): ScrollViewInstance | null {
  return list.getNativeScrollRef() ?? virtualized.getScrollRef();
}
`,
  },
  compilerOptions: {
    extends: `${manifest.name}/tsconfig`,
    compilerOptions: { ...strictFlags, resolveJsonModule: true, types: [] },
    files: ["index.tsx", "rn-088.tsx", "library.tsx"],
  },
});
assert.deepEqual(
  reactDiagnostics.map((value) => value.text),
  [],
  "Strict React consumer",
);
// SDK host code compiles under the Roku SDK configuration, as generated
// projects do. The Roku SDK itself ships TypeScript source, so its own files
// are checked under the consumer's flags; only those diagnostics are upstream.
const sdkExports = Object.keys(manifest.exports).filter(sdkSide);
const sdk = (name) => resolve(packageRoot, "node_modules/@roku-sdk", name);
const sdkDiagnostics = typedConsumer({
  links: Object.fromEntries(
    ["rsg-ts", "interfaces", "solid"].map((name) => [`@roku-sdk/${name}`, sdk(name)]),
  ),
  files: {
    "host.ts": `${importAll(sdkExports)}
import { createRokuHost } from "${manifest.name}/sdk-host";
export const host: typeof createRokuHost = createRokuHost;
`,
  },
  compilerOptions: {
    extends: "@roku-sdk/rsg-ts/tsconfig.json",
    compilerOptions: {
      ...strictFlags,
      lib: ["ES2022", "DOM"],
      types: ["@roku-sdk/interfaces/global"],
      rootDir: ".",
      composite: false,
      incremental: false,
      declaration: false,
      declarationMap: false,
      noEmit: true,
      jsx: "react-jsx",
      jsxImportSource: "@roku-sdk/solid",
    },
    files: ["host.ts"],
    include: [],
  },
});
const upstream = realpathSync(resolve(packageRoot, "node_modules/@roku-sdk")) + sep;
assert.deepEqual(
  sdkDiagnostics.filter((value) => !value.file?.startsWith(upstream)).map((value) => value.text),
  [],
  "Strict SDK host consumer",
);
console.log(
  JSON.stringify({
    status: "passed",
    typedConsumers: {
      flags: Object.keys(strictFlags),
      declarations: declarations.files,
      react: reactExports.length,
      sdk: sdkExports.length,
      upstreamSdkDiagnostics: sdkDiagnostics.length,
    },
  }),
);
