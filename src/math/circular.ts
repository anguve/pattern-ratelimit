import { clamp } from './statistics';

/**
 * Circular statistics: treat each event as an angle on a clock of period `T`
 * and test whether the angles cluster (phase locking). This is how cron jobs
 * and `setInterval` loops are caught even when they skip requests, which
 * breaks every interval-based method.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */

/**
 * Mean resultant length `R = |(1/n) Σ e^{iθₖ}|`, in `[0, 1]`.
 *
 * @param phases - Angles in radians.
 * @returns `R` (`0` = uniform, `1` = all angles identical).
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function meanResultantLength(phases: readonly number[]): number {
  if (phases.length === 0) return 0;
  let cos = 0;
  let sin = 0;
  for (const phase of phases) {
    cos += Math.cos(phase);
    sin += Math.sin(phase);
  }
  return Math.hypot(cos, sin) / phases.length;
}

/**
 * Rayleigh test p-value for non-uniformity of `n` angles with resultant `R`,
 * using Zar's approximation:
 *
 * `p ≈ exp(√(1 + 4n + 4(n² − Rₙ²)) − (1 + 2n))`, `Rₙ = n·R`.
 *
 * @param resultantLength - Mean resultant length `R`.
 * @param n - Number of angles.
 * @returns p-value in `[0, 1]`.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function rayleighPValue(resultantLength: number, n: number): number {
  if (n <= 0) return 1;
  const rn = clamp(resultantLength) * n;
  return clamp(Math.exp(Math.sqrt(1 + 4 * n + 4 * (n * n - rn * rn)) - (1 + 2 * n)));
}

/**
 * Converts a (Bonferroni-adjusted) p-value into a score:
 * `clamp((−log₁₀ p − from) / (to − from))`.
 *
 * @param pValue - p-value.
 * @param from - `−log₁₀ p` mapped to `0` (e.g. `3` ⇒ p = 0.001).
 * @param to - `−log₁₀ p` mapped to `1` (e.g. `8`).
 * @returns Score in `[0, 1]`.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function significanceScore(pValue: number, from: number, to: number): number {
  const surprise = -Math.log10(Math.max(pValue, Number.MIN_VALUE));
  return clamp((surprise - from) / (to - from));
}

/** Result of {@link scanPhaseLocking}. */
export interface PhaseLockResult {
  /** Period (ms) with the strongest phase locking. */
  periodMs: number;
  /** Mean resultant length at that period. */
  resultantLength: number;
  /** Raw Rayleigh p-value. */
  pValue: number;
  /** p-value after Bonferroni correction for the number of periods tried. */
  adjustedPValue: number;
}

/** Options for {@link scanPhaseLocking}. */
export interface PhaseScanOptions {
  /** Relative search width around each candidate (default `0.05` ⇒ ±5%). */
  searchWidth: number;
  /** Grid steps per candidate. */
  steps: number;
  /** Minimum number of periods the data must span. */
  minCycles: number;
}

/**
 * Searches for a period `T` around each candidate that maximises phase
 * locking of the timestamps (`θₖ = 2π (tₖ − t₀) / T`) and runs a Rayleigh test.
 *
 * Because many periods are tried, the p-value is Bonferroni-corrected by the
 * number of *independent* frequencies searched, `≈ 2w · span / T` per
 * candidate, so random human traffic does not produce false discoveries.
 *
 * @param timestamps - Ascending timestamps (ms).
 * @param candidates - Candidate periods (ms), e.g. the median interval.
 * @param options - Search options.
 * @returns The best period, or `null` if no candidate is testable.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function scanPhaseLocking(
  timestamps: readonly number[],
  candidates: readonly number[],
  options: PhaseScanOptions,
): PhaseLockResult | null {
  const n = timestamps.length;
  if (n < 3) return null;
  const t0 = timestamps[0] ?? 0;
  const span = (timestamps[n - 1] ?? 0) - t0;
  const offsets = timestamps.map((t) => t - t0);

  let best: { periodMs: number; resultantLength: number } | null = null;
  let trials = 0;
  for (const candidate of candidates) {
    if (!(candidate > 0) || span < options.minCycles * candidate) continue;
    trials += Math.max(1, (2 * options.searchWidth * span) / candidate);
    for (let step = 0; step <= options.steps; step++) {
      const period = candidate * (1 - options.searchWidth + (2 * options.searchWidth * step) / options.steps);
      const phases = offsets.map((offset) => (2 * Math.PI * offset) / period);
      const resultantLength = meanResultantLength(phases);
      if (best === null || resultantLength > best.resultantLength)
        best = { periodMs: period, resultantLength };
    }
  }
  if (best === null) return null;
  const pValue = rayleighPValue(best.resultantLength, n);
  return { ...best, pValue, adjustedPValue: clamp(pValue * trials) };
}

/** Result of {@link quantizationTest}. */
export interface QuantizationResult {
  /** Modulus (ms) where values cluster the most. */
  modulusMs: number;
  /** Mean resultant length of `value mod modulus`. */
  resultantLength: number;
  /** Bonferroni-adjusted Rayleigh p-value. */
  adjustedPValue: number;
}

/**
 * Detects clock quantisation: bots that `sleep(randint(a, b))` seconds, or
 * fire at whole seconds, produce values clustered modulo 1000 ms even when the
 * delays themselves look random. Humans are uniform modulo any small unit.
 *
 * @param series - Value series to test (e.g. intervals and raw timestamps).
 * @param moduli - Units to test, in ms (e.g. `[1000]`).
 * @returns The most significant clustering, or `null` with too little data.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function quantizationTest(
  series: readonly (readonly number[])[],
  moduli: readonly number[],
): QuantizationResult | null {
  let best: QuantizationResult | null = null;
  const trials = Math.max(1, series.length * moduli.length);
  for (const values of series) {
    if (values.length < 3) continue;
    for (const modulus of moduli) {
      const phases = values.map(
        (value) => (2 * Math.PI * (((value % modulus) + modulus) % modulus)) / modulus,
      );
      const resultantLength = meanResultantLength(phases);
      const adjustedPValue = clamp(rayleighPValue(resultantLength, values.length) * trials);
      if (best === null || adjustedPValue < best.adjustedPValue) {
        best = { modulusMs: modulus, resultantLength, adjustedPValue };
      }
    }
  }
  return best;
}
