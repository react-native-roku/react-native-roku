import { RokuHostError } from "../scene/sceneGraph.types";

declare const __DEV__: boolean;
declare const __RNR_STRICT_FALLBACK_CODES__: false | readonly string[];

/** A channel explicitly requires this compatibility fallback to fail qualification. */
export class StrictFallbackError extends RokuHostError {}

/**
 * Rule 1 (docs/failure-policy.md): a feature that only changes appearance, or
 * that React Native apps use in ways Roku can only approximate, does the
 * closest reasonable thing instead of throwing. The first time each kind
 * happens in a development build, this says so once. Production builds are
 * silent: `__DEV__` is false there, so the reporting code and its strings are
 * left out of the bundle.
 *
 * `code` is the error code the same case used to throw and is the first
 * console argument, as in the other RNR_ warnings. `did` says what
 * react-native-roku drew or returned instead. `kind` separates several
 * fallbacks that share a code (for example one per unsupported value).
 */
export function degraded(code: string, did: string, kind: string = code): void {
  enforceStrictFallback(code);
  warnOnce(kind, code, did);
}

/** Check before any warning suppression so repeated reads also fail in strict mode. */
export function enforceStrictFallback(code: string): void {
  if (
    typeof __RNR_STRICT_FALLBACK_CODES__ !== "undefined" &&
    __RNR_STRICT_FALLBACK_CODES__ &&
    __RNR_STRICT_FALLBACK_CODES__.includes(code)
  )
    throw new StrictFallbackError(
      code,
      "This channel requires strict handling for this compatibility fallback.",
    );
}

/** One development warning per `key`, silent in production. `degraded` with the arguments in the other order. */
export function warnOnce(key: string, code: string, message: string): void {
  if (typeof __DEV__ !== "undefined" && __DEV__) report(key, code, message);
}

const reported = new Set<string>();

function report(key: string, code: string, message: string): void {
  if (reported.has(key)) return;
  reported.add(key);
  try {
    console.warn(code, message);
  } catch {
    // A detached debug console or throwing logger cannot prevent the fallback.
  }
}

/** Forget which kinds were reported. Tests use this; applications do not. */
export function resetDegradedForTests(): void {
  reported.clear();
}
export { resetDegradedForTests as resetDevWarnings };
