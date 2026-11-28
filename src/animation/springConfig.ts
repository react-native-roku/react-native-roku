// Converts React Native's spring vocabularies to stiffness and damping, using
// the formulas in react-native's SpringConfig.js (mass is always 1).
const stiffnessFromOrigami = (value: number) => (value - 30) * 3.62 + 194;
const dampingFromOrigami = (value: number) => (value - 8) * 3 + 25;

export function springFromTensionAndFriction(tension: number, friction: number) {
  return {
    stiffness: stiffnessFromOrigami(tension),
    damping: dampingFromOrigami(friction),
  };
}

export function springFromBouncinessAndSpeed(bounciness: number, speed: number) {
  const normalize = (value: number, start: number, end: number) => (value - start) / (end - start),
    project = (n: number, start: number, end: number) => start + n * (end - start),
    mix = (t: number, start: number, end: number) => t * end + (1 - t) * start,
    quadraticOut = (t: number, start: number, end: number) => mix(2 * t - t * t, start, end);
  const friction1 = (x: number) => 0.0007 * x ** 3 - 0.031 * x ** 2 + 0.64 * x + 1.28,
    friction2 = (x: number) => 0.000044 * x ** 3 - 0.006 * x ** 2 + 0.36 * x + 2,
    friction3 = (x: number) => 0.00000045 * x ** 3 - 0.000332 * x ** 2 + 0.1078 * x + 5.84;
  const noBounce = (tension: number) =>
    tension <= 18 ? friction1(tension) : tension <= 44 ? friction2(tension) : friction3(tension);
  const b = project(normalize(bounciness / 1.7, 0, 20), 0, 0.8),
    s = normalize(speed / 1.7, 0, 20),
    tension = project(s, 0.5, 200),
    friction = quadraticOut(b, noBounce(tension), 0.01);
  return {
    stiffness: stiffnessFromOrigami(tension),
    damping: dampingFromOrigami(friction),
  };
}
