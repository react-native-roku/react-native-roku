/**
 * `LayoutAnimation` asks React Native to animate the next layout change. The
 * Roku host applies layout changes on the commit that carries them, so nothing
 * animates: every call is accepted, nothing is scheduled, and the end callback
 * of `configureNext` and the presets still fires, asynchronously, so code that
 * waits for the animation to finish carries on. The first call in development
 * says so once (`C32_PLATFORM_API`). The shapes `create` and the
 * presets return are React Native's.
 */
import { degraded, warnOnce } from "../host/degrade";

export type LayoutAnimationType =
  "spring" | "linear" | "easeInEaseOut" | "easeIn" | "easeOut" | "keyboard";
export type LayoutAnimationProperty = "opacity" | "scaleX" | "scaleY" | "scaleXY";
export interface LayoutAnimationAnim {
  readonly duration?: number;
  readonly delay?: number;
  readonly springDamping?: number;
  readonly initialVelocity?: number;
  readonly type?: LayoutAnimationType;
  readonly property?: LayoutAnimationProperty;
}
export interface LayoutAnimationConfig {
  readonly duration: number;
  readonly create?: LayoutAnimationAnim;
  readonly update?: LayoutAnimationAnim;
  readonly delete?: LayoutAnimationAnim;
}

function create(
  duration: number,
  type?: LayoutAnimationType,
  property?: LayoutAnimationProperty,
): LayoutAnimationConfig {
  return { duration, create: { type, property }, update: { type }, delete: { type, property } };
}
let presets: Readonly<Record<"easeInEaseOut" | "linear" | "spring", LayoutAnimationConfig>>;
function animationPresets() {
  return (presets ??= Object.freeze({
    easeInEaseOut: create(300, "easeInEaseOut", "opacity"),
    linear: create(500, "linear", "opacity"),
    spring: {
      duration: 700,
      create: { type: "linear", property: "opacity" },
      update: { type: "spring", springDamping: 0.4 },
      delete: { type: "linear", property: "opacity" },
    },
  }));
}
type Callback = () => void;
const warnCompletionFailure = () =>
  warnOnce(
    "layout-animation-callback",
    "C32_LAYOUT_ANIMATION_CALLBACK",
    "A LayoutAnimation completion callback failed. The layout still applies immediately.",
  );

function configureNext(
  _config?: LayoutAnimationConfig,
  onAnimationDidEnd?: Callback,
  _onAnimationDidFail?: Callback,
): void {
  degraded(
    "C32_PLATFORM_API",
    "LayoutAnimation does not animate on Roku: the next layout change applies at once. Animate a value with Animated or Reanimated where the motion matters.",
    "C32_PLATFORM_API:LayoutAnimation",
  );
  if (!onAnimationDidEnd) return;
  let delivered = false;
  const finish = () => {
    if (delivered) return;
    delivered = true;
    try {
      void Promise.resolve(onAnimationDidEnd()).catch(warnCompletionFailure);
    } catch {
      warnCompletionFailure();
    }
  };
  try {
    setTimeout(finish, 0);
  } catch {
    void Promise.resolve().then(finish);
  }
}
export const LayoutAnimation = Object.freeze({
  configureNext,
  create,
  Types: Object.freeze({
    spring: "spring",
    linear: "linear",
    easeInEaseOut: "easeInEaseOut",
    easeIn: "easeIn",
    easeOut: "easeOut",
    keyboard: "keyboard",
  } as const),
  Properties: Object.freeze({
    opacity: "opacity",
    scaleX: "scaleX",
    scaleY: "scaleY",
    scaleXY: "scaleXY",
  } as const),
  checkConfig: (..._args: unknown[]): void => undefined,
  get Presets() {
    return animationPresets();
  },
  easeInEaseOut: (onAnimationDidEnd?: Callback) =>
    configureNext(animationPresets().easeInEaseOut, onAnimationDidEnd),
  linear: (onAnimationDidEnd?: Callback) =>
    configureNext(animationPresets().linear, onAnimationDidEnd),
  spring: (onAnimationDidEnd?: Callback) =>
    configureNext(animationPresets().spring, onAnimationDidEnd),
  setEnabled: (_value: boolean): void => undefined,
});
