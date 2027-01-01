// React Compiler can lift the render prop into a temporary assignment.
// Do not memoize arbitrary functions returning JSX to application code.
function rendersPressable(callback, fromNative) {
  const isChild = (p) => {
    const expression = p.parentPath;
    const parent = expression.parentPath;
    return (
      expression.isJSXExpressionContainer() &&
      parent?.isJSXElement() &&
      fromNative(parent, parent.node.openingElement.name, ["Pressable"])
    );
  };
  if (isChild(callback)) return true;
  const parent = callback.parentPath;
  const name = parent.isVariableDeclarator()
    ? parent.get("id")
    : parent.isAssignmentExpression({ operator: "=" })
      ? parent.get("left")
      : undefined;
  if (!name?.isIdentifier()) return false;
  return name.scope.getBinding(name.node.name)?.referencePaths.some(isChild) ?? false;
}

// A render callback can build the same native content beside a changing focus
// indicator. Retain one element per callback site in the enclosing function,
// never a shared list of application records. Evaluate every expression on
// every call, in JSX order, even when its previous element can be reused.
export function retainNativeView(
  babel,
  path,
  program,
  { fromNative, optsOut, nonWhitespace, emitted, selected, importMemo },
) {
  const { types: t } = babel;
  const callback = path.getFunctionParent();
  const owner = callback?.getFunctionParent();
  if (
    !owner ||
    !callback.findParent((p) => p === owner.get("body")) ||
    !owner.get("body").isBlockStatement() ||
    !callback.isArrowFunctionExpression() ||
    !path.parentPath.isJSXFragment() ||
    !fromNative(path, path.node.openingElement.name, ["View"]) ||
    !rendersPressable(callback, fromNative) ||
    optsOut(program.path.node) ||
    path.findParent((p) => p.isFunction() && optsOut(p.node.body)) ||
    path.scope.hasBinding("Object", { noGlobals: true })
  )
    return false;

  const inputs = [],
    parameters = [];
  let imageIndex = -1;
  const capture = (value) => {
    const param = program.generateUidIdentifier("value");
    parameters.push(param);
    inputs.push(value);
    return t.cloneNode(param);
  };
  let count = 0;
  function visit(node) {
    if (++count > 8) return false;
    const { name, attributes } = node.openingElement;
    const view = fromNative(path, name, ["View"]);
    const text = fromNative(path, name, ["Text"]);
    const picture = fromNative(path, name, ["Image"]);
    if (!view && !text && !picture) return false;
    for (const attr of attributes) {
      if (!t.isJSXAttribute(attr) || !t.isJSXIdentifier(attr.name)) return false;
      const key = attr.name.name;
      if (picture && key === "resizeMode" && t.isStringLiteral(attr.value)) continue;
      if (!t.isJSXExpressionContainer(attr.value)) return false;
      const expr = attr.value.expression;
      if (t.isJSXEmptyExpression(expr)) return false;
      if (key === "style" && t.isObjectExpression(expr)) {
        for (const field of expr.properties) {
          if (
            !t.isObjectProperty(field) ||
            field.computed ||
            !t.isIdentifier(field.key) ||
            field.key.name === "__proto__"
          )
            return false;
          if (
            t.isStringLiteral(field.value) ||
            t.isNumericLiteral(field.value) ||
            t.isBooleanLiteral(field.value) ||
            t.isNullLiteral(field.value)
          )
            continue;
          field.shorthand = false;
          field.value = capture(field.value);
        }
      } else if (picture && key === "source" && imageIndex === -1) {
        imageIndex = inputs.length;
        attr.value.expression = capture(expr);
      } else if (text && key === "numberOfLines") {
        attr.value.expression = capture(expr);
      } else return false;
    }
    const children = node.children.filter(nonWhitespace);
    if (picture) return children.length === 0;
    if (text) {
      if (
        children.length !== 1 ||
        !t.isJSXExpressionContainer(children[0]) ||
        t.isJSXEmptyExpression(children[0].expression)
      )
        return false;
      children[0].expression = capture(children[0].expression);
      return true;
    }
    return children.every((child) => t.isJSXElement(child) && visit(child));
  }
  const element = t.cloneNode(path.node);
  if (!visit(element) || count < 3 || inputs.length > 20) return false;

  const helper = program.generateUidIdentifier("renderView");
  emitted.add(element);
  owner.scope.push({
    id: helper,
    init: t.callExpression(importMemo(), [
      t.arrowFunctionExpression(parameters, element),
      t.numericLiteral(imageIndex),
    ]),
    kind: "const",
  });
  path.replaceWith(t.jsxExpressionContainer(t.callExpression(helper, inputs)));
  path.skip();
  selected();
  return true;
}
