/**
 * The way out of the hero when the scroll cue is clicked: up in three jumps
 * with a breath after each, through the clouds, a moment with the planet, down
 * into the page. Times in ms, positions as a share of the way.
 */
const SNAP = (t: number) => 1 - Math.pow(1 - t, 4);
const DRIFT = (t: number) => t;
const GLIDE = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const STAGES: readonly { until: number; at: number; ease: (t: number) => number }[] = [
  { until: 400, at: 0.110, ease: SNAP },
  { until: 620, at: 0.118, ease: DRIFT },
  { until: 1000, at: 0.205, ease: SNAP },
  { until: 1220, at: 0.215, ease: DRIFT },
  { until: 1600, at: 0.320, ease: SNAP },
  { until: 1760, at: 0.335, ease: DRIFT },
  { until: 2500, at: 0.640, ease: GLIDE },
  { until: 2950, at: 0.680, ease: DRIFT },
  { until: 3750, at: 1, ease: GLIDE },
];

export const TAKE_OFF_MS = STAGES[STAGES.length - 1].until;

/** How much of the way is done `ms` after the click. */
export function takeOff(ms: number): number {
  let from = 0, start = 0;
  for (const { until, at, ease } of STAGES) {
    if (ms < until) return from + (at - from) * ease(Math.max(0, ms - start) / (until - start));
    from = at;
    start = until;
  }
  return 1;
}
