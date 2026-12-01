// `react-native-gesture-handler/ReanimatedSwipeable` and `/Swipeable`: a row with
// swipe actions. A remote cannot swipe, so the row draws its children and no action
// panels, and the methods that open or close the panels do nothing.
import { Fragment, createElement, forwardRef, useImperativeHandle, type ReactNode } from "react";
import { degraded } from "../host/degrade";

export interface SwipeableMethods {
  close(): void;
  openLeft(): void;
  openRight(): void;
  reset(): void;
}
export const SwipeDirection = Object.freeze({ LEFT: "left", RIGHT: "right" } as const);

interface SwipeableProps {
  readonly children?: ReactNode;
  readonly [prop: string]: unknown;
}
export const Swipeable = forwardRef<SwipeableMethods, SwipeableProps>(function Swipeable(
  { children },
  ref,
) {
  degraded(
    "C32_PLATFORM_API",
    "Swipeable rows cannot be swiped with a remote; the row draws its children and no swipe actions, and its methods do nothing",
    "gesture-handler-swipeable",
  );
  useImperativeHandle(ref, () => ({ close() {}, openLeft() {}, openRight() {}, reset() {} }));
  return createElement(Fragment, null, children as ReactNode);
});
export const ReanimatedSwipeable = Swipeable;
export default Swipeable;
