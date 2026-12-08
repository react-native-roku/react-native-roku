// node benchmarks/idle/build.mjs [OUT.zip]: the lab's resting channel (default
// .local/lab-idle.zip). Lab runs reinstall it after a batch instead of an app built with
// instant resume: Home suspends such an app, and a sideload over a suspended channel can
// leave the Roku unable to start anything.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const out = resolve(process.argv[2] ?? join(import.meta.dirname, "../../.local/lab-idle.zip"));
mkdirSync(dirname(out), { recursive: true });
rmSync(out, { force: true });
// -X drops extra file attributes; fixed input ordering keeps the ZIP stable between builds.
execFileSync("zip", ["-X", "-q", "-r", out, "manifest", "source", "components"], {
  cwd: join(import.meta.dirname, "channel"),
});
console.log(out);
