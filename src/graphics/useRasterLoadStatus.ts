import { useInsertionEffect, useLayoutEffect, useMemo, useRef } from "react";
import { imageProbeTimeoutMs } from "../react-native/imageProbe";

/** Observe each generated address until its Poster reports readiness, refusal or silence. */
export function useRasterLoadStatus(
  onFailure: () => void,
  attempt: unknown,
  whenCommitted: () => Promise<void>,
  address?: string,
) {
  const latest = useRef(onFailure);
  useInsertionEffect(() => {
    latest.current = onFailure;
  }, [onFailure]);
  const monitor = useMemo(() => {
    let source: string | undefined, pending: object | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = true,
      settled = false;
    const cancel = () => {
      pending = undefined;
      clearTimeout(timer);
      timer = undefined;
    };
    const watch = () => {
      if (!active || settled || !source || timer !== undefined || pending) return;
      const request = (pending = {});
      const failed = latest.current;
      void whenCommitted().then(
        () => {
          if (pending !== request) return;
          pending = undefined;
          timer = setTimeout(() => {
            settled = true;
            timer = undefined;
            failed();
          }, imageProbeTimeoutMs);
        },
        () => {
          if (pending === request) pending = undefined;
        },
      );
    };
    return {
      source(uri: string) {
        if (source !== uri) {
          if (source !== undefined) settled = false;
          source = uri;
          cancel();
        }
        watch();
      },
      activate() {
        active = true;
        watch();
      },
      retire() {
        active = false;
        cancel();
      },
      events: Object.freeze({
        loadStatus(value: unknown) {
          if (!active) return;
          if (value === "loading") {
            settled = false;
            watch();
          } else if (!settled && (value === "ready" || value === "failed")) {
            settled = true;
            cancel();
            if (value === "failed") latest.current();
          }
        },
      }),
    };
  }, [attempt, whenCommitted]);
  useLayoutEffect(() => {
    monitor.activate();
    return monitor.retire;
  }, [monitor]);
  useLayoutEffect(() => {
    if (address) monitor.source(address);
  }, [monitor, address]);
  return monitor;
}
