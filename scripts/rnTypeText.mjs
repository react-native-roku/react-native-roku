// Two forms of a type text that survive a rewrite of the declarations: the
// expanded form, written by following aliases, and the form with union members
// in one order. Both exist so a diff lists API changes and not new spellings.
import { compare } from "./rnShared.mjs";

/** Deep enough for a callback's event object; further down a name stands for its type. */
export const EXPAND_DEPTH = 4;
/** Beyond this an object is a host or DOM-like type, and its name says more. */
const MAX_PROPERTIES = 400;
/** The checker's CheckFlags.Readonly, which mapped types set on their properties. */
const MAPPED_READONLY = 8;

const unique = (texts) => [...new Set(texts)].sort(compare);
const operand = (text) => (text.includes("=>") ? `(${text})` : text);

/**
 * Returns `(type, location) => text`. `ts` and `checker` come from the caller so
 * this file needs no TypeScript of its own. `isExternal(symbol)` says whether a
 * type is declared outside React Native (the language, the DOM, React) and
 * therefore keeps its name.
 */
export function typeExpander({ ts, checker, isExternal, format, depth = EXPAND_DEPTH }) {
  const memo = new Map();
  const open = new Set();
  let cuts = 0;
  const written = (type) => checker.typeToString(type, undefined, format);
  const optionalMark = (symbol) =>
    symbol.flags & ts.SymbolFlags.Optional || symbol.valueDeclaration?.questionToken ? "?" : "";

  const isReadonly = (symbol) => {
    const declarations = symbol.declarations ?? [];
    return (
      Boolean(symbol.links?.checkFlags & MAPPED_READONLY) ||
      declarations.some((declaration) =>
        declaration.modifiers?.some((mark) => mark.kind === ts.SyntaxKind.ReadonlyKeyword),
      ) ||
      // A getter with no setter.
      (declarations.length > 0 &&
        declarations.every((declaration) => declaration.kind === ts.SyntaxKind.GetAccessor))
    );
  };

  function expand(type, location, left) {
    if (type.isUnion() || type.isIntersection()) {
      const parts = type.types.map((part) => operand(expand(part, location, left)));
      // In an intersection of functions or constructors the order picks the overload.
      const overloads = (part) =>
        part.getCallSignatures().length || part.getConstructSignatures?.().length;
      const ordered = type.isIntersection() && type.types.some(overloads);
      return (ordered ? parts : unique(parts)).join(type.isUnion() ? " | " : " & ");
    }
    if (!(type.flags & ts.TypeFlags.Object)) return written(type);
    if (left === 0) return written(type);
    if (open.has(type)) {
      cuts++;
      return written(type);
    }
    const known = memo.get(type)?.get(left);
    if (known !== undefined) return known;
    open.add(type);
    const before = cuts;
    const text = expandObject(type, location, left - 1);
    open.delete(type);
    // A result that met a cycle depends on how it was reached. The depth limit
    // does not: the depth left is part of the key, so large types stay cheap.
    if (before === cuts) {
      if (!memo.has(type)) memo.set(type, new Map());
      memo.get(type).set(left, text);
    }
    return text;
  }

  // Parameter names are left out: renaming `event` to `e` changes no API.
  function signature(value, location, left) {
    const inner = (type) => expand(type, location, left);
    const generics = (value.getTypeParameters?.() ?? []).map((type) => {
      const bound = type.getConstraint?.();
      const fallback = type.getDefault?.();
      return (
        written(type) +
        (bound ? ` extends ${inner(bound)}` : "") +
        (fallback ? ` = ${inner(fallback)}` : "")
      );
    });
    const parameters = value.getParameters().map((parameter) => {
      const rest = parameter.valueDeclaration?.dotDotDotToken ? "..." : "";
      const type = checker.getTypeOfSymbolAtLocation(parameter, location);
      return rest + inner(type) + optionalMark(parameter);
    });
    const self = value.declaration?.parameters?.[0];
    if (self?.name?.escapedText === "this")
      parameters.unshift(`this: ${inner(checker.getTypeAtLocation(self))}`);
    const guard = checker.getTypePredicateOfSignature?.(value);
    const result = guard
      ? `${guard.kind}:${guard.parameterIndex ?? "this"} is ${guard.type ? inner(guard.type) : ""}`
      : inner(value.getReturnType());
    const head = generics.length ? `<${generics.join(", ")}>` : "";
    return `${head}(${parameters.join(", ")}) => ${result}`;
  }

  // A class or an outside interface keeps its name. Readonly, Omit and the like
  // are declared outside too, but what they produce is React Native's own shape.
  const keepsName = (symbol) =>
    Boolean(symbol?.flags & ts.SymbolFlags.Class) ||
    Boolean(symbol?.flags & ts.SymbolFlags.Interface && isExternal(symbol));

  function expandObject(type, location, left) {
    const items = () => checker.getTypeArguments(type).map((item) => expand(item, location, left));
    if (checker.isArrayType?.(type))
      return `${type.symbol?.name === "ReadonlyArray" ? "Readonly" : ""}Array<${items()[0]}>`;
    if (checker.isTupleType?.(type)) {
      // The flags say which elements are optional or a rest.
      const { readonly, elementFlags = [] } = type.target ?? {};
      const parts = items().map((item, index) => `${elementFlags[index] ?? 1}:${item}`);
      return `${readonly ? "readonly " : ""}[${parts.join(", ")}]`;
    }
    if (keepsName(type.symbol)) {
      // The name says nothing about the types it holds, as in Promise<Size>.
      const name = written(type);
      const holds = type.target?.typeParameters?.length ?? 0;
      return holds && name.includes("<")
        ? `${name.slice(0, name.indexOf("<"))}<${items().slice(0, holds).join(", ")}>`
        : name;
    }
    // Overloads stay in declaration order: the first that matches is the one used.
    const calls = type.getCallSignatures().map((value) => signature(value, location, left));
    const constructs = (type.getConstructSignatures?.() ?? []).map(
      (value) => `new ${signature(value, location, left)}`,
    );
    // Members every array or function has say nothing about this type.
    const properties = checker
      .getPropertiesOfType(type)
      .filter((property) => !isExternal(property));
    const indexes = checker.getIndexInfosOfType(type);
    if (properties.length > MAX_PROPERTIES) return written(type);
    if (calls.length === 1 && !constructs.length && !properties.length && !indexes.length)
      return calls[0];
    const fields = [
      ...indexes.map(
        (index) =>
          `${index.isReadonly ? "readonly " : ""}[${expand(index.keyType, location, left)}]: ` +
          expand(index.type, location, left),
      ),
      ...properties.map((property) => {
        // Symbol-keyed names carry an id that differs from one program to the next.
        const name = property.name.replace(/^(__@.+)@\d+$/, "$1");
        const value = checker.getTypeOfSymbolAtLocation(property, location);
        const mark = isReadonly(property) ? "readonly " : "";
        return `${mark}${name}${optionalMark(property)}: ${expand(value, location, left)}`;
      }),
    ];
    const members = [...calls, ...constructs, ...fields.sort(compare)];
    return members.length ? `{ ${members.join("; ")} }` : written(type);
  }

  return (type, location) => expand(type, location, depth);
}

