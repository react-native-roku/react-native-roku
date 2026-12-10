import { degraded, warnOnce } from "../host/degrade";
import { createElement, useEffect, useId, useState, useRef, type ReactNode } from "react";
import { useNativeHost } from "./nativeHostContext";
import { BackHandler } from "./environment";
import type { NativeElementProps, NativeRemotePressHandlers } from "./primitives";
import type { NativeFocusEvent } from "./focusEvents";
import {
  Easing,
  multiply,
  nativeAnimatedView,
  subtract,
  timing,
  Value,
} from "../animation/legacyAnimated";
let sequence = 0;

function notifyModal(callback: (() => void) | undefined): void {
  if (!callback) return;
  const warn = () =>
    warnOnce(
      "modal-lifecycle-callback",
      "C07_MODAL_CALLBACK",
      "A Modal callback failed. Modal presentation and Back handling continue.",
    );
  try {
    void Promise.resolve(callback()).catch(warn);
  } catch {
    warn();
  }
}

interface ModalProps extends NativeElementProps, NativeRemotePressHandlers {
  readonly backdropColor?: string | number;
  /** RN 0.86 drives presentation with animationType. */
  readonly animated?: boolean;
  /** Modal content owns focus and activation. */
  readonly hasTVPreferredFocus?: boolean;
  readonly removeClippedSubviews?: boolean;
  readonly children?: ReactNode;
  readonly visible?: boolean;
  readonly transparent?: boolean;
  readonly animationType?: "none" | "fade" | "slide";
  readonly onShow?: () => void;
  readonly onRequestClose?: () => void;
  readonly onDismiss?: () => void;
}
/** Roku has one scene viewport. React portals preserve context and escape parent clips. */
export function Modal({
  children,
  visible = true,
  transparent = false,
  animationType: requestedAnimation = "none",
  onShow,
  onRequestClose,
  onDismiss,
  backdropColor,
  style,
  onFocusCapture,
  ...accessibility
}: ModalProps) {
  // React Native shows a modal with an unknown animationType without animation.
  const animationType = ["none", "fade", "slide"].includes(requestedAnimation)
    ? requestedAnimation
    : "none";
  if (animationType !== requestedAnimation)
    degraded(
      "C03_MODAL_ANIMATION",
      `Modal animationType ${String(requestedAnimation)} is not none, fade or slide; the modal appears without animation.`,
    );
  const host = useNativeHost(),
    id = useId(),
    [order, setOrder] = useState(() => ++sequence),
    [present, setPresent] = useState(visible);
  const initialProgress = useRef(animationType === "none" ? 1 : 0);
  const progressRef = useRef<Value>(undefined);
  const callbacks = useRef({ onShow, onRequestClose, onDismiss, onFocusCapture });
  const presentation = useRef(0);
  // The last control focused inside this modal, to tell whether focus is still
  // inside when it closes.
  const focusedInside = useRef<string | null>(null);
  const [trackFocus] = useState(() => (event: NativeFocusEvent) => {
    focusedInside.current = event.target.nativeID;
    return callbacks.current.onFocusCapture?.(event);
  });
  callbacks.current = { onShow, onRequestClose, onDismiss, onFocusCapture };
  // A newly presented sibling belongs above already presented siblings.
  // Adjust this component's state before reconciling its portal children so
  // nested modals receive their later order. A closing reversal keeps the
  // existing presentation and cannot jump above its retained nested modal.
  if (visible && !present) {
    setPresent(true);
    setOrder(++sequence);
  }
  const mounted = visible || (animationType !== "none" && present);
  // An invisible modal has no presentation to drive. Preserve its original
  // initial value even if its animation option changes before it is shown.
  if (mounted && !progressRef.current) progressRef.current = new Value(initialProgress.current);
  const progress = progressRef.current;
  const modalID = `roku-modal-${id}`;
  useEffect(() => {
    if (!mounted) return;
    presentation.current++;
    // Like a dialog on Android TV and tvOS, closing returns focus to the
    // control that had it when the modal opened.
    const returnTo = host.input?.focusedID ?? null;
    focusedInside.current = null;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      // Effect registration order can differ from paint order. The presented
      // portal keeps Back when a dialog inside it isolates accessibility or
      // while the portal finishes its closing animation.
      const placement = host.placement(modalID);
      if (
        !host.active ||
        !placement ||
        placement.visible === false ||
        (placement.modalBlocked && !placement.containsActiveModalScope)
      )
        return false;
      notifyModal(callbacks.current.onRequestClose);
      return true;
    });
    return () => {
      subscription.remove();
      const generation = ++presentation.current;
      void host.whenCommitted().then(
        () => {
          if (presentation.current !== generation) return;
          notifyModal(callbacks.current.onDismiss);
          const input = host.input,
            focused = input?.focusedID ?? null;
          // Leave focus that onDismiss or the app already moved, or that is
          // still on a control outside the modal.
          if (
            !host.active ||
            !input ||
            !returnTo ||
            input.focusRequestPending ||
            (focused !== null && focused !== focusedInside.current && host.placement(focused))
          )
            return;
          host.placement(returnTo)?.view?.requestTVFocus();
        },
        () => {},
      );
    };
  }, [host, mounted, modalID]);
  useEffect(() => {
    let active = true;
    if (visible) setPresent(true);
    else if (!present) return;
    if (!progress) return;
    void host.whenCommitted().then(
      () => {
        if (!active) return;
        const complete = () => {
          if (!active) return;
          if (visible) notifyModal(callbacks.current.onShow);
          else setPresent(false);
        };
        if (animationType === "none") {
          progress.setValue(visible ? 1 : 0);
          complete();
        } else {
          timing(progress, {
            toValue: visible ? 1 : 0,
            duration: 300,
            easing: Easing.linear,
          }).start(({ finished }) => {
            if (finished) complete();
          });
        }
      },
      () => {},
    );
    return () => {
      active = false;
      progress.stopAnimation();
    };
  }, [host, visible, animationType, progress]);
  return mounted && progress
    ? host.portal(
        createElement(
          nativeAnimatedView(),
          {
            ...accessibility,
            nativeID: modalID,
            onFocusCapture: trackFocus,
            accessibilityViewIsModal: true,
            "aria-modal": true,
            style: [
              {
                position: "absolute",
                left: 0,
                top: 0,
                width: host.viewport.width,
                height: host.viewport.height,
                backgroundColor: "white",
              },
              style,
              {
                zIndex: 100000 + order,
                ...(transparent
                  ? { backgroundColor: "transparent" }
                  : backdropColor != null
                    ? { backgroundColor: backdropColor }
                    : {}),
                ...(animationType === "fade" ? { opacity: progress } : {}),
                ...(animationType === "slide"
                  ? {
                      transform: [
                        {
                          translateY: multiply(subtract(1, progress), host.viewport.height),
                        },
                      ],
                    }
                  : {}),
              },
            ],
          },
          children,
        ),
        id,
      )
    : null;
}
