import { warnOnce } from "../host/degrade";

function warnObserverFailure(): void {
  warnOnce(
    "media-observer",
    "C31_MEDIA_OBSERVER",
    "A media observer failed. The decoder state and subsequent observations are kept.",
  );
}

/** These are native notifications. A consumer's callback does not own their scheduling. */
export function notifyMediaObserver<Args extends unknown[]>(
  observer: ((...args: Args) => void) | undefined,
  ...args: Args
): void {
  if (!observer) return;
  try {
    void Promise.resolve(observer(...args)).catch(warnObserverFailure);
  } catch {
    warnObserverFailure();
  }
}
