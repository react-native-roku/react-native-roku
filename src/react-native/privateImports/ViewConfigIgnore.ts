/**
 * `react-native/Libraries/NativeComponent/ViewConfigIgnore`: view configs mark
 * event handlers that only some platforms register. Roku registers none, so
 * the entries are returned as they are and the view config is never read.
 */
export function ConditionallyIgnoredEventHandlers<T>(value: T): T {
  return value;
}
export function DynamicallyInjectedByGestureHandler<T>(object: T): T {
  return object;
}
export const isIgnored = (_value: unknown): boolean => false;
