import {
  Parser,
  ParseMode,
  Program,
  TokenKind,
  WalkMode,
  createVisitor,
  isAALiteralExpression,
  isAAMemberExpression,
  isArrayLiteralExpression,
  isBinaryExpression,
  isCallExpression,
  isCommentStatement,
  isDottedGetExpression,
  isFunctionStatement,
  isGroupingExpression,
  isIndexedGetExpression,
  isLiteralExpression,
  isVariableExpression,
} from "brighterscript";

const mainOrTaskObjects = new Set([
  "rofilesystem",
  "rourltransfer",
  "rosocket",
  "rosocketaddress",
  "rodatagramsocket",
  "rostreamsocket",
  "rowebsocket",
  "robitmap",
  "roregion",
  "rofontregistry",
  "rosgscreen",
]);
const blockingCalls = new Set([
  "wait",
  "sleep",
  "readasciifile",
  "writeasciifile",
  "deletefile",
  "movefile",
  "copyfile",
  "listdir",
  "matchfiles",
  "createdirectory",
]);
const messagePortTypes = new Set(["romessageport"]);
const registryTypes = new Set(["roregistry", "roregistrysection"]);
const registryMutations = new Set(["write", "writemulti", "delete", "flush"]);
const observers = new Set(["observefield", "observefieldscoped", "observefieldscopedex"]);

function literalName(text) {
  return (text.startsWith('"') ? text.slice(1, -1).replaceAll('""', '"') : text).toLowerCase();
}

function stringLiteral(node) {
  if (isGroupingExpression(node)) return stringLiteral(node.expression);
  if (isBinaryExpression(node) && node.operator.kind === TokenKind.Plus) {
    const left = stringLiteral(node.left);
    const right = stringLiteral(node.right);
    if (left !== undefined && right !== undefined) return left + right;
    return;
  }
  return isLiteralExpression(node) && node.token.text.startsWith('"')
    ? literalName(node.token.text)
    : undefined;
}

function propertyReference(receiver, key) {
  return /^[a-z_][a-z0-9_]*$/.test(key)
    ? receiver + "." + key
    : receiver + "[" + JSON.stringify(key) + "]";
}

function indexedReference({ obj, index, additionalIndexes }) {
  const receiver = reference(obj);
  if (!receiver || additionalIndexes?.length) return;
  const key = stringLiteral(index);
  if (key !== undefined) return propertyReference(receiver, key);
  if (isLiteralExpression(index) && /^[0-9]+$/.test(index.token.text))
    return receiver + "[" + String(Number(index.token.text)) + "]";
}

function reference(node) {
  if (isVariableExpression(node)) return node.name.text.toLowerCase();
  if (isIndexedGetExpression(node)) return indexedReference(node);
  if (isDottedGetExpression(node)) {
    const receiver = reference(node.obj);
    if (receiver) return receiver + "." + node.name.text.toLowerCase();
  }
}

function constructorType(node) {
  if (isCallExpression(node) && reference(node.callee) === "createobject")
    return stringLiteral(node.args[0]);
}

