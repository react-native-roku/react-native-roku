// `react/compiler-runtime` for code the React Compiler compiled (the app's own files, built
// with it on by default, and libraries that ship compiled). Its `c(size)` is React's
// `useMemoCache`, a hook. Plain React Native apps routinely call a component-shaped function
// as an ordinary function, for example a React Navigation `tabBar={RenderMenu}` that the
// navigator calls in its own render. Compiled, that call is a hook call outside a component
// and React throws "Invalid hook call". There the function simply recomputes: it gets a
// fresh, empty cache each time, which is what the code did before it was compiled.
import * as React from "react";
import { degraded } from "../host/degrade";

interface Dispatcher {
  useMemoCache(size: number): unknown[];
}
interface SharedInternals {
  H: Dispatcher | null;
}
const internals = (
  React as unknown as {
    __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE?: SharedInternals;
  }
).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
const empty = Symbol.for("react.memo_cache_sentinel");

// React's "Invalid hook call" (development) and error #321 (production).
const invalidHookCall = (error: unknown) =>
  error instanceof Error && /Invalid hook call|Minified React error #321/.test(error.message);

export function c(size: number): unknown[] {
  const dispatcher = internals?.H;
  if (dispatcher) {
    try {
      return dispatcher.useMemoCache(size);
    } catch (error) {
      if (!invalidHookCall(error)) throw error;
    }
  }
  degraded(
    "C32_PLATFORM_API",
    "A function the React Compiler compiled was called outside a component's render (a render prop called as a function). It recomputes each call, without memoizing.",
    "react-compiler-runtime-outside-render",
  );
  return Array.from({ length: size }, () => empty);
}
