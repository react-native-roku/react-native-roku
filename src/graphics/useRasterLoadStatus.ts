import { useInsertionEffect, useLayoutEffect, useMemo, useRef } from "react";
import { imageProbeTimeoutMs } from "../react-native/imageProbe";

/** A generated Poster starts decoding after its native commit. A refused or silent decode
 * belongs to that attempt. Retiring the Poster cancels the deadline. */
export function useRasterLoadStatus(
  onFailure: () => void,
  attempt: unknown,
  enabled: boolean,
  whenCommitted: () => Promise<void>,
) {
  const latest = useRef(onFailure);
  useInsertionEffect(() => {
    latest.current = onFailure;
  }, [onFailure]);
  const monitor = useMemo(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let settled = false;
    const cancel = () => {
      clearTimeout(timer);
      timer = undefined;
    };
    const arm = () => {
      if (!settled && timer === undefined) {
        const failed = latest.current;
        timer = setTimeout(() => {
          settled = true;
          timer = undefined;
          failed();
        }, imageProbeTimeoutMs);
      }
    };
    const events = Object.freeze({
      loadStatus(value: unknown) {
        if (value === "loading") {
          settled = false;
          arm();
        } else if (value === "ready" || value === "failed") {
          if (settled) return;
          settled = true;
          cancel();
          if (value === "failed") latest.current();
        }
      },
    });
    return { events, arm, cancel };
  }, [attempt, enabled]);
  useLayoutEffect(() => {
    if (!enabled) return;
    let live = true;
    void whenCommitted().then(
      () => {
        if (live) monitor.arm();
      },
      () => {},
    );
    return () => {
      live = false;
      monitor.cancel();
    };
  }, [enabled, monitor, whenCommitted]);
  return monitor.events;
}
