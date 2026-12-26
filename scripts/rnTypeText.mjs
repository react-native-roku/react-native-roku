// Two forms of a type text that survive a rewrite of the declarations: the
// expanded form, written by following aliases, and the form with union members
// in one order. Both exist so a diff lists API changes and not new spellings.
import { compare } from "./rnShared.mjs";

/** Deep enough for a callback's event object; further down a name stands for its type. */
export const EXPAND_DEPTH = 4;
/** Beyond this an object is a host or DOM-like type, and its name says more. */
const MAX_PROPERTIES = 400;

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

  function expand(type, location, left) {
    if (type.isUnion() || type.isIntersection())
      return unique(type.types.map((part) => operand(expand(part, location, left)))).join(
        type.isUnion() ? " | " : " & ",
      );
    if (!(type.flags & ts.TypeFlags.Object)) return written(type);
    if (left === 0 || open.has(type)) {
      cuts++;
      return written(type);
    }
    const known = memo.get(type)?.get(left);
    if (known !== undefined) return known;
    open.add(type);
    const before = cuts;
    const text = expandObject(type, location, left - 1);
    open.delete(type);
    // A result that met a cycle or the depth limit depends on how it was reached.
    if (before === cuts) {
      if (!memo.has(type)) memo.set(type, new Map());
      memo.get(type).set(left, text);
    }
    return text;
  }

  // Parameter names are left out: renaming `event` to `e` changes no API.
  function signature(value, location, left) {
    const parameters = value.getParameters().map((parameter) => {
      const rest = parameter.valueDeclaration?.dotDotDotToken ? "..." : "";
      const type = checker.getTypeOfSymbolAtLocation(parameter, location);
      return rest + expand(type, location, left) + optionalMark(parameter);
    });
    return `(${parameters.join(", ")}) => ${expand(value.getReturnType(), location, left)}`;
  }

  // A class or an outside interface keeps its name. Readonly, Omit and the like
  // are declared outside too, but what they produce is React Native's own shape.
  const keepsName = ({ flags } = { flags: 0 }, symbol) =>
    Boolean(flags & ts.SymbolFlags.Class) ||
    Boolean(flags & ts.SymbolFlags.Interface && isExternal(symbol));

  function expandObject(type, location, left) {
    const items = () =>
      checker.getTypeArguments(type).map((item) => expand(item, location, left));
    if (checker.isArrayType?.(type)) return `Array<${items()[0]}>`;
    if (checker.isTupleType?.(type)) return `[${items().join(", ")}]`;
    if (keepsName(type.symbol, type.symbol)) return written(type);
    const calls = type.getCallSignatures().map((value) => signature(value, location, left));
    // Members every array or function has say nothing about this type.
    const properties = checker
      .getPropertiesOfType(type)
      .filter((property) => !isExternal(property));
    const indexes = checker.getIndexInfosOfType(type);
    if (properties.length > MAX_PROPERTIES) return written(type);
    if (calls.length === 1 && !properties.length && !indexes.length) return calls[0];
    const members = [
      ...calls,
      ...indexes.map(
        (index) =>
          `[${expand(index.keyType, location, left)}]: ${expand(index.type, location, left)}`,
      ),
      ...properties.map((property) => {
        // Symbol-keyed names carry an id that differs from one program to the next.
        const name = property.name.replace(/^(__@.+)@\d+$/, "$1");
        const value = checker.getTypeOfSymbolAtLocation(property, location);
        return `${name}${optionalMark(property)}: ${expand(value, location, left)}`;
      }),
    ];
    return members.length ? `{ ${members.sort(compare).join("; ")} }` : written(type);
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
      out += (parts.length > 1 ? parts.filter(Boolean).sort(compare).join("|") : parts[0]) + separator;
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
