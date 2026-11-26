const assert = require("node:assert/strict");
const { readFileSync, writeFileSync } = require("node:fs");
const { createRequire } = require("node:module");
const { resolve, join } = require("node:path");

const args = process.argv.slice(2);
assert.equal(
  args.length,
  3,
  "Use compiler-probe.cjs PRIMITIVES.ts LOCKED_REACT_FIXTURE OUTPUT_DIR",
);
const [sourceFile, fixture, output] = args.map((path) => resolve(path));
const locked = createRequire(join(fixture, "package.json"));
const { transformSync } = locked("@babel/core");
const compiler = locked("babel-plugin-react-compiler");
assert.equal(locked("babel-plugin-react-compiler/package.json").version, "1.0.0");
const source = readFileSync(sourceFile, "utf8");

function compile(label, text, compilationMode) {
  const events = [];
  const result = transformSync(text, {
    filename: sourceFile,
    configFile: false,
    babelrc: false,
    parserOpts: { plugins: ["typescript"] },
    plugins: [
      [
        compiler,
        { target: "19", compilationMode, logger: { logEvent: (_, event) => events.push(event) } },
      ],
    ],
  });
  writeFileSync(join(output, `${label}-emitted.ts`), result.code + "\n", { flag: "wx" });
  writeFileSync(join(output, `${label}-events.json`), JSON.stringify(events, null, 2) + "\n", {
    flag: "wx",
  });
  return { code: result.code, events };
}

const pressable = "export function Pressable(props: PressableProps) {";
assert.equal(source.split(pressable).length, 2);
compile("pressable-inferred", source, "infer");
compile(
  "pressable-explicit",
  source.replace(pressable, pressable + '\n  "use memo";'),
  "annotation",
);

const identity = source.match(/function useNativeIdentity\([\s\S]+?\n}\n/)[0];
const signature = identity.slice(0, identity.indexOf(" {") + 2);
const result = compile(
  "identity",
  identity.replace(signature, signature + '\n  "use memo";'),
  "annotation",
);
assert(
  result.events.some(({ kind }) => kind === "CompileSuccess"),
  "Identity helper did not compile",
);
const generatedImport = 'import { c as _c } from "react/compiler-runtime";';
const emittedSignature = "function useNativeIdentity(host, nativeID, ref) {";
assert(result.code.includes(generatedImport) && result.code.includes(emittedSignature));
const typedSignature = signature
  .replace("useNativeIdentity(", "usePressableIdentity(")
  .replace(") {", "): ReturnType<typeof useNativeIdentity> {");
const helper = result.code
  .replace(generatedImport + "\n", "")
  .replace(emittedSignature, typedSignature);
const identityCall = "const identity = useNativeIdentity(host, props.nativeID, props.ref ?? null);";
assert.equal(source.split(identityCall).length, 2);
const trial = source
  .replace("function primitiveStyle(", `${helper}\n\nfunction primitiveStyle(`)
  .replace(identityCall, identityCall.replace("useNativeIdentity(", "usePressableIdentity("));
writeFileSync(
  join(output, "primitives-identity-trial.ts"),
  `// @ts-expect-error React Compiler emits this runtime binding without public types.\n${generatedImport}\n${trial}`,
  { flag: "wx" },
);
