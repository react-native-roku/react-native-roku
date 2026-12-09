// The first-use frontend gives its ESM re-export facades a reserved module
// name. After linking, each read runs the facade's initializer and copies its
// namespace to a temporary CommonJS object. A known, unescaped export can be
// read directly. Keep the initializer so cycles and cached errors still work.

const facadeName = /^roku-inline-require:[a-f0-9]{20}$/;

function helpers(program, t, template) {
  const declarations = Object.values(program.scope.bindings)
    .filter((binding) => binding.constant && binding.path.isVariableDeclarator())
    .map((binding) => binding.path);
  const builtin = (name) =>
    declarations.filter((path) => path.get("init").matchesPattern(name)).map(({ node }) => node.id);
  const defines = builtin("Object.defineProperty");
  const getters = builtin("Object.getOwnPropertyDescriptor");
  const names = builtin("Object.getOwnPropertyNames");
  const has = builtin("Object.prototype.hasOwnProperty");
  if (
    program.scope.hasOwnBinding("Object") ||
    !defines.length ||
    !getters.length ||
    !names.length ||
    !has.length
  )
    return;
  const arrows = declarations.filter((path) => path.get("init").isArrowFunctionExpression());
  const isAlias = (node, aliases) => aliases.some((alias) => t.isNodesEquivalent(node, alias));
  const plainParameters = (fn, length) =>
    fn.params.length === length && fn.params.every((parameter) => t.isIdentifier(parameter));
  const truth = (node) =>
    t.isBooleanLiteral(node, { value: true }) ||
    (t.isUnaryExpression(node, { operator: "!" }) &&
      t.isNumericLiteral(node.argument, { value: 0 }));

  const exportTemplate = template.expression(
    "(TO, FROM) => { for (var KEY in FROM) DEFINE(TO, KEY, {get:FROM[KEY], enumerable:TRUE}); }",
  );
  const copyTemplate = template.expression(`(TO, FROM, EXCEPT, DESC) => {
    if (FROM && typeof FROM === "object" || typeof FROM === "function") {
      var ADD = KEY => {
        if (!OWN.call(TO, KEY) && KEY !== EXCEPT)
          DEFINE(TO, KEY, {get: () => FROM[KEY],
            enumerable: !(DESC = DESCRIBE(FROM, KEY)) || DESC.enumerable});
      };
      for (var ITEM of NAMES(FROM)) LOOP;
    }
    return TO;
  }`);
  const exportHelpers = new Set(),
    copyHelpers = new Set(),
    wrapHelpers = new Set();
  for (const { node } of arrows) {
    const fn = node.init;
    if (!t.isBlockStatement(fn.body)) continue;
    const [first] = fn.body.body;
    if (plainParameters(fn, 2) && t.isForInStatement(first)) {
      const KEY = first.left.declarations?.[0]?.id;
      const call = first.body.expression;
      const TRUE = call?.arguments?.[2]?.properties?.[1]?.value;
      if (t.isIdentifier(KEY) && isAlias(call?.callee, defines) && truth(TRUE)) {
        const [TO, FROM] = fn.params;
        const expected = exportTemplate({ TO, FROM, KEY, DEFINE: call.callee, TRUE });
        if (t.isNodesEquivalent(fn, expected)) exportHelpers.add(node.id.name);
      }
    }
    if (plainParameters(fn, 4) && t.isIfStatement(first) && t.isBlockStatement(first.consequent)) {
      const [add, loop] = first.consequent.body;
      if (!t.isVariableDeclaration(add) || !t.isForOfStatement(loop)) continue;
      const { id: ADD, init: append } = add.declarations[0];
      if (
        !t.isIdentifier(ADD) ||
        !t.isArrowFunctionExpression(append) ||
        !plainParameters(append, 1)
      )
        continue;
      const [guard] = append.body.body ?? [];
      const OWN = guard?.test?.left?.argument?.callee?.object;
      const call = guard?.consequent?.expression;
      const DEFINE = call?.callee;
      const DESCRIBE = call?.arguments?.[2]?.properties?.[1]?.value?.left?.argument?.right?.callee;
      const NAMES = loop.right.callee;
      const ITEM = loop.left.declarations?.[0]?.id;
      if (
        ![
          isAlias(OWN, has),
          isAlias(DEFINE, defines),
          isAlias(DESCRIBE, getters),
          isAlias(NAMES, names),
          t.isIdentifier(ITEM),
        ].every(Boolean)
      )
        continue;
      const statement = t.expressionStatement(t.callExpression(ADD, [ITEM]));
      const LOOP = t.isBlockStatement(loop.body) ? t.blockStatement([statement]) : statement;
      const [TO, FROM, EXCEPT, DESC] = fn.params,
        [KEY] = append.params;
      const expected = copyTemplate({
        TO,
        FROM,
        EXCEPT,
        DESC,
        ADD,
        KEY,
        ITEM,
        OWN,
        DEFINE,
        DESCRIBE,
        NAMES,
        LOOP,
      });
      if (t.isNodesEquivalent(fn, expected)) copyHelpers.add(node.id.name);
    }
  }
  for (const {
    node: { id, init },
  } of arrows) {
    if (
      !plainParameters(init, 1) ||
      !t.isCallExpression(init.body) ||
      !copyHelpers.has(init.body.callee.name) ||
      init.body.arguments.length !== 2
    )
      continue;
    const [flag, source] = init.body.arguments;
    if (
      !t.isNodesEquivalent(source, init.params[0]) ||
      !t.isCallExpression(flag) ||
      !isAlias(flag.callee, defines) ||
      flag.arguments.length !== 3
    )
      continue;
    const [target, key, descriptor] = flag.arguments;
    const [value] = descriptor.properties ?? [];
    if (
      t.isObjectExpression(target) &&
      !target.properties.length &&
      t.isStringLiteral(key, { value: "__esModule" }) &&
      t.isObjectExpression(descriptor) &&
      descriptor.properties.length === 1 &&
      t.isObjectProperty(value) &&
      !value.computed &&
      t.isIdentifier(value.key, { name: "value" }) &&
      truth(value.value)
    )
      wrapHelpers.add(id.name);
  }
  return { exportHelpers, wrapHelpers };
}

