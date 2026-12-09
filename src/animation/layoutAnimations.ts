import { keyframeCompletions, noteLayoutAnimation } from "./layoutAnimationNote";

/**
 * Reanimated's layout animation builders: `entering={FadeIn.duration(300)}`,
 * `exiting={SlideOutLeft}`, `layout={LinearTransition.springify()}`. A Roku build does not
 * animate a view as it mounts, unmounts or moves (the `entering`, `exiting` and `layout` props are
 * dropped by the animated components), so the builders only have to exist and chain: every method
 * returns the builder and nothing is configured. Using one says so once in development.
 */

export interface LayoutAnimationBuilder {
  duration(...args: unknown[]): this;
  delay(...args: unknown[]): this;
  springify(...args: unknown[]): this;
  damping(...args: unknown[]): this;
  mass(...args: unknown[]): this;
  stiffness(...args: unknown[]): this;
  overshootClamping(...args: unknown[]): this;
  restDisplacementThreshold(...args: unknown[]): this;
  restSpeedThreshold(...args: unknown[]): this;
  dampingRatio(...args: unknown[]): this;
  energyThreshold(...args: unknown[]): this;
  easing(...args: unknown[]): this;
  rotate(...args: unknown[]): this;
  randomDelay(...args: unknown[]): this;
  reduceMotion(...args: unknown[]): this;
  withInitialValues(...args: unknown[]): this;
  withCallback(...args: unknown[]): this;
  build(): () => Record<string, never>;
}
export interface LayoutAnimationBuilderClass {
  new (): LayoutAnimationBuilder;
  duration(...args: unknown[]): LayoutAnimationBuilder;
  delay(...args: unknown[]): LayoutAnimationBuilder;
  springify(...args: unknown[]): LayoutAnimationBuilder;
  damping(...args: unknown[]): LayoutAnimationBuilder;
  mass(...args: unknown[]): LayoutAnimationBuilder;
  stiffness(...args: unknown[]): LayoutAnimationBuilder;
  overshootClamping(...args: unknown[]): LayoutAnimationBuilder;
  restDisplacementThreshold(...args: unknown[]): LayoutAnimationBuilder;
  restSpeedThreshold(...args: unknown[]): LayoutAnimationBuilder;
  dampingRatio(...args: unknown[]): LayoutAnimationBuilder;
  energyThreshold(...args: unknown[]): LayoutAnimationBuilder;
  easing(...args: unknown[]): LayoutAnimationBuilder;
  rotate(...args: unknown[]): LayoutAnimationBuilder;
  randomDelay(...args: unknown[]): LayoutAnimationBuilder;
  reduceMotion(...args: unknown[]): LayoutAnimationBuilder;
  withInitialValues(...args: unknown[]): LayoutAnimationBuilder;
  withCallback(...args: unknown[]): LayoutAnimationBuilder;
  build(): () => Record<string, never>;
  createInstance(): LayoutAnimationBuilder;
  readonly presetName: string;
}

const chainable = [
  "duration",
  "delay",
  "springify",
  "damping",
  "mass",
  "stiffness",
  "overshootClamping",
  "restDisplacementThreshold",
  "restSpeedThreshold",
  "dampingRatio",
  "energyThreshold",
  "easing",
  "rotate",
  "randomDelay",
  "reduceMotion",
  "withInitialValues",
  "withCallback",
] as const;

function builder(presetName: string): LayoutAnimationBuilderClass {
  class Builder {
    static readonly presetName = presetName;
    static createInstance(): LayoutAnimationBuilder {
      noteLayoutAnimation();
      return new Builder() as unknown as LayoutAnimationBuilder;
    }
    static build(): () => Record<string, never> {
      return Builder.createInstance().build();
    }
    build(): () => Record<string, never> {
      return () => ({});
    }
  }
  for (const method of chainable) {
    Object.defineProperty(Builder.prototype, method, {
      value(this: unknown) {
        return this;
      },
    });
    Object.defineProperty(Builder, method, {
      value() {
        return Builder.createInstance();
      },
    });
  }
  return Builder as unknown as LayoutAnimationBuilderClass;
}

/** The keyframes of a `Keyframe` animation (`{ 0: { opacity: 0 }, 100: { opacity: 1 } }`) are kept and not played. */
export class Keyframe {
  constructor(readonly definitions: Record<string, unknown>) {
    noteLayoutAnimation();
  }
  duration(..._args: unknown[]): this {
    return this;
  }
  delay(..._args: unknown[]): this {
    return this;
  }
  easing(..._args: unknown[]): this {
    return this;
  }
  reduceMotion(..._args: unknown[]): this {
    return this;
  }
  withCallback(callback: (finished: boolean) => void): this {
    if (typeof callback === "function") keyframeCompletions.set(this, callback);
    return this;
  }
  withInitialValues(..._args: unknown[]): this {
    return this;
  }
  build(): () => Record<string, never> {
    return () => ({});
  }
}
export class BaseAnimationBuilder {}
export class ComplexAnimationBuilder extends BaseAnimationBuilder {}
export class SharedTransition {
  constructor() {
    noteLayoutAnimation();
  }
  custom(..._args: unknown[]): this {
    return this;
  }
  progressAnimation(..._args: unknown[]): this {
    return this;
  }
  duration(..._args: unknown[]): this {
    return this;
  }
  defaultTransitionType(..._args: unknown[]): this {
    return this;
  }
  registerTransition(..._args: unknown[]): this {
    return this;
  }
  reduceMotion(..._args: unknown[]): this {
    return this;
  }
  static custom(..._args: unknown[]): SharedTransition {
    return new SharedTransition();
  }
}

