// Writes src/layout/yogaAssembly.inlined.mjs from the vendored Yoga build,
// src/layout/yogaAssembly.mjs, with the same layouts and fewer calls.
//
//   node scripts/derive-yoga.mjs          write the file
//   node scripts/derive-yoga.mjs --check  fail when the file is out of date
//
// Roku runs Hermes as an interpreter, where a function call costs far more
// than the work in these: wasm2js reinterprets float bits through one-line
// helpers that write and read a scratch typed array, and wraps constants in
// Math.fround on every call. A fresh layout of a 323-node settings screen made
// about 440,000 such calls. This replaces each helper call with the same typed
// array access, a float32 NaN test through the scratch array with x != x, and
// Math.fround of a constant or of NaN with its value. The allocator also tries
// a second free region before skipping a size bucket in the Direct engine.
// The layout tests compare the two builds tree by tree.
//
// Hermes also compiles a function on its first call and copies the bindings of every
// function scope around it, and the vendored file nests its 260 asm functions inside
// one function, with a JavaScript embind layer that registers about 100 methods when
// the module loads. scripts/yogaFlatten.mjs makes the asm functions module-level
// declarations and replaces embind with classes that call the asm functions directly.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { transformSync, types as t } from "@babel/core";
import { packageRoot } from "../build/index.mjs";
import { flattenYoga } from "./yogaFlatten.mjs";

export const yogaSource = "src/layout/yogaAssembly.mjs";
export const yogaDerived = "src/layout/yogaAssembly.inlined.mjs";

// Stable names for the scratch views (`s`, `t`, `u` in the build), since the
// layout functions reuse those letters for their own locals.
const views = { s: "$rnrI32", t: "$rnrF32", u: "$rnrF64" };
const access = (view, index) => t.memberExpression(t.identifier(views[view]), index, true);
// Each helper and the expression it becomes.
const helpers = {
  v: { arity: 1, inline: ([index]) => access("s", index) },
  D: { arity: 0, inline: () => access("t", t.numericLiteral(2)) },
  z: { arity: 0, inline: () => access("u", t.numericLiteral(0)) },
  x: {
    arity: 2,
    setter: true,
    inline: ([index, value]) => t.assignmentExpression("=", access("s", index), value),
  },
  C: {
    arity: 1,
    setter: true,
    inline: ([value]) => t.assignmentExpression("=", access("t", t.numericLiteral(2)), value),
  },
  A: {
    arity: 1,
    setter: true,
    inline: ([value]) => t.assignmentExpression("=", access("u", t.numericLiteral(0)), value),
  },
};

/** True when the call's value is not used: a setter returns undefined. */
function discarded(path) {
  const parent = path.parentPath;
  if (parent.isExpressionStatement()) return true;
  if (parent.isSequenceExpression())
    return parent.node.expressions.at(-1) !== path.node || discarded(parent);
  return false;
}

/** The variable's initializer when `name` is bound by `var name = init` here. */
function initializer(path, name) {
  const binding = path.scope.getBinding(name);
  return binding?.path.isVariableDeclarator() ? binding.path.node.init : undefined;
}

function compactEdgeLookups(source) {
  // Yoga's compact values reserve three NaN words for 0%, 0pt and auto.
  // The canonical undefined word is common in boxes with no edge style.
  const defined = `value!==0x7fc00000&&((value&0x7fffffff)<=0x7f800000||
    value===0x7f80f0f0||value===0x7f8f0f0f||value===0x7faaaaaa)`;
  const layouts = [
    { signature: "hb(a,b,c)", addresses: ["a+(b<<2)", "a+28", "a+32"], fallback: "c" },
    {
      signature: "ib(a,b,c,d)",
      addresses: ["a+(b<<2)", "a+(c<<2)", "a+24", "a+32"],
      fallback: "d",
    },
  ];
  for (const { signature, addresses, fallback } of layouts) {
    const opening = `function ${signature}{var `;
    const closing = "return b}";
    if (source.split(opening).length !== 2) throw Error("The Yoga edge lookup changed shape");
    const start = source.indexOf(opening);
    const end = source.indexOf(closing, start) + closing.length;
    if (end <= start || source.slice(start, end).includes("function ", opening.length))
      throw Error("The Yoga edge lookup changed shape");
    const reads = addresses.map(
      (address) => `value=J[(${address})>>2];if(${defined})return value;`,
    );
    const replacement = `${opening}value;${reads.join("")}return ${fallback};}`;
    source = source.slice(0, start) + replacement + source.slice(end);
  }
  return source;
}

