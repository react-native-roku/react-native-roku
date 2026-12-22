import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRenderLauncher } from "./renderProcess.mjs";
import { parseRenderOutput, sanitize } from "./libraryScan.mjs";
import { absentApplicationGlobals } from "../build/applicationGlobals.mjs";

const defaultRenderLauncher = createRenderLauncher();
const scriptDir = dirname(fileURLToPath(import.meta.url));

export async function buildRenderHarness(consumer, harnessFile, northStar, operation) {
  const { build } = createRequire(resolve(consumer, "node_modules/react-native-roku/package.json"))(
    "esbuild",
  );
  const classic = northStar?.config.deviceTiming && northStar.config.focusEngine !== true;
  const delayedRasters = northStar?.config.deviceTiming?.rasterLatencyMs > 0;
  const candidateRequire = createRequire(resolve(consumer, "package.json"));
  const globalProfile = JSON.parse(
    readFileSync(new URL("../build/rokuGlobals.json", import.meta.url)),
  );
  mkdirSync(dirname(harnessFile), { recursive: true });
  await build({
    inject: [
      resolve(scriptDir, "../build/applicationGlobals.mjs"),
      ...(operation ? [resolve(scriptDir, "libraryOperationHost.mjs")] : []),
      ...(northStar ? [resolve(scriptDir, "hostJourney.mjs")] : []),
      ...(classic ? [resolve(scriptDir, "recordingKeyHandler.mjs")] : []),
      ...(delayedRasters ? [resolve(scriptDir, "recordingTextRaster.mjs")] : []),
    ],
    ...(northStar
      ? {
          alias: {
            ...(classic && {
              "north-star-candidate-sdk-host": candidateRequire.resolve(
                "react-native-roku/sdk-host",
              ),
            }),
            ...(delayedRasters && {
              "north-star-candidate-raster-cache": candidateRequire.resolve(
                "react-native-roku/text-raster-cache",
              ),
            }),
            "north-star-packaged-fonts": resolve(consumer, ".roku/src/generated/fontAssets.ts"),
          },
          plugins: [
            {
              name: "north-star-recording-host",
              setup(builder) {
                if (classic) {
                  builder.onResolve({ filter: /^@roku-sdk\// }, () => ({
                    path: resolve(scriptDir, "recordingKeyHandlerSdk.cjs"),
                  }));
                }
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
      contents: readFileSync(resolve(scriptDir, "library-scan-harness.mjs"), "utf8"),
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
      ...(operation ? { __LIBRARY_PROBE__: JSON.stringify(operation) } : {}),
      __DEV__: "false",
      __ROKU_HOST_ABSENT_GLOBALS__: JSON.stringify(absentApplicationGlobals(globalProfile, "node")),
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
 * an environment containing PATH and CI. It runs the library's JavaScript; it never ran an install
 * script. The harness bundle (library-scan-harness.mjs, built with the scanned runtime's own
 * RecordingSceneGraph) prints one result line.
 */
export function renderApplication(
  directory,
  build,
  roots,
  renderTimeoutMs = 60_000,
  launch = defaultRenderLauncher,
) {
  if (!build.harness || !existsSync(build.harness))
    return {
      status: "skipped",
      reason: `no host runtime in this react-native-roku${build.harnessError ? `: ${sanitize(build.harnessError, roots).slice(0, 200)}` : ""}`,
    };
  const started = Date.now();
  const child = launch(directory, build, renderTimeoutMs);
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
    ...(result.operation
      ? {
          operation: {
            ...result.operation,
            ...(result.operation.message ? { message: sanitized(result.operation.message) } : {}),
          },
        }
      : {}),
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
    ...(result.firstCommitMs === undefined ? {} : { firstCommitMs: result.firstCommitMs }),
    ms: result.ms ?? Date.now() - started,
    ...(result.rejections ? { rejections: result.rejections } : {}),
    warningCount: result.warningCount ?? 0,
    warnings: (result.warnings ?? []).map((item) => ({
      code: item.code,
      message: sanitized(item.message),
    })),
  };
}
