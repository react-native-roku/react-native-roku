import {
  Children,
  createElement,
  forwardRef,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Animated } from "../animation/legacyAnimated";
import { warnOnce } from "../host/degrade";
import { View } from "./primitives";

/**
 * `react-native-pager-view` on Roku. A pager shows one page at a time, so this
 * draws the current page only (`initialPage` first) in a View of the pager's
 * style; the other pages are not mounted until they are the current page. A
 * Roku has no touch swipe: the app moves between pages with `setPage` and
 * `setPageWithoutAnimation` (for example from a key press handler or a tab
 * bar), as it would on a phone without gestures. Both change the page at
 * once and report it through `onPageSelected` (and `onPageScroll` at offset
 * 0); `onPageScrollStateChanged` reports `idle`. Scrolling, overdrag and
 * `scrollEnabled` have nothing to act on.
 */
export type SetPageOptions = { animation?: "scroll" | "direct" };
export interface PagerViewOnPageSelectedEventData {
  position: number;
}
export interface PagerViewOnPageScrollEventData {
  position: number;
  offset: number;
}
export interface PageScrollStateChangedNativeEventData {
  pageScrollState: "idle" | "dragging" | "settling";
}
type NativeEvent<T> = { nativeEvent: T };
export interface PagerViewMethods {
  setPage(selectedPage: number, options?: SetPageOptions): void;
  setPageWithoutAnimation(selectedPage: number): void;
  setScrollEnabled(scrollEnabled: boolean): void;
}
export type PagerViewRef = PagerViewMethods;
export interface PagerViewProps {
  readonly children?: ReactNode;
  readonly style?: unknown;
  readonly initialPage?: number;
  readonly scrollEnabled?: boolean;
  readonly orientation?: "horizontal" | "vertical";
  readonly onPageSelected?: (event: NativeEvent<PagerViewOnPageSelectedEventData>) => void;
  readonly onPageScroll?: (event: NativeEvent<PagerViewOnPageScrollEventData>) => void;
  readonly onPageScrollStateChanged?: (
    event: NativeEvent<PageScrollStateChangedNativeEventData>,
  ) => void;
  readonly testID?: string;
  readonly nativeID?: string;
  readonly pageMargin?: number;
  readonly offscreenPageLimit?: number;
  readonly overScrollMode?: "auto" | "always" | "never";
  readonly overdrag?: boolean;
  readonly keyboardDismissMode?: "none" | "on-drag";
  readonly layoutDirection?: "ltr" | "rtl" | "locale";
  readonly lazy?: boolean;
  readonly lazyPreloadDistance?: number;
  readonly renderLazyPlaceholder?: (index: number) => ReactNode;
}

const warnPagerObserver = () =>
  warnOnce(
    "pager-observer",
    "C05_PAGER_CALLBACK",
    "A PagerView callback failed. The selected page and other notifications remain available.",
  );

function notifyPagerObserver<Value>(
  callback: ((event: NativeEvent<Value>) => void) | undefined,
  nativeEvent: Value,
): void {
  if (!callback) return;
  try {
    const result: unknown = callback({ nativeEvent });
    if (result != null && (typeof result === "object" || typeof result === "function"))
      void Promise.resolve(result).catch(warnPagerObserver);
  } catch {
    warnPagerObserver();
  }
}

