import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  createVisitor,
  isDottedGetExpression,
  isFunctionStatement,
  isVariableExpression,
  ParseMode,
  Parser,
  WalkMode,
} from "brighterscript";

function rasterMethods(source) {
  const parsed = Parser.parse(source, { mode: ParseMode.BrightScript });
  assert.equal(parsed.diagnostics.length, 0, "Native raster source must parse as BrightScript");
  const methods = new Map();
  for (const statement of parsed.ast.statements.filter(isFunctionStatement)) {
    const calls = [];
    statement.func.body.walk(
      createVisitor({
        CallExpression({ callee }) {
          const member = isDottedGetExpression(callee);
          if (member || isVariableExpression(callee))
            calls.push({ name: callee.name.text.toLowerCase(), member });
        },
      }),
      { walkMode: WalkMode.visitAllRecursive },
    );
    methods.set(statement.name.text.toLowerCase(), calls);
  }
  return methods;
}

function countCalls(methods, calls, predicate, active = new Set()) {
  let count = 0;
  for (const call of calls) {
    if (predicate(call)) count++;
    const body = !call.member && methods.get(call.name);
    if (body) {
      assert.ok(!active.has(call.name), `Recursive native raster path at ${call.name}`);
      active.add(call.name);
      count += countCalls(methods, body, predicate, active);
      active.delete(call.name);
    }
  }
  return count;
}

export function describeNativeRasterCosts(workerSource, bridgeSource) {
  const worker = rasterMethods(workerSource);
  const bridge = rasterMethods(bridgeSource);
  const prepare = worker.get("preparetextrun");
  const reply = bridge.get("onreply");
  assert.ok(prepare && reply, "Expected the native raster font and reply paths");
  // On a valid run every family interface check after getFamilies precedes
  // the first getFont. Checks on malformed inputs leave this path early.
  const getFamilies = prepare.findIndex((call) => call.member && call.name === "getfamilies");
  const getFont = prepare.findIndex((call) => call.member && call.name === "getfont");
  assert.ok(getFamilies >= 0 && getFont > getFamilies, "Expected native raster family validation");
  return {
    interfacesPerRun: countCalls(
      worker,
      prepare.slice(getFamilies + 1, getFont),
      ({ name, member }) => !member && name === "getinterface",
    ),
    eventCallsPerReply: countCalls(
      bridge,
      reply,
      ({ name, member }) => member && ["getrosgnode", "issamenode", "getdata"].includes(name),
    ),
  };
}

export function nativeRasterCosts(runtime) {
  const source = (name) => readFileSync(join(runtime, "native/components", name + ".brs"), "utf8");
  return describeNativeRasterCosts(source("RNRTextRasterTask"), source("RNRTextRaster"));
}
