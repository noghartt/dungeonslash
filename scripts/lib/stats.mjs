// Small statistics for judging measured shares against target bands (no dependencies).

/** Wilson score interval of a proportion `p` over `n` trials, z = 1.96 (95 %). Returns [lo, hi]; n = 0 → [0, 1]. */
export function wilson(p, n, z = 1.96) {
  if (!(n > 0)) return [0, 1];
  const d = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

/** Standard error of a proportion. */
export const stdErr = (p, n) => (n > 0 ? Math.sqrt((p * (1 - p)) / n) : Infinity);

/**
 * Judge a measured share against a band [lo, hi] (ruling #1093):
 *  - 'in'    the estimate is inside the band;
 *  - 'edge'  the estimate is outside, but its 95 % interval still reaches the band (the miss is within sampling noise): printed, never failed;
 *  - 'out'   the whole 95 % interval lies outside the band (this is what `--strict` fails on).
 * Returns { verdict, side: 'LOW'|'HIGH'|null, p, n, lo, hi, se, interval: [a, b] }.
 */
export function judgeShare(p, n, range) {
  const [lo, hi] = range;
  const interval = wilson(p, n);
  const se = stdErr(p, n);
  const side = p < lo ? 'LOW' : p > hi ? 'HIGH' : null;
  let verdict = 'in';
  if (side) verdict = (side === 'HIGH' ? interval[0] > hi : interval[1] < lo) ? 'out' : 'edge';
  return { verdict, side, p, n, lo, hi, se, interval };
}
