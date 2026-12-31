import { logBin } from './patterns';
import { shannonEntropy } from './statistics';

/**
 * Algorithmic-complexity and predictability measures for symbol sequences.
 * They expose structure that period-limited tests miss: long hidden cycles,
 * scripted sequences and "random-looking" but deterministic schedules.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */

/**
 * Converts intervals into discrete symbols with a logarithmic quantiser.
 *
 * @param values - Intervals in ms.
 * @param binsPerOctave - Resolution (symbols per doubling).
 * @returns One integer symbol per interval.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function symbolize(values: readonly number[], binsPerOctave: number): number[] {
  return values.map((value) => logBin(value, binsPerOctave));
}

/**
 * Counts how many times each symbol appears.
 *
 * @param sequence - Symbols.
 * @returns Symbol → count.
 */
function countOccurrences<T>(sequence: readonly T[]): Map<T, number> {
  const counts = new Map<T, number>();
  for (const symbol of sequence) counts.set(symbol, (counts.get(symbol) ?? 0) + 1);
  return counts;
}

/**
 * Lempel–Ziv (1976) complexity using the Kaspar–Schuster algorithm: the
 * number of distinct phrases needed to build the sequence by copying from its
 * own past. Periodic or scripted sequences need very few phrases.
 *
 * @param sequence - Symbol sequence.
 * @returns The number of phrases `C(n)`.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function lempelZivComplexity<T>(sequence: readonly T[]): number {
  const n = sequence.length;
  if (n === 0) return 0;
  if (n === 1) return 1;
  let complexity = 1;
  let prefixLength = 1;
  let i = 0;
  let k = 1;
  let kMax = 1;
  for (;;) {
    if (sequence[i + k - 1] === sequence[prefixLength + k - 1]) {
      k++;
      if (prefixLength + k > n) {
        complexity++;
        break;
      }
    } else {
      if (k > kMax) kMax = k;
      i++;
      if (i === prefixLength) {
        complexity++;
        prefixLength += kMax;
        if (prefixLength + 1 > n) break;
        i = 0;
        k = 1;
        kMax = 1;
      } else {
        k = 1;
      }
    }
  }
  return complexity;
}

/**
 * Lempel–Ziv complexity normalised by the sequence's own symbol entropy:
 *
 * `LZ_norm = C(n) · log₂(n) / (n · H)`
 *
 * `C(n)·log₂(n)/n` estimates the entropy rate; dividing by the marginal
 * entropy `H` makes any i.i.d. sequence score ≈ 1 regardless of its alphabet,
 * while sequences with hidden structure (cycles of any length) score ≪ 1.
 *
 * @param sequence - Symbol sequence.
 * @returns Normalised complexity (`0` for constant or tiny sequences).
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function normalizedLempelZiv<T>(sequence: readonly T[]): number {
  const n = sequence.length;
  if (n < 2) return 0;
  const entropy = shannonEntropy(countOccurrences(sequence).values());
  if (entropy === 0) return 0;
  return (lempelZivComplexity(sequence) * Math.log2(n)) / (n * entropy);
}

/**
 * Shannon entropy with the Miller–Madow bias correction
 * `Ĥ = H + (m − 1) / (2N ln 2)`, where `m` is the number of observed symbols.
 *
 * @param counts - Occurrences per symbol.
 * @returns Corrected entropy in bits.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function millerMadowEntropy(counts: Iterable<number>): number {
  const list = [...counts].filter((count) => count > 0);
  const total = list.reduce((acc, count) => acc + count, 0);
  if (total === 0) return 0;
  return shannonEntropy(list) + (list.length - 1) / (2 * total * Math.LN2);
}

/**
 * First-order Markov predictability:
 *
 * `P = 1 − H(Xₜ | Xₜ₋₁) / H(Xₜ)`, with `H(Xₜ | Xₜ₋₁) = H(Xₜ₋₁, Xₜ) − H(Xₜ₋₁)`.
 *
 * `1` means the next delay is fully determined by the previous one (a script);
 * `0` means knowing the past does not help (human think time). Returns `0`
 * when there are not enough transitions to estimate the matrix reliably
 * (`samplesPerCell · k²`, with `k` distinct symbols), which prevents false
 * positives on short histories.
 *
 * @param sequence - Symbol sequence.
 * @param samplesPerCell - Required transitions per cell of the `k × k` matrix.
 * @returns Predictability in `[0, 1]`.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function markovPredictability<T>(sequence: readonly T[], samplesPerCell = 2): number {
  const n = sequence.length;
  if (n < 3) return 0;
  const from = sequence.slice(0, -1);
  const to = sequence.slice(1);
  const distinct = new Set(sequence).size;
  if (distinct === 1) return 1;
  if (to.length < samplesPerCell * distinct * distinct) return 0;
  const pairs = from.map((symbol, index) => `${String(symbol)}\u0000${String(to[index])}`);
  const hTo = millerMadowEntropy(countOccurrences(to).values());
  if (hTo <= 0) return 1;
  const hJoint = millerMadowEntropy(countOccurrences(pairs).values());
  const hFrom = millerMadowEntropy(countOccurrences(from).values());
  const hConditional = Math.min(hTo, Math.max(0, hJoint - hFrom));
  return Math.min(1, Math.max(0, 1 - hConditional / hTo));
}

/**
 * Sample entropy `SampEn(m, r) = −ln(A / B)` (Richman & Moorman, 2000).
 *
 * `B` counts pairs of length-`m` templates within Chebyshev distance `r`;
 * `A` counts those that still match at length `m + 1`. Low values mean the
 * series repeats itself (regular, predictable); high values mean novelty.
 * Apply it to log-intervals so `r` acts as a relative tolerance (`0.15 ≈ ±15%`).
 *
 * @param values - Series (e.g. `ln Δ`).
 * @param dimension - Template length `m` (default `2`).
 * @param tolerance - Matching radius `r`.
 * @param minMatches - Minimum template matches `B` for a reliable estimate; with
 *   fewer, SampEn is reported as undefined. Short histories otherwise produce
 *   SampEn ≈ 0 by pure chance.
 * @returns SampEn, or `Infinity` when undefined (too few matches).
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function sampleEntropy(
  values: readonly number[],
  dimension: number,
  tolerance: number,
  minMatches = 1,
): number {
  const n = values.length;
  if (n <= dimension + 1) return Number.POSITIVE_INFINITY;
  const x = values;
  let a = 0;
  let b = 0;
  const last = n - dimension;
  for (let i = 0; i < last; i++) {
    for (let j = i + 1; j < last; j++) {
      let match = true;
      for (let k = 0; k < dimension; k++) {
        if (Math.abs((x[i + k] ?? 0) - (x[j + k] ?? 0)) > tolerance) {
          match = false;
          break;
        }
      }
      if (!match) continue;
      b++;
      if (Math.abs((x[i + dimension] ?? 0) - (x[j + dimension] ?? 0)) <= tolerance) a++;
    }
  }
  if (a === 0 || b < Math.max(1, minMatches)) return Number.POSITIVE_INFINITY;
  return Math.log(b / a);
}
