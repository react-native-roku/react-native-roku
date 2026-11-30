// Start the browser preview (the development server) for an app in this checkout.
//
//   pnpm lab:dev --app=examples/tv-reference
//
// It links the app to this checkout's dependencies, then runs the package CLI's
// `dev` command from the app directory, so saving a file under the app's src
// rebuilds and reloads the page at http://127.0.0.1:9389.
import { spawn } from "node:child_process";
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
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
