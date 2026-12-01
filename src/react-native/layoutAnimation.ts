/**
 * `LayoutAnimation` asks React Native to animate the next layout change. The
 * Roku host applies layout changes on the commit that carries them, so nothing
 * animates: every call is accepted, nothing is scheduled, and the end callback
 * of `configureNext` and the presets still fires, asynchronously, so code that
 * waits for the animation to finish carries on. The shapes `create` and the
 * presets return are React Native's.
 */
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
const Presets = Object.freeze({
  easeInEaseOut: create(300, "easeInEaseOut", "opacity"),
  linear: create(500, "linear", "opacity"),
  spring: {
    duration: 700,
    create: { type: "linear", property: "opacity" },
    update: { type: "spring", springDamping: 0.4 },
    delete: { type: "linear", property: "opacity" },
  } as LayoutAnimationConfig,
});
type Callback = () => void;
function configureNext(
  _config?: LayoutAnimationConfig,
  onAnimationDidEnd?: Callback,
  _onAnimationDidFail?: Callback,
): void {
  if (onAnimationDidEnd) setTimeout(onAnimationDidEnd, 0);
}
const preset = (config: LayoutAnimationConfig) => (onAnimationDidEnd?: Callback) =>
  configureNext(config, onAnimationDidEnd);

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
  Presets,
  easeInEaseOut: preset(Presets.easeInEaseOut),
  linear: preset(Presets.linear),
  spring: preset(Presets.spring),
  setEnabled: (_value: boolean): void => undefined,
});
