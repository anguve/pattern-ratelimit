import { logBin } from '../../math/patterns';
import type { CycleMatch } from '../../core/types';

/**
 * Coordinated-attack detection. Botnets rotate IPs but usually run the same
 * script, so many different clients share the same timing cycle. A cycle is
 * reduced to a phase-independent fingerprint and counted across clients.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */

/**
 * Builds a fingerprint from a detected cycle: each template interval is
 * log-quantised (2 bins per octave) and the sequence is rotated to its
 * lexicographically smallest rotation, so `[5s, 1m, 2m]` and `[1m, 2m, 5s]`
 * (the same script started at a different step) give the same value.
 *
 * @param cycle - Detected cycle.
 * @returns A fingerprint such as `"p3:24.35.37"`.
 *
 * @author Andres Gutierrez Velez
 * @since 30/12/2026
 * @contact sr.willardkraft@gmail.com
 */
export function cycleFingerprint(cycle: CycleMatch): string {
  const symbols = cycle.template.map((value) => logBin(value, 2));
  let best = symbols;
  for (let shift = 1; shift < symbols.length; shift++) {
    const rotated = [...symbols.slice(shift), ...symbols.slice(0, shift)];
    if (compareArrays(rotated, best) < 0) best = rotated;
  }
  return `p${cycle.period}:${best.join('.')}`;
}

/**
 * Lexicographic comparison of two equal-length numeric arrays.
 *
 * @param a - First array.
 * @param b - Second array.
 * @returns Negative, zero or positive, like `Array#sort` comparators.
 */
function compareArrays(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length; i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}
