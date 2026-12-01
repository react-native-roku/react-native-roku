// Start the browser preview (the development server) for an app in this checkout.
//
//   pnpm lab:dev --app=examples/tv-reference
//
// It links the app to this checkout's dependencies, then runs the package CLI's
// `dev` command from the app directory, so saving a file under the app's src
// rebuilds and reloads the page at http://127.0.0.1:9389. The server watches only
// the app, so this script also watches this checkout's src/ and touches the app's
// entry file when the renderer changes: an edit to the renderer reloads the page too.
import { spawn } from "node:child_process";
import { existsSync, utimesSync, watch } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { ensureAppLinks, repositoryRoot, resolveApp } from "./lab/app.mjs";

const { values } = parseArgs({
  options: { app: { type: "string" }, profile: { type: "string" }, help: { type: "boolean" } },
});
if (values.help) {
  console.log(
    "Usage: pnpm lab:dev [--app=examples/tv-reference] [--profile=development|production]",
  );
  process.exit(0);
}
const app = resolveApp(values.app ?? "examples/tv-reference");
ensureAppLinks(app.dir);
const child = spawn(
  process.execPath,
  [
    join(repositoryRoot, "bin/react-native-roku.mjs"),
    "dev",
    ...(values.profile ? [`--profile=${values.profile}`] : []),
  ],
  { cwd: app.dir, stdio: "inherit" },
);

// Renderer source changes: ask the app's server to rebuild by touching the entry it already watches.
const entry = join(app.dir, app.config.entry ?? "src/App.tsx");
let timer;
const watcher = existsSync(entry)
  ? watch(join(repositoryRoot, "src"), { recursive: true }, (_event, name) => {
      if (!name || /\.test\.[cm]?[jt]sx?$|\.d\.ts$/.test(name)) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        const now = new Date();
        utimesSync(entry, now, now);
      }, 200);
    })
  : null;

child.on("exit", (code, signal) => {
  watcher?.close();
  process.exit(code ?? (signal ? 1 : 0));
});
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
