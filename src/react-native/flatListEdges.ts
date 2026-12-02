import { useCallback, useLayoutEffect, useRef } from "react";
import { warnOnce } from "../host/degrade";

/** Distances below this count as exactly at the edge, as upstream does. */
const EPSILON = 0.001;
/** Upstream's default, in viewport lengths. */
const DEFAULT_THRESHOLD = 2;

export interface EdgeProps {
  readonly onEndReached?: ((info: { distanceFromEnd: number }) => void) | null;
  readonly onEndReachedThreshold?: number | null;
  readonly onStartReached?: ((info: { distanceFromStart: number }) => void) | null;
  readonly onStartReachedThreshold?: number | null;
}

export interface EdgeMetrics {
  readonly offset?: number;
  readonly viewport?: number;
  /** Native content length along the scroll axis, header and footer included. */
  readonly content?: number;
}

/** An edge is reported only once the row at that edge has a declared or
 * measured length, so an estimate that later changes the content length
 * cannot report the same edge twice. */
export interface EdgeReadiness {
  readonly start: boolean;
  readonly end: boolean;
}

const warnEdgeCallback = () =>
  warnOnce(
    "list-edge-callback",
    "C05_LIST_EDGE_CALLBACK",
    "A list edge callback failed. Later edge notifications can still run.",
  );

function notifyEdge<T>(callback: (info: T) => void, info: T): void {
  try {
    void Promise.resolve(callback(info)).catch(warnEdgeCallback);
  } catch {
    warnEdgeCallback();
  }
}

/** Calls `onEndReached` and `onStartReached` when the visible range comes
 * within a threshold of either end of the content, once per content length,
 * and again after the list has been scrolled away from that edge or its
 * content has changed length. The metrics and the sent markers are refs: a
 * scroll that crosses nothing runs a few comparisons and renders nothing. */
export function useEdgeReached(props: EdgeProps, ready: EdgeReadiness, initialOffset: number) {
  const latest = useRef(props),
    readyRef = useRef(ready),
    metrics = useRef<{ offset: number; viewport: number; content: number | undefined }>({
      offset: initialOffset,
      viewport: 0,
      content: undefined,
    }),
    sentStart = useRef(0),
    sentEnd = useRef(0);
  latest.current = props;
  const evaluate = useCallback(() => {
    const { onEndReached, onStartReached } = latest.current,
      { offset, viewport, content } = metrics.current;
    if ((!onEndReached && !onStartReached) || content == null || viewport <= 0) return;
    let fromStart = offset,
      fromEnd = content - viewport - offset;
    if (fromStart < EPSILON) fromStart = 0;
    if (fromEnd < EPSILON) fromEnd = 0;
    const startLimit = (latest.current.onStartReachedThreshold ?? DEFAULT_THRESHOLD) * viewport,
      endLimit = (latest.current.onEndReachedThreshold ?? DEFAULT_THRESHOLD) * viewport,
      nearStart = fromStart <= startLimit,
      nearEnd = fromEnd <= endLimit;
    if (onEndReached && readyRef.current.end && nearEnd && content !== sentEnd.current) {
      sentEnd.current = content;
      notifyEdge(onEndReached, { distanceFromEnd: fromEnd });
    }
    if (onStartReached && readyRef.current.start && nearStart && content !== sentStart.current) {
      sentStart.current = content;
      notifyEdge(onStartReached, { distanceFromStart: fromStart });
    }
    if (!nearStart) sentStart.current = 0;
    if (!nearEnd) sentEnd.current = 0;
  }, []);
  const observe = useCallback(
    (next: EdgeMetrics) => {
      const current = metrics.current;
      metrics.current = {
        offset: next.offset ?? current.offset,
        viewport: next.viewport ?? current.viewport,
        content: next.content ?? current.content,
      };
      evaluate();
    },
    [evaluate],
  );
  // Measuring the rows at an edge can make it reportable without any new
  // scroll or content size event, so check again when that changes.
  const { start, end } = ready;
  useLayoutEffect(() => {
    readyRef.current = { start, end };
    evaluate();
  }, [start, end, evaluate]);
  return observe;
}
