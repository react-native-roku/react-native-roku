import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { build } from "esbuild";
import { rokuPlugin } from "./esbuild.mjs";
import { packageRoot } from "./index.mjs";
const { withRoku } = createRequire(import.meta.url)("./metro.cjs");

test("both bundlers observe spatial focus only in an opt-in Roku build and retain its actual public exports", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "roku-spatial-lab-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const modules = join(root, "node_modules");
  mkdirSync(modules);
  symlinkSync(resolve(packageRoot, "node_modules/react"), join(modules, "react"), "dir");
  const upstream = join(root, "app-lib.ts");
  writeFileSync(
    upstream,
    'export const intact="original-api";export const SpatialNavigationFocusableView=()=>null;',
  );
  const entry = join(root, "app.ts");
  writeFileSync(
    entry,
    'export {intact,SpatialNavigationFocusableView} from "react-tv-space-navigation";',
  );
  writeFileSync(
    join(root, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: { paths: { "react-tv-space-navigation": ["./app-lib.ts"] } },
    }),
  );
  for (const enabled of [false, true]) {
    writeFileSync(
      join(root, "roku.config.json"),
      JSON.stringify(enabled ? { labFocus: "spatial-navigation" } : {}),
    );
    const bundled = await build({
      entryPoints: [entry],
      bundle: true,
      write: false,
      metafile: true,
      plugins: [rokuPlugin({ root })],
      logLevel: "silent",
    });
    assert.ok(bundled.outputFiles[0].text.includes("original-api"));
    assert.equal(
      Object.keys(bundled.metafile.inputs).some((path) => path.includes("withLabSpatialFocus")),
      enabled,
    );
    const metro = withRoku({
      projectRoot: root,
      resolver: { resolveRequest: () => ({ type: "sourceFile", filePath: upstream }) },
    });
    const resolveFor = (platform) =>
      metro.resolver.resolveRequest(
        { originModulePath: entry },
        "react-tv-space-navigation",
        platform,
      ).filePath;
    assert.equal(resolveFor("android"), upstream);
    const target = resolveFor("roku");
    if (enabled)
      assert.ok(readFileSync(target, "utf8").includes("export * from " + JSON.stringify(upstream)));
    else assert.equal(target, upstream);
  }
});