function skipDefaultEdges(source) {
  const edges = [
    ["Qa(a,b,c)", 1],
    ["Ta(a,b,c)", 1],
    ["Va(a,b,c)", 2],
    ["Ua(a,b,c)", 2],
    ["Ra(a,b)", 4],
    ["Sa(a,b)", 4],
  ];
  for (const [helper, mask] of edges) {
    const opening = `function ${helper}{var `;
    if (source.split(opening).length !== 2) throw Error("The Yoga edge helper changed shape");
    source = source.replace(
      opening,
      `function ${helper}{RNR_DIRECT:if($rnrDefaultEdges[a>>>5]&${mask})return 0;var `,
    );
  }
  return source;
}

// An undefined maximum cannot change either the proposed size or the measure mode.
// The two margin readers use fc to unpack a value and unit. When the compact
// margin is the canonical undefined word the result is the same NaN and unit 0.
function skipUnsetLengths(source) {
  const maximum = "h=N[g+216>>2];a:{b:{g=J[g+216>>2];";
  const margin = "fc(a,d);}";
  if (source.split(maximum).length !== 2 || source.split(margin).length !== 3)
    throw Error("The Yoga length readers changed shape");
  return source
    .replace(maximum, "if(J[g+216>>2]===0x7fc00000)return;" + maximum)
    .replaceAll(margin, "if(d===0x7fc00000){J[a>>2]=d;J[a+4>>2]=0;}else fc(a,d);}");
}

