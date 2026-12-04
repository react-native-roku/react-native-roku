import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { rokuBuildProfile } from "../../../build/environment.mjs";
import { rokuPlugin } from "../../../build/esbuild.mjs";
import { buildRokuReactModules } from "../../../build/frontend.mjs";
import { performanceDefines } from "../../../build/performanceOptions.mjs";
import {
  lowerBlockScoping,
  prepareRokuProject,
  rokuSdkBuildArguments,
} from "../../../build/project.mjs";
import sdkToolchain from "../../../build/toolchain.cjs";

const [app, output] = process.argv.slice(2);
if (!app || !output) throw Error("Usage: node build-custom-mount.mjs APP OUTPUT.zip");
const root = resolve(app);
const zip = resolve(output);
const scratch = mkdtempSync(join(root, ".roku-custom-"));
try {
  const profile = rokuBuildProfile("production");
  // The fixture exports mountApplication itself so it can use the device's
  // SceneGraph port directly. The normal SDK build owns the anchor and fonts.
  const { config, generated } = await prepareRokuProject(root, {
    frontend: false,
    outputDirectory: scratch,
  });
  await buildRokuReactModules({
    absWorkingDir: root,
    entryPoints: [resolve(root, config.entry)],
    outfile: join(generated, "application.mjs"),
    platform: "neutral",
    format: "esm",
    target: "es2021",
    jsx: "automatic",
    tsconfigRaw: { compilerOptions: { jsx: "react-jsx" } },
    bundle: true,
    define: { ...profile.defines, ...performanceDefines(config) },
    plugins: [rokuPlugin({ root, generatedDirectory: generated })],
  });
  writeFileSync(
    join(scratch, "package.json"),
    JSON.stringify({ name: "tv-reference-custom-mount", private: true, type: "module" }),
  );
  mkdirSync(join(scratch, "node_modules"), { recursive: true });
  symlinkSync(resolve(root, "../../.."), join(scratch, "node_modules/react-native-roku"), "dir");
  const tooling = sdkToolchain.toolchainDirectory(root, "@roku-sdk/tooling");
  execFileSync(process.execPath, [join(tooling, "bin/rk.mjs"), ...rokuSdkBuildArguments()], {
    cwd: scratch,
    stdio: "inherit",
  });
  const bundle = join(scratch, "dist/sdk/bundle");
  lowerBlockScoping(join(bundle, "source/compiled"), { compact: true });
  copyFileSync(join(scratch, "build-profile.json"), join(bundle, "build-profile.json"));
  mkdirSync(dirname(zip), { recursive: true });
  rmSync(zip, { force: true });
  execFileSync("zip", ["-q", "-r", zip, "."], { cwd: bundle, stdio: "inherit" });
  console.log(zip);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