function programHelper(call, bindings, scope) {
  const name = call.node.callee.name;
  return bindings.has(name) && call.scope.getBinding(name)?.scope === scope;
}

function initializer(call, scope) {
  if (!call.isCallExpression() || call.node.arguments.length) return false;
  const binding = call.scope.getBinding(call.node.callee.name);
  if (!binding?.constant || binding.scope !== scope || !binding.path.isVariableDeclarator())
    return false;
  const factory = binding.path.node.init?.arguments?.[0];
  const [method] = factory?.properties ?? [];
  return (
    factory?.properties?.length === 1 &&
    method.type === "ObjectMethod" &&
    method.key.type === "StringLiteral" &&
    facadeName.test(method.key.value)
  );
}

function exportRead(reference, bindings, wrappers, scope) {
  const wrap = reference.parentPath;
  if (
    !wrap.isCallExpression() ||
    !programHelper(wrap, wrappers, scope) ||
    wrap.node.arguments.length !== 1 ||
    wrap.node.arguments[0] !== reference.node
  )
    return;
  const sequence = wrap.parentPath;
  if (
    !sequence.isSequenceExpression() ||
    sequence.node.expressions.length !== 2 ||
    sequence.node.expressions[1] !== wrap.node ||
    !initializer(sequence.get("expressions.0"), scope)
  )
    return;
  const member = sequence.parentPath;
  if (!member.isMemberExpression() || member.node.computed || !member.isReferenced()) return;
  const owner = member.parentPath;
  if (
    ((owner.isCallExpression() || owner.isOptionalCallExpression()) &&
      owner.node.callee === member.node) ||
    (owner.isTaggedTemplateExpression() && owner.node.tag === member.node) ||
    ((owner.isAssignmentExpression() || owner.isForXStatement()) &&
      owner.node.left === member.node) ||
    owner.isUpdateExpression() ||
    owner.isUnaryExpression({ operator: "delete" }) ||
    owner.isObjectPattern() ||
    owner.isArrayPattern() ||
    owner.isAssignmentPattern() ||
    owner.isRestElement() ||
    (owner.isObjectProperty() && owner.parentPath.isObjectPattern())
  )
    return;
  const value = bindings.get(member.node.property.name);
  if (value && member.scope.getBinding(value.node.name) === value.scope.getBinding(value.node.name))
    return { member, initialize: sequence.node.expressions[0], value: value.node };
}

