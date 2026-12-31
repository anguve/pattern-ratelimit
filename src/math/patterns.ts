import type { CycleMatch } from '../core/types';
import { clamp, median, shannonEntropy } from './statistics';

/**
 * Maps an interval to a logarithmic histogram bin:
 * `bin = ⌊log₂(max(Δ, 1)) · binsPerOctave⌋`.
 *
 * Log bins make "5s vs 5.2s" fall in the same bucket while "5s vs 60s" do not,
 * which is how a human would judge "the same delay".
 *
 * @param intervalMs - Interval in ms.
 * @param binsPerOctave - Bins per doubling of the interval.
 * @returns The integer bin index.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function logBin(intervalMs: number, binsPerOctave: number): number {
  return Math.floor(Math.log2(Math.max(intervalMs, 1)) * binsPerOctave);
}

/**
 * Normalised Shannon entropy of the log-binned intervals:
 * `H / log₂(min(n, referenceBins))`.
 *
 * `0` means every interval falls in a single bucket (metronome); values near
 * `1` mean delays are spread widely, as human think-time is.
 *
 * @param values - Intervals in ms.
 * @param binsPerOctave - Histogram resolution.
 * @param referenceBins - Bins used to compute the maximum entropy.
 * @returns Normalised entropy in `[0, 1]`.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function normalizedIntervalEntropy(
  values: readonly number[],
  binsPerOctave: number,
  referenceBins: number,
): number {
  if (values.length < 2) return 0;
  const counts = new Map<number, number>();
  for (const value of values) {
    const bin = logBin(value, binsPerOctave);
    counts.set(bin, (counts.get(bin) ?? 0) + 1);
  }
  const maxEntropy = Math.log2(Math.min(values.length, referenceBins));
  if (maxEntropy <= 0) return 0;
  return clamp(shannonEntropy(counts.values()) / maxEntropy);
}

/** Options for {@link detectCycle}. */
export interface CycleOptions {
  maxPeriod: number;
  relativeTolerance: number;
  absoluteToleranceMs: number;
  minRepetitions: number;
}

/**
 * Returns `true` when two intervals are "the same" within tolerance:
 * `|a − b| ≤ max(absTol, relTol · max(a, b))`.
 *
 * @param a - First interval (ms).
 * @param b - Second interval (ms).
 * @param options - Tolerances.
 * @returns Whether both intervals match.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function intervalsMatch(
  a: number,
  b: number,
  options: Pick<CycleOptions, 'relativeTolerance' | 'absoluteToleranceMs'>,
): boolean {
  const tolerance = Math.max(options.absoluteToleranceMs, options.relativeTolerance * Math.max(a, b));
  return Math.abs(a - b) <= tolerance;
}

/**
 * Detects a repeating cycle in an interval series.
 *
 * For every candidate period `p ∈ [1, maxPeriod]` (with at least
 * `minRepetitions` cycles of data) it measures
 * `matchRatio(p) = |{ i ≥ p : Δᵢ ≈ Δᵢ₋ₚ }| / (n − p)`.
 * The smallest period whose ratio is meaningfully the best wins, so a bot
 * doing `5s, 1m, 2m, 5s, 1m, 2m…` yields `period = 3`, `template ≈ [5000, 60000, 120000]`.
 *
 * @param values - Intervals in ms.
 * @param options - Search limits and tolerances.
 * @returns The best cycle found, or `null` if there is not enough data.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function detectCycle(values: readonly number[], options: CycleOptions): CycleMatch | null {
  const n = values.length;
  let best: { period: number; matchRatio: number } | null = null;
  // A longer period must beat a shorter one by this margin, so harmonics
  // (p, 2p, 3p…) of a real cycle never displace it.
  const margin = 0.05;

  for (let period = 1; period <= options.maxPeriod; period++) {
    if (n < period * options.minRepetitions) break;
    let matches = 0;
    for (let i = period; i < n; i++) {
      if (intervalsMatch(values[i] ?? 0, values[i - period] ?? 0, options)) matches++;
    }
    const matchRatio = matches / (n - period);
    if (best === null || matchRatio > best.matchRatio + margin) best = { period, matchRatio };
  }

  if (best === null) return null;
  const template: number[] = [];
  for (let position = 0; position < best.period; position++) {
    const column: number[] = [];
    for (let i = position; i < n; i += best.period) column.push(values[i] ?? 0);
    template.push(median(column));
  }
  return { period: best.period, matchRatio: best.matchRatio, template };
}

/**
 * Combines independent probabilities with a weighted noisy-OR:
 * `P = 1 − Π (1 − wᵢ · sᵢ)`.
 *
 * Unlike an average, one strong signal is enough to raise the score — a bot
 * only needs to give itself away in one dimension.
 *
 * @param scores - Signal scores in `[0, 1]`.
 * @param weights - Matching weights in `[0, 1]`.
 * @returns Combined probability in `[0, 1]`.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function noisyOr(scores: readonly number[], weights: readonly number[]): number {
  let complement = 1;
  scores.forEach((score, index) => {
    complement *= 1 - clamp(clamp(score) * clamp(weights[index] ?? 1));
  });
  return clamp(1 - complement);
}
