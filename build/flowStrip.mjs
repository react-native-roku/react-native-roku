import { createRequire } from "node:module";
import { basename } from "node:path";
import { cacheKey } from "./buildCache.mjs";

const require = createRequire(import.meta.url);

/**
 * Flow type annotations in JavaScript files, which React Native libraries
 * publish and Metro's Babel preset strips. esbuild reads TypeScript but not
 * Flow, so a file that declares itself Flow (a `@flow` comment before its first
 * statement) is stripped here with Babel's Flow parser. Babel is already a
 * dependency of this package (the SDK build uses it). Files without the pragma
 * are not touched, which keeps the build fast. JSX needs no Babel: esbuild reads
 * it from `.js` files once the build asks for the `jsx` loader.
 */
const leadingComments = /^(?:\s|\/\/[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*/;

/** True when the file's leading comments carry a `@flow` pragma (`@noflow` does not count). */
export function hasFlowPragma(source) {
  return /@flow\b/.test(leadingComments.exec(source)[0]);
}

function plugin() {
  return {
    name: "react-native-roku-strip-flow",
    visitor: {
      Flow(path) {
        if (path.isTypeCastExpression()) {
          path.replaceWith(path.node.expression);
          return;
        }
        if (path.isEnumDeclaration())
          throw path.buildCodeFrameError(
            "Flow enums have runtime values, which this build cannot strip. Compile the library with Babel or ask its maintainer for a plain JavaScript build.",
          );
        path.remove();
      },
      ImportDeclaration(path) {
        const { specifiers } = path.node;
        if (
          specifiers.length &&
          specifiers.every((item) => item.importKind === "type" || item.importKind === "typeof")
        )
          path.remove();
      },
      Class(path) {
        path.node.implements = null;
        for (const child of path.get("body.body")) {
          if (!child.isClassProperty() && !child.isClassPrivateProperty()) continue;
          const typed = Boolean(child.node.typeAnnotation);
          child.node.typeAnnotation = null;
          child.node.variance = null;
          if (child.node.declare || (typed && !child.node.value)) child.remove();
        }
      },
      Function(path) {
        for (const param of path.node.params) {
          param.optional = false;
          if (param.type === "AssignmentPattern") param.left.optional = false;
        }
        path.node.predicate = null;
      },
      AssignmentPattern({ node }) {
        node.left.optional = false;
      },
    },
  };
}

/** The file's JavaScript with its Flow types removed. JSX is left for esbuild. */
export function stripFlow(source, file) {
  const { transformSync } = require("@babel/core");
  return transformSync(source, {
    filename: file,
    babelrc: false,
    configFile: false,
    sourceType: "unambiguous",
    compact: false,
    sourceMaps: "inline",
    sourceFileName: basename(file),
    parserOpts: { plugins: ["jsx", ["flow", { all: false }]] },
    plugins: [plugin],
  }).code;
}

let babelVersion;
/** `stripFlow` through a build cache: the key covers the file's bytes and Babel's version. */
export function stripFlowCached(source, file, cache) {
  babelVersion ??= require("@babel/core/package.json").version;
  const key = cacheKey("flow-strip/1", babelVersion, source);
  const hit = cache?.get(key);
  if (hit) return hit.toString("utf8");
  const code = stripFlow(source, file);
  cache?.put(key, code);
  return code;
}