function cachedModuleMethods(program, t, template) {
  const scope = program.scope;
  if (scope.hasOwnBinding("Object")) return new Map();
  const variables = Object.values(scope.bindings).filter(
    (binding) =>
      binding.constant &&
      binding.path.isVariableDeclarator() &&
      binding.path.parentPath.parentPath.isProgram(),
  );
  const nameReaders = variables.filter((binding) =>
    binding.path.get("init").matchesPattern("Object.getOwnPropertyNames"),
  );
  const example = template.expression(`(FACTORY, VALUE, ERROR) => function RUN() {
    if (ERROR) throw ERROR[0];
    try { return FACTORY && (VALUE = (0, FACTORY[KEYS(FACTORY)[0]])(FACTORY = 0)), VALUE; }
    catch (CAUSE) { throw ERROR = [CAUSE], CAUSE; }
  }`);
  const initializers = new Set();
  for (const binding of variables) {
    const fn = binding.path.node.init;
    if (
      !t.isArrowFunctionExpression(fn) ||
      fn.params.length !== 3 ||
      !fn.params.every((param) => t.isIdentifier(param)) ||
      !t.isFunctionExpression(fn.body) ||
      !fn.body.id
    )
      continue;
    const [FACTORY, VALUE, ERROR] = fn.params;
    const CAUSE = fn.body.body.body[1]?.handler?.param;
    if (!t.isIdentifier(CAUSE)) continue;
    if (
      nameReaders.some((reader) => {
        const KEYS = reader.identifier;
        return (
          binding.path.get("init.body").scope.getBinding(KEYS.name) === reader &&
          t.isNodesEquivalent(fn, example({ FACTORY, VALUE, ERROR, RUN: fn.body.id, KEYS, CAUSE }))
        );
      })
    )
      initializers.add(binding);
  }
  const modules = new Map();
  for (const binding of variables) {
    const call = binding.path.get("init");
    if (
      !call.isCallExpression() ||
      !call.get("callee").isIdentifier() ||
      !initializers.has(scope.getBinding(call.node.callee.name)) ||
      call.node.arguments.length !== 1
    )
      continue;
    const [object] = call.get("arguments");
    if (!object.isObjectExpression() || object.node.properties.length !== 1) continue;
    const [method] = object.get("properties");
    if (
      method.isObjectMethod() &&
      method.get("key").isStringLiteral() &&
      method.node.kind === "method" &&
      !method.node.computed &&
      !method.node.async &&
      !method.node.generator &&
      !method.node.params.length &&
      !method.node.body.directives.length
    )
      modules.set(binding, method);
  }
  return modules;
}

function calledInitializer(statement) {
  if (!statement?.isExpressionStatement()) return;
  const call = statement.get("expression");
  if (call.isCallExpression() && !call.node.arguments.length && call.get("callee").isIdentifier())
    return call.scope.getBinding(call.node.callee.name);
}

function literalEnvironment(method) {
  if (method?.node.key.value !== "<define:process.env>" || method.node.body.body.length !== 1)
    return false;
  const assignment = method.get("body.body.0.expression");
  if (
    !assignment.isAssignmentExpression({ operator: "=" }) ||
    !assignment.get("left").isIdentifier()
  )
    return false;
  const destination = assignment.scope.getBinding(assignment.node.left.name);
  if (!destination?.path.isVariableDeclarator() || !destination.scope.path.isProgram())
    return false;
  const value = assignment.get("right");
  return (
    value.isObjectExpression() &&
    value
      .get("properties")
      .every(
        (property) =>
          property.isObjectProperty() &&
          !property.node.computed &&
          property.get("value").isStringLiteral(),
      )
  );
}

function usesDiscardedResult(reference) {
  const call = reference.parentPath;
  if (!call.isCallExpression() || reference.key !== "callee" || call.node.arguments.length)
    return false;
  const parent = call.parentPath;
  return (
    parent.isExpressionStatement() ||
    (parent.isSequenceExpression() && call.node !== parent.node.expressions.at(-1))
  );
}

function reuseSingleModuleInitializers(methods, t) {
  for (const [binding, method] of methods) {
    if (!facadeName.test(method.node.key.value)) continue;
    const body = method.get("body.body");
    if (body.length !== 2) continue;
    const environment = calledInitializer(body[0]);
    const target = calledInitializer(body[1]);
    const original = methods.get(target);
    if (
      !original ||
      target.path.node.start >= binding.path.node.start ||
      facadeName.test(original.node.key.value) ||
      !literalEnvironment(methods.get(environment)) ||
      calledInitializer(original.get("body.body")[0]) !== environment
    )
      continue;
    const references = binding.referencePaths;
    if (
      !references.length ||
      !references.every(
        (reference) =>
          usesDiscardedResult(reference) &&
          reference.scope.getBinding(target.identifier.name) === target,
      )
    )
      continue;
    // Publish the alias at the original declaration so early calls still see
    // the same uninitialized binding. The target already owns the same cache.
    const initializer = binding.path.get("init");
    initializer.replaceWith(t.inherits(t.cloneNode(target.identifier), initializer.node));
  }
}

