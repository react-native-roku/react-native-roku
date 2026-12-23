#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync, cpSync, rmSync, realpathSync } from "node:fs";
import { resolve, basename, relative, join } from "node:path";
import { fileURLToPath } from "node:url";
import { newerNode, supportedNode, toolchain, rokuBuildProfile } from "../build/environment.mjs";
import { RokuUserError } from "../build/errors.mjs";
import { runUsage } from "../build/runUsage.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const initUsage =
  "Usage: react-native-roku init <new-directory> [--package=<version-or-file:archive>] [--bundler=esbuild|metro] [--template=catalog|counter|stream|settings]";
const profileUsage = (command) =>
  `Usage: react-native-roku ${command} [--profile=production|development]\n${
    command === "build"
      ? "Builds the channel ZIP; defaults to production React."
      : "Starts the browser preview; defaults to development React."
  } Neither installs or deploys a channel.`;
const addUsage = `Usage: react-native-roku add [--package=<version-or-file:archive>] [--entry=<file>] [--name=<AppName>]
Adds Roku to the React Native app in this directory: writes roku.config.json,
adds the Roku packages and roku:* scripts to package.json and ignores the build
output. It installs nothing and changes no existing value.
  --entry=<file>  The app's AppRegistry entry or root component; found by default.
  --name=<name>   The Roku app name; defaults to the registration key or app.json.`;
const auditUsage = `Usage: react-native-roku audit [app-root] [--paths=<dir>[,<dir>...]] [--json] [--strict[=unclassified]]
Reads the source of an app and reports which React Native and adapted-library
APIs it uses, and what each one is on a Roku: supported, partial (with the
limits that apply to what you use), no-op, unsupported (with what to use
instead) or unknown (not classified yet). It does not run the app.
  app-root          The app's directory; this directory by default.
  --paths=<dirs>    More directories to read, for a monorepo (comma-separated or repeated).
  --json            Print the report as JSON.
  --strict          Exit 1 if the app uses an unsupported API.
  --strict=unclassified
                    Also exit 1 for an API, prop or member that is not classified yet.`;
const usages = {
  "check-library":
    "Usage: react-native-roku check-library [directory] [--json]\nRead library source and check declared files and the renderer peer without running the library.",
  init: `${initUsage}\nCreates a new app in <new-directory>, which must not exist yet.`,
  add: addUsage,
  devices:
    "Usage: react-native-roku devices\nLists the Rokus on this network, with whether developer mode is on.",
  build: profileUsage("build"),
  run: runUsage,
  dev: profileUsage("dev"),
  audit: auditUsage,
  doctor:
    "Usage: react-native-roku doctor\nChecks the toolchain and this app's configuration. Run it inside an app created by init.",
};
const topUsage = `Usage: react-native-roku <command> [options]

Commands:
  init <new-directory>   Create a new app
  add                    Add Roku to the React Native app in this directory
  dev                    Start the browser preview with reload on change
  build                  Build the channel ZIP
  run                    Build, sideload and launch on a Roku in developer mode
  devices                List the Rokus on this network
  doctor                 Check the toolchain and this app's configuration
  check-library [dir]    Find native calls and check Roku module and view files
  audit [app-root]       Report what the app uses of React Native and what each is on a Roku

Run react-native-roku <command> --help for a command's options.
Options: -h, --help  Show help.  --version  Print the package version.
Set ROKU_DEBUG=1 to print stack traces for errors.`;
const isHelp = (value) => value === "-h" || value === "--help";

function packageVersion() {
  return JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")).version;
}

