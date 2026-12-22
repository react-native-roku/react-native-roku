import { svgComponentsPlugin } from "./svgComponents.mjs";
import { packagedFontMetrics } from "./packagedFontMetrics.mjs";
import { createRokuDevWorkspace } from "./devWorkspace.mjs";
import { lowerBlockScoping } from "./blockScoping.mjs";
export { lowerBlockScoping };
import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  copyFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { resolve, dirname, isAbsolute, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { build } from "esbuild";
import { buildRokuReactModules, buildRokuMetroModules } from "./frontend.mjs";
import {
  appReactSelection,
  doctorEnvironment,
  rokuBuildProfile,
  installedPackage,
  toolchain,
} from "./environment.mjs";
import { rokuPlugin } from "./esbuild.mjs";
import { validateDotenvImports } from "./envConfig.mjs";
import { expoAppConfig, expoConfigFiles } from "./appManifest.mjs";
import {
  explainNativeBuildFailure,
  findNativeLibraries,
  nativeLibraryWarning,
} from "./nativeLibraries.mjs";
import { appReactCompiler } from "./reactCompiler.mjs";
import { packageRoot, prepareNativeComponents } from "./index.mjs";
import { normalizeRokuBuildIdentity } from "./identity.mjs";
import { RokuUserError } from "./errors.mjs";
import { channelArtwork, stageChannelArtwork } from "./channelArtwork.mjs";
import { scriptScopePlugin } from "./scriptScope.mjs";
import { sharedRuntimeModules } from "./sharedRuntimeModules.mjs";
import { lightTextDefaultsPlugin } from "./textColorDefaults.mjs";
import { createSdkTransformCache } from "./sdkTransformCache.mjs";
import { openBuildCache } from "./buildCache.mjs";
import { iconFontAssets, iconPackageOf, iconSetNamesImported } from "./iconFonts.mjs";
import { readAppModules } from "./appModules.mjs";
import {
  keptAdaptersMessage,
  libraryFilesMessages,
  libraryNativeModules,
  nativeComponentRegistrations,
  nativeModuleRegistrations,
  nativeModulesMessage,
  nativeSetupRegistrations,
  readKeptAdapters,
} from "./libraryNativeModules.mjs";
import { readPlatformFileOrder } from "./resolution.mjs";
import { readPlatformFallback } from "./platformFallback.mjs";
import { projectPlugins } from "./projectPlugins.mjs";

import { isRokuDeviceHost } from "./device.mjs";
import { absentApplicationGlobals } from "./applicationGlobals.mjs";
import { previewGlobalsPlugin } from "./previewGlobals.mjs";
import { prepareRokuFontAssets } from "./fontVariants.mjs";
import { isStandaloneOpenType, readFontTables } from "./openType.mjs";
import { fontVariantFamily } from "../src/layout/fontVariants.mjs";
import {
  bundledFontFamily,
  fontFaceFamily,
  prepareFontFamilies,
} from "../src/layout/fontFaces.mjs";
import { createRokuImageAssets } from "./assets.cjs";

import { buildSurfaceAssets } from "./surfaces.mjs";
import sdkToolchain from "./toolchain.cjs";
import { createHash } from "node:crypto";
import { runtimeInputs } from "./index.mjs";
import { createRokuMetroRefreshSession, writeRokuRefreshBootstrap } from "./metroRefresh.mjs";
export { prepareRokuFontAssets } from "./fontVariants.mjs";
import {
  environmentPerformanceOptions,
  performanceOptions,
  performanceDefines,
  plannedEngineWarning,
  resolveEngine,
} from "./performanceOptions.mjs";
const optionalStrictFallbacks = new Set([
  "C03_VIEW_ID",
  "C03_GAP",
  "C04_RASTER_SIZE",
  "C05_LIST_VIEWABILITY_PAIRS",
  "C03_NATIVE_COMPONENT",
  "C21_MMKV_ENCRYPTION",
]);

function runtimeBuildOptions(config) {
  const codes = config.strictFallbackCodes === undefined ? [] : config.strictFallbackCodes;
  if (!Array.isArray(codes) || codes.some((code) => !optionalStrictFallbacks.has(code)))
    throw new RokuUserError(
      `"strictFallbackCodes" must be an array drawn from ${[...optionalStrictFallbacks].join(", ")}.`,
    );
  if (
    config.text !== undefined &&
    (!config.text ||
      typeof config.text !== "object" ||
      Array.isArray(config.text) ||
      !["exact", "native"].includes(config.text.fidelity))
  )
    throw new RokuUserError('"text.fidelity" in roku.config.json must be "exact" or "native".');
  const exactFaces = config.text?.exactFaces;
  if (
    exactFaces !== undefined &&
    (!Array.isArray(exactFaces) ||
      !exactFaces.every((face) => typeof face === "string" && face.trim().length > 0))
  )
    throw new RokuUserError(
      '"text.exactFaces" in roku.config.json must be an array of packaged face names.',
    );
  return {
    ...(config.text && {
      text: {
        fidelity: config.text.fidelity,
        ...(exactFaces?.length && { exactFaces: [...new Set(exactFaces)] }),
      },
    }),
    ...performanceOptions(config),
    ...(config.appearanceDefault && { appearanceDefault: config.appearanceDefault }),
    ...(codes.length ? { strictFallbackCodes: [...new Set(codes)].sort() } : {}),
  };
}

function runtimeDefines(config) {
  const { strictFallbackCodes, text, appearanceDefault } = runtimeBuildOptions(config);
  return {
    ...performanceDefines(config),
    __RNR_APPEARANCE_DEFAULT__: JSON.stringify(appearanceDefault ?? null),
    __RNR_NATIVE_TEXT__: JSON.stringify(config.text?.fidelity === "native"),
    __RNR_EXACT_TEXT_FACES__: JSON.stringify(text?.exactFaces ?? false),
    __RNR_STRICT_FALLBACK_CODES__: JSON.stringify(strictFallbackCodes ?? false),
  };
}

function defaultTextColor(config) {
  return config.colorDefaults === "light" ? "black" : "white";
}

const json = (path) => JSON.parse(readFileSync(path, "utf8"));
/** A short, quoted rendering of a configured value for error messages. */
const show = (value) => {
  const text = JSON.stringify(value) ?? String(value);
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
};
/** Every top-level key `roku.config.json` understands. `$schema` is allowed for editors. */
export const rokuConfigKeys = Object.freeze([
  "name",
  "displayName",
  "entry",
  "buildPlugins",
  "trustedLibraries",
  "sharedPackages",
  "entryMode",
  "bundler",
  "inlineRequires",
  "dotenvImports",
  "reactCompiler",
  "rendererReact",
  "launchCompleteBeacon",
  "focusEngine",
  "labFocus",
  "engine",
  "experiments",
  "perfTrace",
  "strictFallbackCodes",
  "instantResume",
  "inputLaunch",
  "storageNamespace",
  "mountOptions",
  "colorDefaults",
  "background",
  "icon",
  "splash",
  "fonts",
  "text",
  "viewport",
  "nativeUiResolution",
  "maxImageDimension",
  "version",
  "dev",
  "device",
  "modules",
  "platformFallback",
  "platformFileOrder",
  "keepAdapters",
  "legacyAdapters",
  "routes",
]);
/** Keys `roku.config.json` understands inside `device`. */
const rokuDeviceKeys = Object.freeze(["host"]);
function editDistance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++)
      row[j] = Math.min(
        previous[j] + 1,
        row[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    previous = row;
  }
  return previous[b.length];
}
/** The known key a mistyped key most likely meant, or undefined when nothing is close. */
function closestConfigKey(key) {
  const lower = key.toLowerCase();
  let best;
  for (const known of rokuConfigKeys) {
    const distance = editDistance(lower, known.toLowerCase());
    if (
      distance <= Math.max(1, Math.floor(known.length / 3)) &&
      (!best || distance < best.distance)
    )
      best = { known, distance };
  }
  return best?.known;
}
/**
 * Warnings about `roku.config.json` that do not stop a build, such as a mistyped
 * key that would otherwise be ignored. Returns an empty list for a missing or
 * unreadable file; readRokuConfig reports those as errors.
 */
