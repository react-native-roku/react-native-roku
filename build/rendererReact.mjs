import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const runtime = createRequire(import.meta.url);

/** All Roku imports of React and its JSX runtimes must share the reconciler's instance. */
export function reactResolver(root) {
  const app = createRequire(resolve(root, "package.json"));
  let renderer = false;
  try {
    renderer =
      JSON.parse(readFileSync(resolve(root, "roku.config.json"), "utf8")).rendererReact === true;
  } catch {
    // readRokuConfig owns malformed configuration diagnostics. Metro also serves non-Roku targets.
  }
  return (name) =>
    renderer
      ? runtime.resolve("rnr-renderer-react" + name.slice("react".length))
      : app.resolve(name);
}
