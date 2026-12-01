import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";

const denyNetwork = "(version 1) (allow default) (deny network*)";

/** Choose the render boundary before a scan starts any installation or application code. */
export function createRenderLauncher(offline = false) {
  const program = offline ? "/usr/bin/sandbox-exec" : process.execPath;
  const prefix = offline ? ["-p", denyNetwork] : [];
  if (offline) {
    if (process.platform !== "darwin") throw Error("--offline-render requires macOS sandbox-exec");
    const probe = spawnSync(program, [...prefix, "/usr/bin/true"], { encoding: "utf8" });
    if (probe.status !== 0)
      throw Error(`Cannot enable --offline-render: ${probe.error?.message ?? probe.stderr.trim()}`);
  }
  return (directory, build, timeout) => {
    // macOS /var can be a symlink. Node checks both the named and real paths.
    const readable = new Set([directory, realpathSync(directory)]);
    const args = [
      "--permission",
      ...Array.from(readable, (path) => `--allow-fs-read=${path}`),
      realpathSync(build.harness),
      `--application=${realpathSync(build.application)}`,
    ];
    return spawnSync(program, offline ? [...prefix, process.execPath, ...args] : args, {
      cwd: directory,
      encoding: "utf8",
      maxBuffer: 16 << 20,
      timeout,
      killSignal: "SIGKILL",
      env: { PATH: process.env.PATH, CI: "1" },
    });
  };
}
