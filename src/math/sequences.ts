import { clamp, coefficientOfVariation, mean } from './statistics';

/**
 * Options of {@link detectSequenceCycle}.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface SequenceCycleOptions {
  /** Longest repeating unit searched (in requests). */
  maxPeriod: number;
  /** Minimum complete repetitions of the unit. */
  minRepetitions: number;
}

/**
 * A repeating unit of tokens found in a sequence (e.g. `A → B → C → A → B → C…`).
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export interface SequenceCycle<T> {
  /** Length `p` of the repeating unit. */
  period: number;
  /** Share of positions with `xᵢ = xᵢ₋ₚ`. */
  matchRatio: number;
  /** Probability that two random positions match by chance: `q = Σ fᵣ²`. */
  chance: number;
  /** Match ratio corrected for chance: `(matchRatio − q) / (1 − q)` (Cohen's κ form). */
  excess: number;
  /** Repetitions of the unit in the sequence: `n / p`. */
  repetitions: number;
  /** Most frequent token at each phase of the unit. */
  unit: T[];
}

/**
 * Finds the shortest unit of length `p ∈ [2, maxPeriod]` that the sequence
 * keeps repeating, by lag-`p` self-matching:
 *
 * `matchRatio(p) = #{ i ≥ p : xᵢ = xᵢ₋ₚ } / (n − p)`
 *
 * The ratio is corrected for chance agreement (`q = Σ fᵣ²`, the probability
 * that two random requests hit the same route), exactly like Cohen's κ, so a
 * user who simply visits one popular page a lot does not look cyclic. Among
 * periods within `0.05` of the best ratio the shortest wins, because every
 * multiple of the true period matches too. Units with a single distinct token
 * are ignored: those are route fixation, not sequences.
 *
 * @param sequence - Tokens in arrival order (e.g. hashed routes).
 * @param options - Search options.
 * @returns The cycle, or `null` when the sequence is too short.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function detectSequenceCycle<T>(
  sequence: readonly T[],
  options: SequenceCycleOptions,
): SequenceCycle<T> | null {
  const n = sequence.length;
  const limit = Math.min(options.maxPeriod, Math.floor(n / Math.max(1, options.minRepetitions)));
  if (limit < 2) return null;

  const counts = new Map<T, number>();
  for (const token of sequence) counts.set(token, (counts.get(token) ?? 0) + 1);
  let chance = 0;
  for (const count of counts.values()) chance += (count / n) ** 2;

  const ratios: number[] = [];
  for (let p = 2; p <= limit; p++) {
    let matches = 0;
    for (let i = p; i < n; i++) if (sequence[i] === sequence[i - p]) matches++;
    ratios[p] = matches / (n - p);
  }
  const best = Math.max(...ratios.filter((ratio) => ratio !== undefined));
  for (let p = 2; p <= limit; p++) {
    const ratio = ratios[p] as number;
    if (ratio < best - 0.05) continue;
    const unit = majorityUnit(sequence, p);
    if (new Set(unit).size < 2) continue;
    return {
      period: p,
      matchRatio: ratio,
      chance,
      excess: chance >= 1 ? 0 : clamp((ratio - chance) / (1 - chance)),
      repetitions: n / p,
      unit,
    };
  }
  return null;
}

/** Most frequent token at each phase `i mod p`. */
function majorityUnit<T>(sequence: readonly T[], period: number): T[] {
  const unit: T[] = [];
  for (let phase = 0; phase < period; phase++) {
    const counts = new Map<T, number>();
    let top = sequence[phase] as T;
    let topCount = 0;
    for (let i = phase; i < sequence.length; i += period) {
      const token = sequence[i] as T;
      const count = (counts.get(token) ?? 0) + 1;
      counts.set(token, count);
      if (count > topCount) {
        top = token;
        topCount = count;
      }
    }
    unit.push(top);
  }
  return unit;
}

/**
 * Rhythm of a cycle: mean coefficient of variation of the wait *before* each
 * phase of the unit. A script that always waits 2 s before step B and 30 s
 * before step A has per-phase CV ≈ 0; humans have CV ≈ 1. Phases with fewer
 * than 3 waits are skipped.
 *
 * @param deltas - Waits `Δᵢ` aligned with the sequence (`deltas[i]` precedes token `i`; first may be `NaN`).
 * @param period - Unit length.
 * @returns Mean per-phase CV, or `Infinity` when it cannot be measured.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function phaseRhythmCv(deltas: readonly number[], period: number): number {
  const cvs: number[] = [];
  for (let phase = 0; phase < period; phase++) {
    const waits: number[] = [];
    for (let i = phase; i < deltas.length; i += period) {
      const wait = deltas[i] as number;
      if (Number.isFinite(wait)) waits.push(wait);
    }
    if (waits.length >= 3) cvs.push(coefficientOfVariation(waits));
  }
  return cvs.length === 0 ? Infinity : mean(cvs);
}

/**
 * Rotation-invariant key of a unit, so the same script started at a different
 * step on another IP yields the same key (`[B, C, A]` ≡ `[A, B, C]`): the
 * lexicographically smallest rotation, joined with `>`.
 *
 * @param unit - Repeating unit.
 * @returns Canonical string key.
 *
 * @author Andres Gutierrez Velez
 * @since 31/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function canonicalRotation(unit: readonly string[]): string {
  let best = '';
  for (let shift = 0; shift < unit.length; shift++) {
    const key = [...unit.slice(shift), ...unit.slice(0, shift)].join('>');
    if (shift === 0 || key < best) best = key;
  }
  return best;
}
