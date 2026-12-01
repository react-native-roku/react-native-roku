/**
 * `react-native/Libraries/Core/ExceptionsManager`: error reporters (PostHog,
 * Sentry) wrap `handleException`. Roku has no red box, so an exception that
 * reaches it goes to `console.error`, where the app's own reporting can see it.
 */
export class SyntheticError extends Error {
  override name = "";
}
export const decoratedExtraDataKey = "RN$ErrorExtraDataKey";
export function handleException(error: unknown, isFatal?: boolean): void {
  console.error(isFatal ? "Fatal error:" : "Error:", error);
}
export function installConsoleErrorReporter(): void {}
export function unstable_setExceptionDecorator(_decorator?: unknown): void {}
export default {
  decoratedExtraDataKey,
  handleException,
  installConsoleErrorReporter,
  SyntheticError,
  unstable_setExceptionDecorator,
};
