import {
  createContext,
  createElement,
  forwardRef,
  useImperativeHandle,
  useMemo,
  useRef,
  type ReactNode,
} from "react";
import type { DownloadedVideoRanges } from "./downloadedVideoRanges";
import type { VideoObservation, VideoSnapshot } from "./videoSession";
import { warnOnce } from "../host/degrade";

export interface SceneVideoLoad {
  readonly snapshot: VideoSnapshot;
  /** Configured source start in seconds, distinct from a measured frame. */
  readonly startPosition?: number;
}
export interface SceneVideoObserverProps {
  readonly children?: ReactNode;
  readonly onObservation?: (event: VideoObservation) => void;
  readonly onBufferingProgress?: (percentage: number) => void;
  readonly onLoad?: (event: SceneVideoLoad) => void;
}
export interface SceneVideoObserverRef {
  hasActiveSource(): boolean;
  getDownloadedTimeRanges(): DownloadedVideoRanges | undefined;
}
interface Source {
  snapshot(): DownloadedVideoRanges | undefined;
}

function createScope(latest: { current: SceneVideoObserverProps }) {
  const sources = new Set<Source>();
  return {
    attach(source: Source) {
      sources.add(source);
      if (sources.size > 1)
        warnOnce(
          "video-scope",
          "C30_VIDEO_SCOPE",
          "SceneVideoObserver needs one video. Wrap each view in its own observer.",
        );
      return () => {
        sources.delete(source);
      };
    },
    handlers(source: Source) {
      if (sources.size === 1 && sources.has(source)) return latest.current;
      return undefined;
    },
    ref: {
      hasActiveSource: () => sources.size === 1,
      getDownloadedTimeRanges: () =>
        sources.size === 1 ? sources.values().next().value?.snapshot() : undefined,
    },
  };
}

export const SceneVideoContext = createContext<ReturnType<typeof createScope> | null>(null);

/** Observes one descendant Video, including a view mounted by a dependency. */
export const SceneVideoObserver = forwardRef<SceneVideoObserverRef, SceneVideoObserverProps>(
  (props, ref) => {
    const latest = useRef(props);
    latest.current = props;
    const scope = useMemo(() => createScope(latest), []);
    useImperativeHandle(ref, () => scope.ref, [scope]);
    return createElement(SceneVideoContext.Provider, { value: scope }, props.children);
  },
);
SceneVideoObserver.displayName = "SceneVideoObserver";