export function rokuConfigWarnings(root = process.cwd()) {
  const path = resolve(root, "roku.config.json");
  let value;
  try {
    value = json(path);
  } catch {
    return [];
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const nested =
    value.device && typeof value.device === "object" && !Array.isArray(value.device)
      ? Object.keys(value.device)
          .filter((key) => !rokuDeviceKeys.includes(key))
          .map(
            (key) =>
              `${path}: unknown key "device.${key}" is ignored. Known keys: ${rokuDeviceKeys.join(", ")}.`,
          )
      : [];
  const top = Object.keys(value)
    .filter((key) => key !== "$schema" && !rokuConfigKeys.includes(key))
    .map((key) => {
      const suggestion = closestConfigKey(key);
      return `${path}: unknown key "${key}" is ignored${
        suggestion
          ? `; did you mean "${suggestion}"?`
          : `. Known keys: ${rokuConfigKeys.join(", ")}.`
      }`;
    });
  return [...top, ...nested];
}
const write = (path, text) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
const developmentConfigFiles = [
  "roku.config.json",
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "tsconfig.json",
  "tsconfig.react.json",
  ...expoConfigFiles,
  "transformer.js",
  "transformer.cjs",
  ...["metro", "babel"].flatMap((name) =>
    ["js", "cjs", "mjs"].map((extension) => `${name}.config.${extension}`),
  ),
];
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
/** Channel version used when neither roku.config.json nor package.json has one. */
const defaultChannelVersion = "0.1.0";
const channelVersionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
/**
 * Resolve the channel version as "MAJOR.MINOR.BUILD". roku.config.json `version`
 * wins; otherwise the numeric part of the app's package.json version is used, so
 * "1.4.0-beta.2" becomes "1.4.0". Roku manifests have no prerelease field.
 */
function resolveChannelVersion(root, configured, file = "roku.config.json") {
  if (configured !== undefined) {
    if (
      typeof configured !== "string" ||
      !channelVersionPattern.test(configured) ||
      !configured.split(".").every((part) => Number.isSafeInteger(Number(part)))
    )
      throw new RokuUserError(
        `${file}: "version" must be "MAJOR.MINOR.BUILD" with whole numbers, for example "1.2.3"; got ${show(configured)}.`,
      );
    return configured;
  }
  const packagePath = resolve(root, "package.json");
  const packageVersion = existsSync(packagePath) ? json(packagePath).version : undefined;
  const numeric =
    typeof packageVersion === "string" && /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(packageVersion);
  if (!numeric || !numeric.slice(1).every((part) => Number.isSafeInteger(Number(part))))
    return defaultChannelVersion;
  return numeric.slice(1).map(Number).join(".");
}
/** Roku manifest entries shared by the CLI build and custom SDK pipelines. */
function rokuManifestEntries(config) {
  const [major, minor, build] = config.version.split(".").map(Number);
  return {
    title: config.displayName,
    major_version: major,
    minor_version: minor,
    build_version: build,
    ui_resolutions: config.nativeUiResolution === false ? "fhd" : "hd,fhd",
    rsg_version: "2.0",
    run_as_process: 1,
    ...((config.inputLaunch ?? Boolean(config.routes)) ? { supports_input_launch: 1 } : {}),
    // Off unless asked for: Home during the first seconds of a launch suspends a channel
    // that has not finished loading, and Roku OS 16 then never finishes resuming it.
    ...(config.instantResume ? { sdk_instant_resume: 1 } : {}),
    splash_color: `0x${config.background.slice(1)}FF`,
    splash_min_time: 0,
    ...Object.fromEntries(config.channelArtwork.map(({ key, file }) => [key, `pkg:/${file}`])),
  };
}
/** The SDK app configuration both build paths start from. */
function rokuSdkAppConfiguration(config) {
  return {
    outDir: "dist/sdk",
    app: {
      entryPoint: "src/generated/entry.ts",
      images: { convertToWebp: false, generateHd: false },
      manifestEntries: rokuManifestEntries(config),
    },
  };
}
function readProjectData(root = process.cwd()) {
  const path = resolve(root, "roku.config.json");
  if (!existsSync(path))
    throw new RokuUserError(
      `Missing ${path}. Run react-native-roku init to create an app, or add the file.`,
    );
  let value;
  try {
    value = json(path);
  } catch (error) {
    throw new RokuUserError(`${path} is not valid JSON: ${error.message}`);
  }
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new RokuUserError(`${path} must contain a JSON object.`);
  if (value.device !== undefined) {
    if (!value.device || typeof value.device !== "object" || Array.isArray(value.device))
      throw new RokuUserError(
        `${path}: "device" must be an object such as {"host": "192.168.1.125"}; got ${show(value.device)}.`,
      );
    if (value.device.host !== undefined && !isRokuDeviceHost(value.device.host))
      throw new RokuUserError(
        `${path}: "device.host" must be a Roku's IPv4 address or hostname without a URL, credentials, path or port, for example "192.168.1.125"; got ${show(value.device.host)}.`,
      );
  }
  return { path, value };
}

export function readInstallerConfig(root) {
  const { value, path } = readProjectData(root);
  const displayName = value.displayName ?? value.name;
  if (typeof displayName !== "string" || !displayName.trim() || /[\r\n]/.test(displayName))
    throw new RokuUserError(path + ": expected a single-line channel title");
  return { displayName, device: value.device };
}

export function readRokuConfig(root = process.cwd()) {
  const { path, value } = readProjectData(root);
  validateDotenvImports(value.dotenvImports);
  const environment = environmentPerformanceOptions();
  const configuredEngine = resolveEngine(value.engine);
  const options = runtimeBuildOptions({
    ...environment,
    ...value,
    engine: process.env.RNR_ENGINE === undefined ? configuredEngine : environment.engine,
    ...(process.env.RNR_PERF_TRACE === "1" ? { perfTrace: true } : {}),
  });
  const name = value.name;
  if (name === undefined)
    throw new RokuUserError(
      `${path}: "name" is required. Use an identifier of letters, digits or underscores that starts with a letter, for example "name": "HelloRoku".`,
    );
  if (typeof name !== "string" || !/^[A-Za-z][A-Za-z0-9_]*$/.test(name))
    throw new RokuUserError(
      `${path}: "name" is ${show(name)}, which is not valid. Use an identifier of letters, digits or underscores that starts with a letter, for example "HelloRoku".`,
    );
  if (
    value.entryMode != null &&
    value.entryMode !== "" &&
    !["component", "registry", "mount"].includes(value.entryMode)
  )
    throw new RokuUserError(
      `${path}: "entryMode" is ${show(value.entryMode)}; choose "component", "registry" or "mount".`,
    );
  if (value.bundler !== undefined && !["esbuild", "metro"].includes(value.bundler))
    throw new RokuUserError(
      `${path}: unknown frontend bundler "bundler": ${show(value.bundler)}; choose "esbuild" or "metro".`,
    );
  if (value.inlineRequires !== undefined && typeof value.inlineRequires !== "boolean")
    throw new RokuUserError(`${path}: "inlineRequires" must be a boolean (true or false).`);
  if (value.rendererReact !== undefined && typeof value.rendererReact !== "boolean")
    throw new RokuUserError(`${path}: "rendererReact" must be a boolean (true or false).`);
  if (value.reactCompiler !== undefined && typeof value.reactCompiler !== "boolean")
    throw new RokuUserError(
      `${path}: "reactCompiler" must be a boolean (true or false); got ${show(value.reactCompiler)}.`,
    );
  if (value.instantResume !== undefined && typeof value.instantResume !== "boolean")
    throw new RokuUserError(
      `${path}: "instantResume" must be a boolean (true or false); got ${show(value.instantResume)}.`,
    );
  if (value.inputLaunch !== undefined && typeof value.inputLaunch !== "boolean")
    throw new RokuUserError(`${path}: "inputLaunch" must be a boolean (true or false).`);
  if (value.launchCompleteBeacon !== undefined && typeof value.launchCompleteBeacon !== "boolean")
    throw new RokuUserError(
      `${path}: "launchCompleteBeacon" must be a boolean (true or false); got ${show(value.launchCompleteBeacon)}.`,
    );
  if (
    value.labFocus !== undefined &&
    !["native", "selected-button", "spatial-navigation"].includes(value.labFocus)
  )
    throw Error(`${path}: "labFocus" must be "native", "selected-button" or "spatial-navigation".`);
  if (
    value.maxImageDimension !== undefined &&
    (!Number.isSafeInteger(value.maxImageDimension) || value.maxImageDimension < 1)
  )
    throw Error(`${path}: maxImageDimension must be a positive integer.`);
  if (value.nativeUiResolution !== undefined && typeof value.nativeUiResolution !== "boolean")
    throw new RokuUserError(
      `${path}: "nativeUiResolution" must be a boolean (true or false); got ${show(value.nativeUiResolution)}.`,
    );
  if (value.focusEngine !== undefined && typeof value.focusEngine !== "boolean")
    throw new RokuUserError(
      `${path}: "focusEngine" must be a boolean (true or false); got ${show(value.focusEngine)}.`,
    );
  if (value.reactCompiler && value.bundler === "metro")
    throw new RokuUserError(
      `${path}: "reactCompiler": true applies to the esbuild bundler only. With "bundler": "metro", add babel-plugin-react-compiler to the Metro Babel config instead (see the React Compiler section of the getting-started guide).`,
    );
  for (const field of ["displayName", "storageNamespace"])
    if (
      value[field] !== undefined &&
      (typeof value[field] !== "string" || !value[field].trim() || /[\r\n]/.test(value[field]))
    )
      throw new RokuUserError(
        `${path}: "${field}" must be a nonempty single-line string; got ${show(value[field])}.`,
      );
  readAppModules(root, value.modules, path);
  readPlatformFallback(value.platformFallback, path);
  readPlatformFileOrder(value.platformFileOrder, path);
  readKeptAdapters(value.keepAdapters, path);
  if (value.legacyAdapters !== undefined && typeof value.legacyAdapters !== "boolean")
    throw new RokuUserError(`${path}: "legacyAdapters" must be true or false.`);
  if (value.routes !== undefined && (typeof value.routes !== "string" || !value.routes.trim()))
    throw new RokuUserError(
      `${path}: "routes" must be the folder of your routes, for example "src/app"; got ${show(value.routes)}.`,
    );
  const { provider } = projectPlugins(root, value);
  if (
    !provider &&
    (value.entry === "expo-router/entry" ||
      (!value.entry &&
        !existsSync(resolve(root, "src/App.tsx")) &&
        (existsSync(resolve(root, "app")) || existsSync(resolve(root, "src/app")))))
  )
    throw new RokuUserError(
      'For file-based routing, install an Expo Router version with Roku support and add "buildPlugins": ["expo-router"] to roku.config.json, or set "entry" to a component file.',
    );
  const routesDirectory = provider?.findRoutesDirectory?.(root, value.routes);
  const routed =
    provider &&
    (value.entry === provider.entry ||
      value.routes !== undefined ||
      (!existsSync(resolve(root, "src/App.tsx")) && routesDirectory));
  if (value.routes && !provider)
    throw new RokuUserError("Configure a buildPlugins entry provider for routes.");
  if (routed && !routesDirectory)
    throw new RokuUserError(
      `${path}: the ${provider.entryLabel ?? provider.entry} entry needs a routes folder, but ${value.routes === undefined ? `neither ${resolve(root, "app")} nor ${resolve(root, "src/app")} exists` : `${resolve(root, value.routes)} is missing`}. Create the folder or set "routes" to it.`,
    );
  const entry = routed ? provider.entry : (value.entry ?? "src/App.tsx");
  if (!routed && (typeof entry !== "string" || !existsSync(resolve(root, entry))))
    throw new RokuUserError(
      `${path}: "entry" points to ${show(entry)}, but ${
        typeof entry === "string" ? resolve(root, entry) : "that value"
      } is missing. Set "entry" to your app's root component file.`,
    );
  const fonts = value.fonts ?? {
    defaultFamily: "Inter",
    assets: {
      Inter: "@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf",
    },
  };
  if (
    typeof fonts.defaultFamily !== "string" ||
    !fonts.defaultFamily.trim() ||
    !fonts.assets ||
    typeof fonts.assets !== "object" ||
    Array.isArray(fonts.assets) ||
    !Object.keys(fonts.assets).length ||
    !Object.values(fonts.assets).every((value) => typeof value === "string" && value.length > 0)
  )
    throw new RokuUserError(
      `${path}: "fonts" needs a "defaultFamily" and an "assets" map from face names to font file paths.`,
    );
  fontFaceFamily(
    fonts.defaultFamily,
    {},
    fonts.assets,
    prepareFontFamilies(fonts.assets, fonts.families),
  );
  fontVariantFamily(fonts.defaultFamily, fonts.variants);
  const viewport = value.viewport ?? { width: 1920, height: 1080 };
  if (
    ![viewport.width, viewport.height].every(
      (number) => typeof number === "number" && Number.isFinite(number) && number > 0,
    )
  )
    throw new RokuUserError(
      `${path}: "viewport" width and height must be finite positive numbers; got ${show(value.viewport)}.`,
    );
  const colorDefaults = value.colorDefaults === undefined ? "dark" : value.colorDefaults;
  if (colorDefaults !== "light" && colorDefaults !== "dark")
    throw new RokuUserError(
      `${path}: "colorDefaults" must be "light" or "dark"; got ${show(colorDefaults)}.`,
    );
  const background = value.background ?? (colorDefaults === "light" ? "#ffffff" : "#101014");
  if (!/^#[a-fA-F0-9]{6}$/.test(background))
    throw new RokuUserError(
      `${path}: "background" must be a six-digit hex color such as "#101014"; got ${show(background)}.`,
    );
  return {
    ...value,
    ...options,
    name,
    entry,
    routes: routed ? routesDirectory : undefined,
    fonts,
    viewport,
    colorDefaults,
    // Legacy projects have a renderer palette before opting in to app appearance.
    appearanceDefault: value.colorDefaults,
    background,
    channelArtwork: channelArtwork(value, path),
    version: resolveChannelVersion(root, value.version, path),
    displayName: value.displayName ?? name,
    entryMode: value.entryMode || "component",
    bundler: value.bundler ?? "esbuild",
    inlineRequires: value.inlineRequires ?? false,
    // On for esbuild builds. A Metro app enables the compiler in its Babel config.
    reactCompiler: value.reactCompiler ?? (value.bundler ?? "esbuild") === "esbuild",
  };
}
function readExternalProjectFont(path) {
  let file;
  try {
    file = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const info = fstatSync(file);
    if (!info.isFile() || info.size < 12 || info.size > 32 * 1024 * 1024) return null;
    const signature = Buffer.alloc(4);
    if (
      readSync(file, signature, 0, signature.length, 0) !== signature.length ||
      !isStandaloneOpenType(signature)
    )
      return null;
    const bytes = Buffer.alloc(info.size);
    if (readSync(file, bytes, 0, bytes.length, 0) !== bytes.length) return null;
    const tables = readFontTables(bytes);
    return tables.has("head") && tables.has("maxp") && tables.has("cmap") ? bytes : null;
  } catch {
    return null;
  } finally {
    if (file !== undefined) closeSync(file);
  }
}

export function resolveProjectFont(root, specifier, externalFonts) {
  const refuse = () =>
    new RokuUserError(
      `Font ${JSON.stringify(specifier)} must resolve inside the application or its named font package.`,
    );
  const inside = (directory, path) => {
    if (!directory) return false;
    const child = relative(realpathSync(directory), path);
    return child !== ".." && !child.startsWith(".." + sep) && !isAbsolute(child);
  };
  if (specifier.startsWith(".") || isAbsolute(specifier)) {
    const path = resolve(root, specifier);
    const exists = existsSync(path);
    const canonical = exists
      ? realpathSync(path)
      : resolve(realpathSync(root), relative(root, path));
    if (!inside(root, canonical)) {
      const bytes = readExternalProjectFont(canonical);
      if (!bytes)
        throw new RokuUserError(
          `Font ${JSON.stringify(specifier)} outside the application must be a valid standalone TrueType or OpenType font.`,
        );
      externalFonts?.set(canonical, bytes);
    }
    return exists ? canonical : path;
  }
  const parts = specifier.split("/");
  if (parts.some((part) => part === "." || part === "..") || specifier.includes("\\"))
    throw refuse();
  const packageName = parts.slice(0, specifier.startsWith("@") ? 2 : 1).join("/");
  try {
    const path = realpathSync(sdkToolchain.resolveToolchainFile(root, specifier));
    if (
      ![root, packageRoot].some((base) =>
        inside(sdkToolchain.toolchainDirectory(base, packageName), path),
      )
    )
      throw refuse();
    return path;
  } catch (error) {
    if (error?.code !== "MODULE_NOT_FOUND") throw error;
    throw new RokuUserError(
      `The font asset "${specifier}" in roku.config.json fonts.assets cannot be found. ` +
        "Run pnpm install if dependencies are not installed, otherwise check the package name and path.",
    );
  }
}
/** Generate only SDK mechanics. Existing applications can supply their own mount export. */
export function generateSdkEntry({
  directory,
  name = "RokuApplication",
  displayName = name,
  mountModule = "./application.mjs",
  mountExport = "mountApplication",
  mountOptions = {},
  fontsModule = "./fontAssets",
  defaultFamily = "Inter",
  fontFamilies = {},
  componentsModule = "./nativeComponents",
  viewport = { width: 1920, height: 1080 },
  background = "#101014",
  storageNamespace = name,
  svgAtlasModule,
  cornerMasksModule,
  staticAssetsModule,
  buildIdentity,
  launchCompleteBeacon = true,
  focusEngine = false,
  nativeUiResolution = true,
}) {
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name))
    throw Error("The native application identifier must contain letters, digits or underscores");
  const anchor = `${name}Anchor`,
    scene = `${name}Scene`;
  const identity =
    buildIdentity && normalizeRokuBuildIdentity({ ...buildIdentity, application: name });
  if (identity)
    write(resolve(directory, "build-identity.json"), JSON.stringify(identity, null, 2) + "\n");
  const assetImport = staticAssetsModule
    ? `import {staticAssets} from ${JSON.stringify(staticAssetsModule)};\n`
    : "";
  const assetValidation = staticAssetsModule
    ? 'if(staticAssets.some(asset=>!asset.uri.startsWith("pkg:/images/")&&!asset.uri.startsWith("pkg:/sounds/")))throw Error("Invalid packaged asset URI");'
    : "";
  write(
    resolve(directory, "RokuAnchor.ts"),
    `import {defineAnchorNode} from "@roku-sdk/rsg-ts";\nimport {createRokuHost} from "react-native-roku/sdk-host";\nimport * as components from ${JSON.stringify(componentsModule)};\nimport {fontAssets} from ${JSON.stringify(fontsModule)};\nimport {${mountExport} as mount} from ${JSON.stringify(mountModule)};\n${svgAtlasModule ? `import {svgAtlas} from ${JSON.stringify(svgAtlasModule)};` : ""}\n${cornerMasksModule ? `import {cornerMasks} from ${JSON.stringify(cornerMasksModule)};` : ""}\n${assetImport}export default defineAnchorNode({componentName:${JSON.stringify(anchor)},extends:"Group",inputFields:{},outputFields:{}},()=>{${assetValidation}${identity ? `console.log("RNR_BUILD",${JSON.stringify(JSON.stringify(identity))});` : ""}return createRokuHost({onReady:info=>console.log("RNR_HOST_READY",JSON.stringify({application:${JSON.stringify(name)},...info})),onMemorySnapshot:info=>console.log("RNR_HOST_MEMORY",JSON.stringify(info,(_key,value)=>typeof value==="bigint"?value.toString():value)),onError:(error,phase)=>console.error("ROKU_HOST_ERROR",phase,error.message,String(error.stack??"").split(String.fromCharCode(10)).slice(1,6).map(line=>line.trim()).join(" | ")),components,fonts:{defaultFamily:${JSON.stringify(defaultFamily)},assets:fontAssets,families:${JSON.stringify(fontFamilies)}},viewport:${JSON.stringify(viewport)},${nativeUiResolution ? "nativeUiResolution:true," : ""}storageNamespace:${JSON.stringify(storageNamespace)},${launchCompleteBeacon ? "" : "launchCompleteBeacon:false,"}${focusEngine ? "focusEngine:true," : ""}${svgAtlasModule ? "svgAtlas," : ""}${cornerMasksModule ? "cornerMasks," : ""}mount:context=>mount({...context,...${JSON.stringify(mountOptions)},onError:(error:Error,kind:string)=>console.error("ROKU_RENDER_ERROR",kind,error.message,String(error.stack??"").split(String.fromCharCode(10)).slice(1,6).map(line=>line.trim()).join(" | "))})});});\n`,
  );
  write(
    resolve(directory, "entry.ts"),
    `import "./native/${scene}.xml";\nimport {main,registerAnchorNode} from "@roku-sdk/rsg-ts";\nimport Anchor from "./RokuAnchor";\nmain(()=>registerAnchorNode(Anchor));\n`,
  );
  write(
    resolve(directory, `native/${scene}.xml`),
    `<?xml version="1.0" encoding="utf-8"?><component name="${scene}" extends="Scene" backExitsScene="true"><interface><field id="exitRequested" type="boolean" value="false" /><field id="exiting" type="boolean" value="false" alwaysNotify="true" /><field id="exitAcknowledged" type="boolean" value="false" alwaysNotify="true" /></interface><children><${anchor} id="reactRoot" /></children><script type="text/brightscript" uri="${scene}.brs" /></component>`,
  );
  write(
    resolve(directory, `native/${scene}.brs`),
    `sub init()\n m.top.backgroundColor = "0x${background.slice(1)}FF"\n root = m.top.findNode("reactRoot")\n if root = invalid\n  print "react-native-roku: generated Scene could not find reactRoot"\n else\n  root.setFocus(true)\n end if\n m.top.observeField("exiting", "onExiting")\nend sub\n\n' Main sets "exiting" once the channel is closing. Native components watch the same\n' field and stop their tasks. The reply tells Main that the Scene has seen it.\nsub onExiting()\n if m.top.exiting then m.top.exitAcknowledged = true\nend sub\n`,
  );
  return {
    anchor,
    scene,
    entry: resolve(directory, "entry.ts"),
    mainSource: rokuMainSource(scene),
  };
}
/** The icon fonts the bundle used, minus any family roku.config.json already names. */
function iconFontsToPackage(metafile, usedSources, root, config) {
  if (!metafile) return {};
  const files = [...usedSources].map((path) => resolve(root, path));
  // Metro includes every module a package requires, so it packages only the sets the
  // app's own files import. esbuild drops the sets nothing uses.
  let only;
  if (config.bundler === "metro") {
    only = new Set();
    for (const file of files) {
      if (file.split(/[\\/]/).includes("node_modules") || !/\.[cm]?[jt]sx?$/.test(file)) continue;
      try {
        for (const name of iconSetNamesImported(readFileSync(file, "utf8"))) only.add(name);
      } catch {}
    }
  }
  const named = new Set([
    ...Object.keys(config.fonts.assets),
    ...Object.keys(config.fonts.families ?? {}),
  ]);
  return Object.fromEntries(
    Object.entries(iconFontAssets(files, { only })).filter(([family]) => !named.has(family)),
  );
}
function refuseProductionTestStore(...directories) {
  if (directories.some((directory) => existsSync(resolve(directory, "csfake"))))
    throw new RokuUserError(
      "A production Roku package cannot include csfake/ test-store resources.",
    );
}

