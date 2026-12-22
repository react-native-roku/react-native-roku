// Inspect the consumer's actual import namespace. Type-only re-exports must
// never be mistaken for JavaScript values, even when the source is a class.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";
const ts = createRequire(resolve("renderer/package.json"))("@typescript/typescript6");
export function checkAPIs(root) {
  const req = createRequire(resolve(root, "package.json"));
  const { library } = req("react-native-roku/build/project").prepareLibraryBindings(root);
  const projects = [...library.packages].sort();
  assert.equal(projects.length, 25);
  const entries = new Map(library.entries);
  const options = ts.parseJsonConfigFileContent(
    {
      extends: "./node_modules/react-native-roku/tsconfig.consumer.json",
      compilerOptions: { types: ["react"] },
    },
    ts.sys,
    root,
  ).options;
  const names = [...new Set([...projects, ...entries.keys()])];
  const probe = resolve(root, "public-names.ts");
  const importsByName = names.map((name, i) => `import * as api${i} from "${name}";`);
  // These are values the host can observe, including a mounted hook and ref.
  const api = (name) => "api" + names.indexOf(name);
  const files = api("expo-file-system"),
    router = api("expo-router");
  writeFileSync(
    probe,
    [
      ...importsByName,
      `
type HostMembers = {
  router: typeof ${router}.router;
  hook: ReturnType<typeof ${router}.useRouter>;
  FileMode: typeof ${files}.FileMode;
  File: typeof ${files}.File;
  filePrototype: ${files}.File;
  Animated: typeof ${api("react-native-reanimated")}.default;
  video: ${api("react-native-video")}.RokuVideoRef;
};`,
    ].join("\n"),
  );
  const runtime = names.map((name) => {
    if (entries.has(name)) return entries.get(name);
    const dir = resolve(root, "node_modules", name);
    const pkg = JSON.parse(readFileSync(resolve(dir, "package.json")));
    return typeof pkg["react-native"] === "string"
      ? resolve(dir, pkg["react-native"])
      : req.resolve(name);
  });
  const program = ts.createProgram([probe, ...runtime], { ...options, allowJs: true });
  const checker = program.getTypeChecker(),
    source = program.getSourceFile(probe);
  const contracts = checker.getTypeAtLocation(source.statements[names.length]);
  const members = {};
  for (const symbol of contracts.getProperties()) {
    const type = checker.getTypeOfSymbolAtLocation(symbol, source);
    const keys = type
      .getProperties()
      .filter(
        (member) =>
          !(member.flags & ts.SymbolFlags.Optional) &&
          !(member.declarations ?? []).some(
            (d) =>
              ts.getCombinedModifierFlags(d) &
              (ts.ModifierFlags.Private | ts.ModifierFlags.Protected),
          ),
      );
    assert.ok(
      keys.length || symbol.name === "File",
      "Missing member declarations for " + symbol.name,
    );
    assert.ok(!(type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)), symbol.name);
    members[symbol.name] = keys.map((key) => key.name);
  }
  assert.equal(Object.keys(members).length, 7);
  writeFileSync(resolve(root, "host-members.json"), JSON.stringify(members));
  const imports = [];
  let failed = false,
    count = 0;
  for (const [i, name] of names.entries()) {
    const identifier = source.statements[i].importClause.namedBindings.name;
    const namespace = checker.getTypeAtLocation(identifier);
    const file = program.getSourceFile(runtime[i]);
    const symbol = file && checker.getSymbolAtLocation(file);
    if ((!symbol && name !== "react-native-css-interop") || namespace.flags & ts.TypeFlags.Any) {
      console.error("Missing public module", name, !!symbol);
      failed = true;
      continue;
    }
    const actual =
      name === "react-native-css-interop"
        ? commonJSExports(runtime[i])
        : new Set(
            checker
              .getExportsOfModule(symbol)
              .filter((s) => {
                if (checker.getTypeOnlyAliasDeclaration(s)) return false;
                const origin = s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s;
                return !!(origin.flags & ts.SymbolFlags.Value) && !!origin.valueDeclaration;
              })
              .map((s) => s.name),
          );
    const declared = namespace
      .getProperties()
      .filter((s) => !checker.getTypeOnlyAliasDeclaration(s))
      .map((s) => s.name);
    const missing = declared.filter((key) => !actual.has(key));
    if (missing.length) {
      console.error(name, "missing", missing.join(", "));
      failed = true;
    }
    for (const key of declared)
      imports.push(`export { ${key} as value${count++} } from ${JSON.stringify(name)};`);
  }
  assert.ok(!failed, "Public declarations and packed JavaScript disagree");
  console.log(
    "Checked",
    projects.length,
    "package roots,",
    names.length - projects.length,
    "subpaths and",
    count,
    "value exports",
  );
  return imports;
}

// The CSS Interop package publishes CommonJS compiled by TypeScript.
function commonJSExports(file) {
  const source = readFileSync(file, "utf8");
  const values = new Set([...source.matchAll(/\bexports\.(\w+)\s*=/g)].map((m) => m[1]));
  for (const [, path] of source.matchAll(/__exportStar\(require\("([.][^"]+)"\), exports\)/g)) {
    for (const value of commonJSExports(createRequire(file).resolve(path))) values.add(value);
  }
  return values;
}
