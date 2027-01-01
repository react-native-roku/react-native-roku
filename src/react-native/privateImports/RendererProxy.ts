import { UIManager } from "../nativeModules";

/** Generated commands follow the same unsupported-view policy as explicit UIManager calls. */
export function dispatchCommand(_view: unknown, _name: string, _args: readonly unknown[]): void {
  UIManager.dispatchViewManagerCommand();
}