function scanScript(path, ast, lineOffset = 0) {
  return ast.statements.filter(isFunctionStatement).map(({ name, func }) => {
    const methods = {
      name: name.text.toLowerCase(),
      path,
      lineOffset,
      parameters: func.parameters.map((parameter) => parameter.name.text.toLowerCase()),
      calls: [],
      assignments: [],
      returns: [],
      taskEntries: [],
      observers: [],
      issues: [],
    };
    const issue = (node, use) => {
      methods.issues.push({ path, line: lineOffset + node.range.start.line + 1, use });
    };
    const recordAliases = (target, value) => {
      methods.assignments.push({ target, value });
      if (isAALiteralExpression(value)) {
        for (const member of value.elements) {
          if (isAAMemberExpression(member))
            recordAliases(
              propertyReference(target, literalName(member.keyToken.text)),
              member.value,
            );
        }
      } else if (isArrayLiteralExpression(value) && !value.hasSpread) {
        value.elements
          .filter((element) => !isCommentStatement(element))
          .forEach((element, index) => recordAliases(target + "[" + index + "]", element));
      }
    };
    const assignment = (target, value) => {
      if (!target) return;
      recordAliases(target, value);
      if (target === "m.top.functionname") {
        const entry = stringLiteral(value);
        if (entry) methods.taskEntries.push(entry);
      }
    };
    func.body.walk(
      createVisitor({
        AssignmentStatement(node) {
          assignment(node.name.text.toLowerCase(), node.value);
        },
        DottedSetStatement(node) {
          const receiver = reference(node.obj);
          if (receiver) assignment(receiver + "." + node.name.text.toLowerCase(), node.value);
        },
        IndexedSetStatement(node) {
          assignment(indexedReference(node), node.value);
        },
        ReturnStatement(node) {
          if (node.value) methods.returns.push(node.value);
        },
        CallExpression(node) {
          const { callee, args } = node;
          if (isVariableExpression(callee)) {
            const name = reference(callee);
            methods.calls.push({ name, node });
            if (blockingCalls.has(name)) issue(node, name + "()");
            if (name === "createobject") {
              const type = stringLiteral(args[0]);
              if (!type) issue(node, "CreateObject with an unclassified type");
              else if (mainOrTaskObjects.has(type)) issue(node, 'CreateObject("' + type + '")');
            }
          } else if (isDottedGetExpression(callee)) {
            const name = callee.name.text.toLowerCase();
            methods.calls.push({ name, node, receiver: callee.obj });
            if (observers.has(name) && args[1]) methods.observers.push(args[1]);
          }
        },
      }),
      { walkMode: WalkMode.visitAllRecursive },
    );
    return methods;
  });
}

function reachable(entries, methods) {
  const visited = new Set();
  const pending = [...entries];
  while (pending.length) {
    const name = pending.pop();
    if (visited.has(name)) continue;
    visited.add(name);
    const method = methods.get(name);
    for (const call of method?.calls ?? []) {
      if (!isDottedGetExpression(call.node.callee)) pending.push(call.name);
    }
  }
  return visited;
}

function collectAliases(methods, renderMethods, types) {
  const component = new Set();
  const returns = new Set();
  const locals = new Map(methods.map((method) => [method, new Set()]));
  const hasType = (method, value) => {
    if (!value) return false;
    const source = reference(value);
    return (
      types.has(constructorType(value)) ||
      component.has(source) ||
      locals.get(method).has(source) ||
      (isCallExpression(value) && returns.has(reference(value.callee)))
    );
  };
  let changed = true;
  const add = (aliases, target) => {
    if (aliases.has(target)) return;
    aliases.add(target);
    changed = true;
  };
  while (changed) {
    changed = false;
    for (const method of methods) {
      const local = locals.get(method);
      for (const { target, value } of method.assignments) {
        const aliases = target.startsWith("m.") || target.startsWith("m[") ? component : local;
        if (!aliases.has(target) && hasType(method, value)) add(aliases, target);
      }
      // Values passed only by a Task entry cannot type a helper's render call.
      if (!renderMethods.has(method.name)) continue;
      if (method.returns.some((value) => hasType(method, value))) add(returns, method.name);
      for (const { name, node } of method.calls) {
        if (!isVariableExpression(node.callee)) continue;
        const callee = renderMethods.get(name);
        callee?.parameters.forEach((parameter, i) => {
          if (hasType(method, node.args[i])) add(locals.get(callee), parameter);
        });
      }
    }
  }
  return (method, { receiver }) => hasType(method, receiver);
}

/** A generated render callback must not grow the BrightScript stack through a local call cycle. */
function recursiveRenderCalls(methods) {
  const open = new Set();
  const checked = new Set();
  const errors = [];
  const visit = (name) => {
    const method = methods.get(name);
    checked.add(name);
    open.add(name);
    for (const call of method.calls) {
      if (!isVariableExpression(call.node.callee) || !methods.has(call.name)) continue;
      if (open.has(call.name)) {
        errors.push({
          path: method.path,
          line: method.lineOffset + call.node.range.start.line + 1,
          use: "recursive render call " + call.name + "()",
        });
      } else if (!checked.has(call.name)) {
        visit(call.name);
      }
    }
    open.delete(name);
  };
  for (const name of methods.keys()) if (!checked.has(name)) visit(name);
  return errors;
}