function canPassFactoryDirectly(method) {
  const name = method.node.key.value;
  if (facadeName.test(name) || name.startsWith("<")) return false;
  let ordinaryFunction = true;
  const keepMethod = (path) => {
    ordinaryFunction = false;
    path.stop();
  };
  method.traverse({
    Super: keepMethod,
    ReferencedIdentifier(path) {
      // A factory that reflects on its method or evaluates its lexical scope
      // can observe the difference between an object method and a function.
      if (path.isIdentifier({ name: "arguments" }) || path.isIdentifier({ name: "eval" }))
        keepMethod(path);
    },
  });
  return ordinaryFunction;
}

function compactModuleInitializers(program, t, template) {
  const methods = cachedModuleMethods(program, t, template);
  reuseSingleModuleInitializers(methods, t);
  const factoryInitializer = program.scope.generateUidIdentifier("initRokuModule");
  let changed = false;
  for (const [binding, method] of methods) {
    if (!canPassFactoryDirectly(method)) continue;
    const call = binding.path.get("init");
    call.get("callee").replaceWith(t.cloneNode(factoryInitializer));
    call
      .get("arguments.0")
      .replaceWith(t.inherits(t.functionExpression(null, [], method.node.body), method.node));
    changed = true;
  }
  if (!changed) return;
  // Keep the original initializer's return value, reentry and cached errors.
  // A bare call also keeps the factory method's original receiver.
  program.unshiftContainer(
    "body",
    template.statement(`var INITIALIZE = (factory, value, failure) => function run() {
      if (failure) throw failure[0];
      try { return factory && (value = factory(factory = 0)), value; }
      catch (error) { throw failure = [error], error; }
    };`)({ INITIALIZE: factoryInitializer }),
  );
}

export function compactFirstUseExports({ types: t, template }) {
  return {
    visitor: {
      Program: {
        exit(program) {
          program.scope.crawl();
          const linked = helpers(program, t, template);
          if (!linked?.exportHelpers.size || !linked.wrapHelpers.size) {
            compactModuleInitializers(program, t, template);
            return;
          }
          const edits = [];
          for (const statement of program.get("body")) {
            if (!statement.isExpressionStatement()) continue;
            const call = statement.get("expression");
            if (
              !call.isCallExpression() ||
              !programHelper(call, linked.exportHelpers, program.scope)
            )
              continue;
            const [namespace, fields] = call.get("arguments");
            if (!namespace?.isIdentifier() || !fields?.isObjectExpression()) continue;
            const binding = namespace.scope.getBinding(namespace.node.name);
            if (
              !binding?.constant ||
              binding.scope !== program.scope ||
              !binding.path.isVariableDeclarator() ||
              !binding.path.get("init").isObjectExpression() ||
              binding.path.node.init.properties.length
            )
              continue;
            const bindings = new Map();
            for (const field of fields.get("properties")) {
              if (
                !field.isObjectProperty() ||
                field.node.computed ||
                !t.isIdentifier(field.node.key) ||
                !/^e[\da-z]+$/.test(field.node.key.name)
              )
                continue;
              const getter = field.get("value");
              if (
                !getter.isArrowFunctionExpression() ||
                getter.node.params.length ||
                !getter.get("body").isIdentifier()
              )
                continue;
              const value = getter.get("body");
              if (value.scope.getBinding(value.node.name)?.scope === program.scope)
                bindings.set(field.node.key.name, value);
            }
            if (!bindings.size || bindings.size !== fields.node.properties.length) continue;
            const reads = binding.referencePaths
              .filter(({ node }) => node !== namespace.node)
              .map((path) => exportRead(path, bindings, linked.wrapHelpers, program.scope));
            if (reads.length && reads.every(Boolean)) edits.push({ statement, binding, reads });
          }
          for (const { statement, binding, reads } of edits) {
            for (const { member, initialize, value } of reads) {
              const target = t.inherits(t.cloneNode(value), member.node.property);
              member.replaceWith(
                t.inherits(t.sequenceExpression([t.cloneNode(initialize), target]), member.node),
              );
            }
            statement.remove();
            binding.path.remove();
          }
          if (edits.length) program.scope.crawl();
          compactModuleInitializers(program, t, template);
        },
      },
    },
  };
}
