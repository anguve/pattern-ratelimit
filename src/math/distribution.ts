import { mean, standardDeviation } from './statistics';

/**
 * Distribution-shape tests used to unmask "randomised" bots. A script that
 * waits `random(a, b)` or an exponential delay produces textbook
 * distributions; real people produce heavy-tailed, correlated think times.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */

/**
 * Kolmogorov–Smirnov statistic `D = supₓ |Fₙ(x) − F(x)|`.
 *
 * @param values - Sample (any order).
 * @param cdf - Theoretical cumulative distribution function.
 * @returns `D` in `[0, 1]` (`0` for an empty sample).
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function ksStatistic(values: readonly number[], cdf: (x: number) => number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  let d = 0;
  sorted.forEach((value, index) => {
    const f = cdf(value);
    d = Math.max(d, (index + 1) / n - f, f - index / n);
  });
  return d;
}

/**
 * Scaled KS distance `D·√n` to a uniform distribution on `[min, max]`
 * estimated from the sample — the fingerprint of `delay = random(a, b)`.
 * Under the uniform hypothesis `D·√n` is typically `< 0.8`; human think times
 * give values well above `2`.
 *
 * @param values - Intervals.
 * @returns `D·√n` (`0` for constant or tiny samples).
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function uniformFitDistance(values: readonly number[]): number {
  if (values.length < 3) return 0;
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (max === min) return 0;
  return ksStatistic(values, (x) => (x - min) / (max - min)) * Math.sqrt(values.length);
}

/**
 * Scaled KS distance `D·√n` to a shifted exponential distribution
 * `F(x) = 1 − e^{−(x − x₀)/β}` (`x₀ = min`, `β = mean − min`) — the
 * fingerprint of a bot emulating a Poisson process.
 *
 * @param values - Intervals.
 * @returns `D·√n` (`0` for constant or tiny samples).
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function exponentialFitDistance(values: readonly number[]): number {
  if (values.length < 3) return 0;
  const shift = Math.min(...values);
  const scale = mean(values) - shift;
  if (scale <= 0) return 0;
  return ksStatistic(values, (x) => 1 - Math.exp(-Math.max(0, x - shift) / scale)) * Math.sqrt(values.length);
}

/**
 * Goh–Barabási burstiness `B = (σ − μ) / (σ + μ)` in `[−1, 1]`:
 * `−1` periodic, `0` Poisson, `> 0` bursty (typical of human activity).
 *
 * @param values - Intervals.
 * @returns `B` (`0` for empty input).
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function burstiness(values: readonly number[]): number {
  const mu = mean(values);
  const sigma = standardDeviation(values);
  if (mu + sigma === 0) return 0;
  return (sigma - mu) / (sigma + mu);
}

/**
 * Goh–Barabási memory coefficient: Pearson correlation between consecutive
 * values, `M = corr(xᵢ, xᵢ₊₁)`. Human sessions show `M > 0` (slow periods
 * follow slow periods); pseudo-random generators give `M ≈ 0`.
 *
 * @param values - Series (use `ln Δ` for robustness to heavy tails).
 * @returns `M` in `[−1, 1]` (`0` when undefined).
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function memoryCoefficient(values: readonly number[]): number {
  if (values.length < 3) return 0;
  const a = values.slice(0, -1);
  const b = values.slice(1);
  const ma = mean(a);
  const mb = mean(b);
  let numerator = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < a.length; i++) {
    const x = (a[i] ?? 0) - ma;
    const y = (b[i] ?? 0) - mb;
    numerator += x * y;
    da += x * x;
    db += y * y;
  }
  if (da === 0 || db === 0) return 0;
  return numerator / Math.sqrt(da * db);
}
