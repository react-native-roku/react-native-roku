import { warnOnce } from "../host/degrade";
import type { LayoutRect } from "../layout/flexLayout";
import type { NativeHostContextValue } from "./nativeHostContext";
import { findNodeHandle, viewForNativeTag, type NativeViewHandle } from "./nativeViewHandle";

type PointerKind =
  "pointerCancel" | "pointerDown" | "pointerEnter" | "pointerLeave" | "pointerMove" | "pointerUp";
type TouchKind = "touchCancel" | "touchEnd" | "touchMove" | "touchStart";
interface PointerData {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly clientX: number;
  readonly clientY: number;
  readonly button?: number;
  readonly buttons?: number;
  readonly pressure?: number;
}
interface TouchPoint {
  readonly identifier: number;
  readonly pageX: number;
  readonly pageY: number;
  readonly locationX?: number;
  readonly locationY?: number;
  readonly target: number;
  readonly timestamp?: number;
}
interface TouchData {
  readonly changedTouches: readonly TouchPoint[];
  readonly touches: readonly TouchPoint[];
}
interface AccessibilityActionData {
  readonly actionName: string;
}
type Observation<Kind, Data> = {
  readonly type: Kind;
  readonly target: number;
  readonly nativeEvent: Data;
  readonly timeStamp?: number;
};
type ViewObservation =
  | Observation<PointerKind, PointerData>
  | Observation<TouchKind, TouchData>
  | Observation<"accessibilityAction", AccessibilityActionData>;

/** Optional observations from a host with a pointer, touch, or accessibility input source. */
export interface NativeViewInput {
  subscribe(receive: (event: ViewObservation) => boolean): () => void;
}

interface ViewEvent<Data> {
  readonly type: string;
  readonly target: NativeViewHandle;
  readonly currentTarget: NativeViewHandle;
  readonly nativeEvent: Data & { readonly target: number | undefined };
  readonly bubbles: boolean;
  readonly cancelable: boolean;
  readonly timeStamp: number;
  readonly eventPhase: 1 | 2 | 3;
  readonly defaultPrevented: boolean;
  stopPropagation(): void;
  isPropagationStopped(): boolean;
  preventDefault(): void;
  isDefaultPrevented(): boolean;
  persist(): void;
}
export type NativeGuideLayoutEvent = ViewEvent<{ readonly layout: LayoutRect }>;
type Handler<Data> = (event: ViewEvent<Data>) => void;
type Decision = (event: ViewEvent<TouchData>) => boolean;
export interface NativeGuideInputHandlers {
  readonly onAccessibilityAction?: Handler<AccessibilityActionData>;
  readonly onPointerCancel?: Handler<PointerData>;
  readonly onPointerCancelCapture?: Handler<PointerData>;
  readonly onPointerDown?: Handler<PointerData>;
  readonly onPointerDownCapture?: Handler<PointerData>;
  readonly onPointerEnter?: Handler<PointerData>;
  readonly onPointerEnterCapture?: Handler<PointerData>;
  readonly onPointerLeave?: Handler<PointerData>;
  readonly onPointerLeaveCapture?: Handler<PointerData>;
  readonly onPointerMove?: Handler<PointerData>;
  readonly onPointerMoveCapture?: Handler<PointerData>;
  readonly onPointerUp?: Handler<PointerData>;
  readonly onPointerUpCapture?: Handler<PointerData>;
  readonly onTouchCancel?: Handler<TouchData>;
  readonly onTouchEnd?: Handler<TouchData>;
  readonly onTouchEndCapture?: Handler<TouchData>;
  readonly onTouchMove?: Handler<TouchData>;
  readonly onTouchStart?: Handler<TouchData>;
  readonly onStartShouldSetResponder?: Decision;
  readonly onStartShouldSetResponderCapture?: Decision;
  readonly onMoveShouldSetResponder?: Decision;
  readonly onMoveShouldSetResponderCapture?: Decision;
  readonly onResponderStart?: Handler<TouchData>;
  readonly onResponderEnd?: Handler<TouchData>;
  readonly onResponderGrant?: Handler<TouchData>;
  readonly onResponderMove?: Handler<TouchData>;
  readonly onResponderReject?: Handler<TouchData>;
  readonly onResponderRelease?: Handler<TouchData>;
  readonly onResponderTerminate?: Handler<TouchData>;
  readonly onResponderTerminationRequest?: Decision;
}

