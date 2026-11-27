import { spawnSync } from "node:child_process";
import { cpSync, existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { declarationTarget } from "../build/release.mjs";

const projectRoot = fileURLToPath(new URL("../", import.meta.url));
const walk = (directory) =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(resolve(directory, entry.name)) : [resolve(directory, entry.name)],
  );

/**
 * Emit the declaration files that the `types` export conditions point at.
 * Bundlers and the SDK keep compiling the TypeScript source; consumers'
 * compilers read these declarations instead of type-checking the source.
 */
export function buildDeclarations(root = projectRoot) {
  const output = resolve(root, "dist/types");
  rmSync(output, { recursive: true, force: true });
  // The SDK program also emits the shared modules it imports. Run it first so
  // the main program rewrites those files with the React frontend settings.
  for (const project of ["tsconfig.sdk-declarations.json", "tsconfig.declarations.json"]) {
    const result = spawnSync(
      resolve(root, "node_modules/.bin/tsc"),
      ["-p", resolve(root, project)],
      { cwd: root, encoding: "utf8" },
    );
    if (result.error) throw result.error;
    if (result.status !== 0)
      throw Error(`Declaration build failed for ${project}\n${result.stdout}${result.stderr}`);
  }
  // Authored .mjs modules have hand-written declarations next to them.
  const source = resolve(root, "src");
  for (const file of walk(source))
    if (/\.d\.[cm]?ts$/.test(file) && !file.endsWith(".xml.d.ts"))
      cpSync(file, resolve(output, relative(source, file)));
  const manifest = JSON.parse(readFileSync(resolve(root, "package.json")));
  const missing = Object.values(manifest.exports)
    .map((target) => (typeof target === "string" ? declarationTarget(target) : target.types))
    .filter((path) => path && !existsSync(resolve(root, path)));
  if (missing.length) throw Error(`Declarations missing for exports: ${missing.join(", ")}`);
  return {
    directory: output,
    files: walk(output).filter((file) => /\.d\.[cm]?ts$/.test(file)).length,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  console.log(JSON.stringify(buildDeclarations()));
