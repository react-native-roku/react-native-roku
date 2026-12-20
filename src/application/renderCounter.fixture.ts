// This module must not import react: the test mocks react with a factory that
// loads it.
interface Factories {
  memo(type: never, compare?: never): unknown;
  forwardRef(render: never): unknown;
}

const MEMO = Symbol.for("react.memo");
const FORWARD_REF = Symbol.for("react.forward_ref");

type Counts = Map<string, number>;
const wrappers = new WeakMap<object, unknown>();

function nameOf(type: { displayName?: string; name?: string }): string {
  return type.displayName || type.name || "Anonymous";
}

/**
 * Returns a component type that counts each call React makes to the original,
 * keyed by its name. The same input always gives the same output, so React
 * still sees a stable component identity across renders. Class components,
 * context objects and host strings pass through unchanged.
 */
export function countable(type: unknown, counts: Counts, { memo, forwardRef }: Factories): unknown {
  if (typeof type === "function") {
    if ((type as { prototype?: { isReactComponent?: unknown } }).prototype?.isReactComponent)
      return type;
    const cached = wrappers.get(type);
    if (cached) return cached;
    const original = type as ((props: unknown, ref?: unknown) => unknown) & {
      displayName?: string;
    };
    const name = nameOf(original);
    const wrapped = Object.assign(
      function (props: unknown, secondary?: unknown) {
        counts.set(name, (counts.get(name) ?? 0) + 1);
        return original(props, secondary);
      },
      { displayName: name },
    );
    wrappers.set(type, wrapped);
    return wrapped;
  }
  if (typeof type === "object" && type !== null) {
    const cached = wrappers.get(type);
    if (cached) return cached;
    const tag = (type as { $$typeof?: symbol }).$$typeof;
    let wrapped: unknown = type;
    if (tag === MEMO) {
      const inner = type as { type: unknown; compare?: null | ((a: never, b: never) => boolean) };
      const counted = countable(inner.type, counts, { memo, forwardRef });
      wrapped = memo(counted as never, (inner.compare ?? undefined) as never);
    } else if (tag === FORWARD_REF) {
      const render = (type as { render: (props: unknown, ref: unknown) => unknown }).render;
      const name =
        nameOf(render as never) !== "Anonymous" ? nameOf(render as never) : nameOf(type as never);
      wrapped = Object.assign(
        forwardRef(((props: unknown, ref: unknown) => {
          counts.set(name, (counts.get(name) ?? 0) + 1);
          return render(props, ref);
        }) as never) as object,
        { displayName: name },
      );
    }
    wrappers.set(type, wrapped);
    return wrapped;
  }
  return type;
}