const pointerHandlers = {
  pointerCancel: ["onPointerCancelCapture", "onPointerCancel"],
  pointerDown: ["onPointerDownCapture", "onPointerDown"],
  pointerEnter: ["onPointerEnterCapture", "onPointerEnter"],
  pointerLeave: ["onPointerLeaveCapture", "onPointerLeave"],
  pointerMove: ["onPointerMoveCapture", "onPointerMove"],
  pointerUp: ["onPointerUpCapture", "onPointerUp"],
} as const;
const touchHandlers = {
  touchCancel: [undefined, "onTouchCancel"],
  touchEnd: ["onTouchEndCapture", "onTouchEnd"],
  touchMove: [undefined, "onTouchMove"],
  touchStart: [undefined, "onTouchStart"],
} as const;
const responderHandlers = [
  "onStartShouldSetResponderCapture",
  "onStartShouldSetResponder",
  "onMoveShouldSetResponderCapture",
  "onMoveShouldSetResponder",
  "onResponderStart",
  "onResponderEnd",
  "onResponderGrant",
  "onResponderMove",
  "onResponderReject",
  "onResponderRelease",
  "onResponderTerminate",
  "onResponderTerminationRequest",
] as const;
const inputHandlers = [
  "onAccessibilityAction",
  ...Object.values(pointerHandlers).flat(),
  ...Object.values(touchHandlers).flat(),
  ...responderHandlers,
] as const;
export function hasGuideInputHandlers(props: NativeGuideInputHandlers) {
  return inputHandlers.some((key) => key !== undefined && props[key]);
}

function eventFor<Data>(
  type: string,
  target: NativeViewHandle,
  nativeEvent: Data & { readonly target: number | undefined },
  timeStamp: number,
  bubbles: boolean,
  cancelable: boolean,
) {
  let stopped = false;
  let prevented = false;
  return {
    get stopped() {
      return stopped;
    },
    get prevented() {
      return prevented;
    },
    at(
      currentTarget: NativeViewHandle,
      eventPhase: ViewEvent<Data>["eventPhase"],
    ): ViewEvent<Data> {
      return {
        type,
        target,
        currentTarget,
        nativeEvent,
        timeStamp,
        bubbles,
        cancelable,
        eventPhase,
        get defaultPrevented() {
          return prevented;
        },
        stopPropagation() {
          stopped = true;
        },
        isPropagationStopped: () => stopped,
        preventDefault() {
          if (cancelable) prevented = true;
        },
        isDefaultPrevented: () => prevented,
        persist() {},
      };
    },
  };
}

export function guideLayoutEvent(
  view: NativeViewHandle,
  layout: LayoutRect,
): NativeGuideLayoutEvent {
  return eventFor(
    "layout",
    view,
    { layout, target: findNodeHandle(view) ?? undefined },
    Date.now(),
    false,
    false,
  ).at(view, 2);
}

const warnGuideInput = () =>
  warnOnce(
    "guide-input-callback",
    "C07_GUIDE_INPUT_CALLBACK",
    "A view input callback failed. Other observers can still receive the host event.",
  );
function notify<Data>(handler: Handler<Data> | Decision | undefined, event: ViewEvent<Data>) {
  if (typeof handler !== "function") return;
  try {
    const result: unknown = (handler as Handler<Data>)(event);
    if (result && (typeof result === "object" || typeof result === "function"))
      void Promise.resolve(result).catch(warnGuideInput);
    return result;
  } catch {
    warnGuideInput();
  }
}

type Guide = { view: NativeViewHandle; read(): NativeGuideInputHandlers };
const routes = new WeakMap<NativeHostContextValue, ReturnType<typeof createRoute>>();
export function registerGuideInput(host: NativeHostContextValue, guide: Guide) {
  let route = routes.get(host);
  if (!route) {
    route = createRoute(host);
    routes.set(host, route);
  }
  const remove = route.add(guide);
  return () => {
    if (remove() && routes.get(host) === route) routes.delete(host);
  };
}

