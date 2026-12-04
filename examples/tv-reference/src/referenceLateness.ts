export const referenceSamplePeriodMs = 50;
export const latenessReportURL = "/tv-reference-lateness-report";
export type LatenessSample = readonly [dueAtMs: number, wokeAtMs: number];

export function observeLateness(now: () => number) {
  const startedAt = now();
  let previous = startedAt;
  const samples: LatenessSample[] = [];
  return {
    startedAt,
    samples,
    tick() {
      const at = now();
      samples.push([previous + referenceSamplePeriodMs, at]);
      previous = at;
    },
  };
}
