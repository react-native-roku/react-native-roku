import { RokuHostError } from "../scene/sceneGraph.types";
import type { DecayAnimation, SpringAnimation, Step } from "./sharedValue";

// A frame that arrives late advances the spring by at most this long, so a
// stalled JS turn slows the motion instead of jumping to the end (React
// Native's SpringAnimation does the same).
const MAX_FRAME_MS = 64;
// Decay stops once one frame moves the value by less than this.
const DECAY_STOP_DISTANCE = 0.1;

function requireNumber(from: unknown): number {
  if (typeof from !== "number")
    throw new RokuHostError(
      "C06_ANIMATION_VALUE",
      "Spring and decay animations need a numeric starting value",
    );
  return from;
}

/** A damped harmonic oscillator in closed form, the model React Native's
 * SpringAnimation uses. Time is kept in the closure so a frame costs a few
 * Math calls and no allocations. `velocity` is in units per second. */
export function springStep(animation: SpringAnimation, start: unknown, inherited?: number): Step {
  const from = requireNumber(start),
    to = animation.to,
    stiffness = animation.stiffness,
    initialVelocity = inherited ?? animation.velocity,
    v0 = -initialVelocity,
    zeta = animation.damping / (2 * Math.sqrt(stiffness * animation.mass)),
    omega0 = Math.sqrt(stiffness / animation.mass),
    omega1 = omega0 * Math.sqrt(1 - zeta * zeta),
    x0 = to - from,
    fastRate = zeta > 1 ? omega0 * (zeta + Math.sqrt((zeta - 1) * (zeta + 1))) : 0,
    slowRate = fastRate ? omega0 * (omega0 / fastRate) : 0,
    slowWeight = fastRate ? (fastRate * x0 + v0) / (fastRate - slowRate) : 0,
    clampOvershoot = animation.overshootClamping,
    maxFrameMs = animation.useElapsedTime ? Infinity : MAX_FRAME_MS;
  let frameTime = 0,
    lastElapsed = 0,
    lastVelocity = initialVelocity;
  const step: Step & { settled: boolean } = {
    duration: Infinity,
    target: to,
    settled: false,
    finish: animation.callback,
    velocity: () => lastVelocity,
    sample(elapsed: number) {
      frameTime += Math.min(Math.max(elapsed - lastElapsed, 0), maxFrameMs) / 1000;
      lastElapsed = elapsed;
      const t = frameTime;
      let position: number, velocity: number;
      if (zeta < 1) {
        const envelope = Math.exp(-zeta * omega0 * t),
          sin = Math.sin(omega1 * t),
          cos = Math.cos(omega1 * t),
          k = v0 + zeta * omega0 * x0;
        position = to - envelope * ((k / omega1) * sin + x0 * cos);
        velocity =
          zeta * omega0 * envelope * ((sin * k) / omega1 + x0 * cos) -
          envelope * (cos * k - omega1 * x0 * sin);
      } else if (zeta > 1) {
        const slow = slowWeight * Math.exp(-slowRate * t);
        const fast = (x0 - slowWeight) * Math.exp(-fastRate * t);
        position = to - slow - fast;
        velocity = slowRate * slow + fastRate * fast;
      } else {
        const envelope = Math.exp(-omega0 * t);
        position = to - envelope * (x0 + (v0 + omega0 * x0) * t);
        velocity = envelope * (v0 * (t * omega0 - 1) + t * x0 * (omega0 * omega0));
      }
      lastVelocity = velocity;
      // An underdamped spring has crossed its target by half a period. A late
      // sample can be back on the starting side after that first crossing.
      const overshooting =
        clampOvershoot &&
        ((from < to ? position > to : position < to) ||
          (animation.useElapsedTime && from !== to && zeta < 1 && t * omega1 >= Math.PI));
      if (
        overshooting ||
        (Math.abs(velocity) <= animation.restSpeedThreshold &&
          Math.abs(to - position) <= animation.restDisplacementThreshold)
      ) {
        step.settled = true;
        lastVelocity = 0;
        return to;
      }
      return position;
    },
  };
  return step;
}

/** Exponential slow-down from an initial velocity in units per millisecond. */
export function decayStep(animation: DecayAnimation, start: unknown): Step {
  const from = requireNumber(start),
    rate = 1 - animation.deceleration,
    reach = animation.velocity / rate;
  let last = from;
  const step: Step & { settled: boolean } = {
    duration: Infinity,
    settled: false,
    finish: animation.callback,
    get target() {
      return last;
    },
    sample(elapsed: number) {
      let value = from + reach * (1 - Math.exp(-rate * elapsed));
      const bounds = animation.clamp;
      if (bounds) {
        // Reaching a bound ends the motion there, in the direction it was going.
        if (animation.velocity < 0 && value <= bounds[0]) {
          value = bounds[0];
          step.settled = true;
        } else if (animation.velocity > 0 && value >= bounds[1]) {
          value = bounds[1];
          step.settled = true;
        }
      }
      // The first sample is the starting value; only later frames can settle.
      if (elapsed > 0 && Math.abs(last - value) < DECAY_STOP_DISTANCE) step.settled = true;
      last = value;
      return value;
    },
  };
  return step;
}
