// `react-native-roku add`: adds Roku to an existing React Native app in place. It writes
// roku.config.json, adds the Roku packages and scripts to package.json and ignores the
// generated output. Like init, it installs nothing and never overwrites an existing value.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { projectPackageManager } from "./environment.mjs";
import { RokuUserError } from "./errors.mjs";
import { pluginFile } from "./projectPlugins.mjs";
const routerEntry = "expo-router/entry";

const starter = JSON.parse(
  readFileSync(new URL("../examples/hello-roku/package.template.json", import.meta.url), "utf8"),
);
// The starter's Inter faces, so bold and italic text draw with real faces.
const { colorDefaults, fonts: starterFontConfig } = JSON.parse(
  readFileSync(new URL("../examples/hello-roku/roku.config.json", import.meta.url), "utf8"),
);
const { variants: _variants, ...starterFonts } = starterFontConfig;
const routedStarterFonts = {
  ...starterFonts,
  assets: {
    ...starterFonts.assets,
    MonospaceRegular: "./node_modules/react-native-roku/build/fonts/SourceCodePro-Regular.ttf",
    MonospaceBold: "./node_modules/react-native-roku/build/fonts/SourceCodePro-Bold.ttf",
  },
  families: {
    ...starterFonts.families,
    monospace: { normal: { 400: "MonospaceRegular", 700: "MonospaceBold" } },
  },
};
const entryCandidates = [
  "index.js",
  "index.tsx",
  "index.ts",
  "index.jsx",
  "src/index.js",
  "src/index.tsx",
  "src/index.ts",
];
const appCandidates = [
  "App.tsx",
  "App.jsx",
  "App.js",
  "App.ts",
  "src/App.tsx",
  "src/App.jsx",
  "src/App.js",
  "src/App.ts",
];
const sourceExtensions = [".tsx", ".ts", ".jsx", ".js"];
const identifier = /^[A-Za-z][A-Za-z0-9_]*$/;
/** The optional build peer is installed at the app; the runtime owns its SDK and default font. */
const toolPackages = ["esbuild", "@types/react"];
export const rokuScripts = Object.freeze({
  "roku:dev": "react-native-roku dev",
  "roku:build": "react-native-roku build",
  "roku:run": "react-native-roku run",
  "roku:doctor": "react-native-roku doctor",
});
const ignored = [".roku/", "dist/roku-app*.zip"];
/** Packages whose install scripts pnpm 11 must be allowed to run (or told to skip). */
const pnpmBuilds = { "@roku-sdk/tooling": true, esbuild: true, "@parcel/watcher": false };

/**
 * pnpm settings a Roku build needs: install scripts it may run, and a hoisted
 * node_modules (the SDK build resolves its own dependencies from the app root,
 * and React Native recommends hoisting with pnpm too). Returns what changed
 * and anything the user must still decide.
 */
/** The lines of a top-level YAML block (`name:` and its indented entries). */
function yamlBlock(text, name) {
  const lines = text.split("\n"),
    start = lines.findIndex((line) => new RegExp(`^${name}:\\s*$`).test(line));
  if (start < 0) return undefined;
  let end = start + 1;
  while (end < lines.length && (lines[end].trim() === "" || /^\s/.test(lines[end]))) end++;
  return { lines, start, end };
}

