/** Developer tooling that shared code calls without checking the platform. A
 * channel on a Roku has no developer menu and no systrace, so each call is an
 * accepted no-op that returns what React Native returns when the tool is off.
 * The menu items an app adds are kept nowhere and never run. */
const noop = (..._args: unknown[]): void => undefined;

export const DevMenu = Object.freeze({
  show: noop as () => void,
});

export const DevSettings = Object.freeze({
  addMenuItem: noop as (title: string, handler: () => unknown) => void,
  onFastRefresh: noop as () => void,
  reload: noop as (reason?: string) => void,
});

let asyncCookie = 0;
/** Profiling hooks. Tracing is never enabled, so nothing is recorded. */
export const Systrace = Object.freeze({
  isEnabled: (): boolean => false,
  setEnabled: noop as (enabled: boolean) => void,
  beginEvent: noop as (profileName?: string | (() => string), args?: unknown) => void,
  endEvent: noop as (args?: unknown) => void,
  beginAsyncEvent: (_profileName?: string | (() => string), _args?: unknown): number =>
    asyncCookie++,
  endAsyncEvent: noop as (
    profileName?: string | (() => string),
    cookie?: number,
    args?: unknown,
  ) => void,
  counterEvent: noop as (profileName?: string | (() => string), value?: number) => void,
});
