/**
 * Pure descriptive-statistics helpers used by the detector.
 *
 * All functions are side-effect free, never throw for empty input and run in
 * O(n) (or O(n·k) for autocorrelation).
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */

/**
 * Restricts a number to the `[min, max]` range. `NaN` becomes `min`.
 *
 * @param value - The number to clamp.
 * @param min - Lower bound (default `0`).
 * @param max - Upper bound (default `1`).
 * @returns The clamped value.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function clamp(value: number, min = 0, max = 1): number {
  if (Number.isNaN(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Arithmetic mean `μ = (1/n) Σ xᵢ`.
 *
 * @param values - Sample values.
 * @returns The mean, or `0` for an empty sample.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (const value of values) sum += value;
  return sum / values.length;
}

/**
 * Population variance `σ² = (1/n) Σ (xᵢ − μ)²`.
 *
 * @param values - Sample values.
 * @param mu - Pre-computed mean (optional).
 * @returns The variance, or `0` for an empty sample.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function variance(values: readonly number[], mu: number = mean(values)): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (const value of values) sum += (value - mu) ** 2;
  return sum / values.length;
}

/**
 * Population standard deviation `σ = √σ²`.
 *
 * @param values - Sample values.
 * @returns The standard deviation, or `0` for an empty sample.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function standardDeviation(values: readonly number[]): number {
  return Math.sqrt(variance(values));
}

/**
 * Coefficient of variation `CV = σ / μ`.
 *
 * A Poisson process (memoryless, human-ish arrivals) has `CV ≈ 1`; bursty
 * human browsing is usually `> 1`; a scheduler firing every N seconds is
 * close to `0`.
 *
 * @param values - Sample values (must be non-negative to be meaningful).
 * @returns The CV, or `0` when the mean is `0` or the sample is empty.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function coefficientOfVariation(values: readonly number[]): number {
  const mu = mean(values);
  if (mu === 0) return 0;
  return Math.sqrt(variance(values, mu)) / mu;
}

/**
 * Median of a sample (does not mutate the input).
 *
 * @param values - Sample values.
 * @returns The median, or `0` for an empty sample.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] ?? 0;
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

/**
 * Converts ascending timestamps into inter-arrival intervals `Δᵢ = tᵢ − tᵢ₋₁`.
 * Negative differences (clock skew) are clamped to `0`.
 *
 * @param timestamps - Ascending epoch-ms timestamps.
 * @returns `n − 1` intervals in ms.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function intervals(timestamps: readonly number[]): number[] {
  const result: number[] = [];
  for (let i = 1; i < timestamps.length; i++) {
    result.push(Math.max(0, (timestamps[i] ?? 0) - (timestamps[i - 1] ?? 0)));
  }
  return result;
}

/**
 * Shannon entropy `H = −Σ pᵢ log₂ pᵢ` of a histogram.
 *
 * @param counts - Occurrences per bin (zero bins are ignored).
 * @returns Entropy in bits, `0` for an empty histogram.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function shannonEntropy(counts: Iterable<number>): number {
  const list = [...counts].filter((count) => count > 0);
  const total = list.reduce((acc, count) => acc + count, 0);
  if (total === 0) return 0;
  let entropy = 0;
  for (const count of list) {
    const p = count / total;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

/**
 * Sample autocorrelation at lag `k`:
 *
 * `r_k = Σ_{t=1}^{n−k} (x_t − μ)(x_{t+k} − μ) / Σ_{t=1}^{n} (x_t − μ)²`
 *
 * @param values - The series.
 * @param lag - Lag `k ≥ 1`.
 * @returns `r_k` in `[−1, 1]`, or `0` if undefined (constant series, bad lag).
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function autocorrelation(values: readonly number[], lag: number): number {
  const n = values.length;
  if (!Number.isInteger(lag) || lag < 1 || lag >= n) return 0;
  const mu = mean(values);
  let denominator = 0;
  for (const value of values) denominator += (value - mu) ** 2;
  if (denominator === 0) return 0;
  let numerator = 0;
  for (let t = 0; t < n - lag; t++) {
    numerator += ((values[t] ?? mu) - mu) * ((values[t + lag] ?? mu) - mu);
  }
  return numerator / denominator;
}

/**
 * Finds the lag (in `1..maxLag`, never beyond `n/2`) with the highest
 * autocorrelation.
 *
 * @param values - The series.
 * @param maxLag - Largest lag to evaluate.
 * @returns The best lag and its autocorrelation (`{ lag: 0, value: 0 }` if none).
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function maxAutocorrelation(
  values: readonly number[],
  maxLag: number,
): { lag: number; value: number } {
  const limit = Math.min(maxLag, Math.floor(values.length / 2));
  let best = { lag: 0, value: 0 };
  for (let lag = 1; lag <= limit; lag++) {
    const value = autocorrelation(values, lag);
    if (value > best.value) best = { lag, value };
  }
  return best;
}

/**
 * Lower bound of the Wilson score interval for a binomial proportion:
 *
 * `(p̂ + z²/2n − z·√(p̂(1 − p̂)/n + z²/4n²)) / (1 + z²/n)`
 *
 * Unlike the raw ratio `k/n`, it stays conservative for small samples
 * (1 failure out of 1 request ⇒ ≈ 0.21, not 1), so a single unlucky 404 never
 * looks like a scan while 10 out of 10 does (≈ 0.72).
 *
 * @param successes - Positive outcomes `k`.
 * @param trials - Trials `n`.
 * @param z - Normal quantile (default `1.96` ⇒ 95%).
 * @returns Lower bound in `[0, 1]` (`0` when `n = 0`).
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function wilsonLowerBound(successes: number, trials: number, z = 1.96): number {
  if (trials <= 0) return 0;
  const p = clamp(successes / trials);
  const z2 = z * z;
  const centre = p + z2 / (2 * trials);
  const margin = z * Math.sqrt((p * (1 - p)) / trials + z2 / (4 * trials * trials));
  return clamp((centre - margin) / (1 + z2 / trials));
}