async function main(args) {
  if (newerNode())
    console.error(
      `Warning: Node ${process.versions.node} is newer than the tested Node ${toolchain.node.minimum}. If something fails, try Node ${toolchain.node.major}.`,
    );
  else if (!supportedNode())
    throw new RokuUserError(
      `Use Node ${toolchain.node.minimum} or later before running react-native-roku (found ${process.versions.node}).`,
    );
  const [command, ...rest] = args;
  if (command !== "run") delete process.env.ROKU_DEV_PASSWORD;
  if (!command || isHelp(command)) {
    console.log(topUsage);
    return;
  }
  if (command === "--version") {
    console.log(packageVersion());
    return;
  }
  if (!Object.hasOwn(usages, command))
    throw new RokuUserError(`Unknown command "${command}".`, { usage: topUsage });
  if (rest.some(isHelp)) {
    console.log(usages[command]);
    return;
  }
  const usage = usages[command];
  // An app built by another copy of the CLI bundles two copies of the runtime,
  // and its registration lands in the wrong one.
  if (["build", "dev", "run", "doctor"].includes(command)) {
    const installed = resolve("node_modules/react-native-roku");
    if (existsSync(installed) && realpathSync(installed) !== realpathSync(root))
      console.error(
        `Warning: this is react-native-roku from ${realpathSync(root)}, but the app installs its own copy. Run the app's copy (npx react-native-roku ${command}) so the build uses one runtime.`,
      );
  }
  if (command === "init") return init(rest, usage);
  if (command === "add") return add(rest, usage);
  if (command === "check-library") {
    const paths = rest.filter((arg) => arg !== "--json");
    if (paths.length > 1 || paths.some((arg) => arg.startsWith("-")))
      throw new RokuUserError("Choose one library directory and optionally --json.", { usage });
    const { checkLibrary, renderLibraryCheck } = await import("../build/checkLibrary.mjs");
    const report = checkLibrary(resolve(paths[0] ?? "."));
    console.log(
      rest.includes("--json") ? JSON.stringify(report, null, 2) : renderLibraryCheck(report),
    );
    return;
  }
  if (command === "audit") return audit(rest, usage);
  if (command === "devices") {
    if (rest.length)
      throw new RokuUserError(`devices takes no arguments; got "${rest[0]}".`, { usage });
    const { discoverRokus, describeDevices } = await import("../build/discover.mjs");
    const devices = await discoverRokus();
    if (process.stdout.isTTY === true && !process.env.ROKU_JSON)
      console.log(describeDevices(devices));
    else console.log(JSON.stringify(devices, null, 2));
    if (!devices.length) process.exitCode = 1;
    return;
  }
  if (command === "run") {
    const { runRokuDeviceCommand } = await import("../build/deviceRun.mjs");
    const { discoverRokus } = await import("../build/discover.mjs");
    const human = process.stdout.isTTY === true && !process.env.ROKU_JSON;
    if (rest.includes("--watch")) {
      const { parseRunArguments } = await import("../build/deviceRun.mjs");
      parseRunArguments(rest);
      const { watchRokuRun } = await import("../build/deviceWatch.mjs");
      await watchRokuRun(
        rest.filter((value) => value !== "--watch"),
        { run: runRokuDeviceCommand, human, discover: discoverRokus },
      );
      return;
    }
    await runRokuDeviceCommand(rest, { human, discover: discoverRokus });
    return;
  }
  const flags = rest;
  if (
    command === "doctor"
      ? flags.length
      : flags.length > 1 || flags.some((v) => !v.startsWith("--profile="))
  )
    throw new RokuUserError(
      command === "doctor"
        ? `doctor takes no arguments; got "${flags[0]}".`
        : `${command} accepts only --profile=production|development; got "${flags.find((v) => !v.startsWith("--profile=")) ?? flags[1]}".`,
      { usage },
    );
  const requested =
    flags[0]?.slice("--profile=".length) ?? (command === "dev" ? "development" : "production");
  let profile;
  try {
    profile = rokuBuildProfile(requested).name;
  } catch {
    throw new RokuUserError(`Choose Roku profile production or development; got "${requested}".`, {
      usage,
    });
  }
  // A terminal gets sentences; a pipe (scripts, CI, tests) keeps the JSON, and
  // ROKU_JSON=1 keeps it in a pseudo-terminal too.
  const human = process.stdout.isTTY === true && !process.env.ROKU_JSON;
  if (command === "doctor") {
    const missing = ["roku.config.json", "package.json"].filter(
      (file) => !existsSync(resolve(file)),
    );
    if (missing.length) {
      const message = `There is no ${missing.join(" or ")} in ${process.cwd()}, so doctor has no app to check. Run it inside an app created by react-native-roku init.`;
      if (human) throw new RokuUserError(message);
      console.log(
        JSON.stringify(
          {
            status: "failed",
            checks: [{ name: "configuration and entry", status: "failed", message }],
            deviceQualified: false,
          },
          null,
          2,
        ),
      );
      process.exitCode = 1;
      return;
    }
  }

  const api = await import("../build/project.mjs");
  if (command === "doctor") {
    const result = api.doctorRokuProject();
    if (human) printDoctor(result);
    else console.log(JSON.stringify(result, null, 2));
    if (result.status !== "passed") process.exitCode = 1;
  } else if (command === "build") {
    for (const warning of api.rokuConfigWarnings()) console.error(`Warning: ${warning}`);
    const result = await api.buildRokuProject(process.cwd(), {
      profile,
      sdkOutput: human ? "inherit" : "stderr",
    });
    for (const warning of result.warnings ?? []) console.error(`Warning: ${warning}`);
    console.log(
      human
        ? `Built ${relative(process.cwd(), result.zip)} (${result.profile} profile).`
        : JSON.stringify(result),
    );
  } else {
    for (const warning of api.rokuConfigWarnings()) console.error(`Warning: ${warning}`);
    await api.devRokuProject(process.cwd(), { profile, human });
  }
}