export const FadeIn = builder("FadeIn");
export const FadeInRight = builder("FadeInRight");
export const FadeInLeft = builder("FadeInLeft");
export const FadeInUp = builder("FadeInUp");
export const FadeInDown = builder("FadeInDown");
export const FadeOut = builder("FadeOut");
export const FadeOutRight = builder("FadeOutRight");
export const FadeOutLeft = builder("FadeOutLeft");
export const FadeOutUp = builder("FadeOutUp");
export const FadeOutDown = builder("FadeOutDown");
export const SlideInRight = builder("SlideInRight");
export const SlideInLeft = builder("SlideInLeft");
export const SlideOutRight = builder("SlideOutRight");
export const SlideOutLeft = builder("SlideOutLeft");
export const SlideInUp = builder("SlideInUp");
export const SlideInDown = builder("SlideInDown");
export const SlideOutUp = builder("SlideOutUp");
export const SlideOutDown = builder("SlideOutDown");
export const ZoomIn = builder("ZoomIn");
export const ZoomInRotate = builder("ZoomInRotate");
export const ZoomInLeft = builder("ZoomInLeft");
export const ZoomInRight = builder("ZoomInRight");
export const ZoomInUp = builder("ZoomInUp");
export const ZoomInDown = builder("ZoomInDown");
export const ZoomInEasyUp = builder("ZoomInEasyUp");
export const ZoomInEasyDown = builder("ZoomInEasyDown");
export const ZoomOut = builder("ZoomOut");
export const ZoomOutRotate = builder("ZoomOutRotate");
export const ZoomOutLeft = builder("ZoomOutLeft");
export const ZoomOutRight = builder("ZoomOutRight");
export const ZoomOutUp = builder("ZoomOutUp");
export const ZoomOutDown = builder("ZoomOutDown");
export const ZoomOutEasyUp = builder("ZoomOutEasyUp");
export const ZoomOutEasyDown = builder("ZoomOutEasyDown");
export const BounceIn = builder("BounceIn");
export const BounceInDown = builder("BounceInDown");
export const BounceInUp = builder("BounceInUp");
export const BounceInLeft = builder("BounceInLeft");
export const BounceInRight = builder("BounceInRight");
export const BounceOut = builder("BounceOut");
export const BounceOutDown = builder("BounceOutDown");
export const BounceOutUp = builder("BounceOutUp");
export const BounceOutLeft = builder("BounceOutLeft");
export const BounceOutRight = builder("BounceOutRight");
export const FlipInXUp = builder("FlipInXUp");
export const FlipInYLeft = builder("FlipInYLeft");
export const FlipInXDown = builder("FlipInXDown");
export const FlipInYRight = builder("FlipInYRight");
export const FlipInEasyX = builder("FlipInEasyX");
export const FlipInEasyY = builder("FlipInEasyY");
export const FlipOutXUp = builder("FlipOutXUp");
export const FlipOutYLeft = builder("FlipOutYLeft");
export const FlipOutXDown = builder("FlipOutXDown");
export const FlipOutYRight = builder("FlipOutYRight");
export const FlipOutEasyX = builder("FlipOutEasyX");
export const FlipOutEasyY = builder("FlipOutEasyY");
export const StretchInX = builder("StretchInX");
export const StretchInY = builder("StretchInY");
export const StretchOutX = builder("StretchOutX");
export const StretchOutY = builder("StretchOutY");
export const LightSpeedInRight = builder("LightSpeedInRight");
export const LightSpeedInLeft = builder("LightSpeedInLeft");
export const LightSpeedOutRight = builder("LightSpeedOutRight");
export const LightSpeedOutLeft = builder("LightSpeedOutLeft");
export const PinwheelIn = builder("PinwheelIn");
export const PinwheelOut = builder("PinwheelOut");
export const RotateInDownLeft = builder("RotateInDownLeft");
export const RotateInDownRight = builder("RotateInDownRight");
export const RotateInUpLeft = builder("RotateInUpLeft");
export const RotateInUpRight = builder("RotateInUpRight");
export const RotateOutDownLeft = builder("RotateOutDownLeft");
export const RotateOutDownRight = builder("RotateOutDownRight");
export const RotateOutUpLeft = builder("RotateOutUpLeft");
export const RotateOutUpRight = builder("RotateOutUpRight");
export const RollInLeft = builder("RollInLeft");
export const RollInRight = builder("RollInRight");
export const RollOutLeft = builder("RollOutLeft");
export const RollOutRight = builder("RollOutRight");
export const Layout = builder("Layout");
export const LinearTransition = builder("LinearTransition");
export const FadingTransition = builder("FadingTransition");
export const SequencedTransition = builder("SequencedTransition");
export const JumpingTransition = builder("JumpingTransition");
export const CurvedTransition = builder("CurvedTransition");
export const EntryExitTransition = builder("EntryExitTransition");
