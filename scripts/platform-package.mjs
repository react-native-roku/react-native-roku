// Build the published tree from the runtime graph. Source-only adapter fixtures
// stay available to migration tests without becoming public imports.
import {
  cpSync,
  existsSync,
  globSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, relative, resolve } from "node:path";
import ts from "@typescript/typescript6";

export function preparePlatformPackage(root) {
  const read = (file) => JSON.parse(readFileSync(resolve(root, file), "utf8"));
  const pkg = read("package.json");
  const out = resolve(root, "dist/platform");
  if (pkg.publishConfig.directory !== "dist/platform")
    throw Error("Unexpected platform package directory");
  // The checked-in manifest, API catalog and registry are the public contract.
  const api = read("compatibility/public-api.json");
  if (
    Object.keys(read("compatibility/registry.json").modules).join() !== "react-native" ||
    Object.keys(api.exports).sort().join() !== Object.keys(pkg.exports).sort().join()
  )
    throw Error("Platform manifest and ledgers disagree");
  delete pkg.publishConfig.directory;
  delete pkg.scripts;
  const files = new Set(
    globSync("src/**/*", { cwd: root, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => relative(root, resolve(f.parentPath, f.name))),
  );
  const live = new Set();
  for (const value of Object.values(pkg.exports)) {
    const file = (value.default ?? value).replace(/^\.\//, "");
    if (file.startsWith("src/")) live.add(file);
  }
  // Bundler-selected entry points that have no static import in a consumer.
  for (const file of files)
    if (
      /^src\/(?:node\/|direct\/(?:index|reconciler|bundledFontMetrics)\.|react-native\/(?:privateImports\/|compiler)|layout\/(?:nativeNodeFields|yogaAssembly)|graphics\/textRasterGeometry|types\/)/.test(
        file,
      ) &&
      !/[.](?:test|spec|fixture)[.]/.test(file)
    )
      live.add(file);
  for (const file of live) {
    if (!files.has(file)) throw Error("Missing platform source " + file);
    if (!/\.[cm]?[jt]sx?$/.test(file)) continue;
    const source = readFileSync(resolve(root, file), "utf8");
    const imports = ts.preProcessFile(source, true, true).importedFiles;
    for (const { fileName } of imports) {
      if (!fileName.startsWith(".")) continue;
      const base = relative(root, resolve(root, dirname(file), fileName));
      const found = ["", ".ts", ".tsx", ".mjs", ".js", ".json", "/index.ts", "/index.tsx", ".d.ts"]
        .map((s) => base + s)
        .find((f) => files.has(f));
      if (found) live.add(found);
    }
  }
  for (const file of live)
    if (
      /^src\/(?:compatibility\/(?:legacy|image\.|crypto\.)|navigation\/(?:RouterStore|expoRouter)|animation\/(?:reanimated|worklets)\.|media\/reactNativeVideo\.|builtInModules\/)/.test(
        file,
      )
    )
      throw Error("Retired library reached from platform: " + file);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const copy = (file, filter) =>
    cpSync(resolve(root, file), resolve(out, file), { recursive: true, filter });
  copy("src/services/vendor/intlEnglish/LICENSE.md");
  for (const file of pkg.files) {
    if (file === "src" || file === "dist/types") continue;
    if (existsSync(resolve(root, file)))
      copy(
        file,
        (path) => !/[.](?:test|spec)[.]/.test(path) && path !== resolve(root, "build/brand"),
      );
  }
  for (const file of live) {
    copy(file);
    if (file.endsWith(".mjs")) {
      const declaration = file.slice(0, -4) + ".d.mts";
      if (existsSync(resolve(root, declaration))) copy(declaration);
    }
    const types = file
      .replace(/^src\//, "dist/types/")
      .replace(/(?<!\.d)\.tsx?$/, ".d.ts")
      .replace(/\.mjs$/, ".d.mts");
    for (const path of [types, types + ".map"]) if (existsSync(resolve(root, path))) copy(path);
  }
  for (const [key, target] of Object.entries(pkg.exports)) {
    for (const file of typeof target === "string" ? [target] : Object.values(target)) {
      if (file !== "./package.json" && !existsSync(resolve(out, file)))
        throw Error("Missing " + key + " target " + file);
    }
  }
  const write = (file, value) =>
    writeFileSync(resolve(out, file), JSON.stringify(value, null, 2) + "\n");
  write("package.json", pkg);
  console.error(
    "Platform package:",
    live.size,
    "sources,",
    Object.keys(pkg.exports).length,
    "exports",
  );
}