function observerCallbacks(methods) {
  const callbacks = new Set();
  const parameters = new Map();
  for (const method of methods) {
    for (const observer of method.observers) {
      const callback = stringLiteral(observer);
      if (callback) callbacks.add(callback);
      else {
        const index = method.parameters.indexOf(reference(observer));
        if (index === -1) continue;
        const forwarded = parameters.get(method.name) ?? new Set();
        forwarded.add(index);
        parameters.set(method.name, forwarded);
      }
    }
  }
  for (const method of methods) {
    for (const call of method.calls) {
      if (!isVariableExpression(call.node.callee)) continue;
      for (const index of parameters.get(call.name) ?? []) {
        const callback = stringLiteral(call.node.args[index]);
        if (callback) callbacks.add(callback);
      }
    }
  }
  return callbacks;
}

function componentViolations(component, methods, hierarchy, scriptPaths) {
  const callbacks = new Set(["init", "onkeyevent"]);
  for (const { api } of hierarchy) {
    for (const field of api?.fields ?? [])
      if (field.onChange) callbacks.add(field.onChange.toLowerCase());
    for (const fn of api?.functions ?? []) if (fn.name) callbacks.add(fn.name.toLowerCase());
  }
  for (const callback of observerCallbacks(methods)) callbacks.add(callback);
  const byName = new Map(methods.map((method) => [method.name, method]));
  if (byName.size !== methods.length) {
    return [
      { component, path: scriptPaths.join(", "), line: 1, use: "ambiguous component scripts" },
    ];
  }
  const render = reachable(callbacks, byName);
  const task = hierarchy.some((item) => item.extends?.toLowerCase() === "task")
    ? reachable(
        methods.flatMap((method) => method.taskEntries),
        byName,
      )
    : new Set();
  const renderMethods = new Map(
    methods
      .filter(({ name }) => !task.has(name) || render.has(name))
      .map((method) => [method.name, method]),
  );
  const isTaskOnly = collectAliases(methods, renderMethods, mainOrTaskObjects);
  const isRegistry = collectAliases(methods, renderMethods, registryTypes);
  const isMessagePort = collectAliases(methods, renderMethods, messagePortTypes);
  const errors = recursiveRenderCalls(renderMethods);
  for (const method of renderMethods.values()) {
    errors.push(...method.issues);
    for (const call of method.calls) {
      const { name, node } = call;
      let use;
      if (name === "waitmessage" && isMessagePort(method, call)) {
        use = "message port waitmessage()";
      } else if (registryMutations.has(name) && isRegistry(method, call)) {
        use = "registry " + name + "()";
      } else if (
        isTaskOnly(method, call) &&
        !mainOrTaskObjects.has(constructorType(call.receiver))
      ) {
        use = "Main/Task-only receiver " + name + "()";
      }
      if (use)
        errors.push({
          path: method.path,
          line: method.lineOffset + node.range.start.line + 1,
          use,
        });
    }
  }
  return errors.map((error) => ({ component, ...error }));
}

// Only explicit Task entry points and their exclusive local callees run off the
// render thread. SceneGraph callbacks (including Task init) can run on render.
export function renderThreadViolations(files) {
  const program = new Program({ logLevel: "error" });
  try {
    const scripts = new Map();
    const xml = new Map();
    for (const [path, source] of files) {
      const file = program.setFile(path, source);
      if (file?.ast?.component) xml.set(file.ast.component.name.toLowerCase(), file);
      else if (file?.ast?.statements) scripts.set(path.toLowerCase(), scanScript(path, file.ast));
    }
    const violations = [];
    for (const [name, file] of xml) {
      const hierarchy = [];
      let parent = file;
      while (parent && !hierarchy.includes(parent.ast.component)) {
        const component = parent.ast.component;
        hierarchy.push(component);
        parent = xml.get(component.extends?.toLowerCase());
      }
      const paths = file.getAllDependencies().map((path) => path.toLowerCase());
      const methods = paths.flatMap((path) => scripts.get(path) ?? []);
      for (const component of hierarchy) {
        const sourcePath = xml.get(component.name.toLowerCase()).pkgPath;
        for (const script of component.scripts) {
          if (!script.cdata) continue;
          const source = script.cdata.text.slice(9, -3);
          const { ast } = Parser.parse(source, { mode: ParseMode.BrightScript });
          methods.push(...scanScript(sourcePath, ast, script.cdata.range.start.line));
        }
      }
      violations.push(...componentViolations(name, methods, hierarchy, paths));
    }
    return violations;
  } finally {
    program.dispose();
  }
}