function createRoute(host: NativeHostContextValue) {
  const guides = new Map<NativeViewHandle, Guide>();
  let responder: Guide | undefined;
  let unsubscribe: (() => void) | undefined;
  const live = (guide: Guide) => host.active && guides.get(guide.view) === guide;

  function dispatch(observation: ViewObservation) {
    const target = viewForNativeTag(observation.target);
    const placement = target && host.placement(target.nativeID);
    if (
      !target ||
      placement?.view !== target ||
      placement.visible === false ||
      placement.modalBlocked
    )
      return false;
    if (observation.type === "accessibilityAction" && placement.accessibilityHidden) return false;
    if ("pointerId" in observation.nativeEvent && placement.pointerEvents === "none") return false;

    const path: { guide: Guide; handlers: NativeGuideInputHandlers }[] = [];
    let next: typeof placement | undefined = placement;
    while (next) {
      const guide = next.view && guides.get(next.view);
      if (guide) path.push({ guide, handlers: guide.read() });
      next = next.parentID ? host.placement(next.parentID) : undefined;
    }
    const captures = [...path].reverse();
    const direct = observation.type === "accessibilityAction";
    const received = eventFor(
      observation.type,
      target,
      {
        ...observation.nativeEvent,
        target: observation.target,
      },
      observation.timeStamp ?? Date.now(),
      !direct,
      !direct,
    );
    type Data = typeof observation.nativeEvent;
    const invoke = (
      entry: (typeof path)[number],
      key: keyof NativeGuideInputHandlers | undefined,
      phase: 1 | 2 | 3,
    ) =>
      key && live(entry.guide)
        ? notify(
            entry.handlers[key] as Handler<Data> | undefined,
            received.at(entry.guide.view, entry.guide.view === target ? 2 : phase),
          )
        : undefined;

    if (direct) {
      if (path[0]?.guide.view === target) invoke(path[0], "onAccessibilityAction", 2);
      return received.prevented;
    }
    const kind = observation.type;
    const pair =
      kind in pointerHandlers
        ? pointerHandlers[kind as PointerKind]
        : touchHandlers[kind as TouchKind];
    if (!pair) return false;
    for (const entry of captures) {
      if (received.stopped) break;
      invoke(entry, pair[0], 1);
    }
    for (const entry of path) {
      if (received.stopped) break;
      invoke(entry, pair[1], 3);
    }

    if ("touches" in observation.nativeEvent) {
      const touch = eventFor(
        kind,
        target,
        { ...observation.nativeEvent, target: observation.target },
        observation.timeStamp ?? Date.now(),
        true,
        true,
      );
      const deliver = (
        guide: Guide,
        key: (typeof responderHandlers)[number],
        phase: 1 | 2 | 3 = 2,
      ) => {
        if (live(guide)) return notify(guide.read()[key], touch.at(guide.view, phase));
      };
      if (kind === "touchStart" || kind === "touchMove") {
        const capture =
          kind === "touchStart"
            ? "onStartShouldSetResponderCapture"
            : "onMoveShouldSetResponderCapture";
        const bubble =
          kind === "touchStart" ? "onStartShouldSetResponder" : "onMoveShouldSetResponder";
        const candidate =
          captures.find(({ guide }) => !touch.stopped && deliver(guide, capture, 1) === true)
            ?.guide ??
          path.find(({ guide }) => !touch.stopped && deliver(guide, bubble, 3) === true)?.guide;
        if (candidate && live(candidate) && candidate !== responder) {
          const previous = responder;
          if (previous && deliver(previous, "onResponderTerminationRequest") === false) {
            deliver(candidate, "onResponderReject");
          } else {
            responder = candidate;
            if (previous) deliver(previous, "onResponderTerminate");
            deliver(candidate, "onResponderGrant");
          }
        }
        if (responder)
          deliver(responder, kind === "touchStart" ? "onResponderStart" : "onResponderMove");
      } else if (responder) {
        const owner = responder;
        const cancelled = kind === "touchCancel";
        const finished = cancelled || observation.nativeEvent.touches.length === 0;
        if (finished) responder = undefined;
        deliver(owner, "onResponderEnd");
        if (finished) deliver(owner, cancelled ? "onResponderTerminate" : "onResponderRelease");
      }
      return received.prevented || touch.prevented;
    }
    return received.prevented;
  }
  return {
    add(guide: Guide) {
      guides.set(guide.view, guide);
      unsubscribe ??= host.viewInput!.subscribe((event) => {
        let prevented = false;
        if (host.active)
          host.runSync(() => {
            prevented = dispatch(event);
          });
        return prevented;
      });
      return () => {
        if (guides.get(guide.view) === guide) guides.delete(guide.view);
        if (responder === guide) responder = undefined;
        if (guides.size) return false;
        unsubscribe?.();
        unsubscribe = undefined;
        return true;
      };
    },
  };
}
