import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = process.cwd(),
  runtime = resolve(root, "node_modules/react-native-roku");
const dir = dirname(fileURLToPath(import.meta.url));
const { build } = createRequire(resolve(root, "package.json"))("esbuild");
await build({
  stdin: {
    contents: readFileSync(resolve(dir, "host-entry.mjs"), "utf8"),
    sourcefile: "host-entry.mjs",
    resolveDir: root,
  },
  absWorkingDir: root,
  outfile: resolve(root, ".roku/tour-host.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  define: { __DEV__: "false" },
  alias: {
    "tour/focus": resolve(runtime, "src/testing/FocusRouterModel.ts"),
    "tour/keys": resolve(runtime, "src/services/RokuKeySession.ts"),
    "tour/journeys": resolve(dir, "../../scripts/lab/journeys.mjs"),
  },
  banner: {
    js: 'import {createRequire as makeRequire} from "node:module"; const require=makeRequire(import.meta.url);',
  },
});

const child = spawnSync(
  process.execPath,
  [
    "--permission",
    `--allow-fs-read=${root}`,
    resolve(root, ".roku/tour-host.mjs"),
    ...process.argv.slice(2),
  ],
  { stdio: "inherit", timeout: 100000 },
);
if (child.error) throw child.error;
process.exitCode = child.status ?? 1;
