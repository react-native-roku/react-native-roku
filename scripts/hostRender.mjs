import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseRenderOutput, sanitize } from "./libraryScan.mjs";

export async function buildRenderHarness(consumer, harnessFile, northStar) {
  const { build } = createRequire(resolve(consumer, "node_modules/react-native-roku/package.json"))(
    "esbuild",
  );
  mkdirSync(dirname(harnessFile), { recursive: true });
  await build({
    ...(northStar
      ? {
          inject: [resolve(dirname(fileURLToPath(import.meta.url)), "hostJourney.mjs")],
          alias: {
            "north-star-packaged-fonts": resolve(consumer, ".roku/src/generated/fontAssets.ts"),
          },
          plugins: [
            {
              name: "packaged-font-uri",
              setup(builder) {
                builder.onLoad({ filter: /\.(?:otf|ttf)$/i }, ({ path }) => ({
                  contents: "export default " + JSON.stringify("pkg:/fonts/" + basename(path)),
                  loader: "js",
                }));
              },
            },
          ],
        }
      : {}),
    stdin: {
      contents: readFileSync(
        resolve(dirname(fileURLToPath(import.meta.url)), "library-scan-harness.mjs"),
        "utf8",
      ),
      resolveDir: consumer,
      sourcefile: "library-scan-harness.mjs",
    },
    absWorkingDir: consumer,
    outfile: harnessFile,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node24",
    jsx: "automatic",
    logLevel: "silent",
    define: {
      global: "globalThis",
      __DEV__: "false",
      ...(northStar
        ? {
            __NORTH_STAR_CONFIG__: JSON.stringify(northStar.config),
            __NORTH_STAR_JOURNEYS__: JSON.stringify(northStar.journeys ?? null),
          }
        : {}),
    },
    // A bundled CommonJS dependency may call require; give the ES module one.
    banner: {
      js: 'import { createRequire as __createRequire } from "node:module";const require = __createRequire(import.meta.url);',
    },
  });
}

/**
 * Load the frontend build's output (`application.mjs`) on the host test runtime in a restricted
 * Node process: no file writes, no child processes or native addons (Node's permission model), and
 * an environment with nothing but PATH. It runs the library's JavaScript; it never ran an install
 * script. The harness bundle (library-scan-harness.mjs, built with the scanned runtime's own
 * RecordingSceneGraph) prints one result line.
 */
export function renderApplication(directory, build, roots, renderTimeoutMs = 60_000) {
  if (!build.harness || !existsSync(build.harness))
    return {
      status: "skipped",
      reason: `no host runtime in this react-native-roku${build.harnessError ? `: ${sanitize(build.harnessError, roots).slice(0, 200)}` : ""}`,
    };
  // Node's permission model checks real paths: a work directory behind a symbolic link
  // (macOS /var) would be refused while Node resolves it.
  const readable = [...new Set([directory, realpathSync(directory)])];
  const started = Date.now();
  const real = (path) => realpathSync(path);
  const child = spawnSync(
    process.execPath,
    [
      "--permission",
      ...readable.map((path) => `--allow-fs-read=${path}`),
      real(build.harness),
      `--application=${real(build.application)}`,
    ],
    {
      cwd: directory,
      encoding: "utf8",
      maxBuffer: 16 << 20,
      timeout: renderTimeoutMs,
      killSignal: "SIGKILL",
      env: { PATH: process.env.PATH, CI: "1" },
    },
  );
  const parsed = parseRenderOutput(child.stdout);
  const timedOut = child.error?.code === "ETIMEDOUT" || child.signal === "SIGKILL";
  const result = parsed ?? {
    status: timedOut ? "timeout" : "throws",
    error: timedOut
      ? null
      : {
          message: String(child.stderr || child.error || "the render process crashed").slice(-300),
        },
    nodes: 0,
  };
  const sanitized = (value) => sanitize(value ?? "", roots).slice(0, 300);
  return {
    status: result.status,
    ...(result.journeys ? { journeys: result.journeys } : {}),
    ...(result.status === "throws" || result.status === "timeout"
      ? {
          message: sanitized(
            result.error?.message ??
              (result.status === "timeout" ? "the app did not finish its first commit" : ""),
          ),
          frame: result.error?.frame ? sanitized(result.error.frame) : null,
        }
      : {}),
    nodes: result.nodes ?? 0,
    appText: result.appText ?? false,
    ms: result.ms ?? Date.now() - started,
    ...(result.rejections ? { rejections: result.rejections } : {}),
    warningCount: result.warningCount ?? 0,
    warnings: (result.warnings ?? []).map((item) => ({
      code: item.code,
      message: sanitized(item.message),
    })),
  };
}
