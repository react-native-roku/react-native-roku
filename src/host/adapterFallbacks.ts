import { useMemo, type ReactNode } from "react";
import { degraded } from "./degrade";

function warn(name: string): void {
  degraded(
    "C01_ADAPTER_EXPORT",
    `${name} is unavailable on Roku; the app continues with a fallback.`,
    name,
  );
}

export function unavailableComponent(name: string, keepChildren = true) {
  return (props: {
    readonly children?: ReactNode;
    readonly [prop: string]: unknown;
  }): ReactNode => {
    warn(name);
    return keepChildren ? (props.children ?? null) : null;
  };
}

export function unavailableFunction<T>(name: string, idle: () => T) {
  return (..._args: unknown[]): T => {
    warn(name);
    return idle();
  };
}

export function unavailableHook<T>(name: string, idle: () => T) {
  return function useUnavailable(..._args: unknown[]): T {
    warn(name);
    return useMemo(idle, []);
  };
}

export function unavailableClass<T extends object>(name: string, idle: () => T) {
  return function Unavailable(this: object) {
    warn(name);
    return Object.assign(this, idle());
  } as unknown as { new (...args: unknown[]): T };
}
