// Node only. Run trusted library source through the same discovery code as a channel.
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { buildSync } from "esbuild";
import { prepareLibraryBindings } from "../project.mjs";
import { resolveAdapter } from "../index.mjs";
import entries from "../bindingImports.json" with { type: "json" };

const require = createRequire(import.meta.url);

export function loadBinding(directory = process.cwd()) {
  const root = realpathSync(directory);
  const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
  if (!/^(@[a-zA-Z0-9._-]+\/)?[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(pkg.name ?? ""))
    throw new Error("Expected a named package in " + root);
  const app = mkdtempSync(resolve(tmpdir(), "roku-binding-"));
  try {
    const link = resolve(app, "node_modules", pkg.name);
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(root, link, "junction");
    writeFileSync(
      resolve(app, "package.json"),
      JSON.stringify({ dependencies: { [pkg.name]: pkg.version ?? "*" } }),
    );
    const { library } = prepareLibraryBindings(app);
    // Discovery follows dependencies and records absent modules too. Only
    // execute factories supplied by the package the caller asked to test.
    const own = (record) => record.package === pkg.name && !record.absent;
    const modules = library.modules.filter(own);
    const components = library.components.filter(own);
    const bindings = [...modules, ...components];
    if (!bindings.length) throw new Error("No native factories declared by " + pkg.name);
    const outfile = resolve(app, "factories.cjs");
    const contents = bindings
      .map(
        ({ file }, index) =>
          "export { default as factory" +
          index +
          " } from " +
          JSON.stringify(realpathSync(file)) +
          ";",
      )
      .join("\n");
    // A bundled copy of React would have a separate hook dispatcher.
    const react = dirname(require.resolve("react/package.json"));
    buildSync({
      stdin: { contents, resolveDir: root },
      bundle: true,
      platform: "node",
      format: "cjs",
      outfile,
      jsx: "automatic",
      tsconfigRaw: {},
      external: [react],
      alias: {
        "react-native": resolveAdapter("react-native"),
        react,
        ...Object.fromEntries(entries.map((entry) => [entry, require.resolve(entry)])),
      },
      define: { __DEV__: "false" },
    });
    const compiled = require(outfile);
    delete require.cache[outfile];
    const factories = (records) =>
      Object.fromEntries(
        records.map((record) => {
          const factory = compiled["factory" + bindings.indexOf(record)];
          if (typeof factory !== "function")
            throw new TypeError(record.name + " must export a default factory");
          return [record.name, factory];
        }),
      );
    return {
      modules: factories(modules),
      components: factories(components),
      warnings: library.warnings,
    };
  } finally {
    rmSync(app, { recursive: true, force: true });
  }
}