export function deriveYoga(source) {
  const stats = { nanTests: 0, helpers: 0, constants: 0 };
  for (const name of Object.values(views))
    if (source.includes(name)) throw Error(`${name} is already used in the Yoga build`);
  // The vendored emmalloc tries the first region b with Ib, then moves on to the
  // next bucket. Try b's next pointer (+8) once unless it is the bucket head f.
  // A failed Ib call leaves the free-list links intact.
  const firstRegion = "b=J[c+5976>>2];f=c+5968|0;e:{if((b|0)!=(f|0)){e=Ib(b,h,a);if(e){break a}";
  const rotateRegion = "e=J[b+4>>2];";
  const stockSearch = firstRegion + rotateRegion;
  if (source.split(stockSearch).length !== 2) throw Error("The Yoga allocator changed shape");
  // Apply Ib's aligned payload limit before calling it on the second region.
  const fitsRegion = "(((e+4+h|0)-1&0-h)+a>>>0)<=((J[e>>2]+e|0)-4>>>0)";
  const retryRegion = `RNR_DIRECT:{e=J[b+8>>2];if((e|0)!=(f|0)&&${fitsRegion}){e=Ib(e,h,a);if(e){break a}}}`;
  const retrySearch = compactEdgeLookups(source).replace(
    stockSearch,
    firstRegion + retryRegion + rotateRegion,
  );
  // ((C(a),v(2))&2147483647)>>>0 > 2139095040 is a float32 NaN test of a.
  const measureEntry = "function Yb(a,b,c,d,e,f,g,h,i,j,k,l,m,n){";
  const boundEntry = "function Wa(a,b,c,d){";
  if (
    source.split(measureEntry).length !== 2 ||
    source.split(boundEntry).length !== 2 ||
    !source.includes("N[a+516>>2]") ||
    !source.includes("N[a+520>>2]")
  )
    throw Error("The Yoga intrinsic measurement entry changed shape");
  const knownCellMeasure = `
    RNR_DIRECT:if(!i&&((e|0)===2||(f|0)===2)&&(e|0)!==0&&(f|0)!==0&&$rnrKnownYogaSizes?.size){
      const $rnrSize=$rnrKnownYogaSizes.get(a);
      if($rnrSize&&b>=$rnrSize.width&&c>=$rnrSize.height){
        N[a+516>>2]=(e|0)===2?$rnrSize.width:b;
        N[a+520>>2]=(f|0)===2?$rnrSize.height:c;
        return;
      }
    }`;
  const withKnownMeasure = skipDefaultEdges(retrySearch)
    .replace(measureEntry, measureEntry + knownCellMeasure)
    // Unset min and max compact values leave the offered size unchanged.
    // The reversed directions use the same dimension slot as their axes.
    .replace(
      boundEntry,
      `${boundEntry}
      const $rnrBoundAxis=a+((b>>>0)<=1?4:0);
      if(J[$rnrBoundAxis+208>>2]===0x7fc00000&&J[$rnrBoundAxis+216>>2]===0x7fc00000)return c;`,
    );
  const code = withKnownMeasure.replace(
    /\(\(C\(([A-Za-z_$][\w$]*)\),v\(2\)\)&2147483647\)>>>0(<=|>)2139095040/g,
    (_, name, operator) => {
      stats.nanTests++;
      return operator === ">" ? `(${name}!=${name})` : `(${name}==${name})`;
    },
  );
  let declared = false;
  const result = transformSync(code, {
    babelrc: false,
    configFile: false,
    sourceType: "module",
    generatorOpts: { compact: true, comments: true, jsescOption: { minimal: true } },
    plugins: [
      () => ({
        visitor: {
          VariableDeclaration(path) {
            // var u=new Float64Array(r) is the last scratch view; alias all three after it.
            const [only, ...rest] = path.node.declarations;
            if (
              declared ||
              rest.length ||
              !t.isIdentifier(only.id, { name: "u" }) ||
              !t.isNewExpression(only.init) ||
              !t.isIdentifier(only.init.callee, { name: "Float64Array" })
            )
              return;
            declared = true;
            path.insertAfter(
              t.variableDeclaration(
                "var",
                Object.entries(views).map(([view, alias]) =>
                  t.variableDeclarator(t.identifier(alias), t.identifier(view)),
                ),
              ),
            );
          },
          CallExpression(path) {
            const { callee, arguments: args } = path.node;
            if (!t.isIdentifier(callee)) return;
            if (callee.name === "Q" && args.length === 1) {
              const fround = initializer(path, "Q");
              if (
                !t.isMemberExpression(fround) ||
                !t.isIdentifier(fround.object, { name: "Math" }) ||
                !t.isIdentifier(fround.property, { name: "fround" })
              )
                return;
              const [arg] = args;
              if (
                t.isIdentifier(arg) &&
                t.isIdentifier(initializer(path, arg.name), { name: "NaN" })
              ) {
                stats.constants++;
                path.replaceWith(arg);
                return;
              }
              const value = t.isNumericLiteral(arg)
                ? arg.value
                : t.isUnaryExpression(arg, { operator: "-" }) && t.isNumericLiteral(arg.argument)
                  ? -arg.argument.value
                  : undefined;
              if (value === undefined) return;
              const rounded = Math.fround(value);
              if (Object.is(rounded, -0)) return;
              stats.constants++;
              path.replaceWith(
                rounded < 0
                  ? t.unaryExpression("-", t.numericLiteral(-rounded))
                  : t.numericLiteral(rounded),
              );
              return;
            }
            const helper = helpers[callee.name];
            if (!helper || args.length !== helper.arity) return;
            // Only the build's own helper, declared beside the scratch views.
            const binding = path.scope.getBinding(callee.name);
            if (
              !binding?.path.isFunctionDeclaration() ||
              !["s", "t", "u"].every((view) => binding.scope.hasOwnBinding(view))
            )
              return;
            if (helper.setter && !discarded(path)) return;
            stats.helpers++;
            path.replaceWith(helper.inline(args));
          },
        },
      }),
    ],
  });
  if (!declared) throw Error("The Yoga build's scratch views were not found");
  if (stats.nanTests !== 4 || stats.helpers < 140 || stats.constants < 380)
    throw Error(`The Yoga build changed shape: ${JSON.stringify(stats)}`);
  const header = `// Generated by scripts/derive-yoga.mjs from yogaAssembly.mjs; do not edit.
// Yoga 2.0.1 asm.js with float-bit helpers inlined, constant Math.fround calls
// folded, compact edge lookups on integer words, shortcuts for default Direct
// edges and eligible horizontal cells, and a bounded Direct allocator retry.
// The asm functions are module-level declarations and the embind layer is replaced
// by direct calls to the methods src/layout/yoga.ts uses. The module holds one
// instance: loadYoga starts a fresh one and the previous one stops working.
// yogaAssemblyInlined.test.ts checks that it lays out trees exactly as the
// vendored file does.
`;
  return { code: header + flattenYoga(skipUnsetLengths(result.code), source) + "\n", stats };
}

if (import.meta.main) {
  const source = readFileSync(resolve(packageRoot, yogaSource), "utf8");
  const { code, stats } = deriveYoga(source);
  const target = resolve(packageRoot, yogaDerived);
  if (process.argv.includes("--check")) {
    if (readFileSync(target, "utf8") !== code) {
      console.error(`${yogaDerived} is out of date; run node scripts/derive-yoga.mjs`);
      process.exitCode = 1;
    }
  } else {
    writeFileSync(target, code);
    console.log(`Wrote ${yogaDerived}: ${JSON.stringify(stats)}`);
  }
}