const PagerView = forwardRef<PagerViewRef, PagerViewProps>((props, ref) => {
  const pages = Children.toArray(props.children);
  const last = Math.max(0, pages.length - 1);
  const [selected, select] = useState(() => Math.min(Math.max(0, props.initialPage ?? 0), last));
  const page = Math.min(selected, last);
  const latest = useRef({ props, page, last });
  latest.current = { props, page, last };
  const go = useCallback((requested: number) => {
    const { props: current, page: shown, last: end } = latest.current;
    const next = Math.min(Math.max(0, Math.trunc(requested) || 0), end);
    if (next === shown) return;
    latest.current = { ...latest.current, page: next };
    select(next);
    notifyPagerObserver(current.onPageScroll, { position: next, offset: 0 });
    notifyPagerObserver(current.onPageSelected, { position: next });
    notifyPagerObserver(current.onPageScrollStateChanged, { pageScrollState: "idle" });
  }, []);
  useImperativeHandle(
    ref,
    () => ({
      setPage: (selectedPage) => go(selectedPage),
      setPageWithoutAnimation: (selectedPage) => go(selectedPage),
      setScrollEnabled: () => undefined,
    }),
    [go],
  );
  return createElement(
    View,
    { style: props.style as never, testID: props.testID, nativeID: props.nativeID },
    pages.length ? createElement(View, { key: page, style: { flex: 1 } }, pages[page]) : undefined,
  );
});
PagerView.displayName = "PagerView";

const AnimatedPagerView = Animated.createAnimatedComponent(PagerView as never) as typeof PagerView;

/** The state and handlers the package's demo screens use, over the same `PagerView`. */
export function usePagerView({ pagesAmount }: { pagesAmount: number } = { pagesAmount: 0 }) {
  const ref = useRef<PagerViewRef>(null);
  const [pages, setPages] = useState<number[]>(() =>
    Array.from({ length: pagesAmount }, (_value, index) => index),
  );
  const [activePage, setActivePage] = useState(0);
  const [isAnimated, setIsAnimated] = useState(true);
  const [overdrag, setOverdrag] = useState(false);
  const [scrollEnabled, setScrollEnabled] = useState(true);
  const [scrollState, setScrollState] = useState("idle");
  const [progress, setProgress] = useState({ position: 0, offset: 0 });
  const onPageScrollOffset = useRef(new Animated.Value(0)).current;
  const onPageScrollPosition = useRef(new Animated.Value(0)).current;
  const onPageSelectedPosition = useRef(new Animated.Value(0)).current;
  const setPage = useCallback(
    (page: number, options?: SetPageOptions) =>
      isAnimated ? ref.current?.setPage(page, options) : ref.current?.setPageWithoutAnimation(page),
    [isAnimated],
  );
  const addPage = useCallback(() => setPages((all) => [...all, all.length]), []);
  const removePage = useCallback(
    () => setPages((all) => (all.length === 1 ? all : all.slice(0, all.length - 1))),
    [],
  );
  const onPageScroll = useMemo(
    () =>
      Animated.event(
        [{ nativeEvent: { offset: onPageScrollOffset, position: onPageScrollPosition } }],
        {
          listener: (...args: unknown[]) => {
            const { position, offset } = (args[0] as NativeEvent<PagerViewOnPageScrollEventData>)
              .nativeEvent;
            setProgress({ position, offset });
          },
        },
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const onPageSelected = useMemo(
    () =>
      Animated.event([{ nativeEvent: { position: onPageSelectedPosition } }], {
        listener: (...args: unknown[]) =>
          setActivePage(
            (args[0] as NativeEvent<PagerViewOnPageSelectedEventData>).nativeEvent.position,
          ),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const onPageScrollStateChanged = useCallback(
    (event: NativeEvent<PageScrollStateChangedNativeEventData>) =>
      setScrollState(event.nativeEvent.pageScrollState),
    [],
  );
  return {
    ref,
    activePage,
    isAnimated,
    pages,
    scrollState,
    scrollEnabled,
    progress,
    overdrag,
    setPage,
    addPage,
    removePage,
    toggleScroll: useCallback(() => setScrollEnabled((enabled) => !enabled), []),
    toggleAnimation: useCallback(() => setIsAnimated((animated) => !animated), []),
    setProgress,
    onPageScroll,
    onPageSelected,
    onPageScrollStateChanged,
    toggleOverdrag: useCallback(() => setOverdrag((enabled) => !enabled), []),
    AnimatedPagerView,
    PagerView,
  };
}
export type UsePagerViewProps = ReturnType<typeof usePagerView>;
export default PagerView;