export function preparePnpmWorkspace(root) {
  const path = resolve(root, "pnpm-workspace.yaml");
  let text = existsSync(path) ? readFileSync(path, "utf8") : "";
  const changes = [],
    notes = [];
  const npmrc = existsSync(resolve(root, ".npmrc"))
    ? readFileSync(resolve(root, ".npmrc"), "utf8")
    : "";
  const linker =
    /^nodeLinker:\s*["']?([\w-]+)/m.exec(text)?.[1] ??
    /^node-linker\s*=\s*([\w-]+)/m.exec(npmrc)?.[1];
  if (!linker) {
    // After a leading YAML document marker, so the setting stays in that document.
    text = /^---[^\n]*\n/.test(text)
      ? text.replace(/^---[^\n]*\n/, (marker) => `${marker}nodeLinker: hoisted\n`)
      : `nodeLinker: hoisted\n${text}`;
    changes.push("nodeLinker: hoisted");
  } else if (linker !== "hoisted")
    notes.push(
      `This project sets pnpm's node linker to "${linker}". The Roku build needs a hoisted node_modules (nodeLinker: hoisted in pnpm-workspace.yaml, which React Native recommends for pnpm as well).`,
    );
  // Only entries under allowBuilds count; the same names under catalog or
  // overrides say nothing about install scripts.
  const block = yamlBlock(text, "allowBuilds");
  const declared = new Set(
    block
      ? block.lines
          .slice(block.start + 1, block.end)
          .map((line) => /^\s+["']?([^"':\s]+)["']?\s*:/.exec(line)?.[1])
          .filter(Boolean)
      : [],
  );
  const entries = Object.entries(pnpmBuilds).filter(([name]) => !declared.has(name)),
    inline = !block && /^allowBuilds:/m.test(text);
  if (entries.length) {
    const lines = entries.map(
      ([name, allowed]) => `  ${name.startsWith("@") ? JSON.stringify(name) : name}: ${allowed}`,
    );
    if (block) {
      block.lines.splice(block.start + 1, 0, ...lines);
      text = block.lines.join("\n");
    } else if (inline)
      // An inline map (allowBuilds: {...}) is left for the user to extend.
      notes.push(
        `Allow install scripts for ${entries.map(([name]) => name).join(", ")} in pnpm-workspace.yaml (allowBuilds).`,
      );
    else text += `${text && !text.endsWith("\n") ? "\n" : ""}allowBuilds:\n${lines.join("\n")}\n`;
    if (!inline) changes.push("allowBuilds for the Roku tooling");
  }
  if (changes.length) writeFileSync(path, text);
  return { changes, notes };
}

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const relativePath = (root, path) => relative(root, path).split("\\").join("/");

/** The module an `import App from "./App"` (or require) in `source` names, resolved. */
function importedModule(root, file, source, binding) {
  const pattern = new RegExp(
    String.raw`import\s+${binding}\s+from\s+["']([^"']+)["']|${binding}\s*=\s*require\(\s*["']([^"']+)["']`,
  );
  const match = pattern.exec(source);
  const specifier = match?.[1] ?? match?.[2];
  if (!specifier?.startsWith(".")) return undefined;
  const base = resolve(dirname(file), specifier);
  for (const candidate of [
    base,
    ...sourceExtensions.map((extension) => base + extension),
    ...sourceExtensions.map((extension) => resolve(base, "index" + extension)),
  ])
    if (existsSync(candidate) && /\.[jt]sx?$/.test(candidate)) return candidate;
  return undefined;
}

/** The registration key an AppRegistry entry uses: a string literal, or app.json's name. */
function registrationKey(root, source) {
  const call = /AppRegistry\.registerComponent\(\s*(?:(["'])([^"']*)\1|([A-Za-z_$][\w$]*))/.exec(
    source,
  );
  if (!call) return undefined;
  if (call[2] !== undefined) return { key: call[2], from: "the registerComponent call" };
  const appJson = resolve(root, "app.json");
  const name = existsSync(appJson) ? readJson(appJson).name : undefined;
  return typeof name === "string" ? { key: name, from: "app.json" } : { key: undefined };
}

/** Works out the Roku configuration for the app in `root` without changing anything. */
export function planRokuAddition(root = process.cwd(), options = {}) {
  const manifestPath = resolve(root, "package.json");
  if (!existsSync(manifestPath))
    throw new RokuUserError(
      `There is no package.json in ${root}. Run add in the root of a React Native app, or use init to create a new app.`,
    );
  if (existsSync(resolve(root, "roku.config.json")))
    throw new RokuUserError(
      `${resolve(root, "roku.config.json")} already exists, so this app already has a Roku configuration.`,
    );
  const manifest = readJson(manifestPath);
  const appJson = existsSync(resolve(root, "app.json")) ? readJson(resolve(root, "app.json")) : {};
  const notes = [];
  const routed = (options.entry ?? manifest.main) === routerEntry;
  if (routed) pluginFile(root, "expo-router");
  let entry = routed ? routerEntry : undefined;
  let entryMode, name;
  const given = !routed && options.entry && resolve(root, options.entry);
  if (given && !existsSync(given)) throw new RokuUserError(`The entry ${given} does not exist.`);
  const candidates = routed
    ? []
    : given
      ? [given]
      : entryCandidates.map((path) => resolve(root, path));
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    const source = readFileSync(candidate, "utf8");
    const registration = registrationKey(root, source);
    if (registration) {
      entry = candidate;
      entryMode = "registry";
      name = registration.key;
      if (!name && !options.name)
        throw new RokuUserError(
          `${relativePath(root, candidate)} registers its app under a name add cannot read. Pass --name=<the registration key>.`,
        );
      break;
    }
    // Expo's registerRootComponent(App): build the App module in component mode.
    const root_ = /registerRootComponent\(\s*([A-Za-z_$][\w$]*)\s*\)/.exec(source);
    const app = root_ && importedModule(root, candidate, source, root_[1]);
    if (app) {
      entry = app;
      entryMode = "component";
      notes.push(
        `${relativePath(root, candidate)} uses registerRootComponent, so the Roku build renders ${relativePath(root, app)} directly.`,
      );
      break;
    }
    if (given) {
      entry = candidate;
      entryMode = "component";
      break;
    }
  }
  if (!entry)
    for (const candidate of appCandidates.map((path) => resolve(root, path)))
      if (existsSync(candidate)) {
        entry = candidate;
        entryMode = "component";
        break;
      }
  if (!entry)
    throw new RokuUserError(
      "add found no AppRegistry entry (index.js or index.tsx) and no App component. Pass --entry=<file>.",
    );
  if (options.name) {
    if (entryMode === "registry" && name && name !== options.name)
      throw new RokuUserError(
        `--name=${options.name} differs from the registration key "${name}" in ${relativePath(root, entry)}; a registry entry's name must be its registration key.`,
      );
    name = options.name;
  }
  const appName = appJson.name ?? appJson.expo?.name;
  name ??= typeof appName === "string" && identifier.test(appName) ? appName : "";
  if (!name)
    name =
      String(manifest.name ?? "")
        .replace(/^@[^/]+\//, "")
        .split(/[^A-Za-z0-9]+/)
        .filter(Boolean)
        .map((part) => part[0].toUpperCase() + part.slice(1))
        .join("")
        .replace(/^[^A-Za-z]+/, "") || "RokuApp";
  if (!identifier.test(name))
    throw new RokuUserError(
      entryMode === "registry"
        ? `The app registers itself as "${name}", but a Roku app name must be letters, digits or underscores starting with a letter. Register it under such a name, or pass --entry=<App component file> to build the component directly.`
        : `"${name}" is not a valid Roku app name. Pass --name= with letters, digits or underscores, starting with a letter.`,
    );
  const config = {
    name,
    ...(typeof appJson.displayName === "string" && appJson.displayName !== name
      ? { displayName: appJson.displayName }
      : {}),
    ...(routed ? { buildPlugins: ["expo-router"] } : {}),
    entry: routed ? routerEntry : relativePath(root, entry),
    ...(entryMode === "registry" ? { entryMode } : {}),
    colorDefaults,
    fonts: routed ? routedStarterFonts : starterFonts,
  };
  const packageSpecifier = options.packageSpecifier ?? starter.dependencies["react-native-roku"];
  const has = (dependency) =>
    manifest.dependencies?.[dependency] !== undefined ||
    manifest.devDependencies?.[dependency] !== undefined;
  const dependencies = Object.fromEntries(
    [["react-native-roku", packageSpecifier]].filter(([dependency]) => !has(dependency)),
  );
  const devDependencies = Object.fromEntries(
    toolPackages
      .map((dependency) => [dependency, starter.devDependencies[dependency]])
      .filter(([dependency]) => !has(dependency)),
  );
  const scripts = Object.fromEntries(
    Object.entries(rokuScripts).filter(([script]) => manifest.scripts?.[script] === undefined),
  );
  const react = manifest.dependencies?.react ?? manifest.devDependencies?.react;
  const wanted = starter.dependencies.react;
  if (
    react &&
    !String(react)
      .replace(/^[~^=]/, "")
      .startsWith(wanted.split(".").slice(0, 2).join("."))
  )
    notes.push(
      `react-native-roku is tested with React ${wanted}; this app uses ${react}. Use a compatible app React version or set "rendererReact": true in roku.config.json for the Roku bundle.`,
    );
  if (existsSync(resolve(root, "metro.config.js")) || existsSync(resolve(root, "metro.config.cjs")))
    notes.push(
      'The Roku build uses esbuild. To build with your Metro configuration and Babel plugins instead, set "bundler": "metro" in roku.config.json (see the getting-started guide).',
    );
  return {
    root,
    manager: projectPackageManager(root),
    config,
    dependencies,
    devDependencies,
    scripts,
    notes,
  };
}

/** The nearest ancestor directory (not `root`) that is a pnpm workspace root. */
function enclosingWorkspace(root) {
  for (let directory = dirname(resolve(root)); ; directory = dirname(directory)) {
    if (
      existsSync(resolve(directory, "pnpm-workspace.yaml")) ||
      existsSync(resolve(directory, "pnpm-lock.yaml"))
    )
      return directory;
    if (dirname(directory) === directory) return undefined;
  }
}

// Only standalone apps without a dependency policy get automatic fixes.
// Keep the selectors below limited to the SDK and the affected tool packages.
const npmFixes = {
  "@roku-sdk/dev-tools": { parse5: "8.1.1", uuid: "11.1.1", glob: "14.0.6", minimatch: "11.0.10" },
};
const pnpmFixes =
  'overrides:\n  "babel-plugin-jsx-dom-expressions>parse5": 8.1.1\n  "jest-junit>uuid": 11.1.1\n  "test-exclude>glob": 14.0.6\n  "jest-runtime>glob": 14.0.6\n  "jest-config>glob": 14.0.6\n  "@jest/reporters>glob": 14.0.6\n  "test-exclude>minimatch": 11.0.10\n  "glob@14.0.6>minimatch": 11.0.10\n';

function applyToolFixes(root, manifest, plan) {
  const { manager, notes } = plan;
  const manual =
    "Check the Roku SDK dependency overrides in docs/upgrading.md at the workspace root and audit the installed lockfile.";
  if (manager !== "npm" && manager !== "pnpm") {
    notes.push(manual);
    return;
  }
  const path = resolve(root, "pnpm-workspace.yaml");
  const yaml = existsSync(path) ? readFileSync(path, "utf8") : "";
  if (
    manifest.workspaces ||
    enclosingWorkspace(root) ||
    /^(?:packages|overrides)\s*:/m.test(yaml) ||
    manifest.overrides ||
    manifest.pnpm?.overrides
  ) {
    notes.push(manual);
    return;
  }
  for (let directory = dirname(resolve(root)); ; directory = dirname(directory)) {
    const parent = resolve(directory, "package.json");
    if (existsSync(parent)) {
      notes.push(manual);
      return;
    }
    if (dirname(directory) === directory) break;
  }
  if (manager === "npm") manifest.overrides = npmFixes;
  else if (yaml.trim()) {
    notes.push(manual);
    return;
  } else writeFileSync(path, pnpmFixes);
  notes.push(
    "Added scoped Roku tooling overrides. Review the changes before installing, then audit the lockfile.",
  );
}

/** Applies a plan from {@link planRokuAddition}. */
export function addRokuToProject(root = process.cwd(), options = {}) {
  const plan = planRokuAddition(root, options);
  writeFileSync(resolve(root, "roku.config.json"), JSON.stringify(plan.config, null, 2) + "\n");
  const manifestPath = resolve(root, "package.json");
  const text = readFileSync(manifestPath, "utf8");
  const manifest = JSON.parse(text);
  applyToolFixes(root, manifest, plan);
  const indent = /^[ \t]+/m.exec(text)?.[0] ?? "  ";
  for (const field of ["dependencies", "devDependencies", "scripts"])
    if (Object.keys(plan[field]).length) manifest[field] = { ...manifest[field], ...plan[field] };
  writeFileSync(manifestPath, JSON.stringify(manifest, null, indent) + "\n");
  const gitignore = resolve(root, ".gitignore");
  const existing = existsSync(gitignore) ? readFileSync(gitignore, "utf8") : "";
  const lines = new Set(existing.split(/\r?\n/).map((line) => line.trim()));
  const missing = ignored.filter((line) => !lines.has(line) && !lines.has("/" + line));
  if (missing.length)
    writeFileSync(
      gitignore,
      existing +
        (existing && !existing.endsWith("\n") ? "\n" : "") +
        `\n# react-native-roku build output\n${missing.join("\n")}\n`,
    );
  const workspace = enclosingWorkspace(root);
  const pnpm =
    plan.manager !== "pnpm"
      ? { changes: [], notes: [] }
      : workspace
        ? {
            changes: [],
            notes: [
              `This app is inside the pnpm workspace at ${workspace}. Set nodeLinker: hoisted there and allow install scripts for ${Object.keys(pnpmBuilds).join(", ")} (allowBuilds) in its pnpm-workspace.yaml.`,
            ],
          }
        : preparePnpmWorkspace(root);
  return { ...plan, notes: [...plan.notes, ...pnpm.notes], pnpm: pnpm.changes, ignored: missing };
}

/** The commands that follow, in the project's own package manager. */
export function nextSteps(manager) {
  const run = (script) =>
    manager === "npm"
      ? `npm run ${script}`
      : manager === "bun"
        ? `bun run ${script}`
        : `${manager} ${script}`;
  return [
    `${manager} install`,
    `${run("roku:doctor")}   # check the toolchain and roku.config.json`,
    `${run("roku:dev")}      # browser preview with reload on change`,
    `${run("roku:run")}      # build, sideload and launch (set ROKU_HOST and ROKU_DEV_PASSWORD)`,
  ];
}