function printDoctor(result) {
  const marks = { passed: "✓", warning: "⚠", failed: "✗" };
  for (const check of result.checks) {
    console.log(`${marks[check.status]} ${check.name}`);
    if (check.message) for (const line of check.message.split("\n")) console.log(`    ${line}`);
  }
  const failed = result.checks.filter((check) => check.status === "failed").length;
  const warnings = result.checks.filter((check) => check.status === "warning").length;
  const completed = warnings
    ? `Doctor completed ${result.checks.length} checks with ${warnings} ${warnings === 1 ? "warning" : "warnings"}.`
    : `Doctor passed ${result.checks.length} of ${result.checks.length} checks.`;
  console.log(
    result.status === "passed"
      ? `${completed} It checks the host and build only; test on a Roku before you ship.`
      : `Doctor failed ${failed} of ${result.checks.length} checks; fix the items marked ✗.`,
  );
}

function init([destination, ...options], usage) {
  if (!destination) throw new RokuUserError("init needs a new directory name.", { usage });
  if (destination.startsWith("-"))
    throw new RokuUserError(
      `"${destination}" is an option, not a directory. Put the new directory name first (to use a name that starts with "-", write ./${destination}).`,
      { usage },
    );
  const unknown = options.find(
    (value) =>
      !value.startsWith("--package=") &&
      !value.startsWith("--bundler=") &&
      !value.startsWith("--template="),
  );
  if (unknown !== undefined) throw new RokuUserError(`Unknown option "${unknown}".`, { usage });
  if (new Set(options.map((value) => value.split("=")[0])).size !== options.length)
    throw new RokuUserError("Each option may be given only once.", { usage });
  const target = resolve(destination);
  if (existsSync(target))
    throw new RokuUserError(`The destination ${target} already exists; choose a new directory.`);
  const version = packageVersion();
  const packageSpecifier =
    options.find((value) => value.startsWith("--package="))?.slice("--package=".length) ?? version;
  const bundler =
    options.find((value) => value.startsWith("--bundler="))?.slice("--bundler=".length) ??
    "esbuild";
  if (!["esbuild", "metro"].includes(bundler))
    throw new RokuUserError(`Choose bundler esbuild or metro; got "${bundler}".`, { usage });
  if (!packageSpecifier.trim())
    throw new RokuUserError("The package specifier must not be empty.", { usage });
  const choice = options.find((value) => value.startsWith("--template="))?.slice(11) ?? "catalog";
  const entries = new Map([
    ["catalog", "Catalog"],
    ["counter", "App"],
    ["stream", "Stream"],
    ["settings", "Settings"],
  ]);
  if (!entries.has(choice))
    throw new RokuUserError("Choose a template from " + [...entries.keys()].join(", "), { usage });
  const starter = resolve(root, "examples/hello-roku");
  const excluded = new Set(["node_modules", "dist", ".roku", join("src", "generated")]);
  cpSync(starter, target, {
    recursive: true,
    errorOnExist: true,
    force: false,
    filter: (path) => !excluded.has(relative(starter, path)),
  });
  const template = resolve(target, "package.template.json");
  const manifest = JSON.parse(readFileSync(template));
  manifest.name =
    basename(target)
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "roku-app";
  manifest.dependencies["react-native-roku"] = packageSpecifier;
  const configPath = resolve(target, "roku.config.json");
  const config = JSON.parse(readFileSync(configPath));
  config.entry = "src/" + entries.get(choice) + ".tsx";
  if (bundler === "metro") {
    Object.assign(manifest.devDependencies, toolchain.optionalPackages.metro);
    config.bundler = "metro";
    writeFileSync(
      resolve(target, "babel.config.cjs"),
      'module.exports={presets:["@react-native/babel-preset"]};\n',
    );
  }
  writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n");
  writeFileSync(resolve(target, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
  rmSync(template);
  rmSync(resolve(target, ".npmignore"), { force: true });
  // Generated projects own their manifest and lockfile.
  writeFileSync(resolve(target, ".gitignore"), "node_modules/\n.roku/\ndist/\n");
  writeFileSync(resolve(target, ".node-version"), toolchain.node.minimum + "\n");
  console.log(
    `Created ${target}\nOpen ${config.entry} to edit your app. Change entry in roku.config.json to try another example.\n\nNext:\n  cd ${JSON.stringify(target)}\n  pnpm install\n  pnpm run doctor   # check the toolchain and roku.config.json\n  pnpm typecheck\n  pnpm dev          # browser preview (prints its URL)\n  pnpm build        # writes dist/roku-app.zip for a Roku\n  pnpm run device   # build, sideload and launch on a Roku (set ROKU_HOST and ROKU_DEV_PASSWORD)\n\nNative behavior requires a Roku device; init itself performs no install or deployment.`,
  );
}

async function audit(options, usage) {
  const paths = [];
  let json = false,
    strict = null,
    directory;
  for (const option of options) {
    if (option === "--json") json = true;
    else if (option === "--strict") strict = "unsupported";
    else if (option === "--strict=unclassified") strict = "unclassified";
    else if (option.startsWith("--paths="))
      paths.push(...option.slice("--paths=".length).split(",").filter(Boolean));
    else if (option.startsWith("-"))
      throw new RokuUserError(`Unknown option "${option}".`, { usage });
    else if (directory === undefined) directory = option;
    else throw new RokuUserError(`audit takes one app directory; got "${option}" too.`, { usage });
  }
  const root = resolve(directory ?? ".");
  if (!existsSync(root))
    throw new RokuUserError(`The app directory ${root} does not exist.`, { usage });
  const { auditApp, auditExitCode, renderAudit } = await import("../build/appAudit.mjs");
  let report;
  try {
    report = auditApp({ root, paths });
  } catch (error) {
    if (/does not exist$/.test(error?.message ?? ""))
      throw new RokuUserError(error.message, { usage });
    throw error;
  }
  console.log(json ? JSON.stringify(report, null, 2) : renderAudit(report));
  process.exitCode = auditExitCode(report, strict);
}

async function add(options, usage) {
  const allowed = ["--package=", "--entry=", "--name="];
  const unknown = options.find((value) => !allowed.some((prefix) => value.startsWith(prefix)));
  if (unknown !== undefined) throw new RokuUserError(`Unknown option "${unknown}".`, { usage });
  if (new Set(options.map((value) => value.split("=")[0])).size !== options.length)
    throw new RokuUserError("Each option may be given only once.", { usage });
  const option = (name) =>
    options
      .find((value) => value.startsWith(`--${name}=`))
      ?.split("=")
      .slice(1)
      .join("=");
  const { addRokuToProject, nextSteps } = await import("../build/add.mjs");
  const routerEntry = "expo-router/entry";
  const result = addRokuToProject(process.cwd(), {
    packageSpecifier: option("package") ?? packageVersion(),
    entry: option("entry"),
    name: option("name"),
  });
  const added =
    Object.keys(result.dependencies).length + Object.keys(result.devDependencies).length;
  const entryKind =
    result.config.entry === routerEntry
      ? "Expo Router entry"
      : result.config.entryMode === "registry"
        ? "AppRegistry entry"
        : "root component";
  const lines = [
    `Added Roku to ${result.config.name}: ${entryKind} ${result.config.entry}.`,
    "  roku.config.json  created",
    `  package.json      ${added} packages and ${Object.keys(result.scripts).length} scripts added`,
    ...(result.ignored.length
      ? [`  .gitignore        ignores ${result.ignored.join(" and ")}`]
      : []),
    ...(result.pnpm?.length ? [`  pnpm-workspace    ${result.pnpm.join(" and ")}`] : []),
    ...result.notes.map((note) => `\nNote: ${note}`),
    "",
    "Next:",
    ...nextSteps(result.manager).map((step) => `  ${step}`),
    "",
    'Shared code can check Platform.OS === "roku"; files ending in .roku.tsx (then .tv.tsx) replace their shared versions in the Roku build.',
  ];
  console.log(lines.join("\n"));
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  if (error instanceof RokuUserError) {
    console.error(`Error: ${error.message}`);
    if (error.usage) console.error(`\n${error.usage}`);
    if (process.env.ROKU_DEBUG) console.error(`\n${error.stack}`);
    process.exitCode = error.usage ? 2 : 1;
  } else {
    console.error(error?.stack ?? String(error));
    process.exitCode = 1;
  }
}