/** Use the same plan in both resolvers and run these lines before loading a custom app. */
export function prepareLibraryBindings(root, additionalDependencies = []) {
  const library = libraryNativeModules(root, additionalDependencies);
  return {
    library,
    code: libraryRegistrationLines(root, library).join("\n"),
    warnings: library.warnings,
  };
}

function libraryRegistrationLines(root, library) {
  return [
    ...nativeModuleRegistrations(library.modules),
    ...nativeComponentRegistrations(library.components),
    ...nativeSetupRegistrations(
      library.setups,
      library.wantsAppManifest ? (expoAppConfig(root) ?? null) : undefined,
    ),
  ];
}

export async function prepareRokuProject(
  root = process.cwd(),
  { outputDirectory, frontend = true, profile = "production", refresh, preview = false } = {},
  sdkLink = false,
) {
  const compilation = rokuBuildProfile(profile);
  outputDirectory ??= resolve(root, ".roku", compilation.development ? "development" : ".");
  const config = readRokuConfig(root),
    generated = resolve(outputDirectory, "src/generated");
  const buildOptions = runtimeBuildOptions(config);
  const sdkOptions =
    config.colorDefaults === "light" ? { ...buildOptions, colorDefaults: "light" } : buildOptions;
  const { engine, ...buildProfile } = buildOptions;
  if (!compilation.development)
    refuseProductionTestStore(root, resolve(root, "pkg"), resolve(outputDirectory, "pkg"));
  if (config.entryMode === "mount")
    throw Error(
      "A custom mount entry uses generateSdkEntry and createRokuSdkConfiguration in its existing build pipeline",
    );
  mkdirSync(generated, { recursive: true });
  // The SDK stage resolves @roku-sdk/* from the generated host: give it react-native-roku's
  // own copies of what the application does not have.
  sdkToolchain.linkToolchain(root, outputDirectory);
  prepareNativeComponents(generated, {
    bitmapLabels: false,
    testChannelStore: compilation.development,
  });
  const externalFonts = new Map();
  const configuredFonts = Object.fromEntries(
    Object.entries(config.fonts.assets).map(([family, specifier]) => [
      family,
      resolveProjectFont(root, specifier, externalFonts),
    ]),
  );
  let preparedFonts = prepareRokuFontAssets({
    assets: configuredFonts,
    readSource: (source) => externalFonts.get(source) ?? readFileSync(source),
    // Give the bundled Inter faces the welcome screen's missing character.
    lightbulbFaces: Object.entries(config.fonts.assets)
      .filter(([, specifier]) => /^@expo-google-fonts\/inter\//.test(specifier))
      .map(([family]) => family),
    variants: config.fonts.variants,
    families: config.fonts.families,
    outputDirectory: resolve(generated, "fonts"),
    emitMetrics: false, // The package mount also includes icon faces discovered during bundling.
  });
  const writeFontAssets = () => {
    const assets = Object.entries(preparedFonts.assets);
    const names = new Map();
    const fontImports = [];
    for (const [, path] of assets) {
      if (names.has(path)) continue;
      const name = `font${fontImports.length}`;
      names.set(path, name);
      fontImports.push(
        `import ${name} from ${JSON.stringify("./" + relative(generated, path).split("\\").join("/"))};`,
      );
    }
    write(
      resolve(generated, "fontAssets.ts"),
      fontImports.join("\n") +
        `\nexport const fontAssets={${assets.map(([family, path]) => `${JSON.stringify(family)}:${names.get(path)}`).join(",")}};\n`,
    );
  };
  writeFontAssets();
  const key = JSON.stringify(config.name);
  const library = libraryNativeModules(root);
  let entryFile = resolve(root, config.entry),
    routerNavigation;
  const { plugins } = projectPlugins(root);
  if (config.routes) {
    const provider = plugins.find((p) => p.entry === config.entry);
    const result = provider.prepareEntry({
      root,
      routes: config.routes,
      entries: library.entries,
      library,
    });
    entryFile = resolve(generated, "generated-app.js");
    write(entryFile, result.source);
    if (result.facade) {
      routerNavigation = resolve(generated, provider.facadeFile ?? "entry-facade.js");
      write(routerNavigation, result.facade);
    }
  }
  const entry = JSON.stringify(entryFile);
  if (refresh && (config.bundler !== "metro" || !compilation.development))
    throw Error("Fast Refresh requires the development Metro frontend");
  const imageDirectory = refresh ? resolve(refresh.session.directory, "images") : generated;
  const imageOptions = {
    generatedDirectory: imageDirectory,
    maxImageDimension: config.maxImageDimension,
  };
  const images = createRokuImageAssets({ root, ...imageOptions, reset: true });
  let imageMetafile;
  let refreshGraph;
  const frontendWarnings = [];
  // In registry mode the entry module calls AppRegistry itself.
  const registerEntry =
    config.entryMode === "registry"
      ? []
      : [`      AppRegistry.registerComponent(${key}, () => entry.default);`];
  // Native modules and views that installed libraries supply, registered before the app's entry loads.
  const contents = [
    'import { AppRegistry } from "react-native-roku/app-registry";',
    'import { mountRegisteredApplication } from "react-native-roku/application";',
    'import type { RokuHostContext } from "react-native-roku/host";',
    ...libraryRegistrationLines(root, library),
    "",
    "export function mountApplication(context: RokuHostContext) {",
    "  return mountRegisteredApplication(context, {",
    `    appKey: ${key},`,
    '    webRuntime: "portable",',
    // The device shows an error screen; the browser preview keeps its own overlay.
    `    errorScreen: ${!preview},`,
    "    load() {",
    `      const entry = require(${entry});`,
    ...registerEntry,
    "    },",
    "  });",
    "}",
    "",
  ].join("\n");
  if (frontend) {
    await buildSurfaceAssets(root, generated);
    const entryPath = refresh
      ? resolve(refresh.session.directory, "application-entry.ts")
      : resolve(generated, "application-entry.ts");
    write(entryPath, contents);
    if (config.bundler === "metro") {
      const result = await buildRokuMetroModules({
        root,
        library,
        entry: entryPath,
        engine,
        perfTrace: config.perfTrace,
        experiments: config.experiments,
        outfile: resolve(generated, "application.mjs"),
        profile,
        workDirectory: refresh
          ? resolve(refresh.session.directory, "metro")
          : resolve(outputDirectory, "metro"),
        imageAssets: imageOptions,
        refresh,
        routerNavigation,
        lightTextDefaults: config.colorDefaults === "light",
      });
      imageMetafile = result.metafile;
      refreshGraph = result.refreshGraph;
      if (!result.inlineRequires) frontendWarnings.push(inlineRequiresWarning);
      write(resolve(generated, "frontend.metro.json"), JSON.stringify(result, null, 2));
    } else {
      const esbuildOptions = {
        absWorkingDir: root,
        entryPoints: [entryPath],
        outfile: resolve(generated, "application.mjs"),
        bundle: true,
        format: "esm",
        platform: "neutral",
        target: "es2021",
        jsx: "automatic",
        minifySyntax: engine === "planned" && profile === "production",
        minifyWhitespace: engine === "planned" && profile === "production",
        // A monorepo's workspace packages (packages/ui) import what only the app
        // installs; Metro finds those through nodeModulesPaths, so look in the app's
        // node_modules after the importing file's own folders, as NODE_PATH does.
        nodePaths: [resolve(root, "node_modules")],
        tsconfig: existsSync(resolve(root, "tsconfig.react.json"))
          ? resolve(root, "tsconfig.react.json")
          : undefined,
        define: { ...compilation.defines, ...runtimeDefines(config) },
        plugins: [
          ...(sdkLink ? [sharedRuntimeModules()] : []),
          ...(config.colorDefaults === "light" ? [lightTextDefaultsPlugin] : []),
          svgComponentsPlugin(root, compilation.development),
          images.esbuildPlugin(),
          ...plugins.map((plugin) => plugin.esbuildPlugin?.(root)).filter(Boolean),
          ...(config.reactCompiler
            ? [appReactCompiler(root, generated, profile === "production")]
            : []),
          rokuPlugin({
            root,
            library,
            generatedDirectory: generated,
            routerNavigation,
            expandAppContexts: !config.reactCompiler,
          }),
        ],
        metafile: true,
        sourcemap: true,
      };
      const result = await buildRokuReactModules(esbuildOptions, {
        inlineRequires: config.inlineRequires,
      }).catch((error) => {
        throw explainNativeBuildFailure(error, root) ?? error;
      });
      imageMetafile = result.metafile;
      write(resolve(generated, "frontend.metafile.json"), JSON.stringify(result.metafile, null, 2));
    }
  }
  const usedImageSources = new Set(
    Object.values(imageMetafile?.outputs ?? {}).flatMap((output) =>
      Object.entries(output.inputs)
        .filter(([, input]) => input.bytesInOutput > 0)
        .map(([path]) => path),
    ),
  );
  // Icon fonts (@expo/vector-icons, react-native-vector-icons) the bundle reached are
  // packaged beside the fonts roku.config.json names, which win by name.
  const iconFonts = iconFontsToPackage(imageMetafile, usedImageSources, root, config);
  const automaticFonts = { ...iconFonts };
  const byFile = new Map(
    Object.entries({ ...configuredFonts, ...iconFonts }).map(([family, path]) => [
      realpathSync(path),
      family,
    ]),
  );
  const aliases = new Map();
  for (const uri of usedImageSources) {
    if (!/\.(?:ttf|otf)$/i.test(uri)) continue;
    const path = resolve(root, uri);
    if (!existsSync(path)) continue;
    const file = realpathSync(path);
    const name = bundledFontFamily(relative(root, path).split(sep).join("/"));
    const previous = byFile.get(file);
    if (previous) {
      aliases.set(name, previous);
      continue;
    }
    // Metro registers all of an icon package's sets. Keep its existing
    // selection of the sets the app imports.
    if (config.bundler === "metro" && iconPackageOf(path)) continue;
    const bytes = readExternalProjectFont(file);
    if (!bytes) {
      frontendWarnings.push(`Font asset ${JSON.stringify(uri)} is not a valid standalone font.`);
      continue;
    }
    externalFonts.set(file, bytes);
    automaticFonts[name] = file;
    byFile.set(file, name);
  }
  if (Object.keys(automaticFonts).length) {
    const extraFonts = prepareRokuFontAssets({
      assets: automaticFonts,
      readSource: (source) => externalFonts.get(source) ?? readFileSync(source),
      variants: [],
      families: {},
      outputDirectory: resolve(generated, "fonts-icons"),
      emitMetrics: false,
      filePrefix: "icon-font",
    });
    preparedFonts = {
      ...preparedFonts,
      assets: { ...preparedFonts.assets, ...extraFonts.assets },
      faces: [...preparedFonts.faces, ...extraFonts.faces],
    };
  }
  if (Object.keys(automaticFonts).length || aliases.size) {
    for (const [name, original] of aliases)
      preparedFonts.assets[name] = preparedFonts.assets[original];
    writeFontAssets();
  }
  const resources = images.writeSdkModule(resolve(generated, "imageAssets.ts"), usedImageSources, {
    includeSounds: true,
  });
  const packageDirectory = resolve(outputDirectory, "pkg");
  await stageChannelArtwork(config.channelArtwork, root, packageDirectory);
  const audio = images.writeAudioAssets(packageDirectory, usedImageSources);
  const videos = images.writeVideoAssets(packageDirectory, usedImageSources);
  write(
    resolve(generated, "application.d.mts"),
    'import type {RokuHostContext,MountedRokuApplication} from "react-native-roku/host";export declare function mountApplication(context:RokuHostContext):MountedRokuApplication;\n',
  );
  const fontMetrics = engine === "direct" ? packagedFontMetrics(preparedFonts.assets) : undefined;
  const native = generateSdkEntry({
    directory: generated,
    name: config.name,
    defaultFamily: config.fonts.defaultFamily,
    fontFamilies: preparedFonts.families,
    viewport: config.viewport,
    background: config.background,
    storageNamespace: config.storageNamespace ?? config.name,
    launchCompleteBeacon: config.launchCompleteBeacon !== false,
    focusEngine: config.focusEngine === true,
    nativeUiResolution: config.nativeUiResolution !== false,
    mountOptions: {
      ...(config.labFocus ? { labFocus: config.labFocus } : {}),
      ...(fontMetrics ? { packagedFontMetrics: fontMetrics } : {}),
    },
    staticAssetsModule: "./imageAssets",
    ...(frontend ? { cornerMasksModule: "./surfaceAssets" } : {}),
  });
  write(resolve(outputDirectory, "pkg/source/Main.brs"), native.mainSource);

  write(
    resolve(outputDirectory, "roku-config.ts"),
    [
      'import type { RokuConfig } from "@roku-sdk/rsg-ts/roku-config";',
      'import { rokuSdkPipeline } from "react-native-roku/build/project";',
      "",
      `export default { ...${JSON.stringify(rokuSdkAppConfiguration(config), null, 2)}, pipeline: rokuSdkPipeline(undefined, ${JSON.stringify(sdkOptions)}, ${JSON.stringify(compilation.name)}) } satisfies RokuConfig;`,
      "",
    ].join("\n"),
  );
  write(
    resolve(outputDirectory, "tsconfig.json"),
    JSON.stringify(
      {
        extends: "@roku-sdk/rsg-ts/tsconfig.json",
        compilerOptions: {
          lib: ["ES2022", "DOM"],
          types: ["node", "react", "@roku-sdk/interfaces/global"],
          rootDir: root,
          composite: false,
          incremental: false,
          noEmit: true,
          strict: true,
          jsx: "react-jsx",
          jsxImportSource: "@roku-sdk/solid",
        },
        include: ["src", "roku-config.ts"],
      },
      null,
      2,
    ),
  );
  write(
    resolve(outputDirectory, "build-profile.json"),
    JSON.stringify(
      {
        schema: "react-native-roku-profile/v1",
        profile: compilation.name,
        ...buildProfile,
      },
      null,
      2,
    ) + "\n",
  );
  const { warning: reactWarning } = appReactSelection(root, config.rendererReact);
  return {
    config,
    directory: outputDirectory,
    generated,
    native,
    profile: compilation.name,
    fonts: preparedFonts,
    fontMetrics,
    imageAssets: Object.fromEntries([...resources].filter(([, record]) => record.type !== "wav")),
    soundAssets: Object.fromEntries([...resources].filter(([, record]) => record.type === "wav")),
    audioAssets: Object.fromEntries(audio),
    videoAssets: Object.fromEntries(videos),
    imageDirectory,
    warnings: [
      ...(engine === "planned" ? [plannedEngineWarning] : []),
      ...(reactWarning ? [reactWarning] : []),
      ...frontendWarnings,
      ...images.assetWarnings(usedImageSources),
      ...findNativeLibraries(imageMetafile, root, library.packages).map(nativeLibraryWarning),
      ...[nativeModulesMessage(library.modules, library.components)].filter(Boolean),
      ...libraryFilesMessages(library.overlays),
      ...[keptAdaptersMessage(library.kept)].filter(Boolean),
      ...library.warnings,
      ...library.access.map((record) => "Roku library access " + JSON.stringify(record)),
      ...plugins.flatMap(
        (plugin) =>
          plugin.buildWarnings?.({
            metafile: imageMetafile,
            root,
            fonts: preparedFonts,
            bundledFontFamily,
          }) ?? [],
      ),
    ],
    ...(refreshGraph ? { refreshGraph } : {}),
  };
}
/** Reported when the app's Metro configuration turns inline requires off. */
export const inlineRequiresWarning =
  "Metro inline requires are off (transform.inlineRequires is false in getTransformOptions; Expo's default). " +
  "On a Roku every module then runs before the first render, and each costs time there: " +
  "a large app started about 5 s sooner with them on. Set transform.inlineRequires to true for the Roku build " +
  "unless a module depends on running early.";

/** Where `buildRokuProject` writes the channel ZIP for a profile. */
export function rokuZipPath(root, profile) {
  return resolve(
    root,
    "dist",
    profile === "development" ? "roku-app-development.zip" : "roku-app.zip",
  );
}
/** Arguments for the Roku SDK build of the generated host. Both profiles use the SDK's
 * debug preset; a production build also minifies, because Roku OS compiles the shipped
 * JavaScript at every launch and its size is startup time. Minified output is safe on the
 * device only after `lowerBlockScoping`, which `buildRokuProject` applies to both. */
export function rokuSdkBuildArguments(profile = "production") {
  rokuBuildProfile(profile);
  return profile === "development"
    ? ["build", "--debug", "--local"]
    : ["build", "--debug", "--minify", "--local"];
}
export async function buildRokuProject(
  root = process.cwd(),
  { profile = "production", sdkOutput = "inherit" } = {},
) {
  const result = await prepareRokuProject(root, { profile }, true);
  write(
    resolve(result.directory, "package.json"),
    JSON.stringify({
      name: "roku-generated-host",
      private: true,
      type: "module",
    }),
  );
  const command = resolve(
    sdkToolchain.toolchainDirectory(root, "@roku-sdk/tooling") ?? root,
    "bin/rk.mjs",
  );
  // With sdkOutput "stderr" the SDK's progress goes to stderr, so a caller printing JSON
  // keeps stdout to that one object.
  const built = spawnSync(process.execPath, [command, ...rokuSdkBuildArguments(profile)], {
    cwd: result.directory,
    stdio: sdkOutput === "stderr" ? ["inherit", 2, 2] : "inherit",
  });
  if (built.status !== 0) throw Error(`Roku SDK build exited ${built.status}`);
  const bundle = resolve(result.directory, "dist/sdk/bundle"),
    zip = rokuZipPath(root, profile);
  if (profile !== "development") refuseProductionTestStore(bundle);
  // Roku's Hermes gives let and const function scope; lower them before packaging.
  const blockScopingCache = openBuildCache(root, "block-scoping");
  const lowered = lowerBlockScoping(resolve(bundle, "source/compiled"), {
    compact: profile !== "development",
    compactFirstUse:
      profile === "production" && result.config.bundler !== "metro" && result.config.inlineRequires,
    cache: blockScopingCache,
  });
  blockScopingCache.prune();
  if (!lowered.length)
    throw Error(`The Roku SDK build left no JavaScript in ${resolve(bundle, "source/compiled")}`);
  copyFileSync(
    resolve(result.directory, "build-profile.json"),
    resolve(bundle, "build-profile.json"),
  );
  if (
    Object.values(result.config.fonts.assets).some((file) =>
      /^\.\/node_modules\/react-native-roku\/build\/fonts\/SourceCodePro-(Regular|Bold)\.ttf$/.test(
        file,
      ),
    )
  )
    copyFileSync(
      resolve(packageRoot, "build/fonts/SourceCodePro-OFL.txt"),
      resolve(bundle, "SourceCodePro-OFL.txt"),
    );
  copyFileSync(
    resolve(packageRoot, "build/THIRD-PARTY-NOTICES.txt"),
    resolve(bundle, "THIRD-PARTY-NOTICES.txt"),
  );
  mkdirSync(dirname(zip), { recursive: true });
  rmSync(zip, { force: true });
  // Keep the SDK's diagnostics in the local bundle for stack traces and inspection.
  const exclude =
    profile === "development"
      ? []
      : ["-x", "source/compiled/*.js.map", "*.brs.map", "*.xml.map", "metafile.json"];
  const zipped = spawnSync("zip", ["-q", "-r", zip, ".", ...exclude], {
    cwd: bundle,
    stdio: "inherit",
  });
  if (zipped.status !== 0) throw Error("Roku ZIP creation failed");
  return { bundle, zip, profile: result.profile, warnings: result.warnings };
}
export function doctorRokuProject(root = process.cwd()) {
  let config, configError;
  try {
    config = readRokuConfig(root);
  } catch (error) {
    configError = error.message;
  }
  const checks = doctorEnvironment(root, { rendererReact: config?.rendererReact }).checks;
  checks.push(
    configError === undefined
      ? { name: "configuration and entry", status: "passed" }
      : { name: "configuration and entry", status: "failed", message: configError },
  );
  const warnings = rokuConfigWarnings(root);
  if (warnings.length)
    checks.push({ name: "configuration keys", status: "passed", message: warnings.join("\n") });
  const check = (name, work) => {
    try {
      work();
      checks.push({ name, status: "passed" });
    } catch (error) {
      checks.push({ name, status: "failed", message: error.message });
    }
  };
  if (config)
    check("packaged fonts", () => {
      for (const specifier of Object.values(config.fonts.assets))
        if (!existsSync(resolveProjectFont(root, specifier)))
          throw Error("A font asset is missing");
    });
  if (config?.bundler === "metro")
    for (const [name, version] of Object.entries(toolchain.optionalPackages.metro))
      check(`Metro: ${name}`, () => {
        const expected = version.startsWith("npm:")
          ? version.slice(version.lastIndexOf("@") + 1)
          : version;
        if (installedPackage(root, name).version !== expected)
          throw Error(`Install the reviewed optional Metro tool cohort: ${name}@${version}`);
      });
  return {
    status: checks.every((value) => value.status !== "failed") ? "passed" : "failed",
    checks,
    deviceQualified: false,
    qualification: "Host/build readiness only; physical Roku qualification remains pending",
  };
}

export async function buildRokuPreview(
  root = process.cwd(),
  { outputDirectory = resolve(root, ".roku/preview"), profile = "development", refresh } = {},
) {
  const result = await prepareRokuProject(root, {
    outputDirectory: resolve(outputDirectory, "project"),
    profile,
    refresh,
    preview: true,
  });
  const { config, generated } = result;
  const globalProfile = JSON.parse(readFileSync(new URL("./rokuGlobals.json", import.meta.url)));
  const absent = absentApplicationGlobals(globalProfile, "chromium");
  const resourceNames = [
    ...Object.keys(result.imageAssets),
    ...Object.keys(result.soundAssets),
    ...Object.keys(result.videoAssets),
  ].sort();
  for (const name of resourceNames) {
    const target = resolve(outputDirectory, "assets", name);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(resolve(result.imageDirectory, "assets", name), target);
  }
  const cornerMasks = [0, 1, 2, 3].map((index) => `surfaces/corner-${index}.png`);
  mkdirSync(resolve(outputDirectory, "surfaces"), { recursive: true });
  for (const path of cornerMasks)
    copyFileSync(resolve(generated, path), resolve(outputDirectory, path));
  const graphics = { effects: true, composedMasks: true };
  const fonts = {};
  for (const [index, [family, path]] of Object.entries(result.fonts.assets).entries()) {
    const target = resolve(outputDirectory, `fonts/font-${index}.ttf`);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(path, target);
    fonts[family] = `/fonts/font-${index}.ttf`;
  }
  let bootstrap = "";
  if (refresh) {
    const runtime = writeRokuRefreshBootstrap({
      root,
      ...refresh,
      outfile: resolve(outputDirectory, "refresh-bootstrap.mjs"),
    });
    bootstrap = `import ${JSON.stringify(runtime)};`;
    const identity = digest(
      JSON.stringify({
        config: developmentConfigFiles.map((name) => [
          name,
          existsSync(resolve(root, name)) ? digest(readFileSync(resolve(root, name))) : null,
        ]),
        runtime: runtimeInputs(),
        fonts: Object.entries(result.fonts.assets).map(([name, path]) => [
          name,
          digest(readFileSync(path)),
        ]),
        images: resourceNames.map((name) => [
          name,
          digest(readFileSync(resolve(result.imageDirectory, "assets", name))),
        ]),
      }),
    );
    refresh.session.stage({
      generation: refresh.generation,
      graph: result.refreshGraph,
      identity,
      outputDirectory,
      globalNames: globalProfile.names,
    });
  }
  const previewWebTransport = fileURLToPath(new URL("./previewWebTransport.mjs", import.meta.url));
  const source = `${bootstrap}import {createPreviewWebTransport} from ${JSON.stringify(previewWebTransport)};import {CanvasSceneGraph,createCanvasTextMetrics,createCanvasTextRaster,createCanvasTextEntry} from "react-native-roku/preview";import {NativeSystemState} from "react-native-roku/system";import {mountApplication} from ${JSON.stringify(resolve(generated, "application.mjs"))};
 const canvas=document.querySelector('canvas'),scene=new CanvasSceneGraph(canvas),text=createCanvasTextMetrics(scene,{defaultFamily:${JSON.stringify(config.fonts.defaultFamily)},assets:${JSON.stringify(fonts)},families:${JSON.stringify(result.fonts.families)}}),system=new NativeSystemState({appState:'active',reduceMotion:false,screenReader:false});const errors=[];
 const keyboard=createCanvasTextEntry();const app=mountApplication({scene,text,system,webTransport:createPreviewWebTransport(),${result.fontMetrics ? `packagedFontMetrics:${JSON.stringify(result.fontMetrics)},` : ""}textEntry:keyboard,textRaster:createCanvasTextRaster(scene,text${result.fontMetrics ? ",true" : ""}),graphics:${JSON.stringify(graphics)},viewport:${JSON.stringify(config.viewport)},onError(error){errors.push(error.message);document.querySelector('#status').textContent=error.message;}});
 globalThis.__RNR_ROKU_REFRESH__?.setApplication(app,()=>{document.querySelector('#status').textContent='Host preview · focus observations are fixtures · device qualification pending';});
 const map={ArrowUp:'up',ArrowDown:'down',ArrowLeft:'left',ArrowRight:'right',Enter:'select',Escape:'back'},keys=[];for(const type of ['keydown','keyup']){const handler=event=>{const key=map[event.key];if(key&&!stopped&&!keyboard.isOpen()){event.preventDefault();app.remote({key,phase:type==='keyup'?'up':event.repeat?'repeat':'down'});}};keys.push([type,handler]);document.addEventListener(type,handler);}
 let stopped=false,frame,seen=-1;function observe(){if(stopped)return;const id=scene.focusRequests.at(-1);if(id&&seen!==scene.focusRequestSequence){const node=[...scene.nodes.values()].find(value=>value.fields.id===id);if(node){seen=scene.focusRequestSequence;scene.emit(node,'focusedChild',id);}}frame=requestAnimationFrame(observe);}observe();
 app.whenCommitted().then(()=>document.querySelector('#status').textContent='Host preview · focus observations are fixtures · device qualification pending',error=>document.querySelector('#status').textContent=error.message);
 let closing;const stop=()=>{if(closing)return closing;stopped=true;cancelAnimationFrame(frame);for(const [type,handler]of keys)document.removeEventListener(type,handler);window.removeEventListener('pagehide',stop);globalThis.__RNR_ROKU_REFRESH__?.dispose();closing=Promise.resolve(app.dispose()).finally(()=>{keyboard.dispose();text.dispose();scene.dispose();});return closing;};
 window.__ROKU_DEV__={snapshot:()=>({texts:[...scene.nodes.values()].map(node=>node.fields.text).filter(Boolean),nodes:scene.nodes.size,listeners:scene.listenerCount,errors,disposed:stopped,refresh:globalThis.__RNR_ROKU_REFRESH__?.snapshot()}),remote:event=>stopped||keyboard.isOpen()?false:app.remote(event),dispose:stop};
 window.addEventListener('pagehide',stop,{once:true});`;
  await build({
    absWorkingDir: root,
    stdin: {
      contents: source,
      resolveDir: root,
      sourcefile: "roku-preview-entry.ts",
    },
    outfile: resolve(outputDirectory, "preview.js"),
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    sourcemap: true,
    define: { ...rokuBuildProfile(profile).defines, ...runtimeDefines(readRokuConfig(root)) },
    plugins: [
      ...(config.colorDefaults === "light" ? [lightTextDefaultsPlugin] : []),
      previewGlobalsPlugin(generated, absent, globalProfile.names),
    ],
  });
  write(
    resolve(outputDirectory, "index.html"),
    `<!doctype html><html><meta charset="utf-8"><title>Roku development preview</title><body style="margin:0;background:${config.background};color:${defaultTextColor(config)};font:16px system-ui"><p id="status">Loading…</p><canvas tabindex="0" width="${config.viewport.width}" height="${config.viewport.height}" style="width:100%;height:auto"></canvas><script type="module" src="/preview.js"></script></body></html>`,
  );
  return outputDirectory;
}
export async function createRokuProjectDevServer(
  root = process.cwd(),
  { profile = "development", port: requestedPort, onBuild = () => {} } = {},
) {
  rokuBuildProfile(profile);
  const { createRokuDevServer } = await import("./dev.mjs");
  const config = readRokuConfig(root);
  const port = requestedPort ?? Number(process.env.ROKU_DEV_PORT ?? config.dev?.port ?? 9389);
  if (!Number.isInteger(port) || (port < 1024 && requestedPort !== 0) || port < 0 || port > 65535)
    throw new RokuUserError(
      `The development port must be an integer from 1024 to 65535 (ROKU_DEV_PORT or dev.port in roku.config.json); got ${requestedPort ?? process.env.ROKU_DEV_PORT ?? config.dev?.port}.`,
    );
  const workspace = createRokuDevWorkspace(resolve(root, ".roku/dev"), { label: config.name });
  const session = createRokuMetroRefreshSession({
    root,
    directory: resolve(workspace.directory, "frontend"),
  });
  const server = await createRokuDevServer({
    port,
    watchPaths: [
      resolve(root, "src"),
      ...developmentConfigFiles.map((name) => resolve(root, name)),
    ],
    build: async ({ generation }) => {
      session.discard(generation);
      const refresh =
        profile === "development" && readRokuConfig(root).bundler === "metro"
          ? { session, generation }
          : undefined;
      const directory = await buildRokuPreview(root, {
        outputDirectory: workspace.generation(generation),
        profile,
        refresh,
      });
      return { directory, ...(refresh ? { refresh: session.plan(generation) } : {}) };
    },
    onBuild: (state) => {
      if (state.state === "ready") {
        if (session.plan(state.generation)) session.publish(state.generation);
        workspace.publish(state.generation);
      }
      onBuild(state);
    },
  }).catch((error) => {
    workspace.dispose();
    session.dispose();
    if (error?.code === "EADDRINUSE")
      throw new RokuUserError(
        `Port ${port} is already in use. Stop the other preview, or choose another port with ROKU_DEV_PORT or dev.port in roku.config.json.`,
      );
    throw error;
  });
  const close = server.close;
  return {
    ...server,
    workspaceDirectory: workspace.directory,
    async close() {
      await close();
      session.dispose();
      workspace.dispose();
    },
  };
}
export async function devRokuProject(
  root = process.cwd(),
  { profile = "development", human = false } = {},
) {
  const server = await createRokuProjectDevServer(root, {
    profile,
    onBuild: (state) => console.log(human ? describeDevState(state) : JSON.stringify(state)),
  });
  console.log(`Roku development preview: ${server.url}`);
  await new Promise((resolve) => {
    const stop = () => {
      void server.close().then(resolve);
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
}

function describeDevState({ state, error, metrics }) {
  if (state === "ready") return `Ready in ${metrics.lastBuildMs} ms.`;
  if (state === "error") return `Build failed: ${error}`;
  return "Building…";
}

/** The BrightScript entry. It leaves the loop on Home, Back or an app exit request, then
 * tells the Scene the channel is closing, so native tasks stop, and waits a short, fixed
 * time for the Scene to answer before returning. The exit request is observed after
 * `screen.show()`: on Roku OS 16 an observer registered before it never fires, which left
 * Back on the root screen and `BackHandler.exitApp()` without effect. A request made
 * before the observer existed is read once before waiting. */
const rokuExitGraceMilliseconds = 250;
function rokuMainSource(scene) {
  return [
    "sub Main()",
    ' screen=CreateObject("roSGScreen")',
    ' port=CreateObject("roMessagePort")',
    " if screen=invalid or port=invalid",
    '  print "react-native-roku: could not create channel screen and message port"',
    "  return",
    " end if",
    " screen.setMessagePort(port)",
    ` scene=screen.CreateScene("${scene}")`,
    " if scene=invalid",
    '  print "react-native-roku: could not create channel Scene"',
    "  return",
    " end if",
    " screen.show()",
    ' scene.observeField("exitRequested",port)',
    " while scene.exitRequested<>true",
    "  message=wait(0,port)",
    '  if type(message)="roSGScreenEvent"',
    "   if message.isScreenClosed() then exit while",
    '  else if type(message)="roSGNodeEvent"',
    '   if message.getField()="exitRequested" and message.getData()=true then exit while',
    "  end if",
    " end while",
    " announceExit(scene,port)",
    "end sub",
    "",
    "sub announceExit(scene as object,port as object)",
    ' if not scene.hasField("exiting") then return',
    ' scene.observeField("exitAcknowledged",port)',
    ' scene.setField("exiting",true)',
    ' clock=CreateObject("roTimespan")',
    " clock.Mark()",
    ` while clock.TotalMilliseconds()<${rokuExitGraceMilliseconds}`,
    `  remaining=${rokuExitGraceMilliseconds}-clock.TotalMilliseconds()`,
    "  if remaining<1 then remaining=1",
    "  message=wait(remaining,port)",
    '  if type(message)="roSGNodeEvent"',
    '   if message.getField()="exitAcknowledged" then return',
    "  end if",
    " end while",
    "end sub",
    "",
  ].join("\n");
}

/** The Roku SDK pipeline a react-native-roku channel builds with: `rk build` and
 * `rk dev` emit the channel's JavaScript as a classic script (see `scriptScopePlugin`). */
export function rokuSdkPipeline(preBuild, performance = environmentPerformanceOptions(), profile) {
  // The SDK also resolves dependencies from its own source graph, outside the
  // frontend bundle. Give both stages the same compile-time environment.
  // The SDK compiles every source file with Babel; unchanged files are answered from a
  // content-addressed cache (see sdkTransformCache.mjs) instead of being compiled again.
  const compilation = createSdkTransformCache();
  const plugins = (defaultProfile) => [
    {
      plugin: scriptScopePlugin({
        ...rokuBuildProfile(profile ?? defaultProfile).defines,
        ...runtimeDefines(performance),
      }),
      position: "first",
    },
    ...(performance.colorDefaults === "light"
      ? [{ plugin: lightTextDefaultsPlugin, position: "first" }]
      : []),
    { plugin: sdkToolchain.sharedSdkPackages(), position: "first" },
    { plugin: { ...compilation.plugin }, position: { before: "solid" } },
  ];
  const observe = (context) => compilation.observe(context.config);
  return {
    build: {
      preBuild: async (context) => {
        observe(context);
        await preBuild?.(context);
      },
      plugins: plugins("production"),
    },
    startDev: { preBuild: observe, plugins: plugins("development") },
  };
}
export function createRokuSdkConfiguration(root, preBuild, profile) {
  const config = readRokuConfig(root);
  const { outDir, app } = rokuSdkAppConfiguration(config);
  const stageArtwork = (context) =>
    stageChannelArtwork(
      config.channelArtwork,
      root,
      resolve(context.config.rootDir ?? root, context.config.app?.staticAssetsDir || "pkg"),
    );
  const pipeline = rokuSdkPipeline(
    async (context) => {
      if (config.engine === "planned") console.warn(`Warning: ${plannedEngineWarning}`);
      await preBuild?.(context);
      await stageArtwork(context);
      if (profile !== "development")
        refuseProductionTestStore(
          resolve(context.config.rootDir ?? root, context.config.app?.staticAssetsDir || "pkg"),
        );
    },
    config,
    profile,
  );
  const observeDev = pipeline.startDev.preBuild;
  pipeline.startDev.preBuild = async (context) => {
    observeDev(context);
    await stageArtwork(context);
  };
  return {
    outDir,
    pipeline,
    app: { ...app, logger: { baseLogLevel: "INFO", currentLogLevel: "INFO" } },
  };
}