const TOKEN =
  /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`|=>|[()[\]{}<>|,;:?=]|[^"'`()[\]{}<>|,;:?=]+/g;
const CLOSE = { "(": ")", "[": "]", "{": "}", "<": ">" };
const SEPARATORS = new Set([",", ";", ":", "?", "=", "=>"]);

/**
 * A type text with the members of every union in one order, so `"a" | "b"` and
 * `"b" | "a"` compare equal. Only for a whole text: a capped one cannot be read.
 */
export function unionsInOrder(text) {
  const tokens = String(text).match(TOKEN) ?? [];
  let at = 0;
  const read = (close) => {
    let out = "";
    let members = [""];
    const flush = (separator = "") => {
      const parts = members.map((member) => member.trim());
      // A leading `|` is only layout.
      out +=
        (parts.length > 1 ? parts.filter(Boolean).sort(compare).join("|") : parts[0]) + separator;
      members = [""];
    };
    while (at < tokens.length) {
      const token = tokens[at++];
      if (token === close) break;
      if (token === "|") members.push("");
      else if (SEPARATORS.has(token)) flush(token);
      else if (Object.hasOwn(CLOSE, token))
        members[members.length - 1] += token + read(CLOSE[token]) + CLOSE[token];
      else members[members.length - 1] += token;
    }
    flush();
    return out;
  };
  return read();
}
